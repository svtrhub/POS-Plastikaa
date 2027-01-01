import React, { useEffect, useState } from 'react';
import {
  Bluetooth,
  BluetoothConnected,
  ExternalLink,
  Printer,
  QrCode,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { PrinterStatus } from '../services/blePrinter';
import { compressImageFile } from '../utils/imageCompress';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiUrl: string;
  onSaveApiUrl: (url: string) => void;
  onSyncMenu: () => void;
  isSyncingMenu: boolean;
  productCount: number;
  printerStatus: PrinterStatus;
  printerName: string;
  printerError: string;
  onConnectPrinter: (fallbackAll: boolean) => void;
  onDisconnectPrinter: () => void;
  onTestPrint: () => void;
  autoPrint: boolean;
  onToggleAutoPrint: (val: boolean) => void;
  qrisImage: string;
  onSaveQrisImage: (dataUrl: string) => void;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  apiUrl,
  onSaveApiUrl,
  onSyncMenu,
  isSyncingMenu,
  productCount,
  printerStatus,
  printerName,
  printerError,
  onConnectPrinter,
  onDisconnectPrinter,
  onTestPrint,
  autoPrint,
  onToggleAutoPrint,
  qrisImage,
  onSaveQrisImage,
  onNotify,
}) => {
  const [urlDraft, setUrlDraft] = useState(apiUrl);

  useEffect(() => {
    setUrlDraft(apiUrl);
  }, [apiUrl, isOpen]);

  if (!isOpen) return null;

  const isConnected = printerStatus === 'connected';

  const handleQrisUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await compressImageFile(file, 720, 0.85);
      onSaveQrisImage(res.base64);
      onNotify('Gambar QRIS disimpan.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membaca QRIS.', 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90vh] bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-12 px-4 border-b border-[#E2E8F0] flex items-center justify-between shrink-0">
          <h2 className="text-[15px] font-bold text-[#0B3B49]">Pengaturan</h2>
          <button
            type="button"
            onClick={onClose}
            className="tactile w-8 h-8 rounded-lg flex items-center justify-center text-[#64748B] hover:bg-[#F1F5F9]"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="scroll-pane p-4 space-y-5">
          {/* Printer BLE Section */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-bold text-[#0F172A]">Printer Thermal BLE</h3>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                  isConnected
                    ? 'bg-[#E8F7EF] text-[#1E8E5A]'
                    : 'bg-[#F1F5F9] text-[#64748B]'
                }`}
              >
                {isConnected ? `Terhubung (${printerName || 'RPP02N'})` : 'Terputus'}
              </span>
            </div>

            {printerError && (
              <div className="text-[12px] text-[#DC2626] bg-[#FEE2E2] rounded-lg px-2.5 py-1.5">
                {printerError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {isConnected ? (
                <button
                  type="button"
                  onClick={onDisconnectPrinter}
                  className="tactile h-10 rounded-lg border border-[#FECACA] bg-[#FEE2E2] text-[#DC2626] text-[13px] font-semibold flex items-center justify-center gap-1.5"
                >
                  <Bluetooth className="w-4 h-4" />
                  Putuskan
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onConnectPrinter(false)}
                  className="tactile h-10 rounded-lg bg-[#0E7C86] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5"
                >
                  <BluetoothConnected className="w-4 h-4" />
                  Connect RPP02N
                </button>
              )}

              <button
                type="button"
                disabled={!isConnected}
                onClick={onTestPrint}
                className={`tactile h-10 rounded-lg border text-[13px] font-semibold flex items-center justify-center gap-1.5 ${
                  isConnected
                    ? 'bg-[#0B3B49] border-[#0B3B49] text-white'
                    : 'bg-[#F1F5F9] border-[#E2E8F0] text-[#94A3B8] cursor-not-allowed'
                }`}
              >
                <Printer className="w-4 h-4" />
                Test Print
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onConnectPrinter(true)}
                className="tactile text-[12px] font-semibold text-[#0E7C86] underline-offset-2 hover:underline"
              >
                Scan semua BLE (fallback)
              </button>
              <a
                href="./test-rpp02n-bluefy.html"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#64748B] hover:text-[#0B3B49]"
              >
                <span>Diagnostik</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <label className="flex items-center justify-between pt-1 cursor-pointer">
              <span className="text-[13px] text-[#334155]">Auto-print saat checkout</span>
              <input
                type="checkbox"
                checked={autoPrint}
                onChange={(e) => onToggleAutoPrint(e.target.checked)}
                className="w-4 h-4 accent-[#0E7C86]"
              />
            </label>
          </section>

          <hr className="border-[#E2E8F0]" />

          {/* Google Sheets Apps Script */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-bold text-[#0F172A]">Google Apps Script</h3>
              <span className="num text-[11px] text-[#64748B]">{productCount} produk</span>
            </div>
            <input
              type="url"
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="w-full h-10 px-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[12px] text-[#0F172A] focus:outline-none focus:border-[#0E7C86]"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onSaveApiUrl(urlDraft)}
                className="tactile h-9 rounded-lg bg-[#0B3B49] text-white text-[13px] font-semibold"
              >
                Simpan URL
              </button>
              <button
                type="button"
                disabled={isSyncingMenu}
                onClick={onSyncMenu}
                className="tactile h-9 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] text-[13px] font-semibold flex items-center justify-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingMenu ? 'animate-spin' : ''}`} />
                Sync Menu
              </button>
            </div>
          </section>

          <hr className="border-[#E2E8F0]" />

          {/* Static QRIS Image */}
          <section className="space-y-2.5">
            <h3 className="text-[13px] font-bold text-[#0F172A]">Gambar QRIS Toko</h3>
            <div className="flex items-center gap-2">
              <label className="tactile flex-1 h-9 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleQrisUpload}
                  className="sr-only"
                />
                <QrCode className="w-4 h-4 text-[#0E7C86]" />
                <span>{qrisImage ? 'Ganti Gambar QRIS' : 'Unggah Gambar QRIS'}</span>
              </label>
              {qrisImage && (
                <button
                  type="button"
                  onClick={() => onSaveQrisImage('')}
                  className="tactile h-9 w-9 rounded-lg border border-[#FECACA] bg-[#FEE2E2] text-[#DC2626] flex items-center justify-center"
                  aria-label="Hapus QRIS"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
