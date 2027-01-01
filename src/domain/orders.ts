import { OrderItem, SalesHistoryItem } from '../types';

export const LOW_STOCK_THRESHOLD = 5;

export function skuKey(sku?: string): string {
  return String(sku || '').trim().toUpperCase();
}

export function isLowStock(stock: number, trackInventory: boolean): boolean {
  return trackInventory && stock > 0 && stock <= LOW_STOCK_THRESHOLD;
}

export function isOutOfStock(stock: number, trackInventory: boolean): boolean {
  return trackInventory && stock <= 0;
}

export function needsStockAttention(stock: number, trackInventory: boolean): boolean {
  return isLowStock(stock, trackInventory) || isOutOfStock(stock, trackInventory);
}

export function matchesTokens(haystack: string, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const hay = haystack.toLowerCase();
  for (let i = 0; i < tokens.length; i++) {
    if (!hay.includes(tokens[i])) return false;
  }
  return true;
}

export interface RefundSummaryEntry {
  refundedAmount: number;
  refundedQtyByKey: Map<string, number>;
}

export interface RefundInfo {
  isRefund: boolean;
  targetKey: string;
  refundedAmount: number;
  remainingTotal: number;
  isFullyRefunded: boolean;
  isPartiallyRefunded: boolean;
  refundedQtyByKey?: Map<string, number>;
}

export function isRefundOrder(
  order: Pick<SalesHistoryItem, 'net_total' | 'ref_order'>
): boolean {
  return order.net_total < 0 || /^PENGEMBALIAN DANA/i.test(order.ref_order || '');
}

export function getRefundTargetKey(refOrder?: string): string {
  return String(refOrder || '')
    .trim()
    .replace(/^PENGEMBALIAN DANA\s+/i, '')
    .trim()
    .toUpperCase();
}

export function getRefundItemKey(item: Pick<OrderItem, 'sku' | 'name'>): string {
  return skuKey(item.sku) || item.name.trim().toLowerCase();
}

export function computeRefundSummary(
  history: SalesHistoryItem[]
): Map<string, RefundSummaryEntry> {
  const map = new Map<string, RefundSummaryEntry>();

  for (const order of history) {
    if (!isRefundOrder(order)) continue;
    const targetKey = getRefundTargetKey(order.ref_order);
    if (!targetKey) continue;

    let entry = map.get(targetKey);
    if (!entry) {
      entry = { refundedAmount: 0, refundedQtyByKey: new Map<string, number>() };
      map.set(targetKey, entry);
    }

    entry.refundedAmount += Math.abs(order.net_total);
    for (const item of order.items) {
      const itemKey = getRefundItemKey(item);
      if (!itemKey) continue;
      entry.refundedQtyByKey.set(
        itemKey,
        (entry.refundedQtyByKey.get(itemKey) || 0) + Math.max(0, item.qty)
      );
    }
  }

  return map;
}

export function getRefundInfo(
  order: SalesHistoryItem,
  summary: Map<string, RefundSummaryEntry>
): RefundInfo {
  const isRefund = isRefundOrder(order);
  const targetKey =
    (order.ref_order && getRefundTargetKey(order.ref_order)) ||
    getRefundTargetKey(order.receipt_no);
  const entry = !isRefund && targetKey ? summary.get(targetKey) : undefined;
  const refundedAmount = entry?.refundedAmount || 0;
  const remainingTotal = Math.max(0, order.net_total - refundedAmount);
  return {
    isRefund,
    targetKey,
    refundedAmount,
    remainingTotal,
    isFullyRefunded: !isRefund && order.net_total > 0 && remainingTotal <= 0,
    isPartiallyRefunded: !isRefund && refundedAmount > 0 && remainingTotal > 0,
    refundedQtyByKey: entry?.refundedQtyByKey,
  };
}

export function computeSoldBySku(orders: SalesHistoryItem[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const order of orders) {
    const sign = isRefundOrder(order) ? -1 : 1;
    for (const item of order.items) {
      const key = skuKey(item.sku);
      if (!key) continue;
      map.set(key, (map.get(key) || 0) + sign * item.qty);
    }
  }
  for (const [key, val] of map.entries()) {
    if (val < 0) map.set(key, 0);
  }
  return map;
}

export function mergeOrders(
  localHistory: SalesHistoryItem[],
  remoteOrders: SalesHistoryItem[]
): SalesHistoryItem[] {
  const byId = new Map<string, SalesHistoryItem>();
  const receiptCounts = new Map<string, number>();
  const refCounts = new Map<string, number>();

  for (const r of remoteOrders) {
    if (r.receipt_no) {
      receiptCounts.set(r.receipt_no, (receiptCounts.get(r.receipt_no) || 0) + 1);
    }
    if (r.ref_order) {
      refCounts.set(r.ref_order, (refCounts.get(r.ref_order) || 0) + 1);
    }
  }

  const remoteKeyByUniqueRef = new Map<string, string>();
  const remoteKeyByUniqueReceipt = new Map<string, string>();

  for (const r of remoteOrders) {
    byId.set(r.order_id, { ...r, source: 'sheet', is_local_pending: false });
    if (r.ref_order && refCounts.get(r.ref_order) === 1) {
      remoteKeyByUniqueRef.set(r.ref_order, r.order_id);
    }
    if (r.receipt_no && receiptCounts.get(r.receipt_no) === 1) {
      remoteKeyByUniqueReceipt.set(r.receipt_no, r.order_id);
    }
  }

  for (const l of localHistory) {
    const matchedId =
      (l.receipt_no ? remoteKeyByUniqueReceipt.get(l.receipt_no) : undefined) ||
      (l.ref_order ? remoteKeyByUniqueRef.get(l.ref_order) : undefined);

    if (matchedId) {
      const existing = byId.get(matchedId)!;
      byId.set(matchedId, {
        ...existing,
        items: l.items.some((i) => i.unit_price > 0) ? l.items : existing.items,
        photo_base64: l.photo_base64 || existing.photo_base64,
        photo_url: existing.photo_url || l.photo_url,
        ref_order: existing.ref_order || l.ref_order,
        is_local_pending: false,
        last_error: undefined,
        is_permanent_error: undefined,
      });
    } else {
      byId.set(l.order_id, { ...l, source: l.source || 'local' });
    }
  }

  return Array.from(byId.values()).sort((a, b) =>
    String(b.timestamp || '').localeCompare(String(a.timestamp || ''))
  );
}
