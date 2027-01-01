import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BluetoothConnected, ShoppingBag, X } from 'lucide-react';
import { CATEGORIES, getCategoryMeta } from './constants';
import { CashChangeData, CashChangeModal } from './components/CashChangeModal';
import { ActiveTab, Header } from './components/Header';
import { InventoryView, StockProductEntry } from './components/InventoryView';
import { Modal } from './components/Modal';
import { OrderPanel } from './components/OrderPanel';
import { OrdersView } from './components/OrdersView';
import { ProductCard } from './components/ProductCard';
import { RefundModal, RefundSubmitPayload } from './components/RefundModal';
import { SettingsModal } from './components/SettingsModal';
import {
  computeRefundSummary,
  computeSoldBySku,
  getRefundInfo,
  matchesTokens,
  needsStockAttention,
  skuKey,
} from './domain/orders';
import { useCart } from './hooks/useCart';
import {
  connectPrinter,
  disconnectPrinter,
  hasKnownPrinter,
  openCashDrawer,
  printOrderReceipt,
  printTestReceipt,
  PrinterStatus,
  subscribePrinter,
} from './services/blePrinter';
import { getConfigValue, setConfigValue } from './services/indexedDBStorage';
import { syncEngine, SyncState } from './services/syncEngine';
import {
  IndexedProduct,
  Product,
  QueuedOrder,
  SalesHistoryItem,
} from './types';
import {
  formatRupiah,
  formatTimestampNow,
  generateOrderId,
  generateReceiptNo,
  generateRefundReceiptNo,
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

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);

  const [syncState, setSyncState] = useState<SyncState>({
    queue: [],
    history: [],
    isSyncing: false,
    isLoadingOrders: false,
    hasError: false,
    apiUrl: syncEngine.getApiUrl(),
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    lastError: '',
    ordersDays: 30,
    ordersHasMore: false,
    menuWarnings: [],
  });
  const [isSyncingMenu, setIsSyncingMenu] = useState(false);

  const [printerState, setPrinterState] = useState<{
    status: PrinterStatus;
    deviceName: string;
    lastError: string;
  }>({ status: 'disconnected', deviceName: '', lastError: '' });
  const [autoPrint, setAutoPrint] = useState(true);
  const [autoOpenDrawer, setAutoOpenDrawer] = useState(true);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isPrinterPromptOpen, setIsPrinterPromptOpen] = useState(false);
  const [cashCalc, setCashCalc] = useState<CashChangeData | null>(null);
  const [refundTarget, setRefundTarget] = useState<SalesHistoryItem | null>(null);
  const [isSubmittingRefund, setIsSubmittingRefund] = useState(false);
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

  // Fixed SKU reference maps (only for unique SKUs so duplicate SKUs never mislabel items)
  const { productNameBySku, productPriceBySku } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      const k = skuKey(p.sku);
      if (!k) continue;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const nameMap = new Map<string, string>();
    const priceMap = new Map<string, number>();
    for (const p of products) {
      const k = skuKey(p.sku);
      if (k && counts.get(k) === 1) {
        nameMap.set(k, p.name);
        if (p.price > 0) priceMap.set(k, p.price);
      }
    }
    return { productNameBySku: nameMap, productPriceBySku: priceMap };
  }, [products]);

  const refundSummary = useMemo(
    () => computeRefundSummary(syncState.history),
    [syncState.history]
  );

  // Compute net sold per SKU from local pending orders (when serverSold is present) or all orders (fallback)
  const hasServerStock = useMemo(
    () => products.some((p) => typeof p.serverSold === 'number'),
    [products]
  );

  const soldBySku = useMemo(() => {
    const sourceOrders = hasServerStock
      ? syncState.history.filter((o) => o.is_local_pending)
      : syncState.history;
    return computeSoldBySku(sourceOrders);
  }, [syncState.history, hasServerStock]);

  // Live remaining stock derived from Sheet stock minus server/local net sold per SKU
  const stockEntries: StockProductEntry[] = useMemo(
    () =>
      products.map((p) => {
        const k = skuKey(p.sku);
        const pendingSold = k ? soldBySku.get(k) || 0 : 0;
        const soldQty =
          typeof p.serverSold === 'number' ? p.serverSold + pendingSold : pendingSold;
        const remainingStock = p.trackInventory ? Math.max(0, p.stock - soldQty) : p.stock;
        return {
          product: { ...p, stock: remainingStock },
          baseStock: p.stock,
          soldQty,
          remainingStock,
        };
      }),
    [products, soldBySku]
  );

  const liveProducts = useMemo(() => stockEntries.map((e) => e.product), [stockEntries]);

  const indexedProducts: IndexedProduct[] = useMemo(
    () =>
      liveProducts.map((p) => ({
        ...p,
        _search: `${p.sku} ${p.name} ${p.category}`.toLowerCase(),
      })),
    [liveProducts]
  );

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of liveProducts) map.set(p.id, p);
    return map;
  }, [liveProducts]);

  const cartState = useCart(productById);
  const {
    cart,
    selectedProductId,
    numpadMode,
    discount: clampedDiscount,
    paymentMethod,
    photoBase64,
    photoMime,
    orderItems,
    grossTotal,
    netTotal,
    totalQty,
    handleAddProduct,
    handleSelectLine,
    handleRemoveLine,
    handleClearCart,
    handlePaymentChange,
    handleModeChange,
    handleNumpadDigit,
    handleNumpadBackspace,
    handleNumpadClear,
    pruneMissingProducts,
    setPhoto,
  } = cartState;

  // Dynamic category list (known editorial order + any new category added in Sheet)
  const { categoryCounts, visibleCategories } = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of liveProducts) {
      counts[p.category] = (counts[p.category] || 0) + 1;
    }
    const knownKeys = new Set(CATEGORIES.map((c) => c.key));
    const extras = Object.keys(counts)
      .filter((k) => !knownKeys.has(k))
      .map((k) => ({ ...getCategoryMeta(k), key: k, label: k }));
    return {
      categoryCounts: counts,
      visibleCategories: [...CATEGORIES, ...extras].filter((c) => (counts[c.key] || 0) > 0),
    };
  }, [liveProducts]);

  const lowStockCount = useMemo(
    () => liveProducts.filter((p) => needsStockAttention(p.stock, p.trackInventory)).length,
    [liveProducts]
  );

  const filteredProducts = useMemo(() => {
    return indexedProducts.filter((p) => {
      if (activeCategory !== 'ALL' && p.category !== activeCategory) return false;
      return matchesTokens(p._search, searchQuery);
    });
  }, [indexedProducts, activeCategory, searchQuery]);

  const applyFetchedProducts = useCallback(
    (nextProducts: Product[]) => {
      setProducts(nextProducts);
      pruneMissingProducts(new Set(nextProducts.map((p) => p.id)));
    },
    [pruneMissingProducts]
  );

  const syncMenu = useCallback(
    async (opts?: { withOrders?: boolean; notify?: boolean }) => {
      setIsSyncingMenu(true);
      try {
        const [menuRes] = await Promise.all([
          syncEngine.fetchMenu(),
          opts?.withOrders ? syncEngine.fetchOrders().catch(() => null) : Promise.resolve(null),
        ]);
        applyFetchedProducts(menuRes.products);
        if (opts?.notify) {
          showToast(
            menuRes.source === 'live'
              ? opts.withOrders
                ? `Stok sinkron (${menuRes.products.length} produk)`
                : `Menu sinkron (${menuRes.products.length} produk)`
              : 'Menampilkan cache menu lokal.',
            menuRes.source === 'live' ? 'info' : 'error'
          );
        }
        return menuRes;
      } finally {
        setIsSyncingMenu(false);
      }
    },
    [applyFetchedProducts, showToast]
  );

  useEffect(() => {
    const unsubSync = syncEngine.subscribe(setSyncState);
    const unsubPrinter = subscribePrinter(setPrinterState);
    void (async () => {
      const [savedAutoPrint, savedAutoDrawer, savedQris] = await Promise.all([
        getConfigValue<boolean>('autoPrint'),
        getConfigValue<boolean>('autoOpenDrawer'),
        getConfigValue<string>('qrisImage'),
      ]);
      if (savedAutoPrint !== null) setAutoPrint(savedAutoPrint);
      if (savedAutoDrawer !== null) setAutoOpenDrawer(savedAutoDrawer);
      if (savedQris) setQrisImage(savedQris);
    })();
    void syncEngine.fetchMenu().then((res) => {
      if (res.source === 'live') {
        applyFetchedProducts(res.products);
        if (res.apiOutdated && res.warnings[0]) {
          showToast(res.warnings[0], 'error');
        }
      }
    });
    void syncEngine.fetchOrders().catch(() => {});
    return () => {
      unsubSync();
      unsubPrinter();
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [applyFetchedProducts, showToast]);

  // B1: serverSold basi setelah antrean tersinkron → refetch menu saat sync selesai & antrean berkurang
  const queueLenAtIdle = useRef(0);
  useEffect(() => {
    if (syncState.isSyncing) return;
    const len = syncState.queue.length;
    if (len < queueLenAtIdle.current) void syncMenu();
    queueLenAtIdle.current = len;
  }, [syncState.isSyncing, syncState.queue.length, syncMenu]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (orderItems.length > 0 || syncState.queue.length > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [orderItems.length, syncState.queue.length]);

  useEffect(() => {
    if (!photoViewerUrl) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPhotoViewerUrl('');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [photoViewerUrl]);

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

  const handleOpenDrawer = useCallback(async () => {
    try {
      await openCashDrawer();
      playTone('success');
      showToast('Laci kasir dibuka');
    } catch (err) {
      playTone('error');
      showToast(err instanceof Error ? err.message : 'Gagal buka laci', 'error');
    }
  }, [showToast]);

  const handleReprint = useCallback(
    async (order: SalesHistoryItem) => {
      try {
        const canonicalOrder = {
          ...order,
          items: order.items.map((item) => {
            const key = skuKey(item.sku);
            return {
              ...item,
              name: (key && productNameBySku.get(key)) || item.name,
            };
          }),
        };
        const ms = await printOrderReceipt(canonicalOrder, { openDrawer: false });
        playTone('success');
        showToast(`Cetak ulang selesai (${ms} ms).`);
      } catch (err) {
        playTone('error');
        showToast(err instanceof Error ? err.message : 'Gagal cetak ulang.', 'error');
      }
    },
    [productNameBySku, showToast]
  );

  // Unified printer/drawer/toast cascade for both checkout and refund (Q1 + L7 auto-reconnect)
  const finishTransaction = useCallback(
    async (
      order: QueuedOrder,
      saved: SalesHistoryItem,
      opts: { label: string; isTunai: boolean; skipPrinter?: boolean }
    ) => {
      const shouldKick = opts.isTunai && autoOpenDrawer;
      const canTryPrinter =
        !opts.skipPrinter && (printerState.status === 'connected' || hasKnownPrinter());

      if (canTryPrinter) {
        if (autoPrint) {
          try {
            const ms = await printOrderReceipt(order, { openDrawer: shouldKick });
            showToast(
              shouldKick
                ? `${opts.label}, laci dibuka & tercetak (${ms} ms)`
                : `${opts.label} & tercetak (${ms} ms)`
            );
            return;
          } catch {
            showToast(`${opts.label}, cetak gagal.`, 'error', 'Cetak Ulang', () => {
              void handleReprint(saved);
            });
            return;
          }
        }
        if (shouldKick) {
          try {
            await openCashDrawer();
            showToast(`${opts.label} & laci dibuka`);
            return;
          } catch {
            showToast(`${opts.label}, gagal buka laci.`, 'error');
            return;
          }
        }
      }

      showToast(syncState.isOnline ? `${opts.label}.` : `${opts.label} (offline, antre sync).`);
    },
    [autoOpenDrawer, autoPrint, printerState.status, syncState.isOnline, handleReprint, showToast]
  );

  const submitOrderNow = useCallback(
    async (skipPrinter = false) => {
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

        await finishTransaction(order, saved, {
          label: 'Pesanan tersimpan',
          isTunai: paymentMethod === 'Tunai',
          skipPrinter,
        });

        if (paymentMethod === 'Tunai' && order.net_total > 0) {
          setCashCalc({ receiptNo: order.receipt_no, total: order.net_total });
        }
      } catch (err) {
        playTone('error');
        showToast(err instanceof Error ? err.message : 'Gagal menyimpan pesanan.', 'error');
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      orderItems,
      isSubmitting,
      paymentMethod,
      photoBase64,
      photoMime,
      clampedDiscount,
      grossTotal,
      netTotal,
      handleClearCart,
      finishTransaction,
      showToast,
    ]
  );

  const handleSubmitOrder = useCallback(() => {
    if (orderItems.length === 0 || isSubmitting) return;
    if (paymentMethod === 'QRIS' && !photoBase64) {
      showToast('Ambil foto bukti QRIS dulu.', 'error');
      return;
    }
    const wantsPrinter = autoPrint || (paymentMethod === 'Tunai' && autoOpenDrawer);
    if (wantsPrinter && printerState.status !== 'connected' && !hasKnownPrinter()) {
      setIsPrinterPromptOpen(true);
      return;
    }
    void submitOrderNow(false);
  }, [
    orderItems.length,
    isSubmitting,
    paymentMethod,
    photoBase64,
    autoPrint,
    autoOpenDrawer,
    printerState.status,
    submitOrderNow,
    showToast,
  ]);

  const handleSubmitRefund = useCallback(
    async (payload: RefundSubmitPayload) => {
      if (isSubmittingRefund) return;
      setIsSubmittingRefund(true);
      try {
        const now = new Date();
        const baseRef = payload.order.ref_order || payload.order.receipt_no;
        const refundOrder: QueuedOrder = {
          action: 'submitRefund',
          order_id: generateOrderId(now),
          receipt_no: generateRefundReceiptNo(now),
          ref_order: `PENGEMBALIAN DANA ${baseRef}`,
          original_ref_order: payload.order.ref_order || '',
          original_receipt_no: payload.order.receipt_no,
          timestamp: formatTimestampNow(now),
          payment_method: payload.paymentMethod,
          discount_total: 0,
          gross_total: -payload.refundAmount,
          net_total: -payload.refundAmount,
          items: payload.items,
          photo_base64: '',
          photo_mime: '',
        };

        const saved = await syncEngine.enqueueOrder(refundOrder);
        setRefundTarget(null);
        playTone('success');

        await finishTransaction(refundOrder, saved, {
          label: `Retur dicatat (-${formatRupiah(payload.refundAmount)})`,
          isTunai: payload.paymentMethod === 'Tunai',
        });
      } catch (err) {
        playTone('error');
        showToast(err instanceof Error ? err.message : 'Gagal mencatat retur.', 'error');
      } finally {
        setIsSubmittingRefund(false);
      }
    },
    [isSubmittingRefund, finishTransaction, showToast]
  );

  const handleSyncClick = useCallback(async () => {
    if (syncState.queue.length > 0) {
      if (syncState.queue.every((q) => q.is_permanent_error)) {
        setActiveTab('pesanan');
        showToast('Periksa pesanan yang gagal sync di tab Pesanan.', 'error');
        return;
      }
      await syncEngine.flushQueue();
      showToast('Sinkronisasi pesanan selesai.');
    } else {
      await syncMenu({ notify: true });
    }
  }, [syncState.queue, syncMenu, showToast]);

  const handleRefreshOrders = useCallback(
    async (days?: number) => {
      try {
        const res = await syncEngine.fetchOrders(days);
        showToast(
          res.source === 'live'
            ? `Pesanan dimuat (${res.count})`
            : 'Menampilkan cache pesanan lokal'
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memuat pesanan', 'error');
      }
    },
    [showToast]
  );

  const handleLoadMoreOrders = useCallback(() => {
    const nextDays = syncState.ordersDays >= 90 ? 0 : syncState.ordersDays + 30;
    void handleRefreshOrders(nextDays);
  }, [syncState.ordersDays, handleRefreshOrders]);

  const handleTabChange = useCallback((tab: ActiveTab) => {
    setActiveTab(tab);
    if (tab === 'pesanan' || tab === 'stok') {
      void syncEngine.fetchOrders().catch(() => {});
    }
  }, []);

  const refundModalInfo = refundTarget ? getRefundInfo(refundTarget, refundSummary) : null;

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
    onPhotoCaptured: setPhoto,
    onViewPhoto: () => setPhotoViewerUrl(photoBase64),
    onShowQris: () => setIsQrisModalOpen(true),
    hasQrisImage: Boolean(qrisImage),
    onSubmit: handleSubmitOrder,
    isSubmitting,
    isPrinterConnected: printerState.status === 'connected',
    onNotify: (msg: string, kind?: 'info' | 'error') => showToast(msg, kind),
  };

  return (
    <div className="h-full flex flex-col bg-[#F5F5F2]">
      <Header
        activeTab={activeTab}
        onTabChange={handleTabChange}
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
        isSyncing={syncState.isSyncing || isSyncingMenu || syncState.isLoadingOrders}
        hasSyncError={syncState.hasError}
        lastSyncError={syncState.lastError}
        queueLength={syncState.queue.length}
        onSyncClick={() => void handleSyncClick()}
        onOpenSettings={() => setIsSettingsOpen(true)}
        ordersCount={syncState.history.length}
        lowStockCount={lowStockCount}
      />

      {activeTab === 'kasir' ? (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Left Panel (34% fixed on iPad/tablet/desktop) */}
          <div className="hidden md:block w-[34%] min-w-[300px] max-w-[380px] h-full shrink-0">
            <OrderPanel {...orderPanelProps} />
          </div>

          {/* Right Panel: Category chips + Fast product grid */}
          <main className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
            {/* Category bar — h-14 aligns 1:1 with left-side Pesanan header */}
            <div className="shrink-0 h-14 px-4 flex items-center gap-2 overflow-x-auto no-scrollbar bg-[#F5F5F2] border-b border-[rgba(17,24,23,0.08)]">
              <button
                type="button"
                onClick={() => setActiveCategory('ALL')}
                className={`tactile h-10 px-3 rounded-lg text-[13px] font-medium shrink-0 border flex items-center gap-2 ${
                  activeCategory === 'ALL'
                    ? 'bg-[#0A3D4A] text-white border-[#0A3D4A]'
                    : 'bg-white text-[#141A19] border-[rgba(17,24,23,0.08)] hover:border-[rgba(17,24,23,0.16)]'
                }`}
              >
                <span>Semua</span>
                <span
                  className={`font-mono num text-[11px] ${
                    activeCategory === 'ALL' ? 'text-white/80' : 'text-[#636E6B]'
                  }`}
                >
                  {products.length}
                </span>
              </button>
              {visibleCategories.map((cat) => {
                const count = categoryCounts[cat.key] || 0;
                const active = activeCategory === cat.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setActiveCategory(cat.key)}
                    className={`tactile h-10 px-3 rounded-lg text-[13px] font-medium shrink-0 border flex items-center gap-2 ${
                      active
                        ? 'bg-[#0A3D4A] text-white border-[#0A3D4A]'
                        : 'bg-white text-[#141A19] border-[rgba(17,24,23,0.08)] hover:border-[rgba(17,24,23,0.16)]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: active ? '#FFFFFF' : cat.color }}
                    />
                    <span>{cat.label}</span>
                    <span
                      className={`font-mono num text-[11px] ${
                        active ? 'text-white/80' : 'text-[#636E6B]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Product Grid */}
            <div className="flex-1 min-h-0 scroll-pane p-4 pb-24 md:pb-4">
              {filteredProducts.length === 0 ? (
                <div className="h-40 flex items-center justify-center text-[#636E6B] text-[14px]">
                  Produk tidak ditemukan
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-3">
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
              className="tactile w-full h-12 rounded-[10px] bg-[#0A3D4A] active:bg-[#062B35] text-white font-medium text-[14px] flex items-center justify-between px-4 shadow-lg"
            >
              <span className="flex items-center gap-2">
                <ShoppingBag strokeWidth={1.6} className="w-4 h-4" />
                <span className="num">{totalQty} item</span>
              </span>
              <span className="num font-semibold">{formatRupiah(netTotal)}</span>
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
      ) : activeTab === 'pesanan' ? (
        <OrdersView
          history={syncState.history}
          refundSummary={refundSummary}
          productNameBySku={productNameBySku}
          searchQuery={searchQuery}
          isLoadingOrders={syncState.isLoadingOrders}
          isPrinterConnected={printerState.status === 'connected'}
          ordersDays={syncState.ordersDays}
          ordersHasMore={syncState.ordersHasMore}
          onRefreshOrders={() => void handleRefreshOrders()}
          onLoadMoreOrders={handleLoadMoreOrders}
          onReprint={(order) => void handleReprint(order)}
          onRequestRefund={(order) => setRefundTarget(order)}
          onRetryOrder={(id) => void syncEngine.retryOrder(id)}
          onRetryOrderWithoutPhoto={(id) => void syncEngine.retryOrderWithoutPhoto(id)}
          onDiscardQueuedOrder={(id) => void syncEngine.discardQueuedOrder(id)}
          onConnectPrinter={() => void handleConnectPrinter(false)}
          onViewPhoto={(url) => setPhotoViewerUrl(url)}
        />
      ) : (
        <InventoryView
          entries={stockEntries}
          searchQuery={searchQuery}
          isSyncing={isSyncingMenu || syncState.isLoadingOrders}
          onSyncAll={() => void syncMenu({ withOrders: true, notify: true })}
        />
      )}

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        apiUrl={syncState.apiUrl}
        onSaveApiUrl={(url) => {
          try {
            syncEngine.setApiUrl(url);
            showToast('URL Apps Script disimpan');
            void syncMenu({ notify: true });
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'URL tidak valid', 'error');
          }
        }}
        onSyncMenu={() => void syncMenu({ notify: true })}
        isSyncingMenu={isSyncingMenu}
        productCount={products.length}
        lastSyncError={syncState.lastError}
        menuWarnings={syncState.menuWarnings}
        printerStatus={printerState.status}
        printerName={printerState.deviceName}
        printerError={printerState.lastError}
        onConnectPrinter={(fallbackAll) => void handleConnectPrinter(fallbackAll)}
        onDisconnectPrinter={() => void disconnectPrinter()}
        onTestPrint={() => void handleTestPrint()}
        onOpenDrawer={() => void handleOpenDrawer()}
        autoPrint={autoPrint}
        onToggleAutoPrint={(val) => {
          setAutoPrint(val);
          void setConfigValue('autoPrint', val);
        }}
        autoOpenDrawer={autoOpenDrawer}
        onToggleAutoOpenDrawer={(val) => {
          setAutoOpenDrawer(val);
          void setConfigValue('autoOpenDrawer', val);
        }}
        qrisImage={qrisImage}
        onSaveQrisImage={(dataUrl) => {
          setQrisImage(dataUrl);
          void setConfigValue('qrisImage', dataUrl);
        }}
        onNotify={(msg, kind) => showToast(msg, kind)}
      />

      <CashChangeModal data={cashCalc} onClose={() => setCashCalc(null)} />

      {/* Pre-Checkout Disconnected Printer Prompt */}
      <Modal
        isOpen={isPrinterPromptOpen}
        onClose={() => setIsPrinterPromptOpen(false)}
        title="Printer belum tersambung"
        maxWidth="sm"
        disableClose={printerState.status === 'connecting' || isSubmitting}
      >
        <div className="p-5 space-y-4">
          <p className="text-[14px] leading-[1.45] text-[#525E5C]">
            Printer Bluetooth belum tersambung. Sambungkan sekarang agar struk langsung tercetak
            {paymentMethod === 'Tunai' && autoOpenDrawer
              ? ' dan laci kasir terbuka otomatis.'
              : '.'}
          </p>

          {printerState.lastError && (
            <div className="text-[12px] text-[#B42318] bg-[#FDF2F2] border border-[#B42318]/15 rounded-lg px-3 py-2">
              {printerState.lastError}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={printerState.status === 'connecting' || isSubmitting}
              onClick={async () => {
                const ok = await connectPrinter(false);
                if (ok) {
                  playTone('success');
                  setIsPrinterPromptOpen(false);
                  void submitOrderNow(false);
                } else {
                  playTone('error');
                }
              }}
              className="tactile w-full h-12 rounded-[10px] bg-[#0066CC] active:bg-[#0052A3] text-white font-medium text-[15px] flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <BluetoothConnected strokeWidth={1.7} className="w-4 h-4" aria-hidden="true" />
              <span>
                {printerState.status === 'connecting' ? 'Menyambungkan…' : 'Sambungkan & Cetak'}
              </span>
            </button>

            <button
              type="button"
              disabled={printerState.status === 'connecting' || isSubmitting}
              onClick={() => {
                setIsPrinterPromptOpen(false);
                void submitOrderNow(true);
              }}
              className="keycap w-full h-11 rounded-[10px] border border-[rgba(17,24,23,0.12)] bg-white text-[#141A19] text-[14px] font-medium"
            >
              Simpan Tanpa Cetak
            </button>
          </div>

          <button
            type="button"
            disabled={printerState.status === 'connecting' || isSubmitting}
            onClick={async () => {
              const ok = await connectPrinter(true);
              if (ok) {
                playTone('success');
                setIsPrinterPromptOpen(false);
                void submitOrderNow(false);
              } else {
                playTone('error');
              }
            }}
            className="tactile w-full text-center text-[12px] font-medium text-[#0A3D4A] hover:underline underline-offset-2"
          >
            Scan semua perangkat BLE
          </button>
        </div>
      </Modal>

      <RefundModal
        order={refundTarget}
        remainingTotal={refundModalInfo?.remainingTotal ?? 0}
        refundedQtyByKey={refundModalInfo?.refundedQtyByKey}
        productNameBySku={productNameBySku}
        productPriceBySku={productPriceBySku}
        isSubmitting={isSubmittingRefund}
        onClose={() => setRefundTarget(null)}
        onConfirm={(payload) => void handleSubmitRefund(payload)}
      />

      {/* QRIS Display Modal */}
      <Modal
        isOpen={isQrisModalOpen && Boolean(qrisImage)}
        onClose={() => setIsQrisModalOpen(false)}
        title="QRIS Plastikaa"
        maxWidth="sm"
      >
        <div className="p-4 flex flex-col items-center gap-3">
          <img src={qrisImage} alt="QRIS Plastikaa" className="w-full rounded-xl object-contain" />
          <div className="num text-[22px] font-semibold tracking-[-0.02em] text-[#141A19]">
            {formatRupiah(netTotal)}
          </div>
        </div>
      </Modal>

      {/* Photo Proof Viewer Modal */}
      {photoViewerUrl && photoViewerUrl.startsWith('data:image/') && (
        <div
          className="fixed inset-0 z-50 bg-[#141A19]/70 flex items-center justify-center p-4"
          onClick={() => setPhotoViewerUrl('')}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Bukti QRIS"
            className="relative max-w-lg w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPhotoViewerUrl('')}
              className="tactile absolute -top-3 -right-3 w-9 h-9 rounded-full bg-white text-[#141A19] shadow-lg flex items-center justify-center"
              aria-label="Tutup foto"
            >
              <X strokeWidth={1.6} className="w-4 h-4" />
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
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[64px] left-1/2 -translate-x-1/2 z-50 max-w-[92vw]"
        >
          <div
            className={`px-3.5 py-2 rounded-lg shadow-lg border text-[13px] font-medium flex items-center gap-3 ${
              toast.kind === 'error'
                ? 'bg-[#FDF2F2] text-[#B42318] border-[#B42318]/20'
                : 'bg-[#141A19] text-white border-[#141A19]'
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
                className="underline font-semibold shrink-0"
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
