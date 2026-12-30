import { useState, useEffect, useCallback, useRef } from 'react';
import { getSafeGatewayMessage, reportClientError } from '@/lib/error-messages';
import { useNavigate, Link } from 'react-router-dom';
import {
  User as UserIcon, Mail, Phone, MapPin,
  Lock, AlertTriangle, Check, ChevronLeft, Truck,
  Landmark, BadgeCheck, ShoppingCart, Trash2, Plus, Minus,
  CheckCircle2, ChevronRight, Tag, X, Package
} from 'lucide-react';
import {
  auth, doc, getDoc,
  db, validateCoupon,
  onAuthStateChanged, FirebaseUser, registerUser
} from '@/lib/firebase';
import type { Coupon } from '@/lib/firebase';
import { validateCartPrices } from '@/lib/cart-validation.functions';
import { computeBundleDiscount } from '@/lib/bundle-discount';
import { parseCartTransferParam } from '@/lib/legacy-host';
import { createOrder } from '@/lib/create-order.functions';
import { useCheckoutPaused } from '@/lib/checkout-pause';
import { getStoredAdClickIds } from '@/lib/gclid-capture';
import { createGatewayPaymentLink, getCheckoutPaymentOptions } from '@/lib/payment-gateways.functions';
import type { CheckoutPaymentOptions } from '@/lib/payments/types';
import { migrateStoredCart } from '@/lib/cart-migration';
import { safeImageSrc } from '@/lib/safe-image';
import { logCartEvent, safeCartWrite } from '@/lib/cart-telemetry';
import { sendPublicMail } from '@/lib/sendPublicMail';
import type { CartItem } from '@/components/Layout';
import { useFreeGiftConfig, freeGiftApplies, eligibleGifts } from '@/lib/free-gift-config';
import FreeGiftPicker from '@/components/checkout/FreeGiftPicker';
import { trackAddPaymentInfo, trackBeginCheckout, trackViewCart, renderGoogleCustomerReviewsOptIn, type GaItem } from '@/lib/analytics';
import { merchantItemId } from '@/lib/merchant-item-id';
import { logCheckoutEvent } from '@/lib/checkoutTelemetry';
import { callPreflightWithRetry } from '@/lib/checkoutPreflightRetry';
import { toast, Toaster as SonnerToaster } from 'sonner';

import PaymentMethodOptions from '@/components/PaymentMethodOptions';
import { usePeptidePayEnabled } from '@/lib/peptidepay-toggle';
import { useBrokkrPayConfig } from '@/lib/brokkrpay-fx';
import { useNowPaymentsEnabled } from '@/lib/nowpayments-toggle';
import { useTideEnabled } from '@/lib/tide-toggle';
import TidePayPanel from '@/components/TidePayPanel';

import NoCacheHead from '@/components/NoCacheHead';
import PostcodeLookup from '@/components/checkout/PostcodeLookup';



interface CheckoutForm {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  /** House number or property name — captured separately for Royal Mail labels. */
  houseNumber: string;
  address: string;
  /** Shopper confirmed the property genuinely has no number (named property). */
  addressNoHouseNumber: boolean;
  city: string;
  postcode: string;
  country: string;
  paymentMethod: '' | 'bank_transfer' | 'pay_by_bank' | 'wallid' | 'peptidepay' | 'brokkrpay' | 'nowpayments' | 'tide';
  acceptedTerms: boolean;
  ageVerified: boolean;
  createAccount: boolean;
  password: string;
  shippingMethod: 'standard' | 'next_day_12' | 'special_1pm' | '';
  customerNote: string;
}

import { checkNextDayEligibility, SHIPPING_CONFIG, formatLondonDate } from '@/lib/shipping/next-day';
import { formatShippingAddressInline, formatShippingAddressLines, shortPostcodeLabel } from '@/lib/format-address';
import { joinAddressLine, validateUkAddressLine, hasHouseNumber, HAS_HOUSE_NUMBER_OPTION_LABEL, HAS_HOUSE_NUMBER_OPTION_HINT, NO_HOUSE_NUMBER_OPTION_LABEL, NO_HOUSE_NUMBER_OPTION_HINT } from '@/lib/uk-address';
import { suggestEmailTypo } from '@/lib/email-typo';


type ShippingOptionId = 'standard' | 'next_day_12' | 'special_1pm';
interface ShippingOption { id: ShippingOptionId; label: string; desc: string; price: number; }

const SHIPPING_OPTIONS_ALL: ShippingOption[] = [
  { id: 'standard',     label: 'Standard 1–3 Day Delivery', desc: 'Dispatched within 1–3 working days', price: SHIPPING_CONFIG.standardPrice },
  { id: 'next_day_12',  label: 'Next Day by 12 PM',         desc: 'Order before 11:30 AM Mon–Fri',      price: SHIPPING_CONFIG.nextDayPrice },
  { id: 'special_1pm', label: 'Special Delivery Guaranteed by 1pm', desc: 'Royal Mail — next working day by 1 PM', price: SHIPPING_CONFIG.specialDeliveryPrice },
];

const FREE_SHIPPING_THRESHOLD = SHIPPING_CONFIG.freeThreshold;

type Step = 1 | 2 | 3;

const STEPS = [
  { id: 1 as Step, label: 'Your Details', icon: UserIcon },
  { id: 2 as Step, label: 'Delivery', icon: Truck },
  { id: 3 as Step, label: 'Payment', icon: Landmark },
];

const inputStyle = (hasError?: boolean): React.CSSProperties => ({
  background: 'var(--sf-card, #0d1f38)',
  border: hasError ? '1.5px solid #ef4444' : '1.5px solid var(--sf-line2, rgba(255,255,255,0.25))',
  color: 'var(--sf-text, #f0f6ff)',
  borderRadius: '10px',
  padding: '11px 14px',
  fontSize: '14px',
  outline: 'none',
  display: 'block',
  width: '100%',
  transition: 'border-color 0.15s',
});

const iconInputStyle = (hasError?: boolean): React.CSSProperties => ({
  ...inputStyle(hasError),
  paddingLeft: '42px',
});

