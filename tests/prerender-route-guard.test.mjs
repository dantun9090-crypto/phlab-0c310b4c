import { describe, expect, it } from "vitest";
import {
  botPrerenderCacheKey,
  prerenderRouteMismatch,
} from "../cloudflare/prerender-route-guard.mjs";

const htmlWithCanonical = (href) => `<!doctype html><html><head>
  <link rel="canonical" href="${href}">
</head><body><h1>Route-specific content</h1></body></html>`;

describe("prerender route identity guard", () => {
  it("accepts self-canonical research and resources pages", () => {
    for (const path of ["/research/bpc-157-uk", "/resources", "/resources/bpc-157-uk"]) {
      expect(prerenderRouteMismatch(htmlWithCanonical(`https://phlabs.co.uk${path}`), path)).toBeNull();
    }
  });

  it("rejects the homepage snapshot on every deep link", () => {
    expect(prerenderRouteMismatch(htmlWithCanonical("https://phlabs.co.uk/"), "/resources"))
      .toBe("homepage_canonical:/");
    expect(prerenderRouteMismatch(htmlWithCanonical("/"), "/products/bpc-157"))
      .toBe("homepage_canonical:/");
  });

  it("rejects a different article snapshot on editorial routes", () => {
    expect(prerenderRouteMismatch(
      htmlWithCanonical("https://phlabs.co.uk/research/bpc-157-uk"),
      "/research/bpc-157-tb-500-synergy",
    )).toBe("editorial_canonical:/research/bpc-157-uk!=/research/bpc-157-tb-500-synergy");
  });

  it("keeps legitimate product and comparison aliases working", () => {
    expect(prerenderRouteMismatch(
      htmlWithCanonical("https://phlabs.co.uk/products/bpc-157"),
      "/products/PHL-RP09",
    )).toBeNull();
    expect(prerenderRouteMismatch(
      htmlWithCanonical("https://phlabs.co.uk/compare/bpc-157-vs-bacteriostatic-water"),
      "/compare/bpc-157-research-mass",
    )).toBeNull();
  });
});

describe("bot prerender cache key", () => {
  it("keeps distinct variants in distinct cache slots", () => {
    const a = botPrerenderCacheKey("https://phlabs.co.uk/products/x?variant=500mg");
    const b = botPrerenderCacheKey("https://phlabs.co.uk/products/x?variant=1000mg");
    expect(a).not.toBe(b);
    expect(a).toBe("https://phlabs.co.uk/products/x?variant=500mg&__prerender=1");
  });

  it("drops tracking parameters and handles a base URL", () => {
    expect(botPrerenderCacheKey("https://phlabs.co.uk/research/bpc-157-uk?utm_source=x&gclid=y"))
      .toBe("https://phlabs.co.uk/research/bpc-157-uk?__prerender=1");
  });
});
