import { describe, expect, it, vi } from "vitest";

vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));

describe("sitemap lists only the address we want indexed", () => {
  it("leaves out a comparison whose canonical points to another page", async () => {
    const { buildSitemapEntries } = await import("../src/lib/sitemap-entries");
    const paths = (await buildSitemapEntries()).map((e) => e.path);
    expect(paths).not.toContain("/compare/bpc-157-research-mass");
    expect(paths).toContain("/compare/bpc-157-vs-bacteriostatic-water");
  });
});
