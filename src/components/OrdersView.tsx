import React from 'react';
import { Banknote, CheckCircle2, Clock, Eye, Printer, QrCode } from 'lucide-react';
import { SalesHistoryItem } from '../types';
import { formatDisplayDateTime, formatRupiah } from '../utils/format';

interface OrdersViewProps {
  history: SalesHistoryItem[];
  isPrinterConnected: boolean;
  onReprint: (order: SalesHistoryItem) => void;
  onViewPhoto: (url: string) => void;
}

export const OrdersView: React.FC<OrdersViewProps> = ({
  history,
  isPrinterConnected,
  onReprint,
  onViewPhoto,
}) => {
  const todayTotal = history.reduce((sum, h) => sum + h.net_total, 0);
  const pendingCount = history.filter((h) => h.is_local_pending).length;

  return (
    <main className="flex-1 min-h-0 scroll-pane p-3 sm:p-4 max-w-4xl w-full mx-auto">
      {/* Compact stats bar */}
      <div className="grid grid-cols-3 gap-2 mb-3">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3">
          <div className="text-[11px] font-semibold text-[#64748B]">Transaksi</div>
          <div className="num text-[18px] font-bold text-[#0F172A] mt-0.5">{history.length}</div>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3">
          <div className="text-[11px] font-semibold text-[#64748B]">Total</div>
          <div className="num text-[18px] font-bold text-[#0B3B49] mt-0.5 truncate">
            {formatRupiah(todayTotal)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3">
          <div className="text-[11px] font-semibold text-[#64748B]">Antrean</div>
          <div
            className={`num text-[18px] font-bold mt-0.5 ${
              pendingCount > 0 ? 'text-[#0E7C86]' : 'text-[#1E8E5A]'
            }`}
          >
            {pendingCount}
          </div>
        </div>
      </div>

      {history.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-10 text-center text-[#94A3B8] text-[14px]">
          Belum ada transaksi.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {history.map((order) => {
            const photo = order.photo_url || order.photo_base64 || '';
            return (
              <div
                key={order.order_id}
                className="bg-white rounded-xl border border-[#E2E8F0] p-3 flex flex-col gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="num text-[14px] font-bold text-[#0F172A]">
                        {order.ref_order || order.receipt_no}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                          order.payment_method === 'QRIS'
                            ? 'bg-[#E6F5F6] text-[#0E7C86]'
                            : 'bg-[#F1F5F9] text-[#334155]'
                        }`}
                      >
                        {order.payment_method === 'QRIS' ? (
                          <QrCode className="w-3 h-3" />
                        ) : (
                          <Banknote className="w-3 h-3" />
                        )}
                        {order.payment_method}
                      </span>
                      {order.is_local_pending ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold bg-[#FEF3C7] text-[#92400E]">
                          <Clock className="w-3 h-3" />
                          Antre
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold bg-[#E8F7EF] text-[#1E8E5A]">
                          <CheckCircle2 className="w-3 h-3" />
                          Sync
                        </span>
                      )}
                    </div>
                    <div className="num text-[11px] text-[#64748B] mt-0.5">
                      {formatDisplayDateTime(order.timestamp)} · {order.receipt_no}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="num text-[15px] font-bold text-[#0B3B49]">
                      {formatRupiah(order.net_total)}
                    </div>
                    {order.discount_total > 0 && (
                      <div className="num text-[11px] text-[#DC2626]">
                        Diskon -{formatRupiah(order.discount_total)}
                      </div>
                    )}
                  </div>
                </div>

                <div className="text-[12px] text-[#334155] border-t border-[#F1F5F9] pt-2 space-y-0.5">
                  {order.items.map((item, idx) => (
                    <div key={`${item.sku}-${idx}`} className="flex justify-between gap-2">
                      <span className="truncate">
                        <strong className="num">{item.qty}x</strong> {item.name}
                      </span>
                      <span className="num text-[#64748B] shrink-0">
                        {formatRupiah(item.qty * item.unit_price)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  {photo && (
                    <button
                      type="button"
                      onClick={() => onViewPhoto(photo)}
                      className="tactile h-8 px-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] text-[12px] font-semibold flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Foto</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!isPrinterConnected}
                    onClick={() => onReprint(order)}
                    className={`tactile h-8 px-3 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 ${
                      isPrinterConnected
                        ? 'bg-[#0B3B49] text-white'
                        : 'bg-[#F1F5F9] text-[#94A3B8] cursor-not-allowed'
                    }`}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Cetak Ulang</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
};
