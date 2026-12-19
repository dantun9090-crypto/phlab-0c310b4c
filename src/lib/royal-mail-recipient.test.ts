import { describe, expect, it } from 'vitest';
import { recipientMatchesOrder } from './royal-mail-recipient';

const order = { customer: { address: '12 High Street', postcode: 'sw1a 1aa' } };

describe('recipientMatchesOrder', () => {
  it('accepts the address stored on the order, ignoring case and spacing', () => {
    expect(recipientMatchesOrder(order, { postcode: 'SW1A1AA', addressLine1: '12 high street' })).toBe(true);
  });
  it('accepts top-level address fields', () => {
    expect(recipientMatchesOrder({ addressLine1: '1 Mill Rd', postcode: 'M1 1AE' }, { postcode: 'M1 1AE', addressLine1: '1 Mill Rd' })).toBe(true);
  });
  it('refuses a different postcode', () => {
    expect(recipientMatchesOrder(order, { postcode: 'M1 1AE', addressLine1: '12 High Street' })).toBe(false);
  });
  it('refuses a different street', () => {
    expect(recipientMatchesOrder(order, { postcode: 'SW1A 1AA', addressLine1: '99 Other Road' })).toBe(false);
  });
  it('refuses an order with no stored address', () => {
    expect(recipientMatchesOrder({}, { postcode: 'SW1A 1AA', addressLine1: '12 High Street' })).toBe(false);
  });
});
