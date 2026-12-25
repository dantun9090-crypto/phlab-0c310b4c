/**
 * Payment reconciliation cron.
 *
 * URL: POST https://phlabs.co.uk/api/public/hooks/reconcile-payments
 * Auth: `x-cron-secret: ${CRON_SECRET}` header (constant-time compare).
 *
 * Called every 5 minutes by the `wallid-reconcile.yml` GitHub Actions
 * workflow. Three responsibilities:
 *
 *   1. Drain `retryQueue` — events the webhook failed to fully apply.
 *      For each ready item (nextAttemptAt <= now, attemptCount < 5):
 *        - re-run the Firestore order transition using the stored payload,
 *        - honour `isStatusConflict` (downgrades are refused, doc marked
 *          `conflict` in webhookEvents),
 *        - on success: mirror to webhookEvents, append timeline event,
 *          delete the retryQueue row,
 *        - on failure: bump attemptCount + push nextAttemptAt forward
 *          using the shared backoff schedule.
 *
 *   2. Stuck-order sweep — orders still `pending`/`pending_payment` after
 *      30 minutes with no lastWebhookAt/lastReconciledAt. Poll Wallid
 *      directly and, if it reports a terminal state, apply it.
 *
 *   3. GA4 MP purchase backfill — paid Wallid orders >2h old (max 72h)
 *      with no client-side purchase confirmation get one server-side GA4
 *      Measurement Protocol purchase, backdated to paidAt. Dedup markers:
 *      gaClientPurchaseAt / gaMpPurchaseAt. Requires GA4_MP_API_SECRET.
 *      See lib/server/ga-measurement.ts.
 *
 *   4. Stock settle — orders that reserved stock when placed and were
 *      later cancelled get their units returned, exactly once.
 *      See lib/server/order-stock.server.ts.
 *
 * Idempotent by construction: same api_payment_id keys the retryQueue row
 * and the Supabase `wallid_webhook_events.event_id` UNIQUE index still
 * dedups any Wallid re-deliveries that arrive alongside.
 */
import { createFileRoute } from "@tanstack/react-router";
import { NO_STORE_HEADERS } from "@/lib/no-store-headers";
import {
  mapWallidStatusToInternal,
  isStatusConflict,
  RETRY_BACKOFF_MINUTES,
} from "@/lib/paymentStatus";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...NO_STORE_HEADERS },
  });
}

/**
 * Fetch the current provider status for a Wallid payment. Returns the
 * raw status string (e.g. "SUCCESS", "FAILED", "PENDING") or null if
 * the call fails / the payment is unknown.
 */
