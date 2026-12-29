/**
 * Pure SEO metadata helpers shared by the splat route and the
 * automated regression check (scripts/seo-check.ts).
 *
 * Keeping this module dependency-free lets us import it from Node without
 * pulling in the TanStack/React route runtime.
 */

import { ARTICLE_SEO } from "./article-seo";
import { CATEGORY_SEO } from "./category-seo";

export const SEO_LIMITS = {
  /** Max <title> length before search engines truncate. */
  titleMax: 60,
  /** Max meta description length before search engines truncate. */
  descriptionMax: 160,
  /** Soft lower bound — anything shorter is usually too thin. */
  descriptionMin: 50,
} as const;

export const SITE_URL = "https://phlabs.co.uk";
export const SITE_NAME = "PH Labs UK";
export const BRAND = "PH Labs UK";

// ── Domain guard ──────────────────────────────────────────────────────────
// Wymusza, by SITE_URL pozostawał kanoniczną domeną produkcyjną.
// Zapobiega regresji, w której meta/canonical/sitemap zostałyby wygenerowane
// z błędną domeną (literówki i stare hosty wymieniamy jako wzorce do blokady).
const FORBIDDEN_DOMAINS = [
  // check-domains-allow-next-line
  { needle: "phplabs", reason: "literówka — poprawnie 'phlabs' (jedno 'p')" },
  // check-domains-allow-next-line
  { needle: "phlab.lovable.app", reason: "stary preview URL — używaj phlabs.co.uk" },
  // check-domains-allow-next-line
  { needle: "prohealthpeptides.co.uk", reason: "stara domena — używaj phlabs.co.uk" },
];
const CANONICAL_HOST = "phlabs.co.uk";
{
  const url = SITE_URL.toLowerCase();
  for (const { needle, reason } of FORBIDDEN_DOMAINS) {
    if (url.includes(needle)) {
      throw new Error(
        `[seo-meta] SITE_URL zawiera zabronioną domenę "${needle}" (${reason}). ` +
          `Oczekiwano https://${CANONICAL_HOST}.`,
      );
    }
  }
  if (!url.startsWith(`https://${CANONICAL_HOST}`)) {
    console.warn(
      `[seo-meta] OSTRZEŻENIE: SITE_URL="${SITE_URL}" nie wskazuje na https://${CANONICAL_HOST}.`,
    );
  }
}

/** Asercja używana przez generatory sitemap/robots/meta przed wypisaniem URL. */
export function assertCanonicalUrl(url: string, context = "url"): void {
  const lower = url.toLowerCase();
  for (const { needle, reason } of FORBIDDEN_DOMAINS) {
    if (lower.includes(needle)) {
      throw new Error(
        `[seo-meta] ${context} zawiera zabronioną domenę "${needle}" (${reason}): ${url}`,
      );
    }
  }
}

/**
 * Build the canonical URL for a splat-rendered path. Strips leading and
 * trailing slashes from the splat so /products and /products/ produce the
 * exact URL the sitemap advertises. Home ("") stays as "${SITE_URL}/".
 */
export function canonicalUrl(splat: string): string {
  const normalised = (splat || "").replace(/^\/+|\/+$/g, "");
  return normalised ? `${SITE_URL}/${normalised}` : `${SITE_URL}/`;
}


export type PageMeta = {
  title: string;
  description: string;
  ogType: "website" | "product" | "article";
  /** Exact, approved strings — skip length clamping. */
  exact?: boolean;
};

export function titleize(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(" ");
}

/** Clamp a string to a max length, trimming on a word boundary where possible. */
export function clamp(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).trimEnd() + "…";
}

