/**
 * Server-side enforcement of the admin second unlock.
 *
 * The `/admin-unlock` gate (src/server.ts) sets an HttpOnly `admin_gate`
 * cookie in the browser that typed the unlock secret. That cookie never
 * reaches Firestore, so on its own it only hides the admin screens. Here the
 * unlock is turned into something the database can check: once this browser
 * proves it holds the cookie, the signed-in admin's account receives a
 * short-lived custom claim bound to THIS sign-in session, and firestore.rules
 * refuses admin reads of orders, customers and invoices without it.
 *
 * Claim shape: `agu: { "<auth_time seconds>": <expiry epoch ms> }`.
 * A token minted from any other sign-in of the same account (a different
 * `auth_time`) does not match and reads nothing.
 *
 * Server-only.
 */
import { getServiceAccount } from "@/lib/server/firestore-admin";
import { getIdentityAccessToken } from "@/lib/server/firebase-auth-password";
import { constantTimeEqual } from "@/lib/server/order-token.server";

/** Name of the custom claim checked by firestore.rules. */
export const ADMIN_UNLOCK_CLAIM = "agu";
/** Matches the `admin_gate` cookie lifetime (12 h). */
export const ADMIN_UNLOCK_TTL_MS = 12 * 3600_000;
/** A grant with more than this left is reused instead of re-issued. */
export const ADMIN_UNLOCK_RENEW_BEFORE_MS = 3600_000;
/** Concurrent unlocked sign-in sessions kept per account. */
const MAX_SESSIONS = 5;

export type UnlockGrants = Record<string, number>;

/** True when the request carries the `admin_gate` cookie matching the secret. */
export function gateCookieValid(cookieHeader: string | null | undefined, secret: string): boolean {
  if (!secret) return false;
  const match = /(?:^|;\s*)admin_gate=([^;]+)/.exec(cookieHeader ?? "");
  if (!match?.[1]) return false;
  let supplied = "";
  try {
    supplied = decodeURIComponent(match[1]);
  } catch {
    return false;
  }
  return constantTimeEqual(supplied, secret);
}

/** Keep only well-formed, unexpired grants. */
export function liveGrants(existing: unknown, nowMs: number): UnlockGrants {
  const out: UnlockGrants = {};
  if (!existing || typeof existing !== "object" || Array.isArray(existing)) return out;
  for (const [key, value] of Object.entries(existing as Record<string, unknown>)) {
    if (/^\d{1,12}$/.test(key) && typeof value === "number" && value > nowMs) out[key] = value;
  }
  return out;
}

/** Whether this sign-in session already holds a grant that is not about to expire. */
export function hasFreshGrant(existing: unknown, authTimeSec: number, nowMs: number): boolean {
  const expiry = liveGrants(existing, nowMs)[String(authTimeSec)];
  return typeof expiry === "number" && expiry - nowMs > ADMIN_UNLOCK_RENEW_BEFORE_MS;
}

/** Grants after unlocking the session that signed in at `authTimeSec`. */
export function withGrant(existing: unknown, authTimeSec: number, nowMs: number): UnlockGrants {
  const grants = liveGrants(existing, nowMs);
  grants[String(authTimeSec)] = nowMs + ADMIN_UNLOCK_TTL_MS;
  // Keep the claim small: drop the grants closest to expiry first.
  const kept = Object.entries(grants)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_SESSIONS);
  return Object.fromEntries(kept);
}

/** `auth_time` (seconds) from an ID token whose signature was already verified. */
export function authTimeFromVerifiedToken(idToken: string): number | null {
  try {
    const part = idToken.split(".")[1] ?? "";
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    const authTime = (JSON.parse(json) as { auth_time?: unknown }).auth_time;
    return typeof authTime === "number" && Number.isFinite(authTime) ? Math.floor(authTime) : null;
  } catch {
    return null;
  }
}

/**
 * Whether the sign-in session behind an already-verified ID token holds a
 * live unlock grant (the same test firestore.rules applies to `agu`).
 */
export function tokenHoldsUnlock(idToken: string, nowMs: number): boolean {
  try {
    const part = idToken.split(".")[1] ?? "";
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))) as Record<string, unknown>;
    const authTime = payload["auth_time"];
    if (typeof authTime !== "number" || !Number.isFinite(authTime)) return false;
    return typeof liveGrants(payload[ADMIN_UNLOCK_CLAIM], nowMs)[String(Math.floor(authTime))] === "number";
  } catch {
    return false;
  }
}

async function identityFetch(path: string, body: Record<string, unknown>): Promise<Response> {
  const acct = getServiceAccount();
  const token = await getIdentityAccessToken();
  return fetch(`https://identitytoolkit.googleapis.com/v1/projects/${acct.project_id}/${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function readCustomClaims(uid: string): Promise<Record<string, unknown>> {
  const res = await identityFetch("accounts:lookup", { localId: [uid] });
  if (!res.ok) throw new Error(`claims_lookup_failed_${res.status}`);
  const data = (await res.json()) as { users?: Array<{ customAttributes?: string }> };
  const raw = data.users?.[0]?.customAttributes;
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Record on the account that the sign-in session `authTimeSec` passed the
 * second unlock. Other custom claims are preserved. Returns the grant expiry
 * and whether a new grant had to be written.
 */
export async function grantAdminUnlock(
  uid: string,
  authTimeSec: number,
): Promise<{ expiresAt: number; renewed: boolean }> {
  const now = Date.now();
  const claims = await readCustomClaims(uid);
  const existing = claims[ADMIN_UNLOCK_CLAIM];
  if (hasFreshGrant(existing, authTimeSec, now)) {
    return { expiresAt: liveGrants(existing, now)[String(authTimeSec)] ?? now, renewed: false };
  }
  const grants = withGrant(existing, authTimeSec, now);
  const res = await identityFetch("accounts:update", {
    localId: uid,
    customAttributes: JSON.stringify({ ...claims, [ADMIN_UNLOCK_CLAIM]: grants }),
  });
  if (!res.ok) throw new Error(`claims_update_failed_${res.status}`);
  return { expiresAt: grants[String(authTimeSec)] ?? now, renewed: true };
}
