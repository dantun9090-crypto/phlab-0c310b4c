import { afterEach, describe, expect, it, vi } from 'vitest';
import { isValidAppCheckToken } from '../src/lib/server/app-check.server';
import { runPostcodeLookup } from '../src/lib/postcode-lookup.server';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.unstubAllEnvs();
});

const b64 = (v: string | ArrayBuffer) =>
  Buffer.from(typeof v === 'string' ? v : new Uint8Array(v)).toString('base64url');

describe('paid address lookup needs proof the request comes from the shop', () => {
  it('uses only the free lookup without that proof', async () => {
    vi.stubEnv('IDEAL_POSTCODES_API_KEY', 'paid-key');
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (url: string) => {
      calls.push(new URL(url).host);
      return new Response(JSON.stringify({ result: { post_town: 'LONDON' } }));
    }) as unknown as typeof fetch;

    const result = await runPostcodeLookup('SW1A 2AA', { allowPaid: false });

    expect(result.mode).toBe('outcode');
    expect(calls).toEqual(['api.postcodes.io']);
  });

  it('accepts a genuine token and refuses missing, forged, expired or other-app ones', async () => {
    const algorithm = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
    const pair = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'k1' }] }))) as unknown as typeof fetch;

    const sign = async (over: Record<string, unknown> = {}) => {
      const body = `${b64(JSON.stringify({ alg: 'RS256', kid: 'k1' }))}.${b64(JSON.stringify({
        iss: 'https://firebaseappcheck.googleapis.com/1070409753291',
        aud: ['projects/1070409753291'],
        sub: '1:1070409753291:web:8bf1e58130fbe23e66f14e',
        exp: Math.floor(Date.now() / 1000) + 600,
        ...over,
      }))}`;
      const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(body));
      return `${body}.${b64(signature)}`;
    };

    const genuine = await sign();
    expect(await isValidAppCheckToken(genuine)).toBe(true);
    expect(await isValidAppCheckToken('')).toBe(false);
    expect(await isValidAppCheckToken(`${genuine.slice(0, genuine.lastIndexOf('.'))}.${b64('forged')}`)).toBe(false);
    expect(await isValidAppCheckToken(await sign({ exp: 1 }))).toBe(false);
    expect(await isValidAppCheckToken(await sign({ sub: '1:1070409753291:web:other' }))).toBe(false);
  });
});
