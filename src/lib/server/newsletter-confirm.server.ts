/**
 * Tokenised newsletter actions (double opt-in + one-click style unsubscribe).
 *
 * Nobody can add or remove an address they do not control: a sign-up only
 * emails a confirmation link to the address itself, and the marketing list is
 * touched only when a single-use token from that email is presented.
 *
 * Token documents live in collections no browser can read or write (default
 * deny in firestore.rules). Server-only.
 */
import {
  addDocAdmin,
  getDocAdmin,
  listDocsAdmin,
  updateDocAdmin,
} from "@/lib/server/firestore-admin";
import { sha256Hex } from "@/lib/server/order-token.server";

const SITE_ORIGIN = "https://phlabs.co.uk";
const CONFIRM_COLLECTION = "newsletterConfirmations";
const UNSUBSCRIBE_COLLECTION = "newsletterUnsubscribeTokens";
const REQUEST_COLLECTION = "newsletterConfirmRequests";

/** A confirmation link stays valid for 7 days. */
export const CONFIRM_TTL_MS = 7 * 24 * 3600_000;
/** At most one confirmation email per address in this window. */
export const RESEND_WINDOW_MS = 24 * 3600_000;

const TOKEN_RE = /^[a-f0-9]{64}$/;

export type TokenActionResult = "ok" | "invalid" | "expired";

