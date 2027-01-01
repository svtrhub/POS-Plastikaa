import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, Minus, Plus, QrCode, RotateCcw, X } from 'lucide-react';
import { OrderItem, PaymentMethod, SalesHistoryItem } from '../types';
import { formatRupiah } from '../utils/format';
import { playTone } from '../utils/sound';

export interface RefundSummaryEntry {
  refundedAmount: number;
  refundedQtyByKey: Map<string, number>;
}

export interface RefundSubmitPayload {
  order: SalesHistoryItem;
  items: OrderItem[];
  refundAmount: number;
  paymentMethod: PaymentMethod;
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
  return item.sku.trim().toUpperCase() || item.name.trim().toLowerCase();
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

interface RefundLine {
  item: OrderItem;
  resolvedName: string;
  unitPrice: number;
  maxQty: number;
}

interface RefundModalProps {
  order: SalesHistoryItem | null;
  remainingTotal: number;
  refundedQtyByKey?: Map<string, number>;
  productNameBySku: Map<string, string>;
  productPriceBySku: Map<string, number>;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (payload: RefundSubmitPayload) => void;
}

export const RefundModal: React.FC<RefundModalProps> = ({
  order,
  remainingTotal,
  refundedQtyByKey,
  productNameBySku,
  productPriceBySku,
  isSubmitting,
  onClose,
  onConfirm,
}) => {
  const lines: RefundLine[] = useMemo(() => {
    if (!order) return [];
    const consumed = new Map<string, number>();
    return order.items.map((item) => {
      const itemKey = getRefundItemKey(item);
      const alreadyRefunded = refundedQtyByKey?.get(itemKey) || 0;
      const usedSoFar = consumed.get(itemKey) || 0;
      const deduct = Math.min(item.qty, Math.max(0, alreadyRefunded - usedSoFar));
      consumed.set(itemKey, usedSoFar + deduct);

      const skuKey = item.sku.trim().toUpperCase();
      return {
        item,
        resolvedName: (skuKey && productNameBySku.get(skuKey)) || item.name,
        unitPrice: item.unit_price || (skuKey ? productPriceBySku.get(skuKey) || 0 : 0),
        maxQty: Math.max(0, item.qty - deduct),
      };
    });
  }, [order, refundedQtyByKey, productNameBySku, productPriceBySku]);

  const [qtys, setQtys] = useState<number[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Tunai');
  const [customAmount, setCustomAmount] = useState<string | null>(null);

  useEffect(() => {
    if (!order) return;
    setQtys(lines.map((l) => l.maxQty));
    setPaymentMethod(order.payment_method);
    setCustomAmount(null);
  }, [order?.order_id, lines]);

  useEffect(() => {
    if (!order) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [order, isSubmitting, onClose]);

  if (!order) return null;

  const isFullRemaining = lines.every((l, idx) => (qtys[idx] ?? l.maxQty) === l.maxQty);
  const autoAmount = isFullRemaining
    ? remainingTotal
    : Math.min(
        remainingTotal,
        lines.reduce((sum, l, idx) => sum + (qtys[idx] ?? 0) * l.unitPrice, 0)
      );

  const refundAmount =
    customAmount !== null
      ? Math.min(remainingTotal, Math.max(0, parseInt(customAmount, 10) || 0))
      : autoAmount;

  const selectedItems: OrderItem[] = lines
    .map((l, idx) => {
      const qty = qtys[idx] ?? 0;
      if (qty <= 0) return null;
      return {
        ...l.item,
        name: l.resolvedName,
        qty,
        unit_price: l.unitPrice,
      };
    })
    .filter((it): it is OrderItem => it !== null);

  const canConfirm = selectedItems.length > 0 && refundAmount > 0 && !isSubmitting;

  const adjustQty = (index: number, delta: number) => {
    playTone('tap');
    setCustomAmount(null);
    setQtys((prev) =>
      prev.map((val, idx) => {
        if (idx !== index) return val;
        return Math.min(lines[idx].maxQty, Math.max(0, val + delta));
      })
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#141A19]/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="refund-modal-title"
        className="w-full max-w-md max-h-[90vh] bg-white rounded-2xl border border-[rgba(17,24,23,0.08)] shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-14 px-5 border-b border-[rgba(17,24,23,0.08)] flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <h2
              id="refund-modal-title"
              className="text-[15px] font-semibold tracking-[-0.01em] text-[#141A19]"
            >
              Retur · Pengembalian Dana
            </h2>
            <div className="font-mono num text-[11px] text-[#889390] truncate">
              {order.ref_order || order.receipt_no}
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="tactile w-8 h-8 rounded-lg flex items-center justify-center text-[#525E5C] hover:bg-[#ECECE7] shrink-0"
            aria-label="Tutup"
          >
            <X strokeWidth={1.6} className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="scroll-pane p-5 space-y-4">
          {/* Items checklist with qty steppers */}
          <div className="space-y-2">
            <div className="text-[12px] font-medium text-[#525E5C]">
              Pilih barang yang diretur
            </div>
            <div className="divide-y divide-[rgba(17,24,23,0.06)] border border-[rgba(17,24,23,0.08)] rounded-xl overflow-hidden">
              {lines.map((line, idx) => {
                const qty = qtys[idx] ?? 0;
                const disabledLine = line.maxQty <= 0;
                return (
                  <div
                    key={`${line.item.sku}-${idx}`}
                    className={`px-3 py-2.5 flex items-center justify-between gap-3 ${
                      disabledLine ? 'bg-[#F5F5F2] opacity-55' : 'bg-white'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-[#141A19] leading-[1.3] line-clamp-2">
                        {line.resolvedName}
                      </div>
                      <div className="font-mono num text-[11px] text-[#889390] mt-0.5">
                        {line.item.sku ? `${line.item.sku} · ` : ''}
                        Maks {line.maxQty}
                        {line.unitPrice > 0 ? ` · ${formatRupiah(line.unitPrice)}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={disabledLine || qty <= 0}
                        onClick={() => adjustQty(idx, -1)}
                        aria-label={`Kurangi ${line.resolvedName}`}
                        className="keycap w-8 h-8 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[#141A19] flex items-center justify-center disabled:opacity-35 disabled:shadow-none"
                      >
                        <Minus strokeWidth={1.7} className="w-3.5 h-3.5" />
                      </button>
                      <span className="num w-7 text-center text-[14px] font-semibold text-[#141A19]">
                        {qty}
                      </span>
                      <button
                        type="button"
                        disabled={disabledLine || qty >= line.maxQty}
                        onClick={() => adjustQty(idx, 1)}
                        aria-label={`Tambah ${line.resolvedName}`}
                        className="keycap w-8 h-8 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[#141A19] flex items-center justify-center disabled:opacity-35 disabled:shadow-none"
                      >
                        <Plus strokeWidth={1.7} className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Refund payment method */}
          <div className="space-y-1.5">
            <div className="text-[12px] font-medium text-[#525E5C]">Metode pengembalian</div>
            <div className="grid grid-cols-2 bg-[#ECECE7] p-1 rounded-[10px] h-10">
              <button
                type="button"
                onClick={() => setPaymentMethod('Tunai')}
                className={`tactile rounded-[6px] text-[13px] font-medium flex items-center justify-center gap-1.5 ${
                  paymentMethod === 'Tunai'
                    ? 'bg-white text-[#141A19] shadow-[0_1px_2px_rgba(17,24,23,0.08)]'
                    : 'text-[#525E5C]'
                }`}
              >
                <Banknote strokeWidth={1.6} className="w-4 h-4" />
                <span>Tunai</span>
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('QRIS')}
                className={`tactile rounded-[6px] text-[13px] font-medium flex items-center justify-center gap-1.5 ${
                  paymentMethod === 'QRIS'
                    ? 'bg-white text-[#141A19] shadow-[0_1px_2px_rgba(17,24,23,0.08)]'
                    : 'text-[#525E5C]'
                }`}
              >
                <QrCode strokeWidth={1.6} className="w-4 h-4" />
                <span>QRIS</span>
              </button>
            </div>
          </div>

          {/* Refund Amount */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <label htmlFor="refund-amount-input" className="font-medium text-[#525E5C]">
                Nominal pengembalian (maks {formatRupiah(remainingTotal)})
              </label>
              {customAmount !== null && (
                <button
                  type="button"
                  onClick={() => setCustomAmount(null)}
                  className="text-[#0A3D4A] font-medium hover:underline"
                >
                  Otomatis
                </button>
              )}
            </div>
            <input
              id="refund-amount-input"
              type="text"
              inputMode="numeric"
              value={customAmount !== null ? customAmount : String(autoAmount)}
              onChange={(e) => {
                const digits = e.target.value.replace(/[^0-9]/g, '');
                setCustomAmount(digits);
              }}
              className="w-full h-10 px-3 rounded-lg bg-[#F5F5F2] border border-[rgba(17,24,23,0.1)] num font-semibold text-[15px] text-[#141A19] focus:outline-none focus:bg-white focus-visible:border-[#B42318] focus-visible:ring-2 focus-visible:ring-[#B42318]/15"
            />
          </div>

          {/* Summary Box */}
          <div className="rounded-xl border border-[#B42318]/20 bg-[#FDF2F2] px-4 py-3 flex items-baseline justify-between text-[#B42318]">
            <span className="text-[13px] font-medium">Total retur</span>
            <span className="num text-[22px] font-semibold tracking-[-0.02em]">
              -{formatRupiah(refundAmount)}
            </span>
          </div>
        </div>

        {/* Footer CTA */}
        <div className="p-4 bg-[#F5F5F2] border-t border-[rgba(17,24,23,0.08)] shrink-0">
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() =>
              onConfirm({
                order,
                items: selectedItems,
                refundAmount,
                paymentMethod,
              })
            }
            className={`tactile w-full h-12 rounded-[10px] font-medium text-[15px] flex items-center justify-center gap-2 ${
              canConfirm
                ? 'bg-[#B42318] active:bg-[#912018] text-white'
                : 'bg-[#ECECE7] text-[#889390] cursor-not-allowed'
            }`}
          >
            <RotateCcw strokeWidth={1.6} className="w-4 h-4" aria-hidden="true" />
            <span>
              {isSubmitting
                ? 'Memproses…'
                : `Proses Retur (-${formatRupiah(refundAmount)})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
