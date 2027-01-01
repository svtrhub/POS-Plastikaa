import React from 'react';
import {
  Bluetooth,
  BluetoothConnected,
  Cloud,
  CloudOff,
  Loader2,
  Menu,
  Search,
  X,
} from 'lucide-react';
import { PrinterStatus } from '../services/blePrinter';

export type ActiveTab = 'kasir' | 'pesanan';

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
}) => {
  const isConnected = printerStatus === 'connected';
  const isConnecting = printerStatus === 'connecting';

  let syncText = 'Siap';
  let syncClass = 'bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]';
  if (!isOnline) {
    syncText = queueLength > 0 ? `Offline (${queueLength})` : 'Offline';
    syncClass = 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]';
  } else if (!hasApiUrl) {
    syncText = queueLength > 0 ? `Set URL (${queueLength})` : 'Set URL';
    syncClass = 'bg-[#FEF3E2] text-[#9A5404] border-[#FCD34D]';
  } else if (hasSyncError) {
    syncText = `Retry (${queueLength})`;
    syncClass = 'bg-[#FEE2E2] text-[#DC2626] border-[#FCA5A5]';
  } else if (isSyncing) {
    syncText = queueLength > 0 ? `Sync (${queueLength})` : 'Sync...';
    syncClass = 'bg-[#E6F5F6] text-[#0E7C86] border-[#99D6DC]';
  } else if (queueLength > 0) {
    syncText = `Antre (${queueLength})`;
    syncClass = 'bg-[#E6F5F6] text-[#0E7C86] border-[#99D6DC]';
  } else {
    syncText = 'Tersinkron';
    syncClass = 'bg-[#E8F7EF] text-[#1E8E5A] border-[#A7DFC2]';
  }

  return (
    <header className="header-glass shrink-0 z-30 pt-[env(safe-area-inset-top,0px)]">
      <div className="h-[52px] px-3 flex items-center gap-2.5">
        {/* Brand */}
        <div className="flex items-center gap-2 shrink-0">
          <img
            src="./logo.png"
            alt="Plastikaa"
            className="w-7 h-7 rounded-lg object-cover border border-[#E2E8F0]"
          />
          <span className="font-bold text-[15px] tracking-[-0.02em] text-[#0B3B49] hidden sm:inline">
            Plastikaa
          </span>
        </div>

        {/* Odoo-style Register / Orders segmented tabs */}
        <nav className="flex items-center bg-[#E2E8F0]/70 p-0.5 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => onTabChange('kasir')}
            className={`tactile h-8 px-3 rounded-md text-[13px] font-semibold ${
              activeTab === 'kasir'
                ? 'bg-white text-[#0B3B49] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                : 'text-[#64748B]'
            }`}
          >
            Kasir
          </button>
          <button
            type="button"
            onClick={() => onTabChange('pesanan')}
            className={`tactile h-8 px-3 rounded-md text-[13px] font-semibold flex items-center gap-1.5 ${
              activeTab === 'pesanan'
                ? 'bg-white text-[#0B3B49] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                : 'text-[#64748B]'
            }`}
          >
            <span>Pesanan</span>
            {ordersCount > 0 && (
              <span className="num text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-[#E6F5F6] text-[#0E7C86] leading-none">
                {ordersCount}
              </span>
            )}
          </button>
        </nav>

        {/* Instant 0ms Search Bar (visible on Kasir) */}
        {activeTab === 'kasir' ? (
          <div className="relative flex-1 min-w-[120px] max-w-md ml-auto">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Cari nama / SKU..."
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className="w-full h-9 pl-8 pr-8 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0] text-[13px] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:bg-white focus:border-[#0E7C86] focus:ring-2 focus:ring-[#0E7C86]/15"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Hapus pencarian"
                className="tactile w-7 h-7 rounded-md flex items-center justify-center text-[#64748B] hover:bg-[#E2E8F0] absolute right-1 top-1/2 -translate-y-1/2"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <div className="flex-1" />
        )}

        {/* Right Controls: BLE Status, Sync Status, Settings */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onPrinterClick}
            className={`tactile h-8 px-2.5 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 ${
              isConnected
                ? 'bg-[#E8F7EF] text-[#1E8E5A] border-[#A7DFC2]'
                : isConnecting
                  ? 'bg-[#E6F5F6] text-[#0E7C86] border-[#99D6DC]'
                  : 'bg-white text-[#475569] border-[#E2E8F0]'
            }`}
            title={isConnected ? `Terhubung: ${printerName}` : 'Hubungkan Printer BLE RPP02N'}
          >
            {isConnecting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isConnected ? (
              <BluetoothConnected className="w-3.5 h-3.5" />
            ) : (
              <Bluetooth className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">
              {isConnected ? printerName || 'RPP02N' : isConnecting ? 'Konek...' : 'RPP02N'}
            </span>
          </button>

          <button
            type="button"
            onClick={onSyncClick}
            className={`tactile h-8 px-2.5 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 num ${syncClass}`}
            title="Ketuk untuk sinkronisasi"
          >
            {isSyncing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isOnline ? (
              <Cloud className="w-3.5 h-3.5" />
            ) : (
              <CloudOff className="w-3.5 h-3.5" />
            )}
            <span className="hidden lg:inline">{syncText}</span>
            {queueLength > 0 && <span className="lg:hidden">{queueLength}</span>}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Pengaturan"
            className="tactile w-9 h-9 rounded-lg border border-[#E2E8F0] bg-white text-[#334155] flex items-center justify-center"
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
