/**
 * Settles the stock an order reserved when it was placed.
 *
 * create-order deducts the units and stamps the order `stockState: 'reserved'`.
 * Orders are cancelled from many places (customer, payment provider, the
 * unpaid-order cron, the admin panel writing straight to Firestore), so the
 * units are handed back here, in ONE sweep, instead of in each of them:
 *   cancelled            -> units returned, `stockState: 'released'`
 *   shipped / delivered  -> nothing to return, `stockState: 'consumed'`
 *   anything else        -> still reserved, looked at again next run
 * Orders placed before this existed carry no `stockState` and are never touched.
 */
import { adjustProductStockAdmin, listDocsAdmin, transitionDocStatusAdmin, updateDocAdmin } from './firestore-admin';
import { STOCK_RELEASE_STATUSES, stockSettlementFor } from '../stock-check';

interface ReservedItem {
  productId: string;
  variantId: string | null;
  quantity: number;
}

function reservedItemsOf(order: Record<string, unknown>): ReservedItem[] {
  const raw = Array.isArray(order.stockReservedItems) ? order.stockReservedItems : [];
  return raw.flatMap((r) => {
    const it = r as Record<string, unknown>;
    const quantity = Number(it?.quantity);
    if (typeof it?.productId !== 'string' || !Number.isInteger(quantity) || quantity <= 0) return [];
    return [{ productId: it.productId, variantId: typeof it.variantId === 'string' ? it.variantId : null, quantity }];
  });
}

export async function settleReservedStock(limit = 200): Promise<{ released: number; consumed: number }> {
  const summary = { released: 0, consumed: 0 };
  const orders = await listDocsAdmin('orders', {
    where: { field: 'stockState', value: 'reserved' },
    limit,
  });

  for (const order of orders) {
    const settlement = stockSettlementFor(order.status);
    if (settlement === 'keep') continue;
    try {
      if (settlement === 'consumed') {
        await updateDocAdmin('orders', order.id, { stockState: 'consumed' });
        summary.consumed++;
        continue;
      }
      // Claim the release atomically; only the run that finds the order
      // still 'reserved' returns the units, so they can never come back twice.
      const claim = await transitionDocStatusAdmin('orders', order.id, {
        allowFrom: [...STOCK_RELEASE_STATUSES],
        updates: { stockState: 'released', stockReleasedAt: new Date() },
      });
      if (!claim.transitioned || claim.prior?.stockState !== 'reserved') continue;
      for (const item of reservedItemsOf(claim.prior)) {
        await adjustProductStockAdmin(item.productId, { variantId: item.variantId, quantity: -item.quantity });
      }
      summary.released++;
    } catch (e) {
      console.warn('[order-stock] settle failed for', order.id, e instanceof Error ? e.message : e);
    }
  }
  return summary;
}
