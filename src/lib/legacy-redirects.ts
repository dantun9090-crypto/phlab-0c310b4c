/**
 * 301 redirects from legacy (Wegic) URLs to the current PH Labs structure.
 *
 * Evaluated in src/server.ts BEFORE the TanStack handler runs so search
 * engines see proper 301s and no rendering happens for old paths.
 */

type RedirectRule =
  | { type: "exact"; from: string; to: string }
  | { type: "prefix"; from: string; to: string };

const RULES: RedirectRule[] = [
  // Old homepage variants
  { type: "exact", from: "/home", to: "/" },
  { type: "exact", from: "/index", to: "/" },
  { type: "exact", from: "/index.html", to: "/" },

  // Old shop / product URLs
  { type: "exact", from: "/shop", to: "/products" },
  { type: "prefix", from: "/shop/", to: "/products/" },
  { type: "prefix", from: "/product/", to: "/products/" },
  { type: "prefix", from: "/store/", to: "/products/" },
  { type: "exact", from: "/store", to: "/products" },
  // Dead GMC-safe slug deleted in Admin — reclaim inbound link equity
  // (Ahrefs 2026-12-24: 13 referring pages → 404 for every UA).
  { type: "exact", from: "/products/motphl", to: "/products/mots-c-research-peptide" },
  { type: "exact", from: "/catalog", to: "/products" },
  { type: "exact", from: "/catalogue", to: "/products" },

  // SEO consolidation 2026-12-20 (owner decision): fold duplicate-article
  // URLs into their GSC winners — BPC and GHK-Cu clusters cannibalised
  // impressions across 2-3 URLs each (GSC/Ahrefs exports 2026-12-20).
  { type: "exact", from: "/resources/bpc-157-vs-tb-500", to: "/resources/bpc-157-vs-tb-500-comparison" },
  { type: "exact", from: "/research/bpc-157-vs-tb-500", to: "/resources/bpc-157-vs-tb-500-comparison" },
  { type: "exact", from: "/resources/ghk-cu-research-guide", to: "/resources/ghk-cu-copper-peptide-research" },
  { type: "exact", from: "/research/ghk-cu-guide", to: "/resources/ghk-cu-copper-peptide-research" },

  // Old blog / resources
  { type: "exact", from: "/blog", to: "/resources" },
  { type: "prefix", from: "/blog/", to: "/resources/" },
  { type: "prefix", from: "/post/", to: "/resources/" },
  { type: "prefix", from: "/posts/", to: "/resources/" },
  { type: "prefix", from: "/articles/", to: "/resources/" },

  // Old static pages
  { type: "exact", from: "/faq", to: "/resources" },
  { type: "exact", from: "/faqs", to: "/resources" },
  { type: "exact", from: "/contact-us", to: "/contact" },
  { type: "exact", from: "/about-us", to: "/about" },
  { type: "exact", from: "/terms", to: "/terms-and-conditions" },
  { type: "exact", from: "/tos", to: "/terms-and-conditions" },
  { type: "exact", from: "/privacy", to: "/privacy-policy" },
  { type: "exact", from: "/cookie-policy", to: "/cookies" },
  { type: "exact", from: "/shipping", to: "/shipping-policy" },
  { type: "exact", from: "/returns", to: "/refund-policy" },
  { type: "exact", from: "/refunds", to: "/refund-policy" },
  { type: "exact", from: "/lab-results", to: "/lab-reports" },
  { type: "exact", from: "/coa", to: "/lab-reports" },
  { type: "exact", from: "/quality", to: "/quality-control" },
  { type: "exact", from: "/storage", to: "/storage-guide" },

  // Wegic generic page prefix
  { type: "prefix", from: "/pages/", to: "/" },
  { type: "prefix", from: "/page/", to: "/" },

  // check-domains-allow-next-line: nazwa starej domeny tylko w komentarzu
  // Legacy long product slugs from prohealthpeptides.co.uk → CURRENT Firestore
  // slugs. Targets MUST match real slugs in product_stock collection
  // (otherwise redirect lands on a 404 and Prerender keeps serving 404).
  // Current canonical slugs (as of 2026-05-30):
  //   bpc-157, glow-blend, klow-blend, pt-141-research-peptide,
  //   retatrutide-research-peptide, tb-500-thymosin-beta-4,
  //   mots-c-research-peptide, kpv-research-peptide,
  //   tirzepatide-research-peptide, melanotan-ii-research-peptide,
  //   bacteriostatic-water-research-compound, ghk-cu-research-peptide,
  //   nad-research-compound.

  // Tirzepatide
  { type: "exact", from: "/products/tirzepatide", to: "/products/tirzepatide-research-peptide" },
  { type: "exact", from: "/products/tirzepatide-research-reference-compound-for-lab-use", to: "/products/tirzepatide-research-peptide" },
  { type: "exact", from: "/products/tirzepatide-synthetic-peptide-analytical-standard-99-hplc-cas-2023788-19-2-for-research-use-only-ruo", to: "/products/tirzepatide-research-peptide" },

  // Retatrutide
  { type: "exact", from: "/products/retatrutide", to: "/products/retatrutide-research-peptide" },
  { type: "exact", from: "/products/retatrutide-laboratory-research-reference-compound", to: "/products/retatrutide-research-peptide" },
  { type: "exact", from: "/products/retatrutide-synthetic-peptide-analytical-standard-99-hplc-cas-2381089-83-2-for-research-use-only-ruo", to: "/products/retatrutide-research-peptide" },

  // GHK-Cu
  { type: "exact", from: "/products/ghk-cu", to: "/products/ghk-cu-research-peptide" },
  { type: "exact", from: "/products/ghk-cu-copper-peptide", to: "/products/ghk-cu-research-peptide" },
  { type: "exact", from: "/products/ghk-cu-copper-tripeptide-lab-reference-compound", to: "/products/ghk-cu-research-peptide" },
  { type: "exact", from: "/products/ghk-cu-synthetic-tripeptide-copper-complex-analytical-standard-99-hplc-cas-89030-95-5-for-research-use-only-ruo", to: "/products/ghk-cu-research-peptide" },

  // MOTS-c
  { type: "exact", from: "/products/mots-c", to: "/products/mots-c-research-peptide" },
  { type: "exact", from: "/products/mots-c-mitochondrial-peptide-lab-reference-compound", to: "/products/mots-c-research-peptide" },
  { type: "exact", from: "/products/mots-c-synthetic-16-residue-peptide-analytical-standard-99-hplc-cas-1627580-64-6-for-research-use-only-ruo", to: "/products/mots-c-research-peptide" },

  // Melanotan-II / MT-2
  { type: "exact", from: "/products/mt-2", to: "/products/melanotan-ii-research-peptide" },
  { type: "exact", from: "/products/mt-2-melanotan-ii", to: "/products/melanotan-ii-research-peptide" },
  { type: "exact", from: "/products/melanotan-ii", to: "/products/melanotan-ii-research-peptide" },
  { type: "exact", from: "/products/melanotan-2", to: "/products/melanotan-ii-research-peptide" },
  { type: "exact", from: "/products/melanotan-2-research-peptide", to: "/products/melanotan-ii-research-peptide" },
  { type: "exact", from: "/products/melanotan-ii-laboratory-research-compound-research", to: "/products/melanotan-ii-research-peptide" },
  { type: "exact", from: "/products/melanotan-ii-laboratory-reference-compound-research", to: "/products/melanotan-ii-research-peptide" },
  { type: "exact", from: "/products/melanotan-ii-synthetic-cyclic-heptapeptide-analytical-standard-99-hplc-cas-121062-08-6-for-research-use-only-ruo", to: "/products/melanotan-ii-research-peptide" },

  // NAD+
  { type: "exact", from: "/products/nad", to: "/products/nad-research-compound" },
  { type: "exact", from: "/products/nad-plus", to: "/products/nad-research-compound" },
  { type: "exact", from: "/products/nad-nicotinamide-adenine-dinucleotide", to: "/products/nad-research-compound" },
  { type: "exact", from: "/products/nad-nicotinamide-adenine-dinucleotide-lab-use-only", to: "/products/nad-research-compound" },
  { type: "exact", from: "/products/nicotinamide-adenine-dinucleotide-nad-analytical-standard-99-hplc-cas-53-84-9-laboratory-reagent-for-research-use-only-ruo", to: "/products/nad-research-compound" },

  // BPC-157
  { type: "exact", from: "/products/synthetic-pentadecapeptide-reference-material-10-mg-analytical-standard-99-hplc-cas-137525-51-0-for-in-vitro-research-use-only-ruo", to: "/products/bpc-157" },

  // KPV
  { type: "exact", from: "/products/kpv", to: "/products/kpv-research-peptide" },
  { type: "exact", from: "/products/kpv-tripeptide", to: "/products/kpv-research-peptide" },
  { type: "exact", from: "/products/kpv-tripeptide-reference-compound-for-lab-research", to: "/products/kpv-research-peptide" },
  { type: "exact", from: "/products/kpv-synthetic-tripeptide-lys-pro-val-analytical-standard-99-hplc-cas-67727-97-3-for-research-use-only-ruo", to: "/products/kpv-research-peptide" },

  // PT-141
  { type: "exact", from: "/products/pt-141", to: "/products/pt-141-research" },
  { type: "exact", from: "/products/pt-141-bremelanotide", to: "/products/pt-141-research" },
  { type: "exact", from: "/products/pt-141-synthetic-cyclic-heptapeptide-analytical-standard-99-hplc-cas-189691-06-3-for-research-use-only-ruo", to: "/products/pt-141-research" },

  // TB-500
  { type: "exact", from: "/products/tb-500", to: "/products/tb-500-thymosin-beta-4" },
  { type: "exact", from: "/products/thymosin-beta-4", to: "/products/tb-500-thymosin-beta-4" },
  { type: "exact", from: "/products/synthetic-heptapeptide-fragment-tb-500-analytical-standard-99-hplc-cas-77591-33-4-for-research-use-only-ruo", to: "/products/tb-500-thymosin-beta-4" },

  // Bacteriostatic water
  { type: "exact", from: "/products/bacteriostatic-water", to: "/products/bacteriostatic-water-research-compound" },
  { type: "exact", from: "/products/bacteriostatic-water-0-9-benzyl-alcohol-lab-diluent", to: "/products/bacteriostatic-water-research-compound" },
  // Singular /product/ legacy URL still indexed by Google — single-hop 301
  { type: "exact", from: "/product/bacteriostatic-water-0-9-benzyl-alcohol-lab-diluent", to: "/products/bacteriostatic-water-research-compound" },
  { type: "exact", from: "/products/bacteriostatic-water-0-9-benzyl-alcohol-laboratory-diluent-reagent-for-research-use-only-ruo", to: "/products/bacteriostatic-water-research-compound" },


  // Blends
  { type: "exact", from: "/products/glow-blend-laboratory-reference-blend-research-use", to: "/products/glow-blend" },
  { type: "exact", from: "/products/klow-blend-laboratory-reference-blend-research-use", to: "/products/klow-blend" },

  // Extra TB-500 legacy slug seen in Prerender 404 log
  { type: "exact", from: "/products/tb-500-thymosin-4-fragment-lab-reference-compound", to: "/products/tb-500-thymosin-beta-4" },

  // Discontinued products → redirect to catalogue (better than 404 for SEO).
  { type: "exact", from: "/products/hexarelin", to: "/products" },
  { type: "exact", from: "/products/mod-grf-1-29", to: "/products" },
  { type: "exact", from: "/products/follistatin-344", to: "/products" },
  { type: "exact", from: "/products/cerebrolysin", to: "/products" },
  { type: "exact", from: "/products/cjc-1295", to: "/products" },
  { type: "exact", from: "/products/igf-1-lr3", to: "/products" },
  { type: "exact", from: "/products/ipamorelin", to: "/resources/ipamorelin-ghrp-research" },
  { type: "exact", from: "/products/kisspeptin-10", to: "/products" },
  { type: "exact", from: "/products/oxytocin", to: "/products" },
  { type: "exact", from: "/products/selank", to: "/products" },
  { type: "exact", from: "/products/semax", to: "/products" },
  { type: "exact", from: "/products/semaglutide", to: "/products" },
  // epithalon → handled below as 410 Gone (discontinued, no replacement product)
  { type: "exact", from: "/products/ss-31-elamipretide", to: "/products" },
  { type: "exact", from: "/products/ss-31", to: "/products" },
  { type: "exact", from: "/products/elamipretide", to: "/products" },

  // Old Shopify-era landing & collection URLs (still in Bing/Google index).
  // NOTE: only the bare /landing URL redirects to home — /landing/:slug routes
  // are real Firestore-backed landing pages handled by src/pages/LandingPage,
  // so a broad /landing/ prefix rule would 301 them to a 404.
  { type: "exact", from: "/landing", to: "/" },
  { type: "exact", from: "/collections/all", to: "/products" },
  { type: "prefix", from: "/collections/", to: "/products" },

  // Legacy products in Bing/Google index but never offered → catalogue
  { type: "exact", from: "/products/mk-677-ibutamoren", to: "/products" },
  { type: "exact", from: "/products/mk-677", to: "/products" },
  { type: "exact", from: "/products/ibutamoren", to: "/products" },
  { type: "exact", from: "/products/ghrp-6", to: "/products" },
  { type: "exact", from: "/products/ghrp-2", to: "/products" },
  { type: "exact", from: "/products/cjc-1295-dac", to: "/products" },
  { type: "exact", from: "/products/cjc-1295-no-dac", to: "/products" },

  // Bare-slug variants (some external links use root-level slugs)
  { type: "exact", from: "/mk-677-ibutamoren", to: "/products" },
  { type: "exact", from: "/mk-677", to: "/products" },
  { type: "exact", from: "/ibutamoren", to: "/products" },
  { type: "exact", from: "/ghrp-6", to: "/products" },
  { type: "exact", from: "/ghrp-2", to: "/products" },
  { type: "exact", from: "/cjc-1295-dac", to: "/products" },
  { type: "exact", from: "/cjc-1295-no-dac", to: "/products" },
  { type: "exact", from: "/ss-31", to: "/products" },
  { type: "exact", from: "/elamipretide", to: "/products" },

  // NOTE: Firestore doc-ID style URLs (e.g. /products/2s5IGEx2RgUDLfbfjBbF)
  // are intentionally NOT redirected here — the /products/$slug route
  // resolves them to the matching product page (used by Google Merchant feed).

  // === PHL{N} alias migration (2026-06-26) ===
  // Old dual-entry aliases → new sequential PHL{N}A / PHL{N}B URLs.
  // Keep these forever — they prevent SEO loss on previously-indexed
  // Merchant feed landing pages.
  { type: "exact", from: "/products/reta-10-phl", to: "/products/phl-1a" },
  { type: "exact", from: "/products/retatrutide-10mg-phl", to: "/products/phl-1b" },
  { type: "exact", from: "/products/reta-20-phl", to: "/products/phl-2a" },
  { type: "exact", from: "/products/retatrutide-20mg-phl", to: "/products/phl-2b" },
  { type: "exact", from: "/products/bpc-10-phl", to: "/products/phl-3a" },
  { type: "exact", from: "/products/bpc-157-10mg-phl", to: "/products/phl-3b" },
  { type: "exact", from: "/products/ghk-01-phl", to: "/products/phl-4a" },
  { type: "exact", from: "/products/ghk-cu-phl", to: "/products/phl-4b" },
  { type: "exact", from: "/products/mots-01-phl", to: "/products/phl-5a" },
  { type: "exact", from: "/products/mots-c-phl", to: "/products/phl-5b" },
  { type: "exact", from: "/products/h3n8wp", to: "/products/phl-6a" },
  { type: "exact", from: "/products/h3n8wq", to: "/products/phl-6b" },
  { type: "exact", from: "/products/v9r4tb", to: "/products/phl-7a" },
  { type: "exact", from: "/products/v9r4tc", to: "/products/phl-7b" },
  { type: "exact", from: "/products/z2j5fd", to: "/products/phl-8a" },
  { type: "exact", from: "/products/z2j5fe", to: "/products/phl-8b" },
  { type: "exact", from: "/products/z2j6gd", to: "/products/phl-9a" },
  { type: "exact", from: "/products/z2j6ge", to: "/products/phl-9b" },
  { type: "exact", from: "/products/z2j7hd", to: "/products/phl-10a" },
  { type: "exact", from: "/products/z2j7he", to: "/products/phl-10b" },
  { type: "exact", from: "/products/q8x1ly", to: "/products/phl-11a" },
  { type: "exact", from: "/products/q8x1lz", to: "/products/phl-11b" },
  { type: "exact", from: "/products/t4w9rm", to: "/products/phl-12a" },
  { type: "exact", from: "/products/t4w9rn", to: "/products/phl-12b" },
  { type: "exact", from: "/products/f6c3vp", to: "/products/phl-13a" },
  { type: "exact", from: "/products/f6c3vq", to: "/products/phl-13b" },
  { type: "exact", from: "/products/u2s8gk", to: "/products/phl-14a" },
  { type: "exact", from: "/products/u2s8gl", to: "/products/phl-14b" },
  { type: "exact", from: "/products/d9p1ox", to: "/products/phl-15a" },
  { type: "exact", from: "/products/d9p1oy", to: "/products/phl-15b" },

  // === Reversed /compare/ pairs consolidated (2026-09-26) ===
  // Unique FAQs from the removed pages were merged into the kept page
  // (see COMPARE_CONSOLIDATION in src/lib/programmatic-seo.ts).
  { type: "exact", from: "/compare/ghk-cu-vs-bpc-157", to: "/compare/bpc-157-vs-ghk-cu" },
  { type: "exact", from: "/compare/ghk-cu-vs-tb-500", to: "/compare/tb-500-vs-ghk-cu" },
  { type: "exact", from: "/compare/kpv-vs-bpc-157", to: "/compare/bpc-157-vs-kpv" },
  { type: "exact", from: "/compare/ipamorelin-vs-ghrp-2", to: "/compare/ghrp-2-vs-ipamorelin" },
  { type: "exact", from: "/compare/tirzepatide-vs-retatrutide", to: "/compare/retatrutide-vs-tirzepatide" },
  { type: "exact", from: "/compare/glow-vs-klow", to: "/compare/klow-vs-glow" },
  { type: "exact", from: "/compare/tb-500-vs-bpc-157", to: "/compare/bpc-157-vs-tb-500" },
  { type: "exact", from: "/compare/nad-plus-vs-mots-c", to: "/compare/mots-c-vs-nad-plus" },
  { type: "exact", from: "/compare/klow-vs-glow-blend", to: "/compare/klow-vs-glow" },
];


