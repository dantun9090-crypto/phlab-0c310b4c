import { describe, expect, it } from "vitest";
import { isKnownArticleSlug } from "@/lib/known-article";

describe("article addresses", () => {
  it("treats only real articles and their old names as found", () => {
    expect(isKnownArticleSlug("bpc-157-vs-tb-500-comparison")).toBe(true);
    expect(isKnownArticleSlug("tirzepatide-vs-retatrutide-research")).toBe(true);
    expect(isKnownArticleSlug("nope-article")).toBe(false);
  });
});
