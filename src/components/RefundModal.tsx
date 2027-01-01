import React, { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { getRefundItemKey, skuKey } from '../domain/orders';
import { OrderItem, PaymentMethod, SalesHistoryItem } from '../types';
import { formatRupiah } from '../utils/format';
import { playTone } from '../utils/sound';
import { Modal } from './Modal';
import { PaymentToggle } from './PaymentToggle';

export interface RefundSubmitPayload {
  order: SalesHistoryItem;
  items: OrderItem[];
  refundAmount: number;
  paymentMethod: PaymentMethod;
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

      const key = skuKey(item.sku);
      return {
        item,
        resolvedName: (key && productNameBySku.get(key)) || item.name,
        unitPrice: item.unit_price || (key ? productPriceBySku.get(key) || 0 : 0),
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
    <Modal
      isOpen={Boolean(order)}
      onClose={onClose}
      title="Retur · Pengembalian Dana"
      subtitle={order.ref_order || order.receipt_no}
      maxWidth="md"
      disableClose={isSubmitting}
    >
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
          <PaymentToggle value={paymentMethod} onChange={setPaymentMethod} />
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
    </Modal>
  );
};
