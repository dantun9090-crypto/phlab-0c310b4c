import { describe, it, expect } from "vitest";
import { resolveLegacyRedirect, resolveFinalRedirect } from "../src/lib/legacy-redirects";

describe("junk suffix (scraped href quotes) — Ahrefs 404 report 2026-12-24", () => {
  it("strips a single trailing %22 from a product URL", () => {
    expect(resolveFinalRedirect("/products/pt-141-research%22")).toBe("/products/pt-141-research");
  });
  it("strips mixed repeated junk (%22%3E)", () => {
    expect(resolveFinalRedirect("/products/kpv-research-peptide%22%3E")).toBe("/products/kpv-research-peptide");
  });
  it("handles category URLs", () => {
    expect(resolveFinalRedirect("/products/category/metabolic-signaling%22")).toBe("/products/category/metabolic-signaling");
  });
  it("chains junk strip into a legacy prefix rule (one final hop)", () => {
    expect(resolveFinalRedirect("/shop/some-item%22")).toBe("/products/some-item");
  });
  it("chains junk strip into an exact rule", () => {
    expect(resolveFinalRedirect("/products/motphl%22")).toBe("/products/mots-c-research-peptide");
  });
  it("does not redirect a junk-only path", () => {
    expect(resolveLegacyRedirect("/%22")).toBeNull();
  });
  it("leaves clean product paths untouched", () => {
    expect(resolveLegacyRedirect("/products/pt-141-research")).toBeNull();
  });
});

describe("dead GMC-safe product slugs", () => {
  it("motphl → live MOTS-c product page", () => {
    expect(resolveLegacyRedirect("/products/motphl")).toBe("/products/mots-c-research-peptide");
  });
});

describe("existing behaviour intact", () => {
  it("exact rule", () => expect(resolveLegacyRedirect("/home")).toBe("/"));
  it("prefix rule", () => expect(resolveLegacyRedirect("/blog/foo")).toBe("/resources/foo"));
  it("trailing slash", () => expect(resolveLegacyRedirect("/home/")).toBe("/"));
  it("consolidation 301", () => expect(resolveLegacyRedirect("/research/ghk-cu-guide")).toBe("/resources/ghk-cu-copper-peptide-research"));
  it("unknown path", () => expect(resolveFinalRedirect("/products/bpc-157")).toBeNull());
});