async function queryWallidPaymentStatus(apiPaymentId: string): Promise<string | null> {
  if (!apiPaymentId) return null;
  try {
    const { getWallidStatus } = await import("@/lib/wallid.server");
    const r = await getWallidStatus(apiPaymentId);
    return r.status ? String(r.status) : null;
  } catch (e) {
    console.warn("[reconcile] Wallid status fetch failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Look up the latest Wallid api_payment_id for an order from Supabase
 * when the Firestore order doc has no paymentRef yet (webhook never
 * fired, so we never wrote it back). Returns null if none found.
 */
async function lookupApiPaymentIdForOrder(
  orderId: string,
): Promise<{ apiPaymentId: string; returnToken: string | null } | null> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("wallid_payments")
      .select("api_payment_id, metadata")
      .eq("order_id", orderId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const pid = data?.api_payment_id ? String(data.api_payment_id) : null;
    if (!pid) return null;
    const m = data?.metadata as { return_token?: unknown } | null;
    const returnToken =
      m && typeof m.return_token === "string" && m.return_token.length >= 32
        ? m.return_token
        : null;
    return { apiPaymentId: pid, returnToken };
  } catch (e) {
    console.warn("[reconcile] wallid_payments lookup failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

const REMINDER_AFTER_MS = 12 * 60 * 1000;

/**
 * One-shot "payment still pending" reminder. Bank apps regularly fail to
 * redirect the customer back after approval; the order then sits in
 * pending_payment even though the sale is recoverable. We email the
 * customer a working status link — for guests it carries the raw
 * paymentToken stored server-side at payment creation (return_token), so
 * the link works from ANY device/browser.
 */
async function maybeSendPendingReminder(
  order: Record<string, unknown> & { id: string },
  returnToken: string | null,
): Promise<void> {
  if (order.paymentReminderSentAt) return;
  const createdMs = Date.parse(String(order.createdAt ?? ""));
  if (Number.isFinite(createdMs) && Date.now() - createdMs < REMINDER_AFTER_MS) return;
  const email = String(order.customerEmail ?? order.email ?? "").trim();
  if (!email) return;

  const orderId = String(order.id);
  const ref = String(order.orderNumber ?? orderId);
  const firstName = String(order.firstName ?? "there");
  const link = returnToken
    ? `https://phlabs.co.uk/checkout/success?order_id=${encodeURIComponent(orderId)}&pt=${encodeURIComponent(returnToken)}`
    : "https://phlabs.co.uk/account/orders";

  const subject = `Your PH Labs order ${ref} — payment still pending`;
  const text = [
    `Hi ${firstName},`,
    ``,
    `Your order ${ref} is reserved, but your bank hasn't confirmed the payment yet.`,
    ``,
    `If your bank app didn't redirect you back to the shop, that's fine — check the live status here:`,
    link,
    ``,
    `Already paid in the app? The page above confirms automatically within a few minutes.`,
    `Changed your mind? Just ignore this email — unpaid reservations expire automatically.`,
    ``,
    `— PH Labs`,
  ].join("\n");
  const escHtml = (v: unknown) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
  const firstNameHtml = escHtml(firstName);
  const refHtml = escHtml(ref);
  const linkHtml = escHtml(link);
  const html = `<!doctype html><html><body style="margin:0;background:#0b1220;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#e5e7eb">
  <div style="max-width:520px;margin:0 auto;background:#0f1d33;border:1px solid rgba(16,185,129,.25);border-radius:12px;padding:28px">
    <h1 style="margin:0 0 12px;font-size:18px;color:#fff">Payment still pending</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#cbd5e1">Hi ${firstNameHtml},</p>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#cbd5e1">Your order <strong style="color:#fff">${refHtml}</strong> is reserved, but your bank hasn't confirmed the payment yet.</p>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#cbd5e1">If your bank app didn't redirect you back to the shop, that's fine — check the live status here:</p>
    <p style="margin:0 0 18px"><a href="${linkHtml}" style="display:inline-block;background:#059669;color:#fff;text-decoration:none;font-size:14px;font-weight:bold;padding:12px 22px;border-radius:8px">Check order status</a></p>
    <p style="margin:0 0 8px;font-size:12px;line-height:1.6;color:#94a3b8">Already paid in the app? The page confirms automatically within a few minutes.<br/>Changed your mind? Just ignore this email — unpaid reservations expire automatically.</p>
    <p style="margin:16px 0 0;font-size:12px;color:#64748b">— PH Labs</p>
  </div>
</body></html>`;

  const { addDocAdmin, updateDocAdmin } = await import("@/lib/server/firestore-admin");
  await addDocAdmin("mail", { to: email, message: { subject, html, text }, createdAt: new Date() });
  await updateDocAdmin("orders", orderId, { paymentReminderSentAt: new Date() });
  console.log(`[reconcile] pending reminder sent for ${orderId}`);
}

async function sendPaymentConfirmedEmail(
  orderId: string,
  apiPaymentId: string,
  prior: Record<string, unknown>,
): Promise<void> {
  const customerObj = (prior.customer as Record<string, unknown> | undefined) || {};
  const to = String(prior.customerEmail ?? prior.email ?? customerObj.email ?? "");
  if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return;
  try {
    const { paymentConfirmedEmail } = await import("@/templates/paymentConfirmedEmail");
    const firstName =
      String(
        (prior.firstName as string) ||
          (customerObj.firstName as string) ||
          (prior.customerName as string) ||
          "",
      ).split(" ")[0] || "there";
    const amount = Number((prior.totalAmount as number) ?? (prior.total as number) ?? 0);
    const reference = String(prior.orderNumber ?? orderId);
    const { subject, html, text } = paymentConfirmedEmail({
      firstName,
      orderNumber: reference,
      amount,
      paymentMethod: "Open Banking (Wallid)",
      paidAt: new Date(),
    });
    const { enqueueMailOnce } = await import("@/lib/server/enqueue-mail");
    await enqueueMailOnce(`payment-confirmed:${orderId}`, {
      to,
      message: { subject, html, text },
      source: `wallid:reconcile:${apiPaymentId}`,
    });
  } catch (mailErr) {
    console.warn("[reconcile] Mail enqueue failed:", mailErr instanceof Error ? mailErr.message : mailErr);
  }
}


export const Route = createFileRoute("/api/public/hooks/reconcile-payments")({
  server: {
    handlers: {
      GET: async () =>
        new Response("Method Not Allowed", { status: 405, headers: NO_STORE_HEADERS }),
      POST: async ({ request }) => {
        // ---- auth ---------------------------------------------------
        // Accept EITHER shared secret: the GitHub Actions workflow uses
        // CRON_SECRET, the database scheduler uses RECONCILE_CRON_SECRET.
        // Rejecting one of them silently disables that scheduler and leaves
        // paid orders stuck on pending.
        const candidates = [
          process.env.CRON_SECRET || "",
          process.env.RECONCILE_CRON_SECRET || "",
        ].filter((s) => s.length > 0);
        const provided = request.headers.get("x-cron-secret") || "";
        const ok =
          provided.length > 0 &&
          candidates.some((expected) => {
            if (provided.length !== expected.length) return false;
            let diff = 0;
            for (let i = 0; i < expected.length; i++) {
              diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
            }
            return diff === 0;
          });
        if (!ok) return json({ error: "forbidden" }, 403);

        const results = {
          processed: 0,
          failed: 0,
          skipped: 0,
          conflicts: 0,
          stuck: 0,
          mpBackfill: 0,
          flagged: 0,
        };


        const [{ listDocsAdmin, updateDocAdmin, transitionDocStatusAdmin }, reliability] =
          await Promise.all([
            import("@/lib/server/firestore-admin"),
            import("@/lib/payment-reliability.server"),
          ]);

        // ---- 1) drain retryQueue -----------------------------------
        let queue: Array<Record<string, unknown> & { id: string }> = [];
        try {
          queue = await listDocsAdmin("retryQueue", {
            orderBy: "nextAttemptAt",
            direction: "ASCENDING",
            limit: 50,
            rangeFilter: { field: "nextAttemptAt", lte: new Date() },
          });
        } catch (e) {
          console.error("[reconcile] retryQueue query failed:", e);
        }

        for (const item of queue) {
          const apiPaymentId = String(item.apiPaymentId || item.id || "");
          const orderId = String(item.orderId || "");
          const payload = (item.payload as Record<string, unknown>) || {};
          const attemptCount = Number(item.attemptCount ?? 1);
          const source = String((item as { source?: string }).source || "");
          const isManualRetry = source === "manual_retry";

          // Exhausted attempts: dequeue so we don't scan it forever.
          if (attemptCount >= 5) {
            results.skipped += 1;
            try {
              await reliability.dequeueRetryAdmin(apiPaymentId);
            } catch (e) {
              console.warn("[reconcile] dequeue (max attempts) failed:", e);
            }
            continue;
          }

          let rawStatus = String(
            (payload as { status?: string; type?: string }).status ||
              (payload as { type?: string }).type ||
              "",
          );

          // Manual retries have no webhook payload — poll the provider
          // directly so we still have a chance to resolve the row.
          if (!rawStatus && (isManualRetry || Object.keys(payload).length === 0)) {
            const providerStatus = await queryWallidPaymentStatus(apiPaymentId);
            if (providerStatus) rawStatus = providerStatus.toLowerCase();
          }

          const newStatus = mapWallidStatusToInternal(rawStatus);
          const firestoreStatus =
            newStatus === "paid" ? "paid"
            : newStatus === "failed" ? "failed"
            : newStatus === "cancelled" ? "cancelled"
            : newStatus === "refunded" ? "refunded"
            : null;

          if (!firestoreStatus) {
            results.skipped += 1;
            // Manual retries with no actionable status must be dequeued —
            // otherwise nextAttemptAt <= now matches on every cron tick and
            // starves real webhook-failure retries.
            if (isManualRetry) {
              try {
                await reliability.dequeueRetryAdmin(apiPaymentId);
                await reliability.writePaymentTimelineAdmin(orderId, {
                  actor: "cron_job",
                  eventType: "reconciliation_run",
                  statusFrom: "",
                  statusTo: "",
                  apiPaymentId,
                  metadata: {
                    source: "cron",
                    result: "manual_retry_no_status",
                    reason: "Provider returned no terminal status",
                  },
                });
              } catch (e) {
                console.warn("[reconcile] manual-retry dequeue failed:", e);
              }
            } else {
              // Webhook-sourced row with unrecognised status — bump the
              // counter and back off so we don't rescan every 5 minutes.
              const nextAttempt = attemptCount + 1;
              const backoffMin =
                RETRY_BACKOFF_MINUTES[
                  Math.min(nextAttempt - 1, RETRY_BACKOFF_MINUTES.length - 1)
                ];
              try {
                await updateDocAdmin("retryQueue", apiPaymentId, {
                  attemptCount: nextAttempt,
                  nextAttemptAt: new Date(Date.now() + backoffMin * 60_000),
                  lastError: `unmapped status: ${rawStatus || "(empty)"}`,
                });
              } catch (e) {
                console.warn("[reconcile] unmapped-status backoff failed:", e);
              }
            }
            continue;
          }

          try {
            const { transitioned, prior } = await transitionDocStatusAdmin(
              "orders",
              orderId,
              {
                allowFrom: [
                  "pending",
                  "pending_payment",
                  "awaiting_payment",
                  "processing_payment",
                  "needs_review",
                  "",
                ],
                updates: {
                  status: firestoreStatus,
                  paymentProvider: "wallid",
                  paymentRef: orderId,
                  apiPaymentId,
                  wallidApiPaymentId: apiPaymentId,
                  wallidPaymentRef: orderId,
                  paymentUpdatedAt: new Date(),
                  lastReconciledAt: new Date(),
                  ...(firestoreStatus === "paid" ? { paidAt: new Date() } : {}),
                },
              },
            );

            const priorStatus = String(prior?.status ?? "").toLowerCase();

            if (!transitioned && prior && isStatusConflict(priorStatus, firestoreStatus)) {
              results.conflicts += 1;
              await reliability.recordWebhookEventAdmin(apiPaymentId, {
                orderId,
                source: "cron_reconciliation",
                status: "conflict",
                payload,
                errorMessage: `conflict: ${priorStatus} → ${firestoreStatus}`,
              });
              await reliability.writePaymentTimelineAdmin(orderId, {
                actor: "cron_job",
                eventType: "conflict_detected",
                statusFrom: priorStatus,
                statusTo: firestoreStatus,
                apiPaymentId,
                metadata: { source: "cron", retryAttempt: attemptCount },
              });
              await reliability.dequeueRetryAdmin(apiPaymentId);
              continue;
            }

            if (!transitioned) {
              // Terminal state already; nothing to do.
              results.skipped += 1;
              await reliability.dequeueRetryAdmin(apiPaymentId);
              continue;
            }

            await reliability.recordWebhookEventAdmin(apiPaymentId, {
              orderId,
              source: "cron_reconciliation",
              status: "processed",
              payload,
            });
            await reliability.writePaymentTimelineAdmin(orderId, {
              actor: "cron_job",
              eventType: "reconciliation_run",
              statusFrom: priorStatus,
              statusTo: firestoreStatus,
              apiPaymentId,
              metadata: { retryAttempt: attemptCount, source: "cron" },
            });
            await reliability.dequeueRetryAdmin(apiPaymentId);
            if (firestoreStatus === "paid" && prior) {
              await sendPaymentConfirmedEmail(orderId, apiPaymentId, prior);
            }
            results.processed += 1;
          } catch (e) {
            results.failed += 1;
            const nextAttempt = attemptCount + 1;
            const backoffMin =
              RETRY_BACKOFF_MINUTES[Math.min(nextAttempt - 1, RETRY_BACKOFF_MINUTES.length - 1)];
            try {
              await updateDocAdmin("retryQueue", apiPaymentId, {
                attemptCount: nextAttempt,
                nextAttemptAt: new Date(Date.now() + backoffMin * 60_000),
                lastError: e instanceof Error ? e.message.slice(0, 2000) : String(e).slice(0, 2000),
              });
            } catch (updErr) {
              console.warn("[reconcile] retryQueue backoff write failed:", updErr);
            }
          }
        }

        // ---- 2) stuck-order sweep ----------------------------------
        // Runs every cron tick. Catches orders where Wallid processed
        // the payment but our webhook never landed (network, edge cold
        // start, signature drift, etc.). 3-minute cutoff so recovery
        // happens within ~5-8 min of the customer paying, not 30+.
        //
        // Sweep rules (2026-09 hardening — orders were sitting pending for
        // hours until the customer emailed):
        //   - every unsettled status is swept, not just `pending_payment`
        //     (`pending`, `awaiting_payment`, `processing_payment` too),
        //   - NEWEST FIRST inside a 14-day window, so a pile of old
        //     abandoned reservations can never starve a fresh paid order
        //     out of the per-tick budget,
        //   - orders with no resolvable Wallid payment id are flagged
        //     (`needsPaymentCheck`) instead of being silently skipped, so
        //     Admin → Payment triage surfaces them.
        try {
          const cutoff = new Date(Date.now() - 3 * 60_000);
          const horizon = new Date(Date.now() - 14 * 24 * 60 * 60_000);
          const UNSETTLED_STATUSES = [
            "pending_payment",
            "pending",
            "awaiting_payment",
            "processing_payment",
          ];
          const seen = new Set<string>();
          const stuck: Array<Record<string, unknown> & { id: string }> = [];
          for (const st of UNSETTLED_STATUSES) {
            let rows: Array<Record<string, unknown> & { id: string }> = [];
            try {
              rows = (await listDocsAdmin("orders", {
                orderBy: "createdAt",
                direction: "DESCENDING",
                limit: 25,
                where: { field: "status", op: "EQUAL", value: st },
                rangeFilter: { field: "createdAt", gte: horizon, lte: cutoff },
              })) as Array<Record<string, unknown> & { id: string }>;
            } catch (e) {
              console.warn(`[reconcile] sweep query failed for ${st}:`, e instanceof Error ? e.message : e);
            }
            for (const r of rows) {
              const id = String(r.id);
              if (seen.has(id)) continue;
              seen.add(id);
              stuck.push(r);
            }
          }

          for (const order of stuck) {
            const orderId = String(order.id);
            // BrokkrPay orders are reconciled by their own sweep (2b) —
            // never poll Wallid or flag them here.
            if (String((order as { paymentProvider?: unknown }).paymentProvider ?? "") === "brokkrpay") {
              continue;
            }
            const o = order as {
              paymentRef?: string;
              apiPaymentId?: string;
              wallidApiPaymentId?: string;
            };
            // IMPORTANT: paymentRef holds the INTERNAL order number (it is
            // the bank narrative reference), never Wallid's api_payment_id.
            // Polling Wallid with it returns 404 "payment not found", which
            // used to leave paid orders stuck on pending forever.
            let apiPaymentId = String(
              o.wallidApiPaymentId || o.apiPaymentId || "",
            );
            if (apiPaymentId === orderId) apiPaymentId = "";
            // Nothing on the doc yet (webhook never ran) — look it up from
            // wallid_payments by order_id.
            let returnToken: string | null = null;
            if (!apiPaymentId) {
              const lookedUp = await lookupApiPaymentIdForOrder(orderId);
              apiPaymentId = lookedUp?.apiPaymentId || "";
              returnToken = lookedUp?.returnToken ?? null;
            }

            if (!apiPaymentId) {
              // No provider reference anywhere: the create call itself never
              // landed (or this is a manual/Tide order). Still nudge the
              // customer once, and flag it so it shows up in admin rather
              // than disappearing until someone complains.
              await maybeSendPendingReminder(order, returnToken).catch((e) =>
                console.warn(`[reconcile] reminder failed for ${orderId}:`, e instanceof Error ? e.message : e),
              );
              if (!(order as { needsPaymentCheck?: unknown }).needsPaymentCheck) {
                try {
                  await updateDocAdmin("orders", orderId, {
                    needsPaymentCheck: true,
                    needsPaymentCheckAt: new Date(),
                    needsPaymentCheckReason: "No provider payment reference found for unsettled order",
                  });
                  results.flagged += 1;
                } catch (e) {
                  console.warn(`[reconcile] flag failed for ${orderId}:`, e instanceof Error ? e.message : e);
                }
              }
              continue;
            }


            const providerStatus = await queryWallidPaymentStatus(apiPaymentId);
            if (!providerStatus || providerStatus.toLowerCase() === "pending") {
              await maybeSendPendingReminder(order, returnToken).catch((e) =>
                console.warn(`[reconcile] reminder failed for ${orderId}:`, e instanceof Error ? e.message : e),
              );
              continue;
            }

            const newStatus = mapWallidStatusToInternal(providerStatus);
            const firestoreStatus =
              newStatus === "paid" ? "paid"
              : newStatus === "failed" ? "failed"
              : newStatus === "cancelled" ? "cancelled"
              : newStatus === "refunded" ? "refunded"
              : null;
            if (!firestoreStatus) continue;

            const priorStatus = String(order.status ?? "").toLowerCase();
            const { transitioned, prior } = await transitionDocStatusAdmin("orders", orderId, {
              allowFrom: ["pending", "pending_payment", "awaiting_payment", "processing_payment", ""],
              updates: {
                status: firestoreStatus,
                paymentProvider: "wallid",
                paymentRef: orderId,
                apiPaymentId,
                wallidApiPaymentId: apiPaymentId,
                wallidPaymentRef: orderId,
                lastReconciledAt: new Date(),
                paymentUpdatedAt: new Date(),
                ...(firestoreStatus === "paid" ? { paidAt: new Date() } : {}),
              },
            });
            if (!transitioned) continue;

            // Mirror the provider status onto the supabase row so
            // admin views reflect reality.
            try {
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              await supabaseAdmin
                .from("wallid_payments")
                .update({ status: providerStatus.toUpperCase() })
                .eq("api_payment_id", apiPaymentId);
            } catch (e) {
              console.warn("[reconcile] wallid_payments mirror failed:", e);
            }

            await reliability.recordWebhookEventAdmin(apiPaymentId, {
              orderId,
              source: "cron_reconciliation",
              status: "processed",
              payload: { source: "stuck_sweep", providerStatus },
            });
            await reliability.writePaymentTimelineAdmin(orderId, {
              actor: "cron_job",
              eventType: "reconciliation_run",
              statusFrom: priorStatus,
              statusTo: firestoreStatus,
              apiPaymentId,
              metadata: { reason: "Stuck order detected via cron", providerStatus },
            });

            if (firestoreStatus === "paid" && prior) {
              await sendPaymentConfirmedEmail(orderId, apiPaymentId, prior);
            }

            results.stuck += 1;
            results.processed += 1;
          }
        } catch (e) {
          console.warn("[reconcile] stuck-order sweep failed:", e);
        }

        // ---- 2b) BrokkrPay stuck-order sweep -----------------------
        // A BrokkrPay order whose webhook never arrived used to sit on
        // `pending` forever. Poll the operator for `pending` brokkrpay
        // orders older than 30 min and apply the state with the SAME
        // allow-lists as the webhook (allowFromFor).
        try {
          const { getBrokkrPayOrder, isBrokkrPayConfigured } = await import("@/lib/brokkrpay.server");
          const { allowFromFor } = await import("@/lib/payment-transitions");
          if (isBrokkrPayConfigured()) {
            const cutoff = new Date(Date.now() - 30 * 60_000);
            const horizon = new Date(Date.now() - 14 * 24 * 60 * 60_000);
            const rows = (await listDocsAdmin("orders", {
              orderBy: "createdAt",
              direction: "DESCENDING",
              limit: 50,
              where: { field: "status", op: "EQUAL", value: "pending" },
              rangeFilter: { field: "createdAt", gte: horizon, lte: cutoff },
            })) as Array<Record<string, unknown> & { id: string }>;
            const brokkr = rows.filter((r) => String(r.paymentProvider ?? "") === "brokkrpay").slice(0, 20);

            for (const order of brokkr) {
              const orderId = String(order.id);
              const brokkrOrderId = String(order.brokkrpayOrderId ?? "");
              if (!brokkrOrderId) continue;
              let state = "";
              try {
                const bo = await getBrokkrPayOrder(brokkrOrderId);
                state = String(bo?.state ?? "").toUpperCase();
              } catch (e) {
                console.warn(`[reconcile] BrokkrPay getOrder failed for ${orderId}:`, e instanceof Error ? e.message : e);
                continue;
              }

              if (state === "FROZEN") {
                if (!order.paymentNeedsReview) {
                  await updateDocAdmin("orders", orderId, {
                    brokkrpayState: state,
                    paymentNeedsReview: true,
                    paymentFailureReason: "BrokkrPay order frozen — manual review required",
                    lastReconciledAt: new Date(),
                    paymentUpdatedAt: new Date(),
                  }).catch(() => undefined);
                  results.flagged += 1;
                }
                continue;
              }

              const mapped =
                state === "SUCCESS" ? "paid"
                : state === "FAILED" ? "failed"
                : state === "CANCELLED" ? "cancelled"
                : null;
              if (!mapped) continue; // PENDING / PROCESSING / unknown — wait

              const { transitioned, prior } = await transitionDocStatusAdmin("orders", orderId, {
                allowFrom: allowFromFor(mapped),
                updates: {
                  status: mapped,
                  paymentProvider: "brokkrpay",
                  brokkrpayOrderId: brokkrOrderId,
                  brokkrpayState: state,
                  lastReconciledAt: new Date(),
                  paymentUpdatedAt: new Date(),
                  ...(mapped === "paid" ? { paidAt: new Date() } : {}),
                  ...(mapped === "cancelled" ? { cancelledAt: new Date() } : {}),
                  paymentTokenHash: null,
                },
              });
              if (!transitioned) continue;

              await reliability.writePaymentTimelineAdmin(orderId, {
                actor: "cron_job",
                eventType: "reconciliation_run",
                statusFrom: "pending",
                statusTo: mapped,
                metadata: { reason: "BrokkrPay webhook missing — polled operator", brokkrOrderId, state },
              });

              if (mapped === "paid" && prior) {
                const customerObj = (prior.customer as Record<string, unknown> | undefined) || {};
                const to = String(prior.customerEmail ?? prior.email ?? customerObj.email ?? "");
                if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
                  try {
                    const { paymentConfirmedEmail } = await import("@/templates/paymentConfirmedEmail");
                    const firstName =
                      String(
                        (prior.firstName as string) ||
                          (customerObj.firstName as string) ||
                          (prior.customerName as string) ||
                          "",
                      ).split(" ")[0] || "there";
                    const { subject, html, text } = paymentConfirmedEmail({
                      firstName,
                      orderNumber: String(prior.orderNumber ?? orderId),
                      amount: Number((prior.totalAmount as number) ?? (prior.total as number) ?? 0),
                      paymentMethod: "Card (BrokkrPay)",
                      paidAt: new Date(),
                    });
                    const { enqueueMailOnce } = await import("@/lib/server/enqueue-mail");
                    // Same dedup key as the webhook — never a double email.
                    await enqueueMailOnce(`payment-confirmed:${orderId}`, {
                      to,
                      message: { subject, html, text },
                      source: "brokkrpay:reconcile",
                    });
                  } catch (mailErr) {
                    console.warn("[reconcile] BrokkrPay confirmation email failed:", mailErr instanceof Error ? mailErr.message : mailErr);
                  }
                }
              }

              results.stuck += 1;
              results.processed += 1;
            }
          }
        } catch (e) {
          console.warn("[reconcile] BrokkrPay sweep failed:", e instanceof Error ? e.message : e);
        }


        // ---- 3) GA4 Measurement Protocol purchase backfill ------------
        // The browser fires the GA4/Ads purchase event on /checkout/success,
        // but bank-app redirects sometimes strand the customer — they pay and
        // never return, so no client event ever fires (2026-08: 30 days of
        // Wallid sales with zero recorded conversions). Sweep paid Wallid
        // orders older than 2h (GA4 MP accepts backdated events up to 72h)
        // and send ONE server-side purchase when the client never confirmed.
        //
        // Dedup markers on the order doc (either suppresses the backfill):
        //   gaClientPurchaseAt — /api/payments/status handed the tracking
        //     payload to a verified owner, or the success page acked it.
        //   gaMpPurchaseAt     — this sweep already sent the MP event.
        // Pay by Bank and card orders qualify (GA_MP_BACKFILL_PROVIDERS);
        // bank_transfer orders fire client-side at checkout time by design.
        try {
          const { needsGaPurchaseBackfill } = await import("@/lib/server/ga-measurement");
          const mpCutoff = new Date(Date.now() - 2 * 60 * 60_000);
          const mpHorizon = new Date(Date.now() - 72 * 60 * 60_000);
          const candidates = await listDocsAdmin("orders", {
            orderBy: "paidAt",
            direction: "DESCENDING",
            limit: 200,
            rangeFilter: { field: "paidAt", gte: mpHorizon, lte: mpCutoff },
          });
          // Any post-payment status counts — orders move on to processing /
          // shipped / delivered quickly, so requiring status==="paid" here
          // silently skipped almost every real sale.
          const PAID_STATUSES = new Set([
            "paid",
            "processing",
            "shipped",
            "delivered",
            "completed",
          ]);
          const eligible = candidates.filter((order) => {
            if (!PAID_STATUSES.has(String(order.status ?? "").toLowerCase())) return false;
            return needsGaPurchaseBackfill(order as Record<string, unknown>);
          });
          console.info(
            `[reconcile] GA4 MP backfill: scanned=${candidates.length} eligible=${eligible.length} secretSet=${Boolean(process.env.GA4_MP_API_SECRET)}`,
          );
          for (const order of eligible) {
            const orderId = String(order.id);
            const { sendGa4MpPurchase } = await import("@/lib/server/ga-measurement");
            const sent = await sendGa4MpPurchase(orderId, order);
            if (sent) {
              await updateDocAdmin("orders", orderId, { gaMpPurchaseAt: new Date() });
              results.mpBackfill += 1;
            }
          }
          console.info(`[reconcile] GA4 MP backfill: sent=${results.mpBackfill}/${eligible.length}`);
        } catch (e) {
          console.warn("[reconcile] GA4 MP backfill failed:", e instanceof Error ? e.message : e);
        }

        // ---- 4) Return the stock of cancelled orders -------------------
        let stock: { released: number; consumed: number } | null = null;
        try {
          const { settleReservedStock } = await import("@/lib/server/order-stock.server");
          stock = await settleReservedStock();
        } catch (e) {
          console.warn("[reconcile] stock settle failed:", e instanceof Error ? e.message : e);
        }

        // ---- 5) Release waiting campaign emails within the hourly cap ---
        let marketing: { released: number; pending: number } | null = null;
        try {
          const { releaseMarketingBatch } = await import("@/lib/server/marketing-drip");
          const drip = await releaseMarketingBatch();
          marketing = { released: drip.released, pending: drip.pending };
        } catch (e) {
          console.warn("[reconcile] marketing drip failed:", e instanceof Error ? e.message : e);
        }

        return json({ ok: true, ...results, stock, marketing });
      },
    },
  },
});
