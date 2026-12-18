/**
 * Tokenised newsletter unsubscribe.
 *   GET  ?t=<token> — shows an "Unsubscribe" button (no change yet).
 *   POST ?t=<token> — suppresses the one address the token was issued for.
 * A caller can never unsubscribe an address by typing it.
 */
import { createFileRoute } from "@tanstack/react-router";

import { enforceRateLimit } from "@/lib/rate-limit";
import { actionFormPage, messagePage } from "@/lib/server/newsletter-action-page.server";

const RATE = { limit: 20, windowMs: 60_000, retryAfterSec: 60 };

function invalidPage(): Response {
  return messagePage("Link not valid", "This unsubscribe link is not valid.", 400);
}

export const Route = createFileRoute("/api/public/newsletter-unsubscribe")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const limited = await enforceRateLimit(request, "newsletter:unsubscribe", RATE);
        if (limited) return limited;
        const token = new URL(request.url).searchParams.get("t") ?? "";
        try {
          const { peekUnsubscribe } = await import("@/lib/server/newsletter-confirm.server");
          if ((await peekUnsubscribe(token)) !== "ok") return invalidPage();
          return actionFormPage(
            "Unsubscribe",
            "Press the button to stop PH Labs research updates to this email address.",
            "Unsubscribe",
            `/api/public/newsletter-unsubscribe?t=${token}`,
          );
        } catch (err) {
          console.error("[newsletter-unsubscribe] lookup failed", err);
          return messagePage("Something went wrong", "Please try the link again in a moment.", 500);
        }
      },
      POST: async ({ request }) => {
        const limited = await enforceRateLimit(request, "newsletter:unsubscribe", RATE);
        if (limited) return limited;
        const token = new URL(request.url).searchParams.get("t") ?? "";
        try {
          const { unsubscribeByToken } = await import("@/lib/server/newsletter-confirm.server");
          if ((await unsubscribeByToken(token)) !== "ok") return invalidPage();
          return messagePage("You're unsubscribed", "This email address will no longer receive our updates.");
        } catch (err) {
          console.error("[newsletter-unsubscribe] failed", err);
          return messagePage("Something went wrong", "Please try the link again in a moment.", 500);
        }
      },
    },
  },
});
