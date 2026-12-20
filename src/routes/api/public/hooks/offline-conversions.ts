/**
 * Google Ads OFFLINE CONVERSION feed (click conversions / gclid import).
 *
 * URL: GET https://phlabs.co.uk/api/public/hooks/offline-conversions?key=<CRON_SECRET>
 * Alias (identical CSV): /api/public/hooks/offline-conversions.csv — required
 * by the Ads Data Manager "Set up import" flow, which validates the file
 * format from the URL extension and rejects extension-less URLs.
 *
 * Google Ads → Goals → Conversions → Uploads → Schedules fetches this URL
 * daily (source type HTTPS) and matches each `gclid` back to the original
 * ad click. This recovers conversions the browser tag could NOT record:
 * consent declined, ad-blocker, or a bank-app redirect that lost the tab.
 *
 * Which orders are exported:
 *   - paid (any post-payment status) on any payment route (see
 *     ELIGIBLE_PROVIDERS — gateway `paymentProvider`, or `paymentMethod`
 *     for manual bank transfer / Tide),
 *   - has a captured ad click id (gclid, gbraid or wbraid — the first
 *     available, in that order; see src/lib/gclid-capture.ts),
 *   - regardless of the adsClientConversionAt marker — the website tag is a
 *     Secondary action, so it never counts as Primary alongside this import.
 *   - each order once per file (dedup by order id); the "Order ID" column
 *     lets Google ignore re-uploads of the same order on later fetches.
 *   - paidAt within the last 90 days (Google's click-conversion lookback
 *     limit — older clicks can never match).
 *   - paidAt OLDER than 48 hours. Customers sometimes return to the success
 *     page hours after paying; the browser tag then fires and sets
 *     adsClientConversionAt only after the daily import already exported
 *     the order, double counting it. Waiting 48h lets that marker land
 *     first; orders whose buyer never returns are still exported after 48h.
 *
 * Auth: reuses CRON_SECRET (constant-time compare). Accepted either as the
 * `key` query param or as the HTTP Basic password (the Ads scheduled-upload
 * UI offers username/password fields; any username works).
 *
 * CSV format follows Google's "Upload conversions from clicks" template:
 *   Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency
 * Conversion Name must EXACTLY match the conversion action name in Google
 * Ads — override via ADS_IMPORT_CONVERSION_NAME if the action is renamed.
 * The default points at the IMPORT-type action "Purchase (offline import)":
 * Google rejects offline uploads into WEBSITE (tag) conversion actions
 * ("isn't set up for uploading conversions") — imports require an action
 * created via Goals → Conversions → New conversion action → Import.
 */
import { createFileRoute } from "@tanstack/react-router";
import { NO_STORE_HEADERS } from "@/lib/no-store-headers";

const CONVERSION_NAME =
  (process.env.ADS_IMPORT_CONVERSION_NAME || "").trim() || "Purchase (offline import)";
const LOOKBACK_MS = 90 * 24 * 60 * 60_000;
// Must start with a letter or digit: real click ids do, and a leading "-"
// would be read as a formula by a spreadsheet opening the export.
const CLICK_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.\-~]{9,499}$/;

/** First valid ad click id in order gclid → gbraid → wbraid, or "" if none. */
export function pickAdClickId(clickIds: unknown): string {
  if (!clickIds || typeof clickIds !== "object") return "";
  const ids = clickIds as Record<string, unknown>;
  for (const key of ["gclid", "gbraid", "wbraid"]) {
    const v = ids[key];
    if (typeof v === "string" && CLICK_ID_RE.test(v.trim())) return v.trim();
  }
  return "";
}

/** Minimum order age before export — see "Which orders are exported". */
const MIN_AGE_MS = 48 * 60 * 60_000;

const PAID_STATUSES = new Set([
  "paid",
  "processing",
  "shipped",
  "delivered",
  "completed",
]);

/** paymentProvider (gateways) or paymentMethod (manual / Tide) values that
 * may be exported. Dedup against the browser tag is handled by the
 * adsClientConversionAt marker, not by excluding a payment route. */
const ELIGIBLE_PROVIDERS = new Set([
  "wallid",
  "pay_by_bank",
  "peptidepay",
  "nowpayments",
  "bank_transfer",
  "tide",
  "wallid_manual",
  "brokkrpay",
]);

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function extractProvidedSecret(request: Request): string {
  const url = new URL(request.url);
  const key = url.searchParams.get("key");
  if (key) return key;
  // HTTP Basic: any username, password = secret.
  const auth = request.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("basic ")) {
    try {
      const decoded = atob(auth.slice(6).trim());
      const idx = decoded.indexOf(":");
      return idx >= 0 ? decoded.slice(idx + 1) : decoded;
    } catch {
      return "";
    }
  }
  return "";
}

/** Firestore admin reads may surface dates as Date, ISO string, or a raw
 * protobuf-ish {_seconds}/{seconds} object depending on the code path. */
function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
  if (typeof value === "string" || typeof value === "number") {
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d : null;
  }
  if (typeof value === "object") {
    const v = value as { _seconds?: unknown; seconds?: unknown; toDate?: unknown };
    if (typeof v.toDate === "function") {
      try {
        const d = (v.toDate as () => Date)();
        return Number.isFinite(d.getTime()) ? d : null;
      } catch { /* fall through */ }
    }
    const secs = typeof v._seconds === "number" ? v._seconds
      : typeof v.seconds === "number" ? v.seconds
      : null;
    if (secs !== null) return new Date(secs * 1000);
  }
  return null;
}

