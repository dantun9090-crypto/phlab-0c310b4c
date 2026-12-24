import { describe, expect, it } from 'vitest';
import { isPostPublishTriggerAuthorized, postPublishTriggerToken } from './post-publish-token';

describe('post-publish trigger proof', () => {
  it('accepts the proof issued for this build', async () => {
    const token = await postPublishTriggerToken('s3cret', 'build-1');
    expect(await isPostPublishTriggerAuthorized(token, 's3cret', 'build-1')).toBe(true);
  });

  it('refuses a caller with no proof', async () => {
    expect(await isPostPublishTriggerAuthorized(null, 's3cret', 'build-1')).toBe(false);
    expect(await isPostPublishTriggerAuthorized('', 's3cret', 'build-1')).toBe(false);
  });

  it('refuses a wrong proof and a proof issued for another build', async () => {
    const other = await postPublishTriggerToken('s3cret', 'build-0');
    expect(await isPostPublishTriggerAuthorized(other, 's3cret', 'build-1')).toBe(false);
    expect(await isPostPublishTriggerAuthorized('deadbeef', 's3cret', 'build-1')).toBe(false);
  });

  it('never fails open when the server secret is missing', async () => {
    const token = await postPublishTriggerToken('', 'build-1').catch(() => 'x');
    expect(await isPostPublishTriggerAuthorized(token, '', 'build-1')).toBe(false);
    expect(await isPostPublishTriggerAuthorized(token, undefined, 'build-1')).toBe(false);
  });
});
