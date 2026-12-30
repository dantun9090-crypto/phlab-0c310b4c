/**
 * Verifies a Firebase App Check token: proof that a request comes from this
 * shop's own web app running in a real browser (reCAPTCHA Enterprise), not
 * from a script. Works for signed-out visitors, so guest checkout can use it.
 *
 * Web Crypto only (Cloudflare Workers compatible).
 */
const JWKS_URL = 'https://firebaseappcheck.googleapis.com/v1/jwks';
const PROJECT_NUMBER = '1070409753291';
const WEB_APP_ID = '1:1070409753291:web:8bf1e58130fbe23e66f14e';

let cachedKeys: { keys: Map<string, CryptoKey>; expiresAt: number } | null = null;

function bytes(part: string): Uint8Array<ArrayBuffer> {
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const json = <T,>(part: string): T => JSON.parse(new TextDecoder().decode(bytes(part))) as T;

async function publicKeys(): Promise<Map<string, CryptoKey>> {
  if (cachedKeys && cachedKeys.expiresAt > Date.now()) return cachedKeys.keys;
  const res = await fetch(JWKS_URL, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`app_check_jwks_${res.status}`);
  const jwks = (await res.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
  const keys = new Map<string, CryptoKey>();
  for (const jwk of jwks.keys ?? []) {
    if (!jwk.kid) continue;
    keys.set(
      jwk.kid,
      await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']),
    );
  }
  cachedKeys = { keys, expiresAt: Date.now() + 60 * 60 * 1000 };
  return keys;
}

/** False for a missing, forged, expired or other-app token; never throws. */
export async function isValidAppCheckToken(token: string | null | undefined): Promise<boolean> {
  try {
    const [h, p, s, extra] = String(token || '').split('.');
    if (!h || !p || !s || extra !== undefined) return false;
    const header = json<{ alg?: string; kid?: string }>(h);
    const claims = json<{ iss?: string; aud?: string[]; sub?: string; exp?: number }>(p);
    if (header.alg !== 'RS256' || !header.kid) return false;
    if (claims.iss !== `https://firebaseappcheck.googleapis.com/${PROJECT_NUMBER}`) return false;
    if (!Array.isArray(claims.aud) || !claims.aud.includes(`projects/${PROJECT_NUMBER}`)) return false;
    if (claims.sub !== WEB_APP_ID) return false;
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= Date.now()) return false;
    const key = (await publicKeys()).get(header.kid);
    if (!key) return false;
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(s), new TextEncoder().encode(`${h}.${p}`));
  } catch {
    return false;
  }
}