export function metaForPath(splat: string): PageMeta {
  const path = (splat || "").replace(/^\/+|\/+$/g, "");
  const segments = path.split("/").filter(Boolean);
  const first = segments[0] ?? "";
  const last = segments[segments.length - 1] ?? "";

  if (segments[0] === "products" && segments[1] === "category" && segments.length === 3) {
    const cat = CATEGORY_SEO[last];
    if (cat) return { title: cat.title, description: cat.description, ogType: "website", exact: true };
  }

  if (first === "products" && segments.length > 1) {
    const name = titleize(last);
    return {
      title: clamp(`${name} — Peptide | ${BRAND}`, SEO_LIMITS.titleMax),
      description: clamp(
        `${name}: HPLC-verified research peptide with COA. UK dispatch from PH Labs.`,
        SEO_LIMITS.descriptionMax,
      ),
      ogType: "product",
    };
  }

  // Per-slug overrides for articles where the generic pattern under-performs
  // in search (low CTR despite impressions).
  const articleMetaOverrides: Record<string, PageMeta> = {
    "research-peptides-uk": {
      title: "Research Peptides UK: Sourcing & Purity Guide 2027 | PH Labs",
      description:
        "Research peptides UK guide: how to assess purity (HPLC, LC-MS, CoA), storage, legality for laboratory research and what third-party testing proves.",
      ogType: "article",
      exact: true,
    },
    "bpc-157-vs-tb-500-comparison": {
      title: "BPC-157 vs TB-500: Research Comparison (2027) | PH Labs",
      description:
        "BPC-157 vs TB-500 (BPC 157 and TB500) compared: mechanisms, half-life and research applications side by side. For laboratory research use only.",
      ogType: "article",
      exact: true,
    },
    "hplc-testing-explained": {
      title: "HPLC Testing Explained: Reading Peptide Purity Reports",
      description:
        "What HPLC testing shows: reversed-phase at 214 nm, peak area and LC-MS confirmation, plus a line-by-line walkthrough of a real batch CoA.",
      ogType: "article",
      exact: true,
    },
    "how-to-read-hplc-certificate-of-analysis": {
      title: "How to Read a Peptide CoA: HPLC Chromatogram Guide | PH Labs",
      description:
        "Step by step: batch number, purity %, retention time and peak area — plus the red flags that reveal fake or recycled peptide certificates.",
      ogType: "article",
      exact: true,
    },
    "wolverine-stack-bpc-157-tb-500": {
      title: "Wolverine Stack: BPC-157 + TB-500 Research Guide | PH Labs",
      description:
        "Wolverine stack explained: what BPC-157 and TB-500 each contribute in preclinical models, mechanisms and study design. For laboratory research use only.",
      ogType: "article",
      exact: true,
    },
    "cjc-1295-vs-ipamorelin": {
      title: "CJC-1295 vs Ipamorelin: Research Guide (2027) | PH Labs",
      description:
        "CJC-1295 vs ipamorelin compared: GHRH analogue vs GHS-R1a agonist, half-life, selectivity and study design. For laboratory research use only.",
      ogType: "article",
      exact: true,
    },
    "ipamorelin-vs-tesamorelin": {
      title: "Ipamorelin vs Tesamorelin: Research Guide (2027) | PH Labs",
      description:
        "Ipamorelin vs tesamorelin compared: GHS-R1a agonist vs stabilised GHRH(1-44) analogue, pharmacology and published data. Laboratory research use only.",
      ogType: "article",
      exact: true,
    },
    "ghk-cu-vs-bpc-157": {
      title: "GHK-Cu vs BPC-157: Research Guide (2027) | PH Labs",
      description:
        "GHK-Cu vs BPC-157 compared: copper tripeptide vs pentadecapeptide, signalling pathways, preclinical data and handling. Laboratory research use only.",
      ogType: "article",
      exact: true,
    },
    "ipamorelin-ghrp-research": {
      title: "GHRP-2 vs Ipamorelin vs GHRP-6: Research Guide | PH Labs",
      description:
        "GHRP-2 vs ipamorelin vs GHRP-6: how each signals through GHS-R, what receptor selectivity means for study design and the key differences compared.",
      ogType: "article",
      exact: true,
    },
    "complete-uk-peptide-guide-2025": {
      title: "UK Peptide Guide 2027: BPC-157, TB-500 & GLP-1 Research",
      description:
        "The complete UK guide to research peptides in 2027: sourcing, HPLC purity verification, storage, compliance and the most-studied compounds. CoA per batch.",
      ogType: "article",
      exact: true,
    },
    "what-is-retatrutide": {
      title: "What Is Retatrutide? Triple-Agonist Research | PH Labs",
      description:
        "Retatrutide explained for researchers: GIP/GLP-1/glucagon triple-agonist mechanism, preclinical findings and purity verification. UK stock, CoA per batch.",
      ogType: "article",
      exact: true,
    },
    "peptide-storage-reconstitution": {
      title: "Peptide Reconstitution Protocol: Solvents & Storage",
      description:
        "Step-by-step laboratory protocol: solvent selection, concentration calculation, reconstitution technique and long-term storage for research peptides.",
      ogType: "article",
      exact: true,
    },
    "selank-anxiolytic-nootropic-peptide": {
      title: "Selank Research Guide: Anxiolytic Peptide Mechanisms",
      description:
        "Selank (tuftsin analogue) in preclinical research: GABAergic, serotonergic and BDNF modulation in anxiety, memory and immune models. Research use only.",
      ogType: "article",
      exact: true,
    },
    "peptide-safety-legality-uk": {
      title: "Research Peptide Legality & Safety in the UK (2027)",
      description:
        "UK rules for buying research peptides: what 'research use only' means in practice, quality verification and the compliance points every laboratory should know.",
      ogType: "article",
      exact: true,
    },
  };

  if ((first === "research" || first === "resources") && segments.length > 1) {
    const override = articleMetaOverrides[last];
    if (override) return override;
    const shared = first === "resources" ? ARTICLE_SEO[last] : undefined;
    if (shared) return { title: shared.title, description: shared.description, ogType: "article", exact: true };
    const name = titleize(last);
    const parent = first === "research" ? "Research" : "Resource";
    return {
      title: clamp(`${name} — ${parent} | ${BRAND}`, SEO_LIMITS.titleMax),
      description: clamp(
        `${name}: ${parent.toLowerCase()} notes and references from PH Labs UK.`,
        SEO_LIMITS.descriptionMax,
      ),
      ogType: "article",
    };
  }


  const presets: Record<string, PageMeta> = {
    products: {
      title: `Buy Research Peptides UK | Catalogue | ${SITE_NAME}`,
      description: `Browse HPLC-verified research peptides from ${SITE_NAME}. Lab-tested purity, transparent COAs, fast UK dispatch.`,
      ogType: "website",
    },
    research: {
      title: `Peptide Research Library: Reference Hubs | ${SITE_NAME}`,
      description: "Research reference hubs for BPC-157, retatrutide, GHK-Cu, PT-141 and more: structure, QC data, storage and citations. Laboratory research use only.",
      ogType: "website",
    },
    resources: {
      title: `Peptide Research Guides & Lab Resources | ${SITE_NAME}`,
      description: "Peptide research guides for UK laboratories: compound profiles, HPLC and CoA explainers, storage and reconstitution protocols. Research use only.",
      ogType: "website",
    },
    "lab-reports": {
      title: `Lab Reports & Purity Certificates | ${SITE_NAME}`,
      description: `Third-party HPLC and mass-spectrometry reports for every batch of ${SITE_NAME} peptides.`,
      ogType: "website",
    },
    "quality-control": {
      title: `Quality Control — HPLC & MS Testing | ${SITE_NAME}`,
      description: `How ${SITE_NAME} verifies purity through HPLC and mass-spectrometry analysis on every batch.`,
      ogType: "website",
    },
    "storage-guide": {
      title: "Peptide Storage: How Long Do Peptides Last in the Fridge?",
      description: "Lyophilised peptides keep 12–24 months at −20°C and 3–6 months at 2–8°C; reconstituted, 7–14 days in the fridge. Full UK lab storage guide.",
      ogType: "article",
      exact: true,
    },
    about: {
      title: `About ${SITE_NAME}`,
      description: `UK-based research peptide supplier focused on HPLC-verified purity and transparent quality control.`,
      ogType: "website",
    },
    contact: {
      title: `Contact ${SITE_NAME}`,
      description: `Get in touch with ${SITE_NAME} for research peptide enquiries, lab reports, or trade accounts.`,
      ogType: "website",
    },
    "shipping-policy": {
      title: `Shipping Policy | ${SITE_NAME}`,
      description: `UK and international shipping information for ${SITE_NAME} research peptide orders.`,
      ogType: "website",
    },
    "refund-policy": {
      title: `Refund Policy | ${SITE_NAME}`,
      description: `Refund and returns policy for research peptide orders from ${SITE_NAME}.`,
      ogType: "website",
    },
    "terms-and-conditions": {
      title: `Terms & Conditions | ${SITE_NAME}`,
      description: `Terms and conditions for using ${SITE_NAME} and purchasing research peptides.`,
      ogType: "website",
    },
    "privacy-policy": {
      title: `Privacy Policy | ${SITE_NAME}`,
      description: `How ${SITE_NAME} collects, uses, and protects customer data.`,
      ogType: "website",
    },
    cookies: {
      title: `Cookie Policy | ${SITE_NAME}`,
      description: `How ${SITE_NAME} uses cookies and similar technologies on this site.`,
      ogType: "website",
    },
    search: {
      title: `Search | ${SITE_NAME}`,
      description: `Search the ${SITE_NAME} catalogue of research peptides.`,
      ogType: "website",
    },
  };

  if (first && presets[first]) return presets[first];

  const label = path ? titleize(last) : SITE_NAME;
  const trail = segments.length > 1 ? segments.slice(0, -1).map(titleize).join(" › ") : "";
  return {
    title: path ? `${label} | ${SITE_NAME}` : `${SITE_NAME} — HPLC-Verified Research Peptides`,
    description: path
      ? `${label}${trail ? ` (${trail})` : ""} — information and resources from ${SITE_NAME}, UK supplier of HPLC-verified research peptides.`
      : `${SITE_NAME} — UK supplier of HPLC-verified research peptides with transparent COAs and fast dispatch.`,
    ogType: "website",
  };
}
