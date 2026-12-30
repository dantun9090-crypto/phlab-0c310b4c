import { describe, expect, it } from "vitest";
import { ARTICLE_SEO } from "@/lib/article-seo";
import { CATEGORY_SEO } from "@/lib/category-seo";
import { PRODUCT_SEO_OVERRIDES } from "@/lib/product-seo-overrides";
import { resolveFinalRedirect } from "@/lib/legacy-redirects";
import { filterLinkableProducts } from "@/lib/product-link-availability";
import { SEO_LIMITS, metaForPath } from "@/lib/seo-meta";
import { articles } from "@/pages/Resources/data/articles";
import { ARTICLE_INDEX } from "@/pages/Resources/data/articles-index";

const shared = [...Object.entries(ARTICLE_SEO), ...Object.entries(CATEGORY_SEO)];

describe("shared search titles and descriptions", () => {
  it("fit Google's limits", () => {
    for (const [slug, meta] of shared) {
      expect(meta.title.length, slug).toBeLessThanOrEqual(SEO_LIMITS.titleMax);
      expect(meta.description.length, slug).toBeLessThanOrEqual(SEO_LIMITS.descriptionMax);
      expect(meta.description.length, slug).toBeGreaterThanOrEqual(SEO_LIMITS.descriptionMin);
    }
  });

  it("every Resources article gets a hand-written title within the limits", () => {
    for (const article of articles) {
      const meta = metaForPath(`resources/${article.slug}`);
      expect(meta.exact, article.slug).toBe(true);
      expect(meta.title.length, article.slug).toBeLessThanOrEqual(SEO_LIMITS.titleMax);
      expect(meta.description.length, article.slug).toBeLessThanOrEqual(SEO_LIMITS.descriptionMax);
    }
  });

  it("an article's own seoTitle matches what the server sends", () => {
    for (const article of articles) {
      if (!article.seoTitle) continue;
      expect(metaForPath(`resources/${article.slug}`).title, article.slug).toBe(article.seoTitle);
    }
  });

  it("a category page never shares a title with a product page", () => {
    const productTitles = new Set(Object.values(PRODUCT_SEO_OVERRIDES).map((p) => p.title));
    for (const [slug, meta] of Object.entries(CATEGORY_SEO)) {
      expect(productTitles.has(meta.title), slug).toBe(false);
      expect(metaForPath(`products/category/${slug}`).title).toBe(meta.title);
    }
  });

  it("the live PT-141 slug uses the tuned title", () => {
    expect(PRODUCT_SEO_OVERRIDES["pt-141-research"]?.title).toBe(
      "PT-141 UK — Bremelanotide Research Peptide | PH Labs",
    );
  });

  it("product cards in articles never link to a redirecting address", () => {
    const links = filterLinkableProducts(
      ["retatrutide", "tirzepatide", "ipamorelin", "tb-500", "ghk-cu"].map((slug) => ({ slug })),
    );
    for (const { slug } of links) {
      expect(resolveFinalRedirect(`/products/${slug}`), slug).toBeFalsy();
    }
  });

  it("article titles that carry a year carry the 2027 edition", () => {
    for (const article of articles) {
      const searchTitle = metaForPath(`resources/${article.slug}`).title;
      const indexTitle = ARTICLE_INDEX.find((a) => a.slug === article.slug)?.title ?? "";
      for (const title of [article.title, article.seoTitle ?? "", searchTitle, indexTitle]) {
        expect(title, article.slug).not.toMatch(/\b202[0-6]\b/);
      }
    }
  });
});

