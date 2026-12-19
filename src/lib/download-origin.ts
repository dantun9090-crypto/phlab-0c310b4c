const CANONICAL_ORIGIN = "https://phlabs.co.uk";
const SITE_HOSTS = new Set([
  "phlabs.co.uk",
  "www.phlabs.co.uk",
  "prohealthpeptides.co.uk",
  "www.prohealthpeptides.co.uk",
  "localhost",
  "127.0.0.1",
]);

/**
 * Origin the server may fetch the bundled file from: the request's own origin
 * when it is one of this site's hosts (or a preview host), otherwise the
 * canonical site. Never an origin taken on trust from the request.
 */
export function assetOriginFor(requestUrl: string): string {
  try {
    const url = new URL(requestUrl);
    const host = url.hostname.toLowerCase();
    if (SITE_HOSTS.has(host) || host.endsWith(".lovable.app") || host.endsWith(".lovableproject.com")) {
      return url.origin;
    }
  } catch {
    /* fall through to the canonical origin */
  }
  return CANONICAL_ORIGIN;
}
