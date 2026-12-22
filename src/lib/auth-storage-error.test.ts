import { describe, expect, it } from 'vitest';

import { isAuthStorageError, isWrongPasswordError } from './auth-storage-error';

describe('isAuthStorageError', () => {
  it('treats a hung IndexedDB (DB_TIMEOUT) as a device storage failure', () => {
    expect(isAuthStorageError(new Error('DB_TIMEOUT'))).toBe(true);
  });

  it('treats full-disk and unsupported-storage errors as storage failures', () => {
    expect(isAuthStorageError({ name: 'QuotaExceededError', message: '' })).toBe(true);
    expect(isAuthStorageError({ code: 'auth/web-storage-unsupported' })).toBe(true);
    expect(isAuthStorageError(new Error('Encountered full disk while opening backing store'))).toBe(true);
  });

  it('never treats a wrong password as a storage failure', () => {
    expect(isAuthStorageError({ code: 'auth/invalid-credential', message: 'Firebase: Error (auth/invalid-credential).' })).toBe(false);
    expect(isAuthStorageError({ code: 'auth/too-many-requests', message: 'x' })).toBe(false);
    expect(isAuthStorageError(null)).toBe(false);
  });
});

describe('isBrokenMarkLive', () => {
  const NOW = 1_800_000_000_000;
  it('skips IndexedDB for 12 hours after it failed a sign-in', async () => {
    const { isBrokenMarkLive } = await import('./auth-storage-error');
    expect(isBrokenMarkLive(String(NOW - 60_000), NOW)).toBe(true);
    expect(isBrokenMarkLive(String(NOW - 13 * 3600_000), NOW)).toBe(false);
  });
  it('ignores a missing or malformed mark', async () => {
    const { isBrokenMarkLive } = await import('./auth-storage-error');
    expect(isBrokenMarkLive(null, NOW)).toBe(false);
    expect(isBrokenMarkLive('abc', NOW)).toBe(false);
  });
});

describe('isWrongPasswordError', () => {
  it('recognises a wrong current password in both Firebase spellings', () => {
    expect(isWrongPasswordError({ code: 'auth/invalid-credential' })).toBe(true);
    expect(isWrongPasswordError({ code: 'auth/wrong-password' })).toBe(true);
  });
  it('does not blame the password for other failures', () => {
    expect(isWrongPasswordError({ code: 'auth/network-request-failed' })).toBe(false);
    expect(isWrongPasswordError(new Error('DB_TIMEOUT'))).toBe(false);
  });
});
