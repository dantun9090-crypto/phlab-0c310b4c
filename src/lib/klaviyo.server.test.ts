/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const firestore = vi.hoisted(() => ({
  addDocAdmin: vi.fn(),
  getDocAdmin: vi.fn(),
  updateDocAdmin: vi.fn(),
  listDocsAdmin: vi.fn(),
}));
vi.mock('@/lib/server/firestore-admin', () => firestore);

import { runSubscriberSync, subscribeEmails } from './klaviyo.server';

describe('Klaviyo newsletter subscriptions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('LOVABLE_API_KEY', 'test-gateway-key');
    vi.stubEnv('KLAVIYO_API_KEY', 'test-connection-key');
    firestore.getDocAdmin.mockResolvedValue({ listId: 'newsletter-list', listName: 'PH Labs Newsletter' });
    firestore.updateDocAdmin.mockResolvedValue(undefined);
    firestore.addDocAdmin.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('sends only supported profile attributes and explicit consent for a popup signup', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    vi.stubGlobal('fetch', fetchSpy);

    await subscribeEmails([{ email: 'researcher@example.com', source: 'popup' }]);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('https://connector-gateway.lovable.dev/klaviyo/profile-subscription-bulk-create-jobs/');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      data: {
        type: 'profile-subscription-bulk-create-job',
        attributes: {
          custom_source: 'phlabs.co.uk',
          profiles: { data: [{
            type: 'profile',
            attributes: {
              email: 'researcher@example.com',
              subscriptions: { email: { marketing: { consent: 'SUBSCRIBED' } } },
            },
          }] },
        },
        relationships: { list: { data: { type: 'list', id: 'newsletter-list' } } },
      },
    });
  });

  it('uses the same supported payload for admin sync and marks accepted subscribers', async () => {
    firestore.listDocsAdmin.mockResolvedValue([
      { id: 'first', email: 'first@example.com', source: 'popup', status: 'active', __createTime: '2026-11-01T00:00:00Z' },
      { id: 'second', email: 'second@example.com', source: 'footer', status: 'active', confirmedAt: '2026-12-20T00:00:00Z', __createTime: '2026-12-20T00:00:00Z' },
    ]);
    const fetchSpy = vi.fn().mockImplementation(async (_url, init) => {
      const profiles = JSON.parse(init.body).data.attributes.profiles.data;
      const unsupported = profiles.some((profile: { attributes: Record<string, unknown> }) =>
        Object.keys(profile.attributes).some((key) => !['email', 'subscriptions'].includes(key)),
      );
      return new Response(unsupported ? 'Unsupported profile field' : null, { status: unsupported ? 400 : 202 });
    });
    vi.stubGlobal('fetch', fetchSpy);

    expect(await runSubscriberSync({ uid: 'test-admin', email: null })).toEqual({
      sent: 2, suppressed: 0, skipped: 0, errors: 0,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    for (const id of ['first', 'second']) {
      expect(firestore.updateDocAdmin).toHaveBeenCalledWith('emailSubscribers', id, {
        klaviyoSyncedAt: expect.any(String),
      });
    }
  });

  it('does not mark failed subscriptions as synced or retry a 400 response', async () => {
    firestore.listDocsAdmin.mockResolvedValue([
      { id: 'failed', email: 'failed@example.com', source: 'popup', status: 'active', __createTime: '2026-11-01T00:00:00Z' },
    ]);
    const fetchSpy = vi.fn().mockResolvedValue(new Response('Invalid request', { status: 400 }));
    vi.stubGlobal('fetch', fetchSpy);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await runSubscriberSync({ uid: 'test-admin', email: null })).toEqual({
      sent: 0, suppressed: 0, skipped: 0, errors: 1,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(firestore.updateDocAdmin).not.toHaveBeenCalledWith('emailSubscribers', 'failed', expect.anything());
  });

  it('skips a new sign-up whose owner has not confirmed the address', async () => {
    firestore.listDocsAdmin.mockResolvedValue([
      { id: 'unconfirmed', email: 'victim@example.com', source: 'popup', status: 'active', __createTime: '2026-12-20T00:00:00Z' },
    ]);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    expect(await runSubscriberSync({ uid: 'test-admin', email: null })).toEqual({
      sent: 0, suppressed: 0, skipped: 1, errors: 0,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not send an empty subscription job', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    await subscribeEmails([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(firestore.getDocAdmin).not.toHaveBeenCalled();
  });
});