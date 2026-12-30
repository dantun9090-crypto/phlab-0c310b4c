/**
 * UK postcode → address lookup (server-only implementation).
 *
 * Two providers, chosen at runtime:
 *   - Free (default): api.postcodes.io — no key, returns town/county only.
 *   - Paid (when GETADDRESS_API_KEY or IDEAL_POSTCODES_API_KEY is set):
 *     returns a list of full PAF addresses for the postcode.
 *
 * UK only by design; every other country keeps manual entry.
 */

export interface PostcodeAddress {
  line1: string;
  city: string;
  county: string;
}

export interface PostcodeLookupResult {
  ok: boolean;
  /** 'outcode' = town/county only (free), 'full' = selectable addresses. */
  mode: 'outcode' | 'full';
  postcode: string;
  city: string;
  county: string;
  addresses: PostcodeAddress[];
  message?: string;
}

const UK_POSTCODE_RE = /^(?:GIR0AA|[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2})$/;
const TIMEOUT_MS = 5000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 500;

const cache = new Map<string, { at: number; value: PostcodeLookupResult }>();

/** Uppercases and strips all whitespace/hyphens. */
export function normaliseUkPostcode(input: string): string {
  return String(input || '').replace(/[\s\u00a0\u2007\u202f-]+/g, '').toUpperCase();
}

export function isValidUkPostcode(input: string): boolean {
  return UK_POSTCODE_RE.test(normaliseUkPostcode(input));
}

/** "SW1A1AA" → "SW1A 1AA" */
export function formatUkPostcode(input: string): string {
  const pc = normaliseUkPostcode(input);
  if (pc.length < 5) return pc;
  return `${pc.slice(0, pc.length - 3)} ${pc.slice(-3)}`;
}

export function getLookupProvider(): 'getaddress' | 'ideal' | 'postcodes-io' {
  if (process.env['GETADDRESS_API_KEY'] || process.env['GETADDRESS_ADMINISTRATION_KEY']) return 'getaddress';
  if (process.env['IDEAL_POSTCODES_API_KEY']) return 'ideal';
  return 'postcodes-io';
}

/**
 * getAddress.io key resolution.
 * A direct GETADDRESS_API_KEY wins. Otherwise the administration key is used
 * to mint/read the account's live API key (GET /security/api-key, header auth),
 * cached in memory for an hour.
 */
let apiKeyCache: { key: string; at: number } | null = null;
const API_KEY_TTL_MS = 60 * 60 * 1000;

export async function resolveGetAddressKey(): Promise<string | null> {
  const direct = process.env['GETADDRESS_API_KEY'];
  if (direct) return direct;
  const admin = process.env['GETADDRESS_ADMINISTRATION_KEY'];
  if (!admin) return null;
  if (apiKeyCache && Date.now() - apiKeyCache.at < API_KEY_TTL_MS) return apiKeyCache.key;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    const res = await fetch('https://api.getaddress.io/security/api-key', {
      signal: ctrl.signal,
      headers: { accept: 'application/json', 'api-key': admin },
    });
    clearTimeout(t);
    if (!res.ok) return null;
    const json: any = await res.json();
    const key = typeof json?.['api-key'] === 'string' ? json['api-key'] : null;
    if (key) apiKeyCache = { key, at: Date.now() };
    return key;
  } catch {
    return null;
  }
}


/**
 * Circuit breaker for the paid provider.
 *
 * When the paid key is refused (401/403) or out of credit (402), every
 * checkout lookup would otherwise pay an extra round trip upstream before
 * falling back to the free provider. We remember the outage for 15 minutes
 * and go straight to postcodes.io meanwhile.
 */
let providerDownUntil = 0;
let providerDownReason = '';
const OUTAGE_TTL_MS = 15 * 60 * 1000;

export function getPaidProviderOutage(): { reason: string; until: number } | null {
  if (Date.now() >= providerDownUntil) return null;
  return { reason: providerDownReason, until: providerDownUntil };
}

export function describeProviderStatus(status: number): string {
  if (status === 402) {
    return 'Address lookup credit is used up — top up the plan to get full street addresses again. Checkout still fills city/county from the free lookup.';
  }
  if (status === 401 || status === 403) {
    return 'Key rejected (401/403) — check the key value and remove any domain/IP restriction on it.';
  }
  return `Provider returned HTTP ${status}.`;
}

function markPaidProviderDown(status: number): void {
  providerDownUntil = Date.now() + OUTAGE_TTL_MS;
  providerDownReason = describeProviderStatus(status);
  console.warn('[postcode-lookup] paid provider unavailable, HTTP', status, '— using free lookup for 15 min');
}

/** Cleared by the admin health probe once the paid provider answers again. */
export function clearPaidProviderOutage(): void {
  providerDownUntil = 0;
  providerDownReason = '';
}

async function fetchJson(url: string, apiKey?: string): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { accept: 'application/json' };
    // getAddress.io accepts the key as a header — required for the admin
    // endpoints and more reliable than the query param.
    if (apiKey) headers['api-key'] = apiKey;
    const res = await fetch(url, { signal: ctrl.signal, headers });
    if (!res.ok) return { __status: res.status };
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}


