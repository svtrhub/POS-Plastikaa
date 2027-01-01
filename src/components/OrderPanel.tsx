import React, { useState } from 'react';
import {
  Camera,
  Delete,
  Eye,
  Loader2,
  Printer,
  QrCode,
  ShoppingBag,
  X,
} from 'lucide-react';
import { OrderItem, PaymentMethod } from '../types';
import { formatNumber, formatRupiah } from '../utils/format';
import { compressImageFile } from '../utils/imageCompress';
import { PaymentToggle } from './PaymentToggle';

export type NumpadMode = 'qty' | 'diskon';

interface OrderPanelProps {
  items: OrderItem[];
  selectedProductId: string | null;
  onSelectLine: (productId: string) => void;
  onRemoveLine: (productId: string) => void;
  onClearCart: () => void;
  numpadMode: NumpadMode;
  onModeChange: (mode: NumpadMode) => void;
  onNumpadDigit: (digit: string) => void;
  onNumpadBackspace: () => void;
  onNumpadClear: () => void;
  grossTotal: number;
  discount: number;
  netTotal: number;
  paymentMethod: PaymentMethod;
  onPaymentChange: (method: PaymentMethod) => void;
  photoBase64: string;
  onPhotoCaptured: (base64: string, mime: string) => void;
  onViewPhoto: () => void;
  onShowQris: () => void;
  hasQrisImage: boolean;
  onSubmit: () => void;
  isSubmitting: boolean;
  isPrinterConnected: boolean;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
  onCloseDrawer?: () => void;
}

