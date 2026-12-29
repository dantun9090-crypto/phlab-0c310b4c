/**
 * Guards for internal "related product" links rendered from public content.
 *
 * UNLISTED_PRODUCT_SLUGS — must never be linked as product pages from public
 * pages:
 *   - VIP-delisted compounds: crawlers get an intentional edge-404 and
 *     anonymous visitors get 404 too, so linking them = broken link for
 *     everyone except logged-in VIPs (who use the VIP store instead).
 *  - Compounds with authored research content but no live product page yet.
 *
 * PRODUCT_SLUG_REDIRECTS — legacy short slugs that answer with a 301; internal
 * links point at the final URL directly (no redirect hop, keeps crawl equity).
 */
const UNLISTED_PRODUCT_SLUGS = new Set([
  // VIP-store only (intentional — not crawlable, see worker DELISTED_PRODUCT_PATHS).
  // 2026-12-16: retatrutide/tirzepatide slugs relisted for the temporary stock
  // clearance (owner decision) — put them back here when the clearance ends.
  "r3tatrutid3",
  "r3tatrutid33",
  // No live product page yet (content authored ahead of stock)
  "epithalon",
  "selank",
  "semax",
  "semaglutide",
  "cjc-1295",
  "follistatin-344",
  "cjc-1295-ipamorelin-blend",
  "selank-research-peptide",
  "semax-research-peptide",
  "tesamorelin-research-peptide",
  // /products/ipamorelin 301s to an article, so there is no product page to link.
  "ipamorelin",
]);

const PRODUCT_SLUG_REDIRECTS: Record<string, string> = {
  retatrutide: "retatrutide-research-peptide",
  tirzepatide: "tirzepatide-research-peptide",
  "ghk-cu": "ghk-cu-research-peptide",
  kpv: "kpv-research-peptide",
  "melanotan-2": "melanotan-ii-research-peptide",
  "mots-c": "mots-c-research-peptide",
  "nad-plus": "nad-research-compound",
  "pt-141": "pt-141-research",
  "pt-141-research-peptide": "pt-141-research",
  "tb-500": "tb-500-thymosin-beta-4",
  "bacteriostatic-water": "bacteriostatic-water-research-compound",
};

/**
 * Drops entries whose product page is not publicly linkable and rewrites
 * legacy short slugs to their final URLs. Preserves entry shape.
 */
export function filterLinkableProducts<T extends { slug: string }>(items: T[]): T[] {
  return items
    .filter((i) => !UNLISTED_PRODUCT_SLUGS.has(i.slug))
    .map((i) => {
      const finalSlug = PRODUCT_SLUG_REDIRECTS[i.slug];
      return finalSlug ? { ...i, slug: finalSlug } : i;
    });
}
