// Route identity guard for bot HTML returned by Prerender.io.
// A deep URL must never silently become the homepage (or another article),
// otherwise Google indexes the requested URL with the wrong canonical/content.

function normalisePath(pathname) {
  if (!pathname || pathname === "/") return "/";
  return pathname.replace(/\/+$/, "") || "/";
}

function canonicalFromHtml(html) {
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    if (!/\brel=["'][^"']*canonical/i.test(tag)) continue;
    const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (href) return href.replace(/&amp;/g, "&");
  }
  return null;
}

export function prerenderRouteMismatch(html, requestPath) {
  if (!html) return "empty_html";
  const expected = normalisePath(requestPath);
  const canonical = canonicalFromHtml(html);
  if (!canonical) return null;

  let actual;
  try {
    actual = normalisePath(new URL(canonical, "https://phlabs.co.uk").pathname);
  } catch {
    return "invalid_canonical";
  }

  // Aliases are allowed on products and programmatic comparison pages, but no
  // deep URL may collapse into the homepage.
  if (expected !== "/" && actual === "/") {
    return `homepage_canonical:${actual}`;
  }

  // Editorial pages are self-canonical by contract. This also catches a
  // snapshot of a different article, not only the homepage fallback.
  if ((expected === "/research" || expected.startsWith("/research/") ||
       expected === "/resources" || expected.startsWith("/resources/")) &&
      actual !== expected) {
    return `editorial_canonical:${actual}!=${expected}`;
  }

  return null;
}

export function botPrerenderCacheKey(rawUrl) {
  const url = new URL(rawUrl);
  // Preserve only the commerce-relevant variant. Tracking parameters must not
  // fragment the bot cache, and appending '?__prerender=1' after an existing
  // query used to produce a malformed cache key shared by all variants.
  const variant = url.searchParams.get("variant");
  url.search = "";
  if (variant) url.searchParams.set("variant", variant);
  url.searchParams.set("__prerender", "1");
  return url.toString();
}
