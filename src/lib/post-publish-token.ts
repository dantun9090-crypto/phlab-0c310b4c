import { timingSafeEqualStr } from '@/lib/timing-safe-equal';

/** Header carrying the server-issued proof on the post-publish trigger call. */
export const POST_PUBLISH_TRIGGER_HEADER = 'x-phl-publish-trigger';

/**
 * Proof that a post-publish trigger call was made by the site's own server:
 * an HMAC of the build id under a server-held secret. The raw secret never
 * travels in a request, and a proof for one build is useless for the next.
 */
export async function postPublishTriggerToken(secret: string, buildId: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`post-publish:${buildId}`));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * True only when `provided` is the proof for this build. A missing secret or
 * a missing header is always a refusal — the endpoint never fails open.
 */
export async function isPostPublishTriggerAuthorized(
  provided: string | null | undefined,
  secret: string | null | undefined,
  buildId: string,
): Promise<boolean> {
  if (!provided || !secret) return false;
  const expected = await postPublishTriggerToken(secret, buildId);
  return timingSafeEqualStr(provided, expected);
}
