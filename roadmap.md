# Current tasks

## Order status email QA — 31 December 2026

- [x] Confirmed two admin send calls: the first omitted the summary and the lifetime status key blocked the complete email and later returns to that status.
- [x] Send once after a committed status change, with stored items, total and tracking; remove the second Orders-tab send; retain create-only packing-staff mail access.
- [x] Seven new notification tests pass; full suite: 1016 passed, 6 skipped. Build check passed. No live customer emails or publication; mailbox delivery remains untested.

## BAC water and Google refresh — 30 December 2026

- [x] BAC water page: laboratory intro and questions; liquid no longer described as powder; related cards no longer overlap on phones.
- [x] Bank invoice prints "Laboratory research material".
- [x] Refreshed 114 sitemap pages for Google (all answer with their own title).
- [x] Removed BAC water test claims the owner has no certificate for (sterility, endotoxin and the rest of that list).
- [ ] Waiting on owner: any certificate at all for BAC water? (HPLC/CoA wording and "USP-grade" in the product description, which also feeds google-ads-safe-feed).
- [ ] Waiting on owner: do other products' certificates include endotoxin/bioburden tests? (research-content.ts claims them).
- [x] Owner (30 Dec): keep the sample reviews for now (UK legal risk explained).
- [ ] Waiting on owner: publish; then refresh the BAC water page for Google.

## Full SEO and AI-answers audit — 30 December 2026

- [x] Read all 116 sitemap pages as Google, checked internal links, missing pages, redirects, robots.txt, llms.txt, Search Console and Semrush UK.
- [x] Fixed: post-publish refresh was cut off after the response (Google kept old copies); one-off recache of all 116 pages requested; duplicate structured data on product pages; two duplicate comparisons left the sitemap; visible `**` in four articles; own link-preview image on policy and landing pages. Stale edge copies purged; the four pages Google had copied as the homepage now show their own content. 988 tests pass.
- [ ] Waiting on owner: publish; then confirm the refresh finishes and recache all pages once more.
- [x] AI search crawlers stay blocked (owner decision, 30 Dec).
- [x] Owner (30 Dec): articles stay as they are (dosing/injection wording).
- [x] Owner (30 Dec): keep the /research weight figures and the Retatrutide vial HowTo markup too.
- [x] Product cards link to final addresses; unknown article addresses answer 404; crawler redirects keep their destination (worker fix deploys on push).
- [ ] Not done, low impact: unknown category addresses answer 200 before scripts run; Lovable visit counter script is blocked by the security policy; stale-file recovery sends the page renderer to the homepage if old files are ever served again.

## Customer finishing pass — 30 December 2026

- [x] Verify account tracking: order progress and saved tracking number are displayed; no carrier tracking link is rendered.
- [x] Polish customer product cards, tables, footer links and account surfaces; preserve navy/emerald, content and logic; admin/VIP unchanged.
- [x] Desktop/mobile: home, article, contact, signed-out account, privacy, checkout and VIP checked; mobile menu and empty cart passed; 34 scope/tracking tests passed. Catalogue still redirects home in preview; signed-in account remains unverified without a customer session.
- [x] Keep changes in preview only; no publishing.

- [x] Reject prototype-related NOWPayments body keys before signature processing and add regression tests.
- [x] Update newsletter popup success wording for confirmation.
- [x] Full suite: 845 passed, 6 skipped. Production compilation and platform build check passed.
- [x] No publishing. Full build wrapper was blocked by its domain scan of generated `.oj-cache` files; left unchanged.
## Homepage redesign

- [x] Replace the opening section with research-grade copy, CSS molecule art and batch verification link.
- [x] Preserve existing homepage features, compliance text and product/account logic.
- [x] Desktop/mobile navigation, pause controls and reduced-motion checks passed; structured-data tests passed (62); latest compilation passed.

## SEO audit (Semrush UK + Search Console) — 23 Dec 2026

- [x] Own search titles/descriptions for 25 guides, category pages, storage guide and hubs; PT-141 title fixed; link-preview image on own domain.
- [x] Tests: seo:check, structured data (62), sitemap (21), compliance scan, full suite (900).
- [x] Product text: mandatory statement restored on five products and protected in the text filter; GLOW guide aligned with the three-peptide product.
- [x] Laboratory wording pass across guides, product notes and research pages; "health" removed from customer-facing text. 903 tests, compliance scan, SEO check pass.
- [x] Full re-audit 23 Dec (live, preview, Semrush UK, Search Console, database, Cloudflare, deploy checks): robots.txt now hides /vip and /vip-store; 903 tests pass.
- [ ] Waiting on owner: publish; three open security warnings (packer can mark paid, address lookup open to anyone, lockout status visible on shared network); AI search crawlers are blocked in robots.txt and at the server (needs an explicit yes); bank-safe invoice labels items "Health Supplement".
- [x] Security batch 7 (2026-12-24): orders subtract stock and cancellations return it; lockout counter bound to the browser; protocol-library email needs the sign-up reference. Waiting on publish.
- [x] Security batch 8 (2026-12-24): after-publish page refresh can only be started by the shop server; visitors get status only. Waiting on publish.

## Storefront visual redesign — 29 December 2026

- [x] Remember “wróć” and preserve the pre-redesign baseline (8962909c).
- [x] Light shop palette scoped to home, products, cart and checkout; admin/VIP excluded.
- [x] Retain copy, images, URLs and onClick handlers (AST comparison: no differences).
- [x] Desktop/mobile: home, catalogue, product, cart, checkout, menus and footer exercised; no contrast failures in sampled pages.
- [x] Production compilation passed (Vite/Nitro); full wrapper still blocked by its existing generated-cache domain guard.
- [x] No publishing; preview awaiting owner review.

## Storefront refinement — navy luxury

- [x] Replace the rejected white palette with lighter navy and restrained emerald.
- [x] Apply one visual theme across all customer pages, excluding admin and VIP.
- [x] Preserve content, SEO, image assets, tracking and commerce/auth logic (no page component/handler/data edits).
- [x] Sampled customer pages on desktop/mobile share the navy palette; mobile menu and cart open/close exercised. 984 tests pass; production compilation and platform checks pass.
- [ ] Full add-to-cart/checkout and final product contrast verification blocked by preview navigating back to home during checks; no commerce or hydration logic changed. Full build wrapper still blocked by its generated-cache domain guard.
- [x] Keep changes in preview only; no publishing.

## Modern laboratory storefront — 30 December 2026

- [x] Refine customer typography, scientific visual, cards, controls and surfaces with existing navy/emerald tokens.
- [x] Sampled 10 customer pages and VIP on desktop/mobile; no horizontal overflow; menu and empty cart open/close passed; homepage badges remain above image. 29 scope tests passed. Existing SSR-shell hydration warnings and occasional return to home remain outside this visual-only change.
- [x] Only presentation CSS changed; content, image files, SEO and commerce handlers untouched. Platform build OK; preview only, no publish.
