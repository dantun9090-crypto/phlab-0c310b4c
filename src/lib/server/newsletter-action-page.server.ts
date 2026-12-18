/**
 * Minimal branded HTML for the tokenised newsletter links.
 *
 * The link itself (GET) only shows a button; the change happens on the POST.
 * Mail scanners that pre-open links therefore cannot confirm or unsubscribe
 * an address on the owner's behalf. Server-only.
 */
const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
  "referrer-policy": "no-referrer",
};

const BODY_STYLE = "font-family:system-ui,Arial,sans-serif;padding:32px;background:#020617;color:#fff;max-width:560px;margin:0 auto";
const NOTE = '<p style="font-size:12px;color:#94a3b8;margin-top:32px">For Research Use Only. Not for Human Consumption.</p>';

function page(title: string, inner: string, status = 200): Response {
  return new Response(
    `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>${title} — PH Labs</title><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="${BODY_STYLE}"><h1 style="font-size:22px">${title}</h1>${inner}${NOTE}</body></html>`,
    { status, headers: PAGE_HEADERS },
  );
}

/** Page with one button that POSTs back to the same token link. */
export function actionFormPage(title: string, text: string, button: string, action: string): Response {
  return page(
    title,
    `<p style="color:#cbd5e1">${text}</p><form method="POST" action="${action}"><button type="submit" style="min-height:48px;padding:12px 20px;background:#10b981;color:#020617;border:0;border-radius:8px;font-weight:700;cursor:pointer">${button}</button></form>`,
  );
}

/** Plain result page with a link back to the shop. */
export function messagePage(title: string, text: string, status = 200): Response {
  return page(
    title,
    `<p style="color:#cbd5e1">${text}</p><p><a href="/" style="color:#10b981">Back to PH Labs</a></p>`,
    status,
  );
}
