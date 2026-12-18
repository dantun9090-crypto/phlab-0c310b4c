/** @vitest-environment node */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/server/firestore-admin', () => ({
  addDocAdmin: vi.fn(),
  getDocAdmin: vi.fn(),
  listDocsAdmin: vi.fn(),
  updateDocAdmin: vi.fn(),
}));

import { isConfirmedForMarketing, NEWSLETTER_CONFIRM_CUTOVER_MS } from './newsletter-consent';
import {
  canSendConfirmation,
  CONFIRM_TTL_MS,
  confirmationState,
  confirmNewsletterToken,
  RESEND_WINDOW_MS,
  unsubscribeByToken,
} from './server/newsletter-confirm.server';

const NOW = NEWSLETTER_CONFIRM_CUTOVER_MS + 10 * 24 * 3600_000;

describe('newsletter: only the address owner can subscribe or unsubscribe', () => {
  it('a new sign-up is not passed to the marketing list until confirmed', () => {
    const created = new Date(NEWSLETTER_CONFIRM_CUTOVER_MS + 1000).toISOString();
    expect(isConfirmedForMarketing({ __createTime: created })).toBe(false);
    expect(isConfirmedForMarketing({ __createTime: created, confirmedAt: new Date().toISOString() })).toBe(true);
  });

  it('sign-ups from before the confirmation flow are kept', () => {
    const created = new Date(NEWSLETTER_CONFIRM_CUTOVER_MS - 1000).toISOString();
    expect(isConfirmedForMarketing({ __createTime: created })).toBe(true);
  });

  it('a sign-up with no server creation time is treated as unconfirmed', () => {
    expect(isConfirmedForMarketing({})).toBe(false);
  });

  it('a confirmation link is single-use and expires after 7 days', () => {
    const fresh = { used: false, createdAt: new Date(NOW - 1000).toISOString() };
    expect(confirmationState(fresh, NOW)).toBe('ok');
    expect(confirmationState({ ...fresh, used: true }, NOW)).toBe('invalid');
    expect(confirmationState({ used: false, createdAt: new Date(NOW - CONFIRM_TTL_MS - 1).toISOString() }, NOW)).toBe('expired');
    expect(confirmationState(null, NOW)).toBe('invalid');
  });

  it('sends at most one confirmation email per address per day', () => {
    expect(canSendConfirmation(undefined, NOW)).toBe(true);
    expect(canSendConfirmation(new Date(NOW - 60_000).toISOString(), NOW)).toBe(false);
    expect(canSendConfirmation(new Date(NOW - RESEND_WINDOW_MS).toISOString(), NOW)).toBe(true);
  });

  it('refuses made-up tokens without touching the list', async () => {
    expect(await confirmNewsletterToken('someone@example.com')).toBe('invalid');
    expect(await unsubscribeByToken('not-a-token')).toBe('invalid');
  });
});
