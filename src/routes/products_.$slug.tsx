import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import LegacyApp from "@/legacy/LegacyApp";
import {
  fetchAllProducts,
  fetchProductBySlug,
  fetchProductById,
  type SeoProduct,
} from "@/lib/firestore-rest";
import { SEO_LIMITS, SITE_URL, clamp } from "@/lib/seo-meta";
import { RESEARCH_CONTENT } from "@/lib/research-content";
import { PRODUCT_ID_TO_SLUG, resolveSlugFromId } from "@/lib/product-id-slug-map";
import { DUAL_ENTRY_ALIASES, getDualEntryAliasInfo } from "@/lib/merchant-dual-entries";
import { isFreeTokenShape, resolveFreeTokenToDocId } from "@/lib/merchant-free-tokens";
import { PRODUCT_SEO_OVERRIDES } from "@/lib/product-seo-overrides";
import { skuFor } from "@/lib/product-sku";
import { cfImg, cfSrcSet } from "@/lib/cf-image";

const OG_IMAGE_FALLBACK = `${SITE_URL}/og-image.jpg`;

// A "slug-shaped" param is lowercase alnum+hyphens; anything else (uppercase,
// underscores) is treated as a Firestore document ID.
const SLUG_RE = /^[a-z0-9-]+$/;

const UNIT_MAP: Record<string, { code: string; label: string }> = {
  mg: { code: "MGM", label: "mg" },
  mcg: { code: "MC", label: "mcg" },
  µg: { code: "MC", label: "mcg" },
  ug: { code: "MC", label: "mcg" },
  g: { code: "GRM", label: "g" },
  iu: { code: "IU", label: "IU" },
  ml: { code: "MLT", label: "ml" },
};

function measureForName(name: string) {
  const match = (name || "").match(/(\d+(?:\.\d+)?)\s*(mg|mcg|µg|ug|iu|g|ml)\b/i);
  return match
    ? { value: Number(match[1]), ...UNIT_MAP[match[2].toLowerCase()] }
    : null;
}

function compactVariantName(name: string): string {
  return name.trim().replace(/\s+/g, "").toLowerCase();
}

function knownProductIdForSlug(slug: string): string | null {
  return Object.entries(PRODUCT_ID_TO_SLUG).find(([, mappedSlug]) => mappedSlug === slug)?.[0] ?? null;
}

// Legacy/external slug aliases → 301 to the canonical product slug.
// Keeps old inbound links (and Google index entries) from 404'ing.
// Dual-entry Merchant URLs are intentionally handled before this map and render
// in place with HTTP 200, because GMC can reject redirects as wrong links.
const LEGACY_SLUG_ALIASES: Record<string, string> = {
  "bpc-157-research-peptide": "bpc-157",
  "tb-500-research-peptide": "tb-500-thymosin-beta-4",
  // Short Google Merchant / inbound slugs → canonical long slug.
  retatrutide: "retatrutide-research-peptide",
  tirzepatide: "tirzepatide-research-peptide",
  "nad-plus": "nad-research-compound",
  // NOTE: DUAL_ENTRY_ALIASES intentionally NOT spread here. Google Merchant
  // Center disapproves listings whose link 301-redirects to another URL — the
  // landing page must return 200 directly. Dual-entry slugs are therefore
  // resolved in-place below (branch 0) without redirecting.
};


