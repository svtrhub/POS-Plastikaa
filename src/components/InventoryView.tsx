import React, { useMemo, useState } from 'react';
import { Loader2, Plus, RefreshCw, X } from 'lucide-react';
import { getCategoryMeta } from '../constants';
import { Product } from '../types';

type StockFilter = 'ALL' | 'LOW' | 'EMPTY';

interface InventoryViewProps {
  products: Product[];
  searchQuery: string;
  isSyncingMenu: boolean;
  onSyncMenu: () => void;
  onRestock: (product: Product, addQty: number) => Promise<void>;
}

const QUICK_ADD = [5, 10, 20, 50];

export const InventoryView: React.FC<InventoryViewProps> = ({
  products,
  searchQuery,
  isSyncingMenu,
  onSyncMenu,
  onRestock,
}) => {
  const [filter, setFilter] = useState<StockFilter>('ALL');
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  const [addQtyInput, setAddQtyInput] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  const lowCount = useMemo(
    () => products.filter((p) => p.trackInventory && p.stock > 0 && p.stock <= 5).length,
    [products]
  );
  const emptyCount = useMemo(
    () => products.filter((p) => p.trackInventory && p.stock <= 0).length,
    [products]
  );

  const filtered = useMemo(() => {
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return products
      .filter((p) => {
        if (filter === 'LOW' && !(p.trackInventory && p.stock > 0 && p.stock <= 5)) return false;
        if (filter === 'EMPTY' && !(p.trackInventory && p.stock <= 0)) return false;
        if (tokens.length === 0) return true;
        const hay = `${p.sku} ${p.name} ${p.category}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name));
  }, [products, searchQuery, filter]);

  const parsedAdd = Math.max(0, Math.round(Number(addQtyInput) || 0));

  const openRestock = (productId: string) => {
    if (activeProductId === productId) {
      setActiveProductId(null);
      setAddQtyInput('');
      return;
    }
    setActiveProductId(productId);
    setAddQtyInput('');
  };

  const handleSave = async (product: Product) => {
    if (parsedAdd <= 0 || savingId) return;
    setSavingId(product.id);
    try {
      await onRestock(product, parsedAdd);
      setActiveProductId(null);
      setAddQtyInput('');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <main className="flex-1 min-h-0 scroll-pane p-4 max-w-4xl w-full mx-auto">
      {/* Metrics strip */}
      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-4">
          <div className="text-[12px] text-[#525E5C]">Total produk</div>
          <div className="num text-[20px] font-semibold tracking-[-0.02em] text-[#141A19] mt-1">
            {products.length}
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
          disabled={isSyncingMenu}
          onClick={onSyncMenu}
          className="keycap h-8 px-3 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[#141A19] text-[12px] font-medium flex items-center gap-1.5"
        >
          <RefreshCw
            strokeWidth={1.6}
            className={`w-3.5 h-3.5 text-[#525E5C] ${isSyncingMenu ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{isSyncingMenu ? 'Sinkron…' : 'Sync stok'}</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] p-12 text-center text-[#889390] text-[14px]">
          Tidak ada produk
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-[rgba(17,24,23,0.08)] divide-y divide-[rgba(17,24,23,0.06)] overflow-hidden">
          {filtered.map((product) => {
            const cat = getCategoryMeta(product.category);
            const isOpen = activeProductId === product.id;
            const isSaving = savingId === product.id;
            const stockColor =
              product.stock <= 0 ? '#B42318' : product.stock <= 5 ? '#A86424' : '#141A19';
            const previewStock = product.stock + parsedAdd;

            return (
              <div key={product.id} className="product-card-perf">
                <div className="px-4 py-3 flex items-center justify-between gap-3">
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

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <div
                        className="num text-[15px] font-semibold leading-none"
                        style={{ color: stockColor }}
                      >
                        {product.stock}
                      </div>
                      <div className="text-[11px] text-[#889390] mt-0.5">stok</div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openRestock(product.id)}
                      className={`tactile h-8 px-2.5 rounded-lg border text-[12px] font-medium flex items-center gap-1 ${
                        isOpen
                          ? 'bg-[#ECECE7] border-transparent text-[#141A19]'
                          : 'bg-white border-[rgba(17,24,23,0.12)] text-[#141A19] hover:border-[#0A3D4A]'
                      }`}
                    >
                      {isOpen ? (
                        <X strokeWidth={1.6} className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Plus strokeWidth={1.6} className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{isOpen ? 'Batal' : 'Restock'}</span>
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="px-4 pb-3 pt-2 bg-[#F5F5F2] border-t border-[rgba(17,24,23,0.06)] flex flex-col gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {QUICK_ADD.map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setAddQtyInput(String(parsedAdd + n))}
                          className="keycap num h-8 px-2.5 rounded-lg border border-[rgba(17,24,23,0.1)] bg-white text-[12px] font-medium text-[#141A19]"
                        >
                          +{n}
                        </button>
                      ))}
                      <input
                        type="number"
                        name="addQty"
                        inputMode="numeric"
                        min={1}
                        step={1}
                        aria-label="Jumlah tambah stok"
                        value={addQtyInput}
                        onChange={(e) => setAddQtyInput(e.target.value)}
                        placeholder="Jumlah…"
                        autoFocus
                        className="num w-24 h-8 px-2.5 rounded-lg bg-white border border-[rgba(17,24,23,0.14)] text-[13px] text-[#141A19] focus:outline-none focus-visible:border-[#0A3D4A]"
                      />
                      <button
                        type="button"
                        disabled={parsedAdd <= 0 || isSaving}
                        onClick={() => void handleSave(product)}
                        className={`tactile ml-auto h-8 px-3 rounded-lg text-[12px] font-medium flex items-center gap-1.5 ${
                          parsedAdd > 0 && !isSaving
                            ? 'bg-[#0A3D4A] active:bg-[#062B35] text-white'
                            : 'bg-[#ECECE7] text-[#889390] cursor-not-allowed'
                        }`}
                      >
                        {isSaving && (
                          <Loader2
                            strokeWidth={1.6}
                            className="w-3.5 h-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        )}
                        <span>{isSaving ? 'Menyimpan…' : 'Simpan'}</span>
                      </button>
                    </div>
                    <div className="num text-[12px] text-[#525E5C]">
                      {parsedAdd > 0
                        ? `Stok baru: ${product.stock} + ${parsedAdd} = ${previewStock}`
                        : `Stok saat ini: ${product.stock}`}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
};
