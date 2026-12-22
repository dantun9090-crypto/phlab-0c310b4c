/**
 * POST /api/admin/customer-deactivate — deactivate a customer account.
 *
 * Marks the customer inactive, disables their sign-in account, cancels every
 * open session and cancels the download links of their uploaded lab reports,
 * so access ends at once rather than when the browser's session happens to
 * expire or for as long as someone keeps an old link.
 *
 * Security: caller must present a live Firebase ID token belonging to an
 * `isAdmin` customer. Admin accounts cannot be deactivated here, so one admin
 * cannot lock another (or themselves) out.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { requireFirebaseAdmin } from "@/lib/server/firebase-auth-admin";
import { addDocAdmin, getDocAdmin, listDocsAdmin, updateDocAdmin } from "@/lib/server/firestore-admin";
import { assertSessionNotRevoked } from "@/lib/server/session-revocation.server";
import { disableAuthUser } from "@/lib/server/firebase-auth-password";

const BodySchema = z.object({
  idToken: z.string().min(10).max(4096),
  uid: z.string().min(3).max(128).regex(/^[A-Za-z0-9_-]+$/),
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export const Route = createFileRoute("/api/admin/customer-deactivate")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: z.infer<typeof BodySchema>;
        try {
          body = BodySchema.parse(await request.json());
        } catch {
          return json({ error: "invalid_body" }, 400);
        }

        let admin;
        try {
          admin = await requireFirebaseAdmin(body.idToken);
          await assertSessionNotRevoked(admin.uid, body.idToken);
        } catch (e) {
          const msg = (e as Error).message;
          return json(
            { error: msg === "not_admin" ? "forbidden" : "unauthorized" },
            msg === "not_admin" ? 403 : 401,
          );
        }

        const customer = await getDocAdmin("customers", body.uid);
        if (!customer) return json({ error: "not_found" }, 404);
        if (customer.isAdmin === true || customer.role === "admin") {
          return json({ error: "cannot_deactivate_admin" }, 400);
        }

        try {
          await updateDocAdmin("customers", body.uid, { isActive: false });
          const { missing } = await disableAuthUser(body.uid);

          // Links to uploaded lab reports work without a session, so they are
          // cancelled separately. A failure here never undoes the deactivation.
          let reportLinksRevoked: number | null = null;
          try {
            const { revokeLabReportLinksAdmin } = await import("@/lib/server/firebase-storage-admin");
            reportLinksRevoked = await revokeLabReportLinksAdmin(body.uid);
            const reports = await listDocsAdmin("lab_reports", {
              where: { field: "uid", value: body.uid },
              limit: 300,
            });
            for (const report of reports) {
              if (report.url) await updateDocAdmin("lab_reports", report.id, { url: "" });
            }
          } catch (e) {
            console.error("[customer-deactivate] lab report links not revoked", (e as Error).message);
          }

          await addDocAdmin("auditLogs", {
            adminUid: admin.uid,
            adminEmail: admin.email ?? null,
            action: "customer.deactivate",
            target: `customers/${body.uid}`,
            before: { isActive: customer.isActive ?? null },
            after: { isActive: false, signInDisabled: !missing, sessionsRevoked: !missing, reportLinksRevoked },
            meta: { source: "admin.customers" },
            timestamp: new Date().toISOString(),
          });

          return json({ ok: true, signInDisabled: !missing, reportLinksRevoked });
        } catch (e) {
          console.error("[customer-deactivate] failed", (e as Error).message);
          return json({ error: "deactivate_failed" }, 500);
        }
      },
    },
  },
});
