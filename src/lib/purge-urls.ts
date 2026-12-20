/**
 * Shared URL list for the scoped Cloudflare purge that follows every publish.
 *
 * Every public HTML page is stored at the edge by the phlabs-prerender Worker,
 * so a publish must clear ALL of them — not only the first few — or visitors
 * keep receiving the previous version of a page for up to 24 hours.
 * Hashed /assets/* files are never listed here: they are immutable and must
 * survive every publish.
 */

/** Cloudflare accepts at most 30 URLs per purge request. */
export const PURGE_BATCH_SIZE = 30;

/** Public pages stored at the edge that may be missing from the sitemap. */
export const ALWAYS_PURGE_PATHS = [
  '/',
  '/products',
  '/research',
  '/resources',
  '/compound',
  '/compare',
  '/about',
  '/contact',
  '/quality-control',
  '/storage-guide',
  '/request-catalog',
  '/lab-reports',
  '/install',
  '/privacy-policy',
  '/terms-and-conditions',
  '/shipping-policy',
  '/refund-policy',
  '/cookies',
] as const;

const PRIMARY_HOST_RE = /^https:\/\/(www\.)?phlabs\.co\.uk\//;
const NON_HTML_RE = /\.(xml|txt|json|js|css|png|jpg|jpeg|webp|avif|svg|ico|woff2?|pdf)$/i;

/** Every HTML page URL listed in a sitemap document (primary host only). */
export function extractSitemapHtmlUrls(xml: string): string[] {
  const urls = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g))
    .map((m) => (m[1] ?? '').trim())
    .filter((u) => PRIMARY_HOST_RE.test(u))
    .filter((u) => !NON_HTML_RE.test(u));
  return Array.from(new Set(urls));
}

/** Full, de-duplicated purge list: sitemap pages, fixed pages, then feeds. */
export function buildPurgeUrlList(sitemapXml: string, origin: string, feeds: string[]): string[] {
  const fixed = ALWAYS_PURGE_PATHS.map((p) => `${origin}${p}`);
  return Array.from(new Set([...fixed, ...extractSitemapHtmlUrls(sitemapXml), ...feeds]));
}

/** Split a URL list into purge requests of at most `size` URLs each. */
export function chunkUrls(urls: string[], size: number = PURGE_BATCH_SIZE): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < urls.length; i += size) out.push(urls.slice(i, i + size));
  return out;
}
