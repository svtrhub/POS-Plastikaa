import React from 'react';
import {
  AlertCircle,
  Check,
  CloudOff,
  Loader2,
  Menu,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { PrinterStatus } from '../services/blePrinter';

export type ActiveTab = 'kasir' | 'pesanan' | 'stok';

interface HeaderProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  printerStatus: PrinterStatus;
  printerName: string;
  onPrinterClick: () => void;
  isOnline: boolean;
  isSyncing: boolean;
  hasSyncError: boolean;
  lastSyncError?: string;
  queueLength: number;
  onSyncClick: () => void;
  onOpenSettings: () => void;
  ordersCount: number;
  lowStockCount: number;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onTabChange,
  searchQuery,
  onSearchChange,
  printerStatus,
  printerName,
  onPrinterClick,
  isOnline,
  isSyncing,
  hasSyncError,
  lastSyncError,
  queueLength,
  onSyncClick,
  onOpenSettings,
  ordersCount,
  lowStockCount,
}) => {
  const isConnected = printerStatus === 'connected';
  const isConnecting = printerStatus === 'connecting';

  const printerLabel = isConnecting ? 'Konek…' : isConnected ? 'Siap' : 'Printer';
  const printerBtnClass = isConnected
    ? 'bg-[#0A3D4A] active:bg-[#062B35] text-white'
    : isConnecting
      ? 'bg-[#EEF5F5] text-[#0A3D4A]'
      : 'bg-[#E4E4DF] text-[#525E5C] hover:bg-[#DADAD4]';

  let syncText = 'Tersinkron';
  let syncBtnClass = 'bg-[#1B6B52] active:bg-[#14533F] text-white';
  let syncIcon: React.ReactNode = <Check strokeWidth={2} className="w-4 h-4 shrink-0" aria-hidden="true" />;

  if (!isOnline) {
    syncText = queueLength > 0 ? `Offline (${queueLength})` : 'Offline';
    syncBtnClass = 'bg-[#B42318] active:bg-[#912018] text-white';
    syncIcon = <CloudOff strokeWidth={1.8} className="w-4 h-4 shrink-0" aria-hidden="true" />;
  } else if (hasSyncError) {
    syncText = `Retry (${queueLength})`;
    syncBtnClass = 'bg-[#B42318] active:bg-[#912018] text-white';
    syncIcon = <AlertCircle strokeWidth={1.8} className="w-4 h-4 shrink-0" aria-hidden="true" />;
  } else if (isSyncing) {
    syncText = queueLength > 0 ? `Sync (${queueLength})…` : 'Sync…';
    syncBtnClass = 'bg-[#1B6B52] active:bg-[#14533F] text-white';
    syncIcon = <Loader2 strokeWidth={1.8} className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />;
  } else if (queueLength > 0) {
    syncText = `Antre (${queueLength})`;
    syncBtnClass = 'bg-[#1B6B52] active:bg-[#14533F] text-white';
    syncIcon = <Check strokeWidth={2} className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }

  const searchPlaceholder =
    activeTab === 'pesanan' ? 'Cari ref / struk / item…' : 'Cari nama / SKU…';

  return (
    <header className="header-glass shrink-0 z-30 pt-[env(safe-area-inset-top,0px)]">
      <div className="h-14 px-3 sm:px-4 flex items-center gap-2 sm:gap-3">
        {/* Brand */}
        <div className="hidden md:flex items-center shrink-0">
          <span className="font-semibold text-[15px] tracking-[-0.015em] text-[#141A19]">
            Plastikaa
          </span>
        </div>

        {/* Segmented tabs: Kasir | Pesanan | Stok */}
        <nav className="flex items-center bg-[#ECECE7] p-1 rounded-[10px] h-11 shrink-0">
          <button
            type="button"
            onClick={() => onTabChange('kasir')}
            className={`tactile h-9 px-2.5 sm:px-3 rounded-[6px] text-[13px] font-medium ${
              activeTab === 'kasir'
                ? 'bg-white text-[#141A19] shadow-[0_1px_2px_rgba(17,24,23,0.08)]'
                : 'text-[#525E5C] hover:text-[#141A19]'
            }`}
          >
            Kasir
          </button>
          <button
            type="button"
            onClick={() => onTabChange('pesanan')}
            className={`tactile h-9 px-2.5 sm:px-3 rounded-[6px] text-[13px] font-medium flex items-center gap-1.5 ${
              activeTab === 'pesanan'
                ? 'bg-white text-[#141A19] shadow-[0_1px_2px_rgba(17,24,23,0.08)]'
                : 'text-[#525E5C] hover:text-[#141A19]'
            }`}
          >
            <span>Pesanan</span>
            {ordersCount > 0 && (
              <span className="font-mono num text-[11px] font-normal text-[#636E6B] hidden sm:inline">
                {ordersCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onTabChange('stok')}
            title={lowStockCount > 0 ? `${lowStockCount} produk stok menipis atau habis` : 'Stok'}
            className={`tactile h-9 px-2.5 sm:px-3 rounded-[6px] text-[13px] font-medium flex items-center gap-1.5 ${
              activeTab === 'stok'
                ? 'bg-white text-[#141A19] shadow-[0_1px_2px_rgba(17,24,23,0.08)]'
                : 'text-[#525E5C] hover:text-[#141A19]'
            }`}
          >
            <span>Stok</span>
            {lowStockCount > 0 && (
              <span
                className="font-mono num text-[11px] font-normal hidden sm:inline"
                style={{ color: '#A86424' }}
              >
                {lowStockCount}
              </span>
            )}
          </button>
        </nav>

        {/* Instant Search Bar across all 3 tabs — 16px prevents iPadOS auto-zoom */}
        <div className="relative flex-1 min-w-[100px] max-w-lg mx-1">
          <Search
            strokeWidth={1.6}
            className="w-4 h-4 text-[#636E6B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            name="search"
            aria-label={searchPlaceholder}
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="w-full h-10 pl-9 pr-10 rounded-lg bg-white border border-[rgba(17,24,23,0.1)] text-[16px] text-[#141A19] placeholder:text-[#636E6B] focus:outline-none focus-visible:border-[#0A3D4A] focus-visible:ring-2 focus-visible:ring-[#0A3D4A]/15"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Hapus pencarian"
              className="tactile w-9 h-9 rounded-md flex items-center justify-center text-[#525E5C] hover:bg-[#ECECE7] absolute right-0.5 top-1/2 -translate-y-1/2"
            >
              <X strokeWidth={1.6} className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Solid status buttons (Option B) with icons + sentence case */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          <button
            type="button"
            onClick={onPrinterClick}
            aria-label={isConnected ? `Printer siap: ${printerName || 'RPP02N'}` : 'Hubungkan Printer BLE'}
            className={`tactile h-10 px-2.5 sm:px-3 rounded-lg text-[13px] font-medium flex items-center justify-center gap-1.5 whitespace-nowrap ${printerBtnClass}`}
            title={isConnected ? `Terhubung: ${printerName || 'RPP02N'}` : 'Hubungkan Printer BLE'}
          >
            {isConnecting ? (
              <Loader2 strokeWidth={1.8} className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
            ) : (
              <Printer strokeWidth={1.7} className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{printerLabel}</span>
          </button>

          <button
            type="button"
            onClick={onSyncClick}
            aria-label={syncText}
            className={`tactile h-10 px-2.5 sm:px-3 rounded-lg text-[13px] font-medium flex items-center justify-center gap-1.5 num whitespace-nowrap ${syncBtnClass}`}
            title={hasSyncError && lastSyncError ? `Error: ${lastSyncError}` : 'Ketuk untuk sinkronisasi'}
          >
            {syncIcon}
            <span className="hidden sm:inline">{syncText}</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Pengaturan"
            className="tactile w-10 h-10 rounded-lg hover:bg-[#ECECE7] text-[#141A19] flex items-center justify-center"
          >
            <Menu strokeWidth={1.7} className="w-5 h-5" />
          </button>
        </div>
      </div>
    </header>
  );
};