export const Route = createFileRoute("/products_/$slug")({
  loader: async ({ params }) => {
    const raw = params.slug;

    // 0a) Free-Listings opaque token — resolve to canonical product, render
    //     in place (HTTP 200, no redirect) so GMC's feed URL == landing URL.
    //     Canonical <link> is set to the SAME token URL below.
    if (isFreeTokenShape(raw)) {
      try {
        const all = await fetchAllProducts();
        const docId = await resolveFreeTokenToDocId(raw, all);
        if (docId) {
          const product = await fetchProductById(docId);
          if (product) return { product, matchedBy: "free-token" as const, aliasInfo: null };
        }
      } catch {
        // fall through to notFound
      }
      throw notFound();
    }

    // 0) Dual-entry GMC alias — render the canonical product IN PLACE so
    //    the URL keeps the opaque dual-entry slug (no 301). Merchant Center
    //    fetches the link directly and requires HTTP 200. The canonical
    //    <link> in head() still points to the real product slug for SEO.
    const dualTarget = DUAL_ENTRY_ALIASES[raw.toLowerCase()];
    if (dualTarget) {
      let product = await fetchProductBySlug(dualTarget);
      if (!product) {
        const knownId = knownProductIdForSlug(dualTarget);
        if (knownId) product = await fetchProductById(knownId);
      }
      if (product) return { product, matchedBy: "id" as const, aliasInfo: getDualEntryAliasInfo(raw) };
      throw notFound();
    }

    const looksLikeSlug = SLUG_RE.test(raw);

    // 1) Slug-shaped → existing behavior: slug lookup + canonical redirect.
    if (looksLikeSlug) {
      const aliasTarget = LEGACY_SLUG_ALIASES[raw];
      if (aliasTarget) {
        throw redirect({
          to: "/products/$slug",
          params: { slug: aliasTarget },
          statusCode: 301,
        });
      }
      const product = await fetchProductBySlug(raw);
      if (product) {
        if (product.slug !== raw) {
          throw redirect({
            to: "/products/$slug",
            params: { slug: product.slug },
            statusCode: 301,
          });
        }
        return { product, matchedBy: "slug" as const, aliasInfo: null };
      }
      throw notFound();
    }

    // 2) Otherwise treat as a Firestore document ID. Render the SAME product
    //    page in place — do NOT redirect — so the address bar keeps the ID
    //    URL (used by Google Merchant feed). The canonical <link> below
    //    still points to the slug version, so SEO consolidates correctly.
    const mappedSlug = resolveSlugFromId(raw);
    if (mappedSlug) {
      let product = await fetchProductBySlug(mappedSlug);
      if (!product) {
        const knownId = knownProductIdForSlug(mappedSlug);
        if (knownId) product = await fetchProductById(knownId);
      }
      if (product) return { product, matchedBy: "id" as const, aliasInfo: null };
    }

    // 3) Fallback: live Firestore lookup for IDs not yet in the static map.
    try {
      const product = await fetchProductById(raw);
      if (product) return { product, matchedBy: "id" as const, aliasInfo: null };
    } catch {
      // swallow lookup errors and fall through to notFound
    }
    throw notFound();
  },
  head: ({ params, loaderData }) => {
    const product = loaderData?.product;
    const aliasTitle = loaderData?.aliasInfo?.pageTitle;
    const name = aliasTitle || product?.name || params.slug;
    // Resolution order:
    //   1. PRODUCT_SEO_OVERRIDES — hand-tuned, keyword-led, ≤60/≤160 chars
    //      for high-value UK target queries (Semrush-derived).
    //   2. Firestore-managed seoTitle / seoDescription.
    //   3. Generated fallback so older docs without SEO fields still ship
    //      compliant tags.
    const override = aliasTitle ? undefined : product?.slug ? PRODUCT_SEO_OVERRIDES[product.slug] : undefined;
    const rawTitle =
      override?.title ||
      (aliasTitle ? `${aliasTitle} | PH Labs UK` : product?.seoTitle?.trim()) ||
      `${name} — Research Grade | PH Labs`;
    const title = clamp(rawTitle, SEO_LIMITS.titleMax);
    const baseDesc =
      override?.description ||
      (aliasTitle
        ? `${aliasTitle} supplied by PH Labs UK for laboratory and analytical research use only. HPLC verification and CoA documentation available.`
        : product?.seoDescription?.trim()) ||
      product?.description ||
      `${name}: HPLC-verified research peptide from PH Labs UK.`;
    const description = clamp(baseDesc.replace(/\s+/g, " ").trim(), SEO_LIMITS.descriptionMax);
    // Canonical points to the slug URL, EXCEPT when the page was opened
    // via a Free-Listings opaque token — then canonical == the token URL so
    // GMC's feed link matches the landing page's <link rel="canonical">
    // (prevents "Mismatched value (page crawl): landing page canonical").
    const matchedByFreeToken = loaderData?.matchedBy === "free-token";
    const url = matchedByFreeToken
      ? `${SITE_URL}/products/${params.slug}`
      : `${SITE_URL}/products/${product?.slug ?? params.slug}`;
    // Variant Offers must match the exact feed landing URL, including paid
    // dual-entry aliases (Reta-PHL) and raw document IDs, not only canonical.
    const landingUrl = `${SITE_URL}/products/${params.slug}`;
    const image = product?.imageUrl || OG_IMAGE_FALLBACK;

    // Parse a measurement (e.g. "10 mg", "5mg", "100 mcg", "2 IU", "30 ml")
    // from the product name so Google Merchant has a unit of measure.
    const measure = measureForName(name);

    // Stable short SKU/MPN — matches the Google Merchant XML feeds so
    // Merchant Center's feed↔landing-page cross-check sees identical values.
    // Prefers an explicit product.sku set in Firestore, then keyword mapping,
    // then a deterministic hash of the doc id as a last resort.
    const stableSku = skuFor(product?.name, product?.id, product?.sku);

    const jsonLd: Record<string, any> = {
      "@context": "https://schema.org",
      "@type": "Product",
      "@id": `${url}#product`,
      name,
      description: baseDesc.slice(0, 5000),
      image,
      url,
      sku: stableSku,
      mpn: stableSku,
      brand: { "@type": "Brand", name: "PH Labs", url: SITE_URL },
      manufacturer: { "@type": "Organization", name: "PH Labs UK", url: SITE_URL },
      category: product?.category,
      // No real GTIN — mirror the XML feeds' <g:identifier_exists>false</g:...>
      // so Merchant Center doesn't warn about a missing identifier when it
      // cross-checks the landing page against the feed. schema.org has no
      // dedicated field for this; Google reads it from a PropertyValue.
      additionalProperty: [
        {
          "@type": "PropertyValue",
          name: "identifier_exists",
          value: "false",
        },
      ],
      // AggregateRating + Review — only emitted below when the Firestore
      // product doc carries VERIFIED rating data (synced from Google Customer
      // Reviews or admin-moderated `reviews`). Never self-published: Google
      // penalises unverified stars and it is a peptide-compliance risk.
    };
    // Verified aggregate rating: product.aggregateRating =
    //   { ratingValue: number, reviewCount: number, bestRating?, worstRating? }
    const ar: any = (product as any)?.aggregateRating;
    if (
      ar &&
      typeof ar.ratingValue === "number" &&
      typeof ar.reviewCount === "number" &&
      ar.reviewCount > 0 &&
      ar.ratingValue >= 1 &&
      ar.ratingValue <= 5
    ) {
      jsonLd.aggregateRating = {
        "@type": "AggregateRating",
        ratingValue: Number(ar.ratingValue).toFixed(1),
        reviewCount: ar.reviewCount,
        bestRating: ar.bestRating ?? 5,
        worstRating: ar.worstRating ?? 1,
      };
    }
    // Individual reviews — only verified entries with author + rating + body.
    const rawReviews: any[] = Array.isArray((product as any)?.reviews)
      ? (product as any).reviews
      : [];
    const reviewList = rawReviews
      .filter(
        (r) =>
          r &&
          typeof r.author === "string" &&
          r.author.trim().length > 0 &&
          typeof r.rating === "number" &&
          r.rating >= 1 &&
          r.rating <= 5 &&
          typeof r.body === "string" &&
          r.body.trim().length > 0 &&
          r.verified === true,
      )
      .slice(0, 10)
      .map((r) => ({
        "@type": "Review",
        author: { "@type": "Person", name: r.author },
        reviewRating: {
          "@type": "Rating",
          ratingValue: Number(r.rating).toFixed(1),
          bestRating: 5,
          worstRating: 1,
        },
        reviewBody: String(r.body).slice(0, 1000),
        ...(r.datePublished ? { datePublished: r.datePublished } : {}),
      }));
    if (reviewList.length > 0) {
      jsonLd.review = reviewList;
    }
    if (measure) {
      // Google Merchant unit-of-measure signals (size + weight + property).
      jsonLd.weight = {
        "@type": "QuantitativeValue",
        value: measure.value,
        unitCode: measure.code,
      };
      jsonLd.size = `${measure.value} ${measure.label}`;
      jsonLd.additionalProperty.push({
        "@type": "PropertyValue",
        name: "unit_pricing_measure",
        value: `${measure.value} ${measure.label}`,
      });
    }
    if (product?.price) {
      const inStock =
        (product as any)?.visibility === "out_of_stock"
          ? false
          : typeof product?.stock === "number"
            ? product.stock > 0
            : true;
      // Offer validity window — Google Merchant listings flag `validFrom` as
      // "Missing" without it. Anchor to the first of the current month so the
      // value is stable across renders and cacheable, and set `priceValidUntil`
      // 12 months out (Google recommends <= 1 year).
      const now = new Date();
      const validFrom = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
        .toISOString()
        .slice(0, 10);
      const priceValidUntil = new Date(Date.UTC(now.getUTCFullYear() + 1, now.getUTCMonth(), 1))
        .toISOString()
        .slice(0, 10);
      jsonLd.offers = {
        "@type": "Offer",
        url,
        priceCurrency: "GBP",
        price: product.price.toFixed(2),
        validFrom,
        priceValidUntil,
        availability: inStock
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
        itemCondition: "https://schema.org/NewCondition",

        shippingDetails: {
          "@type": "OfferShippingDetails",
          shippingRate: {
            "@type": "MonetaryAmount",
            value: "3.20",
            currency: "GBP",
          },
          shippingDestination: {
            "@type": "DefinedRegion",
            addressCountry: "GB",
          },
          deliveryTime: {
            "@type": "ShippingDeliveryTime",
            handlingTime: {
              "@type": "QuantitativeValue",
              minValue: 0,
              maxValue: 1,
              unitCode: "DAY",
            },
            transitTime: {
              "@type": "QuantitativeValue",
              minValue: 1,
              maxValue: 2,
              unitCode: "DAY",
            },
          },
        },
        hasMerchantReturnPolicy: {
          "@type": "MerchantReturnPolicy",
          applicableCountry: "GB",
          returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
          merchantReturnDays: 14,
          returnMethod: "https://schema.org/ReturnByMail",
          returnFees: "https://schema.org/FreeReturn",
        },
        ...(measure
          ? {
              eligibleQuantity: {
                "@type": "QuantitativeValue",
                value: measure.value,
                unitCode: measure.code,
              },
            }
          : {}),
      };
    }

    // Multi-variant products: describe every sellable variant instead of
    // returning only the cheapest/base Offer. Feed links such as
    // ?variant=20mg can now be matched to an Offer with the same URL, price,
    // stock and SKU. Single-variant products keep the original Product+Offer.
    const variantInputs = (product?.variants ?? []).filter((v) => {
      const variantName = (v.name || v.dosage || "").trim();
      return variantName && typeof v.price === "number" && Number.isFinite(v.price) && v.price >= 0;
    });
    if (variantInputs.length > 1 && jsonLd.offers) {
      const baseOffer = jsonLd.offers;
      jsonLd["@type"] = "ProductGroup";
      jsonLd["@id"] = `${url}#productgroup`;
      jsonLd.productGroupID = stableSku;
      jsonLd.variesBy = ["https://schema.org/size"];
      delete jsonLd.offers;
      jsonLd.hasVariant = variantInputs.map((variant) => {
        const variantName = (variant.name || variant.dosage || "Standard").trim();
        const compact = compactVariantName(variantName);
        const variantUrl = `${landingUrl}?variant=${encodeURIComponent(compact)}`;
        const variantSku = variant.sku?.trim() || `${stableSku}-${compact}`;
        const variantMeasure = measureForName(variantName) || measure;
        const variantInStock = product?.visibility === "out_of_stock"
          ? false
          : typeof variant.stock === "number"
            ? variant.stock > 0
            : typeof product?.stock === "number"
              ? product.stock > 0
              : true;
        const variantImage = typeof variant.imageIndex === "number"
          ? product?.additionalImages?.[variant.imageIndex] || image
          : image;
        return {
          "@type": "Product",
          "@id": `${variantUrl}#product`,
          name: `${name} ${variantName}`,
          description: baseDesc,
          image: variantImage,
          url: variantUrl,
          sku: variantSku,
          mpn: variantSku,
          productGroupID: stableSku,
          brand: { "@type": "Brand", name: "PH Labs", url: SITE_URL },
          size: variantName,
          offers: {
            ...baseOffer,
            url: variantUrl,
            price: Number(variant.price).toFixed(2),
            availability: variantInStock
              ? "https://schema.org/InStock"
              : "https://schema.org/OutOfStock",
            eligibleQuantity: variantMeasure
              ? {
                  "@type": "QuantitativeValue",
                  value: variantMeasure.value,
                  unitCode: variantMeasure.code,
                }
              : undefined,
          },
        };
      });
    }

    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "product" },
        { property: "og:url", content: url },
        { property: "og:image", content: image },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
        { name: "twitter:url", content: url },
      ],
      links: [
        { rel: "canonical", href: url },
        // Start the LCP image with the HTML response, using the exact same
        // candidates as ProductDetail's <img>. Preloading the original
        // Firestore URL instead caused a second, mismatched download while the
        // visible responsive image still appeared only after hydration.
        ...(image ? [{
          rel: "preload" as const,
          as: "image" as const,
          href: cfImg(image, { width: 800, quality: 82 }) || image,
          imageSrcSet: cfSrcSet(image, [400, 600, 800, 1200], { quality: 82 }),
          imageSizes: "(max-width: 1024px) 100vw, 512px",
          fetchPriority: "high" as const,
        }] : []),
      ],
      scripts: [
        { type: "application/ld+json", children: JSON.stringify(jsonLd) },
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
              { "@type": "ListItem", position: 2, name: "Products", item: `${SITE_URL}/products` },
              { "@type": "ListItem", position: 3, name, item: url },
            ],
          }),
        },
        // FAQPage JSON-LD — only when the visible ResearchContentBlock will
        // render Q&As for this slug, so structured data mirrors on-page content.
        ...(RESEARCH_CONTENT[product?.slug || params.slug]?.faqs?.length
          ? [{
              type: "application/ld+json" as const,
              children: JSON.stringify({
                "@context": "https://schema.org",
                "@type": "FAQPage",
                "@id": `${url}#faq`,
                mainEntity: RESEARCH_CONTENT[product?.slug || params.slug]!.faqs.map((f) => ({
                  "@type": "Question",
                  name: f.q,
                  acceptedAnswer: { "@type": "Answer", text: f.a },
                })),
              }),
            }]
          : []),
      ],
    };
  },
  component: ProductDetailRoute,
  notFoundComponent: NotFoundLegacy,
  errorComponent: () => <LegacyMount />,

});

