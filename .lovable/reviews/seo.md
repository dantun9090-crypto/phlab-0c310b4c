# SEO audit — phlabs.co.uk (17 Dec 2026)

Read-only. Nothing on the site, in Google Ads or in Merchant Center was changed.

**1 automated check is failing, 13 are passing** (automated checks last ran 15 Dec, before the latest unpublished changes).

| Finding | Level | State |
|---|---|---|
| Improve the storage guide search result | low | failing |
| Public pages explain their purpose | mid | passing |
| Search metadata describes PH Labs clearly | low | passing |
| Share previews describe PH Labs clearly | low | passing |
| Structured data matches the homepage | low | passing |
| Google Search Console is set up | low | passing |
| Home page is reachable | low | passing |
| Search engines see your fully-rendered pages | low | passing |
| Crawler rules look good | low | passing |
| Sitemap looks good | low | passing |
| Page basics are set | low | passing |
| Site icon is set up for search | low | passing |
| Home page search metadata is set | low | passing |
| Social preview basics are set | low | passing |

## Where you stand

**Google Search Console (measured, 16 Nov – 13 Dec):** 1,365 clicks, 50,421 impressions, 2.7% click rate, average position 11.3. Of those, 239 clicks came from Google's AI answers. The homepage is indexed.

**Semrush (UK estimates):** 151 ranking keywords, ~494 visits/month, Authority Score 9/100.

| Site | Keywords | Est. visits/month |
|---|---|---|
| phlabs.co.uk | 151 | ~494 |
| biosupplyuk.com | 300 | ~12,757 |
| peptidesuk4u.co.uk | 788 | ~8,640 |
| peptideslabuk.com | 591 | ~3,771 |
| peptidesupermarket.co.uk | 1,116 | ~2,940 |
| crownpeptides.co.uk | 549 | ~1,918 |
| peptidelabuk.co.uk | 532 | ~1,394 |

## Extra findings from live checks (not part of the automated list)

1. **The Wolverine stack guide and the rest of SEO batch 2 are not live.** The address opens, but shows a placeholder title ("Wolverine Stack Bpc 157 Tb 500 — Resource"), Google is served the generic Research Hub page, and it is missing from the sitemap. "Wolverine stack" has ~5,400 UK searches/month at low difficulty (13/100). It needs publishing.
2. **Made-up guide addresses return a normal page.** Any `/resources/anything` answers "200 OK" and "index me" instead of "not found". Google can treat these as thin duplicate pages. Unknown product and other addresses correctly return "not found".
3. **Tirzepatide and Retatrutide product pages are still public and indexable**, with 21 related addresses in the sitemap. They bring about 45% of all Google clicks (Tirzepatide page alone: 421 of 1,365). Not a fault — but it is your biggest dependency, and worth a deliberate decision either way.
4. **Homepage and catalogue titles differ between Google and visitors** ("Buy Research Peptides UK…" vs "Research Peptides UK…"). Small, but best kept identical.
5. **Product "not found" pages carry two conflicting indexing instructions** (index and noindex). Harmless today because the page status is already "not found".
6. **Backlinks are weak.** ~97,700 links from 500 sites, but 94% are nofollow and the largest sources are spam sites with anchors such as "treatment", "medical", "surgery", "patients". Semrush cannot tell whether Google penalises these; the real gap is a lack of genuine UK science/lab links.

## Biggest ranking opportunities (Semrush, UK)

| Search | Searches/month | Difficulty | Your position | Page |
|---|---|---|---|---|
| bacteriostatic water | 6,600–8,100 | 4 (low) | 12 | product page |
| bac water | 8,100 | 23 (low) | 22 | product page |
| ghk cu | 18,100 | 20 (low) | 24 (article, not product) | article |
| klow peptide | 5,400 | 11 (low) | 23 | product page |
| mots c peptide | 4,400 | 12 (low) | 12 | product page |
| glow peptide | 4,400 | 27 (low) | 19 | product page |
| mt2 peptide | 4,400 | 49 (moderate) | 8 | product page |
| wolverine stack | 5,400 | 13 (low) | not ranking | guide not live |
| bpc 157 uk | 2,400 | 16 (low) | not in top results | product page |
| peptides uk | 22,200 | 16 (low) | not in top results | catalogue |

Page-two positions (11–24) on low-difficulty searches are the fastest wins: the pages already exist and only need to move a few places.

## Click-rate problems (Search Console)

| Page | Impressions | Clicks | Click rate | Avg. position |
|---|---|---|---|---|
| Storage guide | 6,132 | 40 | 0.65% | 8.1 |
| Research peptides UK guide | 2,640 | 49 | 1.9% | 9.7 |
| Melanotan-II product | 3,431 | 80 | 2.3% | 11.7 |

New titles for the two guides went live around 15–16 Dec; Google needs 2–4 weeks to show the effect, so these numbers do not yet reflect them.

## AI search (GEO/AEO)

Google's AI answers already send visits (239 clicks in 4 weeks). Your crawler rules have separate entries for ChatGPT, Claude, Perplexity and Google-Extended, in line with your standing policy, which limits visibility inside those assistants. That is a policy choice, not a defect.

## Suggested order

1. Publish the pending SEO batch 2 (Wolverine guide, FAQs, product titles, "who tests our products").
2. Make unknown guide addresses return "not found".
3. Tighten the storage guide's visible heading and opening summary (the one failing check).
4. Point the GHK-Cu article more clearly at the GHK-Cu product so the product page ranks for "ghk cu".
5. Earn a handful of genuine UK lab/science links.
