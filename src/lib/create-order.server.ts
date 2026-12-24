/**
 * Server-only order creation. Re-validates cart prices/stock/coupon via
 * `runValidateCart`, recomputes the canonical totals from the server-side
 * product_stock prices, and writes the order with the service account
 * (bypassing Firestore rules).
 *
 * Clients never set totalAmount/subtotal/discount/shipping — those values
 * are derived here. Anything fulfilment-related (paid, refunded, dispatch,
 * tracking, admin notes) is forbidden in the client payload schema.
 *
 * NEVER import this file from client code.
 */
import { z } from 'zod';
import { validateUkAddressLine } from './uk-address';
import { computeBundleDiscount } from './bundle-discount';
import { runValidateCart, type ValidateCartResult } from './cart-validation.server';
import { addDocAdmin, adjustProductStockAdmin, getDocAdmin, updateDocAdmin } from './server/firestore-admin';
import { verifyFirebaseIdToken } from './server/firebase-auth-admin';
import { invalidateProductCacheFromServer } from './server/cache-invalidation';
import {
  SHIPPING_CONFIG,
  checkNextDayEligibility,
  getStandardDeliveryWindow,
  getCutoffInstant,
  getNextWorkingDayKey,
} from './shipping/next-day';

const SHIPPING_OPTIONS = {
  standard:    { id: 'standard',    label: 'Standard 1–3 Day Delivery', price: SHIPPING_CONFIG.standardPrice },
  next_day_12: { id: 'next_day_12', label: 'Next Day by 12 PM',         price: SHIPPING_CONFIG.nextDayPrice },
  special_1pm: { id: 'special_1pm', label: 'Royal Mail Special Delivery Guaranteed by 1pm', price: SHIPPING_CONFIG.specialDeliveryPrice },
} as const;

const FREE_SHIPPING_THRESHOLD = SHIPPING_CONFIG.freeThreshold;

const itemSchema = z.object({
  productId: z.string().min(1).max(128),
  productName: z.string().min(1).max(256),
  variantId: z.string().max(128).nullable().optional(),
  variantName: z.string().max(256).nullable().optional(),
  quantity: z.number().int().min(1).max(99),
});

// Postcode patterns are matched against a normalised value (uppercase, all
// whitespace — incl. non-breaking spaces pasted from address lookups — removed)
// so "sw1a1aa", "SW1A 1AA" and "SW1A\u00a01AA" are all accepted.
const normalisePostcode = (v: string) => v.replace(/[\s\u00a0\u2007\u202f-]+/g, '').toUpperCase();
const UK_POSTCODE_RE = /^(?:GIR0AA|[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2})$/;
const DE_POSTCODE_RE = /^\d{5}$/;
const PL_POSTCODE_RE = /^\d{5}$/;
// Eircode routing keys are a letter + 2 digits, except the D6W exception.
const IE_EIRCODE_RE = /^(?:D6W|[A-Z]\d{2})[A-Z0-9]{4}$/;


const customerSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName:  z.string().trim().min(1).max(80),
  email:     z.string().trim().email().max(320),
  phone:     z.string().trim().max(40).optional().default(''),
  address:   z.string().trim().min(1, 'Street address is required').max(200),
  city:      z.string().trim().min(1).max(80),
  postcode:  z.string().trim().min(1).max(20),
  country:   z.string().trim().min(1).max(80),
  /** Explicit "named property, no house number" confirmation from the shopper. */
  addressNoHouseNumber: z.boolean().optional().default(false),
}).superRefine((c, ctx) => {
  const pc = normalisePostcode(c.postcode);
  if (c.country === 'United Kingdom') {
    if (!UK_POSTCODE_RE.test(pc)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['postcode'], message: 'Enter a valid UK postcode' });
    }
    // Royal Mail cannot label "High Street, London" — a house number (or an
    // explicitly confirmed named property) is mandatory.
    const addressError = validateUkAddressLine(c.address, c.addressNoHouseNumber);
    if (addressError) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['address'], message: addressError });
    }
  } else if (c.country === 'Germany') {
    if (!DE_POSTCODE_RE.test(pc)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['postcode'], message: 'Enter a valid German postcode (PLZ, 5 digits)' });
    }
    // German addresses must include a street name AND a house number.
    if (!/\d/.test(c.address) || !/[A-Za-zÄÖÜäöüß]/.test(c.address)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['address'], message: 'Enter street name and house number (e.g. Musterstraße 12)' });
    }
  } else if (c.country === 'Poland') {
    if (!PL_POSTCODE_RE.test(pc)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['postcode'], message: 'Enter a valid Polish postcode (NN-NNN)' });
    }
  } else if (c.country === 'Ireland') {
    if (!IE_EIRCODE_RE.test(pc)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['postcode'], message: 'Enter a valid Eircode' });
    }
  } else {
    if (pc.length < 3 || pc.length > 12) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['postcode'], message: 'Enter a valid postcode' });
    }
  }
});

