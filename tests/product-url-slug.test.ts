import { describe, expect, it } from "vitest";
import { productUrlSlug } from "@/lib/product-url-slug";

describe("product card links", () => {
  it("point at the final product address, not an old one that redirects", () => {
    const link = (id: string, slug: string | undefined, name: string) => productUrlSlug({ id, slug, name });
    expect(link("kONztvd1Xj5FQwAYMaT4", undefined, "BPC-157 Research Peptide")).toBe("bpc-157");
    expect(link("8VzrHmW2obRm83wa16K0", "tb-500-thymosin-beta-4", "TB-500 Research Peptide")).toBe("tb-500-thymosin-beta-4");
    expect(link("0SmgaOM1OwX2DFEzSqpk", "pt-141-research", "PT-141 Research Peptide")).toBe("pt-141-research");
    expect(link("UsB1FvVUrl0rWytSoErA", "melanotan-ii-research-peptide", "MT2-Research Peptide")).toBe("melanotan-ii-research-peptide");
  });
});
