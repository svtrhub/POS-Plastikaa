import React, { useEffect, useState } from 'react';
import {
  Bluetooth,
  BluetoothConnected,
  ExternalLink,
  Inbox,
  Printer,
  QrCode,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { PrinterStatus } from '../services/blePrinter';
import { isAllowedApiUrl } from '../services/syncEngine';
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
  onOpenDrawer: () => void;
  autoPrint: boolean;
  onToggleAutoPrint: (val: boolean) => void;
  autoOpenDrawer: boolean;
  onToggleAutoOpenDrawer: (val: boolean) => void;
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
  onOpenDrawer,
  autoPrint,
  onToggleAutoPrint,
  autoOpenDrawer,
  onToggleAutoOpenDrawer,
  qrisImage,
  onSaveQrisImage,
  onNotify,
}) => {
  const [urlDraft, setUrlDraft] = useState(apiUrl);
  const [urlError, setUrlError] = useState('');

  useEffect(() => {
    setUrlDraft(apiUrl);
    setUrlError('');
  }, [apiUrl, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isConnected = printerStatus === 'connected';

  const handleQrisUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await compressImageFile(file, 720, 0.85);
      onSaveQrisImage(res.base64);
      onNotify('Gambar QRIS disimpan');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membaca QRIS', 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#141A19]/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        className="w-full max-w-md max-h-[90vh] bg-white rounded-2xl border border-[rgba(17,24,23,0.08)] shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-14 px-5 border-b border-[rgba(17,24,23,0.08)] flex items-center justify-between shrink-0">
          <h2
            id="settings-title"
            className="text-[15px] font-semibold tracking-[-0.01em] text-[#141A19]"
          >
            Pengaturan
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="tactile w-8 h-8 rounded-lg flex items-center justify-center text-[#525E5C] hover:bg-[#ECECE7]"
            aria-label="Tutup"
          >
            <X strokeWidth={1.6} className="w-4 h-4" />
          </button>
        </div>

        <div className="scroll-pane p-5 space-y-6">
          {/* Printer BLE Section */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-medium text-[#141A19]">Printer thermal BLE</h3>
              <span className="inline-flex items-center gap-1.5 text-[12px] text-[#525E5C]">
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: isConnected ? '#1B6B52' : '#889390' }}
                />
                {isConnected ? printerName || 'RPP02N' : 'Terputus'}
              </span>
            </div>

            {printerError && (
              <div className="text-[12px] text-[#B42318] bg-[#FDF2F2] border border-[#B42318]/15 rounded-lg px-3 py-2">
                {printerError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {isConnected ? (
                <button
                  type="button"
                  onClick={onDisconnectPrinter}
                  className="keycap h-10 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[#B42318] text-[13px] font-medium flex items-center justify-center gap-2"
                >
                  <Bluetooth strokeWidth={1.6} className="w-4 h-4" />
                  <span>Putuskan</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onConnectPrinter(false)}
                  className="tactile h-10 rounded-lg bg-[#0A3D4A] active:bg-[#062B35] text-white text-[13px] font-medium flex items-center justify-center gap-2"
                >
                  <BluetoothConnected strokeWidth={1.6} className="w-4 h-4" />
                  <span>Connect RPP02N</span>
                </button>
              )}

              <button
                type="button"
                disabled={!isConnected}
                onClick={onTestPrint}
                className={`keycap h-10 rounded-lg border text-[13px] font-medium flex items-center justify-center gap-2 ${
                  isConnected
                    ? 'bg-white border-[rgba(17,24,23,0.12)] text-[#141A19]'
                    : 'bg-[#ECECE7] border-transparent text-[#889390] cursor-not-allowed shadow-none'
                }`}
              >
                <Printer strokeWidth={1.6} className="w-4 h-4" />
                <span>Test print</span>
              </button>
            </div>

            <button
              type="button"
              disabled={!isConnected}
              onClick={onOpenDrawer}
              className={`keycap w-full h-9 rounded-lg border text-[13px] font-medium flex items-center justify-center gap-2 ${
                isConnected
                  ? 'bg-white border-[rgba(17,24,23,0.12)] text-[#141A19]'
                  : 'bg-[#ECECE7] border-transparent text-[#889390] cursor-not-allowed shadow-none'
              }`}
            >
              <Inbox strokeWidth={1.6} className="w-4 h-4" aria-hidden="true" />
              <span>Buka laci kasir</span>
            </button>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => onConnectPrinter(true)}
                className="tactile text-[12px] font-medium text-[#0A3D4A] hover:underline underline-offset-2"
              >
                Scan semua BLE
              </button>
              <a
                href="./test-rpp02n-bluefy.html"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[12px] text-[#525E5C] hover:text-[#141A19]"
              >
                <span>Diagnostik</span>
                <ExternalLink strokeWidth={1.6} className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-[13px] text-[#525E5C]">Auto-print saat checkout</span>
                <input
                  type="checkbox"
                  checked={autoPrint}
                  onChange={(e) => onToggleAutoPrint(e.target.checked)}
                  className="w-4 h-4 accent-[#0A3D4A]"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-[13px] text-[#525E5C]">Buka laci otomatis (Tunai)</span>
                <input
                  type="checkbox"
                  checked={autoOpenDrawer}
                  onChange={(e) => onToggleAutoOpenDrawer(e.target.checked)}
                  className="w-4 h-4 accent-[#0A3D4A]"
                />
              </label>
            </div>
          </section>

          <hr className="border-[rgba(17,24,23,0.08)]" />

          {/* Google Apps Script */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-medium text-[#141A19]">Google Apps Script</h3>
              <span className="font-mono num text-[12px] text-[#889390]">{productCount} produk</span>
            </div>
            <input
              type="url"
              name="apiUrl"
              aria-label="URL Google Apps Script"
              autoComplete="off"
              spellCheck={false}
              value={urlDraft}
              onChange={(e) => {
                setUrlDraft(e.target.value);
                if (urlError) setUrlError('');
              }}
              placeholder="https://script.google.com/macros/s/…/exec"
              className="w-full h-10 px-3 rounded-lg bg-[#F5F5F2] border border-[rgba(17,24,23,0.1)] font-mono text-[12px] text-[#141A19] focus:outline-none focus:bg-white focus-visible:border-[#0A3D4A] focus-visible:ring-2 focus-visible:ring-[#0A3D4A]/15"
            />
            {urlError && (
              <div className="text-[12px] text-[#B42318]" role="alert">
                {urlError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!isAllowedApiUrl(urlDraft)) {
                    setUrlError('URL harus menggunakan HTTPS script.google.com');
                    return;
                  }
                  setUrlError('');
                  onSaveApiUrl(urlDraft);
                }}
                className="tactile h-9 rounded-lg bg-[#0A3D4A] active:bg-[#062B35] text-white text-[13px] font-medium"
              >
                Simpan URL
              </button>
              <button
                type="button"
                disabled={isSyncingMenu}
                onClick={onSyncMenu}
                className="keycap h-9 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[#141A19] text-[13px] font-medium flex items-center justify-center gap-2"
              >
                <RefreshCw strokeWidth={1.6} className={`w-4 h-4 text-[#525E5C] ${isSyncingMenu ? 'animate-spin' : ''}`} />
                <span>Sync menu</span>
              </button>
            </div>
          </section>

          <hr className="border-[rgba(17,24,23,0.08)]" />

          {/* Static QRIS Image */}
          <section className="space-y-3">
            <h3 className="text-[13px] font-medium text-[#141A19]">Gambar QRIS toko</h3>
            <div className="flex items-center gap-2">
              <label className="keycap flex-1 h-9 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[#141A19] text-[13px] font-medium flex items-center justify-center gap-2 cursor-pointer">
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleQrisUpload}
                  className="sr-only"
                />
                <QrCode strokeWidth={1.6} className="w-4 h-4 text-[#525E5C]" />
                <span>{qrisImage ? 'Ganti gambar QRIS' : 'Unggah gambar QRIS'}</span>
              </label>
              {qrisImage && (
                <button
                  type="button"
                  onClick={() => onSaveQrisImage('')}
                  className="keycap h-9 w-9 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[#B42318] flex items-center justify-center"
                  aria-label="Hapus QRIS"
                >
                  <Trash2 strokeWidth={1.6} className="w-4 h-4" />
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
