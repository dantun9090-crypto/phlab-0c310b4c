import { describe, expect, it } from "vitest";

import { AEO_FAQS, faqPageJsonLd, getAeoFaqs } from "./aeo-faqs";

const FORBIDDEN =
  /\b(treats?|cures?|heals?|medicine|drug|prescription|injectable|how to use|how to inject|dosage|weight loss|anti-aging|muscle growth|diabetes|cancer)\b/i;

describe("guide FAQ blocks", () => {
  it("covers the storage guide, the HPLC guide, the Wolverine stack guide and the 2026 comparison guides", () => {
    expect(Object.keys(AEO_FAQS).sort()).toEqual([
      "resources/cjc-1295-vs-ipamorelin",
      "resources/ghk-cu-vs-bpc-157",
      "resources/hplc-testing-explained",
      "resources/ipamorelin-vs-tesamorelin",
      "resources/wolverine-stack-bpc-157-tb-500",
      "storage-guide",
    ]);
  });

  it("has 3–5 questions per page", () => {
    for (const faqs of Object.values(AEO_FAQS)) {
      expect(faqs.length).toBeGreaterThanOrEqual(3);
      expect(faqs.length).toBeLessThanOrEqual(5);
    }
  });

  it("keeps every answer between 40 and 60 words", () => {
    for (const [page, faqs] of Object.entries(AEO_FAQS)) {
      for (const f of faqs) {
        const words = f.a.trim().split(/\s+/).length;
        expect(words, `${page}: ${f.q}`).toBeGreaterThanOrEqual(40);
        expect(words, `${page}: ${f.q}`).toBeLessThanOrEqual(60);
      }
    }
  });

  it("uses research-only wording", () => {
    for (const faqs of Object.values(AEO_FAQS)) {
      for (const f of faqs) {
        expect(`${f.q} ${f.a}`).not.toMatch(FORBIDDEN);
      }
    }
  });

  it("emits FAQPage JSON-LD that mirrors the visible questions", () => {
    const ld = faqPageJsonLd("/storage-guide") as {
      "@type": string;
      "@id": string;
      mainEntity: Array<{ name: string; acceptedAnswer: { text: string } }>;
    };
    const faqs = getAeoFaqs("storage-guide");
    expect(ld["@type"]).toBe("FAQPage");
    expect(ld["@id"]).toBe("https://phlabs.co.uk/storage-guide#faq");
    expect(ld.mainEntity.map((q) => q.name)).toEqual(faqs.map((f) => f.q));
    expect(ld.mainEntity.map((q) => q.acceptedAnswer.text)).toEqual(faqs.map((f) => f.a));
    expect(faqPageJsonLd("/about")).toBeNull();
  });
});
