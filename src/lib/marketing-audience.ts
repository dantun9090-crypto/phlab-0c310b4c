/**
 * Who a marketing campaign may be sent to.
 *
 * Built from the stored newsletter sign-ups so the server, not the browser,
 * decides: an address that opted out never receives a campaign, and the
 * "subscribers" audience only contains sign-ups confirmed by the address owner.
 */
import { isConfirmedForMarketing } from "./newsletter-consent";

export interface SubscriberRow {
  email?: unknown;
  status?: unknown;
  deleted?: unknown;
  confirmedAt?: unknown;
  __createTime?: unknown;
}

export interface MarketingAudience {
  /** Addresses that opted out (and have no newer active sign-up). */
  suppressed: Set<string>;
  /** Addresses with an active, owner-confirmed newsletter sign-up. */
  confirmed: Set<string>;
}

export type CampaignAudience = "subscribers" | "customers";

const normalise = (email: unknown): string => String(email ?? "").trim().toLowerCase();

/** Split stored sign-ups into opted-out and confirmed addresses. */
export function buildMarketingAudience(rows: SubscriberRow[]): MarketingAudience {
  const active = new Set<string>();
  const inactive = new Set<string>();
  const confirmed = new Set<string>();
  for (const row of rows) {
    const email = normalise(row.email);
    if (!email) continue;
    const isActive = String(row.status ?? "active").toLowerCase() === "active" && !row.deleted;
    if (!isActive) {
      inactive.add(email);
      continue;
    }
    active.add(email);
    if (isConfirmedForMarketing(row)) confirmed.add(email);
  }
  // Same convention as the Klaviyo sync: an active sign-up wins over an opt-out.
  const suppressed = new Set([...inactive].filter((email) => !active.has(email)));
  return { suppressed, confirmed };
}

/** Drop recipients a campaign must not reach; reports how many were dropped. */
export function filterMarketingRecipients<T extends { email: string }>(
  recipients: T[],
  lists: MarketingAudience,
  audience?: CampaignAudience,
): { allowed: T[]; skippedUnsubscribed: number; skippedUnconfirmed: number } {
  const allowed: T[] = [];
  let skippedUnsubscribed = 0;
  let skippedUnconfirmed = 0;
  for (const recipient of recipients) {
    const email = normalise(recipient.email);
    if (lists.suppressed.has(email)) skippedUnsubscribed++;
    else if (audience === "subscribers" && !lists.confirmed.has(email)) skippedUnconfirmed++;
    else allowed.push(recipient);
  }
  return { allowed, skippedUnsubscribed, skippedUnconfirmed };
}
