import { createFileRoute } from "@tanstack/react-router";
import { merchantItemId } from '@/lib/merchant-item-id';
import { useEffect, useRef, useState } from "react";
import { Loader, CheckCircle2, AlertCircle, XCircle, RefreshCw, LifeBuoy } from "lucide-react";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { trackPurchase, hasMarketingConsent, type GaItem } from "@/lib/analytics";
import { trackBingPurchase } from "@/lib/bing-uet";

/**
 * Fire GA4 `purchase` event exactly once per order. Reads the order doc
 * (preferring snapshot data if provided) and converts items → GaItem[].
 * Idempotency: localStorage flag `php_ga_purchase_<orderId>` prevents
 * duplicate events on refresh or when both the snapshot and the polling
 * path resolve simultaneously.
 */
async function fireGaPurchaseOnce(
  orderId: string,
  snapData?: Record<string, unknown>,
  apiTracking?: Record<string, unknown>,
) {
  if (!orderId || typeof window === "undefined") return;
  const key = `php_ga_purchase_${orderId}`;
  try { if (localStorage.getItem(key) === "1") return; } catch { /* ignore */ }
  try {
    // Priority: owner-verified payload from /api/payments/status (works for
    // GUESTS — Firestore RLS denies them the order doc, which used to make
    // the purchase event silently never fire), then the onSnapshot data,
    // then a direct Firestore read (authed users only).
    let data = apiTracking ?? snapData;
    if (!data) {
      const snap = await getDoc(doc(db, "orders", orderId));
      if (!snap.exists()) return;
      data = snap.data() as Record<string, unknown>;
    }
    const totalRaw = (data.total ?? data.totalPrice ?? data.amount ?? 0) as number | string;
    const value = typeof totalRaw === "string" ? parseFloat(totalRaw) : Number(totalRaw);
    const taxRaw = (data.vatAmount ?? data.tax ?? 0) as number | string;
    const tax = typeof taxRaw === "string" ? parseFloat(taxRaw) : Number(taxRaw);
    const shipRaw = (data.shippingCost ?? data.shippingTotal ?? data.shipping ?? 0) as number | string;
    const shipping = typeof shipRaw === "number" ? shipRaw : (typeof shipRaw === "string" ? parseFloat(shipRaw) : 0);
    const rawItems = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
    const items: GaItem[] = rawItems.map((it) => ({
      item_id: merchantItemId(it.id ?? it.productId ?? it.sku ?? it.slug ?? ""),
      item_name: String(it.name ?? it.title ?? "Item"),
      item_variant: it.variantName ? String(it.variantName) : (it.variant ? String(it.variant) : undefined),
      price: Number(it.priceNum ?? it.price ?? 0), // inc-VAT per unit (UK B2C)
      quantity: Number(it.quantity ?? 1),
      currency: "GBP",
    }));
    const ship = (data.shippingAddress ?? data.shipping_address ?? {}) as Record<string, unknown>;
    const customerObj = (data.customer ?? {}) as Record<string, unknown>;
    const userData = {
      email: String(data.email ?? data.customerEmail ?? customerObj.email ?? ship.email ?? "") || undefined,
      phone: String(data.phone ?? ship.phone ?? "") || undefined,
      firstName: String(ship.firstName ?? ship.first_name ?? "") || undefined,
      lastName: String(ship.lastName ?? ship.last_name ?? "") || undefined,
      country: String(ship.country ?? ship.countryCode ?? "GB") || undefined,
      postalCode: String(ship.postalCode ?? ship.postcode ?? ship.zip ?? "") || undefined,
    };
    const fired = await trackPurchase(orderId, Number.isFinite(value) ? value : 0, items, {
      tax: Number.isFinite(tax) ? tax : 0,
      shipping: Number.isFinite(shipping) ? shipping : 0,
      userData,
    });
    trackBingPurchase(orderId);
    // Only latch the idempotency flag / ack the server when the event really
    // reached the tag. Marking a dropped event as fired used to disable BOTH
    // the client retry and the Measurement Protocol backfill for that order.
    if (!fired) return;
    try { localStorage.setItem(key, "1"); } catch { /* ignore */ }
    // Ack to the server so the Measurement Protocol backfill (reconcile
    // cron, +2h) skips this order. Covers the onSnapshot path where the
    // status endpoint never delivered a tracking payload. Fire-and-forget.
    try {
      const idToken = auth.currentUser
        ? await auth.currentUser.getIdToken().catch(() => null)
        : null;
      let paymentToken: string | null = null;
      try { paymentToken = localStorage.getItem(`php_pt_${orderId}`); } catch { /* ignore */ }
      if (idToken || paymentToken) {
        // adsFired tells the server whether the Google Ads conversion could
        // really leave the browser (marketing consent granted). Without
        // consent the gtag event is only queued locally and never reaches
        // Google, so the order must stay eligible for the offline gclid
        // CSV import — the server then withholds the dedup marker.
        const adsFired = hasMarketingConsent();
        void fetch(`/api/payments/status`, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ orderId, idToken, paymentToken, purchaseFired: true, adsFired }),
          cache: "no-store",
        });
      }
    } catch { /* ignore */ }

  } catch { /* ignore — analytics must never break the success page */ }
}