// Ad click IDs (gclid/gbraid/wbraid) captured from the landing-page URL by
// src/lib/gclid-capture.ts. They live in the query string, not cookies, so
// they are available even when the visitor declines marketing cookies —
// the server-side Google Ads offline conversion import (CSV feed at
// /api/public/hooks/offline-conversions) uses them to attribute those
// sales. Strict shape: these strings end up in a feed fetched by Google.
const clickIdValue = z.string().regex(/^[A-Za-z0-9_.\-~]{10,500}$/);
const adClickIdsSchema = z.object({
  gclid: clickIdValue.optional(),
  gbraid: clickIdValue.optional(),
  wbraid: clickIdValue.optional(),
  capturedAt: z.string().max(40).optional(),
}).optional().nullable();

export const createOrderInputSchema = z.object({
  items: z.array(itemSchema).min(1).max(50),
  customer: customerSchema,
  shippingMethod: z.enum(['standard', 'next_day_12', 'special_1pm']),
  paymentMethod: z.enum(['bank_transfer', 'pay_by_bank', 'wallid', 'peptidepay', 'brokkrpay', 'nowpayments', 'tide']),
  ageVerified: z.literal(true),
  termsAccepted: z.literal(true),
  couponCode: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/).optional().nullable(),
  customerNote: z.string().trim().max(500).optional().nullable(),
  idToken: z.string().min(1).max(4096).optional().nullable(),
  adClickIds: adClickIdsSchema,
  /**
   * Reference reserved on the client for Tide payments (shown in the QR panel
   * before the order exists so the customer can type it into their bank's
   * reference field). Only honoured for `paymentMethod: 'tide'`.
   */
  clientReference: z.string().regex(/^INV-\d{4}-[A-Z0-9]{6,12}$/).optional().nullable(),
});

export type CreateOrderInput = z.infer<typeof createOrderInputSchema>;

export interface CreateOrderResult {
  ok: true;
  orderId: string;
  bankTransferReference: string;
  subtotal: number;
  /** Coupon discount + bundle discount (the total taken off the subtotal). */
  discount: number;
  couponDiscount: number;
  bundleDiscount: number;
  bundlePercent: number;
  shippingCost: number;
  totalAmount: number;
  couponCode: string | null;
  paymentToken: string | null;
}

/** Short random suffix so two orders placed in the same millisecond never collide. */
function orderIdSuffix(len = 3): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, b => alphabet[b % alphabet.length]).join('');
}

