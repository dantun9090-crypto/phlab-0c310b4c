/**
 * Royal Mail delivery sync — marks orders as `delivered` when Royal Mail
 * reports the parcel delivered.
 *
 * Flow:
 *   1. List orders with status `shipped` and a trackingNumber.
 *   2. For each, ask the royal-mail-order Worker (action: trackByNumber)
 *      whether RM reports delivery.
 *   3. On delivery: status → delivered (+ deliveredAt), activity log,
 *      customer status email (mail collection → Trigger Email extension),
 *      and the referral reward mirror (referrer £5 + count, reward email) —
 *      same semantics as the client-side updateOrderStatus delivered path.
 *
 * Auth (either):
 *   - x-cron-secret: CRON_SECRET (scheduled GitHub Actions run), or
 *   - JSON body { idToken } of an admin (Admin → Royal Mail "Sync deliveries"
 *     button), verified via customers/{uid}.isAdmin.
 *
 * POST returns a per-order summary { checked, delivered[], skipped[], errors[] }.
 */
import { orderContactEmail } from "@/lib/order-email";
import { createFileRoute } from "@tanstack/react-router";
import {
  addDocAdmin,
  getDocAdmin,
  listDocsAdmin,
  updateDocAdmin,
} from "@/lib/server/firestore-admin";
import { requireFirebaseAdmin } from "@/lib/server/firebase-auth-admin";
import { buildOrderStatusEmail } from "@/templates/orderStatusEmail";
import { buildReferralRewardEmail } from "@/templates/referralRewardEmail";

const WORKER_URL = "https://royal-mail-order.dantun9090.workers.dev";
const REWARD_THRESHOLD_GBP = 50;
const REWARD_AMOUNT_GBP = 5;

interface OrderRow {
  id: string;
  status?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  userEmail?: string;
  userName?: string;
  userId?: string;
}

