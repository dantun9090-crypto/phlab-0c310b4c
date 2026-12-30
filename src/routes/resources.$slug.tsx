import { createFileRoute } from "@tanstack/react-router";
import { LegacyMount, legacyHead } from "@/lib/legacy-mount";
import { isKnownArticleSlug } from "@/lib/known-article";

/**
 * Splat delegate for legacy article slugs under /resources/:slug.
 *
 * The legacy SPA router (src/legacy/AppRouter.tsx) already serves these
 * pages via <ArticlePage />, and the catch-all $.tsx would too. This
 * dedicated route exists so the SEO scanner (which only reads TanStack
 * file-based routes) stops flagging existing article slugs as missing.
 *
 * Per-slug meta comes from metaForPath() inside legacyHead().
 */
export const Route = createFileRoute("/resources/$slug")({
  head: ({ params }) => {
    const head = legacyHead(`/resources/${params.slug}`);
    if (isKnownArticleSlug(params.slug)) return head;
    // No such article: src/server.ts turns this marker into a real 404.
    return {
      meta: [
        ...head.meta,
        { name: "prerender-status-code", content: "404" },
        { name: "robots", content: "noindex, follow" },
      ],
      links: [],
      scripts: [],
    };
  },
  component: () => <LegacyMount path="/resources" />,
});