function newToken(): string {
  return (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
}

function toMs(v: unknown): number {
  if (v instanceof Date) return v.getTime();
  return Date.parse(String(v ?? ""));
}

/** Pure check: may a new confirmation email be sent to this address now? */
export function canSendConfirmation(lastSentAt: unknown, nowMs: number): boolean {
  const last = toMs(lastSentAt);
  return !Number.isFinite(last) || nowMs - last >= RESEND_WINDOW_MS;
}

/** Pure check: is a stored confirmation token usable right now? */
export function confirmationState(
  doc: { used?: unknown; createdAt?: unknown } | null,
  nowMs: number,
): TokenActionResult {
  if (!doc || doc.used === true) return "invalid";
  const created = toMs(doc.createdAt);
  if (!Number.isFinite(created) || nowMs - created > CONFIRM_TTL_MS) return "expired";
  return "ok";
}

function confirmationEmailHtml(confirmUrl: string, unsubscribeUrl: string): string {
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a">
<h2 style="margin:0 0 12px">Please confirm your email</h2>
<p>Someone asked for PH Labs research updates to be sent to this address. If it was you, confirm below.</p>
<p style="margin:24px 0"><a href="${confirmUrl}" style="background:#10b981;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Confirm subscription</a></p>
<p style="font-size:13px;color:#475569">If you didn't request this, ignore this email — you will not be added to the list.</p>
<p style="font-size:13px;color:#475569">Changed your mind later? <a href="${unsubscribeUrl}" style="color:#475569">Unsubscribe this address</a>.</p>
<p style="font-size:12px;color:#64748b">For Research Use Only. Not for Human Consumption.</p>
</div>`;
}

/**
 * Start double opt-in for `email`: store single-use tokens and email the
 * confirmation link to that address. Sends at most one email per address
 * per day. Returns whether an email was queued.
 */
export async function requestNewsletterConfirmation(email: string, source: string): Promise<boolean> {
  const requestId = await sha256Hex(email);
  const now = new Date();
  const previous = await getDocAdmin(REQUEST_COLLECTION, requestId);
  if (previous && !canSendConfirmation(previous.lastSentAt, now.getTime())) return false;

  const confirmToken = newToken();
  const unsubscribeToken = newToken();
  await addDocAdmin(CONFIRM_COLLECTION, { email, source, createdAt: now, used: false }, confirmToken);
  await addDocAdmin(UNSUBSCRIBE_COLLECTION, { email, createdAt: now }, unsubscribeToken);
  if (previous) await updateDocAdmin(REQUEST_COLLECTION, requestId, { lastSentAt: now });
  else await addDocAdmin(REQUEST_COLLECTION, { lastSentAt: now }, requestId);

  await addDocAdmin("mail", {
    to: email,
    message: {
      subject: "Confirm your subscription — PH Labs",
      html: confirmationEmailHtml(
        `${SITE_ORIGIN}/api/public/newsletter-confirm?t=${confirmToken}`,
        `${SITE_ORIGIN}/api/public/newsletter-unsubscribe?t=${unsubscribeToken}`,
      ),
    },
    createdAt: now,
    source: "public:newsletter-confirm",
  });
  return true;
}

async function subscriberDocs(email: string): Promise<Array<Record<string, unknown> & { id: string }>> {
  return listDocsAdmin("emailSubscribers", { where: { field: "email", value: email }, limit: 50 }).catch(() => []);
}

/** Record on the stored sign-ups that the address owner confirmed. */
export async function markSubscriberConfirmed(email: string): Promise<void> {
  const at = new Date().toISOString();
  for (const row of await subscriberDocs(email)) {
    if (row.confirmedAt) continue;
    await updateDocAdmin("emailSubscribers", row.id, { confirmedAt: at }).catch(() => undefined);
  }
}

/** Read-only look at a confirmation token (for the confirm page). */
export async function peekConfirmation(token: string): Promise<TokenActionResult> {
  if (!TOKEN_RE.test(token)) return "invalid";
  return confirmationState(await getDocAdmin(CONFIRM_COLLECTION, token), Date.now());
}

/** Redeem a confirmation token: the address joins the marketing list. */
export async function confirmNewsletterToken(token: string): Promise<TokenActionResult> {
  if (!TOKEN_RE.test(token)) return "invalid";
  const doc = await getDocAdmin(CONFIRM_COLLECTION, token);
  const state = confirmationState(doc, Date.now());
  if (state !== "ok" || !doc) return state;
  const email = String(doc.email ?? "").trim().toLowerCase();
  if (!email) return "invalid";

  await updateDocAdmin(CONFIRM_COLLECTION, token, { used: true, confirmedAt: new Date() });
  const { subscribeEmails } = await import("@/lib/klaviyo.server");
  await subscribeEmails([{ email, source: String(doc.source ?? "newsletter") }]);
  const at = new Date().toISOString();
  for (const row of await subscriberDocs(email)) {
    await updateDocAdmin("emailSubscribers", row.id, { confirmedAt: at, klaviyoSyncedAt: at }).catch(
      () => undefined,
    );
  }
  return "ok";
}

/** Read-only look at an unsubscribe token (for the unsubscribe page). */
export async function peekUnsubscribe(token: string): Promise<TokenActionResult> {
  if (!TOKEN_RE.test(token)) return "invalid";
  return (await getDocAdmin(UNSUBSCRIBE_COLLECTION, token)) ? "ok" : "invalid";
}

/** Redeem an unsubscribe token: suppress only the address it was issued to. */
export async function unsubscribeByToken(token: string): Promise<TokenActionResult> {
  if (!TOKEN_RE.test(token)) return "invalid";
  const doc = await getDocAdmin(UNSUBSCRIBE_COLLECTION, token);
  if (!doc) return "invalid";
  const email = String(doc.email ?? "").trim().toLowerCase();
  if (!email) return "invalid";

  const { unsubscribeEmails } = await import("@/lib/klaviyo.server");
  await unsubscribeEmails([email]);
  const at = new Date().toISOString();
  const rows = await subscriberDocs(email);
  for (const row of rows) {
    await updateDocAdmin("emailSubscribers", row.id, { status: "unsubscribed", klaviyoUnsubscribedAt: at }).catch(
      () => undefined,
    );
  }
  // A customer who never joined the newsletter has no sign-up to mark: keep
  // the opt-out on record so "all customers" campaigns skip the address too.
  if (rows.length === 0) {
    await addDocAdmin("emailSubscribers", {
      email,
      status: "unsubscribed",
      source: "unsubscribe-link",
      subscribedAt: at,
      timestamp: at,
      klaviyoUnsubscribedAt: at,
    });
  }
  await updateDocAdmin(UNSUBSCRIBE_COLLECTION, token, { lastUsedAt: new Date() }).catch(() => undefined);
  return "ok";
}

/**
 * Unsubscribe link for a campaign email to `email`. One stable link per
 * address (derived from a server secret), so repeated campaigns do not pile
 * up token documents.
 */
export async function unsubscribeUrlFor(email: string): Promise<string> {
  const clean = email.trim().toLowerCase();
  const secret = process.env.CRON_SECRET || "";
  const token = secret ? await sha256Hex(`newsletter-unsub|${clean}|${secret}`) : newToken();
  if (!secret || !(await getDocAdmin(UNSUBSCRIBE_COLLECTION, token))) {
    await addDocAdmin(UNSUBSCRIBE_COLLECTION, { email: clean, createdAt: new Date() }, token);
  }
  return `${SITE_ORIGIN}/api/public/newsletter-unsubscribe?t=${token}`;
}
