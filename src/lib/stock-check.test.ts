import { describe, it, expect } from 'vitest';
import { availableUnits, overAllocatedKeys, stockKey, stockSettlementFor } from './stock-check';

describe('overAllocatedKeys', () => {
  it('adds up the same item split over several rows', () => {
    const over = overAllocatedKeys([
      { productId: 'p', variantId: 'v1', quantity: 3, available: 5 },
      { productId: 'p', variantId: 'v1', quantity: 3, available: 5 },
    ]);
    expect(over.has(stockKey('p', 'v1'))).toBe(true);
  });

  it('accepts rows that together fit the units on hand', () => {
    const over = overAllocatedKeys([
      { productId: 'p', variantId: 'v1', quantity: 2, available: 5 },
      { productId: 'p', variantId: 'v1', quantity: 3, available: 5 },
      { productId: 'p', variantId: 'v2', quantity: 4, available: 4 },
    ]);
    expect(over.size).toBe(0);
  });

  it('does not limit items with no tracked number', () => {
    expect(overAllocatedKeys([{ productId: 'p', variantId: null, quantity: 50, available: null }]).size).toBe(0);
  });
});

describe('availableUnits', () => {
  it('uses the selected variant number before the product number', () => {
    expect(availableUnits(0, 60, undefined)).toBe(0);
    expect(availableUnits(undefined, 60, undefined)).toBe(60);
  });
  it('treats the legacy out-of-stock flag as zero', () => {
    expect(availableUnits(undefined, undefined, false)).toBe(0);
    expect(availableUnits(undefined, undefined, true)).toBeNull();
  });
});

describe('stockSettlementFor', () => {
  it('returns units only for cancelled orders', () => {
    expect(stockSettlementFor('cancelled')).toBe('release');
    expect(stockSettlementFor('delivered')).toBe('consumed');
    expect(stockSettlementFor('paid')).toBe('keep');
    expect(stockSettlementFor('failed')).toBe('keep');
  });
});
