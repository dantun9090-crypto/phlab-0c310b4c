/**
 * Special Delivery Guaranteed by 1pm (special_1pm): UK-only, always paid
 * (£9.85 — never free, never coupon-discounted), stamped with the next
 * UK working day as the expected delivery date.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const runValidateCartMock = vi.fn();
vi.mock('../src/lib/cart-validation.server', () => ({
  runValidateCart: (...a: unknown[]) => runValidateCartMock(...a),
}));

const written: Array<Record<string, unknown>> = [];
vi.mock('../src/lib/server/firestore-admin', () => ({
  addDocAdmin: vi.fn(async (_col: string, data: Record<string, unknown>) => {
    written.push(data); return { id: `f-${written.length}` };
  }),
  getDocAdmin: vi.fn(async () => null),
  updateDocAdmin: vi.fn(async () => undefined),
}));
vi.mock('../src/lib/server/firebase-auth-admin', () => ({
  verifyFirebaseIdToken: vi.fn(async () => ({ uid: 'u' })),
}));
vi.mock('../src/lib/server/cache-invalidation', () => ({
  invalidateProductCacheFromServer: vi.fn(async () => undefined),
}));

import { runCreateOrder, type CreateOrderInput } from '../src/lib/create-order.server';

const UK = {
  firstName: 'Alice', lastName: 'Smith', email: 'a@b.co.uk',
  address: '10 Downing Street', city: 'London',
  postcode: 'SW1A 2AA', country: 'United Kingdom', phone: '',
};
const DE = {
  firstName: 'Hans', lastName: 'Müller', email: 'h@example.de',
  address: 'Musterstraße 12', city: 'Berlin',
  postcode: '10115', country: 'Germany', phone: '',
};

function specialInput(customer: typeof UK): CreateOrderInput {
  return {
    items: [{ productId: 'pt-141', productName: 'PT-141', quantity: 1 }],
    customer,
    shippingMethod: 'special_1pm',
    paymentMethod: 'wallid',
    ageVerified: true, termsAccepted: true,
    couponCode: null, customerNote: null, idToken: null,
  };
}

function londonWinter(dateKey: string, hh: number, mm: number): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
}

function cartOk(subtotal: number, shippingDiscount = 0) {
  return {
    ok: true,
    items: [{ productId: 'pt-141', variantId: null, unitPrice: subtotal }],
    subtotal, discount: 0, shippingDiscount, coupon: shippingDiscount ? { code: 'FREESHIP' } : null, errors: [],
  };
}

describe('Special Delivery Guaranteed by 1pm (special_1pm)', () => {
  beforeEach(() => {
    written.length = 0;
    runValidateCartMock.mockReset();
    runValidateCartMock.mockResolvedValue(cartOk(14.99));
  });
  afterEach(() => { vi.useRealTimers(); });

  it('rejects non-UK addresses before touching cart validation / Firestore', async () => {
    await expect(runCreateOrder(specialInput(DE))).rejects.toThrow(/only available for UK/);
    expect(written.length).toBe(0);
    expect(runValidateCartMock).not.toHaveBeenCalled();
  });

  it('UK → accepted, priced £9.85, stamped with the next UK working day', async () => {
    vi.useFakeTimers();
    // Monday 2027-01-04 09:00 London (winter GMT) — next working day = Tuesday 2027-01-05.
    vi.setSystemTime(londonWinter('2027-01-04', 9, 0));
    const res = await runCreateOrder(specialInput(UK));
    expect(res.shippingCost).toBe(9.85);
    expect(written.length).toBeGreaterThanOrEqual(1);
    expect((written[0] as { shippingMethod: string }).shippingMethod).toBe('special_1pm');
    expect((written[0] as { expectedDeliveryDate: string }).expectedDeliveryDate).toBe('2027-01-05');
    expect((written[0] as { shippingLabel: string }).shippingLabel).toContain('Special Delivery');
  });

  it('stays £9.85 on carts over £50 (never free)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(londonWinter('2027-01-04', 9, 0));
    runValidateCartMock.mockResolvedValue(cartOk(60));
    const res = await runCreateOrder(specialInput(UK));
    expect(res.shippingCost).toBe(9.85);
  });

  it('ignores shipping coupons (always paid, like Next Day)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(londonWinter('2027-01-04', 9, 0));
    runValidateCartMock.mockResolvedValue(cartOk(14.99, 3.2));
    const res = await runCreateOrder(specialInput(UK));
    expect(res.shippingCost).toBe(9.85);
  });
});