/**
 * auth.authStateReady() can hang indefinitely after a bank-HPP redirect
 * (Safari ITP / webview cookie restore). Never await it bare — race it
 * against a 2.5s timeout so status polling always proceeds (the status
 * API also works with just the paymentToken for guests).
 */
async function authReadyFast(): Promise<void> {
  try {
    await Promise.race([
      auth.authStateReady(),
      new Promise<void>((resolve) => setTimeout(resolve, 2500)),
    ]);
  } catch { /* ignore */ }
}

export const Route = createFileRoute("/checkout/success")({
  head: () => ({
    meta: [
      { title: "Order Confirmed — PH Labs" },
      { name: "description", content: "Your research peptide order with PH Labs UK has been received and is being processed." },
      { property: "og:title", content: "Order Confirmed — PH Labs" },
      { property: "og:description", content: "Your research peptide order with PH Labs UK has been received and is being processed." },
      { property: "og:url", content: "https://phlabs.co.uk/checkout/success" },
      { name: "robots", content: "noindex, nofollow, noarchive" },
      // NOTE: the old `<meta http-equiv="refresh" content="10">` dead-JS
      // fallback was removed — on slow mobile connections React needed
      // longer than 10s to hydrate, so the page reloaded mid-hydration in
      // an endless loop (React #418 + MOUNT_TIMEOUT_UNMOUNTED on
      // /checkout/success). The guarded script below replaces it: it waits
      // 25s and reloads at most twice, and React cancels it on mount.
    ],
    scripts: [
      {
        children:
          "(function(){try{var K='php_boot_reload_success';var n=0;try{n=parseInt(sessionStorage.getItem(K)||'0',10)||0;}catch(e){}" +
          "if(n>=2)return;var t=setTimeout(function(){try{sessionStorage.setItem(K,String(n+1));}catch(e){}location.reload();},25000);" +
          "window.__phlCancelBootReload=function(){try{clearTimeout(t);sessionStorage.removeItem(K);}catch(e){}};}catch(e){}})();",
      },
    ],
    links: [{ rel: "canonical", href: "https://phlabs.co.uk/checkout/success" }],
  }),

  component: CheckoutSuccessPage,
});

type Phase = "checking" | "paid" | "pending" | "cancelled" | "notpaid" | "error";

// Escalation tiers shown while the order stays non-terminal:
//   pending  → standard "we're confirming" copy (after 8s soft deadline)
//   waiting  → "your bank is taking longer than usual" + manual refresh (after 60s)
//   support  → "if payment was deducted, contact support" + order id (after 5min)
//   alert    → "your payment may have been processed, check your bank" (after 10min)
type Escalation = "none" | "waiting" | "support" | "alert";

