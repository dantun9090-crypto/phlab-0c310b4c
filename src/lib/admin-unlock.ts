/**
 * Browser side of the admin second unlock.
 *
 * Asks the server to bind the `/admin-unlock` gate to this sign-in session,
 * then refreshes the ID token so database reads carry the proof. The secret
 * cookie is HttpOnly and is sent by the browser automatically — this code
 * never sees it.
 */
export type AdminUnlockState = 'unlocked' | 'not_configured' | 'unlock_required' | 'error';

/** Renew when less than this is left on the current grant. */
const RENEW_BEFORE_MS = 3600_000;

/** Ensure this admin session holds a valid unlock grant. Never throws. */
export async function ensureAdminUnlock(): Promise<AdminUnlockState> {
  try {
    const { auth } = await import('@/lib/firebase');
    const user = auth.currentUser;
    if (!user) return 'error';

    const current = await user.getIdTokenResult();
    const authTime = Number(current.claims['auth_time']);
    const grants = current.claims['agu'] as Record<string, unknown> | undefined;
    const expiry = grants && typeof grants === 'object' ? Number(grants[String(authTime)]) : NaN;
    if (Number.isFinite(expiry) && expiry - Date.now() > RENEW_BEFORE_MS) return 'unlocked';

    const res = await fetch('/api/admin/unlock-session', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idToken: current.token }),
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as { unlocked?: boolean; error?: string };
    if (res.status === 403 && data.error === 'unlock_required') return 'unlock_required';
    if (!res.ok) return 'error';
    if (!data.unlocked) return 'not_configured';
    // Pick up the new claim before any order data is requested.
    await user.getIdToken(true);
    return 'unlocked';
  } catch (err) {
    console.error('[admin-unlock] failed', err);
    return 'error';
  }
}
