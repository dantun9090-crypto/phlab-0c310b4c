import { describe, it, expect } from 'vitest';
import { getUserErrorMessage, getSafeGatewayMessage, MSG_CONNECTION, MSG_BAD_CREDENTIALS, MSG_BAD_EMAIL, MSG_TOO_MANY, MSG_STORAGE, MSG_FALLBACK } from './error-messages';

describe('getUserErrorMessage', () => {
  it('maps timeouts and network failures', () => {
    expect(getUserErrorMessage({ code: 'DB_TIMEOUT' })).toBe(MSG_CONNECTION);
    expect(getUserErrorMessage({ code: 'auth/network-request-failed' })).toBe(MSG_CONNECTION);
    expect(getUserErrorMessage(new TypeError('Failed to fetch'))).toBe(MSG_CONNECTION);
    expect(getUserErrorMessage({ message: 'Missing or insufficient permissions.' })).toBe(MSG_CONNECTION);
  });
  it('maps auth codes', () => {
    expect(getUserErrorMessage({ code: 'auth/wrong-password' })).toBe(MSG_BAD_CREDENTIALS);
    expect(getUserErrorMessage({ code: 'auth/user-not-found' })).toBe(MSG_BAD_CREDENTIALS);
    expect(getUserErrorMessage({ code: 'auth/invalid-email' })).toBe(MSG_BAD_EMAIL);
    expect(getUserErrorMessage({ code: 'auth/too-many-requests' })).toBe(MSG_TOO_MANY);
    expect(getUserErrorMessage({ code: 'auth/web-storage-unsupported' })).toBe(MSG_STORAGE);
  });
  it('never returns raw code for unknown errors', () => {
    expect(getUserErrorMessage({ code: 'WEIRD_CODE', message: 'WEIRD_CODE' })).toBe(MSG_FALLBACK);
  });
  it('keeps customer-safe gateway copy, maps technical', () => {
    expect(getSafeGatewayMessage({ message: 'Your card was declined.' }, 'x')).toBe('Your card was declined.');
    expect(getSafeGatewayMessage({ message: 'DB_TIMEOUT' }, 'x')).toBe(MSG_CONNECTION);
    expect(getSafeGatewayMessage({}, 'fallback')).toBe('fallback');
  });
});
