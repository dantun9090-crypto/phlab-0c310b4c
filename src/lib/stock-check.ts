/**
 * Stock arithmetic shared by cart validation and order creation.
 * Pure — no I/O — so the rules are pinned by src/lib/stock-check.test.ts.
 */

export interface StockLine {
  productId: string;
  variantId: string | null;
  quantity: number;
  /** Units on hand for this product/variant; null when no number is tracked. */
  available: number | null;
}

export function stockKey(productId: string, variantId: string | null | undefined): string {
  return `${productId}::${variantId ?? ''}`;
}

/**
 * Units on hand for one cart line. The selected variant's own number wins;
 * the product-level number and the legacy `inStock` flag are fallbacks.
 */
export function availableUnits(
  variantStock: unknown,
  productStock: unknown,
  inStockFlag: unknown,
): number | null {
  if (typeof variantStock === 'number' && Number.isFinite(variantStock)) return variantStock;
  if (typeof productStock === 'number' && Number.isFinite(productStock)) return productStock;
  if (inStockFlag === false) return 0;
  return null;
}

/**
 * Keys of products/variants whose requested quantity, added up across EVERY
 * row of the cart, exceeds the units on hand. Summing first means the same
 * item split over several rows cannot slip past a per-row check.
 */
export function overAllocatedKeys(lines: StockLine[]): Set<string> {
  const wanted = new Map<string, number>();
  const onHand = new Map<string, number>();
  for (const l of lines) {
    const key = stockKey(l.productId, l.variantId);
    wanted.set(key, (wanted.get(key) ?? 0) + l.quantity);
    if (l.available !== null) onHand.set(key, l.available);
  }
  const over = new Set<string>();
  for (const [key, qty] of wanted) {
    const have = onHand.get(key);
    if (have !== undefined && qty > have) over.add(key);
  }
  return over;
}

/** Order statuses that hand reserved units back to stock. */
export const STOCK_RELEASE_STATUSES = ['cancelled', 'canceled'] as const;
/** Order statuses after which reserved units have physically left. */
export const STOCK_CONSUMED_STATUSES = ['shipped', 'delivered', 'refunded'] as const;

export type StockSettlement = 'release' | 'consumed' | 'keep';

export function stockSettlementFor(status: unknown): StockSettlement {
  const s = String(status ?? '').toLowerCase();
  if ((STOCK_RELEASE_STATUSES as readonly string[]).includes(s)) return 'release';
  if ((STOCK_CONSUMED_STATUSES as readonly string[]).includes(s)) return 'consumed';
  return 'keep';
}
