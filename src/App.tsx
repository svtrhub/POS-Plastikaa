import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShoppingBag, X } from 'lucide-react';
import { CATEGORIES } from './constants';
import { Header, ActiveTab } from './components/Header';
import { OrderPanel, NumpadMode } from './components/OrderPanel';
import { OrdersView } from './components/OrdersView';
import { ProductCard } from './components/ProductCard';
import { SettingsModal } from './components/SettingsModal';
import {
  connectPrinter,
  disconnectPrinter,
  printOrderReceipt,
  printTestReceipt,
  PrinterStatus,
  subscribePrinter,
} from './services/blePrinter';
import { getConfigValue, setConfigValue } from './services/indexedDBStorage';
import { syncEngine, SyncState } from './services/syncEngine';
import {
  IndexedProduct,
  OrderItem,
  PaymentMethod,
  Product,
  QueuedOrder,
  SalesHistoryItem,
} from './types';
import {
  formatRupiah,
  formatTimestampNow,
  generateOrderId,
  generateReceiptNo,
} from './utils/format';
import { playTone } from './utils/sound';

interface ToastState {
  message: string;
  kind: 'info' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('kasir');
  const [products, setProducts] = useState<Product[]>(() => syncEngine.getInitialProducts());
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('ALL');

  const [cart, setCart] = useState<Record<string, number>>({});
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [numpadMode, setNumpadMode] = useState<NumpadMode>('qty');
  const [qtyFreshEdit, setQtyFreshEdit] = useState(true);
  const [discount, setDiscount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Tunai');
  const [photoBase64, setPhotoBase64] = useState('');
  const [photoMime, setPhotoMime] = useState('image/jpeg');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);

  const [syncState, setSyncState] = useState<SyncState>({
    queue: [],
    history: [],
    isSyncing: false,
    hasError: false,
    apiUrl: syncEngine.getApiUrl(),
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    lastError: '',
  });
  const [isSyncingMenu, setIsSyncingMenu] = useState(false);

