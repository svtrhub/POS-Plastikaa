import React, { useMemo, useState } from 'react';
import { ExternalLink, Eye, Printer, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import {
  getRefundInfo,
  isRefundOrder,
  matchesTokens,
  RefundSummaryEntry,
  skuKey,
} from '../domain/orders';
import { SalesHistoryItem } from '../types';
import { formatDisplayDateTime, formatRupiah } from '../utils/format';

interface OrdersViewProps {
  history: SalesHistoryItem[];
  refundSummary: Map<string, RefundSummaryEntry>;
  productNameBySku: Map<string, string>;
  searchQuery: string;
  isLoadingOrders: boolean;
  isPrinterConnected: boolean;
  ordersDays: number;
  ordersHasMore: boolean;
  onRefreshOrders: () => void;
  onLoadMoreOrders: () => void;
  onReprint: (order: SalesHistoryItem) => void;
  onRequestRefund: (order: SalesHistoryItem) => void;
  onRetryOrder: (orderId: string) => void;
  onRetryOrderWithoutPhoto: (orderId: string) => void;
  onDiscardQueuedOrder: (orderId: string) => void;
  onConnectPrinter: () => void;
  onViewPhoto: (url: string) => void;
}

type PaymentFilter = 'ALL' | 'Tunai' | 'QRIS' | 'Retur';
const PAGE_SIZE = 40;

export const OrdersView: React.FC<OrdersViewProps> = ({
  history,
  refundSummary,
  productNameBySku,
  searchQuery,
  isLoadingOrders,
  isPrinterConnected,
  ordersDays,
  ordersHasMore,
  onRefreshOrders,
  onLoadMoreOrders,
  onReprint,
  onRequestRefund,
  onRetryOrder,
  onRetryOrderWithoutPhoto,
  onDiscardQueuedOrder,
  onConnectPrinter,
  onViewPhoto,
}) => {
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('ALL');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  const resolveName = (sku: string, fallback: string) => {
    const key = skuKey(sku);
    return (key && productNameBySku.get(key)) || fallback;
  };

  const filteredOrders = useMemo(() => {
    return history.filter((order) => {
      if (paymentFilter === 'Retur') {
        if (!isRefundOrder(order)) return false;
      } else if (paymentFilter !== 'ALL' && order.payment_method !== paymentFilter) {
        return false;
      }
      const hay = [
        order.ref_order || '',
        order.receipt_no || '',
        order.payment_method,
        order.status || '',
        order.timestamp,
        ...order.items.map((i) => `${i.sku} ${resolveName(i.sku, i.name)} ${i.name}`),
      ].join(' ');
      return matchesTokens(hay, searchQuery);
    });
  }, [history, searchQuery, paymentFilter, productNameBySku]);

  const visibleOrders = useMemo(
    () => filteredOrders.slice(0, visibleLimit),
    [filteredOrders, visibleLimit]
  );

  const totalRevenue = useMemo(
    () => filteredOrders.reduce((sum, h) => sum + h.net_total, 0),
    [filteredOrders]
  );
  const pendingCount = useMemo(
    () => history.filter((h) => h.is_local_pending).length,
    [history]
  );

  return (
    <main className="flex-1 min-h-0 scroll-pane p-4 max-w-4xl w-full mx-auto">
      {/* Metrics strip */}
      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-4">
          <div className="text-[12px] text-[#525E5C]">Transaksi</div>
          <div className="num text-[20px] font-semibold tracking-[-0.02em] text-[#141A19] mt-1">
            {filteredOrders.length}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-4">
          <div className="text-[12px] text-[#525E5C]">Total</div>
          <div className="num text-[20px] font-semibold tracking-[-0.02em] text-[#141A19] mt-1 truncate">
            {formatRupiah(totalRevenue)}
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

      {/* Filter & refresh toolbar */}
      <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <div className="flex items-center gap-1.5">
          {(['ALL', 'Tunai', 'QRIS', 'Retur'] as PaymentFilter[]).map((key) => {
            const active = paymentFilter === key;
            const label = key === 'ALL' ? 'Semua' : key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setPaymentFilter(key);
                  setVisibleLimit(PAGE_SIZE);
                }}
                className={`tactile h-8 px-3 rounded-lg text-[13px] font-medium border ${
                  active
                    ? 'bg-[#0A3D4A] text-white border-[#0A3D4A]'
                    : 'bg-white text-[#525E5C] border-[rgba(17,24,23,0.08)] hover:text-[#141A19]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={isLoadingOrders}
          onClick={onRefreshOrders}
          className="keycap h-8 px-3 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[#141A19] text-[12px] font-medium flex items-center gap-1.5"
        >
          <RefreshCw
            strokeWidth={1.6}
            className={`w-3.5 h-3.5 text-[#525E5C] ${isLoadingOrders ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{isLoadingOrders ? 'Memuat…' : `Muat (${ordersDays > 0 ? `${ordersDays} hari` : 'Semua'})`}</span>
        </button>
      </div>

      {filteredOrders.length === 0 ? (
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-12 text-center text-[#889390] text-[14px]">
          {isLoadingOrders ? 'Memuat daftar pesanan…' : 'Tidak ada pesanan'}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {visibleOrders.map((order) => {
            const localPhoto =
              order.photo_base64 && order.photo_base64.startsWith('data:image/')
                ? order.photo_base64
                : '';
            const drivePhotoUrl =
              order.photo_url && order.photo_url.startsWith('https://') ? order.photo_url : '';
            const statusDot = order.is_permanent_error
              ? '#DC2626'
              : order.is_local_pending
                ? '#A86424'
                : '#1B6B52';
            const statusLabel = order.is_permanent_error
              ? 'Gagal sync'
              : order.is_local_pending
                ? 'Antre'
                : order.status || 'Lunas';

            const {
              isRefund,
              remainingTotal,
              isFullyRefunded,
              isPartiallyRefunded,
            } = getRefundInfo(order, refundSummary);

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
                      {isRefund && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#FDF2F2] text-[#B42318] border border-[#B42318]/15">
                          Retur
                        </span>
                      )}
                      {isFullyRefunded && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#ECECE7] text-[#525E5C]">
                          Diretur
                        </span>
                      )}
                      {isPartiallyRefunded && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#FDF6EC] text-[#A86424] border border-[#A86424]/20">
                          Retur sebagian
                        </span>
                      )}
                    </div>
                    <div className="font-mono num text-[12px] text-[#889390] mt-1">
                      {formatDisplayDateTime(order.timestamp)}
                      {order.ref_order && order.receipt_no !== order.ref_order
                        ? ` · ${order.receipt_no}`
                        : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className="num text-[15px] font-semibold"
                      style={{ color: isRefund ? '#B42318' : '#141A19' }}
                    >
                      {formatRupiah(order.net_total)}
                    </div>
                    {order.discount_total > 0 && (
                      <div className="num text-[12px] text-[#B42318]">
                        Diskon -{formatRupiah(order.discount_total)}
                      </div>
                    )}
                  </div>
                </div>

                {/* Sync Error Banner & Recovery Actions (L6) */}
                {order.is_local_pending && order.last_error && (
                  <div className="text-[12px] text-[#B42318] bg-[#FDF2F2] border border-[#B42318]/15 rounded-lg px-3 py-2 flex flex-col gap-2">
                    <div>Gagal kirim: {order.last_error}</div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onRetryOrder(order.order_id)}
                        className="keycap h-7 px-2.5 rounded-md bg-white border border-[#B42318]/25 text-[#B42318] text-[11px] font-medium"
                      >
                        Coba lagi
                      </button>
                      {localPhoto && (
                        <button
                          type="button"
                          onClick={() => onRetryOrderWithoutPhoto(order.order_id)}
                          className="keycap h-7 px-2.5 rounded-md bg-white border border-[rgba(17,24,23,0.12)] text-[#141A19] text-[11px] font-medium"
                        >
                          Kirim tanpa foto
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm('Buang antrean pesanan ini dari perangkat?')) {
                            onDiscardQueuedOrder(order.order_id);
                          }
                        }}
                        className="keycap h-7 px-2.5 rounded-md bg-white border border-[rgba(17,24,23,0.12)] text-[#525E5C] text-[11px] font-medium inline-flex items-center gap-1"
                      >
                        <Trash2 strokeWidth={1.6} className="w-3 h-3" />
                        <span>Buang</span>
                      </button>
                    </div>
                  </div>
                )}

                {order.items.length > 0 && (
                  <div className="text-[13px] text-[#525E5C] border-t border-[rgba(17,24,23,0.06)] pt-2.5 space-y-1">
                    {order.items.map((item, idx) => (
                      <div key={`${item.sku}-${idx}`} className="flex justify-between gap-2">
                        <span className="truncate">
                          <span className="num font-medium text-[#141A19] mr-1.5">
                            {item.qty}×
                          </span>
                          {item.sku && (
                            <span className="font-mono text-[11px] text-[#889390] mr-1.5">
                              {item.sku}
                            </span>
                          )}
                          {resolveName(item.sku, item.name)}
                        </span>
                        {item.unit_price > 0 && (
                          <span className="num text-[#525E5C] shrink-0">
                            {formatRupiah(item.qty * item.unit_price)}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  {!isRefund && !order.is_local_pending && remainingTotal > 0 && (
                    <button
                      type="button"
                      onClick={() => onRequestRefund(order)}
                      className="keycap h-8 px-3 rounded-lg border border-[#B42318]/20 bg-white text-[#B42318] text-[12px] font-medium flex items-center gap-1.5"
                    >
                      <RotateCcw strokeWidth={1.6} className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Retur</span>
                    </button>
                  )}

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
                      <ExternalLink
                        strokeWidth={1.6}
                        className="w-3.5 h-3.5 text-[#525E5C]"
                        aria-hidden="true"
                      />
                      <span>Bukti</span>
                    </a>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => (isPrinterConnected ? onReprint(order) : onConnectPrinter())}
                    className={`tactile h-8 px-3 rounded-lg text-[12px] font-medium flex items-center gap-1.5 ${
                      isPrinterConnected
                        ? 'bg-[#0A3D4A] active:bg-[#062B35] text-white'
                        : 'bg-[#ECECE7] text-[#141A19] hover:bg-[#E2E2DC]'
                    }`}
                  >
                    <Printer strokeWidth={1.6} className="w-4 h-4" aria-hidden="true" />
                    <span>{isPrinterConnected ? 'Cetak struk' : 'Konek & cetak'}</span>
                  </button>
                </div>
              </div>
            );
          })}

          {filteredOrders.length > visibleLimit && (
            <button
              type="button"
              onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
              className="keycap w-full h-10 rounded-xl border border-[rgba(17,24,23,0.1)] bg-white text-[#141A19] text-[13px] font-medium"
            >
              Tampilkan lebih banyak ({filteredOrders.length - visibleLimit} tersisa)
            </button>
          )}

          {ordersHasMore && (
            <button
              type="button"
              disabled={isLoadingOrders}
              onClick={onLoadMoreOrders}
              className="keycap w-full h-10 rounded-xl border border-[rgba(17,24,23,0.1)] bg-white text-[#0A3D4A] text-[13px] font-medium"
            >
              {isLoadingOrders ? 'Memuat dari Sheet…' : 'Muat pesanan lebih lama dari Sheet'}
            </button>
          )}
        </div>
      )}
    </main>
  );
};
