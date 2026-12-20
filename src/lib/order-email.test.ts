import { describe, expect, it } from "vitest";
import { orderContactEmail } from "./order-email";

describe("orderContactEmail", () => {
  it("reads the address checkout stores under customer.email", () => {
    expect(orderContactEmail({ customer: { email: "lab@example.com" } })).toBe("lab@example.com");
  });
  it("falls back to the top-level fields of older orders", () => {
    expect(orderContactEmail({ userEmail: "a@example.com" })).toBe("a@example.com");
    expect(orderContactEmail({ customer: {}, customerEmail: "b@example.com" })).toBe("b@example.com");
  });
  it("returns nothing when the order has no address", () => {
    expect(orderContactEmail({ customer: { email: "" }, email: 5 })).toBeUndefined();
  });
});
