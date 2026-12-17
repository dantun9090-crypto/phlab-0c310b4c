/**
 * Ownership rules for starting a payment on an order
 * (`buildOrderCtxForPayment`): signed-in owners pay their own orders, guests
 * need the order's payment token, and an unowned order without a token can
 * be paid by nobody.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const getDocAdmin = vi.fn<(...a: unknown[]) => unknown>();
vi.mock("@/lib/server/firestore-admin", () => ({
  getDocAdmin: (...args: unknown[]) => getDocAdmin(...args),
  updateDocAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/fena.server", () => ({ fenaCreateAndProcess: vi.fn() }));
vi.mock("@/lib/payments/truelayer.server", () => ({ truelayerCreatePayment: vi.fn() }));
vi.mock("@/lib/payments/gateway-config.server", () => ({
  getGatewayConfig: vi.fn(),
  recordGatewayTest: vi.fn(),
  resolveActiveGateways: vi.fn(),
}));

import { buildOrderCtxForPayment } from "@/lib/payments/dispatch.server";

const TOKEN = "guest-token-abc";

async function sha256Hex(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

const BASE_ORDER = {
  status: "pending",
  ageVerified: true,
  termsAccepted: true,
  totalAmount: 42.5,
  currency: "GBP",
  orderNumber: "PHP-TEST1",
};

describe("buildOrderCtxForPayment ownership", () => {
  beforeEach(() => getDocAdmin.mockReset());

  it("refuses an unowned guest order that has no payment token, for a signed-in stranger", async () => {
    getDocAdmin.mockResolvedValue({ ...BASE_ORDER });
    await expect(buildOrderCtxForPayment("o1", "stranger-uid", "x@example.com", null)).rejects.toThrow(/Forbidden/);
  });

  it("refuses an unowned guest order that has no payment token, for a made-up token", async () => {
    getDocAdmin.mockResolvedValue({ ...BASE_ORDER, paymentTokenHash: null });
    await expect(buildOrderCtxForPayment("o1", null, null, "dummy")).rejects.toThrow(/Forbidden/);
  });

  it("refuses a guest order when the token does not match", async () => {
    getDocAdmin.mockResolvedValue({ ...BASE_ORDER, paymentTokenHash: await sha256Hex(TOKEN) });
    await expect(buildOrderCtxForPayment("o1", "stranger-uid", null, "wrong")).rejects.toThrow(/Forbidden/);
  });

  it("lets a guest pay with the matching payment token", async () => {
    getDocAdmin.mockResolvedValue({ ...BASE_ORDER, paymentTokenHash: await sha256Hex(TOKEN) });
    const ctx = await buildOrderCtxForPayment("o1", null, null, TOKEN);
    expect(ctx.amountGbp).toBe(42.5);
  });

  it("lets a signed-in customer pay their own order", async () => {
    getDocAdmin.mockResolvedValue({ ...BASE_ORDER, userId: "owner-uid" });
    const ctx = await buildOrderCtxForPayment("o1", "owner-uid", "o@example.com", null);
    expect(ctx.reference).toBe("PHP-TEST1");
  });

  it("refuses a signed-in customer paying someone else's order", async () => {
    getDocAdmin.mockResolvedValue({ ...BASE_ORDER, userId: "owner-uid" });
    await expect(buildOrderCtxForPayment("o1", "other-uid", null, null)).rejects.toThrow(/Forbidden/);
  });
});
