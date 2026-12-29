import { createFileRoute } from "@tanstack/react-router";
import { LegacyMount } from "@/lib/legacy-mount";
import { SITE_URL } from "@/lib/seo-meta";
import { ARTICLE_SEO } from "@/lib/article-seo";

// This article keeps its own route for keyword and social tags. Title and
// description come from ARTICLE_SEO, the same source the article page uses, so
// the server head and the rendered page cannot disagree. The Article and
// breadcrumb JSON-LD come from ArticlePage, like every other article.
const SLUG = "peptide-categories-uk-research";
const URL = `${SITE_URL}/resources/${SLUG}`;
const { title: TITLE, description: DESCRIPTION } = ARTICLE_SEO[SLUG]!;
const OG_IMAGE = `${SITE_URL}/og-image.jpg`;

export const Route = createFileRoute(
  "/resources/peptide-categories-uk-research",
)({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      {
        name: "keywords",
        content:
          "what are peptides, uk peptides, peptides uk, peptide categories, research peptides, peptide classes, laboratory peptides",
      },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "article" },
      { property: "og:url", content: URL },
      { property: "og:image", content: OG_IMAGE },
      { property: "og:site_name", content: "PH Labs UK" },
      { property: "og:locale", content: "en_GB" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESCRIPTION },
      { name: "twitter:image", content: OG_IMAGE },
      { name: "twitter:url", content: URL },
    ],
    links: [{ rel: "canonical", href: URL }],
  }),
  component: () => <LegacyMount path={`/resources/${SLUG}`} />,
});
