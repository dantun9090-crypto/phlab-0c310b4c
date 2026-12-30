import { describe, expect, it } from "vitest";
import { RESEARCH_CONTENT } from "../src/lib/research-content";
import { PRODUCT_SEO_OVERRIDES } from "../src/lib/product-seo-overrides";

// Owner: there is no certificate with sterility or endotoxin tests for this product.
describe("bacteriostatic water copy", () => {
  it("claims no laboratory tests that no certificate backs", () => {
    const slug = "bacteriostatic-water-research-compound";
    const copy = JSON.stringify([RESEARCH_CONTENT[slug], PRODUCT_SEO_OVERRIDES[slug]]);
    expect(copy).not.toMatch(/endotoxin|sterility|USP <|GC-FID|\bLAL\b|dye-ingress|conductivity|total organic carbon|USP-compliant/i);
  });
});
