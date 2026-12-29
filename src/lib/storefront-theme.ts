/**
 * Customer pages wear the navy storefront look (src/styles/storefront.css).
 * Admin, VIP and non-page endpoints retain their original appearance.
 * The same pattern is embedded in the pre-paint script in __root.tsx.
 */
export const STOREFRONT_PATH_SOURCE =
  "^/(?!admin(?:/|$|[.-])|vip(?:/|$|-)|api(?:/|$)|_serverFn(?:/|$)|assets(?:/|$)|[.]lovable(?:/|$|[.])|sentry-test(?:/|$)).*";

const STOREFRONT_PATH = new RegExp(STOREFRONT_PATH_SOURCE);

export const STOREFRONT_PAGE_BG = "#142337";

export function isStorefrontPath(pathname: string): boolean {
  return STOREFRONT_PATH.test(pathname);
}

/** Switches the document between the customer palette and the original one. */
export function applyStorefrontTheme(on: boolean): void {
  const root = document.documentElement;
  root.toggleAttribute("data-storefront", on);
  root.classList.toggle("dark", !on);
  root.style.backgroundColor = on ? STOREFRONT_PAGE_BG : "#060f1e";
  if (on) document.body.style.backgroundColor = STOREFRONT_PAGE_BG;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", on ? STOREFRONT_PAGE_BG : "#020617");
  window.dispatchEvent(new Event("phlabs:theme-mode-changed"));
}
