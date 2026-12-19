import { describe, expect, it } from "vitest";

import { assetOriginFor } from "@/lib/download-origin";

describe("download file origin", () => {
  it("uses the site's own hosts as they are", () => {
    expect(assetOriginFor("https://phlabs.co.uk/downloads/a.pdf")).toBe("https://phlabs.co.uk");
    expect(assetOriginFor("https://id-preview--x.lovable.app/downloads/a.pdf")).toBe("https://id-preview--x.lovable.app");
  });
  it("falls back to the canonical site for any other host", () => {
    expect(assetOriginFor("https://evil.example/downloads/a.pdf")).toBe("https://phlabs.co.uk");
    expect(assetOriginFor("http://169.254.169.254/downloads/a.pdf")).toBe("https://phlabs.co.uk");
    expect(assetOriginFor("https://phlabs.co.uk.evil.example/downloads/a.pdf")).toBe("https://phlabs.co.uk");
  });
});
