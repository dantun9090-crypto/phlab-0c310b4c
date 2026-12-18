/**
 * Newsletter double opt-in.
 *   GET  ?t=<token> — shows a "Confirm subscription" button (no change yet).
 *   POST ?t=<token> — redeems the single-use, 7-day token and adds that one
 *                     address to the marketing list.
 * The token is only ever emailed to the address it was issued for.
 */
import { createFileRoute } from "@tanstack/react-router";

import { enforceRateLimit } from "@/lib/rate-limit";
import { actionFormPage, messagePage } from "@/lib/server/newsletter-action-page.server";

const RATE = { limit: 20, windowMs: 60_000, retryAfterSec: 60 };

function invalidPage(expired: boolean): Response {
  return messagePage(
    expired ? "Link expired" : "Link not valid",
    expired
      ? "This confirmation link has expired. Please sign up again on the website to get a new one."
      : "This confirmation link is not valid or has already been used.",
    400,
  );
}

export const Route = createFileRoute("/api/public/newsletter-confirm")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const limited = await enforceRateLimit(request, "newsletter:confirm", RATE);
        if (limited) return limited;
        const token = new URL(request.url).searchParams.get("t") ?? "";
        try {
          const { peekConfirmation } = await import("@/lib/server/newsletter-confirm.server");
          const state = await peekConfirmation(token);
          if (state !== "ok") return invalidPage(state === "expired");
          return actionFormPage(
            "Confirm your subscription",
            "Press the button to receive PH Labs research updates at this email address.",
            "Confirm subscription",
            `/api/public/newsletter-confirm?t=${token}`,
          );
        } catch (err) {
          console.error("[newsletter-confirm] lookup failed", err);
          return messagePage("Something went wrong", "Please try the link again in a moment.", 500);
        }
      },
      POST: async ({ request }) => {
        const limited = await enforceRateLimit(request, "newsletter:confirm", RATE);
        if (limited) return limited;
        const token = new URL(request.url).searchParams.get("t") ?? "";
        try {
          const { confirmNewsletterToken } = await import("@/lib/server/newsletter-confirm.server");
          const state = await confirmNewsletterToken(token);
          if (state !== "ok") return invalidPage(state === "expired");
          return messagePage("You're subscribed", "Thank you — your email address is confirmed.");
        } catch (err) {
          console.error("[newsletter-confirm] confirm failed", err);
          return messagePage("Something went wrong", "Please try the link again in a moment.", 500);
        }
      },
    },
  },
});
