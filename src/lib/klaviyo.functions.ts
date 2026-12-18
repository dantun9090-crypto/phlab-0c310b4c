import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const SubscribeInput = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  source: z.string().trim().max(40).regex(/^[a-z0-9_-]+$/i).default("popup"),
});

/**
 * Public: start double opt-in for a newsletter sign-up. Nothing is added to
 * the marketing list here — a confirmation link is emailed to the address,
 * and only its owner can complete the sign-up. Never throws to the client.
 */
export const subscribeNewsletterToKlaviyo = createServerFn({ method: "POST" })
  .inputValidator((d) => SubscribeInput.parse(d))
  .handler(async ({ data }) => {
    try {
      const { getRequest } = await import("@tanstack/react-start/server");
      const { enforceRateLimit } = await import("./rate-limit");
      const limited = await enforceRateLimit(getRequest(), "newsletter:subscribe", {
        limit: 5,
        windowMs: 60_000,
        retryAfterSec: 60,
      });
      if (limited) return { ok: false };
      const { requestNewsletterConfirmation } = await import("./server/newsletter-confirm.server");
      await requestNewsletterConfirmation(data.email, data.source);
      return { ok: true };
    } catch (err) {
      console.error("[newsletter] confirmation request failed:", err);
      return { ok: false };
    }
  });

const UnsubscribeInput = z.object({
  idToken: z.string().min(10).max(4096),
  email: z.string().trim().toLowerCase().email().max(254),
});

/**
 * Admin only: mirror an opt-out made in the admin panel into Klaviyo
 * (suppression only — never re-subscribes anyone). Customers unsubscribe
 * through the tokenised link in their email instead. Never throws to the client.
 */
export const unsubscribeNewsletterFromKlaviyo = createServerFn({ method: "POST" })
  .inputValidator((d) => UnsubscribeInput.parse(d))
  .handler(async ({ data }) => {
    try {
      const { requireFirebaseAdmin } = await import("./server/firebase-auth-admin");
      await requireFirebaseAdmin(data.idToken);
    } catch {
      return { ok: false };
    }
    try {
      const { unsubscribeEmails } = await import("./klaviyo.server");
      await unsubscribeEmails([data.email]);
      return { ok: true };
    } catch (err) {
      console.error("[klaviyo] unsubscribe failed:", err);
      return { ok: false };
    }
  });

const TokenInput = z.object({ idToken: z.string().min(10).max(4096) });

export const getKlaviyoStatus = createServerFn({ method: "POST" })
  .inputValidator((d) => TokenInput.parse(d))
  .handler(async ({ data }) => {
    const { requireFirebaseAdmin } = await import("./server/firebase-auth-admin");
    await requireFirebaseAdmin(data.idToken);
    const k = await import("./klaviyo.server");
    const connected = await k.klaviyoConnected();
    const cfg = await k.readKlaviyoConfig();
    return { connected, ...cfg };
  });

export const syncSubscribersToKlaviyo = createServerFn({ method: "POST" })
  .inputValidator((d) => TokenInput.parse(d))
  .handler(async ({ data }) => {
    const { requireFirebaseAdmin } = await import("./server/firebase-auth-admin");
    const admin = await requireFirebaseAdmin(data.idToken);
    const { runSubscriberSync } = await import("./klaviyo.server");
    return runSubscriberSync({ uid: admin.uid, email: admin.email ?? null });
  });
