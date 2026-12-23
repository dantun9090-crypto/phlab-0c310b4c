/**
 * Search titles and descriptions for /products/category/<slug> pages.
 *
 * Single source for the server head (metaForPath in seo-meta.ts) and the
 * client title (CategoryPage). Single-compound hubs use "… Peptides UK —
 * Research Range" so they never share a title with the product page itself.
 * Limits: title ≤ 60 chars, description ≤ 160 chars. Research-only wording.
 */
export interface CategorySeo {
  title: string;
  description: string;
}

export const CATEGORY_SEO: Record<string, CategorySeo> = {
  "tissue-repair": {
    title: "Tissue Repair Peptides UK | PH Labs",
    description:
      "HPLC-verified tissue repair research peptides — BPC-157, TB-500 and more. ≥99% purity, CoA included, free UK shipping over £50. Laboratory research use only.",
  },
  "metabolic-signaling": {
    title: "GLP-1 Research Peptides UK — Metabolic Signaling | PH Labs",
    description:
      "GLP-1 and metabolic-signaling research peptides: HPLC-verified 99%+ purity, CoA per batch, UK dispatch. For laboratory research use only.",
  },
  "cellular-aging": {
    title: "Longevity Research Peptides UK | PH Labs",
    description:
      "UK supplier of longevity research compounds — MOTS-c, NAD+, GHK-Cu and more. HPLC-tested, ≥99% purity, CoA included. Laboratory research use only.",
  },
  neurological: {
    title: "Nootropic Research Peptides UK | PH Labs",
    description:
      "Nootropic and neuropeptide research compounds in the UK. HPLC-verified, ≥99% purity, CoA included. For laboratory research use only.",
  },
  melanin: {
    title: "Melanocortin Peptides UK | PH Labs",
    description:
      "HPLC-tested melanocortin research peptides UK — Melanotan II, PT-141 and more. ≥99% purity, CoA included, UK dispatch. For laboratory research use only.",
  },
  blends: {
    title: "Research Peptide Blends UK — KLOW & GLOW | PH Labs",
    description:
      "Research peptide blends UK, including KLOW and GLOW. HPLC-verified components, batch CoA included, UK dispatch. For laboratory research use only.",
  },
  accessories: {
    title: "Peptide Research Accessories UK | PH Labs",
    description:
      "Laboratory accessories for peptide research, including bacteriostatic water. UK dispatch. For laboratory research use only.",
  },
  "bpc-157": {
    title: "BPC-157 Peptides UK — Research Range + CoA | PH Labs",
    description:
      "BPC-157 UK research peptide range. HPLC-tested ≥99% purity with batch Certificate of Analysis. For laboratory research only — not for human consumption.",
  },
  retatrutide: {
    title: "Retatrutide Peptides UK — Research Range + CoA | PH Labs",
    description:
      "Retatrutide UK research peptide range. HPLC-verified ≥99% purity with batch CoA. For laboratory research only — not for human consumption.",
  },
  tirzepatide: {
    title: "Tirzepatide Peptides UK — Research Range + CoA | PH Labs",
    description:
      "Tirzepatide UK research peptide range. HPLC-verified ≥99% purity with batch CoA. For laboratory research only — not for human consumption.",
  },
  "tb-500": {
    title: "TB-500 Peptides UK — Thymosin β-4 Research Range | PH Labs",
    description:
      "TB-500 (Thymosin β-4 fragment) UK research peptide range. HPLC ≥99% purity with batch CoA. For laboratory research only — not for human consumption.",
  },
  "ghk-cu": {
    title: "GHK-Cu Peptides UK — Copper Tripeptide Range | PH Labs",
    description:
      "GHK-Cu (copper tripeptide) UK research range. HPLC ≥99% purity with batch CoA. For laboratory research only — not for human consumption.",
  },
  "bacteriostatic-water": {
    title: "Bacteriostatic Water UK — Lab Diluent 0.9% BA | PH Labs",
    description:
      "Bacteriostatic water (0.9% benzyl alcohol) UK — sterile laboratory diluent for in-vitro reconstitution. For research use only — not for human consumption.",
  },
};
