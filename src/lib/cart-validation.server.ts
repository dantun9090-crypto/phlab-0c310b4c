/**
 * Server-only cart validation logic. Imported by
 * `cart-validation.functions.ts` (inside the server-fn handler) and by
 * unit tests. NEVER import this file from client code — it pulls in
 * Firebase Admin helpers under `src/lib/server/`.
 */
import { z } from 'zod';
import { availableUnits, overAllocatedKeys, stockKey, type StockLine } from './stock-check';
import { verifyFirebaseIdToken } from './server/firebase-auth-admin';
import { findDocByFieldAdmin, getDocAdmin } from './server/firestore-admin';

const FIREBASE_PROJECT_ID = 'prohealthpeptides-a0808';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

const cartItemSchema = z.object({
  productId: z.string().min(1).max(128),
  variantId: z.string().max(128).optional().nullable(),
  quantity: z.number().int().min(1).max(99),
});

export const cartInputSchema = z.object({
  items: z.array(cartItemSchema).min(1).max(50),
  couponCode: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/).optional().nullable(),
  shippingCost: z.number().min(0).max(1000).optional(),
  idToken: z.string().min(1).max(4096).optional().nullable(),
});

export type ValidateInput = z.infer<typeof cartInputSchema>;

async function callerIsVip(idToken: string | null | undefined): Promise<boolean> {
  if (!idToken) return false;
  try {
    const { uid } = await verifyFirebaseIdToken(idToken);
    const doc = await getDocAdmin('customers', uid);
    // A deactivated account keeps its token for a while, but not its VIP access.
    return doc?.isActive !== false && (doc?.isVip === true || doc?.isAdmin === true);
  } catch {
    return false;
  }
}

type CouponType = 'percentage' | 'fixed' | 'free_shipping';
interface ValidatedCoupon {
  id: string;
  code: string;
  type: CouponType;
  value: number;
}

type FsValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { mapValue: { fields?: Record<string, FsValue> } }
  | { arrayValue: { values?: FsValue[] } };

function encodeValue(v: unknown): FsValue {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  if (typeof v === 'object') return { mapValue: { fields: encodeFields(v as Record<string, unknown>) } };
  return { nullValue: null };
}
function encodeFields(o: Record<string, unknown>): Record<string, FsValue> {
  const out: Record<string, FsValue> = {};
  for (const [k, val] of Object.entries(o)) out[k] = encodeValue(val);
  return out;
}

function decode(v: FsValue | undefined): unknown {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('mapValue' in v) {
    const out: Record<string, unknown> = {};
    const fields = v.mapValue.fields ?? {};
    for (const k of Object.keys(fields)) out[k] = decode(fields[k]);
    return out;
  }
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(decode);
  return undefined;
}

