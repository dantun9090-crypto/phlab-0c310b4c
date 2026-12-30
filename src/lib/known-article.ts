import { ARTICLE_INDEX } from "@/pages/Resources/data/articles-index";

/** Old article slugs that ArticlePage / getArticle still resolve to a live article. */
const ALIASED_SLUGS = ["selank-nootropic-research", "tirzepatide-vs-retatrutide-research"];

export function isKnownArticleSlug(slug: string): boolean {
  return ALIASED_SLUGS.includes(slug) || ARTICLE_INDEX.some((a) => a.slug === slug);
}
