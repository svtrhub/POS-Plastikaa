import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShoppingBag, X } from 'lucide-react';
import { CATEGORIES } from './constants';
import { Header, ActiveTab } from './components/Header';
import { CashChangeData, CashChangeModal } from './components/CashChangeModal';
import { InventoryView, StockProductEntry } from './components/InventoryView';
import { OrderPanel, NumpadMode } from './components/OrderPanel';
import { OrdersView } from './components/OrdersView';
import { ProductCard } from './components/ProductCard';
import {
  computeRefundSummary,
  getRefundTargetKey,
  RefundModal,
  RefundSubmitPayload,
} from './components/RefundModal';
import { SettingsModal } from './components/SettingsModal';
import {
  connectPrinter,
  disconnectPrinter,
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
    isLoadingOrders: false,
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
  const [autoOpenDrawer, setAutoOpenDrawer] = useState(true);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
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
    if (syncEngine.getApiUrl()) {
      void syncEngine.fetchMenu().then((res) => {
        if (res.source === 'live') setProducts(res.products);
      });
      void syncEngine.fetchOrders().catch(() => {});
    }
    return () => {
      unsubSync();
      unsubPrinter();
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  // Fixed SKU reference map (only for unique SKUs so duplicate SKUs never mislabel items)
  const productNameBySku = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      const k = p.sku.trim().toUpperCase();
      if (!k) continue;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const map = new Map<string, string>();
    for (const p of products) {
      const k = p.sku.trim().toUpperCase();
      if (k && counts.get(k) === 1) {
        map.set(k, p.name);
      }
    }
    return map;
  }, [products]);

  const productPriceBySku = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      const k = p.sku.trim().toUpperCase();
      if (k && p.price > 0) map.set(k, p.price);
    }
    return map;
  }, [products]);

  const refundSummary = useMemo(
    () => computeRefundSummary(syncState.history),
    [syncState.history]
  );

  // Compute net sold quantity per SKU from ALL orders (Sheet + local pending; refunds cancel sales)
  const soldBySku = useMemo(() => {
    const map = new Map<string, number>();
    for (const order of syncState.history) {
      const isRefund =
        order.net_total < 0 || /^PENGEMBALIAN DANA/i.test(order.ref_order || '');
      const sign = isRefund ? -1 : 1;
      for (const item of order.items) {
        const k = item.sku.trim().toUpperCase();
        if (!k) continue;
        map.set(k, (map.get(k) || 0) + sign * item.qty);
      }
    }
    for (const [k, v] of map.entries()) {
      if (v < 0) map.set(k, 0);
    }
    return map;
  }, [syncState.history]);

  // Live remaining stock derived from Sheet stock minus net sold per SKU
  const stockEntries: StockProductEntry[] = useMemo(
    () =>
      products.map((p) => {
        const k = p.sku.trim().toUpperCase();
        const soldQty = k ? soldBySku.get(k) || 0 : 0;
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

  // Pre-indexed product list for 0ms multi-token search across 187+ SKUs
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

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of liveProducts) {
      counts[p.category] = (counts[p.category] || 0) + 1;
    }
    return counts;
  }, [liveProducts]);

  const lowStockCount = useMemo(
    () => liveProducts.filter((p) => p.trackInventory && p.stock <= 5).length,
    [liveProducts]
  );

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
    if (!isQrisModalOpen && !photoViewerUrl) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsQrisModalOpen(false);
        setPhotoViewerUrl('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isQrisModalOpen, photoViewerUrl]);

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
            const key = item.sku.trim().toUpperCase();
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
      // Local stock automatically recalculates via soldBySku from syncState.history
      playTone('success');
      handleClearCart();
      setIsMobileCartOpen(false);

      const shouldKick = paymentMethod === 'Tunai' && autoOpenDrawer;
      if (printerState.status === 'connected') {
        if (autoPrint) {
          try {
            const ms = await printOrderReceipt(order, { openDrawer: shouldKick });
            showToast(
              shouldKick
                ? `Tersimpan, laci dibuka & tercetak (${ms} ms)`
                : `Tersimpan & tercetak (${ms} ms)`
            );
          } catch {
            showToast('Tersimpan, cetak gagal.', 'error', 'Cetak Ulang', () => {
              void handleReprint(saved);
            });
          }
        } else if (shouldKick) {
          try {
            await openCashDrawer();
            showToast('Tersimpan & laci dibuka');
          } catch {
            showToast('Tersimpan, gagal buka laci', 'error');
          }
        } else {
          showToast(
            syncState.isOnline && syncState.apiUrl
              ? 'Pesanan tersimpan.'
              : 'Tersimpan offline (antre sync).'
          );
        }
      } else {
        showToast(
          syncState.isOnline && syncState.apiUrl
            ? 'Pesanan tersimpan.'
            : 'Tersimpan offline (antre sync).'
        );
      }

      if (paymentMethod === 'Tunai' && order.net_total > 0) {
        setCashCalc({ receiptNo: order.receipt_no, total: order.net_total });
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
    autoOpenDrawer,
    printerState.status,
    syncState.isOnline,
    syncState.apiUrl,
    handleClearCart,
    handleReprint,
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

        await syncEngine.enqueueOrder(refundOrder);
        setRefundTarget(null);
        playTone('success');

        const shouldKick = payload.paymentMethod === 'Tunai' && autoOpenDrawer;
        if (printerState.status === 'connected') {
          if (autoPrint) {
            try {
              const ms = await printOrderReceipt(refundOrder, { openDrawer: shouldKick });
              showToast(
                shouldKick
                  ? `Retur dicatat (-${formatRupiah(payload.refundAmount)}), laci dibuka & tercetak (${ms} ms)`
                  : `Retur dicatat (-${formatRupiah(payload.refundAmount)}) & tercetak (${ms} ms)`
              );
            } catch {
              showToast(
                `Retur dicatat (-${formatRupiah(payload.refundAmount)}), cetak gagal.`,
                'error'
              );
            }
          } else if (shouldKick) {
            try {
              await openCashDrawer();
              showToast(`Retur dicatat (-${formatRupiah(payload.refundAmount)}) & laci dibuka`);
            } catch {
              showToast(
                `Retur dicatat (-${formatRupiah(payload.refundAmount)}), gagal buka laci.`,
                'error'
              );
            }
          } else {
            showToast(`Retur dicatat (-${formatRupiah(payload.refundAmount)})`);
          }
        } else {
          showToast(`Retur dicatat (-${formatRupiah(payload.refundAmount)})`);
        }
      } catch (err) {
        playTone('error');
        showToast(err instanceof Error ? err.message : 'Gagal mencatat retur.', 'error');
      } finally {
        setIsSubmittingRefund(false);
      }
    },
    [isSubmittingRefund, autoOpenDrawer, autoPrint, printerState.status, showToast]
  );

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

  const handleRefreshOrders = useCallback(async () => {
    try {
      const res = await syncEngine.fetchOrders();
      showToast(
        res.source === 'live'
          ? `Pesanan dimuat (${res.count})`
          : 'Menampilkan cache pesanan lokal'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat pesanan', 'error');
    }
  }, [showToast]);

  const handleSyncStock = useCallback(async () => {
    setIsSyncingMenu(true);
    try {
      const [menuRes] = await Promise.all([
        syncEngine.fetchMenu(),
        syncEngine.fetchOrders().catch(() => null),
      ]);
      setProducts(menuRes.products);
      showToast(
        menuRes.source === 'live'
          ? `Stok sinkron (${menuRes.products.length} produk)`
          : 'Menampilkan cache stok lokal',
        menuRes.source === 'live' ? 'info' : 'error'
      );
    } finally {
      setIsSyncingMenu(false);
    }
  }, [showToast]);

  const handleTabChange = useCallback((tab: ActiveTab) => {
    setActiveTab(tab);
    if ((tab === 'pesanan' || tab === 'stok') && syncEngine.getApiUrl()) {
      void syncEngine.fetchOrders().catch(() => {});
    }
  }, []);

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
        queueLength={syncState.queue.length}
        hasApiUrl={Boolean(syncState.apiUrl)}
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
            {/* Quiet Category Bar with muted 8px dots */}
            <div className="shrink-0 px-4 py-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar bg-[#F5F5F2] border-b border-[rgba(17,24,23,0.08)]">
              <button
                type="button"
                onClick={() => setActiveCategory('ALL')}
                className={`tactile h-10 px-3.5 rounded-lg text-[13.5px] font-medium shrink-0 border flex items-center gap-2 ${
                  activeCategory === 'ALL'
                    ? 'bg-[#0A3D4A] text-white border-[#0A3D4A]'
                    : 'bg-white text-[#141A19] border-[rgba(17,24,23,0.08)] hover:border-[rgba(17,24,23,0.16)]'
                }`}
              >
                <span>Semua</span>
                <span
                  className={`font-mono num text-[11px] ${
                    activeCategory === 'ALL' ? 'text-white/75' : 'text-[#889390]'
                  }`}
                >
                  {products.length}
                </span>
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
                    className={`tactile h-10 px-3.5 rounded-lg text-[13.5px] font-medium shrink-0 border flex items-center gap-2 ${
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
                        active ? 'text-white/75' : 'text-[#889390]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Product Grid */}
            <div className="flex-1 min-h-0 scroll-pane p-3.5 sm:p-4 pb-24 md:pb-4">
              {filteredProducts.length === 0 ? (
                <div className="h-40 flex items-center justify-center text-[#889390] text-[14px]">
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
          productNameBySku={productNameBySku}
          searchQuery={searchQuery}
          isLoadingOrders={syncState.isLoadingOrders}
          isPrinterConnected={printerState.status === 'connected'}
          onRefreshOrders={() => void handleRefreshOrders()}
          onReprint={(order) => void handleReprint(order)}
          onRequestRefund={(order) => setRefundTarget(order)}
          onConnectPrinter={() => void handleConnectPrinter(false)}
          onViewPhoto={(url) => setPhotoViewerUrl(url)}
        />
      ) : (
        <InventoryView
          entries={stockEntries}
          searchQuery={searchQuery}
          isSyncing={isSyncingMenu || syncState.isLoadingOrders}
          onSyncAll={() => void handleSyncStock()}
        />
      )}

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        apiUrl={syncState.apiUrl}
        onSaveApiUrl={(url) => {
          void syncEngine
            .setApiUrl(url)
            .then(() => {
              showToast('URL Apps Script disimpan');
              void handleSyncMenu();
            })
            .catch((err) => {
              showToast(err instanceof Error ? err.message : 'URL tidak valid', 'error');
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

      <RefundModal
        order={refundTarget}
        remainingTotal={(() => {
          if (!refundTarget) return 0;
          const key =
            (refundTarget.ref_order && getRefundTargetKey(refundTarget.ref_order)) ||
            getRefundTargetKey(refundTarget.receipt_no);
          const already = key ? refundSummary.get(key)?.refundedAmount || 0 : 0;
          return Math.max(0, refundTarget.net_total - already);
        })()}
        refundedQtyByKey={(() => {
          if (!refundTarget) return undefined;
          const key =
            (refundTarget.ref_order && getRefundTargetKey(refundTarget.ref_order)) ||
            getRefundTargetKey(refundTarget.receipt_no);
          return key ? refundSummary.get(key)?.refundedQtyByKey : undefined;
        })()}
        productNameBySku={productNameBySku}
        productPriceBySku={productPriceBySku}
        isSubmitting={isSubmittingRefund}
        onClose={() => setRefundTarget(null)}
        onConfirm={(payload) => void handleSubmitRefund(payload)}
      />

      {/* QRIS Display Modal */}
      {isQrisModalOpen && qrisImage && (
        <div
          className="fixed inset-0 z-50 bg-[#141A19]/50 flex items-center justify-center p-4"
          onClick={() => setIsQrisModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="QRIS Plastikaa"
            className="bg-white rounded-2xl border border-[rgba(17,24,23,0.08)] p-4 max-w-sm w-full flex flex-col items-center gap-3 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between">
              <span className="font-semibold text-[15px] text-[#141A19]">QRIS Plastikaa</span>
              <button
                type="button"
                aria-label="Tutup QRIS"
                onClick={() => setIsQrisModalOpen(false)}
                className="tactile w-8 h-8 rounded-lg flex items-center justify-center text-[#525E5C] hover:bg-[#ECECE7]"
              >
                <X strokeWidth={1.6} className="w-4 h-4" />
              </button>
            </div>
            <img src={qrisImage} alt="QRIS Plastikaa" className="w-full rounded-xl object-contain" />
            <div className="num text-[22px] font-semibold tracking-[-0.02em] text-[#141A19]">
              {formatRupiah(netTotal)}
            </div>
          </div>
        </div>
      )}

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