function parsePrice(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const n = parseFloat(raw.replace(/[^0-9.]/g, ''));
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

interface ValidatedLine {
  productId: string;
  variantId: string | null;
  productName: string;
  variantName: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  inStock: boolean;
}

export interface ValidateCartResult {
  ok: boolean;
  items: ValidatedLine[];
  subtotal: number;
  discount: number;
  shippingDiscount: number;
  coupon: ValidatedCoupon | null;
  couponError: string | null;
  errors: string[];
}

export async function lookupCoupon(code: string, subtotal: number): Promise<{ coupon: ValidatedCoupon | null; error: string | null }> {
  const upper = code.toUpperCase();
  try {
    // /coupons is intentionally admin-only in firestore.rules. Public checkout
    // validation must therefore run through the server/service-account helper;
    // direct Firestore REST without an admin token returns 403 in production.
    const docRow = await findDocByFieldAdmin('coupons', 'code', upper);
    if (!docRow) return { coupon: null, error: 'Invalid or expired coupon code.' };
    if (docRow.isActive !== true) return { coupon: null, error: 'Invalid or expired coupon code.' };

    const id = String(docRow.__id ?? '');
    const type = docRow.type as CouponType | undefined;
    const value = parsePrice(docRow.value);
    const expiryRaw = docRow.expiryDate;
    const expiryDate = typeof expiryRaw === 'string'
      ? new Date(expiryRaw)
      : expiryRaw instanceof Date
        ? expiryRaw
        : null;
    if (expiryDate && Number.isFinite(expiryDate.getTime()) && expiryDate < new Date()) {
      return { coupon: null, error: 'Coupon has expired.' };
    }
    const maxUses = typeof docRow.maxUses === 'number'
      ? docRow.maxUses
      : typeof docRow.maxUsage === 'number'
        ? docRow.maxUsage
        : undefined;
    const usedCount = typeof docRow.usedCount === 'number'
      ? docRow.usedCount
      : typeof docRow.usageCount === 'number'
        ? docRow.usageCount
        : 0;
    if (typeof maxUses === 'number' && maxUses > 0 && usedCount >= maxUses) {
      return { coupon: null, error: 'Coupon usage limit reached.' };
    }
    const minOrderValue = typeof docRow.minOrderValue === 'number' ? docRow.minOrderValue : 0;
    if (minOrderValue && subtotal < minOrderValue) {
      return { coupon: null, error: `Order must be at least £${minOrderValue.toFixed(2)} to use this coupon.` };
    }
    if (!type || !['percentage', 'fixed', 'free_shipping'].includes(type)) {
      return { coupon: null, error: 'Invalid coupon configuration.' };
    }
    if (type !== 'free_shipping' && (!Number.isFinite(value) || value < 0)) {
      return { coupon: null, error: 'Invalid coupon configuration.' };
    }
    return { coupon: { id, code: upper, type, value: Number.isFinite(value) ? value : 0 }, error: null };
  } catch {
    return { coupon: null, error: 'Could not validate coupon.' };
  }
}

export async function runValidateCart(data: ValidateInput): Promise<ValidateCartResult> {
  const errors: string[] = [];
  const validated: ValidatedLine[] = [];

  const isVipCaller = await callerIsVip(data.idToken ?? null);

  const stockLines: StockLine[] = [];

  await Promise.all(
    data.items.map(async (line) => {
      let productId = line.productId;
      let variantId: string | null = line.variantId ?? null;
      const originalProductId = line.productId;
      const originalVariantId = line.variantId ?? null;

      const fetchDoc = async (id: string) => {
        try {
          return await fetch(
            `${FIRESTORE_BASE}/product_stock/${encodeURIComponent(id)}`,
            { headers: { Accept: 'application/json' } },
          );
        } catch {
          return null;
        }
      };

      let res = await fetchDoc(productId);
      let fallbackAttempted = false;
      let fallbackSucceeded = false;
      let fallbackProductId: string | null = null;
      let fallbackVariantId: string | null = null;

      if (res && res.status === 404 && productId.includes('-')) {
        const dash = productId.lastIndexOf('-');
        fallbackProductId = productId.slice(0, dash);
        fallbackVariantId = productId.slice(dash + 1);
        fallbackAttempted = true;
        const retry = await fetchDoc(fallbackProductId);
        if (retry && retry.ok) {
          productId = fallbackProductId;
          variantId = variantId || fallbackVariantId;
          res = retry;
          fallbackSucceeded = true;
        }
      }

      const logLookup = (outcome: 'ok' | 'not_found' | 'error', extra?: Record<string, unknown>) => {
        // eslint-disable-next-line no-console
        console.info('[cart-validation] product_stock lookup', {
          outcome,
          originalProductId,
          originalVariantIdProvided: originalVariantId !== null,
          resolvedProductId: productId,
          resolvedVariantId: variantId,
          fallbackAttempted,
          fallbackSucceeded,
          fallbackProductId,
          fallbackVariantId,
          httpStatus: res?.status ?? null,
          ...extra,
        });
      };

      // VIP products live in `product_stock_vip` (not publicly readable).
      // Only looked up for VIP/admin callers — everyone else gets the same
      // "no longer exists" rejection as before (fail-closed).
      let vipFields: Record<string, FsValue> | null = null;
      if (res && res.status === 404 && isVipCaller) {
        const candidates = [productId, ...(fallbackProductId ? [fallbackProductId] : [])];
        for (const cid of candidates) {
          try {
            const vipDoc = await getDocAdmin('product_stock_vip', cid);
            if (vipDoc) {
              if (cid !== productId) {
                productId = cid;
                variantId = variantId || fallbackVariantId;
              }
              vipFields = encodeFields({ ...vipDoc, isVip: true });
              break;
            }
          } catch { /* treat as not found */ }
        }
      }

      if (!vipFields && !res) {
        logLookup('error', { reason: 'fetch_threw' });
        errors.push(`Could not verify price for "${productId}"`);
        return;
      }
      if (!vipFields && res!.status === 404) {
        logLookup('not_found');
        errors.push(`Product "${productId}" no longer exists`);
        return;
      }
      if (!vipFields && !res!.ok) {
        logLookup('error', { reason: 'http_error' });
        errors.push(`Could not verify price for "${productId}" (status ${res!.status})`);
        return;
      }

      if (fallbackSucceeded) logLookup('ok', { note: 'resolved_via_fallback' });

      const fields: Record<string, FsValue> = vipFields
        ?? (((await res!.json()) as { fields?: Record<string, FsValue> }).fields ?? {});
      const productName = (decode(fields.name) as string) || productId;

      const isVipProduct = decode(fields.isVip) === true;
      if (isVipProduct && !isVipCaller) {
        errors.push(`"${productName}" is available to VIP members only`);
        return;
      }

      let unitPrice = NaN;
      let variantName: string | null = null;
      let variantStock: unknown;
      const variants = decode(fields.variants) as Array<Record<string, unknown>> | undefined;

      if (variantId && Array.isArray(variants)) {
        const match = variants.find((v) => v && v.id === variantId);
        if (match) {
          unitPrice = parsePrice(match.price);
          variantName = typeof match.name === 'string' ? match.name : null;
          variantStock = match.stock;
        }
      }
      if (!Number.isFinite(unitPrice)) {
        unitPrice = parsePrice(decode(fields.price));
      }

      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        errors.push(`No valid price on file for "${productName}"`);
        return;
      }

      // Stock is judged after every row is resolved (below), so the same
      // item split over several rows is added up before it is compared.
      stockLines.push({
        productId,
        variantId,
        quantity: line.quantity,
        available: availableUnits(variantStock, decode(fields.stock), decode(fields.inStock)),
      });

      const lineTotal = +(unitPrice * line.quantity).toFixed(2);
      validated.push({
        productId,
        variantId,
        productName,
        variantName,
        quantity: line.quantity,
        unitPrice: +unitPrice.toFixed(2),
        lineTotal,
        inStock: true,
      });
    }),
  );

  const overAllocated = overAllocatedKeys(stockLines);
  const reported = new Set<string>();
  for (const v of validated) {
    const key = stockKey(v.productId, v.variantId);
    if (!overAllocated.has(key)) continue;
    v.inStock = false;
    if (reported.has(key)) continue;
    reported.add(key);
    errors.push(`"${v.productName}" is out of stock or has insufficient quantity`);
  }

  const subtotal = +validated.reduce((s, l) => s + l.lineTotal, 0).toFixed(2);

  let coupon: ValidatedCoupon | null = null;
  let couponError: string | null = null;
  let discount = 0;
  let shippingDiscount = 0;
  if (data.couponCode) {
    const result = await lookupCoupon(data.couponCode, subtotal);
    coupon = result.coupon;
    couponError = result.error;
    if (coupon) {
      if (coupon.type === 'percentage') {
        discount = +(subtotal * coupon.value / 100).toFixed(2);
      } else if (coupon.type === 'fixed') {
        discount = +Math.min(coupon.value, subtotal).toFixed(2);
      } else if (coupon.type === 'free_shipping' && typeof data.shippingCost === 'number') {
        shippingDiscount = +data.shippingCost.toFixed(2);
      }
    }
  }

  return {
    ok: errors.length === 0 && validated.length === data.items.length && !couponError,
    items: validated,
    subtotal,
    discount,
    shippingDiscount,
    coupon,
    couponError,
    errors: couponError ? [...errors, couponError] : errors,
  };
}
