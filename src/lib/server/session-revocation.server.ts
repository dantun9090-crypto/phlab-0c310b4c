/**
 * Server-only check that a verified Firebase ID token still belongs to a live
 * sign-in. The local verifier checks signature and expiry only, so a token
 * issued before a password change or "log out everywhere" keeps passing until
 * it expires (up to an hour). Use this on the few actions where that window
 * matters; it costs one Identity Toolkit call and fails closed.
 *
 * `sessionState` is the same check for customer-facing payment actions: it
 * answers "unknown" instead of throwing when the lookup itself fails, so an
 * outage at the sign-in provider never blocks a payment. Only a sign-in that
 * is positively revoked or disabled is refused.
 */
import { getServiceAccount } from "@/lib/server/firestore-admin";
import { getIdentityAccessToken } from "@/lib/server/firebase-auth-password";
import { authTimeFromVerifiedToken } from "@/lib/server/admin-unlock.server";

/** True when the sign-in at `authTimeSec` was revoked or the account is disabled. */
export function isSessionRevoked(
  authTimeSec: number | null,
  validSinceSec: number | null,
  disabled: boolean,
): boolean {
  if (disabled) return true;
  if (authTimeSec === null) return true;
  return validSinceSec !== null && authTimeSec < validSinceSec;
}

export type SessionState = "live" | "revoked" | "unknown";

interface AccountState {
  validSince: number | null;
  disabled: boolean;
}

/** Looks the account up; null when it cannot be read or does not exist. */
async function lookupAccountState(uid: string): Promise<AccountState | null> {
  try {
    const acct = getServiceAccount();
    const token = await getIdentityAccessToken();
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${acct.project_id}/accounts:lookup`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ localId: [uid] }),
      },
    );
    if (!res.ok) return null;
    const user = ((await res.json()) as { users?: Array<{ validSince?: string; disabled?: boolean }> })
      .users?.[0];
    if (!user) return null;
    const validSince = Number(user.validSince);
    return {
      validSince: user.validSince && Number.isFinite(validSince) ? validSince : null,
      disabled: user.disabled === true,
    };
  } catch {
    return null;
  }
}

/**
 * Throws `session_revoked` when the token's sign-in predates the account's
 * last revocation or the account is disabled, and `session_check_failed`
 * when the account cannot be looked up.
 */
export async function assertSessionNotRevoked(uid: string, idToken: string): Promise<void> {
  const state = await lookupAccountState(uid);
  if (!state) throw new Error("session_check_failed");
  if (isSessionRevoked(authTimeFromVerifiedToken(idToken), state.validSince, state.disabled)) {
    throw new Error("session_revoked");
  }
}

// Short per-isolate memory so a status poll every few seconds costs one
// lookup a minute, not one per poll. Keyed by sign-in, so a new sign-in is
// always checked afresh.
const STATE_TTL_MS = 60_000;
const STATE_CACHE_MAX = 500;
const stateCache = new Map<string, { state: SessionState; expiresAt: number }>();

/**
 * "revoked" when the sign-in behind `idToken` was cancelled (password change,
 * "log out everywhere") or the account is disabled; "unknown" when that could
 * not be established. Never throws.
 */
export async function sessionState(uid: string, idToken: string): Promise<SessionState> {
  const authTime = authTimeFromVerifiedToken(idToken);
  if (authTime === null) return "unknown";
  const key = `${uid}:${authTime}`;
  const now = Date.now();
  const hit = stateCache.get(key);
  if (hit && hit.expiresAt > now) return hit.state;

  const account = await lookupAccountState(uid);
  if (!account) return "unknown";
  const state: SessionState = isSessionRevoked(authTime, account.validSince, account.disabled)
    ? "revoked"
    : "live";
  if (stateCache.size >= STATE_CACHE_MAX) stateCache.clear();
  stateCache.set(key, { state, expiresAt: now + STATE_TTL_MS });
  return state;
}
