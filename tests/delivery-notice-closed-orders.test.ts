import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored = { status: 'shipped' };
const addDocAdmin = vi.fn(async (..._args: unknown[]) => ({}));

vi.mock('../src/lib/server/firestore-admin', () => ({
  addDocAdmin: (...args: unknown[]) => addDocAdmin(...args),
  getDocAdmin: vi.fn(async () => null),
  listDocsAdmin: vi.fn(async () => []),
  updateDocAdmin: vi.fn(async () => {}),
  transitionDocStatusAdmin: vi.fn(
    async (_c: string, _id: string, opts: { allowFrom: string[]; updates: { status: string } }) => {
      if (!opts.allowFrom.includes(stored.status)) return { transitioned: false, prior: { ...stored } };
      stored.status = opts.updates.status;
      return { transitioned: true, prior: null };
    },
  ),
}));

import { markOrderDelivered } from '../src/lib/server/mark-delivered.server';

beforeEach(() => addDocAdmin.mockClear());

// The notice still describes the order as shipped, as a replayed one would.
const notice = () => markOrderDelivered({ id: 'o1', status: 'shipped' }, { source: 'test' });

describe('a courier delivery notice', () => {
  it('delivers an order that is still on its way', async () => {
    stored.status = 'shipped';
    expect(await notice()).toBe(true);
    expect(stored.status).toBe('delivered');
  });

  it.each(['cancelled', 'canceled', 'refunded'])('leaves a %s order as it is', async (status) => {
    stored.status = status;
    expect(await notice()).toBe(false);
    expect(stored.status).toBe(status);
    expect(addDocAdmin).not.toHaveBeenCalled();
  });
});
