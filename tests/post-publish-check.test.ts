import { beforeEach, describe, expect, it, vi } from 'vitest';

const getDocAdmin = vi.fn();
const addDocAdmin = vi.fn(async () => 'id');
const updateDocAdmin = vi.fn(async () => undefined);
vi.mock('@/lib/server/firestore-admin', () => ({ getDocAdmin, addDocAdmin, updateDocAdmin }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => null) }));

import { POST_PUBLISH_TRIGGER_HEADER, postPublishTriggerToken } from '@/lib/post-publish-token';

const URL_ = 'https://phlabs.co.uk/api/public/post-publish-check';

async function call(headers: Record<string, string> = {}): Promise<{ status: number; body: Record<string, unknown> }> {
  const { Route } = await import('@/routes/api/public/post-publish-check');
  const handlers = (Route as unknown as {
    options: { server: { handlers: { GET: (c: { request: Request }) => Promise<Response> } } };
  }).options.server.handlers;
  const res = await handlers.GET({ request: new Request(URL_, { headers }) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe('post-publish refresh: who may start it', () => {
  const fetchSpy = vi.fn(async () => new Response('{"success":true}', { status: 200 }));

  beforeEach(() => {
    vi.resetModules();
    getDocAdmin.mockReset().mockResolvedValue({ lastBuildId: 'old-build', lastInvalidationBuildId: 'old-build' });
    addDocAdmin.mockClear();
    updateDocAdmin.mockClear();
    fetchSpy.mockClear();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('__BUILD_ID__', 'new-build');
    process.env['CRON_SECRET'] = 'test-secret';
  });

  it('an anonymous caller changes nothing and starts no refresh', async () => {
    const { status, body } = await call();
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, changed: false, invalidated: false, pending: true });
    expect(updateDocAdmin).not.toHaveBeenCalled();
    expect(addDocAdmin).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a caller who only copies the server user-agent or sends a wrong proof is refused too', async () => {
    const stale = await postPublishTriggerToken('test-secret', 'old-build');
    for (const headers of [
      { 'user-agent': 'phlabs-ssr-post-publish/1.0' },
      { [POST_PUBLISH_TRIGGER_HEADER]: 'deadbeef' },
      { [POST_PUBLISH_TRIGGER_HEADER]: stale },
    ]) {
      const { body } = await call(headers);
      expect(body).toMatchObject({ invalidated: false, pending: true });
    }
    expect(updateDocAdmin).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('nothing runs when the server secret is not configured', async () => {
    delete process.env['CRON_SECRET'];
    const { body } = await call({ [POST_PUBLISH_TRIGGER_HEADER]: await postPublishTriggerToken('x', 'new-build') });
    expect(body).toMatchObject({ invalidated: false, pending: true });
    expect(updateDocAdmin).not.toHaveBeenCalled();
  });

  it('the server trigger with the proof for this build claims it and runs the refresh', async () => {
    const token = await postPublishTriggerToken('test-secret', 'new-build');
    const { body } = await call({ [POST_PUBLISH_TRIGGER_HEADER]: token });
    expect(body).toMatchObject({ ok: true, changed: true, invalidated: true, buildId: 'new-build' });
    expect(updateDocAdmin).toHaveBeenCalledWith(
      '_meta',
      'build_state',
      expect.objectContaining({ lastBuildId: 'new-build', previousBuildId: 'old-build' }),
    );
    expect(fetchSpy).toHaveBeenCalled();
  }, 60_000);

  it('an anonymous caller still gets the true status once the refresh is done', async () => {
    getDocAdmin.mockResolvedValue({ lastBuildId: 'new-build', lastInvalidationBuildId: 'new-build' });
    const { body } = await call();
    expect(body).toMatchObject({ ok: true, invalidated: true, changed: false });
  });
});
