/**
 * Private order-link token checks, shared by the public order endpoints.
 *
 * A guest order carries the SHA-256 hash of a one-time high-entropy token
 * (`paymentTokenHash`, kept read-only as `statusTokenHash` once the payment
 * settles). Holding the raw token proves the caller placed the order — a
 * typed email address or a guessed order number never does.
 *
 * Mirrors the guard in src/lib/payments/dispatch.server.ts. Server-only.
 */

/** SHA-256 of `raw`, lowercase hex. */
export async function sha256Hex(raw: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time string comparison. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * True when `rawToken` hashes to the order's live or burned token hash.
 * A missing token or an order without any stored hash never matches.
 */
export async function orderTokenMatches(
  rawToken: string | null | undefined,
  order: Record<string, unknown> | null | undefined,
): Promise<boolean> {
  if (!rawToken || typeof rawToken !== "string" || rawToken.length < 32 || rawToken.length > 256) return false;
  if (!order) return false;
  const candidate = await sha256Hex(rawToken);
  let matched = false;
  for (const stored of [order["paymentTokenHash"], order["statusTokenHash"]]) {
    if (typeof stored === "string" && stored && constantTimeEqual(candidate, stored)) matched = true;
  }
  return matched;
}

/**
 * Whether a caller may see or act on an order through a public endpoint:
 * the signed-in owner, or whoever holds the order's private token.
 */
export async function callerOwnsOrder(
  order: Record<string, unknown> | null | undefined,
  caller: { uid?: string | null; token?: string | null },
): Promise<boolean> {
  if (!order) return false;
  const owner = order["userId"];
  const ownerUid = typeof owner === "string" && owner ? owner : null;
  if (ownerUid && caller.uid && ownerUid === caller.uid) return true;
  return orderTokenMatches(caller.token, order);
}
