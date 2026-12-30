/**
 * Thin server-fn wrapper for the UK postcode → address lookup.
 * Implementation lives in `postcode-lookup.server.ts`.
 */
import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import type { PostcodeLookupResult } from './postcode-lookup.server';

export type { PostcodeLookupResult, PostcodeAddress } from './postcode-lookup.server';

export const lookupPostcode = createServerFn({ method: 'POST' })
  .validator((input: unknown) => {
    const pc = typeof (input as { postcode?: unknown })?.postcode === 'string'
      ? (input as { postcode: string }).postcode
      : '';
    const token = (input as { appCheckToken?: unknown })?.appCheckToken;
    return {
      postcode: pc.slice(0, 12),
      appCheckToken: typeof token === 'string' ? token.slice(0, 4096) : '',
    };
  })
  .handler(async ({ data }): Promise<PostcodeLookupResult> => {
    // Per-IP cap so visitors can't burn paid lookup credits; blocked callers
    // get the manual-entry fallback instead of a paid provider call.
    const blocked = await enforceRateLimit(getRequest(), 'checkout.postcode-lookup', {
      limit: 20,
      windowMs: 10 * 60 * 1000,
      retryAfterSec: 600,
    });
    // Daily per-IP ceiling on top of the 10-minute window, so one caller
    // can't drain paid credits slowly over a day.
    const blockedDaily = blocked
      ? null
      : await enforceRateLimit(getRequest(), 'checkout.postcode-lookup.daily', {
          limit: 60,
          windowMs: 24 * 60 * 60 * 1000,
          retryAfterSec: 3600,
        });
    if (blocked || blockedDaily) {
      return {
        ok: false, mode: 'outcode', postcode: data.postcode, city: '', county: '', addresses: [],
        message: 'Too many lookups — please enter your address manually.',
      };
    }
    // Only valid UK postcode shapes reach the paid provider; junk input is
    // rejected for free.
    const normalised = data.postcode.toUpperCase().replace(/\s+/g, '');
    if (!/^(GIR0AA|[A-Z]{1,2}[0-9][A-Z0-9]?[0-9][A-Z]{2})$/.test(normalised)) {
      return {
        ok: false, mode: 'outcode', postcode: data.postcode, city: '', county: '', addresses: [],
        message: 'Please enter a valid UK postcode.',
      };
    }
    // Paid full-address results only for a request proven to come from the shop
    // in a real browser. Anyone else still gets town / county from the free
    // lookup and types the street by hand.
    const { isValidAppCheckToken } = await import('./server/app-check.server');
    const allowPaid = await isValidAppCheckToken(data.appCheckToken);
    const { runPostcodeLookup } = await import('./postcode-lookup.server');
    return runPostcodeLookup(data.postcode, { allowPaid });
  });

/** Admin-panel status: which provider is active + live key health. Never returns key values. */
export const getPostcodeLookupStatus = createServerFn({ method: 'POST' })
  .validator((input: unknown) => {
    const idToken = (input as { idToken?: unknown })?.idToken;
    if (typeof idToken !== 'string' || idToken.length < 10 || idToken.length > 4096) {
      throw new Error('forbidden: admin id token required');
    }
    return { idToken };
  })
  .handler(async ({ data }): Promise<{
    provider: 'getaddress' | 'ideal' | 'postcodes-io';
    mode: 'outcode' | 'full';
    health: { ok: boolean; status?: number; reason?: string };
  }> => {
    // Admin only: the health probe spends a call on the paid provider.
    const { requireFirebaseAdmin } = await import('./server/firebase-auth-admin');
    await requireFirebaseAdmin(data.idToken);
    const { getLookupProvider, probeProviderHealth } = await import('./postcode-lookup.server');
    const provider = getLookupProvider();
    const health = await probeProviderHealth();
    return { provider, mode: provider === 'postcodes-io' ? 'outcode' : 'full', health };
  });


