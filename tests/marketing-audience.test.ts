import { describe, expect, it } from "vitest";
import { buildMarketingAudience, filterMarketingRecipients } from "../src/lib/marketing-audience";

const OLD = "2026-06-01T00:00:00Z"; // before email confirmation existed
const NEW = "2026-12-22T00:00:00Z"; // after: needs confirmedAt

const lists = buildMarketingAudience([
  { email: "old@example.com", __createTime: OLD },
  { email: "Gone@Example.com", status: "unsubscribed", __createTime: OLD },
  { email: "new-unconfirmed@example.com", __createTime: NEW },
  { email: "new-confirmed@example.com", __createTime: NEW, confirmedAt: "2026-12-22T01:00:00Z" },
  { email: "back@example.com", status: "unsubscribed", __createTime: OLD },
  { email: "back@example.com", __createTime: NEW, confirmedAt: "2026-12-23T00:00:00Z" },
]);
const to = (...emails: string[]) => emails.map((email) => ({ email }));

describe("marketing campaign recipients", () => {
  it("never sends to an address that unsubscribed, in either audience", () => {
    for (const audience of ["subscribers", "customers", undefined] as const) {
      const r = filterMarketingRecipients(to("gone@example.com", "old@example.com"), lists, audience);
      expect(r.allowed.map((x) => x.email)).toEqual(["old@example.com"]);
      expect(r.skippedUnsubscribed).toBe(1);
    }
  });
  it("sends the subscribers audience only to confirmed sign-ups", () => {
    const r = filterMarketingRecipients(
      to("old@example.com", "new-unconfirmed@example.com", "new-confirmed@example.com"),
      lists,
      "subscribers",
    );
    expect(r.allowed.map((x) => x.email)).toEqual(["old@example.com", "new-confirmed@example.com"]);
    expect(r.skippedUnconfirmed).toBe(1);
  });
  it("keeps a customer without a newsletter sign-up in the customers audience", () => {
    const r = filterMarketingRecipients(to("buyer@example.com"), lists, "customers");
    expect(r.allowed).toHaveLength(1);
  });
  it("lets a later confirmed sign-up override an earlier opt-out", () => {
    expect(lists.suppressed.has("back@example.com")).toBe(false);
    expect(lists.confirmed.has("back@example.com")).toBe(true);
  });
});
