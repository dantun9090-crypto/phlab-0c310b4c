// Dependency-free on purpose: server code imports this file, so it must not
// pull in the Firebase SDK.

export function nameToSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[()[\]]/g, '')         // remove brackets
    .replace(/[^a-z0-9]+/g, '-')    // non-alphanumeric → hyphen
    .replace(/^-+|-+$/g, '');       // trim leading/trailing hyphens
}

/**
 * Slug overrides by Firestore doc ID. Use when a product name was changed
 * for Google Merchant / SEO reasons but the URL must stay short and stable
 * (preserves Google's existing index + backlinks).
 */
export const SLUG_OVERRIDES: Record<string, string> = {
  kONztvd1Xj5FQwAYMaT4: "bpc-157",
};

/**
 * Slug for a product page link: the product's final address. Building it from
 * the name alone points some products at an old URL that only redirects.
 */
export function productUrlSlug(product: { id?: string; slug?: string; name?: string }): string {
  return (product.id && SLUG_OVERRIDES[product.id]) || product.slug || nameToSlug(product.name ?? "");
}
