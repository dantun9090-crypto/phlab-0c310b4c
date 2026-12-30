// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { hasServerJsonLd } from "../src/lib/server-json-ld";

const URL_A = "https://phlabs.co.uk/products/bpc-157";
const faq = (url: string) => JSON.stringify({ "@type": "FAQPage", "@id": `${url}#faq` });

describe("one structured data block of each type on a product page", () => {
  beforeEach(() => {
    document.head.innerHTML = `<script type="application/ld+json">${faq(URL_A)}</script>`;
  });
  it("does not add a second FAQ block when the server already sent one", () => {
    expect(hasServerJsonLd(document, "FAQPage", URL_A)).toBe(true);
  });
  it("still adds one on another product reached without a reload", () => {
    expect(hasServerJsonLd(document, "FAQPage", "https://phlabs.co.uk/products/kpv-research-peptide")).toBe(false);
  });
});
