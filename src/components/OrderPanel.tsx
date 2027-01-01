import React, { useState } from 'react';
import {
  Banknote,
  Camera,
  Delete,
  Eye,
  Loader2,
  Printer,
  QrCode,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { OrderItem, PaymentMethod } from '../types';
import { formatNumber, formatRupiah } from '../utils/format';
import { compressImageFile } from '../utils/imageCompress';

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

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isQRIS) return;
    setIsProcessingPhoto(true);
    try {
      const result = await compressImageFile(file);
      onPhotoCaptured(result.base64, result.mime);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memproses foto.', 'error');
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
    <aside className="flex flex-col h-full bg-white border-r border-[#E2E8F0] select-none">
      {/* Top Order Bar */}
      <div className="shrink-0 h-11 px-3 flex items-center justify-between border-b border-[#E2E8F0]">
        <div className="flex items-center gap-2 min-w-0">
          <ShoppingBag className="w-4 h-4 text-[#0B3B49] shrink-0" />
          <span className="text-[13px] font-bold text-[#0F172A] truncate">
            Pesanan ({items.reduce((s, i) => s + i.qty, 0)})
          </span>
        </div>
        <div className="flex items-center gap-1">
          {hasItems && (
            <button
              type="button"
              onClick={onClearCart}
              className="tactile h-7 px-2 rounded-md text-[12px] font-semibold text-[#DC2626] hover:bg-[#FEE2E2] flex items-center gap-1"
              title="Kosongkan pesanan"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus</span>
            </button>
          )}
          {onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              className="tactile w-8 h-8 rounded-md flex items-center justify-center text-[#64748B] hover:bg-[#F1F5F9]"
              aria-label="Tutup panel pesanan"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Order Lines */}
      <div className="flex-1 min-h-0 scroll-pane divide-y divide-[#F1F5F9]">
        {!hasItems ? (
          <div className="h-full flex flex-col items-center justify-center text-[#94A3B8] px-4 py-8">
            <ShoppingBag className="w-8 h-8 mb-2 opacity-40" />
            <span className="text-[13px] font-medium">Ketuk produk untuk menambahkan</span>
          </div>
        ) : (
          items.map((item) => {
            const isSelected = item.productId === selectedProductId && numpadMode === 'qty';
            const lineTotal = item.qty * item.unit_price;
            return (
              <div
                key={item.productId}
                onClick={() => {
                  onSelectLine(item.productId);
                  onModeChange('qty');
                }}
                role="button"
                tabIndex={0}
                className={`tactile px-3 py-2.5 flex items-start gap-2.5 cursor-pointer border-l-[3px] ${
                  isSelected
                    ? 'bg-[#E6F5F6] border-l-[#0E7C86]'
                    : 'bg-white border-l-transparent hover:bg-[#F8FAFC]'
                }`}
              >
                <span
                  className={`num min-w-[26px] text-[13px] font-bold pt-0.5 ${
                    isSelected ? 'text-[#0E7C86]' : 'text-[#0F172A]'
                  }`}
                >
                  {item.qty}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-semibold text-[#0F172A] leading-tight line-clamp-2">
                    {item.name}
                  </div>
                  <div className="num text-[11px] text-[#64748B] mt-0.5">
                    @ {formatNumber(item.unit_price)}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span className="num text-[13px] font-bold text-[#0F172A]">
                    {formatNumber(lineTotal)}
                  </span>
                  {isSelected && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveLine(item.productId);
                      }}
                      className="tactile w-6 h-6 rounded-md bg-[#FEE2E2] text-[#DC2626] flex items-center justify-center"
                      aria-label={`Hapus ${item.name}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Summary */}
      <div className="shrink-0 px-3 py-2 border-t border-[#E2E8F0] bg-[#F8FAFC]">
        {discount > 0 && (
          <div className="flex items-center justify-between text-[12px] text-[#64748B] mb-0.5">
            <span>Subtotal</span>
            <span className="num">{formatRupiah(grossTotal)}</span>
          </div>
        )}
        {discount > 0 && (
          <div
            onClick={() => onModeChange('diskon')}
            className={`flex items-center justify-between text-[12px] font-semibold mb-1 cursor-pointer rounded px-1 -mx-1 ${
              numpadMode === 'diskon' ? 'bg-[#E6F5F6] text-[#0E7C86]' : 'text-[#DC2626]'
            }`}
          >
            <span>Diskon</span>
            <span className="num">-{formatRupiah(discount)}</span>
          </div>
        )}
        <div className="flex items-baseline justify-between">
          <span className="text-[14px] font-bold text-[#0F172A]">Total</span>
          <span className="num text-[21px] font-extrabold tracking-[-0.02em] text-[#0B3B49]">
            {formatRupiah(netTotal)}
          </span>
        </div>
      </div>

      {/* Built-in Tactile Numpad (Odoo-inspired) */}
      <div className="shrink-0 p-2 border-t border-[#E2E8F0] bg-white">
        <div className="grid grid-cols-4 gap-1.5">
          {keys[0].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => onNumpadDigit(k)}
              className="tactile num h-11 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[16px] font-semibold text-[#0F172A]"
            >
              {k}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onModeChange('qty')}
            className={`tactile h-11 rounded-lg border text-[13px] font-bold ${
              numpadMode === 'qty'
                ? 'bg-[#E6F5F6] border-[#0E7C86] text-[#0E7C86]'
                : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569]'
            }`}
          >
            Qty
          </button>

          {keys[1].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => onNumpadDigit(k)}
              className="tactile num h-11 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[16px] font-semibold text-[#0F172A]"
            >
              {k}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onModeChange('diskon')}
            className={`tactile h-11 rounded-lg border text-[13px] font-bold ${
              numpadMode === 'diskon'
                ? 'bg-[#E6F5F6] border-[#0E7C86] text-[#0E7C86]'
                : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569]'
            }`}
          >
            Diskon
          </button>

          {keys[2].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => onNumpadDigit(k)}
              className="tactile num h-11 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[16px] font-semibold text-[#0F172A]"
            >
              {k}
            </button>
          ))}
          <button
            type="button"
            onClick={onNumpadBackspace}
            aria-label="Hapus digit"
            className="tactile h-11 rounded-lg border border-[#FECACA] bg-[#FEE2E2] text-[#DC2626] flex items-center justify-center row-span-2"
            style={{ height: 'auto' }}
          >
            <Delete className="w-5 h-5" />
          </button>

          {keys[3].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => (k === 'C' ? onNumpadClear() : onNumpadDigit(k))}
              className={`tactile num h-11 rounded-lg border text-[15px] font-semibold ${
                k === 'C'
                  ? 'border-[#FDE68A] bg-[#FEF3C7] text-[#92400E]'
                  : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#0F172A]'
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      </div>

      {/* Payment Method + Camera Proof (STRICT QRIS ONLY) + Submit */}
      <div className="shrink-0 p-2.5 pt-1.5 pb-[calc(10px+env(safe-area-inset-bottom,0px))] bg-white border-t border-[#E2E8F0] flex flex-col gap-2">
        <div className="flex items-center gap-1.5">
          {/* Segmented Tunai | QRIS */}
          <div className="flex-1 grid grid-cols-2 bg-[#E2E8F0]/75 p-0.5 rounded-lg h-10">
            <button
              type="button"
              onClick={() => onPaymentChange('Tunai')}
              className={`tactile rounded-md text-[13px] font-semibold flex items-center justify-center gap-1.5 ${
                !isQRIS
                  ? 'bg-white text-[#0B3B49] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                  : 'text-[#64748B]'
              }`}
            >
              <Banknote className="w-4 h-4" />
              <span>Tunai</span>
            </button>
            <button
              type="button"
              onClick={() => onPaymentChange('QRIS')}
              className={`tactile rounded-md text-[13px] font-semibold flex items-center justify-center gap-1.5 ${
                isQRIS
                  ? 'bg-white text-[#0E7C86] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                  : 'text-[#64748B]'
              }`}
            >
              <QrCode className="w-4 h-4" />
              <span>QRIS</span>
            </button>
          </div>

          {/* QRIS Display button (only when QRIS + image uploaded) */}
          {isQRIS && hasQrisImage && (
            <button
              type="button"
              onClick={onShowQris}
              className="tactile h-10 w-10 rounded-lg border border-[#99D6DC] bg-[#E6F5F6] text-[#0E7C86] flex items-center justify-center shrink-0"
              title="Tampilkan Kode QRIS"
              aria-label="Tampilkan Kode QRIS"
            >
              <QrCode className="w-4 h-4" />
            </button>
          )}

          {/* Camera Proof Control — strictly active ONLY for QRIS */}
          {isQRIS && hasPhoto ? (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onViewPhoto}
                className="tactile h-10 px-2 rounded-lg border border-[#A7DFC2] bg-[#E8F7EF] flex items-center gap-1.5"
                title="Lihat bukti QRIS"
              >
                <img
                  src={photoBase64}
                  alt="Bukti QRIS"
                  className="w-6 h-6 rounded object-cover"
                />
                <Eye className="w-3.5 h-3.5 text-[#1E8E5A]" />
              </button>
              <label
                className="tactile h-10 w-10 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] flex items-center justify-center cursor-pointer"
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
                  <Loader2 className="w-4 h-4 animate-spin text-[#0E7C86]" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
              </label>
            </div>
          ) : (
            <label
              aria-disabled={!isQRIS || isProcessingPhoto}
              className={`tactile h-10 px-3 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 shrink-0 ${
                !isQRIS
                  ? 'opacity-40 pointer-events-none bg-[#F1F5F9] border-[#E2E8F0] text-[#94A3B8]'
                  : hasItems
                    ? 'bg-[#0E7C86] border-[#0E7C86] text-white cursor-pointer'
                    : 'bg-[#E6F5F6] border-[#99D6DC] text-[#0E7C86] cursor-pointer'
              }`}
              title={isQRIS ? 'Ambil foto bukti QRIS (wajib)' : 'Kamera hanya aktif untuk pembayaran QRIS'}
            >
              <input
                type="file"
                accept="image/*"
                capture="environment"
                disabled={!isQRIS || isProcessingPhoto}
                onChange={handleFileChange}
                className="sr-only"
              />
              {isProcessingPhoto ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Camera className="w-4 h-4" />
              )}
              <span>Bukti</span>
            </label>
          )}
        </div>

        {/* Primary Checkout CTA (Plastikaa Navy-Teal replacing Odoo purple) */}
        <button
          type="button"
          disabled={!canSubmit}
          onClick={onSubmit}
          className={`tactile w-full h-12 rounded-xl font-bold text-[15px] flex items-center justify-between px-4 ${
            canSubmit
              ? 'bg-[#0B3B49] active:bg-[#072A34] text-white'
              : 'bg-[#E2E8F0] text-[#94A3B8] cursor-not-allowed'
          }`}
        >
          <span className="flex items-center gap-2">
            <Printer className="w-4 h-4" />
            <span>
              {!hasItems
                ? 'Pilih Produk'
                : needsPhoto
                  ? 'Wajib Foto QRIS'
                  : isPrinterConnected
                    ? 'Bayar & Cetak'
                    : 'Simpan Pesanan'}
            </span>
          </span>
          <span className="num">{formatRupiah(netTotal)}</span>
        </button>
      </div>
    </aside>
  );
};