function CheckoutSuccessPage() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [escalation, setEscalation] = useState<Escalation>("none");
  const [orderId, setOrderId] = useState("");
  const [error, setError] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [currency, setCurrency] = useState<string>("GBP");
  const [refreshing, setRefreshing] = useState(false);
  const stopRef = useRef(false);
  const phaseRef = useRef<Phase>("checking");
  const startedAtRef = useRef<number>(Date.now());
  const setPhaseSafe = (p: Phase) => { phaseRef.current = p; setPhase(p); };
  // Echoed by /api/payments/status when the caller owns the order.
  const captureAmount = (data: unknown) => {
    const d = (data ?? {}) as { amount?: unknown; currency?: unknown };
    const n = typeof d.amount === "string" ? parseFloat(d.amount) : Number(d.amount);
    if (Number.isFinite(n) && n > 0) setAmount(n);
    if (typeof d.currency === "string" && d.currency) setCurrency(d.currency.toUpperCase());
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oid = params.get("order_id") || params.get("orderId") || "";
    setOrderId(oid);
    if (!oid) {
      setPhaseSafe("error");
      setError("Missing order reference.");
      return;
    }

    // Cross-browser return: the bank app frequently reopens the shop in
    // the device DEFAULT browser, where the guest paymentToken (kept in
    // the original browser's localStorage) doesn't exist — the page then
    // couldn't verify the payment and looked "failed" even when the money
    // arrived. The Wallid return URLs therefore carry the token as `pt`;
    // persist it so the existing polling works, then scrub it from the
    // address bar/history.
    const urlToken = params.get("pt");
    if (urlToken) {
      try { localStorage.setItem(`php_pt_${oid}`, urlToken); } catch { /* ignore */ }
      window.history.replaceState(null, "", `/checkout/success?order_id=${encodeURIComponent(oid)}`);
    }

    startedAtRef.current = Date.now();

    // Soft deadline (8s): flip spinner → "Still processing" with a clear
    // exit (View my orders). Hard deadline (90s): stop polling entirely so
    // we never sit on a spinning loader if the Wallid webhook never lands
    // or the status API keeps erroring.
    const softDeadline = Date.now() + 8_000;
    const hardDeadline = Date.now() + 90_000;
    let attempt = 0;
    let consecutiveErrors = 0;
    // Card provider reports PENDING both for "left without paying" and for
    // the short window before a real charge is registered. Only show
    // "not completed" after a grace period + repeated PENDING answers, and
    // keep polling so a late confirmation still flips the page to "paid".
    const notPaidGraceUntil = Date.now() + 30_000;
    let consecutiveNotCompleted = 0;

    // Real-time Firestore listener (Item 1): for authed users only, since
    // orders RLS requires `resource.data.userId == request.auth.uid`. If
    // the webhook lands first while the user is on the page, this fires
    // immediately — no polling lag.
    let unsubSnap: (() => void) | null = null;
    const attachSnapshot = async () => {
      await authReadyFast();
      if (stopRef.current || !auth.currentUser) return;
      try {
        unsubSnap = onSnapshot(
          doc(db, "orders", oid),
          (snap) => {
            if (stopRef.current || !snap.exists()) return;
            const s = String((snap.data() as { status?: unknown }).status ?? "").toLowerCase();
            const d = snap.data() as Record<string, unknown>;
            // "processing" is an admin fulfilment state, NOT payment
            // evidence — only treat it as paid when the doc carries
            // payment evidence (paidAt set by a real settle path).
            const paidEvidence =
              typeof d.paidAt !== "undefined" && d.paidAt !== null;
            if (
              s === "paid" || s === "shipped" || s === "delivered" ||
              (s === "processing" && paidEvidence)
            ) {
              setPhaseSafe("paid");
              void fireGaPurchaseOnce(oid, snap.data() as Record<string, unknown>);
              try {
                localStorage.removeItem("php_cart");
                localStorage.removeItem("php_pending_order");
                localStorage.removeItem(`php_pt_${oid}`);
                window.dispatchEvent(new StorageEvent("storage", { key: "php_cart" }));
              } catch { /* ignore */ }
              stopRef.current = true;
            } else if (s === "failed" || s === "expired") {
              setPhaseSafe("error");
              setError("Your bank did not complete the payment. No money was taken.");
              stopRef.current = true;
            } else if (s === "cancelled") {
              setPhaseSafe("cancelled");
              stopRef.current = true;
            } else if (s === "needs_review") {
              // Surface support escalation immediately on needs_review.
              setEscalation("support");
            }
          },
          () => { /* permission denied / offline — polling continues */ },
        );
      } catch { /* ignore */ }
    };
    void attachSnapshot();

    // Independent soft-deadline: flip spinner → "Still processing" (with
    // exit buttons) after 8s even if the poll loop is stalled (e.g. hung
    // auth restore). Previously this flip only happened inside tick(), so
    // a hung await left users on a spinner forever.
    const softTimer = setTimeout(() => {
      if (stopRef.current) return;
      if (phaseRef.current === "checking") setPhaseSafe("pending");
    }, 8_000);

    // Escalation timers — independent of polling so they always fire.
    const waitingTimer = setTimeout(() => {
      if (stopRef.current) return;
      if (phaseRef.current !== "paid") setEscalation((cur) => (cur === "none" ? "waiting" : cur));
    }, 60_000);
    const supportTimer = setTimeout(() => {
      if (stopRef.current) return;
      if (phaseRef.current !== "paid") setEscalation((cur) => (cur === "alert" ? cur : "support"));
    }, 5 * 60_000);
    const alertTimer = setTimeout(() => {
      if (stopRef.current) return;
      if (phaseRef.current !== "paid") setEscalation("alert");
    }, 10 * 60_000);

    const tick = async () => {
      if (stopRef.current) return;
      attempt += 1;
      try {
        await authReadyFast();
        const idToken = auth.currentUser
          ? await auth.currentUser.getIdToken().catch(() => null)
          : null;
        let paymentToken: string | null = null;
        try { paymentToken = localStorage.getItem(`php_pt_${oid}`); } catch { /* ignore */ }

        // /api/payments/status already polls Wallid AND atomically transitions
        // the Firestore order on a terminal remote status — this *is* our
        // fallback poll (Item 3). The very first tick (attempt=1) acts as the
        // one-time on-load reconcile call.
        // Per-request 10s cap: a hung request must not stall the poll loop
        // (the soft/hard deadlines already bound the spinner itself).
        const pollAc = new AbortController();
        const pollAbort = setTimeout(() => pollAc.abort(), 10_000);
        const res = await fetch(`/api/payments/status`, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ orderId: oid, idToken, paymentToken }),
          cache: "no-store",
          signal: pollAc.signal,
        }).finally(() => clearTimeout(pollAbort));
        const data = await res.json().catch(() => ({} as Record<string, unknown>));

        if (!res.ok) {
          consecutiveErrors += 1;
        } else {
          consecutiveErrors = 0;
          captureAmount(data);
          const status = String((data as { status?: unknown }).status || "").toUpperCase();
          if (status === "SUCCESS" || status === "PAID" || status === "COMPLETED") {
            setPhaseSafe("paid");
            void fireGaPurchaseOnce(
              oid,
              undefined,
              (data as { tracking?: Record<string, unknown> }).tracking,
            );
            try {
              localStorage.removeItem("php_cart");
              localStorage.removeItem("php_pending_order");
              localStorage.removeItem(`php_pt_${oid}`);
              window.dispatchEvent(new StorageEvent("storage", { key: "php_cart" }));
            } catch { /* ignore */ }
            return; // terminal — stop polling
          }
          if (status === "CANCELLED" || status === "CANCELED") {
            setPhaseSafe("cancelled");
            return; // terminal — stop polling
          }
          if (status === "NOT_COMPLETED") {
            consecutiveNotCompleted += 1;
            if (Date.now() > notPaidGraceUntil && consecutiveNotCompleted >= 3) {
              setPhaseSafe("notpaid");
            }
            // Non-terminal: keep polling until hard deadline.
          } else {
            consecutiveNotCompleted = 0;
          }
          if (status === "FAILED" || status === "DECLINED" || status === "EXPIRED") {
            setPhaseSafe("error");
            setError("Your bank did not complete the payment. No money was taken.");
            return; // terminal — stop polling
          }
        }

        // Non-terminal: surface "Still processing" once the soft deadline
        // hits OR after 3 consecutive errors so the user is never stuck on
        // a spinner with no way out.
        if (phaseRef.current === "checking" && (Date.now() > softDeadline || consecutiveErrors >= 3)) {
          setPhaseSafe("pending");
        }
      } catch {
        consecutiveErrors += 1;
        if (phaseRef.current === "checking" && (Date.now() > softDeadline || consecutiveErrors >= 3)) {
          setPhaseSafe("pending");
        }
      }

      // Hard stop after 90s — don't poll forever. After that we rely on the
      // onSnapshot listener (for authed users) and the manual Refresh button.
      if (Date.now() > hardDeadline) {
        if (phaseRef.current === "checking") setPhaseSafe("pending");
        return;
      }

      // Backoff capped at 10s: 2.5, 2.5, 3, 4, 5 … 10s
      const delay = Math.min(10_000, 2_500 + Math.max(0, attempt - 2) * 1_000);
      setTimeout(tick, delay);
    };
    tick();
    return () => {
      stopRef.current = true;
      clearTimeout(softTimer);
      clearTimeout(waitingTimer);
      clearTimeout(supportTimer);
      clearTimeout(alertTimer);
      if (unsubSnap) try { unsubSnap(); } catch { /* ignore */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function manualRefresh() {
    if (!orderId || refreshing) return;
    setRefreshing(true);
    // Hard 15s cap so the "Checking…" spinner can never spin forever if the
    // status request (or auth restore) hangs on a flaky mobile connection.
    const ac = new AbortController();
    const abortTimer = setTimeout(() => ac.abort(), 15_000);
    try {
      await authReadyFast();
      const idToken = auth.currentUser
        ? await auth.currentUser.getIdToken().catch(() => null)
        : null;
      let paymentToken: string | null = null;
      try { paymentToken = localStorage.getItem(`php_pt_${orderId}`); } catch { /* ignore */ }
      const res = await fetch(`/api/payments/status`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ orderId, idToken, paymentToken }),
        cache: "no-store",
        signal: ac.signal,
      });
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (res.ok) {
        const status = String((data as { status?: unknown }).status || "").toUpperCase();
        captureAmount(data);
        if (status === "SUCCESS" || status === "PAID" || status === "COMPLETED") {
          setPhaseSafe("paid");
          void fireGaPurchaseOnce(
            orderId,
            undefined,
            (data as { tracking?: Record<string, unknown> }).tracking,
          );
        } else if (status === "CANCELLED" || status === "CANCELED") {
          setPhaseSafe("cancelled");
        } else if (status === "NOT_COMPLETED") {
          setPhaseSafe("notpaid");
        } else if (status === "FAILED" || status === "DECLINED" || status === "EXPIRED") {
          setPhaseSafe("error");
          setError("Your bank did not complete the payment. No money was taken.");
        }
      }
    } catch { /* aborted or offline — keep current phase, spinner stops */ } finally {
      clearTimeout(abortTimer);
      setRefreshing(false);
    }
  }

  // React is alive — cancel the dead-JS boot-reload fallback (and any
  // legacy meta refresh still present in cached HTML).
  useEffect(() => {
    try {
      (window as unknown as { __phlCancelBootReload?: () => void }).__phlCancelBootReload?.();
    } catch { /* ignore */ }
    document.querySelectorAll('meta[http-equiv="refresh"]').forEach((m) => m.remove());
  }, []);


  // Inline critical styles mirror the Tailwind classes so the page stays
  // centered/readable even when the CSS bundle 404s (stale-asset webview).
  return (
    <main
      className="min-h-screen flex items-center justify-center px-4 py-12 bg-slate-950"
      style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "3rem 1rem", background: "var(--sf-bg, #020617)", fontFamily: "system-ui, -apple-system, sans-serif" }}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center"
        style={{ width: "100%", maxWidth: "28rem", borderRadius: "1rem", border: "1px solid var(--sf-line, #1e293b)", background: "var(--sf-card, #0f172a)", padding: "2rem", textAlign: "center", color: "var(--sf-text, #fff)" }}
      >
        {phase === "checking" && (
          <>
            <Loader className="w-10 h-10 mx-auto text-emerald-500 animate-spin" />
            <h1 className="mt-4 text-xl font-bold text-white">Confirming your payment…</h1>
            <p className="mt-2 text-sm text-slate-300">We're waiting for your bank to confirm.</p>
            <a href="/" className="mt-6 inline-block text-xs text-slate-400 underline hover:text-slate-200">Back to shop</a>
          </>
        )}
        {phase === "paid" && (
          <>
            <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-500" />
            <h1 className="mt-4 text-2xl font-bold text-white">Payment successful</h1>
            <p className="mt-2 text-sm text-slate-300">
              Thank you. Order <span className="font-mono text-emerald-400">{orderId}</span> is confirmed and a receipt is on its way to your email.
            </p>
            <div className="mt-4 rounded-lg bg-slate-800 px-3 py-2 text-xs text-slate-300">
              {amount !== null && (
                <div>
                  Amount paid:{" "}
                  <span className="font-semibold text-white">
                    {currency === "GBP" || !currency ? "£" : `${currency} `}
                    {amount.toFixed(2)}
                  </span>
                </div>
              )}
              <div className={amount !== null ? "mt-1" : ""}>
                Transaction ID: <span className="font-mono text-emerald-400 select-all">{orderId}</span>
              </div>
            </div>
            <a href="/account" className="mt-6 inline-block rounded-lg bg-emerald-500 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-400">Continue</a>
          </>
        )}
        {phase === "pending" && (
          <>
            <CheckCircle2 className="w-10 h-10 mx-auto text-amber-400" />
            <h1 className="mt-4 text-xl font-bold text-white">
              {escalation === "alert"
                ? "Still no confirmation from your bank"
                : "Confirming your payment with your bank…"}
            </h1>

            {escalation === "none" && (
              <p className="mt-2 text-sm text-slate-300">
                We haven't received the final confirmation yet — no money is confirmed as taken. You can safely close this page; we'll email you as soon as it lands. Order <span className="font-mono text-emerald-400">{orderId}</span>.
              </p>
            )}

            {escalation === "waiting" && (
              <>
                <p className="mt-2 text-sm text-slate-300">
                  We're still confirming your payment. Your bank is taking longer than usual. Order <span className="font-mono text-emerald-400">{orderId}</span>.
                </p>
                <button
                  type="button"
                  onClick={() => void manualRefresh()}
                  disabled={refreshing}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-600 px-4 py-2 text-sm text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
                  {refreshing ? "Checking…" : "Refresh status"}
                </button>
              </>
            )}

            {escalation === "support" && (
              <>
                <p className="mt-2 text-sm text-slate-300">
                  If payment was deducted from your account, contact support and quote your order ID. We'll reconcile it for you.
                </p>
                <div className="mt-3 rounded-lg bg-slate-800 px-3 py-2 text-xs text-slate-300">
                  Order ID: <span className="font-mono text-emerald-400 select-all">{orderId}</span>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void manualRefresh()}
                    disabled={refreshing}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-600 px-4 py-2 text-sm text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
                    {refreshing ? "Checking…" : "Refresh status"}
                  </button>
                  <a
                    href={`/contact?subject=${encodeURIComponent(`Stuck payment — order ${orderId}`)}`}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-400"
                  >
                    <LifeBuoy className="w-4 h-4" />
                    Contact support
                  </a>
                </div>
              </>
            )}

            {escalation === "alert" && (
              <>
                <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-left text-sm text-amber-100">
                  Your payment <span className="font-semibold">may have been processed</span>. Please check your bank statement before paying again. We're still waiting on the bank's confirmation on our side.
                </div>
                <div className="mt-3 rounded-lg bg-slate-800 px-3 py-2 text-xs text-slate-300">
                  Order ID: <span className="font-mono text-emerald-400 select-all">{orderId}</span>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void manualRefresh()}
                    disabled={refreshing}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-600 px-4 py-2 text-sm text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
                    {refreshing ? "Checking…" : "Refresh status"}
                  </button>
                  <a
                    href={`/contact?subject=${encodeURIComponent(`Stuck payment — order ${orderId}`)}`}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-400"
                  >
                    <LifeBuoy className="w-4 h-4" />
                    Contact support
                  </a>
                </div>
              </>
            )}

            <a href="/account" className="mt-6 inline-block text-xs text-slate-400 underline hover:text-slate-200">View my orders</a>
          </>
        )}
        {phase === "cancelled" && (
          <>
            <AlertCircle className="w-10 h-10 mx-auto text-amber-400" />
            <h1 className="mt-4 text-xl font-bold text-white">Payment cancelled</h1>
            <p className="mt-2 text-sm text-slate-300">
              You cancelled the payment. No money was charged.
            </p>
            {orderId && (
              <p className="mt-2 text-[11px] text-slate-500">
                Reference for support: <span className="font-mono text-slate-400">{orderId}</span>
              </p>
            )}
            <a href="/checkout" className="mt-6 inline-block rounded-lg bg-emerald-500 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-400">Try again</a>
            <a href="/" className="mt-3 inline-block text-xs text-slate-400 underline hover:text-slate-200">Back to shop</a>
          </>
        )}
        {phase === "notpaid" && (
          <>
            <AlertCircle className="w-10 h-10 mx-auto text-amber-400" />
            <h1 className="mt-4 text-xl font-bold text-white">Payment not completed</h1>
            <p className="mt-2 text-sm text-slate-300">
              Your card payment was not completed. No money was charged.
            </p>
            {orderId && (
              <p className="mt-2 text-[11px] text-slate-500">
                Reference for support: <span className="font-mono text-slate-400">{orderId}</span>
              </p>
            )}
            <a href="/checkout" className="mt-6 inline-block rounded-lg bg-emerald-500 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-400">Try again</a>
            <a href="/" className="mt-3 inline-block text-xs text-slate-400 underline hover:text-slate-200">Back to shop</a>
          </>
        )}
        {phase === "error" && (
          <>
            <XCircle className="w-10 h-10 mx-auto text-rose-500" />
            <h1 className="mt-4 text-xl font-bold text-white">Payment failed</h1>
            <p className="mt-2 text-sm text-slate-300">{error}</p>
            <p className="mt-3 text-sm text-slate-300">
              No charge was confirmed — your cart is saved, you can try again right away.
            </p>
            {orderId && (
              <p className="mt-2 text-[11px] text-slate-500">
                Reference for support: <span className="font-mono text-slate-400">{orderId}</span>
              </p>
            )}
            <a href="/checkout" className="mt-6 inline-block rounded-lg bg-emerald-500 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-400">Try again</a>
            <a href="/" className="mt-3 inline-block text-xs text-slate-400 underline hover:text-slate-200">Back to shop</a>
          </>
        )}
      </div>
    </main>
  );
}
