/**
 * Which pages wear the light storefront look (src/styles/storefront.css).
 * /admin, /vip and the ad landing pages keep their own dark appearance.
 * The same pattern is embedded in the pre-paint script in __root.tsx.
 */
export const NON_STOREFRONT_PATH_SOURCE =
  "^/(?:admin|vip|compound|landingad|landing|lp|uk-research-store)(?:/|$)";

const NON_STOREFRONT_PATH = new RegExp(NON_STOREFRONT_PATH_SOURCE);

export const STOREFRONT_PAGE_BG = "#f8f9fb";

export function isStorefrontPath(pathname: string): boolean {
  return !NON_STOREFRONT_PATH.test(pathname);
}

/** Switches the document between the light shop look and the dark one. */
export function applyStorefrontTheme(on: boolean): void {
  const root = document.documentElement;
  root.toggleAttribute("data-storefront", on);
  root.classList.toggle("dark", !on);
  root.style.backgroundColor = on ? STOREFRONT_PAGE_BG : "#060f1e";
  if (on) document.body.style.backgroundColor = STOREFRONT_PAGE_BG;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", on ? "#ffffff" : "#020617");
  window.dispatchEvent(new Event("phlabs:theme-mode-changed"));
}
