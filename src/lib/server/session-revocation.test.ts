import { describe, expect, it } from 'vitest';
import { isSessionRevoked } from './session-revocation.server';

describe('isSessionRevoked', () => {
  it('keeps a sign-in made after the last revocation', () => {
    expect(isSessionRevoked(2000, 1000, false)).toBe(false);
  });
  it('keeps a sign-in made in the same second as the revocation', () => {
    expect(isSessionRevoked(1000, 1000, false)).toBe(false);
  });
  it('refuses a sign-in made before a password change or log-out-everywhere', () => {
    expect(isSessionRevoked(999, 1000, false)).toBe(true);
  });
  it('refuses any sign-in on a disabled (deactivated) account', () => {
    expect(isSessionRevoked(2000, 1000, true)).toBe(true);
  });
  it('keeps a sign-in when the account was never revoked', () => {
    expect(isSessionRevoked(2000, null, false)).toBe(false);
  });
});
