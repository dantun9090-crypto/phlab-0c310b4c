import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error — the edge worker is plain JavaScript
import worker from "../cloudflare/phlabs-prerender.mjs";

afterEach(() => vi.unstubAllGlobals());

describe("crawler redirects at the edge", () => {
  it("keep their destination when the prerender copy cannot be used", async () => {
    vi.stubGlobal("caches", { default: { match: async () => undefined, put: async () => {} } });
    vi.stubGlobal("fetch", async (input: RequestInfo) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.startsWith("https://service.prerender.io")) return new Response(null, { status: 301 });
      return new Response(null, { status: 301, headers: { Location: "/products/bpc-157" } });
    });
    const res = await worker.fetch(
      new Request("https://phlabs.co.uk/products/bpc-157-research-peptide", { headers: { "User-Agent": "Googlebot/2.1" } }),
      { PRERENDER_TOKEN: "test" },
      { waitUntil: () => {} },
    );
    expect(res.status).toBe(301);
    expect(res.headers.get("Location")).toBe("/products/bpc-157");
  });
});
