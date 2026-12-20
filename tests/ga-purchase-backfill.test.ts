import { describe, it, expect } from "vitest";
import { needsGaPurchaseBackfill } from "../src/lib/server/ga-measurement";

describe("GA4 purchase backfill eligibility", () => {
  it("covers card orders the browser never confirmed", () => {
    expect(needsGaPurchaseBackfill({ paymentProvider: "brokkrpay" })).toBe(true);
  });
  it("covers Pay by Bank orders the browser never confirmed", () => {
    expect(needsGaPurchaseBackfill({ paymentProvider: "wallid" })).toBe(true);
  });
  it("skips an order the browser already reported", () => {
    expect(needsGaPurchaseBackfill({ paymentProvider: "brokkrpay", gaClientPurchaseAt: new Date() })).toBe(false);
  });
  it("never sends the same order twice", () => {
    expect(needsGaPurchaseBackfill({ paymentProvider: "brokkrpay", gaMpPurchaseAt: new Date() })).toBe(false);
  });
  it("leaves manual bank transfer to the checkout page", () => {
    expect(needsGaPurchaseBackfill({ paymentProvider: "bank_transfer" })).toBe(false);
  });
});