export default function CheckoutPage() {
  const navigate = useNavigate();
  const checkoutPaused = useCheckoutPaused();
  const [cart, setCart] = useState<CartItem[]>([]);
  const freeGiftCfg = useFreeGiftConfig();
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [siteSettings, setSiteSettings] = useState<any>({
    bankTransferEnabled: true,
    bankTransferName: '',
    bankTransferSortCode: '',
    bankTransferAccountNumber: '',
    bankTransferIBAN: '',
    bankTransferInstructions: '',
  });

  const [form, setForm] = useState<CheckoutForm>({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    houseNumber: '',
    address: '',
    addressNoHouseNumber: false,
    city: '',
    postcode: '',
    country: 'United Kingdom',
    paymentMethod: '',
    acceptedTerms: false,
    ageVerified: false,
    createAccount: false,
    password: '',
    shippingMethod: '',
    customerNote: '',
  });

  // Canonical first address line sent to the order API / label / invoice.
  const addressLine1 = joinAddressLine(form.houseNumber, form.address);


  const [currentStep, setCurrentStep] = useState<Step>(1);
  const [completedSteps, setCompletedSteps] = useState<Set<Step>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPlacing, setIsPlacing] = useState(false);
  const [orderPlaced, setOrderPlaced] = useState(false);
  const [bankTransferRef, setBankTransferRef] = useState('');
  // Reference reserved up-front so the Tide QR panel can show it before the
  // order exists; it is sent to createOrder so the stored order matches.
  const [confirmedTotal, setConfirmedTotal] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [couponError, setCouponError] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [loginError, setLoginError] = useState('');
  type FenaStep =
    | 'idle'
    | 'creating-order'
    | 'creating-link'
    | 'redirecting'
    | 'failed';
  const [fenaStep, setFenaStep] = useState<FenaStep>('idle');
  const [fenaOrderId, setFenaOrderId] = useState<string>('');
  const [paymentOptions, setPaymentOptions] = useState<CheckoutPaymentOptions | null>(null);
  const [wallidEnabled, setWallidEnabled] = useState<boolean>(false);
  const [manualTransferEnabled, setManualTransferEnabled] = useState<boolean>(true);
  const { enabled: peptidepayEnabled } = usePeptidePayEnabled();
  const { enabled: brokkrpayEnabled } = useBrokkrPayConfig();
  const { enabled: nowpaymentsEnabled } = useNowPaymentsEnabled();
  const { enabled: tideEnabled } = useTideEnabled();

  const [, setSummaryExpanded] = useState(false);
  const [paymentRecoveryVisible, setPaymentRecoveryVisible] = useState(false);
  const [pendingPaymentUrl, setPendingPaymentUrl] = useState<string | null>(null);
  // Desktop Pay-by-Bank waiting overlay: bank page opens in a NEW tab while
  // this tab polls /api/payments/status — bank apps often never redirect
  // back, so the user simply returns here and sees the confirmation.
  const [bankWaiting, setBankWaiting] = useState<{
    orderId: string;
    paymentUrl: string;
    paymentToken: string | null;
  } | null>(null);
  const stepRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const paymentAttemptRef = useRef(0);
  const paymentAbortRef = useRef<AbortController | null>(null);
  const paymentRecoveryTimerRef = useRef<number | null>(null);
  const paymentWatchdogTimerRef = useRef<number | null>(null);

  const clearPaymentTimers = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (paymentRecoveryTimerRef.current !== null) {
      window.clearTimeout(paymentRecoveryTimerRef.current);
      paymentRecoveryTimerRef.current = null;
    }
    if (paymentWatchdogTimerRef.current !== null) {
      window.clearTimeout(paymentWatchdogTimerRef.current);
      paymentWatchdogTimerRef.current = null;
    }
  }, []);

  const startPaymentTimers = useCallback((attemptId: number) => {
    if (typeof window === 'undefined') return;
    clearPaymentTimers();
    setPaymentRecoveryVisible(false);
    setPendingPaymentUrl(null);
    paymentRecoveryTimerRef.current = window.setTimeout(() => {
      if (paymentAttemptRef.current === attemptId) setPaymentRecoveryVisible(true);
    }, 8000);
    // Watchdog: 45s covers register/anon sign-in + createOrder + gateway
    // link + URL parse on slow mobile networks. Once createOrder has
    // returned (order document written), the caller MUST clear the
    // watchdog with clearPaymentTimers() — cancelling after that point
    // strands the order and causes duplicates on retry.
    paymentWatchdogTimerRef.current = window.setTimeout(() => {
      if (paymentAttemptRef.current !== attemptId) return;
      paymentAttemptRef.current += 1;
      paymentAbortRef.current?.abort();
      paymentAbortRef.current = null;
      clearPaymentTimers();
      setPaymentRecoveryVisible(false);
      setPendingPaymentUrl(null);
      setFenaStep('failed');
      setIsPlacing(false);
      const msg = 'Payment could not be started — please try again.';
      setLoginError(msg);
      console.warn('[PAYMENT] watchdog_timeout — attempt reset after 45s');
      try { toast.error(msg); } catch { /* toast optional */ }
    }, 45000);
  }, [clearPaymentTimers]);

  const cancelPaymentAttempt = useCallback((message = 'Payment attempt cancelled. Please try again.') => {
    paymentAttemptRef.current += 1;
    paymentAbortRef.current?.abort();
    paymentAbortRef.current = null;
    clearPaymentTimers();
    setPaymentRecoveryVisible(false);
    setPendingPaymentUrl(null);
    setFenaStep('failed');
    setIsPlacing(false);
    setLoginError(message);
  }, [clearPaymentTimers]);

  // Reset in-flight payment state ONLY when the page is restored from
  // bfcache (browser back from Wallid/Fena) — that's the case where JS was
  // frozen and any awaited fetch has already been discarded by the browser.
  //
  // Previously we also cleared on `focus` and `visibilitychange`, but on
  // mobile those fire for ordinary tab/app switches (grabbing a 2FA code,
  // checking email). If a user tapped Pay and briefly switched apps, the
  // in-flight createOrder / /api/payments/create had ALREADY written the
  // order server-side, and clearing the attempt would strand the order and
  // (on retry) create a duplicate. bfcache is detected explicitly via
  // `pageshow` with `event.persisted === true`.
  // Pre-redirect countdown: the interstitial shows bank-app guidance, then
  // we full-page redirect to the Wallid authorisation URL. The user can tap
  // the button to skip the wait. Cancel returns to the checkout form.
  const [bankRedirectIn, setBankRedirectIn] = useState<number | null>(null);
  useEffect(() => {
    if (!bankWaiting) { setBankRedirectIn(null); return; }
    setBankRedirectIn(6);
    const timer = window.setInterval(() => {
      setBankRedirectIn((prev) => {
        if (prev === null) return prev;
        if (prev <= 1) {
          window.clearInterval(timer);
          window.location.assign(bankWaiting.paymentUrl); // full-page redirect
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [bankWaiting]);

  useEffect(() => {
    if (!bankWaiting) return;
    let cancelled = false;
    const started = Date.now();
    const timer = window.setInterval(async () => {
      if (cancelled) return;
      if (Date.now() - started > 12 * 60_000) {
        window.clearInterval(timer); // overlay stays; user can retry/open bank again
        return;
      }
      try {
        const idToken = auth.currentUser
          ? await auth.currentUser.getIdToken().catch(() => null)
          : null;
        const res = await fetch('/api/payments/status', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            orderId: bankWaiting.orderId,
            idToken,
            paymentToken: bankWaiting.paymentToken,
          }),
        });
        const data = await res.json().catch(() => ({} as any));
        const st = String(data?.status || '').toUpperCase();
        if (st === 'SUCCESS') {
          window.clearInterval(timer);
          const pt = bankWaiting.paymentToken ? `&pt=${encodeURIComponent(bankWaiting.paymentToken)}` : '';
          window.location.assign(`/checkout/success?order_id=${encodeURIComponent(bankWaiting.orderId)}${pt}`);
        } else if (st === 'FAILED' || st === 'EXPIRED' || st === 'CANCELLED') {
          window.clearInterval(timer);
          if (!cancelled) {
            setBankWaiting(null);
            setFenaStep('failed');
          }
        }
      } catch { /* keep polling */ }
    }, 3500);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [bankWaiting]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const clearInFlight = () => {
      paymentAttemptRef.current += 1;
      paymentAbortRef.current?.abort();
      paymentAbortRef.current = null;
      clearPaymentTimers();
      setPaymentRecoveryVisible(false);
      setPendingPaymentUrl(null);
      setIsPlacing(false);
      setFenaStep('idle');
      setLoginError('');
    };
    const onPageShow = (e: PageTransitionEvent) => {
      // persisted=true means the page came from bfcache (browser back).
      // This is the ONLY safe reset trigger — the previous JS context is gone.
      if (e.persisted) clearInFlight();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      clearPaymentTimers();
    };
  }, [clearPaymentTimers]);
  const successRef = useRef<HTMLElement | null>(null);

  // Banner state: set when the cart we loaded was in the legacy shape and
  // had to be rewritten (or when the server reports stale/missing products).
  const [cartStale, setCartStale] = useState(false);

  // Pre-flight server validation: surfaces price / availability / variantId
  // problems BEFORE the user clicks "Place order". Runs debounced whenever
  // the cart changes. Findings show up in `preflightIssues` and are rendered
  // inline next to the stale-cart banner.
  interface PreflightIssue {
    productId: string;
    variantId: string | null;
    cartPrice: number;
    serverPrice: number | null;
    message: string;
    kind: 'price_mismatch' | 'not_found' | 'out_of_stock' | 'variant_missing';
  }
  const [preflightIssues, setPreflightIssues] = useState<PreflightIssue[]>([]);
  const [preflightChecking, setPreflightChecking] = useState(false);
  const [preflightOk, setPreflightOk] = useState(false);
  // Preflight retry state — surfaces "Retrying (1/3)…" in the inline
  // message while transient network / 5xx failures are being re-tried.
  const [preflightRetry, setPreflightRetry] = useState<{ attempt: number; total: number } | null>(null);
  const [preflightExhausted, setPreflightExhausted] = useState(false);
  const preflightRunId = useRef(0);

  useEffect(() => {
    if (cart.length === 0) {
      setPreflightIssues([]);
      setPreflightOk(false);
      return;
    }
    const runId = ++preflightRunId.current;
    const handle = setTimeout(async () => {
      setPreflightChecking(true);
      const cartId = cart.map(i => `${i.id}:${i.variantId ?? ''}:${i.quantity}`).join('|');
      const startedAt = Date.now();
      logCheckoutEvent({ stage: 'preflight_start', cartId, timestamp: startedAt });
      try {
        const idToken = auth.currentUser && !auth.currentUser.isAnonymous
          ? await auth.currentUser.getIdToken().catch(() => null)
          : null;
        const result = await callPreflightWithRetry(
          () => validateCartPrices({
            data: {
              items: cart.map(item => ({
                productId: String(item.id),
                variantId: item.variantId ? String(item.variantId) : null,
                quantity: item.quantity,
              })),
              idToken,
            },
          }),
          {
            maxRetries: 3,
            baseDelayMs: 1000,
            onAttempt: (attempt, total) => {
              if (runId !== preflightRunId.current) return;
              if (attempt > 1) setPreflightRetry({ attempt, total });
            },
          },
        );
        // Ignore late responses if cart changed again mid-flight.
        if (runId !== preflightRunId.current) return;
        setPreflightRetry(null);
        setPreflightExhausted(false);

        const issues: PreflightIssue[] = [];

        // Map server lines back by (productId, variantId) to compare prices.
        const keyOf = (p: string, v: string | null) => `${p}::${v ?? ''}`;
        const serverByKey = new Map<string, typeof result.items[number]>();
        for (const line of result.items) {
          serverByKey.set(keyOf(line.productId, line.variantId), line);
        }

        for (const item of cart) {
          const sId = String(item.id);
          const sVid = item.variantId ? String(item.variantId) : null;
          const server = serverByKey.get(keyOf(sId, sVid));

          // Server might have resolved the line under a different productId
          // via the legacy fallback — try matching by variantId alone.
          const serverFallback = server
            ?? (sVid
              ? result.items.find(l => l.variantId === sVid)
              : undefined);

          if (!serverFallback) {
            // Prefer the server's actual reason (VIP-only, out of stock,
            // price missing, etc.) over a synthetic "variant not found".
            const serverReason = (result.errors || []).find((e) =>
              e.includes(item.name) || e.includes(sId) || (sVid ? e.includes(sVid) : false),
            );
            issues.push({
              productId: sId,
              variantId: sVid,
              cartPrice: item.priceNum,
              serverPrice: null,
              kind: sVid ? 'variant_missing' : 'not_found',
              message: serverReason
                ?? (sVid
                  ? `Variant "${sVid}" of "${item.name}" could not be found. Please re-select the size.`
                  : `"${item.name}" is no longer available.`),
            });
            continue;
          }


          if (!serverFallback.inStock) {
            issues.push({
              productId: sId,
              variantId: sVid,
              cartPrice: item.priceNum,
              serverPrice: serverFallback.unitPrice,
              kind: 'out_of_stock',
              message: `"${item.name}"${sVid ? ` (${sVid})` : ''} is out of stock.`,
            });
          }

          // Price drift > 1p is treated as a mismatch the user must see.
          const cartPrice = Number(item.priceNum) || 0;
          const serverPrice = Number(serverFallback.unitPrice) || 0;
          if (Math.abs(cartPrice - serverPrice) > 0.01) {
            issues.push({
              productId: sId,
              variantId: sVid,
              cartPrice,
              serverPrice,
              kind: 'price_mismatch',
              message: `Price for "${item.name}"${sVid ? ` (${sVid})` : ''} changed from £${cartPrice.toFixed(2)} to £${serverPrice.toFixed(2)}.`,
            });
          }
        }

        setPreflightIssues(issues);
        setPreflightOk(issues.length === 0 && result.ok);
        logCheckoutEvent({
          stage: 'preflight_success',
          cartId,
          responseSummary: `items=${result.items.length} issues=${issues.length} ok=${result.ok}`,
          durationMs: Date.now() - startedAt,
        });
      } catch (err) {
        // Retries exhausted (or non-retryable error). Don't block checkout —
        // the final createOrder call re-validates every price/stock line
        // server-side, so the user can still place the order. Surface the
        // "preflight_failed" reason via disabledReason for UX transparency.
        if (runId === preflightRunId.current) {
          setPreflightIssues([]);
          setPreflightOk(false);
          setPreflightRetry(null);
          setPreflightExhausted(true);
        }
        const e = err as { statusCode?: number; status?: number; message?: string; name?: string };
        const statusCode = e?.statusCode ?? e?.status;
        const errorType: 'network' | 'timeout' | 'validation' | 'unknown' =
          e?.name === 'AbortError' || e?.name === 'TimeoutError'
            ? 'timeout'
            : typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500
              ? 'validation'
              : typeof statusCode === 'number' || !e?.message
                ? 'network'
                : 'unknown';
        logCheckoutEvent({
          stage: 'preflight_fail',
          cartId,
          errorType,
          errorMessage: String(e?.message ?? err ?? 'unknown').slice(0, 300),
          statusCode: typeof statusCode === 'number' ? statusCode : undefined,
          durationMs: Date.now() - startedAt,
          retryCount: 3,
        });
      } finally {
        if (runId === preflightRunId.current) setPreflightChecking(false);
      }
    }, 800);
    return () => clearTimeout(handle);
  }, [cart]);

  useEffect(() => {
    if (!orderPlaced) return;

    requestAnimationFrame(() => {
      successRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    });
  }, [orderPlaced]);

  // Load cart from localStorage. Runs `migrateStoredCart` first so legacy
  // carts (concatenated `<productId>-<variantId>` ids) are rewritten in
  // place. If anything actually changed, raise the "outdated cart" banner.
  useEffect(() => {
    try {
      // Cross-origin cart handoff from the legacy SEO mirror: the shopper
      // check-domains-allow-next-line
      // added items on prohealthpeptides.co.uk (separate localStorage) and
      // was sent here with the cart serialized in ?cart=. Import it, then
      // scrub the param so refreshes/shares don't re-import.
      const transfer = parseCartTransferParam(window.location.search);
      if (transfer) {
        try {
          localStorage.setItem('php_cart', JSON.stringify(transfer));
        } catch { /* quota — in-memory state below still gets the items */ }
        window.history.replaceState(null, '', '/checkout');
      }
      const before = localStorage.getItem('php_cart');
      const migrated = migrateStoredCart<CartItem>();
      const after = localStorage.getItem('php_cart');
      let loadedCount = 0;
      if (migrated && migrated.length > 0) {
        setCart(migrated);
        loadedCount = migrated.length;
        if (before && after && before !== after) setCartStale(true);
      } else {
        const stored = localStorage.getItem('php_cart');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            setCart(parsed);
            loadedCount = parsed.length;
          }
        }
      }
      // Detect hydration drift: header was showing items but checkout read empty.
      if (loadedCount === 0 && (before === '[]' || !before)) {
        // ok — really empty
      } else if (loadedCount === 0) {
        logCartEvent({
          type: 'hydration_drift',
          memoryCount: 0,
          storedCount: 0,
          source: '/checkout',
          message: 'Checkout loaded with empty cart but raw localStorage had data',
          extra: { rawBefore: (before || '').slice(0, 200) },
        });
      }
    } catch (e) {
      const err = e as { name?: string; message?: string };
      logCartEvent({
        type: 'storage_read_failure',
        key: 'php_cart',
        code: err?.name || 'checkout_load',
        message: err?.message || 'checkout cart load failed',
        source: '/checkout',
      });
    }
  }, []);

  // Listen for cart updates
  useEffect(() => {
    const onStorage = () => {
      try {
        const stored = localStorage.getItem('php_cart');
        if (stored) setCart(JSON.parse(stored));
      } catch { /* ignore */ }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Auth listener — prefill form from 'customers' collection (same as Account page)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      if (u && !u.isAnonymous) {
        getDoc(doc(db, 'customers', u.uid)).then(snap => {
          const d = snap.exists() ? snap.data() : {};
          const savedAddress = d.address || '';
          setForm(prev => ({
            ...prev,
            firstName: d.firstName || prev.firstName,
            lastName: d.lastName || prev.lastName,
            email: u.email || prev.email,
            phone: d.phone || prev.phone,
            address: savedAddress || prev.address,
            city: d.city || prev.city,
            postcode: d.postcode || prev.postcode,
            // Restore the "named property" confirmation so returning shoppers
            // with e.g. "Rose Cottage" are not blocked on step 2. If the flag
            // was never stored, infer it from the saved (previously shipped)
            // address line.
            addressNoHouseNumber:
              typeof d.addressNoHouseNumber === 'boolean'
                ? d.addressNoHouseNumber
                : savedAddress
                  ? !hasHouseNumber(savedAddress)
                  : prev.addressNoHouseNumber,
          }));
        }).catch(() => {
          setForm(prev => ({ ...prev, email: u.email || prev.email }));
        });
      }
    });
    return unsub;
  }, []);

  // Load site settings
  useEffect(() => {
    try {
      const cached = localStorage.getItem('php_site_settings');
      if (cached) setSiteSettings((prev: any) => ({ ...prev, ...JSON.parse(cached) }));
    } catch { /* ignore */ }
    getDoc(doc(db, 'settings', 'siteSettings')).then(snap => {
      if (snap.exists()) setSiteSettings((prev: any) => ({ ...prev, ...snap.data() }));
    }).catch(() => {});
  }, []);

  // Load active payment gateways (dynamic Pay-by-Bank availability)
  useEffect(() => {
    let cancelled = false;
    getCheckoutPaymentOptions()
      .then((opts) => {
        if (cancelled) return;
        setPaymentOptions(opts);
      })
      .catch(() => {
        if (cancelled) return;
        // Fail safe: hide Pay-by-Bank, only manual fallback.
        setPaymentOptions({ primary: null, backups: [], manualFallback: true });
      });
    return () => { cancelled = true; };
  }, []);

  // Payment kill switches — admin toggles from the Payment Gateways panel.
  useEffect(() => {
    let cancelled = false;
    fetch('/api/config/payments', { cache: 'no-store' })
      .then((r) => r.ok ? r.json() : { wallid_enabled: false, manual_transfer_enabled: true })
      .then((cfg: { wallid_enabled?: boolean; manual_transfer_enabled?: boolean }) => {
        if (cancelled) return;
        setWallidEnabled(Boolean(cfg?.wallid_enabled));
        setManualTransferEnabled(cfg?.manual_transfer_enabled !== false);
      })
      .catch(() => {
        if (cancelled) return;
        setWallidEnabled(false);
        setManualTransferEnabled(true);
      });
    return () => { cancelled = true; };
  }, []);

  // No auto-selected payment method: both options stay collapsed by default
  // so the user makes an explicit choice. Validation enforces a selection
  // before the order can be placed.

  // Calculations
  const subtotal = cart.reduce((s, i) => s + i.priceNum * i.quantity, 0);
  const couponDiscount = appliedCoupon ? (
    appliedCoupon.type === 'percentage'
      ? +(subtotal * appliedCoupon.value / 100).toFixed(2)
      : appliedCoupon.type === 'fixed'
        ? Math.min(appliedCoupon.value, subtotal)
        : 0
  ) : 0;
  // Preview only — the authoritative bundle discount is recomputed in
  // create-order.server.ts from Firestore prices via the SAME helper.
  const bundle = computeBundleDiscount(subtotal, cart, couponDiscount);
  const discount = +Math.min(subtotal, couponDiscount + bundle.amount).toFixed(2);
  // EU international shipping (Germany, Poland) — matches the "Delivery EU"
  // policy in Google Merchant Center: £20 flat, free over £200.
  const isEuInternational = form.country === 'Germany' || form.country === 'Poland';
  const isFreeEuShipping = isEuInternational && subtotal >= SHIPPING_CONFIG.internationalFreeThreshold;
  const isFreeUkShipping = !isEuInternational && subtotal >= FREE_SHIPPING_THRESHOLD;
  const isFreeShipping = isFreeUkShipping || isFreeEuShipping;
  const nextDayEligibility = checkNextDayEligibility();
  // Next Day by 12 PM is a UK-only Royal Mail service — never offer it to
  // non-UK addresses (e.g. Germany, Poland), even if within the UK cut-off window.
  const isUkAddress = form.country === 'United Kingdom';
  const nextDayAvailable = isUkAddress && nextDayEligibility.qualifies;
  // Hide Next Day entirely when ineligible — never show a disabled placeholder.
  // Special Delivery is a Royal Mail UK-domestic service — hidden for non-UK.
  const visibleShippingOptions = SHIPPING_OPTIONS_ALL.filter(o =>
    (o.id !== 'next_day_12' || nextDayAvailable) && (o.id !== 'special_1pm' || isUkAddress));
  // Default to Standard ONLY when the order qualifies for free standard
  // shipping (UK ≥ £50, or EU ≥ £200). Otherwise the user must explicitly choose.
  useEffect(() => {
    if (!form.shippingMethod && isFreeShipping) {
      setForm(prev => prev.shippingMethod ? prev : { ...prev, shippingMethod: 'standard' });
    }
    // If Next Day was previously selected but is no longer available (cut-off
    // passed mid-session, or country switched away from UK), clear it so the
    // user re-picks.
    if (form.shippingMethod === 'next_day_12' && !nextDayAvailable) {
      setForm(prev => ({ ...prev, shippingMethod: isFreeShipping ? 'standard' : '' }));
    }
    // Special Delivery is UK-only — clear it when the address leaves the UK
    // mid-session so the user re-picks.
    if (form.shippingMethod === 'special_1pm' && !isUkAddress) {
      setForm(prev => ({ ...prev, shippingMethod: isFreeShipping ? 'standard' : '' }));
    }
  }, [isFreeShipping, nextDayAvailable, isUkAddress, form.shippingMethod]);

  const selectedShippingOpt = form.shippingMethod
    ? visibleShippingOptions.find(o => o.id === form.shippingMethod)
    : undefined;
  // No shipping cost charged until the user picks a method.
  // For EU international (Germany/Poland) the standard rate is a flat £20,
  // waived automatically on orders over £200.
  const baseShipping = !selectedShippingOpt
    ? 0
    : selectedShippingOpt.id === 'standard'
      ? (isEuInternational
          ? (isFreeEuShipping ? 0 : SHIPPING_CONFIG.internationalPrice)
          : (isFreeUkShipping ? 0 : selectedShippingOpt.price))
      : selectedShippingOpt.price;
  const couponFreeShipping = appliedCoupon?.type === 'free_shipping' && selectedShippingOpt?.id === 'standard' && !isEuInternational;
  const shippingCost = couponFreeShipping ? 0 : baseShipping;
  // "FREE" only once a delivery method is chosen — an unpicked method is not free.
  const shippingPending = !selectedShippingOpt;
  const shippingLabel = shippingPending
    ? 'Select delivery'
    : shippingCost === 0 ? 'FREE' : `£${shippingCost.toFixed(2)}`;
  const originalTotal = subtotal + baseShipping;
  const total = Math.max(0, subtotal - discount + shippingCost).toFixed(2);
  const hasDiscount = discount > 0 || couponFreeShipping;
  const totalItems = cart.reduce((s, i) => s + i.quantity, 0);
  const showFreeGift = cart.length > 0 && freeGiftApplies(freeGiftCfg, subtotal);
  const eligibleGiftList = cart.length > 0 ? eligibleGifts(freeGiftCfg, subtotal) : [];
  const [selectedGiftId, setSelectedGiftId] = useState<string | null>(null);
  const selectedGift =
    eligibleGiftList.find((g) => g.id === selectedGiftId) ?? eligibleGiftList[0] ?? null;
  // Reset picker when subtotal changes and current selection is no longer eligible.
  useEffect(() => {
    if (selectedGiftId && !eligibleGiftList.some((g) => g.id === selectedGiftId)) {
      setSelectedGiftId(null);
    }
  }, [eligibleGiftList, selectedGiftId]);
  // An item counts as having a variant if ANY of variantId / variantName / dosage
  // is populated — must stay in sync with the cart drawer guard in Layout.tsx.
  // Legacy Safari/iPhone cached carts and the cross-origin `?cart=` handoff carry
  // variantId + variantName without a `dosage` string; checking `dosage` alone
  // blocked those customers from paying even though the drawer let them through.
  const hasItemsWithoutVariant = cart.some(item => {
    const hasVariantId = typeof item.variantId === 'string' && item.variantId.trim() !== '';
    const hasVariantName = typeof item.variantName === 'string' && item.variantName.trim() !== '';
    const hasDosage = typeof item.dosage === 'string' && item.dosage.trim() !== '';
    return !hasVariantId && !hasVariantName && !hasDosage;
  });
  const activePayByBankName = paymentOptions?.primary?.name ?? 'Open Banking';
  const cartToGaItems = useCallback((): GaItem[] => cart.map(item => ({
    item_id: merchantItemId(item.id),
    item_name: item.name,
    item_variant: item.variantName || item.dosage || item.variantId,
    item_category: 'Research Peptides',
    price: Number(item.priceNum) || Number(item.price) || 0,
    quantity: item.quantity,
    currency: 'GBP',
  })), [cart]);

  useEffect(() => {
    if (cart.length === 0) return;
    const value = Number(total) || 0;
    const items = cartToGaItems();
    try {
      trackViewCart(items, value);
      trackBeginCheckout(items, value);
    } catch { /* analytics never blocks checkout */ }
  }, [cart.length, cartToGaItems, total]);

  const updateQty = (key: string, delta: number) => {
    setCart(prev => {
      const next = prev
        .map(item => {
          const k = item.variantId ? `${item.id}-${item.variantId}` : String(item.id);
          return k === key ? { ...item, quantity: item.quantity + delta } : item;
        })
        .filter(item => item.quantity > 0);
      safeCartWrite('php_cart', JSON.stringify(next), 'checkout:updateQty');
      return next;
    });
  };

  const removeItem = (key: string) => {
    setCart(prev => {
      const next = prev.filter(item => {
        const k = item.variantId ? `${item.id}-${item.variantId}` : String(item.id);
        return k !== key;
      });
      safeCartWrite('php_cart', JSON.stringify(next), 'checkout:removeItem');
      return next;
    });
  };

  const handleApplyCoupon = async () => {
    if (!couponCode.trim()) return;
    setCouponLoading(true);
    setCouponError('');
    try {
      const coupon = await validateCoupon(couponCode.trim(), subtotal);
      if (!coupon) {
        setCouponError('Invalid or expired coupon code.');
        setAppliedCoupon(null);
      } else {
        setAppliedCoupon(coupon);
      }
    } catch {
      setCouponError('Could not validate coupon. Try again.');
    } finally {
      setCouponLoading(false);
    }
  };

  const setField = useCallback(<K extends keyof CheckoutForm>(key: K, val: CheckoutForm[K]) => {
    setForm(prev => ({ ...prev, [key]: val }));
    // Map form field -> error key (some errors use different keys than the field name)
    const errorKeyMap: Partial<Record<keyof CheckoutForm, string>> = {
      ageVerified: 'age',
      acceptedTerms: 'terms',
    };
    const errKey = errorKeyMap[key] ?? (key as string);
    if (errors[errKey]) setErrors(prev => { const e = { ...prev }; delete e[errKey]; return e; });
  }, [errors]);

  const validateStep = (step: Step): Record<string, string> => {
    const e: Record<string, string> = {};
    if (step === 1) {
      if (!form.firstName.trim()) e.firstName = 'Required';
      if (!form.lastName.trim()) e.lastName = 'Required';
      if (!form.email.trim()) e.email = 'Required';
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) e.email = 'Enter a valid email';
      else {
        const suggestion = suggestEmailTypo(form.email);
        if (suggestion) e.email = `Did you mean ${suggestion}? Please check your email address — order updates are sent there.`;
      }

      if (form.phone.trim()) {
        const digits = form.phone.replace(/[\s()\-+]/g, '');
        if (form.country === 'United Kingdom') {
          if (!/^(44)?0?[1-9]\d{8,9}$/.test(digits)) e.phone = 'Enter a valid UK phone number';
        } else {
          if (!/^\d{6,15}$/.test(digits)) e.phone = 'Enter a valid phone number';
        }
      }
      if (form.createAccount && !firebaseUser) {
        if (!form.password) e.password = 'Password is required';
        else if (form.password.length < 8) e.password = 'Min 8 characters';
      }
    }
    if (step === 2) {
      if (!addressLine1.trim()) e.address = 'Required';
      else if (form.country === 'United Kingdom') {
        // A zero-like placeholder ("0") means the shopper needs the
        // "No house number" option, not a fake number on the label.
        if (!form.addressNoHouseNumber && /^0+[a-z]?$/i.test(form.houseNumber.trim())) {
          e.address = '"0" is not a house number — pick "No house number" above and enter the property name';
        } else {
          // Royal Mail labels need a house number (or a confirmed named property).
          const addrError = validateUkAddressLine(addressLine1, form.addressNoHouseNumber);
          if (addrError) e.address = addrError;
        }
      }
      else if (form.country === 'Germany') {
        // Mirror the server-side `superRefine` rule so Step 2 blocks the
        // shopper before we ever call the order API. German addresses need
        // BOTH a street name (letters incl. umlauts/ß) AND a house number.
        const addr = form.address.trim();
        if (!/[A-Za-zÄÖÜäöüß]/.test(addr) || !/\d/.test(addr)) {
          e.address = 'Enter street name and house number (e.g. Musterstraße 12)';
        }
      }
      if (!form.city.trim()) e.city = 'Required';
      if (!form.postcode.trim()) e.postcode = 'Required';
      else {
        // Mirror the server rule: normalise first (uppercase, strip spaces /
        // non-breaking spaces / hyphens) so pasted or lowercase codes pass.
        const pc = form.postcode.replace(/[\s\u00a0\u2007\u202f-]+/g, '').toUpperCase();
        const country = form.country;
        if (country === 'United Kingdom') {
          if (!/^(?:GIR0AA|[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2})$/.test(pc)) e.postcode = 'Enter a valid UK postcode';
        } else if (country === 'Germany') {
          if (!/^\d{5}$/.test(pc)) e.postcode = 'Enter a valid German postcode (5 digits)';
        } else if (country === 'Poland') {
          if (!/^\d{5}$/.test(pc)) e.postcode = 'Enter a valid Polish postcode (NN-NNN)';
        } else if (country === 'Ireland') {
          if (!/^(?:D6W|[A-Z]\d{2})[A-Z0-9]{4}$/.test(pc)) e.postcode = 'Enter a valid Eircode';
        } else {
          if (pc.length < 3 || pc.length > 12) e.postcode = 'Enter a valid postcode';
        }
      }

      if (!form.country.trim()) e.country = 'Required';
      if (!form.shippingMethod) e.shippingMethod = 'Please choose a shipping method';
    }
    if (step === 3) {
      if (!form.paymentMethod) e.paymentMethod = 'Please choose a payment method';
      if (!form.ageVerified) e.age = 'You must confirm you are 18 or older to place this order';
      if (!form.acceptedTerms) e.terms = 'You must confirm Research Use Only and accept the Terms & Conditions';
    }
    return e;
  };

  const advanceStep = (from: Step) => {
    const stepErrors = validateStep(from);
    if (Object.keys(stepErrors).length > 0) {
      setErrors(stepErrors);
      return;
    }
    setErrors({});
    setCompletedSteps(prev => new Set([...prev, from]));
    const next = Math.min(from + 1, 3) as Step;
    setCurrentStep(next);
    setTimeout(() => {
      stepRefs.current[next]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const goToStep = (step: Step) => {
    if (step < currentStep || completedSteps.has(step) || step === currentStep) {
      setCurrentStep(step);
    }
  };

  // Stable cart id for telemetry correlation across events in one attempt.
  const buildCartId = () => cart.map(i => `${i.id}:${i.variantId ?? ''}:${i.quantity}`).join('|');

  type DisabledReasonKey = 'cart_empty' | 'preflight_failed' | 'price_mismatch' | 'validation_errors' | 'submitting';
  const disabledReason: DisabledReasonKey | null = (() => {
    if (isPlacing) return 'submitting';
    if (cart.length === 0) return 'cart_empty';
    if (preflightIssues.some(i => i.kind === 'price_mismatch')) return 'price_mismatch';
    if (preflightIssues.length > 0) return 'validation_errors';
    if (preflightExhausted) return 'preflight_failed';
    if (preflightRetry) return 'preflight_failed';
    return null;
  })();
  const disabledReasonMessage: string | null = (() => {
    switch (disabledReason) {
      case 'cart_empty': return 'Your cart is empty';
      case 'preflight_failed':
        if (preflightRetry) return `Price validation failed. Retrying (${preflightRetry.attempt}/${preflightRetry.total})…`;
        if (preflightExhausted) return 'Price validation unavailable. Please refresh the page.';
        return 'Price validation failed. Retrying…';
      case 'price_mismatch': return 'Cart price has changed. Please review.';
      case 'validation_errors': return 'Please fix the errors above';
      case 'submitting': return pendingPaymentUrl
        ? 'Payment page ready — tap Open payment if it did not open.'
        : 'Opening payment page…';
      default: return null;
    }
  })();
  // Pay button stays enabled while retrying or after preflight exhaustion so
  // the user can still proceed — createOrder re-validates every price/stock
  // line server-side, so a flaky preflight must never lock out checkout.
  const payDisabled = isPlacing || cart.length === 0 || preflightIssues.length > 0;

  const handleDisabledPayClick = () => {
    const el = typeof document !== 'undefined'
      ? document.getElementById('checkout-validation-banner')
      : null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('ring-2', 'ring-yellow-400', 'ring-offset-2', 'ring-offset-transparent');
      setTimeout(() => {
        el.classList.remove('ring-2', 'ring-yellow-400', 'ring-offset-2', 'ring-offset-transparent');
      }, 1400);
    }
  };

  const handlePayButtonActivate = () => {
    // Idempotent click guard — while an attempt is in flight, ignore further
    // clicks so we never place duplicate orders on a double-tap.
    if (isPlacing) {
      console.log('[PAYMENT] click_ignored reason=in_flight method=' + form.paymentMethod);
      return;
    }
    if (payDisabled) {
      console.log('[PAYMENT] click_blocked reason=disabled method=' + form.paymentMethod);
      handleDisabledPayClick();
      return;
    }
    console.log('[PAYMENT] click_accepted method=' + form.paymentMethod + ' total=£' + total);
    void handleSubmit().then(
      () => console.log('[PAYMENT] submit_settled method=' + form.paymentMethod),
      (err) => console.error('[PAYMENT] submit_error method=' + form.paymentMethod, err),
    );
  };

  const handleSubmit = async () => {
    // Pay click telemetry — fires for EVERY click, including disabled/blocked
    // ones (button onClick still runs on some flows). Non-blocking.
    logCheckoutEvent({ stage: 'pay_click', cartId: buildCartId(), timestamp: Date.now() });
    // Run ALL step validations so the user is told exactly which field is missing.
    // Previously we only ran step 3 and returned silently — on small viewports
    // the error rendered far above the button so the Pay click looked like a no-op.
    const allErrors = {
      ...validateStep(1),
      ...validateStep(2),
      ...validateStep(3),
    };
    if (Object.keys(allErrors).length > 0) {
      setErrors(allErrors);
      const firstKey = Object.keys(allErrors)[0];
      const friendly: Record<string, string> = {
        age: 'Please confirm you are 18 or older.',
        terms: 'Please accept the Research Use Only & Terms.',
        firstName: 'Please enter your first name.',
        lastName: 'Please enter your last name.',
        email: 'Please enter a valid email address.',
        phone: 'Please enter a valid phone number.',
        password: 'Please set a password (min 8 characters).',
        address: 'Please enter your street address.',
        city: 'Please enter your city.',
        postcode: 'Please enter a valid postcode for your country.',
        country: 'Please choose your country.',
        shippingMethod: 'Please choose a shipping method.',
        paymentMethod: 'Please choose a payment method.',
      };
      setLoginError(friendly[firstKey] || 'Please complete the highlighted fields before paying.');
      // Jump back to the step containing the first error and scroll it into view.
      const stepForKey: Record<string, Step> = {
        firstName: 1, lastName: 1, email: 1, phone: 1, password: 1,
        address: 2, city: 2, postcode: 2, country: 2, shippingMethod: 2,
        paymentMethod: 3, age: 3, terms: 3,
      };
      const targetStep = stepForKey[firstKey] ?? currentStep;
      setCurrentStep(targetStep);
      setTimeout(() => {
        stepRefs.current[targetStep]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
      return;
    }
    if (hasItemsWithoutVariant) {
      setErrors(prev => ({ ...prev, stock: 'Please select a variant for all items in your cart' }));
      setLoginError('Please select a variant for every item in your cart.');
      return;
    }
    if (cart.length === 0) {
      setErrors(prev => ({ ...prev, stock: 'Your cart is empty' }));
      setLoginError('Your cart is empty.');
      return;
    }

    try {
      // Cache hashed userData for Enhanced Conversions so add_payment_info
      // and any subsequent begin_checkout / cart-recovery events carry it
      // even for guest checkout (no Firebase auth user yet).
      const { cacheUserDataForEnhancedConversions } = await import('@/lib/analytics');
      cacheUserDataForEnhancedConversions({
        email: form.email,
        phone: form.phone,
        firstName: form.firstName,
        lastName: form.lastName,
        country: form.country === 'Germany' ? 'DE' : form.country === 'Poland' ? 'PL' : form.country === 'Ireland' ? 'IE' : form.country === 'United Kingdom' ? 'GB' : 'GB',
        postalCode: form.postcode,
        city: form.city,
      });
      trackAddPaymentInfo(
        cartToGaItems(),
        Number(total) || 0,
        form.paymentMethod === 'wallid' ? 'Wallid Pay by Bank' : form.paymentMethod === 'pay_by_bank' ? 'Open Banking' : form.paymentMethod === 'peptidepay' ? 'Card / Apple Pay / Google Pay' : form.paymentMethod === 'nowpayments' ? 'Crypto (NOWPayments)' : form.paymentMethod === 'tide' ? 'Tide (QR / Open Banking)' : 'Bank Transfer',
      );
    } catch { /* analytics never blocks payment */ }

    setIsPlacing(true);
    const paymentAttemptId = paymentAttemptRef.current + 1;
    paymentAttemptRef.current = paymentAttemptId;
    paymentAbortRef.current?.abort();
    paymentAbortRef.current = new AbortController();
    startPaymentTimers(paymentAttemptId);
    setLoginError('');
    if (form.paymentMethod === 'pay_by_bank') {
      setFenaStep('creating-order');
      setFenaOrderId('');
    } else {
      setFenaStep('idle');
    }

    try {
      let userId = firebaseUser?.uid;

      if (form.createAccount && !firebaseUser) {
        try {
          const newUser = await registerUser(form.email, form.password, form.firstName, form.lastName);
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          userId = newUser.user.uid;
        } catch (error: any) {
          if (error.code === 'auth/email-already-in-use') {
            setLoginError('Email already registered. Please login or use a different email.');
          } else {
            setLoginError('Failed to create account: ' + getSafeGatewayMessage(error, 'please try again.'));
            reportClientError(error, 'checkout_register');
          }
          setIsPlacing(false);
          return;
        }
      }

      if (!userId) {
        try {
          // Dynamic import: firebase/auth's Worker/SSR build does not expose
          // signInAnonymously as a top-level named export, so importing it
          // at module scope throws during SSR. Client-only call site.
          const { signInAnonymously } = await import('firebase/auth');
          const anon = await signInAnonymously(auth);
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          userId = anon.user.uid;
        } catch {
          // Guest checkout — no auth needed, Firestore rules allow public create
          userId = undefined;
        }
      }


      // SECURITY: Order creation runs entirely server-side. The server
      // re-validates the cart against Firestore `product_stock`, recomputes
      // subtotal/discount/shipping/total from those authoritative prices,
      // and writes the order document via the service account (bypassing
      // client-writable rules). The client never supplies totalAmount.
      let serverResult: Awaited<ReturnType<typeof createOrder>>;
      const orderTelemetryCartId = buildCartId();
      const orderStartedAt = Date.now();
      logCheckoutEvent({ stage: 'create_order_start', cartId: orderTelemetryCartId, timestamp: orderStartedAt });
      try {
        // Always send the idToken if we have a current user (including
        // anonymous) so the order document is linked to the same UID the
        // payment success page will be authenticated as. Without this the
        // pay_by_bank flow's anon UID would never match orders.userId.
        const idToken = auth.currentUser
          ? await auth.currentUser.getIdToken().catch(() => null)
          : null;
        serverResult = await createOrder({
          data: {
            items: cart.map(item => ({
              productId: String(item.id),
              productName: item.name,
              variantId: item.variantId ? String(item.variantId) : null,
              variantName: item.variantName || item.dosage || null,
              quantity: item.quantity,
            })),
            customer: {
              firstName: form.firstName,
              lastName: form.lastName,
              email: form.email,
              phone: form.phone,
              address: addressLine1,
              city: form.city,
              postcode: form.postcode,
              country: form.country,
              addressNoHouseNumber: form.addressNoHouseNumber,
            },
            shippingMethod: form.shippingMethod,
            paymentMethod: form.paymentMethod as Exclude<CheckoutForm['paymentMethod'], ''>,
            ageVerified: true,
            termsAccepted: true,
            couponCode: appliedCoupon?.code ?? null,
            customerNote: (() => {
              const base = form.customerNote.trim();
              if (!showFreeGift || !selectedGift) return base || null;
              const giftLine = `[FREE GIFT] ${selectedGift.title}`;
              return base ? `${giftLine}\n${base}` : giftLine;
            })(),
            idToken,
            // Ad click IDs captured from the landing URL (work even when the
            // visitor declined cookies) — the server stores them on the order
            // for the Google Ads offline conversion import.
            adClickIds: getStoredAdClickIds(),
          },
        });
        if (paymentAttemptRef.current !== paymentAttemptId) return;
        // Order is written server-side — retire the watchdog so a slow
        // gateway-link step or slow redirect cannot cancel this attempt
        // and cause the user to retry into a duplicate order. The 8s
        // recovery UI ("Open payment") already offers a manual fallback.
        clearPaymentTimers();
        logCheckoutEvent({
          stage: 'create_order_success',
          cartId: orderTelemetryCartId,
          orderId: serverResult.orderId,
          durationMs: Date.now() - orderStartedAt,
        });
      } catch (err: any) {
        if (paymentAttemptRef.current !== paymentAttemptId) return;
        const msg = String(err?.message || '');
        logCheckoutEvent({
          stage: 'create_order_fail',
          cartId: orderTelemetryCartId,
          error: msg.slice(0, 300),
          durationMs: Date.now() - orderStartedAt,
        });
        if (/no longer exists|could not verify price/i.test(msg)) setCartStale(true);
        setErrors(prev => ({
          ...prev,
          stock: getSafeGatewayMessage({ message: msg }, 'We could not place your order. Please refresh and try again.'),
        }));
        setIsPlacing(false);
        return;
      }

      const orderId = serverResult.orderId;
      const btRef = serverResult.bankTransferReference;
      const totalAmount = serverResult.totalAmount;

      // Coupon redemption and stock decrement are now performed server-side inside runCreateOrder
      // (Firebase Admin transaction) so it cannot be skipped if the client
      // disconnects between order creation and the stock update.

      setBankTransferRef(btRef);
      setConfirmedTotal(totalAmount.toFixed(2));

      // Wallid Pay-by-Bank (new direct integration — calls our /api/payments/create).
      if (form.paymentMethod === 'wallid') {
        setFenaOrderId(orderId);
        setFenaStep('creating-link');
        try {
          // Wallid create requires an authenticated caller; reuse the
          // current Firebase session (anonymous is fine — order ownership
          // is enforced by uid match in the server route).
          const wallidIdToken = auth.currentUser
            ? await auth.currentUser.getIdToken().catch(() => null)
            : null;
          const paymentToken = serverResult.paymentToken ?? null;
          if (!wallidIdToken && !paymentToken) {
            throw new Error('Could not secure your payment session. Please refresh and try again.');
          }
          const firstImage = cart.find(item => typeof (item as any).image === 'string' && (item as any).image.startsWith('https://')) as any;
          const publicOrigin = typeof window !== 'undefined' && window.location.protocol === 'https:'
            ? window.location.origin
            : null;
          const res = await fetch('/api/payments/create', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            signal: paymentAbortRef.current?.signal,
            body: JSON.stringify({
              idToken: wallidIdToken,
              orderId,
              paymentToken,
              amount: Number(totalAmount),
              currency: 'GBP',
              customerEmail: form.email,
              // Wallid validates the payment total against the item total.
              // Send one order-summary line at the server-confirmed total so
              // shipping/discounts cannot make the gateway reject checkout.
              items: [{
                name: `PH Labs Order ${orderId}`,
                category: 'Research Peptides',
                price: Number(totalAmount),
                image_url: firstImage?.image || undefined,
                product_url: publicOrigin || undefined,
              }],
            }),
          });
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          const data = await res.json().catch(() => ({} as any));
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          if (!res.ok || !data.payment_link) {
            throw new Error(data?.error || 'Could not start Pay by Bank.');
          }
          let parsed: URL;
          try { parsed = new URL(data.payment_link); } catch { throw new Error('Invalid payment redirect URL.'); }
          if (parsed.protocol !== 'https:') throw new Error('Unexpected payment redirect.');
          try {
            localStorage.setItem('php_pending_order', orderId); localStorage.setItem('php_pending_order_at', String(Date.now()));
            if (paymentToken) localStorage.setItem(`php_pt_${orderId}`, paymentToken);
          } catch { /* ignore */ }

          setFenaStep('redirecting');
          logCheckoutEvent({
            stage: 'redirect_target',
            cartId: orderTelemetryCartId,
            url: parsed.toString(),
            timestamp: Date.now(),
          });
          const paymentUrl = parsed.toString();
          setPendingPaymentUrl(paymentUrl);
          setPaymentRecoveryVisible(true);
          // ALWAYS full-page redirect to the bank (req: app-to-app deep
          // linking breaks in popups/new tabs/iframes). First show the
          // pre-redirect interstitial (bank-app + in-app-browser guidance),
          // then window.location.assign — never window.open.
          setBankWaiting({ orderId, paymentUrl, paymentToken });
          return;
        } catch (err: any) {
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          setFenaStep('failed');
          logCheckoutEvent({
            stage: 'gateway_error',
            cartId: orderTelemetryCartId,
            gateway: 'wallid',
            errorCode: String(err?.code ?? err?.name ?? 'wallid_error'),
            errorMessage: String(err?.message ?? 'unknown').slice(0, 300),
            timestamp: Date.now(),
          });
          const failMsg = getSafeGatewayMessage(err, 'Payment could not be started — please try again.');
          reportClientError(err, 'checkout_gateway');
          setLoginError(failMsg);
          console.error('[PAYMENT] gateway_fail method=wallid', err);
          try { toast.error(failMsg); } catch { /* toast optional */ }
          setIsPlacing(false);
          return;
        }
      }

      // PeptidePay (card / Apple Pay / Google Pay / crypto — hosted checkout).
      if (form.paymentMethod === 'peptidepay') {
        setFenaOrderId(orderId);
        setFenaStep('creating-link');
        try {
          const ppIdToken = auth.currentUser
            ? await auth.currentUser.getIdToken().catch(() => null)
            : null;
          const paymentToken = serverResult.paymentToken ?? null;
          if (!ppIdToken && !paymentToken) {
            throw new Error('Could not secure your payment session. Please refresh and try again.');
          }
          const res = await fetch('/api/payments/peptidepay-create', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            signal: paymentAbortRef.current?.signal,
            body: JSON.stringify({
              idToken: ppIdToken,
              orderId,
              paymentToken,
              amount: Number(totalAmount),
              currency: 'GBP',
              customerEmail: form.email,
            }),
          });
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          const data = await res.json().catch(() => ({} as any));
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          if (!res.ok || !data.payment_link) {
            throw new Error(data?.error || 'Could not start card payment.');
          }
          let parsed: URL;
          try { parsed = new URL(data.payment_link); } catch { throw new Error('Invalid payment redirect URL.'); }
          if (parsed.protocol !== 'https:') throw new Error('Unexpected payment redirect.');
          try {
            localStorage.setItem('php_pending_order', orderId);
            localStorage.setItem('php_pending_order_at', String(Date.now()));
            if (paymentToken) localStorage.setItem(`php_pt_${orderId}`, paymentToken);
          } catch { /* ignore */ }

          setFenaStep('redirecting');
          logCheckoutEvent({
            stage: 'redirect_target',
            cartId: orderTelemetryCartId,
            url: parsed.toString(),
            timestamp: Date.now(),
          });
          const paymentUrl = parsed.toString();
          setPendingPaymentUrl(paymentUrl);
          setPaymentRecoveryVisible(true);
          window.location.assign(paymentUrl);
          return;
        } catch (err: any) {
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          setFenaStep('failed');
          logCheckoutEvent({
            stage: 'gateway_error',
            cartId: orderTelemetryCartId,
            gateway: 'peptidepay',
            errorCode: String(err?.code ?? err?.name ?? 'peptidepay_error'),
            errorMessage: String(err?.message ?? 'unknown').slice(0, 300),
            timestamp: Date.now(),
          });
          const failMsg = getSafeGatewayMessage(err, 'Card payment could not be started — please try again.');
          reportClientError(err, 'checkout_gateway');
          setLoginError(failMsg);
          console.error('[PAYMENT] gateway_fail method=peptidepay', err);
          try { toast.error(failMsg); } catch { /* toast optional */ }
          setIsPlacing(false);
          return;
        }
      }

      // BrokkrPay (hosted card checkout — charged in whole US dollars).
      if (form.paymentMethod === 'brokkrpay') {
        setFenaOrderId(orderId);
        setFenaStep('creating-link');
        try {
          const bpIdToken = auth.currentUser
            ? await auth.currentUser.getIdToken().catch(() => null)
            : null;
          const paymentToken = serverResult.paymentToken ?? null;
          if (!bpIdToken && !paymentToken) {
            throw new Error('Could not secure your payment session. Please refresh and try again.');
          }
          const res = await fetch('/api/payments/brokkrpay-create', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            signal: paymentAbortRef.current?.signal,
            body: JSON.stringify({
              idToken: bpIdToken,
              orderId,
              paymentToken,
              amount: Number(totalAmount),
              currency: 'GBP',
              customerEmail: form.email,
            }),
          });
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          const data = await res.json().catch(() => ({} as any));
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          if (!res.ok || !data.payment_link) {
            throw new Error(data?.error || 'Could not start card payment.');
          }
          let parsed: URL;
          try { parsed = new URL(data.payment_link); } catch { throw new Error('Invalid payment redirect URL.'); }
          if (parsed.protocol !== 'https:') throw new Error('Unexpected payment redirect.');
          try {
            localStorage.setItem('php_pending_order', orderId);
            localStorage.setItem('php_pending_order_at', String(Date.now()));
            if (paymentToken) localStorage.setItem(`php_pt_${orderId}`, paymentToken);
          } catch { /* ignore */ }

          setFenaStep('redirecting');
          logCheckoutEvent({
            stage: 'redirect_target',
            cartId: orderTelemetryCartId,
            url: parsed.toString(),
            timestamp: Date.now(),
          });
          const paymentUrl = parsed.toString();
          setPendingPaymentUrl(paymentUrl);
          setPaymentRecoveryVisible(true);
          window.location.assign(paymentUrl);
          return;
        } catch (err: any) {
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          setFenaStep('failed');
          logCheckoutEvent({
            stage: 'gateway_error',
            cartId: orderTelemetryCartId,
            gateway: 'brokkrpay',
            errorCode: String(err?.code ?? err?.name ?? 'brokkrpay_error'),
            errorMessage: String(err?.message ?? 'unknown').slice(0, 300),
            timestamp: Date.now(),
          });
          const failMsg = getSafeGatewayMessage(err, 'Card payment could not be started — please try again.');
          reportClientError(err, 'checkout_gateway');
          setLoginError(failMsg);
          console.error('[PAYMENT] gateway_fail method=brokkrpay', err);
          try { toast.error(failMsg); } catch { /* toast optional */ }
          setIsPlacing(false);
          return;
        }
      }



      // NOWPayments (hosted crypto invoice — BTC / ETH / USDT / 300+ assets).
      if (form.paymentMethod === 'nowpayments') {
        setFenaOrderId(orderId);
        setFenaStep('creating-link');
        try {
          const npIdToken = auth.currentUser
            ? await auth.currentUser.getIdToken().catch(() => null)
            : null;
          const paymentToken = serverResult.paymentToken ?? null;
          if (!npIdToken && !paymentToken) {
            throw new Error('Could not secure your payment session. Please refresh and try again.');
          }
          const res = await fetch('/api/payments/nowpayments-create', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            signal: paymentAbortRef.current?.signal,
            body: JSON.stringify({
              idToken: npIdToken,
              orderId,
              paymentToken,
              amount: Number(totalAmount),
              currency: 'GBP',
              customerEmail: form.email,
            }),
          });
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          const data = await res.json().catch(() => ({} as any));
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          if (!res.ok || !data.payment_link) {
            throw new Error(data?.error || 'Could not start crypto payment.');
          }
          let parsed: URL;
          try { parsed = new URL(data.payment_link); } catch { throw new Error('Invalid payment redirect URL.'); }
          if (parsed.protocol !== 'https:') throw new Error('Unexpected payment redirect.');
          try {
            localStorage.setItem('php_pending_order', orderId);
            localStorage.setItem('php_pending_order_at', String(Date.now()));
            if (paymentToken) localStorage.setItem(`php_pt_${orderId}`, paymentToken);
          } catch { /* ignore */ }

          setFenaStep('redirecting');
          logCheckoutEvent({
            stage: 'redirect_target',
            cartId: orderTelemetryCartId,
            url: parsed.toString(),
            timestamp: Date.now(),
          });
          const paymentUrl = parsed.toString();
          setPendingPaymentUrl(paymentUrl);
          setPaymentRecoveryVisible(true);
          window.location.assign(paymentUrl);
          return;
        } catch (err: any) {
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          setFenaStep('failed');
          logCheckoutEvent({
            stage: 'gateway_error',
            cartId: orderTelemetryCartId,
            gateway: 'nowpayments',
            errorCode: String(err?.code ?? err?.name ?? 'nowpayments_error'),
            errorMessage: String(err?.message ?? 'unknown').slice(0, 300),
            timestamp: Date.now(),
          });
          const failMsg = getSafeGatewayMessage(err, 'Crypto payment could not be started — please try again.');
          reportClientError(err, 'checkout_gateway');
          setLoginError(failMsg);
          console.error('[PAYMENT] gateway_fail method=nowpayments', err);
          try { toast.error(failMsg); } catch { /* toast optional */ }
          setIsPlacing(false);
          return;
        }
      }


      // Pay by Bank (Open Banking, handled by our in-app server
      // function — same origin, no external Worker, no CORS).
      if (form.paymentMethod === 'pay_by_bank') {
        setFenaOrderId(orderId);
        setFenaStep('creating-link');
        try {
          let current = auth.currentUser;
          if (!current) {
            // Dynamic import — see note in create-order block above.
            const { signInAnonymously } = await import('firebase/auth');
            const anon = await signInAnonymously(auth);
            if (paymentAttemptRef.current !== paymentAttemptId) return;
            current = anon.user;
          }
          if (!current) throw new Error('Could not establish user session for payment.');
          const idTokenForFena = await current.getIdToken();
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          const { hppUrl, gateway, externalPaymentId } = await createGatewayPaymentLink({
            data: { orderId, idToken: idTokenForFena },
          });
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          // Allowlist redirect hosts per gateway — defence-in-depth.
          let parsed: URL;
          try { parsed = new URL(hppUrl); } catch { throw new Error('Invalid payment redirect URL.'); }
          const host = parsed.hostname.toLowerCase();
          const fenaOk = host === 'fena.co' || host === 'fena.io' || host.endsWith('.fena.co') || host.endsWith('.fena.io');
          const tlOk = host === 'truelayer.com' || host.endsWith('.truelayer.com') || host.endsWith('.truelayer-sandbox.com');
          const okHost =
            (gateway === 'fena' && fenaOk) ||
            (gateway === 'truelayer' && tlOk);
          if (parsed.protocol !== 'https:' || !okHost) {
            throw new Error('Unexpected payment redirect host.');
          }
          if (gateway === 'truelayer' && externalPaymentId) {
            localStorage.setItem(`php_tl_order_${externalPaymentId}`, orderId);
          }
          setFenaStep('redirecting');
          // Persist orderId so the success page can clear the cart only
          // after the bank confirms payment. If the user cancels/aborts
          // the redirect, the cart stays intact and they can retry.
          try { localStorage.setItem('php_pending_order', orderId); localStorage.setItem('php_pending_order_at', String(Date.now())); } catch { /* ignore */ }
          const paymentUrl = parsed.toString();
          setPendingPaymentUrl(paymentUrl);
          setPaymentRecoveryVisible(true);
          // ALWAYS full-page redirect to the bank (req: app-to-app deep
          // linking breaks in popups/new tabs/iframes). First show the
          // pre-redirect interstitial (bank-app + in-app-browser guidance),
          // then window.location.assign — never window.open.
          // (No guest paymentToken in the gateway/fena flow.)
          setBankWaiting({ orderId, paymentUrl, paymentToken: null });
          return;
        } catch (err: any) {
          if (paymentAttemptRef.current !== paymentAttemptId) return;
          setFenaStep('failed');
          const failMsg = getSafeGatewayMessage(err, 'Payment could not be started — please try again.');
          reportClientError(err, 'checkout_gateway');
          setLoginError(failMsg);
          console.error('[PAYMENT] gateway_fail method=pay_by_bank', err);
          try { toast.error(failMsg); } catch { /* toast optional */ }
          setIsPlacing(false);
          return;
        }
      }

      // Tide is paid on Tide's hosted page (QR / Open Banking), so we must not
      // email our own manual bank details for it. The server already sends the
      // "Order received" email; the Tide panel is shown on the success screen.
      if (form.paymentMethod !== 'tide') {
      try {
        const invoiceIdToken = auth.currentUser
          ? await auth.currentUser.getIdToken().catch(() => null)
          : null;
        await sendPublicMail({
          template: 'order-confirmation',
          email: form.email,
          orderId,
          idToken: invoiceIdToken,
          paymentToken: serverResult.paymentToken ?? null,
          firstName: form.firstName,
          items: cart.map(item => ({
            name: item.name,
            variantName: item.variantName || item.dosage,
            quantity: item.quantity,
            priceNum: item.priceNum,
          })),
          subtotal: serverResult.subtotal,
          shipping: serverResult.shippingCost,
          discount: serverResult.discount,
          total: totalAmount,
          address: addressLine1,
          city: form.city,
          postcode: form.postcode,
          country: form.country,
          paymentMethod: 'bank_transfer',
          bankTransferRef: btRef,
          bankName: siteSettings.bankTransferName,
          bankSortCode: siteSettings.bankTransferSortCode,
          bankAccountNumber: siteSettings.bankTransferAccountNumber,
          bankIBAN: siteSettings.bankTransferIBAN,
          bankInstructions: siteSettings.bankTransferInstructions,
        });
      } catch { /* non-blocking */ }
      }

      // Manual bank transfer: do NOT count the conversion at order PLACEMENT.
      // Roughly 13 of 68 bank-transfer orders per 30 days are never paid, so
      // firing here inflated Google Ads by unpaid orders (~£874/30d). Instead
      // we park the order id: `recoverPendingPurchase()` (runs on every app
      // boot from Layout) fires the purchase once the order status turns paid,
      // and the offline gclid CSV import covers buyers who never return.
      try {
        localStorage.setItem('php_pending_order', orderId);
        localStorage.setItem('php_pending_order_at', String(Date.now()));
      } catch { /* ignore */ }
      try {
        renderGoogleCustomerReviewsOptIn({
          orderId,
          email: form.email,
          deliveryCountry: form.country === 'Germany' ? 'DE' : form.country === 'Poland' ? 'PL' : form.country === 'Ireland' ? 'IE' : 'GB',
        });
      } catch { /* analytics never blocks checkout */ }

      localStorage.removeItem('php_cart');
      setCart([]);
      setOrderPlaced(true);
    } catch (err: any) {
      if (paymentAttemptRef.current !== paymentAttemptId) return;
      setLoginError('Failed to place order. Please try again.');
      console.error(err);
    } finally {
      if (paymentAttemptRef.current === paymentAttemptId) {
        paymentAbortRef.current = null;
        clearPaymentTimers();
        setPaymentRecoveryVisible(false);
        setIsPlacing(false);
      }
    }
  };

  // ── Order Success ──
  if (orderPlaced) {
    return (
      <section ref={successRef} id="checkout-success" data-checkout-scope className="min-h-screen bg-[var(--sf-bg,#060f1e)] flex items-center justify-center px-4 py-16">
        <div className="w-full max-w-lg text-center">
          <div className="flex justify-center mb-6">
            <div className="w-20 h-20 rounded-full bg-emerald-500/15 flex items-center justify-center">
              <div className="w-14 h-14 rounded-full bg-emerald-500/25 flex items-center justify-center">
                <CheckCircle2 className="w-8 h-8 text-emerald-400" />
              </div>
            </div>
          </div>
          <h1 className="text-2xl font-bold text-white mb-2">Order Confirmed</h1>
          <p className="text-emerald-400 font-medium mb-6">Order reserved — payment pending</p>

          {form.paymentMethod === 'tide' && (
            <div className="mb-6">
              <p className="text-emerald-400 text-xs font-semibold uppercase tracking-wider mb-3 flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5" /> Pay with Tide
              </p>
              <TidePayPanel reference={bankTransferRef} amountGbp={confirmedTotal || total} />
            </div>
          )}

          {bankTransferRef && form.paymentMethod !== 'tide' && (
            <div className="bg-[var(--sf-card,#0b1a30)] border border-white/10 rounded-2xl p-5 sm:p-6 mb-6 text-left">
              <p className="text-emerald-400 text-xs font-semibold uppercase tracking-wider mb-3 flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5" /> Bank Transfer Details
              </p>

              <div className="grid gap-3 mb-4">
                {siteSettings.bankTransferName && (
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(siteSettings.bankTransferName || '')}
                    className="w-full text-left bg-[var(--sf-bg,#060f1e)] border border-white/15 hover:border-emerald-500/50 rounded-xl px-4 py-3 transition-colors"
                  >
                    <p className="text-[10px] uppercase tracking-wider text-emerald-400/80 font-semibold mb-1">Account Name</p>
                    <p className="text-white font-semibold text-base sm:text-lg break-words">{siteSettings.bankTransferName}</p>
                    <p className="text-[10px] text-gray-500 mt-1">Tap to copy</p>
                  </button>
                )}
                {siteSettings.bankTransferSortCode && (
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(siteSettings.bankTransferSortCode || '')}
                    className="w-full text-left bg-[var(--sf-bg,#060f1e)] border border-white/15 hover:border-emerald-500/50 rounded-xl px-4 py-3 transition-colors"
                  >
                    <p className="text-[10px] uppercase tracking-wider text-emerald-400/80 font-semibold mb-1">Sort Code</p>
                    <p className="text-white font-mono font-bold text-xl sm:text-2xl tracking-widest">{siteSettings.bankTransferSortCode}</p>
                    <p className="text-[10px] text-gray-500 mt-1">Tap to copy</p>
                  </button>
                )}
                {siteSettings.bankTransferAccountNumber && (
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(siteSettings.bankTransferAccountNumber || '')}
                    className="w-full text-left bg-[var(--sf-bg,#060f1e)] border border-white/15 hover:border-emerald-500/50 rounded-xl px-4 py-3 transition-colors"
                  >
                    <p className="text-[10px] uppercase tracking-wider text-emerald-400/80 font-semibold mb-1">Account Number</p>
                    <p className="text-white font-mono font-bold text-xl sm:text-2xl tracking-widest">{siteSettings.bankTransferAccountNumber}</p>
                    <p className="text-[10px] text-gray-500 mt-1">Tap to copy</p>
                  </button>
                )}
              </div>

              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">
                <p className="text-[10px] uppercase tracking-wider text-amber-300 font-semibold mb-1">Payment Reference (important)</p>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(bankTransferRef)}
                  className="w-full text-left"
                >
                  <p className="text-white font-mono font-bold text-lg sm:text-xl tracking-widest break-all">{bankTransferRef}</p>
                  <p className="text-[10px] text-amber-200/80 mt-1">Use this as the payment reference so we can match your transfer · Tap to copy</p>
                </button>
              </div>
            </div>
          )}

          <div className="bg-[var(--sf-card,#0b1a30)] border border-white/10 rounded-xl p-4 mb-6 text-left text-sm">
            <div className="flex justify-between mb-1"><span className="text-gray-400">Name</span><span className="text-white">{form.firstName} {form.lastName}</span></div>
            <div className="flex justify-between mb-1"><span className="text-gray-400">Email</span><span className="text-white break-all">{form.email}</span></div>
            <div className="flex justify-between border-t border-white/10 pt-2 mt-2"><span className="text-gray-400">Amount due</span><span className="text-amber-400 font-bold">£{confirmedTotal || total}</span></div>
          </div>

          {addressLine1 && (
            <div className="bg-[var(--sf-card,#0b1a30)] border border-white/10 rounded-xl p-4 mb-6 text-left text-sm">
              <div className="flex items-center justify-between mb-2">
                <p className="text-[10px] uppercase tracking-wider text-emerald-400/80 font-semibold">Delivery Address</p>
                {form.country && form.country !== 'United Kingdom' && (
                  <span className="text-[10px] uppercase tracking-wider text-gray-500">
                    {shortPostcodeLabel(form.country)} {form.postcode}
                  </span>
                )}
              </div>
              <address className="not-italic text-white leading-relaxed">
                {formatShippingAddressLines({
                  firstName: form.firstName,
                  lastName: form.lastName,
                  address: addressLine1,
                  city: form.city,
                  postcode: form.postcode,
                  country: form.country,
                }).map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </address>
            </div>
          )}

          <div className="space-y-3">
            <Link to="/products" className="block w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-medium transition-colors text-center">
              Continue Shopping
            </Link>
            {firebaseUser && !firebaseUser.isAnonymous && (
              <Link to="/account" className="block w-full py-3 bg-white/5 hover:bg-white/10 text-gray-300 rounded-xl font-medium transition-colors text-center border border-white/10">
                View My Orders
              </Link>
            )}
          </div>
        </div>
      </section>
    );
  }

  // ── Step summary labels ──
  const step1Summary = form.firstName ? `${form.firstName} ${form.lastName} · ${form.email}` : null;
  const step2Summary = addressLine1
    ? formatShippingAddressInline({ address: addressLine1, city: form.city, postcode: form.postcode, country: form.country })
    : null;

  if (checkoutPaused) {
    return (
      <section id="checkout" data-checkout-scope className="min-h-screen bg-[var(--sf-bg,#060f1e)] flex items-center justify-center px-4 py-16">
        <NoCacheHead title="Checkout — PH Labs" />
        <div className="w-full max-w-lg text-center bg-slate-900 border border-slate-700 rounded-lg p-8">
          <h1 className="text-2xl font-bold text-white">Checkout temporarily unavailable</h1>
          <p className="text-slate-300 mt-3">
            We're not taking new orders at the moment. Your basket is saved — please check back soon.
          </p>
        </div>
      </section>
    );
  }

  return (
    <>
    <NoCacheHead title="Checkout — PH Labs" />
    <SonnerToaster position="top-center" richColors closeButton />
    <section id="checkout" data-checkout-scope className="min-h-screen bg-[var(--sf-bg,#060f1e)] pt-20 pb-16">
      <div className="max-w-5xl mx-auto px-4">

        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <button
            onClick={() => navigate(-1)}
            className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
            aria-label="Go back"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h1 className="text-xl font-bold text-white">Checkout</h1>
        </div>

        {/* Empty cart */}
        {cart.length === 0 && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-6 text-center mb-8">
            <ShoppingCart className="w-8 h-8 text-amber-400 mx-auto mb-3" />
            <p className="text-amber-300 font-medium mb-4">Your cart is empty</p>
            <Link to="/products" className="inline-block px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-medium transition-colors">
              Browse Products
            </Link>
          </div>
        )}

        {cart.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6">

            {/* ── LEFT: Steps ── */}
            <div className="space-y-3">

              {/* Progress bar */}
              <div className="flex items-center gap-0 mb-6">
                {STEPS.map((step, i) => {
                  const done = completedSteps.has(step.id);
                  const active = currentStep === step.id;
                  return (
                    <div key={step.id} className="flex items-center flex-1">
                      <button
                        onClick={() => goToStep(step.id)}
                        className={`flex items-center gap-2 text-xs font-medium transition-colors ${active ? 'text-white' : done ? 'text-emerald-400 cursor-pointer' : 'text-gray-600 cursor-default'}`}
                        disabled={!done && !active && step.id > currentStep}
                        aria-label={`Go to step ${step.id}: ${step.label}`}
                      >
                        <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold border transition-all ${active ? 'bg-emerald-500 border-emerald-500 text-white' : done ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400' : 'border-white/15 text-gray-600'}`}>
                          {done ? <Check className="w-3 h-3" /> : step.id}
                        </span>
                        <span className="hidden sm:block">{step.label}</span>
                      </button>
                      {i < STEPS.length - 1 && (
                        <div className={`flex-1 h-px mx-3 transition-colors ${done ? 'bg-emerald-500/50' : 'bg-white/10'}`} />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Research disclaimer */}
              <div className="flex items-start gap-3 bg-amber-500/8 border border-amber-500/25 rounded-xl p-3">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <p className="text-amber-300/80 text-xs">
                  All compounds are sold strictly for research purposes only. Not for human consumption.
                </p>
              </div>

              {/* Outdated cart banner — shown when legacy ids were migrated
                  or when the server reports unknown/stale products. */}
              {cartStale && (
                <div className="flex items-start gap-3 bg-amber-500/10 border border-amber-500/40 rounded-xl p-3">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="text-amber-200 text-sm font-medium">
                      Your cart was saved with outdated product data
                    </p>
                    <p className="text-amber-300/80 text-xs mt-1">
                      We've refreshed it with the latest prices and variants. Please review your items before placing the order, or reload your cart to pull the newest data.
                    </p>
                    <div className="flex flex-wrap gap-2 mt-2">
                      <button
                        type="button"
                        onClick={() => { window.location.reload(); }}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors"
                      >
                        Reload cart
                      </button>
                      <Link
                        to="/products"
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-500/40 text-amber-200 hover:bg-amber-500/10 transition-colors"
                      >
                        Back to shop
                      </Link>
                      <button
                        type="button"
                        onClick={() => setCartStale(false)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg text-amber-300/70 hover:text-amber-200 transition-colors"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Pre-flight validation findings (price drift / missing variants
                  / out of stock) — shown before the user reaches the pay step. */}
              {preflightIssues.length > 0 && (
                <div id="checkout-validation-banner" className="flex items-start gap-3 bg-red-500/10 border border-red-500/40 rounded-xl p-3 transition-shadow">
                  <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="text-red-300 text-sm font-medium">
                      We found {preflightIssues.length === 1 ? 'an issue' : `${preflightIssues.length} issues`} with your cart
                    </p>
                    <ul className="mt-1.5 space-y-1 text-red-300/85 text-xs list-disc pl-4">
                      {preflightIssues.map((issue, idx) => (
                        <li key={`${issue.productId}-${issue.variantId ?? ''}-${idx}`}>
                          {issue.message}
                        </li>
                      ))}
                    </ul>
                    <p className="text-red-300/70 text-[11px] mt-2">
                      Please update your cart on the product page before placing the order.
                    </p>
                  </div>
                </div>
              )}

              {/* Subtle live indicator while pre-flight check runs */}
              {preflightChecking && preflightIssues.length === 0 && (
                <p className="text-slate-500 text-[11px]">Verifying live prices and stock…</p>
              )}
              {preflightOk && !preflightChecking && cart.length > 0 && (
                <p className="text-emerald-400/80 text-[11px] flex items-center gap-1.5">
                  <Check className="w-3 h-3" /> Prices and stock verified
                </p>
              )}


              {/* Stock errors */}
              {errors.stock && (
                <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/30 rounded-xl p-3">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <p className="text-red-400 text-sm">{errors.stock}</p>
                </div>
              )}

              {/* Login error */}
              {loginError && (
                <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/30 rounded-xl p-3">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <p className="text-red-400 text-sm">{loginError}</p>
                </div>
              )}

              {/* Pay by Bank (Fena) live status */}
              {(form.paymentMethod === 'pay_by_bank' || form.paymentMethod === 'wallid') && fenaStep !== 'idle' && fenaStep !== 'failed' && (
                <div className="flex items-start gap-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3">
                  <div className="w-4 h-4 mt-0.5 shrink-0 rounded-full border-2 border-emerald-400 border-t-transparent animate-spin" />
                  <div className="flex-1 min-w-0 text-sm">
                    <p className="text-emerald-300 font-medium">
                      {fenaStep === 'creating-order' && 'Creating your order…'}
                      {fenaStep === 'creating-link' && 'Order created. Generating secure Pay by Bank link…'}
                      {fenaStep === 'redirecting' && 'Redirecting you to your bank…'}
                    </p>
                    <p className="text-emerald-300/70 text-xs mt-0.5">
                      {fenaStep === 'creating-order' && 'Reserving stock and locking the total in £.'}
                      {fenaStep === 'creating-link' && (
                        <>Order ref <span className="font-mono">{fenaOrderId || '…'}</span>. Talking to {activePayByBankName}.</>
                      )}
                      {fenaStep === 'redirecting' && (
                        <>After you approve in your banking app, you'll come back to <span className="font-mono">/payment/success</span> and we'll wait for the bank webhook to mark the order as paid.</>
                      )}
                    </p>
                  </div>
                </div>
              )}

              {/* ── Always-visible Discount Code ── */}
              <div className="rounded-2xl border border-emerald-500/20 bg-[var(--sf-card,#0b1a30)] p-4">
                <label htmlFor="promoCodeTop" className="block text-xs font-medium text-gray-300 mb-1.5 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-emerald-400" /> Discount Code
                </label>
                {appliedCoupon ? (
                  <div className="flex items-center justify-between bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3 py-2.5">
                    <div className="flex flex-col">
                      <span className="text-emerald-400 text-sm font-semibold flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5" /> {appliedCoupon.code} applied
                      </span>
                      <span className="text-emerald-300/80 text-[11px]">
                        {appliedCoupon.type === 'percentage' && `${appliedCoupon.value}% off subtotal`}
                        {appliedCoupon.type === 'fixed' && `£${appliedCoupon.value.toFixed(2)} off`}
                        {appliedCoupon.type === 'free_shipping' && 'Free shipping'}
                      </span>
                    </div>
                    <button
                      onClick={() => { setAppliedCoupon(null); setCouponCode(''); setCouponError(''); }}
                      aria-label="Remove discount code"
                      className="text-gray-400 hover:text-white transition-colors p-1"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input
                      id="promoCodeTop"
                      type="text"
                      value={couponCode}
                      onChange={e => { setCouponCode(e.target.value.toUpperCase()); setCouponError(''); }}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleApplyCoupon(); } }}
                      placeholder="Enter code"
                      style={{ ...inputStyle(!!couponError), flex: 1, padding: '10px 14px' }}
                    />
                    <button
                      type="button"
                      onClick={handleApplyCoupon}
                      disabled={couponLoading || !couponCode.trim()}
                      className="px-5 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-[10px] transition-colors shrink-0"
                    >
                      {couponLoading ? '...' : 'Apply'}
                    </button>
                  </div>
                )}
                {couponError && <p className="text-red-400 text-xs mt-1.5">{couponError}</p>}
              </div>

              {/* ── STEP 1: Personal Details ── */}
              <div
                ref={el => { stepRefs.current[1] = el; }}
                className={`rounded-2xl border transition-all overflow-hidden ${currentStep === 1 ? 'border-emerald-500/30 bg-[var(--sf-card,#0b1a30)]' : completedSteps.has(1) ? 'border-white/[0.07] bg-[var(--sf-card,#0b1a30)]' : 'border-white/[0.05] bg-[var(--sf-bg,#080f1e)]'}`}
              >
                {/* Step header */}
                <button
                  className="w-full flex items-center justify-between px-5 py-4 text-left"
                  onClick={() => goToStep(1)}
                  aria-expanded={currentStep === 1}
                >
                  <div className="flex items-center gap-3">
                    <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border ${currentStep === 1 ? 'bg-emerald-500 border-emerald-500 text-white' : completedSteps.has(1) ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400' : 'border-white/15 text-gray-400'}`}>
                      {completedSteps.has(1) ? <Check className="w-3.5 h-3.5" /> : '1'}
                    </span>
                    <div>
                      <p className={`text-sm font-semibold ${currentStep === 1 ? 'text-white' : completedSteps.has(1) ? 'text-gray-300' : 'text-gray-400'}`}>Your Details</p>
                      {completedSteps.has(1) && step1Summary && currentStep !== 1 && (
                        <p className="text-xs text-gray-400 truncate max-w-[240px]">{step1Summary}</p>
                      )}
                    </div>
                  </div>
                  {completedSteps.has(1) && currentStep !== 1 && (
                    <span className="text-xs text-emerald-400 font-medium">Edit</span>
                  )}
                </button>

                {/* Step body */}
                {currentStep === 1 && (
                  <div className="px-5 pb-5 space-y-4">
                    {!firebaseUser && (
                      <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-lg border-2 border-emerald-500 bg-emerald-500/10 px-2 py-2.5 text-center">
                          <p className="text-sm font-semibold text-white">Guest</p>
                          <p className="text-[11px] text-emerald-300">No account needed</p>
                        </div>
                        <Link to="/login" className="rounded-lg border-2 border-slate-700 px-2 py-2.5 text-center hover:border-emerald-500">
                          <p className="text-sm font-semibold text-white">Sign in</p>
                          <p className="text-[11px] text-gray-400">Faster checkout</p>
                        </Link>
                        <Link to="/register" className="rounded-lg border-2 border-slate-700 px-2 py-2.5 text-center hover:border-emerald-500">
                          <p className="text-sm font-semibold text-white">Register</p>
                          <p className="text-[11px] text-gray-400">Create account</p>
                        </Link>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="firstName" className="block text-xs font-medium text-gray-300 mb-1">First Name <span className="text-red-400">*</span></label>
                        <input id="firstName" type="text" autoComplete="given-name" value={form.firstName} onChange={e => setField('firstName', e.target.value)} placeholder="James" style={inputStyle(!!errors.firstName)} />
                        {errors.firstName && <p className="text-red-400 text-xs mt-1">{errors.firstName}</p>}
                      </div>
                      <div>
                        <label htmlFor="lastName" className="block text-xs font-medium text-gray-300 mb-1">Last Name <span className="text-red-400">*</span></label>
                        <input id="lastName" type="text" autoComplete="family-name" value={form.lastName} onChange={e => setField('lastName', e.target.value)} placeholder="Smith" style={inputStyle(!!errors.lastName)} />
                        {errors.lastName && <p className="text-red-400 text-xs mt-1">{errors.lastName}</p>}
                      </div>
                    </div>

                    <div>
                      <label htmlFor="email" className="block text-xs font-medium text-gray-300 mb-1">Email Address <span className="text-red-400">*</span></label>
                      <div className="relative">
                        <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                        <input id="email" type="email" autoComplete="email" value={form.email} onChange={e => setField('email', e.target.value)} placeholder="james@example.com" style={iconInputStyle(!!errors.email)} />
                      </div>
                      {errors.email && <p className="text-red-400 text-xs mt-1">{errors.email}</p>}
                    </div>

                    <div>
                      <label htmlFor="phone" className="block text-xs font-medium text-gray-300 mb-1">Phone <span className="text-gray-400 font-normal">(optional)</span></label>
                      <div className="relative">
                        <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                        <input id="phone" type="tel" autoComplete="tel" value={form.phone} onChange={e => setField('phone', e.target.value)} placeholder="07911 123456" style={iconInputStyle(!!errors.phone)} />
                      </div>
                      {errors.phone && <p className="text-red-400 text-xs mt-1">{errors.phone}</p>}
                    </div>

                    {/* Create account option */}
                    {!firebaseUser && (
                      <label className="flex items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.createAccount}
                          onChange={e => setField('createAccount', e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-white/20 bg-white/5 text-emerald-500 focus:ring-emerald-500 focus:ring-1 cursor-pointer"
                        />
                        <span className="text-xs text-gray-300">Save details for faster checkout next time</span>
                      </label>
                    )}
                    {form.createAccount && !firebaseUser && (
                      <div>
                        <label htmlFor="password" className="block text-xs font-medium text-gray-300 mb-1">Create Password <span className="text-red-400">*</span></label>
                        <div className="relative">
                          <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                          <input id="password" type="password" autoComplete="new-password" value={form.password} onChange={e => setField('password', e.target.value)} placeholder="Min 8 characters" style={iconInputStyle(!!errors.password)} />
                        </div>
                        {errors.password && <p className="text-red-400 text-xs mt-1">{errors.password}</p>}
                      </div>
                    )}

                    <button
                      onClick={() => advanceStep(1)}
                      className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2"
                    >
                      Continue to Delivery <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* ── STEP 2: Delivery ── */}
              <div
                ref={el => { stepRefs.current[2] = el; }}
                className={`rounded-2xl border transition-all overflow-hidden ${currentStep === 2 ? 'border-emerald-500/30 bg-[var(--sf-card,#0b1a30)]' : completedSteps.has(2) ? 'border-white/[0.07] bg-[var(--sf-card,#0b1a30)]' : 'border-white/[0.05] bg-[var(--sf-bg,#080f1e)]'}`}
              >
                <button
                  className="w-full flex items-center justify-between px-5 py-4 text-left"
                  onClick={() => goToStep(2)}
                  aria-expanded={currentStep === 2}
                  disabled={!completedSteps.has(1) && currentStep < 2}
                >
                  <div className="flex items-center gap-3">
                    <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border ${currentStep === 2 ? 'bg-emerald-500 border-emerald-500 text-white' : completedSteps.has(2) ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400' : 'border-white/15 text-gray-400'}`}>
                      {completedSteps.has(2) ? <Check className="w-3.5 h-3.5" /> : '2'}
                    </span>
                    <div>
                      <p className={`text-sm font-semibold ${currentStep === 2 ? 'text-white' : completedSteps.has(2) ? 'text-gray-300' : 'text-gray-400'}`}>Delivery Address</p>
                      {completedSteps.has(2) && step2Summary && currentStep !== 2 && (
                        <p className="text-xs text-gray-400 truncate max-w-[240px]">{step2Summary}</p>
                      )}
                    </div>
                  </div>
                  {completedSteps.has(2) && currentStep !== 2 && (
                    <span className="text-xs text-emerald-400 font-medium">Edit</span>
                  )}
                </button>

                {currentStep === 2 && (
                  <div className="px-5 pb-5 space-y-4">
                    {/* Field order: postcode → house number → street → city.
                        Matches how UK shoppers (and Royal Mail labels) read an
                        address, and lets the postcode lookup fill the rest. */}
                    <div>
                      <label htmlFor="postcode" className="block text-xs font-medium text-gray-300 mb-1">
                        {form.country === 'Germany' ? 'PLZ (Postleitzahl)' : form.country === 'Poland' ? 'Kod pocztowy' : form.country === 'Ireland' ? 'Eircode' : 'Postcode'} <span className="text-red-400">*</span>
                      </label>
                      <input
                        id="postcode"
                        type="text"
                        autoComplete="postal-code"
                        value={form.postcode}
                        onChange={e => {
                          const raw = e.target.value;
                          if (form.country === 'Germany') {
                            setField('postcode', raw.replace(/\D/g, '').slice(0, 5));
                          } else if (form.country === 'Poland') {
                            // NN-NNN format — keep digits + optional single dash.
                            const digits = raw.replace(/\D/g, '').slice(0, 5);
                            setField('postcode', digits.length > 2 ? `${digits.slice(0, 2)}-${digits.slice(2)}` : digits);
                          } else {
                            setField('postcode', raw.toUpperCase());
                          }
                        }}
                        placeholder={form.country === 'Germany' ? '10115' : form.country === 'Poland' ? '00-001' : form.country === 'Ireland' ? 'D02 XY45' : 'SW1A 1AA'}
                        inputMode={form.country === 'Germany' || form.country === 'Poland' ? 'numeric' : 'text'}
                        style={inputStyle(!!errors.postcode)}
                      />
                      {errors.postcode && <p className="text-red-400 text-xs mt-1">{errors.postcode}</p>}
                    </div>

                    {form.country === 'United Kingdom' && (
                      <PostcodeLookup
                        postcode={form.postcode}
                        house={form.houseNumber}
                        onHouseChange={value => setField('houseNumber', value)}
                        hideHouseInput
                        onApply={patch => {
                          if (patch.address) {
                            // A full PAF address already contains the number.
                            setForm(prev => ({ ...prev, address: patch.address!, houseNumber: '' }));
                            setErrors(prev => ({ ...prev, address: '' }));
                          }
                          if (patch.city) setField('city', patch.city);
                        }}
                      />
                    )}

                    {form.country === 'United Kingdom' && (
                      <div>
                        <p className="text-xs font-medium text-gray-300 mb-2">Does your home have a house number?</p>
                        <div className="grid grid-cols-2 gap-2">
                          {([
                            { value: false, label: HAS_HOUSE_NUMBER_OPTION_LABEL, hint: HAS_HOUSE_NUMBER_OPTION_HINT },
                            { value: true, label: NO_HOUSE_NUMBER_OPTION_LABEL, hint: NO_HOUSE_NUMBER_OPTION_HINT },
                          ] as const).map(opt => {
                            const isSelected = form.addressNoHouseNumber === opt.value;
                            return (
                              <button
                                key={String(opt.value)}
                                type="button"
                                onClick={() => {
                                  setForm(prev => ({
                                    ...prev,
                                    addressNoHouseNumber: opt.value,
                                    // Selecting "no number" clears any placeholder like 0.
                                    houseNumber: opt.value ? '' : prev.houseNumber,
                                  }));
                                  setErrors(prev => ({ ...prev, address: '' }));
                                }}
                                aria-pressed={isSelected}
                                className={`px-3 py-2.5 rounded-xl border text-left transition-all duration-200 ${isSelected ? 'border-emerald-500/60 bg-emerald-500/10' : 'border-white/10 bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.04]'}`}
                              >
                                <p className={`text-xs font-semibold ${isSelected ? 'text-white' : 'text-gray-300'}`}>{opt.label}</p>
                                <p className="text-[11px] text-gray-400 mt-0.5">{opt.hint}</p>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className={`grid grid-cols-1 gap-3 ${form.addressNoHouseNumber && form.country === 'United Kingdom' ? '' : 'sm:grid-cols-[minmax(0,9rem)_1fr]'}`}>
                      {!(form.addressNoHouseNumber && form.country === 'United Kingdom') && (
                      <div>
                        <label htmlFor="houseNumber" className="block text-xs font-medium text-gray-300 mb-1">
                          House no. / name {form.country === 'United Kingdom' && !form.addressNoHouseNumber && <span className="text-red-400">*</span>}
                        </label>
                        <input
                          id="houseNumber"
                          type="text"
                          autoComplete="address-line2"
                          value={form.houseNumber}
                          onChange={e => {
                            const value = e.target.value.slice(0, 40);
                            setField('houseNumber', value);
                            setErrors(prev => ({
                              ...prev,
                              address: /^0+[a-z]?$/i.test(value.trim())
                                ? '"0" is not a house number — pick "No house number" above and enter the property name'
                                : '',
                            }));
                          }}
                          placeholder="42"
                          style={inputStyle(!!errors.address && !form.address.trim())}
                        />
                      </div>
                      )}
                      <div>
                        <label htmlFor="address" className="block text-xs font-medium text-gray-300 mb-1">Street Address <span className="text-red-400">*</span></label>
                        <div className="relative">
                          <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                          <input id="address" type="text" autoComplete="street-address" value={form.address} onChange={e => setField('address', e.target.value)} placeholder="Baker Street, Flat 3" style={iconInputStyle(!!errors.address)} />
                        </div>
                      </div>
                    </div>
                    {errors.address && <p className="text-red-400 text-xs -mt-2">{errors.address}</p>}

                    {form.country === 'United Kingdom' && form.addressNoHouseNumber && (
                      <p className="text-xs text-gray-400 -mt-1">
                        No house number — make sure the street field contains the full property name (e.g. <span className="text-gray-300">Rose Cottage, High Street</span>) so Royal Mail can find it.
                      </p>
                    )}

                    <div>
                      <label htmlFor="city" className="block text-xs font-medium text-gray-300 mb-1">City / Town <span className="text-red-400">*</span></label>
                      <input id="city" type="text" autoComplete="address-level2" value={form.city} onChange={e => setField('city', e.target.value)} placeholder={form.country === 'Germany' ? 'Berlin' : form.country === 'Poland' ? 'Warszawa' : 'London'} style={inputStyle(!!errors.city)} />
                      {errors.city && <p className="text-red-400 text-xs mt-1">{errors.city}</p>}
                    </div>


                    <div>
                      <label htmlFor="country" className="block text-xs font-medium text-gray-300 mb-1">Country <span className="text-red-400">*</span></label>
                      <select
                        id="country"
                        value={form.country}
                        onChange={e => {
                          const next = e.target.value;
                          // Reset postcode when switching country families to avoid stale format errors.
                          setForm(prev => ({ ...prev, country: next, postcode: '' }));
                          setErrors(prev => ({ ...prev, postcode: '', country: '' }));
                        }}
                        style={{ ...inputStyle(!!errors.country), appearance: 'none' }}
                      >
                        <option value="United Kingdom">United Kingdom</option>
                        <option value="Germany">Germany (Deutschland)</option>
                        <option value="Poland">Poland (Polska)</option>
                        <option value="Ireland">Ireland</option>
                        <option value="Other">Other</option>
                      </select>
                      {errors.country && <p className="text-red-400 text-xs mt-1">{errors.country}</p>}
                    </div>

                    {/* Shipping method */}
                    <div>
                      <p className="text-xs font-medium text-gray-300 mb-2">Shipping Method</p>
                      <div className="space-y-2">
                        {visibleShippingOptions.map(opt => {
                          const isSelected = form.shippingMethod === opt.id;
                          const isFreeStd = opt.id === 'standard' && isFreeShipping;
                          return (
                            <label
                              key={opt.id}
                              className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border cursor-pointer transition-all duration-200 ${isSelected ? 'border-emerald-500/60 bg-emerald-500/10' : 'border-white/10 bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.04]'}`}
                            >
                              <div className="flex items-center gap-3">
                                <input
                                  type="radio"
                                  name="shippingMethod"
                                  value={opt.id}
                                  checked={isSelected}
                                  onChange={() => setField('shippingMethod', opt.id)}
                                  className="sr-only"
                                />
                                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all duration-200 ${isSelected ? 'border-emerald-500 bg-emerald-500' : 'border-white/30 bg-white/5'}`}>
                                  {isSelected && <div className="w-2 h-2 rounded-full bg-white" />}
                                </div>
                                <div>
                                  <p className="text-sm text-white font-medium">{opt.label}</p>
                                  <p className="text-xs text-gray-400">
                                    {opt.desc}
                                    {opt.id === 'next_day_12' && nextDayEligibility.expectedDeliveryDate && (
                                      <span className="text-emerald-300/80"> · Arrives {formatLondonDate(nextDayEligibility.expectedDeliveryDate)} by 12 PM</span>
                                    )}
                                  </p>
                                </div>
                              </div>
                              <span className={`text-sm font-semibold shrink-0 ${isFreeStd ? 'text-emerald-400' : 'text-white'}`}>
                                {isFreeStd ? 'FREE' : `£${opt.price.toFixed(2)}`}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      {isUkAddress && !nextDayEligibility.qualifies && (
                        <p className="text-xs text-amber-300/80 mt-2">
                          Next Day by 12 PM not available for this order. Order before 11:30 AM Mon–Fri (UK time, excl. bank holidays).
                        </p>
                      )}
                      {isFreeShipping && (
                        <p className="text-xs text-emerald-400 mt-2 flex items-center gap-1">
                          <Check className="w-3 h-3" /> Free standard shipping on orders over £50
                        </p>
                      )}
                      {errors.shippingMethod && (
                        <p className="text-red-400 text-xs mt-2">{errors.shippingMethod}</p>
                      )}
                    </div>

                    <button
                      onClick={() => advanceStep(2)}
                      className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2"
                    >
                      Continue to Payment <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* ── STEP 3: Payment ── */}
              <div
                ref={el => { stepRefs.current[3] = el; }}
                className={`rounded-2xl border transition-all overflow-hidden ${currentStep === 3 ? 'border-emerald-500/30 bg-[var(--sf-card,#0b1a30)]' : 'border-white/[0.05] bg-[var(--sf-bg,#080f1e)]'}`}
              >
                <button
                  className="w-full flex items-center justify-between px-5 py-4 text-left"
                  onClick={() => goToStep(3)}
                  aria-expanded={currentStep === 3}
                  disabled={currentStep < 3 && !completedSteps.has(2)}
                >
                  <div className="flex items-center gap-3">
                    <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border ${currentStep === 3 ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-white/15 text-gray-400'}`}>
                      3
                    </span>
                    <p className={`text-sm font-semibold ${currentStep === 3 ? 'text-white' : 'text-gray-400'}`}>Payment</p>
                  </div>
                </button>

                {currentStep === 3 && (
                  <div className="px-5 pb-5 space-y-4">
                    {/* Payment method selector — Pay-by-Bank only when an Open Banking gateway is enabled */}
                    <PaymentMethodOptions
                      options={paymentOptions}
                      wallidEnabled={wallidEnabled}
                      peptidepayEnabled={peptidepayEnabled}
                      brokkrpayEnabled={brokkrpayEnabled}
                      nowpaymentsEnabled={nowpaymentsEnabled}
                      tideEnabled={tideEnabled}
                      manualEnabled={manualTransferEnabled}




                      value={form.paymentMethod}
                      onChange={(v) => setField('paymentMethod', v)}
                    />

                    {errors.paymentMethod && (
                      <p className="text-red-400 text-sm flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        {errors.paymentMethod}
                      </p>
                    )}

                    {/* Discount code */}
                    <div>
                      <label htmlFor="promoCode" className="block text-xs font-medium text-gray-300 mb-1.5 flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 text-emerald-400" /> Discount Code
                      </label>
                      {appliedCoupon ? (
                        <div className="flex items-center justify-between bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3 py-2.5">
                          <div className="flex flex-col">
                            <span className="text-emerald-400 text-sm font-semibold flex items-center gap-1.5">
                              <Check className="w-3.5 h-3.5" /> {appliedCoupon.code} applied
                            </span>
                            <span className="text-emerald-300/80 text-[11px]">
                              {appliedCoupon.type === 'percentage' && `${appliedCoupon.value}% off subtotal`}
                              {appliedCoupon.type === 'fixed' && `£${appliedCoupon.value.toFixed(2)} off`}
                              {appliedCoupon.type === 'free_shipping' && 'Free shipping'}
                            </span>
                          </div>
                          <button
                            onClick={() => { setAppliedCoupon(null); setCouponCode(''); setCouponError(''); }}
                            aria-label="Remove discount code"
                            className="text-gray-400 hover:text-white transition-colors p-1"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          <input
                            id="promoCode"
                            type="text"
                            value={couponCode}
                            onChange={e => { setCouponCode(e.target.value.toUpperCase()); setCouponError(''); }}
                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleApplyCoupon(); } }}
                            placeholder="Enter code"
                            style={{ ...inputStyle(!!couponError), flex: 1, padding: '10px 14px' }}
                          />
                          <button
                            type="button"
                            onClick={handleApplyCoupon}
                            disabled={couponLoading || !couponCode.trim()}
                            className="px-5 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-[10px] transition-colors shrink-0"
                          >
                            {couponLoading ? '...' : 'Apply'}
                          </button>
                        </div>
                      )}
                      {couponError && <p className="text-red-400 text-xs mt-1.5">{couponError}</p>}
                    </div>

                    {/* Totals (with discount breakdown) */}
                    <div className="bg-[var(--sf-bg,#060f1e)] border border-white/[0.07] rounded-xl p-4 space-y-1.5 text-xs">
                      <div className="flex justify-between text-gray-400">
                        <span>Subtotal</span><span className="text-white">£{subtotal.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-gray-400">
                        <span>Shipping</span>
                        <span className={shippingPending ? 'text-gray-400' : shippingCost === 0 ? 'text-emerald-400' : 'text-white'}>
                          {shippingLabel}
                        </span>
                      </div>
                      {showFreeGift && (
                        <FreeGiftPicker
                          eligible={eligibleGiftList}
                          selectedId={selectedGift?.id ?? null}
                          onSelect={setSelectedGiftId}
                        />
                      )}
                      {couponDiscount > 0 && (
                        <div className="flex justify-between text-emerald-400">
                          <span>Discount ({appliedCoupon?.code})</span>
                          <span>−£{couponDiscount.toFixed(2)}</span>
                        </div>
                      )}
                      {bundle.amount > 0 && (
                        <div className="flex justify-between text-emerald-400">
                          <span>Bundle saving ({bundle.percent}%)</span>
                          <span>−£{bundle.amount.toFixed(2)}</span>
                        </div>
                      )}
                      {couponFreeShipping && baseShipping > 0 && (
                        <div className="flex justify-between text-emerald-400">
                          <span>Free shipping ({appliedCoupon?.code})</span>
                          <span>−£{baseShipping.toFixed(2)}</span>
                        </div>
                      )}
                      <div className="flex justify-between items-baseline pt-2 mt-1 border-t border-white/10">
                        <span className="text-white font-semibold text-sm">Total</span>
                        <span className="flex items-baseline gap-2">
                          {hasDiscount && originalTotal.toFixed(2) !== total && (
                            <span className="text-gray-400 text-xs line-through">£{originalTotal.toFixed(2)}</span>
                          )}
                          <span className="text-white font-bold text-base">£{total}</span>
                        </span>
                      </div>
                    </div>


                    <div className="lg:hidden bg-[var(--sf-bg,#060f1e)] border border-white/[0.07] rounded-xl p-4">
                      <button
                        onClick={() => setSummaryExpanded(v => !v)}
                        className="w-full flex items-center justify-between text-sm font-semibold text-white"
                      >
                        <span>Order Summary ({totalItems} item{totalItems !== 1 ? 's' : ''})</span>
                        <span className="text-emerald-400">£{total}</span>
                      </button>
                    </div>

                    {/* Optional order notes / special instructions */}
                    <div>
                      <label htmlFor="customerNote" className="block text-xs font-semibold text-white mb-1.5">
                        Order notes <span className="text-[var(--sf-text2,#9cb8d9)] font-normal">(optional)</span>
                      </label>
                      <textarea
                        id="customerNote"
                        value={form.customerNote}
                        onChange={e => setField('customerNote', e.target.value.slice(0, 500))}
                        maxLength={500}
                        rows={3}
                        placeholder="Special delivery instructions, PO number, or any requirements for our team."
                        style={{ ...inputStyle(false), resize: 'vertical', minHeight: '76px', fontFamily: 'inherit' }}
                      />
                      <p className="text-[10px] text-[var(--sf-muted,#7a96bf)] mt-1 text-right">{form.customerNote.length}/500</p>
                    </div>

                    {/* Age verification 18+ — UK compliance */}
                    <label className="flex items-start gap-3 cursor-pointer group">
                      <div className="relative flex items-center justify-center w-6 h-6 mt-0.5 shrink-0">
                        <input
                          type="checkbox"
                          id="ageVerified"
                          checked={form.ageVerified}
                          onChange={e => setField('ageVerified', e.target.checked)}
                          className="peer absolute w-full h-full opacity-0 cursor-pointer z-10"
                        />
                        <div className="w-full h-full rounded-md bg-white/10 border-2 border-white/30 group-hover:border-emerald-400 peer-checked:bg-emerald-500 peer-checked:border-emerald-500 transition-all duration-200 flex items-center justify-center shadow-sm">
                          <Check className={`w-4 h-4 text-white font-bold stroke-[3px] transition-all duration-200 ${form.ageVerified ? 'scale-100 opacity-100' : 'scale-0 opacity-0'}`} />
                        </div>
                      </div>
                      <span className="text-xs text-gray-300 leading-relaxed">
                        I confirm I am <strong className="text-white">18 years of age or older</strong> and legally permitted to purchase laboratory research reagents in my jurisdiction.
                      </span>
                    </label>
                    {errors.age && <p className="text-red-400 text-xs">{errors.age}</p>}

                    {/* Terms */}
                    <label className="flex items-start gap-3 cursor-pointer group">
                      <div className="relative flex items-center justify-center w-6 h-6 mt-0.5 shrink-0">
                        <input
                          type="checkbox"
                          id="acceptedTerms"
                          checked={form.acceptedTerms}
                          onChange={e => setField('acceptedTerms', e.target.checked)}
                          className="peer absolute w-full h-full opacity-0 cursor-pointer z-10"
                        />
                        <div className="w-full h-full rounded-md bg-white/10 border-2 border-white/30 group-hover:border-emerald-400 peer-checked:bg-emerald-500 peer-checked:border-emerald-500 transition-all duration-200 flex items-center justify-center shadow-sm">
                          <Check className={`w-4 h-4 text-white font-bold stroke-[3px] transition-all duration-200 ${form.acceptedTerms ? 'scale-100 opacity-100' : 'scale-0 opacity-0'}`} />
                        </div>
                      </div>
                      <span className="text-xs text-gray-300 leading-relaxed">
                        I confirm I am a qualified researcher and that these products will be used for{' '}
                        <strong className="text-white">in-vitro laboratory research only</strong>.{' '}
                        I understand they are <strong className="text-white">Not For Human Or Veterinary Consumption</strong>,
                        are not drugs, food or supplements. I also understand that vials ship sealed with a tamper-evident closure and that{' '}
                        <strong className="text-white">opened vials cannot be returned</strong> under the sealed-goods hygiene exemption (UK CCR 2013 Reg. 28(3)); defective or damaged items remain fully refundable. I agree to the{' '}
                        <Link to="/terms-of-service" target="_blank" className="text-emerald-400 hover:text-emerald-300 underline font-medium">Terms & Conditions</Link>,{' '}
                        <Link to="/refund-policy" target="_blank" className="text-emerald-400 hover:text-emerald-300 underline">Refund Policy</Link>{' '}
                        and{' '}
                        <Link to="/privacy-policy" target="_blank" className="text-emerald-400 hover:text-emerald-300 underline">Privacy Policy</Link>.
                      </span>
                    </label>
                    {errors.terms && <p className="text-red-400 text-xs">{errors.terms}</p>}

                    {/* Place order button */}
                    <button
                      id="checkout-pay-button"
                      data-testid="checkout-pay-button"
                      type="button"
                      onClick={handlePayButtonActivate}
                      onTouchStart={(event) => {
                        if (payDisabled && !isPlacing) {
                          event.preventDefault();
                          handleDisabledPayClick();
                        }
                      }}
                      disabled={isPlacing}
                      aria-disabled={payDisabled}
                      style={payDisabled ? { opacity: 0.6, cursor: 'not-allowed' } : undefined}
                      className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl font-bold text-sm transition-colors flex items-center justify-center gap-2"
                    >
                      {isPlacing ? (
                        <>
                          <span
                            aria-hidden="true"
                            className="inline-block w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin"
                          />
                          Processing…
                        </>
                      ) : preflightIssues.length > 0 ? (
                        <>
                          <AlertTriangle className="w-4 h-4" /> Resolve cart issues to continue
                        </>
                      ) : preflightExhausted || preflightRetry ? (
                        // Preflight is flaky, but createOrder re-validates every
                        // price/stock line server-side, so we keep the button
                        // clickable and use non-blocking wording.
                        <>
                          <Lock className="w-4 h-4" /> {form.paymentMethod === 'pay_by_bank' || form.paymentMethod === 'wallid' ? `Pay by Bank — £${total}` : `Place Order — £${total}`}
                        </>
                      ) : (
                        <>
                          <Lock className="w-4 h-4" /> {form.paymentMethod === 'pay_by_bank' || form.paymentMethod === 'wallid' ? `Pay by Bank — £${total}` : `Place Order — £${total}`}
                        </>
                      )}
                    </button>
                    {disabledReasonMessage && !isPlacing && (
                      disabledReason === 'preflight_failed' ? (
                        // Non-blocking notice — the button is intentionally
                        // enabled; server re-validates prices at order create.
                        <p
                          data-testid="checkout-disabled-reason"
                          className="text-yellow-300 text-[14px] mt-2"
                        >
                          Heads up: {disabledReasonMessage} You can still place your order — we'll re-check prices when you pay.
                        </p>
                      ) : (
                        <p
                          data-testid="checkout-disabled-reason"
                          className="text-red-400 text-[14px] mt-2"
                        >
                          Cannot proceed: {disabledReasonMessage}
                        </p>
                      )
                    )}
                    {isPlacing && disabledReasonMessage && (
                      <p
                        data-testid="checkout-disabled-reason"
                        className="text-yellow-200 text-[14px] mt-2"
                      >
                        {disabledReasonMessage}
                      </p>
                    )}
                    {isPlacing && (
                      <div className="mt-3 rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3 text-sm text-yellow-100">
                        <p className="mb-3">
                          {pendingPaymentUrl
                            ? 'Payment page is ready. If your browser did not open it, tap Open payment.'
                            : 'Still waiting for the payment window. If nothing opened, cancel and try again.'}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {pendingPaymentUrl && (
                            <a
                              href={pendingPaymentUrl}
                              className="min-h-[44px] rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
                            >
                              Open payment
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => cancelPaymentAttempt('Payment attempt cancelled. Please try again. No payment has been taken.')}
                            className="min-h-[44px] rounded-lg border border-yellow-400/50 px-4 py-2 text-sm font-semibold text-yellow-50 hover:bg-yellow-400/10"
                          >
                            Cancel payment attempt
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Trust row */}
                    <div className="flex items-center justify-center gap-5 pt-1">
                      {[
                        { icon: Lock, label: 'SSL Secure', color: 'text-blue-400' },
                        { icon: BadgeCheck, label: '≥99% HPLC', color: 'text-emerald-400' },
                        { icon: Truck, label: 'UK Based', color: 'text-cyan-400' },
                      ].map(({ icon: Icon, label, color }) => (
                        <div key={label} className="flex items-center gap-1.5 text-xs text-gray-400">
                          <Icon className={`w-3.5 h-3.5 ${color}`} />
                          <span>{label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

            </div>

            {/* ── RIGHT: Order Summary ── */}
            <div className="hidden lg:block">
              <div className="sticky top-24 space-y-4">
                <div className="bg-[var(--sf-card,#0b1a30)] border border-white/[0.07] rounded-2xl p-5">
                  <h2 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
                    <ShoppingCart className="w-4 h-4 text-gray-400" />
                    Order Summary
                    <span className="ml-auto text-gray-400 text-xs font-normal">{totalItems} item{totalItems !== 1 ? 's' : ''}</span>
                  </h2>

                  {/* Items */}
                  <div className="space-y-3 mb-4">
                    {cart.map(item => {
                      const key = item.variantId ? `${item.id}-${item.variantId}` : String(item.id);
                      const imgSrc = safeImageSrc(item.image);
                      return (
                        <div key={key} className="flex gap-3">
                          <div className="w-14 h-14 rounded-lg overflow-hidden flex items-center justify-center bg-[var(--sf-bg,#030a14)] shrink-0 border border-white/5">
                            {imgSrc ? (
                              // codeql[js/xss] codeql[js/client-side-unvalidated-url-redirection] — URL whitelistowany przez safeImageSrc (http/https/względny/data:image)
                              <img src={imgSrc} alt={item.name} loading="lazy" width={56} height={56} className="w-full h-full object-contain" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center bg-gray-900">
                                <Package className="w-5 h-5 text-gray-600" />
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-white text-xs font-medium truncate">{item.name}</p>
                            {item.dosage && <p className="text-gray-400 text-xs">{item.dosage}</p>}
                            <div className="flex items-center gap-1.5 mt-1">
                              <button onClick={() => updateQty(key, -1)} aria-label="Decrease" className="w-5 h-5 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors">
                                <Minus className="w-2.5 h-2.5 text-gray-300" />
                              </button>
                              <span className="text-white text-xs w-4 text-center">{item.quantity}</span>
                              <button onClick={() => updateQty(key, 1)} aria-label="Increase" className="w-5 h-5 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors">
                                <Plus className="w-2.5 h-2.5 text-gray-300" />
                              </button>
                              <button onClick={() => removeItem(key)} aria-label="Remove" className="ml-1 w-5 h-5 rounded bg-red-500/10 hover:bg-red-500/20 flex items-center justify-center transition-colors">
                                <Trash2 className="w-2.5 h-2.5 text-red-400" />
                              </button>
                            </div>
                          </div>
                          <p className="text-white text-xs font-semibold shrink-0">£{(item.priceNum * item.quantity).toFixed(2)}</p>
                        </div>
                      );
                    })}
                  </div>

                  {/* Coupon */}
                  {appliedCoupon ? (
                    <div className="flex items-center justify-between bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-2 mb-3">
                      <span className="text-emerald-400 text-xs font-medium flex items-center gap-1.5">
                        <Tag className="w-3 h-3" /> {appliedCoupon.code}
                      </span>
                      <button
                        onClick={() => { setAppliedCoupon(null); setCouponCode(''); }}
                        aria-label="Remove coupon"
                        className="text-gray-400 hover:text-white transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex gap-2 mb-3">
                      <input
                        type="text"
                        value={couponCode}
                        onChange={e => { setCouponCode(e.target.value.toUpperCase()); setCouponError(''); }}
                        onKeyDown={e => e.key === 'Enter' && handleApplyCoupon()}
                        placeholder="Coupon code"
                        style={{ background: 'var(--sf-bg, #060f1e)', border: '1px solid var(--sf-line2, rgba(255,255,255,0.12))', color: 'var(--sf-text, #fff)', borderRadius: '8px', padding: '8px 12px', fontSize: '12px', outline: 'none', flex: 1 }}
                      />
                      <button
                        onClick={handleApplyCoupon}
                        disabled={couponLoading}
                        className="px-3 py-2 bg-white/10 hover:bg-white/20 text-white text-xs rounded-lg transition-colors disabled:opacity-50 shrink-0"
                      >
                        {couponLoading ? '...' : 'Apply'}
                      </button>
                    </div>
                  )}
                  {couponError && <p className="text-red-400 text-xs mb-3">{couponError}</p>}

                  {/* Totals */}
                  <div className="space-y-2 text-xs border-t border-white/[0.07] pt-3">
                    <div className="flex justify-between text-gray-400">
                      <span>Subtotal</span><span className="text-white">£{subtotal.toFixed(2)}</span>
                    </div>
                    {couponDiscount > 0 && (
                      <div className="flex justify-between text-emerald-400">
                        <span>Discount</span><span>−£{couponDiscount.toFixed(2)}</span>
                      </div>
                    )}
                    {bundle.amount > 0 && (
                      <div className="flex justify-between text-emerald-400">
                        <span>Bundle saving ({bundle.percent}%)</span><span>−£{bundle.amount.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-gray-400">
                      <span>Shipping</span>
                      <span className={shippingPending ? 'text-gray-400' : shippingCost === 0 ? 'text-emerald-400' : 'text-white'}>
                        {shippingLabel}
                      </span>
                    </div>
                    {showFreeGift && selectedGift && (
                      <div className="flex justify-between items-start gap-2 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-2.5 py-2">
                        <span className="text-emerald-300 text-[11px] font-semibold flex items-start gap-1.5">
                          <Tag className="w-3 h-3 mt-0.5 shrink-0" />
                          <span>
                            Free Gift: {selectedGift.title}
                            {selectedGift.description && (
                              <span className="block text-emerald-300/70 font-normal mt-0.5">{selectedGift.description}</span>
                            )}
                          </span>
                        </span>
                        <span className="text-emerald-300 text-[11px] font-semibold shrink-0">FREE</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-sm border-t border-white/10 pt-2 mt-1">
                      <span className="text-white">Total</span>
                      <span className="text-white">£{total}</span>
                    </div>
                  </div>
                </div>

                {/* Bundle saving progress (replaces the free-shipping bar;
                    the £50 free-delivery threshold itself is unchanged).
                    Values shown are the basket AFTER discounts. */}
                {cart.length > 0 && (bundle.nextTierPercent !== null || bundle.percent > 0) && (
                  <div className="bg-[var(--sf-card,#0b1a30)] border border-white/[0.07] rounded-xl p-4">
                    {bundle.percent > 0 && (
                      <p className="text-xs text-emerald-400 mb-1.5 font-semibold">
                        Bundle saving applied: −{bundle.percent}% (−£{bundle.amount.toFixed(2)})
                      </p>
                    )}
                    {bundle.suppressedByCoupon && (
                      <p className="text-[11px] text-gray-400 mb-1.5">
                        Bundle savings cannot be combined with a discount code — your code has been applied instead.
                      </p>
                    )}
                    {bundle.nextTierPercent !== null && bundle.unitsToNextTier !== null && bundle.unitsToNextTier > 0 && (
                      <p className="text-xs text-gray-400 mb-2">
                        Add <strong className="text-white">{bundle.unitsToNextTier} more product{bundle.unitsToNextTier === 1 ? '' : 's'}</strong> and save {bundle.nextTierPercent}%
                      </p>
                    )}
                    <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                        style={{ width: `${Math.min(100, (bundle.units / 3) * 100)}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-gray-500 mt-2">
                      Basket after discounts: £{Math.max(0, subtotal - discount).toFixed(2)}
                    </p>
                  </div>
                )}
              </div>
            </div>

          </div>
        )}

      </div>

      {bankWaiting && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-emerald-500/30 bg-[var(--sf-card,#0b1a30)] p-6 text-center shadow-2xl">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15">
              <Landmark className="h-7 w-7 text-emerald-400" />
            </div>
            <h2 className="text-lg font-bold text-white">You're being redirected to your bank</h2>

            {(() => {
              const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
              const inApp = /FBAN|FBAV|Instagram|TikTok|Snapchat|Line\/|WhatsApp|LinkedInApp|Twitter/i.test(ua);
              const isMobile = /Android|iPhone|iPad|Mobile/i.test(ua);
              return (
                <>
                  {inApp && (
                    <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-left text-xs leading-relaxed text-amber-200">
                      <strong className="block text-amber-100">You're in an in-app browser.</strong>
                      Bank apps often can't open from here. For a smooth payment, tap the
                      <strong> ⋮ </strong> menu and choose <strong>"Open in Safari/Chrome"</strong>
                      before continuing.
                    </div>
                  )}
                  {isMobile && !inApp && (
                    <p className="mt-3 text-sm leading-relaxed text-gray-300">
                      For the best experience use <strong className="text-white">Safari or Chrome</strong> —
                      your banking app should open automatically. Make sure it's installed and up to date.
                    </p>
                  )}
                </>
              );
            })()}

            <p className="mt-3 text-xs text-gray-400">
              Order <span className="font-mono text-emerald-300">{bankWaiting.orderId}</span> ·
              approve the payment in your bank, and you'll be brought back here automatically.
            </p>

            <button
              type="button"
              onClick={() => window.location.assign(bankWaiting.paymentUrl)}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-500"
            >
              <Landmark className="h-4 w-4" />
              Continue to your bank{bankRedirectIn !== null && bankRedirectIn > 0 ? ` (${bankRedirectIn})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setBankWaiting(null)}
              className="mt-2 w-full rounded-lg border border-white/15 px-4 py-2 text-xs text-gray-400 hover:bg-white/5"
            >
              Cancel and return to checkout
            </button>
          </div>
        </div>
      )}
    </section>
    </>
  );
}