interface TrackResult {
  success?: boolean;
  delivered?: boolean;
  status?: string;
  source?: string;
  statusCategory?: string;
  recentEvents?: string[];
  trackingApi?: { secretsPresent?: boolean; httpStatus?: number | null; error?: string | null };
  error?: string;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function isAuthorized(request: Request): Promise<boolean> {
  const expected = (process.env.CRON_SECRET || "").trim();
  const provided = (request.headers.get("x-cron-secret") || "").trim();
  if (expected && provided === expected) return true;
  try {
    const body = (await request.clone().json().catch(() => null)) as { idToken?: unknown } | null;
    if (body && typeof body.idToken === "string" && body.idToken) {
      await requireFirebaseAdmin(body.idToken);
      return true;
    }
  } catch {
    /* fall through */
  }
  return false;
}

async function checkDelivered(trackingNumber: string): Promise<TrackResult> {
  try {
    const res = await fetch(WORKER_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-phlabs-auth": (process.env.ROYAL_MAIL_WORKER_TOKEN || "").trim(),
      },
      body: JSON.stringify({ action: "trackByNumber", trackingNumber }),
      signal: AbortSignal.timeout(15_000),
    });
    return (await res.json().catch(() => ({}))) as TrackResult;
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

async function sendStatusEmail(order: OrderRow, orderId: string): Promise<void> {
  const email = orderContactEmail(order as unknown as Record<string, unknown>);
  if (!email) return;
  const firstName = order.userName?.split(" ")[0] || "Customer";
  const html = buildOrderStatusEmail({
    firstName,
    email,
    orderId,
    status: "delivered",
    trackingNumber: order.trackingNumber,
    trackingUrl: order.trackingUrl,
    courierName: "Royal Mail",
  });
  const shortId = orderId.slice(-8).toUpperCase();
  await addDocAdmin("mail", {
    to: email,
    message: {
      subject: `Order #${shortId} — Delivered`,
      html,
      text: `Order #${shortId} — Delivered`,
    },
    createdAt: new Date(),
  });
}

/** Mirror of client processReferralReward (delivered trigger). */
async function processReferralRewardAdmin(buyerUid: string): Promise<void> {
  try {
    const buyer = await getDocAdmin("customers", buyerUid);
    if (!buyer) return;
    const hasReferrer = typeof buyer.referredBy === "string" && buyer.referredBy.length > 0;
    const alreadyClaimed = buyer.referralRewardClaimed === true;
    const thresholdMet = Number(buyer.totalSpend || 0) >= REWARD_THRESHOLD_GBP;
    if (!hasReferrer || alreadyClaimed || !thresholdMet) return;

    await updateDocAdmin("customers", buyerUid, { referralRewardClaimed: true });

    const referrers = await listDocsAdmin("customers", {
      where: { field: "referralCode", value: buyer.referredBy as string },
      limit: 1,
    }).catch(() => []);
    const referrer = referrers[0] as ({ id: string } & Record<string, unknown>) | undefined;
    if (!referrer) return;

    const newBalance = Number(referrer.referralBalance || 0) + REWARD_AMOUNT_GBP;
    const newCount = Number(referrer.referralCount || 0) + 1;
    await updateDocAdmin("customers", referrer.id, {
      referralBalance: newBalance,
      referralCount: newCount,
    });

    const referrerEmail = typeof referrer.email === "string" ? referrer.email : null;
    if (referrerEmail) {
      const firstName =
        (typeof referrer.displayName === "string" && referrer.displayName.split(" ")[0]) || "there";
      const html = buildReferralRewardEmail({
        firstName,
        newReferralBalance: newBalance,
        referralCount: newCount,
      });
      await addDocAdmin("mail", {
        to: referrerEmail,
        message: {
          subject: `You earned £${REWARD_AMOUNT_GBP} — someone you referred just made their first purchase!`,
          html,
          text: `You earned £${REWARD_AMOUNT_GBP} — referral reward`,
        },
        createdAt: new Date(),
      });
    }
  } catch (err) {
    console.error("[royal-mail-deliveries] referral reward failed:", err);
  }
}

export const Route = createFileRoute("/api/admin/royal-mail-deliveries")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await isAuthorized(request))) {
          return json({ ok: false, error: "unauthorized" }, 401);
        }

        const shipped = (await listDocsAdmin("orders", {
          where: { field: "status", value: "shipped" },
          limit: 200,
        }).catch(() => [])) as OrderRow[];

        const summary = {
          checked: 0,
          delivered: [] as string[],
          skipped: [] as string[],
          errors: [] as Array<{ orderId: string; error: string }>,
          deferred: 0,
        };

        const processOrder = async (order: OrderRow): Promise<void> => {
          const tracking = (order.trackingNumber || "").trim();
          if (!tracking) {
            summary.skipped.push(`${order.id} (no tracking)`);
            return;
          }
          summary.checked++;

          const track = await checkDelivered(tracking);
          if (track.error) {
            summary.errors.push({ orderId: order.id, error: track.error });
            return;
          }
          if (!track.delivered) {
            // Include the lookup source + raw category so we can tell whether
            // the official Tracking API answered or the Click & Drop
            // fallback did, and what RM literally reported.
            const src = track.source ? ` [${track.source}]` : "";
            const cat = track.statusCategory ? ` {${track.statusCategory}}` : "";
            const api = track.trackingApi;
            const diag = api
              ? api.secretsPresent
                ? ` api:${api.httpStatus ?? "err"}${api.error ? ` ${String(api.error).slice(0, 80)}` : ""}`
                : " api:NO-SECRETS"
              : "";
            summary.skipped.push(`${order.id} (${track.status || "in transit"})${cat}${src}${diag}`);
            return;
          }

          try {
            await updateDocAdmin("orders", order.id, {
              status: "delivered",
              deliveredAt: new Date(),
              deliveryStatusText: track.status || "delivered",
            });
            await addDocAdmin("activity", {
              type: "order",
              message: `Order #${order.id.slice(0, 8)} status → delivered (Royal Mail sync)`,
              orderId: order.id,
              timestamp: new Date(),
            });
            await sendStatusEmail(order, order.id).catch((err) =>
              console.error("[royal-mail-deliveries] status email failed:", err),
            );
            if (order.userId) await processReferralRewardAdmin(order.userId);
            summary.delivered.push(order.id);
          } catch (err) {
            summary.errors.push({
              orderId: order.id,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        };

        // Cloudflare cuts the request at ~100s (HTTP 524) and the loop used to
        // run strictly sequentially: ~200 shipped orders × RM API latency
        // overshoots that cap once volume grows (first seen 2026-11-09 after
        // bulk dispatch raised the shipped backlog). Two guards:
        //   1. bounded parallelism — 6 concurrent lookups per chunk;
        //   2. a 75s time budget — remaining orders are reported as
        //      `deferred` and picked up by the next cron run, so the route
        //      always answers before the edge kills it.
        const TIME_BUDGET_MS = 75_000;
        const CONCURRENCY = 6;
        const startedAt = Date.now();
        const queue = [...shipped];
        while (queue.length > 0) {
          if (Date.now() - startedAt > TIME_BUDGET_MS) {
            summary.deferred = queue.length;
            break;
          }
          const chunk = queue.splice(0, CONCURRENCY);
          await Promise.all(chunk.map(processOrder));
        }

        return json({ ok: true, partial: summary.deferred > 0, ...summary });
      },
    },
  },
});
