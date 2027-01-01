import React, { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { getCategoryMeta } from '../constants';
import { Product } from '../types';

export interface StockProductEntry {
  product: Product;
  baseStock: number;
  soldQty: number;
  remainingStock: number;
}

type StockFilter = 'ALL' | 'LOW' | 'EMPTY';

interface InventoryViewProps {
  entries: StockProductEntry[];
  searchQuery: string;
  isSyncing: boolean;
  onSyncAll: () => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  entries,
  searchQuery,
  isSyncing,
  onSyncAll,
}) => {
  const [filter, setFilter] = useState<StockFilter>('ALL');

  const lowCount = useMemo(
    () =>
      entries.filter(
        (e) => e.product.trackInventory && e.remainingStock > 0 && e.remainingStock <= 5
      ).length,
    [entries]
  );
  const emptyCount = useMemo(
    () => entries.filter((e) => e.product.trackInventory && e.remainingStock <= 0).length,
    [entries]
  );

  const filtered = useMemo(() => {
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return entries
      .filter((e) => {
        if (
          filter === 'LOW' &&
          !(e.product.trackInventory && e.remainingStock > 0 && e.remainingStock <= 5)
        ) {
          return false;
        }
        if (filter === 'EMPTY' && !(e.product.trackInventory && e.remainingStock <= 0)) {
          return false;
        }
        if (tokens.length === 0) return true;
        const hay = `${e.product.sku} ${e.product.name} ${e.product.category}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .sort(
        (a, b) =>
          a.remainingStock - b.remainingStock || a.product.name.localeCompare(b.product.name)
      );
  }, [entries, searchQuery, filter]);

  return (
    <main className="flex-1 min-h-0 scroll-pane p-4 max-w-4xl w-full mx-auto">
      {/* Metrics strip */}
      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-4">
          <div className="text-[12px] text-[#525E5C]">Total produk</div>
          <div className="num text-[20px] font-semibold tracking-[-0.02em] text-[#141A19] mt-1">
            {entries.length}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-4">
          <div className="text-[12px] text-[#525E5C]">Stok menipis</div>
          <div
            className="num text-[20px] font-semibold tracking-[-0.02em] mt-1"
            style={{ color: lowCount > 0 ? '#A86424' : '#1B6B52' }}
          >
            {lowCount}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-4">
          <div className="text-[12px] text-[#525E5C]">Habis</div>
          <div
            className="num text-[20px] font-semibold tracking-[-0.02em] mt-1"
            style={{ color: emptyCount > 0 ? '#B42318' : '#1B6B52' }}
          >
            {emptyCount}
          </div>
        </div>
      </div>

      {/* Filter & sync toolbar */}
      <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <div className="flex items-center gap-1.5">
          {([
            ['ALL', 'Semua'],
            ['LOW', `Menipis (${lowCount})`],
            ['EMPTY', `Habis (${emptyCount})`],
          ] as [StockFilter, string][]).map(([key, label]) => {
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`tactile h-8 px-3 rounded-lg text-[13px] font-medium border num ${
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
          disabled={isSyncing}
          onClick={onSyncAll}
          className="keycap h-8 px-3 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[#141A19] text-[12px] font-medium flex items-center gap-1.5"
        >
          <RefreshCw
            strokeWidth={1.6}
            className={`w-3.5 h-3.5 text-[#525E5C] ${isSyncing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{isSyncing ? 'Sinkron…' : 'Sync stok'}</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-12 text-center text-[#889390] text-[14px]">
          Tidak ada produk
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] divide-y divide-[rgba(17,24,23,0.06)] overflow-hidden">
          {filtered.map(({ product, baseStock, soldQty, remainingStock }) => {
            const cat = getCategoryMeta(product.category);
            const stockColor =
              remainingStock <= 0
                ? '#B42318'
                : remainingStock <= 5
                  ? '#A86424'
                  : '#141A19';

            return (
              <div
                key={product.id}
                className="product-card-perf px-4 py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span className="text-[11px] font-medium text-[#525E5C]">
                      {cat.label}
                    </span>
                    {product.sku && (
                      <span className="font-mono text-[11px] text-[#889390]">
                        {product.sku}
                      </span>
                    )}
                  </div>
                  <div className="text-[13px] font-medium text-[#141A19] truncate">
                    {product.name}
                  </div>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <div className="num text-[12px] text-[#889390] text-right hidden sm:block">
                    <span>Sheet {baseStock}</span>
                    <span className="mx-1.5">·</span>
                    <span>Terjual {soldQty}</span>
                  </div>
                  <div className="text-right min-w-[44px]">
                    <div
                      className="num text-[15px] font-semibold leading-none"
                      style={{ color: stockColor }}
                    >
                      {remainingStock}
                    </div>
                    <div className="text-[11px] text-[#889390] mt-0.5">sisa</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
};
