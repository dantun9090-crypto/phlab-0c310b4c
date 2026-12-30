/**
 * Article bodies are written with `**bold**` markers and editor comments.
 * Turns the markers into <strong> so readers never see the asterisks. The
 * result still goes through DOMPurify before it reaches the page.
 */
export function formatArticleParagraph(raw: string): string {
  // Repeat until stable: a single pass can re-form "<!--" from nested input
  // ("<!-- <!-- --> -->"), so loop until no comment markers remain. The
  // output still goes through DOMPurify before it reaches the page.
  let cleaned = raw;
  let previous: string;
  do {
    previous = cleaned;
    cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, "");
  } while (cleaned !== previous);
  return cleaned
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .trim();
}
