/**
 * True when the server-rendered head already carries a JSON-LD block of this
 * type (for this page, when `pageUrl` is given). Blocks added in the browser
 * have an id, so only the server's id-less ones count. A second block of the
 * same type makes Google report a duplicate field.
 */
export function hasServerJsonLd(doc: Document, type: string, pageUrl?: string): boolean {
  return Array.from(doc.querySelectorAll('script[type="application/ld+json"]:not([id])')).some((script) => {
    const json = script.textContent ?? "";
    if (!json.includes(`"@type":"${type}"`)) return false;
    return !pageUrl || json.includes(`"${pageUrl}"`) || json.includes(`"${pageUrl}#faq"`);
  });
}