/** Google's accepted timestamp format, e.g. "08/13/2026 09:14:32 PM +0100".
 * Rendered in Europe/London with the GMT offset appended to EVERY row —
 * Google's click-conversion import rejects rows whose Conversion Time has
 * no timezone ("requires a timezone to be specified in the parameter row
 * or the date field"). The offset is computed per conversion date: +0100
 * during BST, +0000 in GMT months — a static Parameters:TimeZone row would
 * be wrong for half the year. */
function formatAdsTime(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/London",
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const londonMs = Date.parse(d.toLocaleString("en-US", { timeZone: "Europe/London" }));
  const utcMs = Date.parse(d.toLocaleString("en-US", { timeZone: "UTC" }));
  const offsetMin = Math.round((londonMs - utcMs) / 60_000);
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const offset = `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}${String(abs % 60).padStart(2, "0")}`;
  return `${get("month")}/${get("day")}/${get("year")} ${get("hour")}:${get("minute")}:${get("second")} ${get("dayPeriod")} ${offset}`;
}

export function csvCell(value: string): string {
  // Neutralise anything a spreadsheet would run as a formula.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Shared CSV builder — also used by the .csv-suffixed alias route
 * (offline-conversions[.]csv.ts) that the Ads Data Manager flow requires. */
export async function getOfflineConversionsCsv(request: Request): Promise<Response> {
  // ---- auth ---------------------------------------------------
  // Trim both sides: a stray space/newline sneaks in easily when the secret
  // is pasted from a phone into the Ads Data Manager password field.
  const expected = (process.env.CRON_SECRET || "").trim();
  const provided = extractProvidedSecret(request).trim();
  if (!expected || !constantTimeEqual(provided, expected)) {
    // 401 + WWW-Authenticate challenge (not a bare 403): Google's HTTPS
    // connector sends the Basic credentials in response to a standard auth
    // challenge; a flat 403 makes it report "Invalid credentials" without
    // ever presenting the password.
    return new Response("forbidden", {
      status: 401,
      headers: {
        ...NO_STORE_HEADERS,
        "www-authenticate": 'Basic realm="offline-conversions", charset="UTF-8"',
      },
    });
  }

  // "Order ID" (Google template column) doubles as the dedup key: Google
  // ignores a second upload with the same Order ID for the same action.
  // No "Email" column: per-customer ad-storage consent is not recorded on
  // orders, so hashed emails must not be sent.
  const rows: string[] = [
    "Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency,Order ID",
  ];
  const seenOrderIds = new Set<string>();

  try {
    const { listDocsAdmin } = await import("@/lib/server/firestore-admin");
    const since = new Date(Date.now() - LOOKBACK_MS);
    const orders = await listDocsAdmin("orders", {
      orderBy: "paidAt",
      direction: "DESCENDING",
      limit: 500,
      rangeFilter: { field: "paidAt", gte: since },
    });

    for (const order of orders) {
      if (!PAID_STATUSES.has(String(order.status ?? "").toLowerCase())) continue;
      // Provider is only written by the gateway flows; manual bank transfer /
      // Tide orders carry just `paymentMethod`. Fall back to it so those paid
      // orders are exported too — they used to be dropped entirely, losing
      // every conversion whose browser tag was blocked by consent/ad-blockers.
      const provider = String(
        (order as { paymentProvider?: unknown }).paymentProvider ||
          (order as { paymentMethod?: unknown }).paymentMethod ||
          "",
      ).toLowerCase();
      if (!ELIGIBLE_PROVIDERS.has(provider)) continue;
      // Every paid order is exported regardless of adsClientConversionAt —
      // the website tag action is Secondary, so it is not counted as Primary.
      const orderId = String(order.id || "");
      if (!orderId || seenOrderIds.has(orderId)) continue;

      const clickId = pickAdClickId((order as { adClickIds?: unknown }).adClickIds);
      if (!clickId) continue;

      const paidAt =
        toDate((order as { paidAt?: unknown }).paidAt) ??
        toDate((order as { createdAt?: unknown }).createdAt);
      if (!paidAt) continue;
      // Too fresh — give the browser tag 48h to set adsClientConversionAt.
      if (Date.now() - paidAt.getTime() < MIN_AGE_MS) continue;

      const value = Number(
        (order as { totalAmount?: unknown }).totalAmount ??
          (order as { total?: unknown }).total ??
          0,
      );
      if (!Number.isFinite(value) || value <= 0) continue;

      rows.push(
        [
          csvCell(clickId),
          csvCell(CONVERSION_NAME),
          csvCell(formatAdsTime(paidAt)),
          value.toFixed(2),
          "GBP",
          csvCell(orderId),
        ].join(","),
      );
      seenOrderIds.add(orderId);
    }
  } catch (e) {
    console.error(
      "[offline-conversions] export failed:",
      e instanceof Error ? e.message : e,
    );
    // Still return a valid (header-only) CSV so a transient Firestore
    // error doesn't fail the scheduled upload in the Ads UI — the next
    // daily fetch retries automatically.
  }

  return new Response(rows.join("\n") + "\n", {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="offline-conversions.csv"',
      ...NO_STORE_HEADERS,
    },
  });
}

export const Route = createFileRoute("/api/public/hooks/offline-conversions")({
  server: {
    handlers: {
      POST: async () =>
        new Response("Method Not Allowed", { status: 405, headers: NO_STORE_HEADERS }),
      GET: async ({ request }) => getOfflineConversionsCsv(request),
    },
  },
});
