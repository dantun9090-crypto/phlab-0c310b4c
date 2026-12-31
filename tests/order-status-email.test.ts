import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  order: {} as Record<string, unknown>,
  mails: [] as Array<{ id: string; to: string; message: { html: string; subject: string } }>,
  retry: false,
  getDoc: vi.fn(async () => { throw new Error('permission-denied'); }),
  setDoc: vi.fn(async (ref: { collection: string; id: string }, data: { to: string; message: { html: string; subject: string } }) => {
    if (store.mails.some((m) => m.id === ref.id)) throw new Error('Staff cannot update mail');
    store.mails.push({ ...data, id: ref.id });
  }),
}));

vi.mock('firebase/auth', async (importOriginal) => ({
  ...await importOriginal<typeof import('firebase/auth')>(),
  getAuth: () => ({}),
}));
vi.mock('firebase/storage', async (importOriginal) => ({
  ...await importOriginal<typeof import('firebase/storage')>(),
  getStorage: () => ({}),
}));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...await importOriginal<typeof import('firebase/firestore')>(),
  getFirestore: () => ({}),
  doc: (_db: unknown, collection: string, id: string) => ({ collection, id }),
  collection: (_db: unknown, collection: string) => collection,
  getDoc: store.getDoc,
  setDoc: store.setDoc,
  addDoc: async (collection: string, data: { to: string; message: { html: string; subject: string } }) => {
    if (collection === 'mail') store.mails.push({ ...data, id: `mail-${store.mails.length}` });
    return { id: 'created' };
  },
  runTransaction: async (_db: unknown, callback: (transaction: unknown) => Promise<unknown>) => {
    let updates = {};
    const transaction = {
      get: async () => ({ exists: () => true, data: () => ({ ...store.order }) }),
      update: (_ref: unknown, data: Record<string, unknown>) => { updates = data; },
    };
    // Firestore may rerun the callback; notifications must wait for commit.
    if (store.retry) await callback(transaction);
    const result = await callback(transaction);
    store.order = { ...store.order, ...updates };
    return result;
  },
}));

import { updateOrderStatus } from '../src/lib/firebase';

beforeEach(() => {
  store.order = {
    status: 'pending', userEmail: 'customer@example.test', userName: 'Test Customer',
    items: [{ productName: 'BPC-157', variantName: '5 mg', quantity: 2, price: 25 }],
    totalAmount: 53.5,
  };
  store.mails = [];
  store.retry = false;
  vi.clearAllMocks();
});

describe('admin order status notifications', () => {
  it('creates one complete email containing the saved items, quantities and order total', async () => {
    await updateOrderStatus('order-1', 'processing');
    expect(store.mails).toHaveLength(1);
    const html = store.mails[0]?.message.html;
    expect(html).toContain('BPC-157');
    expect(html).toContain('5 mg');
    expect(html).toContain('>2</td>');
    expect(html).toContain('£50.00');
    expect(html).toContain('£53.50');
  });

  it('keeps legacy item names/prices and the customer-email fallback', async () => {
    delete store.order['userEmail'];
    store.order['customer'] = { firstName: 'Guest', email: 'guest@example.test' };
    store.order['items'] = [{ name: 'TB-500', priceNum: 30, quantity: 1 }];
    await updateOrderStatus('order-1', 'processing');
    expect(store.mails[0]?.to).toBe('guest@example.test');
    expect(store.mails[0]?.message.html).toContain('TB-500');
    expect(store.mails[0]?.message.html).toContain('£30.00');
  });

  it('sends nothing when the current status is selected again', async () => {
    await updateOrderStatus('order-1', 'processing');
    await updateOrderStatus('order-1', 'processing');
    expect(store.mails).toHaveLength(1);
  });

  it('sends a new email when an order re-enters a previous status', async () => {
    await updateOrderStatus('order-1', 'processing');
    await updateOrderStatus('order-1', 'cancelled');
    await updateOrderStatus('order-1', 'processing');
    await updateOrderStatus('order-1', 'cancelled');
    expect(store.mails).toHaveLength(4);
    expect(new Set(store.mails.map(mail => mail.id)).size).toBe(4);
    expect(store.mails[3]?.message.subject).toContain('Cancelled');
  });

  it('never double-sends the delivered email across repeat transitions', async () => {
    await updateOrderStatus('order-1', 'processing');
    await updateOrderStatus('order-1', 'delivered');
    await updateOrderStatus('order-1', 'processing');
    await updateOrderStatus('order-1', 'delivered');
    const delivered = store.mails.filter((m) => m.message.subject.includes('Delivered'));
    expect(delivered).toHaveLength(1);
    expect(delivered[0]?.id).toBe('order-status:order-1:delivered');
    // 2× processing (per-transition, Lovable semantics) + 1× delivered (deduped).
    expect(store.mails).toHaveLength(3);
  });

  it('works with create-only staff mail permissions, without reading or updating mail', async () => {
    await updateOrderStatus('order-1', 'shipped', {
      trackingNumber: 'TEST-TRACKING', trackingUrl: 'https://www.royalmail.com/track-your-item', courier: 'Royal Mail',
    });
    expect(store.mails).toHaveLength(1);
    expect(store.mails[0]?.message.html).toContain('TEST-TRACKING');
    expect(store.mails[0]?.message.html).toContain('Royal Mail');
    expect(store.getDoc).not.toHaveBeenCalled();
    expect(store.setDoc).not.toHaveBeenCalled();
  });

  it('queues only one email if Firestore retries the transaction callback', async () => {
    store.retry = true;
    await updateOrderStatus('order-1', 'processing');
    expect(store.mails).toHaveLength(1);
  });

  it('leaves paid notifications to the dedicated payment-confirmed sender', async () => {
    await updateOrderStatus('order-1', 'paid');
    expect(store.order['status']).toBe('paid');
    expect(store.mails).toHaveLength(0);
  });
});