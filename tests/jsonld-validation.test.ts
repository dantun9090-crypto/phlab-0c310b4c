/**
 * Build-time JSON-LD validation.
 *
 * Parses the JSON-LD emitted by the product detail route
 * (`/products/$slug`) and the catch-all resource route (`/$`) for every
 * known product and article, and fails the build if required
 * Schema.org properties are missing or if duplicate @type blocks of
 * the same primary entity are emitted on a single page.
 *
 * Run with: bunx vitest run tests/jsonld-validation.test.ts
 */
import { describe, it, expect } from "vitest";
import { Route as ProductRoute } from "../src/routes/products_.$slug";
import { Route as SplatRoute } from "../src/routes/$";
import { articles } from "../src/pages/Resources/data/articles";
import type { SeoProduct } from "../src/lib/firestore-rest";

type Script = { type: string; children: string };
type HeadResult = { scripts?: Script[]; meta?: any[]; links?: any[] };

function extractJsonLd(head: HeadResult): any[] {
  const scripts = head.scripts ?? [];
  return scripts
    .filter((s) => s.type === "application/ld+json")
    .map((s) => {
      try {
        return JSON.parse(s.children);
      } catch (err) {
        throw new Error(`Invalid JSON in <script type=application/ld+json>: ${(err as Error).message}\n${s.children}`);
      }
    });
}

function callHead(route: any, ctx: any): HeadResult {
  const head = (route.options ?? route).head;
  if (typeof head !== "function") {
    throw new Error("Route has no head() function");
  }
  return head(ctx);
}

const PRODUCT_REQUIRED = ["@context", "@type", "name", "description", "image", "url", "brand"] as const;
const ARTICLE_REQUIRED = [
  "@context",
  "@type",
  "headline",
  "description",
  "image",
  "datePublished",
  "author",
  "publisher",
  "mainEntityOfPage",
] as const;

const SAMPLE_PRODUCT: SeoProduct = {
  id: "test-id",
  name: "Tirzepatide 10mg",
  slug: "tirzepatide",
  description: "Research-grade tirzepatide for laboratory use.",
  category: "Metabolic Research",
  price: 49.99,
  imageUrl: "https://phlabs.co.uk/products/tirzepatide.jpg",
  isActive: true,
  visibility: "public",
  displayOrder: 1,
  stock: 25,
  // Verified aggregate rating (e.g. Google Customer Reviews sync).
  aggregateRating: { ratingValue: 4.8, reviewCount: 42 },
} as any;

describe("Product JSON-LD (/products/$slug)", () => {
  const head = callHead(ProductRoute, {
    params: { slug: SAMPLE_PRODUCT.slug },
    loaderData: { product: SAMPLE_PRODUCT },
  });
  const blocks = extractJsonLd(head);
  const productBlocks = blocks.filter((b) => b["@type"] === "Product");
  const breadcrumbBlocks = blocks.filter((b) => b["@type"] === "BreadcrumbList");

  it("emits exactly one Product block", () => {
    expect(productBlocks).toHaveLength(1);
  });

  it("emits exactly one BreadcrumbList block", () => {
    expect(breadcrumbBlocks).toHaveLength(1);
  });

  it("Product block has all required Schema.org fields", () => {
    const p = productBlocks[0];
    for (const key of PRODUCT_REQUIRED) {
      expect(p[key], `Product is missing "${key}"`).toBeTruthy();
    }
    expect(p.offers, "Product.offers required when price is present").toBeTruthy();
    expect(p.offers.priceCurrency).toBe("GBP");
    expect(p.offers.price).toBe("49.99");
    expect(p.offers.availability).toMatch(/InStock|OutOfStock/);
    expect(p.offers.shippingDetails).toBeTruthy();
    expect(p.offers.hasMerchantReturnPolicy).toBeTruthy();
    expect(p.aggregateRating).toBeTruthy();
  });

  it("Product url and breadcrumb leaf match the slug (unique per page)", () => {
    const expectedUrl = `https://phlabs.co.uk/products/${SAMPLE_PRODUCT.slug}`;
    expect(productBlocks[0].url).toBe(expectedUrl);
    const leaf = breadcrumbBlocks[0].itemListElement.at(-1);
    expect(leaf.item).toBe(expectedUrl);
    expect(leaf.name).toBe(SAMPLE_PRODUCT.name);
  });

  it("no two JSON-LD blocks share the same @type+@id (no duplicates)", () => {
    const seen = new Set<string>();
    for (const b of blocks) {
      const key = `${b["@type"]}|${b["@id"] ?? b.url ?? JSON.stringify(b.itemListElement ?? "")}`;
      expect(seen.has(key), `Duplicate JSON-LD block: ${key}`).toBe(false);
      seen.add(key);
    }
  });
});