/**
 * Returns a destination path (with leading slash) for a legacy URL,
 * or null if the path is not a known legacy URL.
 */
/**
 * Junk suffixes left by broken scrapers / email clients that copy the
 * closing quote of an href attribute into the URL (…%22, …%22%3E).
 * Ahrefs 404 report 2026-12-24: 7 product/category URLs × 4 referring
 * pages each — real pages 404ing purely because of the suffix.
 */
const JUNK_SUFFIX_RE = /(?:%22|%3e|%3c|"|<|>)+$/i;

export function resolveLegacyRedirect(pathname: string): string | null {
  // Normalise trailing slash (except root)
  const clean =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;

  // Junk suffix → 301 to the clean path (one hop; resolveFinalRedirect
  // chains any legacy rule that matches the stripped path afterwards).
  const dejunkedRaw = clean.replace(JUNK_SUFFIX_RE, "");
  const dejunked =
    dejunkedRaw.length > 1 && dejunkedRaw.endsWith("/")
      ? dejunkedRaw.slice(0, -1)
      : dejunkedRaw;
  if (dejunked !== clean && dejunked.length > 1) return dejunked;

  // Exact matches take priority over prefix matches so legacy product slugs
  // (e.g. /product/bacteriostatic-water-0-9-benzyl-alcohol-lab-diluent) map
  // to the CURRENT canonical slug rather than the literal /products/<same>
  // tail produced by the generic /product/ → /products/ prefix rule.
  for (const rule of RULES) {
    if (rule.type === "exact" && clean === rule.from) return rule.to;
  }
  for (const rule of RULES) {
    if (rule.type === "prefix" && clean.startsWith(rule.from)) {
      const tail = clean.slice(rule.from.length);
      return rule.to + tail;
    }
  }
  return null;
}

/**
 * Resolve a path to its FINAL destination by following rule chains, so
 * every legacy URL answers with exactly one 301 hop. Returns null when the
 * path is not redirected. Loop-safe (stops on a revisited path).
 */
export function resolveFinalRedirect(pathname: string): string | null {
  let current = resolveLegacyRedirect(pathname);
  if (!current) return null;
  const seen = new Set<string>([pathname, current]);
  for (let i = 0; i < 8; i++) {
    const next = resolveLegacyRedirect(current);
    if (!next || next === current || seen.has(next)) break;
    seen.add(next);
    current = next;
  }
  return current;
}

/**
 * Legacy Wegic template URLs that no longer exist and have no equivalent.
 * These should return HTTP 410 Gone so Google removes them from its crawl
 * queue (vs the current SPA render that confuses crawlers into "Discovered –
 * currently not indexed").
 */
const GONE_PREFIXES = [
  "/blog-single-page-layout/",
  "/jobs-1-item/",
  "/jobs-1/",
  "/jobs-list/",
  "/job-detail/",
  "/team-1-item/",
  "/team-1/",
  "/project-1-item/",
  "/project-1/",
  "/portfolio-1-item/",
  "/portfolio-1/",
  "/service-1-item/",
  "/service-1/",
  "/feature-1-item/",
  "/feature-1/",
  "/news-1-item/",
  "/news-1/",
  "/event-1-item/",
  "/event-1/",
  "/testimonial-1-item/",
  "/case-study-1-item/",
  // Decommissioned peptide calculator — feature fully removed 2026-07-18.
  // Google must be able to crawl these to see the 410 + noindex; do NOT
  // add them to robots.txt Disallow.
  "/peptide-calculator/",
  "/calculator/",
];

const GONE_EXACT = new Set<string>([
  "/blog-single-page-layout",
  "/jobs-1-item",
  "/jobs-1",
  "/team-1",
  "/project-1",
  "/portfolio-1",
  "/service-1",
  "/feature-1",
  "/news-1",
  "/event-1",
  // Discontinued products with no replacement — hard 410 (avoid soft-404
  // signal from redirecting to /products which has unrelated content).
  "/products/epithalon",
  // Decommissioned peptide calculator — feature fully removed 2026-07-18.
  "/peptide-calculator",
  "/calculator",
]);

/**
 * Returns true when the path is a known dead Wegic template URL that should
 * be answered with HTTP 410 Gone.
 */
export function isGoneLegacyPath(pathname: string): boolean {
  const clean =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  if (GONE_EXACT.has(clean)) return true;
  return GONE_PREFIXES.some((p) => clean.startsWith(p));
}

