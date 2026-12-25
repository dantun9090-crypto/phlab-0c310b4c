/**
 * Cross-server claim on the post-publish refresh.
 *
 * The site runs on many short-lived server instances, and the refresh itself
 * requests every page, which wakes more of them. Without a shared claim each
 * one started its own refresh and purged the edge cache again.
 */

/** How long one instance holds the refresh before another may take over. */
export const INVALIDATION_CLAIM_TTL_MS = 3 * 60_000;

export interface InvalidationClaimFields {
  invalidationClaimBuildId?: unknown;
  invalidationClaimedAt?: unknown;
}

/** True while another instance holds a fresh claim on this build's refresh. */
export function isInvalidationClaimed(
  state: InvalidationClaimFields | null | undefined,
  buildId: string,
  nowMs: number,
): boolean {
  if (!state || state.invalidationClaimBuildId !== buildId) return false;
  const claimedAt = Date.parse(String(state.invalidationClaimedAt ?? ''));
  return Number.isFinite(claimedAt) && nowMs - claimedAt >= 0 && nowMs - claimedAt < INVALIDATION_CLAIM_TTL_MS;
}
