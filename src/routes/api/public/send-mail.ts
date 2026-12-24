/**
 * Public mail-enqueue endpoint.
 *
 * Guests (contact form, newsletter, guest checkout) post here. The route
 * validates input strictly, applies a template whitelist, then writes to the
 * Firestore `mail` collection using a service account (bypassing the
 * client-locked security rule).
 *
 * This replaces the previous anonymous-write pattern flagged as an open mail
 * relay.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { enforceRateLimit } from "@/lib/rate-limit";
import { addDocAdmin, findDocByFieldAdmin, getDocAdmin } from "@/lib/server/firestore-admin";
import { buildContactFormEmail } from "@/templates/contactFormEmail";
import { buildProfessionalInvoiceEmail } from "@/templates/professionalInvoiceEmail";

const INTERNAL_RECIPIENT = "info@phlabs.co.uk";

// ---- Origin allowlist (CORS hardening) ----
// Reject cross-origin POSTs from any host not on this list. Browsers that
// omit the Origin header (server-to-server, curl) are allowed through —
// the input validation + Firestore rules below still apply.
const ALLOWED_ORIGINS = new Set<string>([
  "https://phlabs.co.uk",
  "https://www.phlabs.co.uk",
]);
function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return true; // non-browser caller
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    // Lovable preview / published domains.
    if (host.endsWith(".lovable.app") || host.endsWith(".lovable.dev")) return true;
  } catch {
    return false;
  }
  return false;
}
function corsHeaders(origin: string | null): Record<string, string> {
  const allow = origin && isAllowedOrigin(origin) ? origin : "https://phlabs.co.uk";
  return {
    "access-control-allow-origin": allow,
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "vary": "origin",
  };
}

// ---- best-effort per-IP rate limit (per worker isolate) ----
const HITS = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 10;

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const cur = HITS.get(ip);
  if (!cur || cur.resetAt < now) {
    HITS.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  cur.count++;
  if (cur.count > MAX_PER_WINDOW) return true;
  return false;
}



// Strip CR, LF, and NUL from any value that will be embedded into an SMTP
// header (Subject, Reply-To, To). Zod .trim() only handles leading/trailing
// whitespace and does NOT prevent header injection via embedded CRLF.
function sanitizeHeader(v: string): string {
  return v.replace(/[\r\n\x00]/g, "").slice(0, 998);
}

const emailSchema = z.string().email().max(320);

const ContactInput = z.object({
  template: z.literal("contact"),
  name: z.string().trim().min(1).max(120),
  email: emailSchema,
  subject: z.string().trim().max(200).optional(),
  message: z.string().trim().min(1).max(5000),
});

// Only allow PDF URLs hosted on first-party PH Labs domains. Shared
// multi-tenant CDNs (firebasestorage.googleapis.com, storage.googleapis.com)
// were previously allowed, but any attacker can host files on those buckets
// and abuse this endpoint to send PH Labs-branded phishing mail.
const ALLOWED_PDF_HOSTS = new Set<string>([
  "phlabs.co.uk",
  "phlabs.co.uk",
]);

const trustedPdfUrl = z
  .string()
  .url()
  .max(500)
  .refine(
    (u) => {
      try {
        const parsed = new URL(u);
        if (parsed.protocol !== "https:") return false;
        return ALLOWED_PDF_HOSTS.has(parsed.hostname.toLowerCase());
      } catch {
        return false;
      }
    },
    { message: "pdfUrl host is not on the trusted allowlist" },
  );

const ProtocolInput = z.object({
  template: z.literal("protocol-library"),
  email: emailSchema,
  discountCode: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[A-Z0-9_-]+$/i),
  pdfUrl: trustedPdfUrl,
  // Private reference of the sign-up the browser has just created. Without it
  // nothing is looked up, so a typed address alone cannot reach the list.
  subscriberId: z.string().regex(/^[A-Za-z0-9]{16,64}$/).optional(),
});

const OrderInput = z.object({
  template: z.literal("order-confirmation"),
  email: emailSchema,
  orderId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Z0-9_-]+$/i),
  // Proof that the caller placed this order: the signed-in owner's Firebase
  // ID token, or the order's private one-time token. Knowing the order number
  // and email address is not enough.
  idToken: z.string().min(10).max(4096).optional().nullable(),
  paymentToken: z.string().min(32).max(256).optional().nullable(),
  // Bank details are NEVER accepted from the client — they are fetched
  // server-side from settings/bankTransfer (admin-only Firestore doc) to
  // prevent attackers from delivering PH Labs-branded invoices with
  // fraudulent payment instructions.
});

const Body = z.discriminatedUnion("template", [
  ContactInput,
  ProtocolInput,
  OrderInput,
]);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });
}

export const Route = createFileRoute("/api/public/send-mail")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const origin = request.headers.get("origin");
        if (!isAllowedOrigin(origin)) {
          return new Response(JSON.stringify({ error: "forbidden_origin" }), {
            status: 403,
            headers: { "content-type": "application/json" },
          });
        }
        const ip =
          request.headers.get("cf-connecting-ip") ||
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          "unknown";

        if (rateLimited(ip)) {
          return json({ error: "rate_limited" }, 429);
        }


        let raw: unknown;
        try {
          raw = await request.json();
        } catch {
          return json({ error: "invalid_json" }, 400);
        }

        const parsed = Body.safeParse(raw);
        if (!parsed.success) {
          return json(
            { error: "invalid_input", details: parsed.error.flatten() },
            400,
          );
        }
        const input = parsed.data;

        let to: string;
        let subject: string;
        let html: string;
        let replyTo: string | undefined;
        let protocolRecipient: string | undefined;
        let confirmationOrderId: string | undefined;

        try {
          switch (input.template) {
            case "contact": {
              to = INTERNAL_RECIPIENT;
              replyTo = sanitizeHeader(input.email);
              subject = sanitizeHeader(`[PHP Contact] ${input.subject || "New Enquiry"} — from ${input.name}`);
              html = buildContactFormEmail({
                senderName: input.name,
                senderEmail: input.email,
                subject: input.subject || "Contact Form Enquiry",
                message: input.message,
              });
              break;
            }
            case "protocol-library": {
              // Verify the discount code exists and is active in Firestore
              // before sending PH Labs-branded mail. Without this, anyone
              // could deliver an apparently-legitimate offer with an
              // arbitrary fake code to any address.
              const upper = input.discountCode.toUpperCase();
              const coupon = await findDocByFieldAdmin("coupons", "code", upper);
              // An unknown, inactive or expired code answers exactly like a
              // sent offer, so this public endpoint cannot be used to find out
              // which discount codes are live.
              if (!coupon || coupon.isActive !== true) {
                return json({ ok: true });
              }
              const expiry = coupon.expiryDate;
              if (typeof expiry === "string" && new Date(expiry) < new Date()) {
                return json({ ok: true });
              }
              // Recipient must have just signed up via the protocol-library
              // form, and each address receives this offer at most once —
              // stops the endpoint being used to email arbitrary inboxes.
              const recipient = input.email.toLowerCase();
              // The caller must hold the private reference of its own fresh
              // sign-up. The list is never searched by address, so this
              // endpoint cannot be pointed at a subscriber someone else chose.
              // Every outcome below answers the same way.
              if (!input.subscriberId) {
                return json({ ok: true });
              }
              const subscriber = await getDocAdmin("emailSubscribers", input.subscriberId);
              if (
                !subscriber ||
                subscriber.source !== "homepage_protocol_library" ||
                String(subscriber.email ?? "").toLowerCase() !== recipient
              ) {
                return json({ ok: true });
              }
              // Only a fresh sign-up (last 15 min) may trigger the offer, so an
              // old subscriber address can't be targeted by third parties.
              const subTs = Date.parse(String(subscriber.timestamp ?? ""));
              if (!Number.isFinite(subTs) || Date.now() - subTs > 15 * 60_000 || subTs > Date.now() + 60_000) {
                return json({ ok: true });
              }
              const alreadySent = await findDocByFieldAdmin("mail", "protocolRecipient", recipient);
              if (alreadySent) {
                return json({ ok: true });
              }
              // Double opt-in: the first email only asks the recipient to
              // confirm. The library + discount code are sent from
              // /api/public/protocol-confirm after they click the link, so a
              // third party can never deliver the offer to someone else's inbox.
              const token = (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
              await addDocAdmin("protocolConfirmations", {
                email: input.email,
                discountCode: upper,
                pdfUrl: input.pdfUrl,
                createdAt: new Date(),
                used: false,
              }, token);
              protocolRecipient = recipient;
              to = input.email;
              subject = "Confirm your email — PH Labs";
              const link = `https://phlabs.co.uk/api/public/protocol-confirm?t=${token}`;
              html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a">
<h2 style="margin:0 0 12px">Please confirm your email</h2>
<p>Someone asked for the PH Labs Research Protocol Library to be sent to this address. If it was you, confirm below and we'll email the download link.</p>
<p style="margin:24px 0"><a href="${link}" style="background:#10b981;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Confirm email</a></p>
<p style="font-size:13px;color:#475569">If you didn't request this, ignore this email — nothing else will be sent.</p>
<p style="font-size:12px;color:#64748b">For Research Use Only. Not for Human Consumption.</p>
</div>`;
              break;
            }
            case "order-confirmation": {
              // Verify the order actually exists in Firestore and that the
              // recipient email matches the order's customer email. Without
              // this anyone could POST arbitrary data and have a PH Labs
              // branded invoice delivered to any inbox.
              // Missing order and wrong email return the SAME response so
              // callers cannot probe which order references exist.
              const invoiceLimited = await enforceRateLimit(request, "send-mail:order-confirmation", {
                limit: 5,
                windowMs: 60_000,
                retryAfterSec: 60,
              });
              if (invoiceLimited) return invoiceLimited;
              const order = await getDocAdmin("orders", input.orderId);
              // The caller must prove they placed the order (owner session or
              // the order's private token) — same guard as payment start. A
              // failed proof answers exactly like a missing order.
              let callerUid: string | null = null;
              if (input.idToken) {
                try {
                  // Live check: a deactivated or signed-out account is not the owner.
                  const { verifyLiveFirebaseIdToken } = await import("@/lib/server/firebase-auth-admin");
                  callerUid = (await verifyLiveFirebaseIdToken(input.idToken)).uid;
                } catch {
                  callerUid = null;
                }
              }
              const { callerOwnsOrder } = await import("@/lib/server/order-token.server");
              if (!(await callerOwnsOrder(order, { uid: callerUid, token: input.paymentToken ?? null }))) {
                return json({ error: "order_not_verified" }, 403);
              }
              const orderEmail = !order
                ? null
                : typeof order.email === "string"
                  ? order.email
                  : typeof (order.customer as { email?: string } | undefined)
                        ?.email === "string"
                    ? (order.customer as { email: string }).email
                    : null;
              if (
                !order ||
                !orderEmail ||
                orderEmail.toLowerCase() !== input.email.toLowerCase()
              ) {
                return json({ error: "order_not_verified" }, 403);
              }
              // Public resend is one-shot per order and only for fresh orders
              // (24 h), so a known order id + email can't be used to flood the
              // customer's inbox. Admin resends use a separate, authenticated path.
              const createdTs = Date.parse(String(order.createdAt ?? ""));
              if (Number.isFinite(createdTs) && Date.now() - createdTs > 24 * 3600_000) {
                return json({ error: "order_too_old" }, 403);
              }
              const alreadyConfirmed = await findDocByFieldAdmin("mail", "confirmationOrderId", input.orderId);
              if (alreadyConfirmed) {
                return json({ ok: true, deduped: true });
              }
              confirmationOrderId = input.orderId;

              // Pull ALL financial / item / address data from the trusted
              // Firestore order document — never from the client body.
              const customer = (order.customer as Record<string, unknown> | undefined) ?? {};
              const items = Array.isArray(order.items)
                ? (order.items as Array<Record<string, unknown>>).map((it) => ({
                    name: String(it.productName ?? it.name ?? ""),
                    variantName:
                      typeof it.variantName === "string" ? it.variantName : undefined,
                    quantity: Number(it.quantity ?? 0),
                    priceNum: Number(it.price ?? 0),
                  }))
                : [];
              const subtotal = Number(order.subtotal ?? 0);
              const shipping = Number(order.shippingCost ?? 0);
              const discount = Number(order.discount ?? 0);
              const total = Number(order.totalAmount ?? order.total ?? 0);
              const shippingLabel = typeof order.shippingLabel === "string" ? order.shippingLabel : undefined;
              // Build delivery message from authoritative server-stamped fields.
              // UK orders get a specific dated window in Europe/London. Non-UK
              // orders (Germany, Ireland, "Other", …) get a generic
              // international message — a UK-timezone date would be
              // misleading once customs / international carriers are involved.
              const shopperCountry = typeof (customer as { country?: unknown }).country === 'string'
                ? ((customer as { country: string }).country)
                : '';
              const isUkOrder = shopperCountry === 'United Kingdom';
              let deliveryMessage: string | undefined;
              const fmtDate = (k: string) => {
                const [y, m, d] = k.split("-").map(Number);
                if (!y || !m || !d) return k;
                return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long" }).format(new Date(Date.UTC(y, m - 1, d, 12)));
              };
              if (order.shippingMethod === "next_day_12" && typeof order.expectedDeliveryDate === "string" && isUkOrder) {
                deliveryMessage = `Your order qualifies for <strong>Next Day delivery by 12 PM</strong>. Expected delivery: <strong>${fmtDate(order.expectedDeliveryDate)}</strong> before 12:00 PM.`;
              } else if (order.shippingMethod === "special_1pm" && typeof order.expectedDeliveryDate === "string" && isUkOrder) {
                deliveryMessage = `Your order ships via <strong>Royal Mail Special Delivery Guaranteed by 1pm</strong>. Expected delivery: <strong>${fmtDate(order.expectedDeliveryDate)}</strong> before 1:00 PM.`;
              } else if (isUkOrder && typeof order.expectedDeliveryFrom === "string" && typeof order.expectedDeliveryTo === "string") {
                deliveryMessage = `Your order will be dispatched within 1–3 business days. Expected delivery: <strong>${fmtDate(order.expectedDeliveryFrom)} – ${fmtDate(order.expectedDeliveryTo)}</strong>.`;
              } else if (!isUkOrder) {
                const destination = shopperCountry ? ` to <strong>${shopperCountry}</strong>` : '';
                deliveryMessage = `Your order will be dispatched from the UK within 1–3 business days. International delivery${destination} typically takes 5–10 business days after dispatch, depending on customs clearance in your country. Local public holidays may extend this window.`;
              }

              // Bank-transfer details: fetch from the trusted
              // settings/siteSettings Firestore doc (managed in
              // Admin → Site Settings → Bank Transfer). NEVER trust client input.
              const paymentMethod =
                order.paymentMethod === "card" || order.paymentMethod === "bank_transfer"
                  ? (order.paymentMethod as "card" | "bank_transfer")
                  : undefined;

              let bankName: string | undefined;
              let bankSortCode: string | undefined;
              let bankAccountNumber: string | undefined;
              let bankIBAN: string | undefined;
              let bankInstructions: string | undefined;

              if (paymentMethod === "bank_transfer") {
                // Primary: settings/siteSettings (admin panel writes here).
                // Fallback: settings/bankTransfer (legacy doc, kept for back-compat).
                const site = await getDocAdmin("settings", "siteSettings");
                const legacy = await getDocAdmin("settings", "bankTransfer");
                const pick = (a: unknown, b: unknown) =>
                  typeof a === "string" && a.trim() ? a
                  : typeof b === "string" && b.trim() ? b
                  : undefined;
                bankName = pick(site?.bankTransferName, legacy?.bankName);
                bankSortCode = pick(site?.bankTransferSortCode, legacy?.sortCode);
                bankAccountNumber = pick(site?.bankTransferAccountNumber, legacy?.accountNumber);
                bankIBAN = pick(site?.bankTransferIBAN, legacy?.iban);
                bankInstructions = pick(site?.bankTransferInstructions, legacy?.instructions);
              }

              to = input.email;
              subject = `Order Confirmed — ${input.orderId} | PH Labs`;
              html = buildProfessionalInvoiceEmail({
                orderId: input.orderId,
                firstName: String(customer.firstName ?? ""),
                items,
                subtotal,
                shipping,
                discount,
                total,
                address: typeof customer.address === "string" ? customer.address : undefined,
                city: typeof customer.city === "string" ? customer.city : undefined,
                postcode: typeof customer.postcode === "string" ? customer.postcode : undefined,
                country: typeof customer.country === "string" ? customer.country : undefined,
                paymentMethod,
                bankTransferRef:
                  typeof order.bankTransferReference === "string"
                    ? order.bankTransferReference
                    : undefined,
                bankName,
                bankSortCode,
                bankAccountNumber,
                bankIBAN,
                bankInstructions,
                shippingLabel,
                deliveryMessage,
              });
              break;
            }

          }

          await addDocAdmin("mail", {
            to,
            ...(replyTo ? { replyTo } : {}),
            ...(protocolRecipient ? { protocolRecipient } : {}),
            ...(confirmationOrderId ? { confirmationOrderId } : {}),
            message: { subject, html },
            createdAt: new Date(),
            source: `public:${input.template}`,
            ip,
          });

          return json({ ok: true });
        } catch (err) {
          console.error("[api/public/send-mail] failed", err);
          return json({ error: "send_failed" }, 500);
        }
      },
      OPTIONS: async ({ request }) => {
        const origin = request.headers.get("origin");
        if (!isAllowedOrigin(origin)) {
          return new Response(null, { status: 403 });
        }
        return new Response(null, {
          status: 204,
          headers: corsHeaders(origin),
        });
      },

    },
  },
});
