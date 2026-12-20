/**
 * POST /api/admin/unlock-session — bind the admin second unlock to the
 * signed-in session so the database can enforce it.
 *
 * The caller must present BOTH:
 *   - a Firebase ID token of an admin (or packing-staff) account, and
 *   - the HttpOnly `admin_gate` cookie set by `/admin-unlock` in this browser.
 *
 * Only then does the account receive the short-lived, session-bound claim
 * that firestore.rules requires for admin reads of orders, customers and
 * invoices. A stolen admin sign-in without the cookie gets nothing.
 *
 * Every grant and every refusal is logged (auditLogs / securityEvents).
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";
import { requireFirebaseOrdersAccess } from "@/lib/server/firebase-auth-admin";
import { addDocAdmin } from "@/lib/server/firestore-admin";
import {
  authTimeFromVerifiedToken,
  gateCookieValid,
  grantAdminUnlock,
} from "@/lib/server/admin-unlock.server";

const BodySchema = z.object({ idToken: z.string().min(10).max(4096) });

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export const Route = createFileRoute("/api/admin/unlock-session")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const limited = await enforceRateLimit(request, "admin:unlock-session", {
          limit: 10,
          windowMs: 60_000,
          retryAfterSec: 60,
        });
        if (limited) return limited;

        let body: z.infer<typeof BodySchema>;
        try {
          body = BodySchema.parse(await request.json());
        } catch {
          return json({ error: "invalid_body" }, 400);
        }

        let admin;
        try {
          admin = await requireFirebaseOrdersAccess(body.idToken, { allowLocked: true });
        } catch (e) {
          const forbidden = (e as Error).message === "not_admin";
          return json({ error: forbidden ? "forbidden" : "unauthorized" }, forbidden ? 403 : 401);
        }

        const ip = getClientIp(request);
        const userAgent = (request.headers.get("user-agent") ?? "").slice(0, 300);

        // Without a configured unlock secret there is no second factor to
        // check, so no grant is ever issued.
        const secret = process.env["ADMIN_GATE_SECRET"] ?? "";
        if (!secret) return json({ ok: true, unlocked: false, reason: "gate_not_configured" });

        if (!gateCookieValid(request.headers.get("cookie"), secret)) {
          await addDocAdmin("securityEvents", {
            type: "admin_unlock_denied",
            uid: admin.uid,
            route: "/api/admin/unlock-session",
            message: "admin session without second unlock",
            ip,
            userAgent,
            createdAt: new Date(),
          }).catch(() => undefined);
          return json({ error: "unlock_required" }, 403);
        }

        const authTime = authTimeFromVerifiedToken(body.idToken);
        if (authTime === null) return json({ error: "unauthorized" }, 401);

        try {
          const { expiresAt, renewed } = await grantAdminUnlock(admin.uid, authTime);
          if (renewed) {
            await addDocAdmin("auditLogs", {
              adminUid: admin.uid,
              adminEmail: admin.email,
              action: "admin.unlock.session",
              target: `customers/${admin.uid}`,
              before: null,
              after: { unlockedUntil: new Date(expiresAt).toISOString() },
              ip,
              userAgent,
              timestamp: new Date(),
            }).catch(() => undefined);
          }
          return json({ ok: true, unlocked: true, renewed, expiresAt });
        } catch (err) {
          console.error("[admin-unlock] grant failed", err instanceof Error ? err.message : err);
          return json({ error: "unlock_failed" }, 500);
        }
      },
    },
  },
});
