import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/firestore-admin", () => ({ getServiceAccount: vi.fn() }));
vi.mock("@/lib/server/firebase-auth-password", () => ({ getIdentityAccessToken: vi.fn() }));

import { isSessionRevoked } from "@/lib/server/session-revocation.server";
import { ctaButton } from "@/templates/emailBase";
import { maskIpForLog } from "@/lib/worker-log";

describe("revoked admin sign-ins", () => {
  it("rejects a sign-in older than the last revocation", () => {
    expect(isSessionRevoked(1_000, 1_001, false)).toBe(true);
  });
  it("accepts a sign-in made at or after the last revocation", () => {
    expect(isSessionRevoked(1_001, 1_001, false)).toBe(false);
    expect(isSessionRevoked(2_000, 1_001, false)).toBe(false);
    expect(isSessionRevoked(2_000, null, false)).toBe(false);
  });
  it("rejects disabled accounts and tokens with no sign-in time", () => {
    expect(isSessionRevoked(2_000, null, true)).toBe(true);
    expect(isSessionRevoked(null, null, false)).toBe(true);
  });
});

describe("email button links", () => {
  it("cannot break out of the link attribute", () => {
    const html = ctaButton("Download", 'https://phlabs.co.uk/x"><a href="https://evil.example">');
    expect(html).not.toContain('"><a href="https://evil.example"');
    expect(html).toContain("&quot;&gt;&lt;a href=");
  });
});

describe("visitor addresses in logs", () => {
  it("keeps only the network part", () => {
    expect(maskIpForLog("203.0.113.77")).toBe("203.0.x.x");
    expect(maskIpForLog("2001:db8:85a3::8a2e:370:7334")).toBe("2001:db8:…");
  });
});