export const OrderPanel: React.FC<OrderPanelProps> = ({
  items,
  selectedProductId,
  onSelectLine,
  onRemoveLine,
  onClearCart,
  numpadMode,
  onModeChange,
  onNumpadDigit,
  onNumpadBackspace,
  onNumpadClear,
  grossTotal,
  discount,
  netTotal,
  paymentMethod,
  onPaymentChange,
  photoBase64,
  onPhotoCaptured,
  onViewPhoto,
  onShowQris,
  hasQrisImage,
  onSubmit,
  isSubmitting,
  isPrinterConnected,
  onNotify,
  onCloseDrawer,
}) => {
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);

  const isQRIS = paymentMethod === 'QRIS';
  const hasItems = items.length > 0;
  const hasPhoto = Boolean(photoBase64);
  const needsPhoto = isQRIS && !hasPhoto;
  const canSubmit = hasItems && !needsPhoto && !isSubmitting;
  const totalCount = items.reduce((s, i) => s + i.qty, 0);
  const qtyActive = numpadMode === 'qty' && hasItems && Boolean(selectedProductId);
  const digitDim = numpadMode === 'qty' && !hasItems;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isQRIS) return;
    setIsProcessingPhoto(true);
    try {
      const result = await compressImageFile(file);
      onPhotoCaptured(result.base64, result.mime);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memproses foto', 'error');
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  const keys = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['000', '0', 'C'],
  ];

  return (
    <aside className="flex flex-col h-full bg-white border-r border-[rgba(17,24,23,0.08)] select-none">
      {/* Top Order Bar — h-14 aligns 1:1 with right-side category bar */}
      <div className="shrink-0 h-14 px-4 flex items-center justify-between border-b border-[rgba(17,24,23,0.08)]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[14px] font-semibold tracking-[-0.01em] text-[#141A19] truncate">
            Pesanan
          </span>
          {totalCount > 0 && (
            <span className="font-mono num text-[12px] text-[#636E6B]">{totalCount}</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {hasItems && (
            <button
              type="button"
              onClick={onClearCart}
              className="tactile h-9 px-3 rounded-lg text-[12px] font-medium text-[#B42318] hover:bg-[#FDF2F2]"
            >
              Kosongkan
            </button>
          )}
          {onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              className="tactile w-9 h-9 rounded-lg flex items-center justify-center text-[#525E5C] hover:bg-[#ECECE7]"
              aria-label="Tutup panel pesanan"
            >
              <X strokeWidth={1.6} className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Ticket Lines */}
      <div className="flex-1 min-h-0 scroll-pane divide-y divide-[rgba(17,24,23,0.06)]">
        {!hasItems ? (
          <div className="h-full flex flex-col items-center justify-center text-[#636E6B] px-4 py-8">
            <ShoppingBag strokeWidth={1.5} className="w-6 h-6 mb-2 opacity-50" />
            <span className="text-[13px]">Pilih produk di kanan</span>
          </div>
        ) : (
          items.map((item) => {
            const isSelected = item.productId === selectedProductId && numpadMode === 'qty';
            const lineTotal = item.qty * item.unit_price;
            return (
              <div
                key={item.productId}
                className={`relative flex items-start ${
                  isSelected ? 'bg-[#EEF5F5]' : 'bg-white hover:bg-[#F5F5F2]/60'
                }`}
              >
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-0 bottom-0 w-[2px] bg-[#0A3D4A]"
                  />
                )}
                <button
                  type="button"
                  onClick={() => {
                    onSelectLine(item.productId);
                    onModeChange('qty');
                  }}
                  className="tactile flex-1 min-w-0 px-4 py-3 flex items-start gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A3D4A]/30"
                >
                  <span
                    className={`num min-w-[24px] text-[13px] font-semibold pt-0.5 ${
                      isSelected ? 'text-[#0A3D4A]' : 'text-[#141A19]'
                    }`}
                  >
                    {item.qty}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-medium text-[#141A19] leading-[1.35] line-clamp-2">
                      {item.name}
                    </div>
                    <div className="num text-[12px] text-[#636E6B] mt-0.5">
                      {formatNumber(item.unit_price)}
                    </div>
                  </div>
                  <span className="num text-[13px] font-medium text-[#141A19] shrink-0 pt-0.5">
                    {formatNumber(lineTotal)}
                  </span>
                </button>
                {isSelected && (
                  <button
                    type="button"
                    onClick={() => onRemoveLine(item.productId)}
                    className="tactile mr-2 mt-2 w-9 h-9 rounded-md text-[#636E6B] hover:text-[#B42318] hover:bg-[#FDF2F2] flex items-center justify-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3D4A]/30"
                    aria-label={`Hapus ${item.name}`}
                  >
                    <X strokeWidth={1.6} className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Receipt Summary (+ Zero-CLS QRIS Proof Strip so bottom buttons never shift) */}
      <div className="shrink-0 px-4 py-3 border-t border-dashed border-[rgba(17,24,23,0.14)] bg-white space-y-2">
        {isQRIS && (
          <div className="flex items-center gap-2 pb-1">
            {hasQrisImage && (
              <button
                type="button"
                onClick={onShowQris}
                className="keycap h-10 px-3 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[#141A19] text-[13px] font-medium flex items-center gap-1.5 shrink-0"
              >
                <QrCode strokeWidth={1.6} className="w-4 h-4" aria-hidden="true" />
                <span>Kode QRIS</span>
              </button>
            )}

            {hasPhoto ? (
              <div className="flex-1 flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={onViewPhoto}
                  className="keycap flex-1 h-10 px-2.5 rounded-lg border border-[#1B6B52]/30 bg-[#EAF3EF] flex items-center gap-2 min-w-0"
                  title="Lihat bukti QRIS"
                >
                  <img
                    src={photoBase64}
                    alt="Bukti QRIS"
                    width={24}
                    height={24}
                    className="w-6 h-6 rounded object-cover shrink-0"
                  />
                  <span className="text-[12.5px] font-medium text-[#1B6B52] truncate">
                    Bukti siap
                  </span>
                  <Eye strokeWidth={1.6} className="w-4 h-4 text-[#1B6B52] ml-auto shrink-0" aria-hidden="true" />
                </button>
                <label
                  className="keycap h-10 px-3 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[#525E5C] text-[12.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                  title="Ganti foto bukti QRIS"
                >
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleFileChange}
                    disabled={isProcessingPhoto}
                    className="sr-only"
                  />
                  {isProcessingPhoto ? (
                    <Loader2 strokeWidth={1.6} className="w-4 h-4 animate-spin text-[#0A3D4A]" />
                  ) : (
                    <span>Ganti</span>
                  )}
                </label>
              </div>
            ) : (
              <label
                aria-disabled={isProcessingPhoto}
                className={`keycap flex-1 h-10 px-3 rounded-lg border text-[13px] font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                  hasItems
                    ? 'bg-white border-[#0A3D4A] text-[#0A3D4A]'
                    : 'bg-white border-[rgba(17,24,23,0.12)] text-[#141A19]'
                }`}
              >
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  disabled={isProcessingPhoto}
                  onChange={handleFileChange}
                  className="sr-only"
                />
                {isProcessingPhoto ? (
                  <Loader2 strokeWidth={1.6} className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera strokeWidth={1.6} className="w-4 h-4" aria-hidden="true" />
                )}
                <span>Ambil Bukti QRIS</span>
              </label>
            )}
          </div>
        )}

        <div>
          {discount > 0 && (
            <div className="flex items-center justify-between text-[12px] text-[#525E5C] mb-1">
              <span>Subtotal</span>
              <span className="num">{formatRupiah(grossTotal)}</span>
            </div>
          )}
          {discount > 0 && (
            <button
              type="button"
              onClick={() => onModeChange('diskon')}
              className={`w-full flex items-center justify-between text-[12px] font-medium mb-1.5 rounded px-1 -mx-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3D4A]/30 ${
                numpadMode === 'diskon' ? 'bg-[#EEF5F5] text-[#0A3D4A]' : 'text-[#B42318]'
              }`}
            >
              <span>Diskon</span>
              <span className="num">-{formatRupiah(discount)}</span>
            </button>
          )}
          <div className="flex items-baseline justify-between">
            <span className="text-[14px] font-medium text-[#525E5C]">Total</span>
            <span className="num text-[22px] font-semibold tracking-[-0.02em] text-[#141A19]">
              {formatRupiah(netTotal)}
            </span>
          </div>
        </div>
      </div>

      {/* Physical Tactile Keycap Numpad */}
      <div className="shrink-0 p-3 bg-[#F5F5F2] border-t border-[rgba(17,24,23,0.08)]">
        <div className="grid grid-cols-4 gap-2">
          {keys[0].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => onNumpadDigit(k)}
              className={`keycap num h-11 rounded-lg border border-[rgba(17,24,23,0.08)] bg-white text-[16px] font-medium ${
                digitDim ? 'text-[#636E6B]' : 'text-[#141A19]'
              }`}
            >
              {k}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onModeChange('qty')}
            className={`keycap h-11 rounded-lg border text-[13px] font-medium ${
              qtyActive
                ? 'bg-[#EEF5F5] border-[#0A3D4A] text-[#0A3D4A]'
                : 'bg-white border-[rgba(17,24,23,0.08)] text-[#525E5C]'
            }`}
          >
            Qty
          </button>

          {keys[1].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => onNumpadDigit(k)}
              className={`keycap num h-11 rounded-lg border border-[rgba(17,24,23,0.08)] bg-white text-[16px] font-medium ${
                digitDim ? 'text-[#636E6B]' : 'text-[#141A19]'
              }`}
            >
              {k}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onModeChange('diskon')}
            className={`keycap h-11 rounded-lg border text-[13px] font-medium ${
              numpadMode === 'diskon'
                ? 'bg-[#EEF5F5] border-[#0A3D4A] text-[#0A3D4A]'
                : 'bg-white border-[rgba(17,24,23,0.08)] text-[#525E5C]'
            }`}
          >
            Diskon
          </button>

          {keys[2].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => onNumpadDigit(k)}
              className={`keycap num h-11 rounded-lg border border-[rgba(17,24,23,0.08)] bg-white text-[16px] font-medium ${
                digitDim ? 'text-[#636E6B]' : 'text-[#141A19]'
              }`}
            >
              {k}
            </button>
          ))}
          <button
            type="button"
            onClick={onNumpadBackspace}
            aria-label="Hapus digit"
            className="keycap rounded-lg border border-[rgba(17,24,23,0.08)] bg-white text-[#B42318] flex items-center justify-center row-span-2"
          >
            <Delete strokeWidth={1.75} className="w-5 h-5" />
          </button>

          {keys[3].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => (k === 'C' ? onNumpadClear() : onNumpadDigit(k))}
              className={`keycap num h-11 rounded-lg border text-[15px] font-medium bg-white border-[rgba(17,24,23,0.08)] ${
                k === 'C' || digitDim ? 'text-[#636E6B]' : 'text-[#141A19]'
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      </div>

      {/* Fixed Bottom Controls (Zero-CLS): Full-width PaymentToggle + Hero CTA */}
      <div className="shrink-0 p-3 pt-2 pb-[calc(12px+env(safe-area-inset-bottom,0px))] bg-[#F5F5F2] flex flex-col gap-2">
        <PaymentToggle value={paymentMethod} onChange={onPaymentChange} />

        {/* Single Hero CTA: Deep Petrol */}
        <button
          type="button"
          disabled={!canSubmit}
          onClick={onSubmit}
          className={`tactile w-full h-12 rounded-[10px] font-medium text-[15px] flex items-center justify-between px-4 ${
            canSubmit
              ? 'bg-[#0A3D4A] active:bg-[#062B35] text-white'
              : 'bg-[#ECECE7] text-[#636E6B] cursor-not-allowed'
          }`}
        >
          <span className="flex items-center gap-2">
            {isSubmitting ? (
              <Loader2 strokeWidth={1.6} className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Printer strokeWidth={1.6} className="w-4 h-4" aria-hidden="true" />
            )}
            <span>
              {isSubmitting
                ? 'Menyimpan…'
                : !hasItems
                  ? 'Pilih produk'
                  : needsPhoto
                    ? 'Wajib foto QRIS'
                    : isPrinterConnected
                      ? 'Bayar & Cetak'
                      : 'Simpan pesanan'}
            </span>
          </span>
          <span className="num font-semibold">{formatRupiah(netTotal)}</span>
        </button>
      </div>
    </aside>
  );
};