describe("ProductGroup JSON-LD for real variants", () => {
  it("emits the selected feed variant URL, price, SKU and stock", () => {
    const product = {
      ...SAMPLE_PRODUCT,
      name: "NAD+ Research Compound",
      slug: "nad-research-compound",
      price: 20,
      stock: 12,
      imageUrl: "https://firebasestorage.googleapis.com/v0/b/example/o/nad.jpg",
      variants: [
        { name: "100 mg", price: 20, stock: 4, sku: "NAD-100" },
        { name: "500 mg", price: 52, stock: 0, sku: "NAD-500" },
        { name: "1000 mg", price: 90, stock: 3, sku: "NAD-1000" },
      ],
    } as SeoProduct;
    const head = callHead(ProductRoute, {
      params: { slug: product.slug },
      loaderData: { product },
    });
    const group = extractJsonLd(head).find((b) => b["@type"] === "ProductGroup");
    expect(group).toBeTruthy();
    expect(group.productGroupID).toBeTruthy();
    expect(group.offers).toBeUndefined();
    expect(group.hasVariant).toHaveLength(3);

    const variant500 = group.hasVariant.find((v: any) => v.size === "500 mg");
    expect(variant500.url).toBe("https://phlabs.co.uk/products/nad-research-compound?variant=500mg");
    expect(variant500.sku).toBe("NAD-500");
    expect(variant500.offers.url).toBe(variant500.url);
    expect(variant500.offers.price).toBe("52.00");
    expect(variant500.offers.availability).toBe("https://schema.org/OutOfStock");
    expect(variant500.offers.eligibleQuantity.value).toBe(500);

    const variant1000 = group.hasVariant.find((v: any) => v.size === "1000 mg");
    expect(variant1000.offers.price).toBe("90.00");
    expect(variant1000.offers.url).toBe("https://phlabs.co.uk/products/nad-research-compound?variant=1000mg");

    const preload = head.links?.find((l) => l.rel === "preload" && l.as === "image");
    expect(preload?.imageSrcSet).toContain("400w");
    expect(preload?.imageSizes).toBe("(max-width: 1024px) 100vw, 512px");
  });

  it("keeps the exact paid-feed alias in variant Offer URLs", () => {
    const product = {
      ...SAMPLE_PRODUCT,
      name: "Retatrutide Research Peptide",
      slug: "retatrutide-research-peptide",
      price: 55.6,
      variants: [
        { name: "10 mg", price: 55.6, stock: 4, sku: "RETA-10" },
        { name: "20 mg", price: 94.99, stock: 2, sku: "RETA-20" },
      ],
    } as SeoProduct;
    const head = callHead(ProductRoute, {
      params: { slug: "Reta-PHL" },
      loaderData: { product, matchedBy: "id", aliasInfo: { pageTitle: "Reta-PHL" } },
    });
    const group = extractJsonLd(head).find((b) => b["@type"] === "ProductGroup");
    const variant20 = group.hasVariant.find((v: any) => v.size === "20 mg");
    expect(group.url).toBe("https://phlabs.co.uk/products/retatrutide-research-peptide");
    expect(variant20.url).toBe("https://phlabs.co.uk/products/Reta-PHL?variant=20mg");
    expect(variant20.offers.url).toBe(variant20.url);
    expect(variant20.offers.price).toBe("94.99");
  });
});

describe("Article JSON-LD (/$ splat → /resources/:slug)", () => {
  it("every article emits a complete Article + BreadcrumbList pair", () => {
    expect(articles.length).toBeGreaterThan(0);

    for (const article of articles) {
      const splat = `resources/${article.slug}`;
      const head = callHead(SplatRoute, { params: { _splat: splat } });
      const blocks = extractJsonLd(head);
      const articleBlocks = blocks.filter((b) => b["@type"] === "Article");
      const breadcrumbBlocks = blocks.filter((b) => b["@type"] === "BreadcrumbList");

      expect(articleBlocks, `[${article.slug}] expected exactly 1 Article block`).toHaveLength(1);
      expect(breadcrumbBlocks, `[${article.slug}] expected exactly 1 BreadcrumbList block`).toHaveLength(1);

      const a = articleBlocks[0];
      for (const key of ARTICLE_REQUIRED) {
        expect(a[key], `[${article.slug}] Article is missing "${key}"`).toBeTruthy();
      }

      // Uniqueness: headline + mainEntityOfPage must reflect the article slug
      const expectedUrl = `https://phlabs.co.uk/resources/${article.slug}`;
      expect(a.mainEntityOfPage["@id"]).toBe(expectedUrl);
      expect(a.headline).toContain(article.title.slice(0, 20));
      expect(a.datePublished).toBe(article.publishDate);

      // No duplicate @type+@id blocks on a single page
      const seen = new Set<string>();
      for (const b of blocks) {
        const key = `${b["@type"]}|${b["@id"] ?? JSON.stringify(b.itemListElement ?? "")}`;
        expect(seen.has(key), `[${article.slug}] Duplicate JSON-LD block: ${key}`).toBe(false);
        seen.add(key);
      }
    }
  });

  it("article slugs are unique (prevents duplicate JSON-LD across pages)", () => {
    const slugs = articles.map((a) => a.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});
