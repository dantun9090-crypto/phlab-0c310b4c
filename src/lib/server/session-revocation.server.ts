/**
 * Server-only check that a verified Firebase ID token still belongs to a live
 * sign-in. The local verifier checks signature and expiry only, so a token
 * issued before a password change or "log out everywhere" keeps passing until
 * it expires (up to an hour). Use this on the few actions where that window
 * matters; it costs one Identity Toolkit call and fails closed.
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

/**
 * Throws `session_revoked` when the token's sign-in predates the account's
 * last revocation or the account is disabled, and `session_check_failed`
 * when the account cannot be looked up.
 */
export async function assertSessionNotRevoked(uid: string, idToken: string): Promise<void> {
  let user: { validSince?: string; disabled?: boolean } | undefined;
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
    if (!res.ok) throw new Error(`lookup_${res.status}`);
    user = ((await res.json()) as { users?: Array<{ validSince?: string; disabled?: boolean }> }).users?.[0];
  } catch {
    throw new Error("session_check_failed");
  }
  if (!user) throw new Error("session_check_failed");
  const validSince = Number(user.validSince);
  const revoked = isSessionRevoked(
    authTimeFromVerifiedToken(idToken),
    user.validSince && Number.isFinite(validSince) ? validSince : null,
    user.disabled === true,
  );
  if (revoked) throw new Error("session_revoked");
}
