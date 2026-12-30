/**
 * Article bodies are written with `**bold**` markers and editor comments.
 * Turns the markers into <strong> so readers never see the asterisks. The
 * result still goes through DOMPurify before it reaches the page.
 */
export function formatArticleParagraph(raw: string): string {
  return raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .trim();
}