function ProductDetailRoute() {
  const { product, aliasInfo } = Route.useLoaderData();
  return (
    <>
      <SeoProductBlock product={product} displayName={aliasInfo?.pageTitle} />
      {/* Mount LegacyApp using the Firestore DOCUMENT ID (not slug) so the
          legacy ProductDetail (useParams().id → Firestore doc lookup) reliably
          finds the product. Using product.slug works only when slug==docId,
          and otherwise renders "Page Not Available" + noindex, which Google
          Merchant reports as "Product page unavailable". */}
      <LegacyApp initialPath={`/products/${product.id}`} />
    </>
  );
}

function SeoProductBlock({ product, displayName }: { product: SeoProduct; displayName?: string }) {
  const url = `${SITE_URL}/products/${product.slug}`;
  const name = displayName || product.name;
  // NOTE: no <h1> here — the visible product page (LegacyApp) emits the
  // canonical product H1. A second hidden H1 here would create a duplicate-H1
  // SEO violation that flags on Lighthouse / Ahrefs / Screaming Frog audits.
  return (
    <div aria-hidden="true" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
      <p>{name}</p>
      {product.imageUrl ? <img src={product.imageUrl} alt={`${name} research peptide vial — PH Labs UK`} /> : null}
      {product.price ? <p>Price: £{product.price.toFixed(2)} GBP</p> : null}
      {product.purity ? <p>Purity: {product.purity}</p> : null}
      {!displayName && PRODUCT_SEO_OVERRIDES[product.slug]?.intro ? (
        <p>{PRODUCT_SEO_OVERRIDES[product.slug]!.intro}</p>
      ) : null}
      <p>{product.description}</p>
      <p>
        Category: {product.category}. Supplied by PH Labs UK.{" "}
        <a href={url}>{url}</a>
      </p>
    </div>
  );
}

function LegacyMount() {
  const { slug } = Route.useParams();
  return <LegacyApp initialPath={`/products/${slug}`} />;
}

function NotFoundLegacy() {
  // React 19 hoists these meta tags into <head> during SSR so prerender.io
  // sees a 404 signal for missing product slugs (loader throws notFound()
  // before head() can run).
  return (
    <>
      <meta name="prerender-status-code" content="404" />
      <meta name="robots" content="noindex, follow" />
      <LegacyMount />
    </>
  );
}