  const [printerState, setPrinterState] = useState<{
    status: PrinterStatus;
    deviceName: string;
    lastError: string;
  }>({ status: 'disconnected', deviceName: '', lastError: '' });
  const [autoPrint, setAutoPrint] = useState(true);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [qrisImage, setQrisImage] = useState('');
  const [isQrisModalOpen, setIsQrisModalOpen] = useState(false);
  const [photoViewerUrl, setPhotoViewerUrl] = useState('');
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (message: string, kind: 'info' | 'error' = 'info', actionLabel?: string, onAction?: () => void) => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setToast({ message, kind, actionLabel, onAction });
      toastTimer.current = setTimeout(() => setToast(null), actionLabel ? 5000 : 2400);
    },
    []
  );

  useEffect(() => {
    const unsubSync = syncEngine.subscribe(setSyncState);
    const unsubPrinter = subscribePrinter(setPrinterState);
    void (async () => {
      const [savedAutoPrint, savedQris] = await Promise.all([
        getConfigValue<boolean>('autoPrint'),
        getConfigValue<string>('qrisImage'),
      ]);
      if (savedAutoPrint !== null) setAutoPrint(savedAutoPrint);
      if (savedQris) setQrisImage(savedQris);
    })();
    if (syncEngine.getApiUrl()) {
      void syncEngine.fetchMenu().then((res) => {
        if (res.source === 'live') setProducts(res.products);
      });
    }
    return () => {
      unsubSync();
      unsubPrinter();
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  // Pre-indexed product list for 0ms multi-token search across 187+ SKUs
  const indexedProducts: IndexedProduct[] = useMemo(
    () =>
      products.map((p) => ({
        ...p,
        _search: `${p.sku} ${p.name} ${p.category}`.toLowerCase(),
      })),
    [products]
  );

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of products) {
      counts[p.category] = (counts[p.category] || 0) + 1;
    }
    return counts;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return indexedProducts.filter((p) => {
      if (activeCategory !== 'ALL' && p.category !== activeCategory) return false;
      for (let i = 0; i < tokens.length; i++) {
        if (!p._search.includes(tokens[i])) return false;
      }
      return true;
    });
  }, [indexedProducts, activeCategory, searchQuery]);

  const orderItems: OrderItem[] = useMemo(() => {
    const list: OrderItem[] = [];
    for (const [productId, qty] of Object.entries(cart)) {
      if (qty <= 0) continue;
      const p = productById.get(productId);
      if (!p) continue;
      list.push({ productId, sku: p.sku, name: p.name, qty, unit_price: p.price });
    }
    return list;
  }, [cart, productById]);

  const grossTotal = useMemo(
    () => orderItems.reduce((sum, i) => sum + i.qty * i.unit_price, 0),
    [orderItems]
  );
  const clampedDiscount = Math.min(Math.max(0, discount), grossTotal);
  const netTotal = Math.max(0, grossTotal - clampedDiscount);
  const totalQty = useMemo(() => orderItems.reduce((sum, i) => sum + i.qty, 0), [orderItems]);

  const handleAddProduct = useCallback((product: Product) => {
    playTone('tap');
    setCart((prev) => ({
      ...prev,
      [product.id]: (prev[product.id] || 0) + 1,
    }));
    setSelectedProductId(product.id);
    setNumpadMode('qty');
    setQtyFreshEdit(true);
  }, []);

  const handleSelectLine = useCallback((productId: string) => {
    setSelectedProductId(productId);
    setQtyFreshEdit(true);
  }, []);

  const handleRemoveLine = useCallback((productId: string) => {
    setCart((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
    setSelectedProductId((curr) => (curr === productId ? null : curr));
    setQtyFreshEdit(true);
  }, []);

  const handleClearCart = useCallback(() => {
    setCart({});
    setSelectedProductId(null);
    setDiscount(0);
    setPhotoBase64('');
    setQtyFreshEdit(true);
    setNumpadMode('qty');
  }, []);

  const handlePaymentChange = useCallback((method: PaymentMethod) => {
    setPaymentMethod(method);
    if (method === 'Tunai') {
      // Strictly clear photo when switching back to Tunai
      setPhotoBase64('');
    }
  }, []);

  const handleModeChange = useCallback((mode: NumpadMode) => {
    setNumpadMode(mode);
    setQtyFreshEdit(true);
  }, []);

  const handleNumpadDigit = useCallback(
    (digit: string) => {
      playTone('tap');
      if (numpadMode === 'diskon') {
        setDiscount((prev) => {
          const nextStr = prev === 0 && digit === '000' ? '0' : `${prev}${digit}`;
          return Math.min(99999999, parseInt(nextStr, 10) || 0);
        });
        return;
      }

      if (!selectedProductId) return;
      setCart((prev) => {
        const currentQty = prev[selectedProductId] || 0;
        const nextStr = qtyFreshEdit ? digit : `${currentQty}${digit}`;
        const nextQty = Math.min(9999, parseInt(nextStr, 10) || 0);
        return { ...prev, [selectedProductId]: nextQty };
      });
      setQtyFreshEdit(false);
    },
    [numpadMode, selectedProductId, qtyFreshEdit]
  );

  const handleNumpadBackspace = useCallback(() => {
    playTone('tap');
    if (numpadMode === 'diskon') {
      setDiscount((prev) => Math.floor(prev / 10));
      return;
    }
    if (!selectedProductId) return;
    setCart((prev) => {
      const currentQty = prev[selectedProductId] || 0;
      const nextQty = Math.floor(currentQty / 10);
      if (nextQty <= 0) {
        const next = { ...prev };
        delete next[selectedProductId];
        return next;
      }
      return { ...prev, [selectedProductId]: nextQty };
    });
    setQtyFreshEdit(false);
  }, [numpadMode, selectedProductId]);

  const handleNumpadClear = useCallback(() => {
    playTone('tap');
    if (numpadMode === 'diskon') {
      setDiscount(0);
      return;
    }
    if (!selectedProductId) return;
    setCart((prev) => {
      const next = { ...prev };
      delete next[selectedProductId];
      return next;
    });
    setQtyFreshEdit(true);
  }, [numpadMode, selectedProductId]);

  const handleConnectPrinter = useCallback(
    async (fallbackAll = false) => {
      const ok = await connectPrinter(fallbackAll);
      if (ok) {
        playTone('success');
        showToast('Printer RPP02N terhubung.');
      } else {
        playTone('error');
        showToast('Gagal terhubung ke printer BLE.', 'error');
      }
    },
    [showToast]
  );

  const handleTestPrint = useCallback(async () => {
    try {
      const ms = await printTestReceipt();
      playTone('success');
      showToast(`Tes cetak selesai (${ms} ms).`);
    } catch (err) {
      playTone('error');
      showToast(err instanceof Error ? err.message : 'Gagal cetak.', 'error');
    }
  }, [showToast]);

  const handleReprint = useCallback(
    async (order: SalesHistoryItem) => {
      try {
        const ms = await printOrderReceipt(order);
        playTone('success');
        showToast(`Cetak ulang selesai (${ms} ms).`);
      } catch (err) {
        playTone('error');
        showToast(err instanceof Error ? err.message : 'Gagal cetak ulang.', 'error');
      }
    },
    [showToast]
  );

  const handleSubmitOrder = useCallback(async () => {
    if (orderItems.length === 0 || isSubmitting) return;
    if (paymentMethod === 'QRIS' && !photoBase64) {
      showToast('Ambil foto bukti QRIS dulu.', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const now = new Date();
      const order: QueuedOrder = {
        action: 'submitOrder',
        order_id: generateOrderId(now),
        receipt_no: generateReceiptNo(now),
        timestamp: formatTimestampNow(now),
        payment_method: paymentMethod,
        discount_total: clampedDiscount,
        gross_total: grossTotal,
        net_total: netTotal,
        items: orderItems,
        photo_base64: paymentMethod === 'QRIS' ? photoBase64 : '',
        photo_mime: paymentMethod === 'QRIS' ? photoMime : '',
      };

      const saved = await syncEngine.enqueueOrder(order);
      playTone('success');
      handleClearCart();
      setIsMobileCartOpen(false);

      if (autoPrint && printerState.status === 'connected') {
        try {
          const ms = await printOrderReceipt(order);
          showToast(`Tersimpan & tercetak (${ms} ms).`);
        } catch {
          showToast('Tersimpan, cetak gagal.', 'error', 'Cetak Ulang', () => {
            void handleReprint(saved);
          });
        }
      } else {
        showToast(
          syncState.isOnline && syncState.apiUrl
            ? 'Pesanan tersimpan.'
            : 'Tersimpan offline (antre sync).'
        );
      }
    } catch (err) {
      playTone('error');
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan pesanan.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  }, [
    orderItems,
    isSubmitting,
    paymentMethod,
    photoBase64,
    photoMime,
    clampedDiscount,
    grossTotal,
    netTotal,
    autoPrint,
    printerState.status,
    syncState.isOnline,
    syncState.apiUrl,
    handleClearCart,
    handleReprint,
    showToast,
  ]);

  const handleSyncClick = useCallback(async () => {
    if (!syncState.apiUrl) {
      setIsSettingsOpen(true);
      return;
    }
    if (syncState.queue.length > 0) {
      await syncEngine.flushQueue();
      showToast('Sinkronisasi pesanan selesai.');
    } else {
      setIsSyncingMenu(true);
      const res = await syncEngine.fetchMenu();
      setProducts(res.products);
      setIsSyncingMenu(false);
      showToast(
        res.source === 'live'
          ? `Menu diperbarui (${res.products.length}).`
          : 'Menggunakan cache menu lokal.'
      );
    }
  }, [syncState.apiUrl, syncState.queue.length, showToast]);

  const handleSyncMenu = useCallback(async () => {
    setIsSyncingMenu(true);
    const res = await syncEngine.fetchMenu();
    setProducts(res.products);
    setIsSyncingMenu(false);
    showToast(
      res.source === 'live'
        ? `Menu sinkron (${res.products.length} produk).`
        : 'Gagal ambil menu live, pakai cache lokal.',
      res.source === 'live' ? 'info' : 'error'
    );
  }, [showToast]);

  const orderPanelProps = {
    items: orderItems,
    selectedProductId,
    onSelectLine: handleSelectLine,
    onRemoveLine: handleRemoveLine,
    onClearCart: handleClearCart,
    numpadMode,
    onModeChange: handleModeChange,
    onNumpadDigit: handleNumpadDigit,
    onNumpadBackspace: handleNumpadBackspace,
    onNumpadClear: handleNumpadClear,
    grossTotal,
    discount: clampedDiscount,
    netTotal,
    paymentMethod,
    onPaymentChange: handlePaymentChange,
    photoBase64,
    onPhotoCaptured: (b64: string, mime: string) => {
      setPhotoBase64(b64);
      setPhotoMime(mime);
    },
    onViewPhoto: () => setPhotoViewerUrl(photoBase64),
    onShowQris: () => setIsQrisModalOpen(true),
    hasQrisImage: Boolean(qrisImage),
    onSubmit: handleSubmitOrder,
    isSubmitting,
    isPrinterConnected: printerState.status === 'connected',
    onNotify: (msg: string, kind?: 'info' | 'error') => showToast(msg, kind),
  };

  return (
    <div className="h-full flex flex-col bg-[#F4F6F8]">
      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        printerStatus={printerState.status}
        printerName={printerState.deviceName}
        onPrinterClick={() => {
          if (printerState.status === 'connected') {
            setIsSettingsOpen(true);
          } else {
            void handleConnectPrinter(false);
          }
        }}
        isOnline={syncState.isOnline}
        isSyncing={syncState.isSyncing || isSyncingMenu}
        hasSyncError={syncState.hasError}
        queueLength={syncState.queue.length}
        hasApiUrl={Boolean(syncState.apiUrl)}
        onSyncClick={() => void handleSyncClick()}
        onOpenSettings={() => setIsSettingsOpen(true)}
        ordersCount={syncState.history.length}
      />

      {activeTab === 'kasir' ? (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Left Panel (34% fixed on iPad/tablet/desktop) */}
          <div className="hidden md:block w-[34%] min-w-[300px] max-w-[380px] h-full shrink-0">
            <OrderPanel {...orderPanelProps} />
          </div>

          {/* Right Panel: Category pills + Fast product grid */}
          <main className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
            {/* Category bar */}
            <div className="shrink-0 px-3 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar bg-[#F4F6F8] border-b border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setActiveCategory('ALL')}
                className={`tactile h-9 px-3.5 rounded-lg text-[13px] font-semibold shrink-0 border ${
                  activeCategory === 'ALL'
                    ? 'bg-[#0B3B49] text-white border-[#0B3B49]'
                    : 'bg-white text-[#334155] border-[#E2E8F0]'
                }`}
              >
                Semua <span className="num opacity-75 ml-1">{products.length}</span>
              </button>
              {CATEGORIES.map((cat) => {
                const count = categoryCounts[cat.key] || 0;
                if (count === 0) return null;
                const active = activeCategory === cat.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setActiveCategory(cat.key)}
                    style={{
                      backgroundColor: active ? cat.color : cat.bg,
                      color: active ? '#FFFFFF' : cat.text,
                      borderColor: active ? cat.color : 'transparent',
                    }}
                    className="tactile h-9 px-3.5 rounded-lg text-[13px] font-semibold shrink-0 border"
                  >
                    {cat.label} <span className="num opacity-80 ml-1">{count}</span>
                  </button>
                );
              })}
            </div>

            {/* Product Grid */}
            <div className="flex-1 min-h-0 scroll-pane p-2.5 sm:p-3 pb-24 md:pb-4">
              {filteredProducts.length === 0 ? (
                <div className="h-40 flex items-center justify-center text-[#94A3B8] text-[14px]">
                  Produk tidak ditemukan.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
                  {filteredProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      qty={cart[product.id] || 0}
                      onAdd={handleAddProduct}
                    />
                  ))}
                </div>
              )}
            </div>
          </main>

          {/* Mobile floating cart button (< md) */}
          <div className="md:hidden fixed left-3 right-3 bottom-[calc(12px+env(safe-area-inset-bottom,0px))] z-30">
            <button
              type="button"
              onClick={() => setIsMobileCartOpen(true)}
              className="tactile w-full h-12 rounded-xl bg-[#0B3B49] text-white font-bold text-[14px] flex items-center justify-between px-4 shadow-lg"
            >
              <span className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4" />
                <span className="num">{totalQty} item</span>
              </span>
              <span className="num">{formatRupiah(netTotal)}</span>
            </button>
          </div>

          {/* Mobile Order Drawer */}
          {isMobileCartOpen && (
            <div
              className="md:hidden fixed inset-0 z-40 bg-black/40 flex justify-end"
              onClick={() => setIsMobileCartOpen(false)}
            >
              <div
                className="w-full max-w-[380px] h-full bg-white"
                onClick={(e) => e.stopPropagation()}
              >
                <OrderPanel
                  {...orderPanelProps}
                  onCloseDrawer={() => setIsMobileCartOpen(false)}
                />
              </div>
            </div>
          )}
        </div>
      ) : (
        <OrdersView
          history={syncState.history}
          isPrinterConnected={printerState.status === 'connected'}
          onReprint={(order) => void handleReprint(order)}
          onViewPhoto={(url) => setPhotoViewerUrl(url)}
        />
      )}

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        apiUrl={syncState.apiUrl}
        onSaveApiUrl={(url) => {
          void syncEngine.setApiUrl(url).then(() => {
            showToast('URL Apps Script disimpan.');
            void handleSyncMenu();
          });
        }}
        onSyncMenu={() => void handleSyncMenu()}
        isSyncingMenu={isSyncingMenu}
        productCount={products.length}
        printerStatus={printerState.status}
        printerName={printerState.deviceName}
        printerError={printerState.lastError}
        onConnectPrinter={(fallbackAll) => void handleConnectPrinter(fallbackAll)}
        onDisconnectPrinter={() => void disconnectPrinter()}
        onTestPrint={() => void handleTestPrint()}
        autoPrint={autoPrint}
        onToggleAutoPrint={(val) => {
          setAutoPrint(val);
          void setConfigValue('autoPrint', val);
        }}
        qrisImage={qrisImage}
        onSaveQrisImage={(dataUrl) => {
          setQrisImage(dataUrl);
          void setConfigValue('qrisImage', dataUrl);
        }}
        onNotify={(msg, kind) => showToast(msg, kind)}
      />

      {/* QRIS Display Modal */}
      {isQrisModalOpen && qrisImage && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setIsQrisModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl p-4 max-w-sm w-full flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between">
              <span className="font-bold text-[15px] text-[#0B3B49]">QRIS Plastikaa</span>
              <button
                type="button"
                onClick={() => setIsQrisModalOpen(false)}
                className="tactile w-8 h-8 rounded-lg flex items-center justify-center text-[#64748B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={qrisImage} alt="QRIS Plastikaa" className="w-full rounded-xl object-contain" />
            <div className="num text-[22px] font-extrabold text-[#0B3B49]">
              {formatRupiah(netTotal)}
            </div>
          </div>
        </div>
      )}

      {/* Photo Proof Viewer Modal */}
      {photoViewerUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setPhotoViewerUrl('')}
        >
          <div className="relative max-w-lg w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPhotoViewerUrl('')}
              className="tactile absolute -top-3 -right-3 w-9 h-9 rounded-full bg-white text-[#0F172A] shadow-lg flex items-center justify-center"
              aria-label="Tutup foto"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={photoViewerUrl}
              alt="Bukti QRIS"
              className="w-full max-h-[80vh] object-contain rounded-xl bg-white"
            />
          </div>
        </div>
      )}

      {/* Compact Toast */}
      {toast && (
        <div className="fixed top-[62px] left-1/2 -translate-x-1/2 z-50 max-w-[92vw]">
          <div
            className={`px-3.5 py-2 rounded-xl shadow-lg border text-[13px] font-semibold flex items-center gap-3 ${
              toast.kind === 'error'
                ? 'bg-[#FEE2E2] text-[#DC2626] border-[#FCA5A5]'
                : 'bg-[#0B3B49] text-white border-[#0B3B49]'
            }`}
          >
            <span>{toast.message}</span>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={() => {
                  toast.onAction?.();
                  setToast(null);
                }}
                className="underline font-bold shrink-0"
              >
                {toast.actionLabel}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
