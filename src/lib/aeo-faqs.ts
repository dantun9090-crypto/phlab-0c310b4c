/**
 * Short question-and-answer blocks for guide pages (answer-engine content).
 *
 * Single source for BOTH the visible FAQ section and the FAQPage JSON-LD, so
 * the structured data always matches what the visitor reads. Rules enforced
 * by src/lib/aeo-faqs.test.ts: 3–5 questions per page, each answer 40–60
 * words, research-only language (no human-use or medical wording).
 *
 * Dependency-free on purpose: route head() imports it, so it must stay small.
 */
import { SITE_URL } from "./seo-meta";

export interface AeoFaq {
  q: string;
  a: string;
}

export const AEO_FAQS: Record<string, AeoFaq[]> = {
  "storage-guide": [
    {
      q: "Can reconstituted research peptides be stored in the freezer?",
      a: "No. Freezing a reconstituted solution forms ice crystals that can disrupt peptide structure and cause precipitation. In laboratory practice, reconstituted research peptides are kept refrigerated at 2–8°C and protected from light, while unopened lyophilised vials are the form suited to freezer storage at −20°C. For laboratory research use only.",
    },
    {
      q: "How long do lyophilised peptides stay stable at room temperature during shipping?",
      a: "Lyophilised research peptides generally remain stable for two to four weeks at room temperature, which covers normal UK transit. PH Labs ships with cold-pack insulation, and vials should be moved to refrigerated or −20°C storage on arrival. Check the batch Certificate of Analysis for compound-specific handling notes. For laboratory research use only.",
    },
    {
      q: "What is the difference between bacteriostatic water and sterile water?",
      a: "Bacteriostatic water contains 0.9% benzyl alcohol, a preservative that limits bacterial growth, so a reconstituted laboratory solution can typically be kept for up to 14 days at 2–8°C. Sterile water has no preservative, and solutions prepared with it are usually used within three to five days. Both are laboratory diluents for in-vitro work only.",
    },
    {
      q: "How can I tell if a research peptide has degraded?",
      a: "Signs of degradation include cloudiness or turbidity in solution, visible particles or precipitate, yellow discolouration, or separation into layers. Lyophilised powder that has collapsed, darkened or absorbed moisture is also suspect. Any vial showing these signs should be discarded and not used in an experiment, because the results would be unreliable.",
    },
    {
      q: "Should unopened lyophilised peptides be refrigerated or frozen?",
      a: "For long-term storage of six months or more, unopened lyophilised peptides are kept at −20°C in a freezer. For use within one to six months, refrigeration at 2–8°C is sufficient. In both cases keep vials sealed, dry and protected from light, and avoid repeated temperature cycling to maintain peptide integrity.",
    },
  ],
  "resources/hplc-testing-explained": [
    {
      q: "What does the HPLC purity percentage mean on a peptide report?",
      a: "HPLC purity is the area of the main peptide peak expressed as a percentage of the total peak area in the chromatogram, usually measured by reversed-phase HPLC with UV detection at 214 nm. A result of 99% means related impurities account for about 1% of the detected signal. It does not measure peptide content by weight.",
    },
    {
      q: "Why is HPLC usually paired with mass spectrometry?",
      a: "HPLC shows how pure a sample is, but not what the main peak actually is. Mass spectrometry measures molecular mass, confirming that the main peak matches the expected peptide sequence. Together, HPLC purity and LC-MS identity give researchers two independent checks before a batch is used in laboratory experiments.",
    },
    {
      q: "What should a peptide Certificate of Analysis include?",
      a: "A batch Certificate of Analysis should state the compound name, batch or lot number, test date, analytical method, HPLC purity percentage and the observed molecular mass. Ideally it includes the chromatogram itself and names the laboratory that ran the analysis, so the result can be matched to the vial label and verified independently.",
    },
    {
      q: "Why is 214 nm used for peptide HPLC detection?",
      a: "The peptide bond absorbs ultraviolet light strongly at around 214 nm, so every peptide and most peptide-related impurities are detected regardless of sequence. Detection at 280 nm only responds to aromatic residues such as tryptophan and tyrosine, which would miss impurities lacking them and overstate the apparent purity of a sample.",
    },
  ],
  "resources/wolverine-stack-bpc-157-tb-500": [
    {
      q: "What is the “Wolverine stack” in peptide research?",
      a: "“Wolverine stack” is an informal online nickname for the pairing of two research peptides, BPC-157 and TB-500, a synthetic peptide related to Thymosin Beta-4. In the scientific literature they are studied as separate compounds in cell-culture and animal models of tissue repair. PH Labs supplies each as a separate vial for laboratory research use only.",
    },
    {
      q: "How do BPC-157 and TB-500 differ in mechanism?",
      a: "In preclinical models, BPC-157 is mainly associated with angiogenic signalling through VEGFR2 and nitric oxide pathways, and with fibroblast migration via FAK–paxillin. TB-500 relates to Thymosin Beta-4, which sequesters G-actin and so regulates cytoskeletal reorganisation and cell migration. The two therefore act on different, potentially complementary, steps of tissue-repair biology.",
    },
    {
      q: "Is there published research on BPC-157 and TB-500 used together?",
      a: "Most published work examines BPC-157 and Thymosin Beta-4 separately, in cell-culture and rodent models. Direct, controlled studies of the combination are scarce, so statements about combined effects are largely extrapolated from single-compound data. Researchers designing combination experiments should include single-compound and vehicle control groups to separate each contribution.",
    },
    {
      q: "Does PH Labs sell a pre-mixed Wolverine stack?",
      a: "PH Labs supplies BPC-157 and TB-500 as separate lyophilised vials, each with its own batch Certificate of Analysis and HPLC purity result. Keeping the compounds separate lets a laboratory verify each one independently and control concentrations in its own experimental design. Both are sold strictly for laboratory research use, not for human consumption.",
    },
  ],
};

/** Normalise "/resources/x/", "resources/x" and "research/x" style inputs. */
function faqKey(path: string): string {
  return (path || "").replace(/^\/+|\/+$/g, "").replace(/^research\//, "resources/");
}

/** FAQs for a page path, or an empty list when the page has none. */
export function getAeoFaqs(path: string): AeoFaq[] {
  return AEO_FAQS[faqKey(path)] ?? [];
}

/** FAQPage JSON-LD for a page path, or null when the page has no FAQs. */
export function faqPageJsonLd(path: string): Record<string, unknown> | null {
  const faqs = getAeoFaqs(path);
  if (faqs.length === 0) return null;
  const url = `${SITE_URL}/${(path || "").replace(/^\/+|\/+$/g, "")}`;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "@id": `${url}#faq`,
    inLanguage: "en-GB",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}
