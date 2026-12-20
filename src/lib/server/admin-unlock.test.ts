/** @vitest-environment node */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/server/firestore-admin', () => ({ getServiceAccount: vi.fn() }));
vi.mock('@/lib/server/firebase-auth-password', () => ({ getIdentityAccessToken: vi.fn() }));

import {
  ADMIN_UNLOCK_TTL_MS,
  authTimeFromVerifiedToken,
  gateCookieValid,
  hasFreshGrant,
  liveGrants,
  tokenHoldsUnlock,
  withGrant,
} from './admin-unlock.server';

const NOW = 1_800_000_000_000;
const SESSION = 1_799_990_000;

describe('admin second unlock (server-side)', () => {
  it('refuses a session that does not carry the unlock cookie', () => {
    expect(gateCookieValid(null, 'secret-value')).toBe(false);
    expect(gateCookieValid('other=1', 'secret-value')).toBe(false);
    expect(gateCookieValid('admin_gate=wrong', 'secret-value')).toBe(false);
  });

  it('accepts only the exact unlock secret', () => {
    expect(gateCookieValid('a=1; admin_gate=secret-value; b=2', 'secret-value')).toBe(true);
    expect(gateCookieValid(`admin_gate=${encodeURIComponent('s3cr=t; x')}`, 's3cr=t; x')).toBe(true);
    expect(gateCookieValid('admin_gate=secret-value', '')).toBe(false);
  });

  it('grants the unlocking session 12 hours', () => {
    const grants = withGrant(undefined, SESSION, NOW);
    expect(grants).toEqual({ [String(SESSION)]: NOW + ADMIN_UNLOCK_TTL_MS });
    expect(ADMIN_UNLOCK_TTL_MS).toBe(12 * 3600_000);
  });

  it('does not treat another sign-in session as unlocked', () => {
    const grants = withGrant(undefined, SESSION, NOW);
    expect(hasFreshGrant(grants, SESSION, NOW)).toBe(true);
    expect(hasFreshGrant(grants, SESSION + 60, NOW)).toBe(false);
  });

  it('drops expired and malformed grants', () => {
    expect(liveGrants({ [String(SESSION)]: NOW - 1, bad: NOW + 5, '123': 'x' }, NOW)).toEqual({});
    expect(liveGrants(true, NOW)).toEqual({});
    expect(hasFreshGrant({ [String(SESSION)]: NOW - 1 }, SESSION, NOW)).toBe(false);
  });

  it('keeps at most five unlocked sessions per account', () => {
    let grants: unknown = {};
    for (let i = 0; i < 8; i += 1) grants = withGrant(grants, SESSION + i, NOW + i);
    expect(Object.keys(grants as object)).toHaveLength(5);
    expect(grants).toHaveProperty(String(SESSION + 7));
  });

  it('reads the sign-in time from a token payload', () => {
    const payload = btoa(JSON.stringify({ auth_time: SESSION })).replace(/=+$/, '');
    expect(authTimeFromVerifiedToken(`h.${payload}.s`)).toBe(SESSION);
    expect(authTimeFromVerifiedToken('garbage')).toBeNull();
  });

  it('accepts a server call only from a session that passed the unlock', () => {
    const token = (claims: object) => `h.${btoa(JSON.stringify(claims)).replace(/=+$/, '')}.s`;
    const live = { [String(SESSION)]: NOW + 60_000 };
    expect(tokenHoldsUnlock(token({ auth_time: SESSION, agu: live }), NOW)).toBe(true);
    // No grant, a grant for another sign-in, an expired grant, a broken token.
    expect(tokenHoldsUnlock(token({ auth_time: SESSION }), NOW)).toBe(false);
    expect(tokenHoldsUnlock(token({ auth_time: SESSION + 60, agu: live }), NOW)).toBe(false);
    expect(tokenHoldsUnlock(token({ auth_time: SESSION, agu: { [String(SESSION)]: NOW - 1 } }), NOW)).toBe(false);
    expect(tokenHoldsUnlock('garbage', NOW)).toBe(false);
  });
});
