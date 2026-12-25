import { describe, expect, it } from "vitest";
import { INVALIDATION_CLAIM_TTL_MS, isInvalidationClaimed } from "../src/lib/post-publish-claim";

const NOW = Date.parse("2026-12-25T14:00:00Z");
const claim = (ageMs: number, buildId = "b2") => ({
  invalidationClaimBuildId: buildId,
  invalidationClaimedAt: new Date(NOW - ageMs).toISOString(),
});

describe("post-publish refresh claim", () => {
  it("blocks a second refresh of the same build while the claim is fresh", () => {
    expect(isInvalidationClaimed(claim(10_000), "b2", NOW)).toBe(true);
  });
  it("lets another instance take over after 3 minutes", () => {
    expect(INVALIDATION_CLAIM_TTL_MS).toBe(180_000);
    expect(isInvalidationClaimed(claim(180_000), "b2", NOW)).toBe(false);
  });
  it("does not block a newer build", () => {
    expect(isInvalidationClaimed(claim(10_000, "b1"), "b2", NOW)).toBe(false);
  });
  it("treats a missing or unreadable claim as free", () => {
    expect(isInvalidationClaimed(null, "b2", NOW)).toBe(false);
    expect(isInvalidationClaimed({ invalidationClaimBuildId: "b2", invalidationClaimedAt: "x" }, "b2", NOW)).toBe(false);
  });
});
