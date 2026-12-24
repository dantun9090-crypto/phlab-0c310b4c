/**
 * Public login-lockout endpoint (actions: check / fail / clear).
 *
 * 2026-11-21: the lockout counter moved server-side. The old browser-side
 * implementation could never engage — firestore.rules made loginAttempts
 * reads admin-only while the login form ran anonymously, so every check
 * failed open. The browser now talks only to this route; the route owns
 * the counter via the service account (rules deny client access entirely).
 *
 * Abuse posture: "check" and "fail" are pre-auth by nature. The counter is
 * kept per email address, per network AND per browser (a private HttpOnly
 * cookie), so failures posted from elsewhere never lock the real owner out
 * and nobody else — not even on the same network — can read that browser's
 * lockout state. "clear" needs the ID token of a completed
 * sign-in for that same address, so only the owner can reset a counter.
 * Origin allowlist + per-IP rate limit + minimum failure interval + no lock
 * extension while locked keep scripted tampering expensive, and a lock can
 * never exceed COOLDOWN_MS. Firebase Auth's native throttling
 * remains the authoritative brute-force protection underneath this gate.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { getDocAdmin, updateDocAdmin } from "@/lib/server/firestore-admin";
import {
  DEVICE_COOKIE,
  deviceIdFromCookie,
  evaluate,
  lockoutKey,
  mayClearLockout,
  nextFailure,
  type LockoutDocShape,
} from "@/lib/server/login-lockout-core";

const COLLECTION = "loginAttempts";

// ---- Origin allowlist (same policy as /api/public/send-mail) ----
// Browsers without an Origin header (server-to-server, curl) pass through —
// the rate limits and the state machine's own brakes still apply.
const ALLOWED_ORIGINS = new Set<string>([
  "https://phlabs.co.uk",
  "https://www.phlabs.co.uk",
]);
function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return true;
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
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 20;

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const cur = HITS.get(ip);
  if (!cur || cur.resetAt < now) {
    HITS.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  cur.count++;
  return cur.count > RATE_MAX;
}

const Body = z.object({
  action: z.enum(["check", "fail", "clear"]),
  email: z.email().max(320),
  /** Required for "clear": proof of a completed sign-in for this address. */
  idToken: z.string().min(10).max(4096).optional(),
});

/** Short one-way tag for the caller's network and browser; neither is stored. */
async function networkTag(ip: string, deviceId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`phl-lockout:${ip}:${deviceId}`));
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

function json(body: unknown, status = 200, origin: string | null = null, setCookie?: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...corsHeaders(origin),
      ...(setCookie ? { "set-cookie": setCookie } : {}),
    },
  });
}

function newDeviceId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

function tsToMs(v: unknown): number | null {
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  if (typeof v === "number") return v;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (typeof o.seconds === "number") return o.seconds * 1000;
  }
  return null;
}

function toShape(d: Record<string, unknown> | null): LockoutDocShape | null {
  if (!d) return null;
  return {
    failures: typeof d.failures === "number" ? d.failures : 0,
    firstFailureAtMs: tsToMs(d.firstFailureAt),
    lastFailureAtMs: tsToMs(d.lastFailureAt),
    lockedUntilMs: tsToMs(d.lockedUntil),
  };
}

export const Route = createFileRoute("/api/public/login-lockout")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => {
        return new Response(null, {
          status: 204,
          headers: corsHeaders(request.headers.get("origin")),
        });
      },
      POST: async ({ request }) => {
        const origin = request.headers.get("origin");
        if (!isAllowedOrigin(origin)) {
          return json({ error: "forbidden_origin" }, 403, origin);
        }
        const ip =
          request.headers.get("cf-connecting-ip") ||
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          "unknown";
        if (rateLimited(ip)) {
          return json({ error: "rate_limited" }, 429, origin);
        }

        let raw: unknown;
        try {
          raw = await request.json();
        } catch {
          return json({ error: "invalid_json" }, 400, origin);
        }
        const parsed = Body.safeParse(raw);
        if (!parsed.success) {
          return json({ error: "invalid_body" }, 400, origin);
        }

        const { action, email, idToken } = parsed.data;
        // A browser without the cookie gets a fresh id, so it starts from an
        // empty counter and learns nothing about anyone else's.
        const knownDevice = deviceIdFromCookie(request.headers.get("cookie"));
        const deviceId = knownDevice ?? newDeviceId();
        const setCookie = knownDevice
          ? undefined
          : `${DEVICE_COOKIE}=${deviceId}; Path=/api/public/login-lockout; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict`;
        const id = lockoutKey(email, await networkTag(ip, deviceId));
        const nowMs = Date.now();

        if (action === "clear") {
          // Only a completed sign-in for this very address may reset it.
          let signedInEmail: string | null = null;
          try {
            if (idToken) {
              const { verifyFirebaseIdToken } = await import("@/lib/server/firebase-auth-admin");
              signedInEmail = (await verifyFirebaseIdToken(idToken)).email;
            }
          } catch {
            signedInEmail = null;
          }
          if (!mayClearLockout(email, signedInEmail)) {
            return json({ error: "sign_in_required" }, 401, origin, setCookie);
          }
        }

        try {
          const existing = await getDocAdmin(COLLECTION, id);
          const shape = toShape(existing);

          if (action === "check") {
            return json(evaluate(shape, nowMs), 200, origin, setCookie);
          }

          if (action === "clear") {
            if (existing) {
              await updateDocAdmin(COLLECTION, id, {
                failures: 0,
                lockedUntil: null,
                updatedAt: new Date(nowMs),
              });
            }
            return json({ locked: false, remainingMs: 0, failures: 0 }, 200, origin, setCookie);
          }

          // action === "fail"
          const { state, patch } = nextFailure(shape, nowMs);
          if (patch) {
            // security-cleanup TTLs docs by createdAt — set it on first write.
            if (!existing) patch.createdAt = new Date(nowMs);
            await updateDocAdmin(COLLECTION, id, patch);
          }
          return json(state, 200, origin, setCookie);
        } catch (err) {
          console.error("login-lockout: firestore error", err);
          return json({ error: "lockout_unavailable" }, 503, origin);
        }
      },
    },
  },
});
