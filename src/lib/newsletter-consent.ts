/**
 * Newsletter consent rule shared by the sign-up flow and the Klaviyo sync.
 *
 * A sign-up only counts as marketing consent once the address owner has
 * confirmed it from their own inbox (double opt-in). Sign-ups stored before
 * the confirmation flow existed are kept as they were.
 */

/** Sign-ups created before this moment predate email confirmation. */
export const NEWSLETTER_CONFIRM_CUTOVER_MS = Date.parse("2026-12-19T00:00:00Z");

export interface SubscriberConsentFields {
  /** Set server-side when the address owner confirmed from their inbox. */
  confirmedAt?: unknown;
  /** Server-set document creation time (cannot be chosen by the visitor). */
  __createTime?: unknown;
}

/** Whether a stored sign-up may be passed on to the marketing list. */
export function isConfirmedForMarketing(doc: SubscriberConsentFields): boolean {
  if (doc.confirmedAt) return true;
  const created = Date.parse(String(doc.__createTime ?? ""));
  return Number.isFinite(created) && created < NEWSLETTER_CONFIRM_CUTOVER_MS;
}
