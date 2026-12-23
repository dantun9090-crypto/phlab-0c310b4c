/**
 * Search titles and descriptions for Resources articles that have no
 * hand-written `seoTitle` / `seoDescription` in articles.ts.
 *
 * Single source for both the server head (metaForPath in seo-meta.ts) and
 * the client title (ArticlePage), so the two can never disagree.
 * Limits: title ≤ 60 chars, description ≤ 160 chars. Research-only wording.
 */
export interface ArticleSeo {
  title: string;
  description: string;
}

export const ARTICLE_SEO: Record<string, ArticleSeo> = {
  "bpc-157-tissue-repair": {
    title: "BPC-157 Research Review | Tissue Repair | PH Labs",
    description:
      "BPC-157 tissue-repair research review: angiogenesis, tendon and gastrointestinal models, plus reported limitations. Laboratory-grade compounds from PH Labs.",
  },
  "tb-500-thymosin-beta-4": {
    title: "TB-500 (Thymosin Beta-4) UK Research Guide | PH Labs",
    description:
      "TB-500 / Thymosin Beta-4 UK research guide: actin sequestration, cardiac repair and wound-healing data, plus FAQ. For research use only.",
  },
  "peptide-reconstitution-guide": {
    title: "Peptide Reconstitution Guide UK | PH Labs",
    description:
      "Technical protocol for reconstituting lyophilised research peptides: bacteriostatic water volumes, sterile technique, storage. Research use only.",
  },
  "retatrutide-vs-tirzepatide-vs-semaglutide": {
    title: "Retatrutide vs Tirzepatide vs Semaglutide: Research Guide",
    description:
      "Retatrutide, tirzepatide and semaglutide compared for researchers: receptor targets, molecular structure and published study data. Research use only.",
  },
  "epithalon-telomere-research": {
    title: "Epithalon (Epitalon): Telomerase Research Guide | PH Labs",
    description:
      "Epithalon (Epitalon) tetrapeptide in cell-culture and rodent models: telomerase activity, pineal signalling and study limitations. Research use only.",
  },
  "melanotan-2-melanocortin-research": {
    title: "Melanotan II (MT2): Melanocortin Research Guide | PH Labs",
    description:
      "Melanotan II (MT-II), a cyclic α-MSH analogue: MC1R–MC5R agonism, receptor pharmacology and preclinical findings. Laboratory research use only.",
  },
  "tb-500-thymosin-beta-4-research": {
    title: "TB-500 & Thymosin Beta-4: Actin Research Guide | PH Labs",
    description:
      "How thymosin beta-4 and its TB-500 fragment sequester actin and influence cell motility and angiogenesis in preclinical models. Research use only.",
  },
  "ghk-cu-copper-peptide-research": {
    title: "GHK-Cu Copper Peptide: Research Guide (2026) | PH Labs",
    description:
      "GHK-Cu copper tripeptide explained: structure, copper binding, gene-expression and collagen findings from published laboratory studies. Research use only.",
  },
  "peptide-storage-lyophilisation-science": {
    title: "Peptide Lyophilisation & Storage Science | PH Labs",
    description:
      "The chemistry behind peptide stability: lyophilisation, excipients, storage temperatures and reconstitution practice for research laboratories.",
  },
  "epithalon-telomere-epigenetic-research": {
    title: "Epithalon: Telomere & Epigenetic Research | PH Labs",
    description:
      "Epithalon (Ala-Glu-Asp-Gly) in preclinical research: telomerase activation, telomere length and epigenetic histone marks. Laboratory research use only.",
  },
  "semax-cognitive-neuroprotective-research": {
    title: "Semax Peptide: BDNF & Neuroprotection Research | PH Labs",
    description:
      "Semax, a synthetic ACTH(4-10) analogue: BDNF and NGF signalling, ischaemia models and memory findings in rodent studies. Laboratory research use only.",
  },
  "cjc-1295-mod-grf-ghrh-research": {
    title: "CJC-1295 vs MOD GRF(1-29): GHRH Research Guide | PH Labs",
    description:
      "CJC-1295 and MOD GRF(1-29) compared: GHRH-receptor pharmacology, half-life differences and GH pulse data from published studies. Research use only.",
  },
  "follistatin-344-myostatin-inhibition-research": {
    title: "Follistatin-344: Myostatin Inhibition Research | PH Labs",
    description:
      "Follistatin-344 explained: how it binds myostatin and activin A, TGF-beta superfamily signalling and cell and animal model findings. Research use only.",
  },
  "tirzepatide-dual-agonist-research": {
    title: "Tirzepatide: Dual GIP/GLP-1 Agonist Research | PH Labs",
    description:
      "Tirzepatide for researchers: dual GIP and GLP-1 receptor agonism, molecular design and published study data. For laboratory research use only.",
  },
  "kpv-tripeptide-anti-inflammatory-research": {
    title: "KPV Peptide: Alpha-MSH Tripeptide Research | PH Labs",
    description:
      "KPV (Lys-Pro-Val), the C-terminal α-MSH tripeptide: melanocortin signalling, NF-κB pathway data and preclinical models. Laboratory research use only.",
  },
  "mots-c-mitochondrial-derived-peptide": {
    title: "MOTS-c Peptide: Mitochondrial Research Guide | PH Labs",
    description:
      "What is MOTS-c? A 16-amino-acid mitochondrial-derived peptide: AMPK activation and metabolic signalling in preclinical models. Research use only.",
  },
  "nad-nicotinamide-adenine-dinucleotide-research": {
    title: "NAD+ Research Guide: Sirtuins & Cell Metabolism | PH Labs",
    description:
      "NAD+ explained for researchers: its role in cellular energy metabolism, DNA repair and sirtuin signalling, with key published findings. Research use only.",
  },
  "pt-141-bremelanotide-melanocortin-research": {
    title: "PT-141 (Bremelanotide): Melanocortin Research | PH Labs",
    description:
      "PT-141 (bremelanotide), a cyclic melanocortin agonist: MC3R/MC4R pharmacology and central pathway research summarised. Laboratory research use only.",
  },
  "glow-blend-skin-peptide-research": {
    title: "GLOW Peptide Blend: Research Guide (2026) | PH Labs",
    description:
      "GLOW peptide blend research guide: the constituent peptides, their molecular targets and published laboratory findings. For research use only.",
  },
  "klow-blend-cognitive-research": {
    title: "KLOW Peptide Blend: BPC-157, TB-500, GHK-Cu & KPV Guide",
    description:
      "KLOW peptide blend explained: what BPC-157, TB-500, GHK-Cu and KPV each contribute in preclinical models. For laboratory research use only.",
  },
  "mass-spectrometry-peptide-identity-verification": {
    title: "Peptide Mass Spectrometry: ESI-MS & MALDI-TOF Guide",
    description:
      "How mass spectrometry confirms peptide identity: ESI-MS vs MALDI-TOF, reading a mass spectrum and what counts as an acceptable match on a CoA.",
  },
  "retatrutide-research-guide": {
    title: "Retatrutide Research Peptide: UK Lab Profile | PH Labs",
    description:
      "Retatrutide (LY3437943) analytical profile for UK laboratories: 39-residue triagonist structure, research history, handling and assay notes.",
  },
  "what-are-peptides": {
    title: "What Are Peptides? A Guide for UK Researchers | PH Labs",
    description:
      "What peptides are at a molecular level, how they are synthesised, why stability and storage matter, and how UK laboratories use them in research.",
  },
  "tirzepatide-vs-retatrutide-mechanism": {
    title: "Tirzepatide vs Retatrutide: Dual vs Triple Agonist Guide",
    description:
      "Tirzepatide vs retatrutide compared: dual vs triple receptor agonism, in-vitro potency profiles and preclinical readouts. Laboratory research use only.",
  },
  "peptide-categories-uk-research": {
    title: "Peptide Categories: 7 Classes in UK Lab Research | PH Labs",
    description:
      "The seven peptide classes studied in UK laboratories, from growth-hormone secretagogues to mitochondrial-derived peptides, with examples of each.",
  },
};