function titleCase(v: string): string {
  return String(v || '')
    .toLowerCase()
    .replace(/(^|[\s'\-/])([a-z])/g, (_m, p, c) => p + c.toUpperCase())
    .trim();
}

/** postcodes.io — free, town/county only. */
async function lookupPostcodesIo(pc: string): Promise<PostcodeLookupResult> {
  const json = await fetchJson(`https://api.postcodes.io/postcodes/${encodeURIComponent(pc)}`);
  const r = json?.result;
  if (!r || typeof r !== 'object') {
    return {
      ok: false, mode: 'outcode', postcode: formatUkPostcode(pc),
      city: '', county: '', addresses: [],
      message: 'We could not find that postcode. Please check it or enter your address manually.',
    };
  }
  // "Westminster, unparished area" is an administrative label, not a town.
  const parish = /unparished/i.test(String(r.parish || '')) ? '' : r.parish;
  const city = String(r.post_town || parish || r.admin_district || '').trim();
  const county = String(r.admin_county || r.admin_district || r.region || '').trim();
  return {
    ok: true, mode: 'outcode', postcode: formatUkPostcode(pc),
    city: titleCase(city), county: titleCase(county), addresses: [],
  };
}

/**
 * getAddress.io — paid, full PAF addresses.
 * Tries the classic /find endpoint first, then the newer
 * /autocomplete + /get pair, then falls back to the free provider.
 */
async function lookupGetAddress(pc: string, key: string): Promise<PostcodeLookupResult> {
  const json = await fetchJson(
    `https://api.getaddress.io/find/${encodeURIComponent(pc)}?expand=true`,
    key,
  );
  if (json?.__status) {
    // 401/403 = key not authorised for lookups (inactive plan or restriction).
    // 404 = endpoint unavailable on this account tier.
    console.warn('[postcode-lookup] getAddress.io /find returned', json.__status);
    if ([401, 402, 403].includes(Number(json.__status))) markPaidProviderDown(Number(json.__status));
    const viaAutocomplete = await lookupGetAddressAutocomplete(pc, key);
    return viaAutocomplete ?? lookupPostcodesIo(pc);
  }
  const list: any[] = Array.isArray(json?.addresses) ? json.addresses : [];
  if (list.length === 0) {
    const viaAutocomplete = await lookupGetAddressAutocomplete(pc, key);
    return viaAutocomplete ?? lookupPostcodesIo(pc);
  }



  const addresses: PostcodeAddress[] = list.map((a: any) => {
    const line1 = [a.line_1, a.line_2, a.line_3, a.line_4]
      .map((x: unknown) => String(x || '').trim())
      .filter(Boolean)
      .join(', ');
    return {
      line1,
      city: titleCase(String(a.town_or_city || '').trim()),
      county: titleCase(String(a.county || '').trim()),
    };
  }).filter((a) => a.line1);

  if (addresses.length === 0) return lookupPostcodesIo(pc);

  return {
    ok: true, mode: 'full', postcode: formatUkPostcode(pc),
    city: addresses[0]!.city, county: addresses[0]!.county, addresses,
  };
}

/**
 * getAddress.io v3 flow: /autocomplete/{postcode} then /get/{id} per suggestion.
 * Returns null when the account is not authorised so the caller can fall back.
 */
async function lookupGetAddressAutocomplete(
  pc: string,
  key: string,
): Promise<PostcodeLookupResult | null> {
  const suggest = await fetchJson(
    `https://api.getaddress.io/autocomplete/${encodeURIComponent(pc)}?all=true`,
    key,
  );
  if (suggest?.__status) {
    console.warn('[postcode-lookup] getAddress.io /autocomplete returned', suggest.__status);
    return null;
  }
  const suggestions: any[] = Array.isArray(suggest?.suggestions) ? suggest.suggestions : [];
  if (suggestions.length === 0) return null;

  const ids = suggestions
    .map((s: any) => (typeof s?.id === 'string' ? s.id : null))
    .filter((v): v is string => Boolean(v))
    .slice(0, 6);

  const resolved = await Promise.all(
    ids.map((id) => fetchJson(`https://api.getaddress.io/get/${encodeURIComponent(id)}`, key)),
  );

  const addresses: PostcodeAddress[] = resolved
    .filter((a) => a && !a.__status)
    .map((a: any) => ({
      line1: [a.line_1, a.line_2, a.line_3, a.line_4]
        .map((x: unknown) => String(x || '').trim())
        .filter(Boolean)
        .join(', '),
      city: titleCase(String(a.town_or_city || '').trim()),
      county: titleCase(String(a.county || a.district || '').trim()),
    }))
    .filter((a) => a.line1);

  if (addresses.length === 0) return null;

  return {
    ok: true, mode: 'full', postcode: formatUkPostcode(pc),
    city: addresses[0]!.city, county: addresses[0]!.county, addresses,
  };
}



/** Ideal Postcodes — paid, full PAF addresses. */
async function lookupIdealPostcodes(pc: string, key: string): Promise<PostcodeLookupResult> {
  const json = await fetchJson(
    `https://api.ideal-postcodes.co.uk/v1/postcodes/${encodeURIComponent(pc)}?api_key=${encodeURIComponent(key)}`,
  );
  if (json?.__status) {
    const status = Number(json.__status);
    console.warn('[postcode-lookup] ideal-postcodes returned', status);
    // Only account-level refusals mean the paid provider cannot help for a
    // while (402 = credit exhausted, 401/403 = key refused). A 404 (unknown
    // postcode), 429 or 5xx is per-request — never trip the breaker for those.
    if ([401, 402, 403].includes(status)) markPaidProviderDown(status);
    return lookupPostcodesIo(pc);
  }

  const list: any[] = Array.isArray(json?.result) ? json.result : [];
  if (list.length === 0) return lookupPostcodesIo(pc);

  const addresses: PostcodeAddress[] = list.map((a: any) => {
    const line1 = [a.line_1, a.line_2, a.line_3]
      .map((x: unknown) => String(x || '').trim())
      .filter(Boolean)
      .join(', ');
    return {
      line1,
      city: titleCase(String(a.post_town || '').trim()),
      county: titleCase(String(a.county || a.district || '').trim()),
    };
  }).filter((a) => a.line1);

  if (addresses.length === 0) return lookupPostcodesIo(pc);

  return {
    ok: true, mode: 'full', postcode: formatUkPostcode(pc),
    city: addresses[0]!.city, county: addresses[0]!.county, addresses,
  };
}

/** `allowPaid: false` uses the free provider and never reads paid results from the cache. */
export async function runPostcodeLookup(
  rawPostcode: string,
  { allowPaid = true }: { allowPaid?: boolean } = {},
): Promise<PostcodeLookupResult> {
  const pc = normaliseUkPostcode(rawPostcode);

  if (!UK_POSTCODE_RE.test(pc)) {
    return {
      ok: false, mode: 'outcode', postcode: pc, city: '', county: '', addresses: [],
      message: 'Enter a valid UK postcode (e.g. SW1A 1AA).',
    };
  }

  const cacheKey = allowPaid ? pc : `free:${pc}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  let result: PostcodeLookupResult;
  try {
    const provider = !allowPaid || getPaidProviderOutage() ? 'postcodes-io' : getLookupProvider();
    if (provider === 'getaddress') {
      const key = await resolveGetAddressKey();
      result = key ? await lookupGetAddress(pc, key) : await lookupPostcodesIo(pc);
    } else if (provider === 'ideal') {
      result = await lookupIdealPostcodes(pc, process.env['IDEAL_POSTCODES_API_KEY']!);
    } else {
      result = await lookupPostcodesIo(pc);
    }

  } catch (err) {
    // Log server-side only; never surface upstream details to the customer.
    console.warn('[postcode-lookup] provider failed', (err as Error)?.name);
    return {
      ok: false, mode: 'outcode', postcode: formatUkPostcode(pc), city: '', county: '', addresses: [],
      message: 'Address lookup is unavailable right now — please enter your address manually.',
    };
  }

  if (result.ok) {
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
    cache.set(cacheKey, { at: Date.now(), value: result });
  }
  return result;
}

/**
 * Live health probe for the paid provider — used by the admin card only.
 * Returns whether the configured key is actually authorised upstream.
 */
export async function probeProviderHealth(): Promise<{ ok: boolean; status?: number; reason?: string }> {
  const provider = getLookupProvider();
  if (provider === 'postcodes-io') return { ok: true };
  try {
    if (provider === 'getaddress') {
      const key = await resolveGetAddressKey();
      if (!key) {
        return {
          ok: false,
          reason: 'Could not read an API key from getAddress.io — check the administration key.',
        };
      }
      const live = await lookupGetAddress('SW1A1AA', key);
      if (live.mode === 'full' && live.addresses.length > 0) {
        clearPaidProviderOutage();
        return { ok: true };
      }
      return {
        ok: false,
        reason:
          'Key is valid for the account but lookups are refused (usually an inactive/unpaid plan or a key restriction). Checkout uses the free city/county lookup meanwhile.',
      };
    }
    const json = await fetchJson(
      `https://api.ideal-postcodes.co.uk/v1/postcodes/SW1A1AA?api_key=${encodeURIComponent(process.env['IDEAL_POSTCODES_API_KEY']!)}`,
    );
    if (json?.__status) {
      const status = Number(json.__status);
      markPaidProviderDown(status);
      return { ok: false, status, reason: describeProviderStatus(status) };
    }
    clearPaidProviderOutage();
    const count = Array.isArray(json?.result) ? json.result.length : 0;
    return count > 0 ? { ok: true } : { ok: false, reason: 'Provider returned no addresses for the test postcode.' };
  } catch {

    return { ok: false, reason: 'Provider unreachable.' };
  }
}
