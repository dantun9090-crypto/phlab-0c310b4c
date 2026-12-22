import { describe, expect, it } from "vitest";

import { generateReadablePassword, TEMP_PASSWORD_RANDOM_CHARS } from "./firebase-auth-password";

describe("generateReadablePassword", () => {
  it("carries at least 80 bits of randomness in an unambiguous alphabet", () => {
    expect(TEMP_PASSWORD_RANDOM_CHARS).toBeGreaterThanOrEqual(16);
    for (let i = 0; i < 200; i++) {
      const pw = generateReadablePassword();
      expect(pw).toMatch(/\d/);
      expect(pw).toMatch(/^[A-Z][a-z]+(-[A-HJ-NP-Z2-9]{4}){4}$/);
    }
  });

  it("does not repeat across many draws", () => {
    const seen = new Set(Array.from({ length: 2000 }, () => generateReadablePassword()));
    expect(seen.size).toBe(2000);
  });
});
