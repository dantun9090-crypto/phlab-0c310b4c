/** @vitest-environment node */
import { describe, expect, it } from 'vitest';

import { callerOwnsOrder, orderTokenMatches, sha256Hex } from './order-token.server';

const TOKEN = 'a'.repeat(48);
const OTHER = 'b'.repeat(48);

describe('private order link guard', () => {
  it('accepts the order token against the live hash', async () => {
    const order = { paymentTokenHash: await sha256Hex(TOKEN) };
    expect(await orderTokenMatches(TOKEN, order)).toBe(true);
  });

  it('still accepts the token after payment settled (burned hash kept read-only)', async () => {
    const order = { paymentTokenHash: null, statusTokenHash: await sha256Hex(TOKEN) };
    expect(await orderTokenMatches(TOKEN, order)).toBe(true);
  });

  it('rejects a wrong, missing or dummy token', async () => {
    const order = { paymentTokenHash: await sha256Hex(TOKEN) };
    expect(await orderTokenMatches(OTHER, order)).toBe(false);
    expect(await orderTokenMatches(null, order)).toBe(false);
    expect(await orderTokenMatches('short', order)).toBe(false);
  });

  it('never matches an order that has no stored token', async () => {
    expect(await orderTokenMatches(TOKEN, { paymentTokenHash: null })).toBe(false);
    expect(await orderTokenMatches(TOKEN, {})).toBe(false);
  });

  it('knowing the order alone is not ownership: stranger without token is refused', async () => {
    const order = { userId: null, paymentTokenHash: await sha256Hex(TOKEN) };
    expect(await callerOwnsOrder(order, { uid: 'stranger', token: null })).toBe(false);
    expect(await callerOwnsOrder(order, {})).toBe(false);
    expect(await callerOwnsOrder(null, { uid: 'stranger', token: TOKEN })).toBe(false);
  });

  it('allows the signed-in owner and the private-link holder', async () => {
    const order = { userId: 'owner', paymentTokenHash: await sha256Hex(TOKEN) };
    expect(await callerOwnsOrder(order, { uid: 'owner' })).toBe(true);
    expect(await callerOwnsOrder(order, { uid: 'someone-else', token: TOKEN })).toBe(true);
    expect(await callerOwnsOrder(order, { uid: 'someone-else', token: OTHER })).toBe(false);
  });
});