function createPaymentToken(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function hashPaymentToken(token: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export async function runCreateOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
  // Admin "pause checkout" switch (site_config/checkoutPause).
  const pauseDoc = await getDocAdmin('site_config', 'checkoutPause').catch(() => null);
  if (pauseDoc?.paused === true) {
    throw new Error('Checkout is temporarily unavailable. Please try again later.');
  }

  // ── Sync contract with the Checkout UI ─────────────────────────────
  // The UI in src/pages/Checkout/index.tsx hides `next_day_12` when EITHER
  //   (a) `country !== 'United Kingdom'`  (isUkAddress === false), OR
  //   (b) `checkNextDayEligibility().qualifies === false` (past 11:30 cut-off,
  //       weekend, or UK bank holiday).
  // Every branch that hides the option client-side MUST also reject the
  // option here — otherwise a hand-crafted request could pay £7.99 for a
  // Next Day promise the fulfilment side cannot honour. Enforced BEFORE
  // cart re-validation so a bad request never touches Firestore.
  const isNextDay = input.shippingMethod === 'next_day_12';
  const nowAtOrder = new Date();
  const eligibility = checkNextDayEligibility(nowAtOrder);
  if (isNextDay) {
    if (input.customer.country !== 'United Kingdom') {
      throw new Error('Next Day by 12 PM shipping is only available for UK delivery addresses.');
    }
    if (!eligibility.qualifies) {
      throw new Error('Next Day by 12 PM is no longer available — the 11:30 AM cut-off has passed or the next working day is a UK bank holiday. Please select Standard 1–3 Day Delivery.');
    }
  }

  // Royal Mail Special Delivery Guaranteed by 1pm is a UK domestic service.
  const isSpecialDelivery = input.shippingMethod === 'special_1pm';
  if (isSpecialDelivery && input.customer.country !== 'United Kingdom') {
    throw new Error('Royal Mail Special Delivery Guaranteed by 1pm is only available for UK delivery addresses.');
  }

  // EU international dispatch (Germany, Poland) is a flat £20 tracked-mail
  // rate, waived on orders ≥ £200. Mirrors the "Delivery EU" policy in GMC.
  const isEuInternational =
    input.customer.country === 'Germany' || input.customer.country === 'Poland';
  const baseShipping = isEuInternational && input.shippingMethod === 'standard'
    ? SHIPPING_CONFIG.internationalPrice
    : SHIPPING_OPTIONS[input.shippingMethod].price;

  // Authoritative re-pricing — server reads product_stock, applies coupon.
  const validation: ValidateCartResult = await runValidateCart({
    items: input.items.map(i => ({
      productId: i.productId,
      variantId: i.variantId ?? null,
      quantity: i.quantity,
    })),
    couponCode: input.couponCode ?? null,
    shippingCost: baseShipping,
    idToken: input.idToken ?? null,
  });

  if (!validation.ok) {
    const err = new Error(validation.errors[0] ?? 'Cart validation failed');
    (err as any).validation = validation;
    throw err;
  }

  // Derive authoritative shipping + total. Never trust any client total.
  // Next-day shipping is ALWAYS paid (not eligible for free thresholds or coupons).
  // UK standard: free ≥ £50. EU standard (DE/PL): free ≥ £200.
  const isFreeUkShipping = !isNextDay && !isSpecialDelivery && !isEuInternational && validation.subtotal >= FREE_SHIPPING_THRESHOLD;
  const isFreeEuShipping = !isNextDay && isEuInternational && validation.subtotal >= SHIPPING_CONFIG.internationalFreeThreshold;
  const isFreeShipping = isFreeUkShipping || isFreeEuShipping;
  const baseCost = isFreeShipping ? 0 : baseShipping;
  const shippingDisc = (isNextDay || isSpecialDelivery || isEuInternational) ? 0 : validation.shippingDiscount;
  const shippingCost = +Math.max(0, baseCost - shippingDisc).toFixed(2);

  // Tiered bundle discount (2 units −5%, 3+ units −10%), computed from the
  // SERVER-validated quantities and subtotal only. Never combined with a
  // coupon discount (e.g. SALE11) — see src/lib/bundle-discount.ts.
  const bundle = computeBundleDiscount(validation.subtotal, validation.items, validation.discount);
  const bundleDiscount = bundle.amount;
  const discountTotal = +Math.min(validation.subtotal, validation.discount + bundleDiscount).toFixed(2);
  const totalAmount  = +Math.max(0, validation.subtotal - discountTotal + shippingCost).toFixed(2);

  // Both guards above already rejected any missed-cutoff next-day request,
  // so this flag is retained only as a defence-in-depth breadcrumb on the
  // written order document (always false for accepted orders today).
  const nextDayMissedCutoff = isNextDay && !eligibility.qualifies;


  // Resolve userId from id token (optional — guest checkout allowed).
  let userId: string | null = null;
  if (input.idToken) {
    try {
      const verified = await verifyFirebaseIdToken(input.idToken);
      userId = verified.uid;
    } catch {
      userId = null;
    }
  }

  // A registered customer's email typed at guest checkout must NOT transfer
  // ownership: anyone could type a stranger's address (or a typo) and pin the
  // order to that account, while the actual buyer loses access to status
  // polling and the conversion ack. Record the match as a non-authoritative
  // hint only; ownership stays with the verified id token (or stays guest).
  let emailLinkCandidateUid: string | null = null;
  if (!userId) {
    try {
      const email = (input.customer?.email || '').trim().toLowerCase();
      if (email) {
        const { findDocByFieldAdmin } = await import('@/lib/server/firestore-admin');
        const match = await findDocByFieldAdmin('customers', 'email', email);
        const uid = match?.__id;
        if (typeof uid === 'string' && uid) emailLinkCandidateUid = uid;
      }
    } catch {
      // Non-fatal: order is still created as a guest order.
    }
  }




  // Manual bank transfer can be temporarily suspended by an admin kill switch.
  if (input.paymentMethod === 'bank_transfer') {
    const { readManualTransferEnabled } = await import('@/lib/manual-transfer-config.server');
    if (!(await readManualTransferEnabled())) {
      throw new Error('Manual bank transfer is temporarily unavailable. Please pay by bank.');
    }
  }

  const orderId = 'PHP-' + Date.now().toString(36).toUpperCase() + orderIdSuffix();
  // Manual bank transfer reference — invoice style, e.g. INV-2026-MT32LX6S.
  // Derived 1:1 from orderId so it is globally unique and the admin invoice
  // number for the same order always matches this reference exactly.
  const refYear = new Date().getFullYear();
  // Tide payments happen on a hosted page before the order exists, so the
  // client reserves and displays the reference first; honour it verbatim so the
  // bank narrative matches the stored order.
  const btRef =
    input.paymentMethod === 'tide' && input.clientReference
      ? input.clientReference
      : `INV-${refYear}-${orderId.replace(/^PHP-/, '')}`;

  const nowIso = new Date();
  // Guest orders get a one-time token so the browser can prove ownership when
  // polling status and when acking the GA4/Ads purchase conversion. Manual
  // bank transfer and Tide need it too: without a token the analytics ack is
  // refused (order is still pending_payment, so the terminal-status
  // short-circuit doesn't apply), no adsClientConversionAt marker is written,
  // and the offline gclid CSV import later exports the same purchase again —
  // double-counting it in Google Ads.
  const paymentToken =
    (input.paymentMethod === 'wallid' ||
      input.paymentMethod === 'peptidepay' ||
      input.paymentMethod === 'brokkrpay' ||
      input.paymentMethod === 'nowpayments' ||
      input.paymentMethod === 'bank_transfer' ||
      input.paymentMethod === 'tide') && !userId
      ? createPaymentToken()
      : null;

  const paymentTokenHash = paymentToken ? await hashPaymentToken(paymentToken) : null;

  // Rebuild items using server-validated unit prices.
  const validatedByKey = new Map<string, ValidateCartResult['items'][number]>();
  for (const v of validation.items) {
    validatedByKey.set(`${v.productId}::${v.variantId ?? ''}`, v);
  }

  const orderItems = input.items.map(i => {
    const key = `${i.productId}::${i.variantId ?? ''}`;
    const v = validatedByKey.get(key);
    const unit = v?.unitPrice ?? 0;
    return {
      productId: i.productId,
      productName: i.productName,
      variantId: i.variantId ?? null,
      variantName: i.variantName ?? null,
      quantity: i.quantity,
      price: unit,
      total: +(unit * i.quantity).toFixed(2),
    };
  });

  const shippingLabel = isNextDay
    ? SHIPPING_OPTIONS.next_day_12.label
    : isSpecialDelivery
      ? SHIPPING_OPTIONS.special_1pm.label
      : isEuInternational
      ? (isFreeEuShipping ? 'Free EU Tracked Delivery (order over £200)' : 'EU Tracked Delivery (Germany / Poland)')
      : (isFreeUkShipping ? 'Free Delivery (order over £50)' : SHIPPING_OPTIONS.standard.label);

  // Compute expected delivery + cut-off stamps for fulfilment.
  // getStandardDeliveryWindow() is UK-only (Europe/London working days,
  // UK bank holidays), so we only stamp it for UK addresses. Non-UK
  // (Germany, Ireland, "Other", …) orders leave the window null — customs
  // and international carriers make a fixed 1–3 day UK-timezone promise
  // impossible to honour — and downstream emails/UI fall back to a
  // generic international message keyed off customer.country.
  const isUkAddress = input.customer.country === 'United Kingdom';
  const cutoffInstant = isUkAddress ? getCutoffInstant(nowAtOrder) : null;
  let expectedDeliveryDate: string | null = null;
  let expectedDeliveryFrom: string | null = null;
  let expectedDeliveryTo: string | null = null;
  if (isNextDay && eligibility.qualifies && eligibility.expectedDeliveryDate) {
    // Guarded above: next_day_12 is UK-only, so this only fires for UK.
    expectedDeliveryDate = eligibility.expectedDeliveryDate;
  } else if (isSpecialDelivery) {
    // UK-only (guarded above): Royal Mail guarantees the next working day by 1pm.
    expectedDeliveryDate = getNextWorkingDayKey(nowAtOrder);
  } else if (isUkAddress) {
    const window = getStandardDeliveryWindow(nowAtOrder);
    expectedDeliveryFrom = window.from;
    expectedDeliveryTo = window.to;
  }

  const orderData = {
    orderId,
    customer: input.customer,
    customerNote: (input.customerNote ?? '').trim() || null,
    items: orderItems,
    subtotal: validation.subtotal,
    discount: discountTotal,
    couponDiscount: validation.discount,
    bundleDiscount,
    bundlePercent: bundle.percent,
    bundleUnits: bundle.units,
    couponCode: validation.coupon?.code ?? null,
    shippingCost,
    shippingMethod: input.shippingMethod,
    shippingLabel,
    cutoffTime: cutoffInstant,
    orderedBeforeCutoff: eligibility.qualifies,
    expectedDeliveryDate,
    expectedDeliveryFrom,
    expectedDeliveryTo,
    nextDayMissedCutoff,
    total: totalAmount,
    totalAmount,
    currency: 'GBP',
    paymentMethod: input.paymentMethod,
    bankTransferReference: btRef,
    status: 'pending_payment',
    userId,
    tcAccepted: true,
    tcAcceptedAt: nowIso,
    termsAccepted: true,
    termsAcceptedAt: nowIso,
    ageVerified: true,
    ageVerifiedAt: nowIso,
    termsVersion: '1.0',
    createdAt: nowIso,
    orderDate: nowIso,
    ...(paymentToken ? {
      paymentTokenHash,
      paymentTokenCreatedAt: nowIso,
    } : {}),
    // Ad click IDs for the offline Google Ads conversion import. Stored on
    // the order so the CSV feed can attribute consent-declined buyers.
    ...(input.adClickIds && (input.adClickIds.gclid || input.adClickIds.gbraid || input.adClickIds.wbraid) ? {
      adClickIds: {
        ...(input.adClickIds.gclid ? { gclid: input.adClickIds.gclid } : {}),
        ...(input.adClickIds.gbraid ? { gbraid: input.adClickIds.gbraid } : {}),
        ...(input.adClickIds.wbraid ? { wbraid: input.adClickIds.wbraid } : {}),
        capturedAt: input.adClickIds.capturedAt ?? nowIso,
      },
    } : {}),
  };

  await addDocAdmin('orders', orderData, orderId);

  // Immediate "order received" confirmation. Previously the first customer
  // email only fired on the `paid` transition, so anyone whose Wallid payment
  // did not complete received nothing at all and had to contact support.
  // Best-effort and idempotent — never fails a placed order.
  try {
    const [{ enqueueMailOnce }, { orderReceivedEmail }] = await Promise.all([
      import('./server/enqueue-mail'),
      import('@/templates/orderReceivedEmail'),
    ]);
    const mail = orderReceivedEmail({
      firstName: input.customer.firstName,
      orderNumber: orderId,
      totalAmount,
      items: orderItems.map((it: any) => ({
        name: String(it.productName ?? it.name ?? 'Item'),
        variantName: it.variantName ? String(it.variantName) : undefined,
        quantity: Number(it.quantity) || 1,
        total: Number(it.total ?? it.price ?? 0),
      })),
      bankTransferReference: btRef,
      paymentPending: true,
      paymentMethod: input.paymentMethod,
    });
    await enqueueMailOnce(`order-received:${orderId}`, {
      to: input.customer.email,
      // Blind copy so every confirmation is provable from the shop inbox even
      // when the customer says it never arrived (spam filtering, typo domains).
      bcc: 'info@phlabs.co.uk',
      replyTo: 'info@phlabs.co.uk',
      message: mail,
      source: 'order-received',
    });

  } catch (err) {
    console.error('[create-order] order-received email failed', {
      orderId,
      error: err instanceof Error ? err.message : String(err),
    });
  }


  // Server-side coupon redemption. The /coupons collection is admin-only, so
  // the previous client transaction could not increment usedCount for normal
  // shoppers. This runs after the order write and is best-effort; the coupon
  // was already re-validated above by runValidateCart.
  if (validation.coupon?.id) {
    try {
      const couponDoc = await getDocAdmin('coupons', validation.coupon.id);
      const used = Number(couponDoc?.usedCount ?? couponDoc?.usageCount ?? 0);
      await updateDocAdmin('coupons', validation.coupon.id, {
        usedCount: Number.isFinite(used) ? used + 1 : 1,
      });
    } catch {
      // Do not fail a paid/placed order solely because usage accounting failed.
    }
  }

  // Server-side stock decrement. Runs AFTER the order is written so an
  // accounting trail exists. Best-effort per item — a stock-update failure
  // does NOT fail the order (admins can reconcile via /admin/inventory).
  // Uses the ids resolved by validation (legacy `<id>-<variant>` cart lines
  // included), so the units leave the same record the stock check read.
  const reservedItems: Array<{ productId: string; variantId: string | null; quantity: number }> = [];
  const touchedProducts = await Promise.all(
    validation.items.map(async (item) => {
      try {
        // Atomic read-write transaction — two simultaneous orders for the
        // same variant can no longer lose a decrement (was: plain
        // read-modify-write with a lost-update race).
        const result = await adjustProductStockAdmin(item.productId, {
          variantId: item.variantId ?? null,
          quantity: item.quantity,
        });
        if (result?.adjusted) {
          reservedItems.push({
            productId: item.productId,
            variantId: item.variantId ?? null,
            quantity: item.quantity,
          });
        }
        return result;
      } catch {
        // Swallow — order is already placed, manual reconciliation possible.
        return null;
      }
    }),
  );

  // Record exactly what was taken, so a later cancellation hands back those
  // units and nothing else (see src/lib/server/order-stock.server.ts).
  if (reservedItems.length > 0) {
    try {
      await updateDocAdmin('orders', orderId, { stockState: 'reserved', stockReservedItems: reservedItems });
    } catch {
      // Order stands; the units simply stay deducted until an admin corrects them.
    }
  }

  // A purchase changes stock-visible product HTML. Purge the affected pages
  // immediately, but never fail/hold the order for slow upstream cache APIs.
  const slugs = Array.from(new Set(touchedProducts.map((p) => p?.slug).filter((v): v is string => !!v)));
  const categories = Array.from(new Set(touchedProducts.map((p) => p?.category).filter((v): v is string => !!v)));
  try {
    await Promise.race([
      invalidateProductCacheFromServer({ slugs, categories, reason: `order:${orderId}:stock-decrement` }),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
  } catch {
    // Cache invalidation is best-effort; order placement has already succeeded.
  }

  return {
    ok: true,
    orderId,
    bankTransferReference: btRef,
    subtotal: validation.subtotal,
    discount: discountTotal,
    couponDiscount: validation.discount,
    bundleDiscount,
    bundlePercent: bundle.percent,
    shippingCost,
    totalAmount,
    couponCode: validation.coupon?.code ?? null,
    paymentToken,
  };
}
