import React from 'react';
import { Loader2, Menu, Search, X } from 'lucide-react';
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
  queueLength: number;
  hasApiUrl: boolean;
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
  queueLength,
  hasApiUrl,
  onSyncClick,
  onOpenSettings,
  ordersCount,
  lowStockCount,
}) => {
  const isConnected = printerStatus === 'connected';
  const isConnecting = printerStatus === 'connecting';

  const printerDotColor = isConnected
    ? '#1B6B52'
    : isConnecting
      ? '#0A3D4A'
      : '#889390';

  let syncText = 'Tersinkron';
  let syncDotColor = '#1B6B52';
  if (!isOnline) {
    syncText = queueLength > 0 ? `Offline (${queueLength})` : 'Offline';
    syncDotColor = '#889390';
  } else if (!hasApiUrl) {
    syncText = queueLength > 0 ? `Set URL (${queueLength})` : 'Set URL';
    syncDotColor = '#A86424';
  } else if (hasSyncError) {
    syncText = `Retry (${queueLength})`;
    syncDotColor = '#B42318';
  } else if (isSyncing) {
    syncText = queueLength > 0 ? `Sync (${queueLength})…` : 'Sync…';
    syncDotColor = '#0A3D4A';
  } else if (queueLength > 0) {
    syncText = `Antre (${queueLength})`;
    syncDotColor = '#0A3D4A';
  }

  const searchPlaceholder =
    activeTab === 'pesanan' ? 'Cari ref / struk / item…' : 'Cari nama / SKU…';

  return (
    <header className="header-glass shrink-0 z-30 pt-[env(safe-area-inset-top,0px)]">
      <div className="h-14 px-4 flex items-center gap-3">
        {/* Brand */}
        <div className="flex items-center shrink-0">
          <span className="font-semibold text-[15px] tracking-[-0.015em] text-[#141A19]">
            Plastikaa
          </span>
        </div>

        {/* Segmented tabs: Kasir | Pesanan | Stok */}
        <nav className="flex items-center bg-[#ECECE7] p-1 rounded-[10px] shrink-0">
          <button
            type="button"
            onClick={() => onTabChange('kasir')}
            className={`tactile h-8 px-2.5 sm:px-3 rounded-[6px] text-[13px] font-medium ${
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
            className={`tactile h-8 px-2.5 sm:px-3 rounded-[6px] text-[13px] font-medium flex items-center gap-1.5 ${
              activeTab === 'pesanan'
                ? 'bg-white text-[#141A19] shadow-[0_1px_2px_rgba(17,24,23,0.08)]'
                : 'text-[#525E5C] hover:text-[#141A19]'
            }`}
          >
            <span>Pesanan</span>
            {ordersCount > 0 && (
              <span className="font-mono num text-[11px] font-normal text-[#889390] hidden sm:inline">
                {ordersCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onTabChange('stok')}
            className={`tactile h-8 px-2.5 sm:px-3 rounded-[6px] text-[13px] font-medium flex items-center gap-1.5 ${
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

        {/* Instant Search Bar across all 3 tabs */}
        <div className="relative flex-1 min-w-[100px] max-w-md ml-auto">
          <Search
            strokeWidth={1.6}
            className="w-4 h-4 text-[#889390] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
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
            className="w-full h-9 pl-9 pr-8 rounded-lg bg-white border border-[rgba(17,24,23,0.1)] text-[13px] text-[#141A19] placeholder:text-[#889390] focus:outline-none focus-visible:border-[#0A3D4A] focus-visible:ring-2 focus-visible:ring-[#0A3D4A]/15"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Hapus pencarian"
              className="tactile w-7 h-7 rounded-md flex items-center justify-center text-[#525E5C] hover:bg-[#ECECE7] absolute right-1 top-1/2 -translate-y-1/2"
            >
              <X strokeWidth={1.6} className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Quiet status controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onPrinterClick}
            className="tactile h-9 px-2.5 rounded-lg hover:bg-[#ECECE7] text-[13px] font-medium text-[#141A19] flex items-center gap-2"
            title={isConnected ? `Terhubung: ${printerName}` : 'Hubungkan Printer BLE RPP02N'}
          >
            {isConnecting ? (
              <Loader2 strokeWidth={1.6} className="w-4 h-4 animate-spin text-[#0A3D4A]" />
            ) : (
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: printerDotColor }}
              />
            )}
            <span className="hidden md:inline">
              {isConnected ? printerName || 'RPP02N' : isConnecting ? 'Konek…' : 'RPP02N'}
            </span>
          </button>

          <button
            type="button"
            onClick={onSyncClick}
            className="tactile h-9 px-2.5 rounded-lg hover:bg-[#ECECE7] text-[13px] font-medium text-[#525E5C] flex items-center gap-2 num"
            title="Ketuk untuk sinkronisasi"
          >
            {isSyncing ? (
              <Loader2 strokeWidth={1.6} className="w-4 h-4 animate-spin text-[#0A3D4A]" />
            ) : (
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: syncDotColor }}
              />
            )}
            <span className="hidden lg:inline">{syncText}</span>
            {queueLength > 0 && <span className="lg:hidden font-mono text-[12px]">{queueLength}</span>}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Pengaturan"
            className="tactile w-9 h-9 rounded-lg hover:bg-[#ECECE7] text-[#141A19] flex items-center justify-center"
          >
            <Menu strokeWidth={1.6} className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
