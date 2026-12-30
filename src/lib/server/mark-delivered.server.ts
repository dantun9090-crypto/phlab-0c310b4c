/**
 * Shared "order delivered" side-effects, used by both the Royal Mail cron
 * sync and the AfterShip webhook. Semantics match the client-side
 * updateOrderStatus('delivered') path: status + deliveredAt, activity log,
 * customer status email (mail collection → Trigger Email extension) and the
 * referral reward mirror.
 */
import {
  addDocAdmin,
  getDocAdmin,
  listDocsAdmin,
  transitionDocStatusAdmin,
  updateDocAdmin,
} from "@/lib/server/firestore-admin";
import { buildOrderStatusEmail } from "@/templates/orderStatusEmail";
import { buildReferralRewardEmail } from "@/templates/referralRewardEmail";

const REWARD_THRESHOLD_GBP = 50;
const REWARD_AMOUNT_GBP = 5;

export interface DeliverableOrder {
  id: string;
  status?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  userEmail?: string;
  userName?: string;
  userId?: string;
  courier?: string;
}

export async function sendDeliveredEmail(
  order: DeliverableOrder,
  courierName = "Royal Mail",
): Promise<void> {
  const email = order.userEmail;
  if (!email) return;
  const firstName = order.userName?.split(" ")[0] || "Customer";
  const html = buildOrderStatusEmail({
    firstName,
    email,
    orderId: order.id,
    status: "delivered",
    trackingNumber: order.trackingNumber,
    trackingUrl: order.trackingUrl,
    courierName: order.courier || courierName,
  });
  const shortId = order.id.slice(-8).toUpperCase();
  // Idempotent send: deterministic mail doc id shared with the client-side
  // sendOrderStatusEmail path, so Royal Mail/AfterShip auto-delivery and an
  // admin manually marking the same order delivered can never double-send.
  const mailId = `order-status:${order.id}:delivered`.replace(/[^A-Za-z0-9_:-]/g, "_");
  const existing = await getDocAdmin("mail", mailId);
  if (existing) return;
  try {
    await addDocAdmin("mail", {
      to: email,
      message: {
        subject: `Order #${shortId} — Delivered`,
        html,
        text: `Order #${shortId} — Delivered`,
      },
      source: "server:order-delivered",
      createdAt: new Date(),
    }, mailId);
  } catch (err) {
    // Lost the race with another path that created the same id first.
    if (!/already_?exists|409/i.test(err instanceof Error ? err.message : String(err))) throw err;
  }
}

/** Mirror of client processReferralReward (delivered trigger). */
export async function processReferralRewardAdmin(buyerUid: string): Promise<void> {
  try {
    const buyer = await getDocAdmin("customers", buyerUid);
    if (!buyer) return;
    const hasReferrer = typeof buyer.referredBy === "string" && buyer.referredBy.length > 0;
    const alreadyClaimed = buyer.referralRewardClaimed === true;
    if (!hasReferrer || alreadyClaimed) return;
    // SECURITY: never trust the client-writable customers.totalSpend field —
    // derive qualifying spend from server-written delivered orders only.
    const buyerOrders = await listDocsAdmin("orders", {
      where: { field: "userId", value: buyerUid },
      limit: 500,
    }).catch(() => [] as Array<Record<string, unknown>>);
    const deliveredSpend = buyerOrders
      .filter((o) => (o as Record<string, unknown>).status === "delivered")
      .reduce((s, o) => s + Number((o as Record<string, unknown>).totalAmount || 0), 0);
    if (deliveredSpend < REWARD_THRESHOLD_GBP) return;
    // The referrer must not be the buyer themselves.
    if (typeof buyer.referralCode === "string" && buyer.referralCode === buyer.referredBy) return;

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
    console.error("[mark-delivered] referral reward failed:", err);
  }
}

/**
 * Only an order that is still open can become delivered. A closed one
 * (cancelled, refunded, failed, expired, already delivered) stays as it is, so
 * an old or repeated courier notice cannot undo a cancellation and keep its
 * reserved stock from being returned.
 */
export const DELIVERABLE_FROM_STATUSES = [
  "pending",
  "pending_payment",
  "paid",
  "processing",
  "dispatched",
  "shipped",
];

/**
 * Idempotent: marks the order delivered and fires the side-effects once.
 * Returns false when the order is not open any more (see above).
 */
export async function markOrderDelivered(
  order: DeliverableOrder,
  opts: { statusText?: string; source: string; courierName?: string },
): Promise<boolean> {
  // Checked against the stored status, atomically with the write.
  const { transitioned } = await transitionDocStatusAdmin("orders", order.id, {
    allowFrom: DELIVERABLE_FROM_STATUSES,
    updates: {
      status: "delivered",
      deliveredAt: new Date(),
      deliveryStatusText: opts.statusText || "delivered",
    },
  });
  if (!transitioned) return false;
  await addDocAdmin("activity", {
    type: "order",
    message: `Order #${order.id.slice(0, 8)} status → delivered (${opts.source})`,
    orderId: order.id,
    timestamp: new Date(),
  });
  await sendDeliveredEmail(order, opts.courierName).catch((err) =>
    console.error("[mark-delivered] status email failed:", err),
  );
  if (order.userId) await processReferralRewardAdmin(order.userId);
  return true;
}
