import React from 'react';
import { ExternalLink, Eye, Printer } from 'lucide-react';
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
    <main className="flex-1 min-h-0 scroll-pane p-4 max-w-4xl w-full mx-auto">
      {/* Compact metrics strip */}
      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-4">
          <div className="text-[12px] text-[#525E5C]">Transaksi</div>
          <div className="num text-[20px] font-semibold tracking-[-0.02em] text-[#141A19] mt-1">
            {history.length}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-4">
          <div className="text-[12px] text-[#525E5C]">Total</div>
          <div className="num text-[20px] font-semibold tracking-[-0.02em] text-[#141A19] mt-1 truncate">
            {formatRupiah(todayTotal)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-4">
          <div className="text-[12px] text-[#525E5C]">Antrean</div>
          <div
            className="num text-[20px] font-semibold tracking-[-0.02em] mt-1"
            style={{ color: pendingCount > 0 ? '#0A3D4A' : '#1B6B52' }}
          >
            {pendingCount}
          </div>
        </div>
      </div>

      {history.length === 0 ? (
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-12 text-center text-[#889390] text-[14px]">
          Belum ada transaksi
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {history.map((order) => {
            const localPhoto = order.photo_base64 && order.photo_base64.startsWith('data:image/')
              ? order.photo_base64
              : '';
            const drivePhotoUrl = order.photo_url && order.photo_url.startsWith('https://')
              ? order.photo_url
              : '';
            const statusDot = order.is_local_pending ? '#A86424' : '#1B6B52';
            const statusLabel = order.is_local_pending ? 'Antre' : 'Tersinkron';
            return (
              <div
                key={order.order_id}
                className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="font-mono num text-[13px] font-medium text-[#141A19]">
                        {order.ref_order || order.receipt_no}
                      </span>
                      <span className="text-[12px] text-[#525E5C]">
                        {order.payment_method}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[12px] text-[#525E5C]">
                        <span
                          aria-hidden="true"
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: statusDot }}
                        />
                        {statusLabel}
                      </span>
                    </div>
                    <div className="font-mono num text-[12px] text-[#889390] mt-1">
                      {formatDisplayDateTime(order.timestamp)} · {order.receipt_no}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="num text-[15px] font-semibold text-[#141A19]">
                      {formatRupiah(order.net_total)}
                    </div>
                    {order.discount_total > 0 && (
                      <div className="num text-[12px] text-[#B42318]">
                        Diskon -{formatRupiah(order.discount_total)}
                      </div>
                    )}
                  </div>
                </div>

                <div className="text-[13px] text-[#525E5C] border-t border-[rgba(17,24,23,0.06)] pt-2.5 space-y-1">
                  {order.items.map((item, idx) => (
                    <div key={`${item.sku}-${idx}`} className="flex justify-between gap-2">
                      <span className="truncate">
                        <span className="num font-medium text-[#141A19] mr-1.5">{item.qty}×</span>
                        {item.name}
                      </span>
                      <span className="num text-[#525E5C] shrink-0">
                        {formatRupiah(item.qty * item.unit_price)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  {localPhoto ? (
                    <button
                      type="button"
                      onClick={() => onViewPhoto(localPhoto)}
                      className="keycap h-8 px-3 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[#141A19] text-[12px] font-medium flex items-center gap-1.5"
                    >
                      <Eye strokeWidth={1.6} className="w-4 h-4 text-[#525E5C]" aria-hidden="true" />
                      <span>Foto</span>
                    </button>
                  ) : drivePhotoUrl ? (
                    <a
                      href={drivePhotoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="keycap h-8 px-3 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[#141A19] text-[12px] font-medium flex items-center gap-1.5"
                    >
                      <ExternalLink strokeWidth={1.6} className="w-3.5 h-3.5 text-[#525E5C]" aria-hidden="true" />
                      <span>Bukti</span>
                    </a>
                  ) : null}
                  <button
                    type="button"
                    disabled={!isPrinterConnected}
                    onClick={() => onReprint(order)}
                    className={`tactile h-8 px-3 rounded-lg text-[12px] font-medium flex items-center gap-1.5 ${
                      isPrinterConnected
                        ? 'bg-[#0A3D4A] active:bg-[#062B35] text-white'
                        : 'bg-[#ECECE7] text-[#889390] cursor-not-allowed'
                    }`}
                  >
                    <Printer strokeWidth={1.6} className="w-4 h-4" />
                    <span>Cetak ulang</span>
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
