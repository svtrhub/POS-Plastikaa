import { DEFAULT_PRODUCTS } from '../data/defaultProducts';
import { Product, QueuedOrder, SalesHistoryItem } from '../types';
import {
  getAllHistory,
  getAllQueuedOrders,
  getConfigValue,
  readMenuCache,
  removeQueuedOrder,
  saveHistoryItem,
  saveQueuedOrder,
  setConfigValue,
  writeMenuCache,
} from './indexedDBStorage';

export const DEFAULT_API_URL =
  'https://script.google.com/macros/s/AKfycbyu_AYeIlNfOPPSVUtfGP5jiNko2LW3ymNUnOCtWuIzHbzwVSIoXCawiymvlq_3j0msxw/exec';
const API_URL_KEY = 'PLASTIKAA_API_URL';
const REMOTE_ORDERS_CACHE_KEY = 'PLASTIKAA_REMOTE_ORDERS_V1';
const TIMEOUT_FAST_MS = 10000;
const TIMEOUT_PHOTO_MS = 25000;

export function isAllowedApiUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    return (
      parsed.hostname === 'script.google.com' ||
      parsed.hostname === 'script.googleusercontent.com'
    );
  } catch {
    return false;
  }
}

export interface SyncState {
  queue: QueuedOrder[];
  history: SalesHistoryItem[];
  isSyncing: boolean;
  isLoadingOrders: boolean;
  hasError: boolean;
  apiUrl: string;
  isOnline: boolean;
  lastError: string;
}

type Listener = (state: SyncState) => void;

function readRemoteOrdersCache(): SalesHistoryItem[] {
  try {
    const raw = localStorage.getItem(REMOTE_ORDERS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SalesHistoryItem[]) : [];
  } catch {
    return [];
  }
}

function writeRemoteOrdersCache(orders: SalesHistoryItem[]): void {
  try {
    localStorage.setItem(REMOTE_ORDERS_CACHE_KEY, JSON.stringify(orders.slice(0, 300)));
  } catch {
    // ignore storage quota errors
  }
}

function normalizeProducts(raw: unknown[]): Product[] {
  const fallbackByName = new Map(
    DEFAULT_PRODUCTS.map((p) => [p.name.trim().toLowerCase(), p])
  );
  const out: Product[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<Product>;
    const name = String(p.name || '').trim();
    const price = Math.round(Number(p.price || 0));
    if (!name || price <= 0) continue;
    const fallback = fallbackByName.get(name.toLowerCase());
    out.push({
      id: String(p.id || fallback?.id || name),
      sku: String(p.sku ?? fallback?.sku ?? ''),
      name,
      price,
      stock:
        typeof p.stock === 'number' && !isNaN(p.stock)
          ? Math.max(0, Math.round(p.stock))
          : fallback?.stock ?? 0,
      trackInventory:
        typeof p.trackInventory === 'boolean'
          ? p.trackInventory
          : fallback?.trackInventory ?? true,
      category: String(p.category || fallback?.category || 'Lainnya'),
      unit: String(p.unit || fallback?.unit || 'Pack'),
    });
  }
  return out;
}

function mergeOrders(
  localHistory: SalesHistoryItem[],
  remoteOrders: SalesHistoryItem[]
): SalesHistoryItem[] {
  const byId = new Map<string, SalesHistoryItem>();
  const receiptCounts = new Map<string, number>();

  for (const r of remoteOrders) {
    if (r.receipt_no) {
      receiptCounts.set(r.receipt_no, (receiptCounts.get(r.receipt_no) || 0) + 1);
    }
  }

  const remoteKeyByRef = new Map<string, string>();
  const remoteKeyByUniqueReceipt = new Map<string, string>();

  for (const r of remoteOrders) {
    byId.set(r.order_id, { ...r, source: 'sheet', is_local_pending: false });
    if (r.ref_order) {
      remoteKeyByRef.set(r.ref_order, r.order_id);
    }
    if (r.receipt_no && receiptCounts.get(r.receipt_no) === 1) {
      remoteKeyByUniqueReceipt.set(r.receipt_no, r.order_id);
    }
  }

  for (const l of localHistory) {
    const matchedId =
      (l.ref_order ? remoteKeyByRef.get(l.ref_order) : undefined) ||
      (l.receipt_no ? remoteKeyByUniqueReceipt.get(l.receipt_no) : undefined);

    if (matchedId) {
      const existing = byId.get(matchedId)!;
      byId.set(matchedId, {
        ...existing,
        // Keep local richer details (per-item prices & base64 thumbnail) when available
        items: l.items.some((i) => i.unit_price > 0) ? l.items : existing.items,
        photo_base64: l.photo_base64 || existing.photo_base64,
        photo_url: existing.photo_url || l.photo_url,
        ref_order: existing.ref_order || l.ref_order,
        is_local_pending: false,
      });
    } else {
      byId.set(l.order_id, { ...l, source: l.source || 'local' });
    }
  }

  return Array.from(byId.values()).sort((a, b) =>
    String(b.timestamp || '').localeCompare(String(a.timestamp || ''))
  );
}

class SyncEngine {
  private queue: QueuedOrder[] = [];
  private localHistory: SalesHistoryItem[] = [];
  private remoteOrders: SalesHistoryItem[] = [];
  private history: SalesHistoryItem[] = [];
  private isSyncing = false;
  private isLoadingOrders = false;
  private hasError = false;
  private lastError = '';
  private apiUrl = DEFAULT_API_URL;
  private isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private listeners = new Set<Listener>();
  private retryAttempt = 0;
  private pendingResync = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(API_URL_KEY) || '';
        this.apiUrl = stored && isAllowedApiUrl(stored) ? stored : DEFAULT_API_URL;
      } catch {
        this.apiUrl = DEFAULT_API_URL;
      }
      this.remoteOrders = readRemoteOrdersCache();
      this.history = mergeOrders(this.localHistory, this.remoteOrders);
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.handleVisibilityChange);
      }
    }
    void this.init();
  }

  private async init() {
    try {
      const [queue, localHistory, savedUrl] = await Promise.all([
        getAllQueuedOrders(),
        getAllHistory(),
        getConfigValue<string>('apiUrl'),
      ]);
      this.queue = queue;
      this.localHistory = localHistory;
      if (savedUrl && isAllowedApiUrl(savedUrl)) {
        this.apiUrl = savedUrl;
        try {
          localStorage.setItem(API_URL_KEY, savedUrl);
        } catch {
          // ignore
        }
      }
      this.recomputeHistory();
      this.emit();
      if (this.queue.length > 0 && this.isOnline && this.apiUrl) {
        void this.flushQueue();
      }
      this.periodicTimer = setInterval(() => {
        if (this.queue.length > 0 && this.isOnline && this.apiUrl && !this.isSyncing) {
          void this.flushQueue();
        }
      }, 30000);
    } catch {
      this.emit();
    }
  }

  private recomputeHistory() {
    this.history = mergeOrders(this.localHistory, this.remoteOrders);
  }

  private handleOnline = () => {
    this.isOnline = true;
    this.retryAttempt = 0;
    this.emit();
    if (this.queue.length > 0 && this.apiUrl) {
      void this.flushQueue();
    }
  };

  private handleOffline = () => {
    this.isOnline = false;
    this.emit();
  };

  private handleVisibilityChange = () => {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
    this.isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    this.emit();
    if (this.queue.length > 0 && this.isOnline && this.apiUrl) {
      void this.flushQueue();
    }
  };

  private getSnapshot(): SyncState {
    return {
      queue: this.queue,
      history: this.history,
      isSyncing: this.isSyncing,
      isLoadingOrders: this.isLoadingOrders,
      hasError: this.hasError,
      apiUrl: this.apiUrl,
      isOnline: this.isOnline,
      lastError: this.lastError,
    };
  }

  private emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((cb) => cb(snap));
  }

  subscribe(cb: Listener): () => void {
    this.listeners.add(cb);
    cb(this.getSnapshot());
    return () => this.listeners.delete(cb);
  }

  getApiUrl(): string {
    return this.apiUrl;
  }

  async setApiUrl(url: string): Promise<void> {
    if (!isAllowedApiUrl(url)) {
      throw new Error('URL harus menggunakan HTTPS script.google.com');
    }
    const trimmed = url.trim() || DEFAULT_API_URL;
    this.apiUrl = trimmed;
    this.hasError = false;
    this.lastError = '';
    try {
      localStorage.setItem(API_URL_KEY, trimmed);
    } catch {
      // ignore
    }
    await setConfigValue('apiUrl', trimmed);
    this.emit();
    if (trimmed && this.queue.length > 0 && this.isOnline) {
      void this.flushQueue();
    }
  }

  async enqueueOrder(order: QueuedOrder): Promise<SalesHistoryItem> {
    const historyItem: SalesHistoryItem = {
      order_id: order.order_id,
      receipt_no: order.receipt_no,
      timestamp: order.timestamp,
      payment_method: order.payment_method,
      status: 'Lunas',
      discount_total: order.discount_total,
      gross_total: order.gross_total,
      net_total: order.net_total,
      items_count: order.items.reduce((sum, i) => sum + i.qty, 0),
      items: order.items,
      photo_base64: order.photo_base64 || undefined,
      is_local_pending: true,
      source: 'local',
    };

    this.queue = [...this.queue, order];
    this.localHistory = [
      historyItem,
      ...this.localHistory.filter((h) => h.order_id !== order.order_id),
    ];
    this.recomputeHistory();
    this.emit();

    await Promise.all([saveQueuedOrder(order), saveHistoryItem(historyItem)]);

    if (this.isOnline && this.apiUrl) {
      if (this.isSyncing) {
        this.pendingResync = true;
      } else {
        void this.flushQueue();
      }
    }
    return historyItem;
  }

  async flushQueue(): Promise<void> {
    if (!this.apiUrl || !this.isOnline || this.queue.length === 0) return;
    if (this.isSyncing) {
      this.pendingResync = true;
      return;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    this.isSyncing = true;
    this.pendingResync = false;
    this.hasError = false;
    this.lastError = '';
    this.emit();

    let sawRetryableError = false;
    let sawPermanentError = false;
    let lastErrMsg = '';

    try {
      const pending = [...this.queue];
      for (const order of pending) {
        const timeoutMs = order.photo_base64 ? TIMEOUT_PHOTO_MS : TIMEOUT_FAST_MS;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        try {
          const res = await fetch(this.apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(order),
            signal: controller.signal,
          });
          clearTimeout(timer);

          if (!res.ok) {
            const msg = `HTTP ${res.status}`;
            if (res.status >= 400 && res.status < 500) {
              sawPermanentError = true;
              lastErrMsg = msg;
              continue;
            }
            throw new Error(msg);
          }

          const data = (await res.json()) as {
            status?: string;
            message?: string;
            ref_order?: string;
            photo_url?: string;
          };
          if (data.status !== 'ok') {
            sawPermanentError = true;
            lastErrMsg = data.message || 'Gagal menyimpan pesanan.';
            continue;
          }

          await removeQueuedOrder(order.order_id);
          this.queue = this.queue.filter((q) => q.order_id !== order.order_id);

          const updated = this.localHistory.find((h) => h.order_id === order.order_id);
          if (updated) {
            const next: SalesHistoryItem = {
              ...updated,
              is_local_pending: false,
              ref_order: data.ref_order || updated.ref_order,
              photo_url: data.photo_url || updated.photo_url,
            };
            this.localHistory = this.localHistory.map((h) =>
              h.order_id === order.order_id ? next : h
            );
            await saveHistoryItem(next);
          }
          this.recomputeHistory();
          this.emit();
        } catch (err) {
          clearTimeout(timer);
          sawRetryableError = true;
          lastErrMsg = err instanceof Error ? err.message : String(err);
          break;
        }
      }

      if (sawRetryableError || sawPermanentError) {
        this.hasError = true;
        this.lastError = lastErrMsg;
      }

      if (sawRetryableError) {
        this.retryAttempt += 1;
        const delay = Math.min(60000, 3000 * Math.pow(2, this.retryAttempt - 1));
        this.retryTimer = setTimeout(() => {
          if (this.isOnline && this.apiUrl && this.queue.length > 0) {
            void this.flushQueue();
          }
        }, delay);
      } else if (!sawPermanentError) {
        this.retryAttempt = 0;
      }
    } finally {
      this.isSyncing = false;
      this.emit();
      if (this.pendingResync && this.isOnline && this.apiUrl && this.queue.length > 0) {
        this.pendingResync = false;
        void this.flushQueue();
      }
    }
  }

  getInitialProducts(): Product[] {
    const cached = readMenuCache();
    if (cached && cached.length > 0) return normalizeProducts(cached);
    return DEFAULT_PRODUCTS;
  }

  updateMenuCache(products: Product[]): void {
    writeMenuCache(products);
  }

  async fetchMenu(): Promise<{ products: Product[]; source: 'live' | 'cache' | 'bundled' }> {
    if (!this.apiUrl || !this.isOnline) {
      const cached = readMenuCache();
      return {
        products: cached ? normalizeProducts(cached) : DEFAULT_PRODUCTS,
        source: cached ? 'cache' : 'bundled',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(`${this.apiUrl}?action=getProducts&t=${Date.now()}`, {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { status?: string; products?: unknown[] };
      if (data.status === 'ok' && Array.isArray(data.products) && data.products.length > 0) {
        const normalized = normalizeProducts(data.products);
        writeMenuCache(normalized);
        return { products: normalized, source: 'live' };
      }
      throw new Error('Respons menu kosong.');
    } catch {
      clearTimeout(timer);
      const cached = readMenuCache();
      return {
        products: cached ? normalizeProducts(cached) : DEFAULT_PRODUCTS,
        source: cached ? 'cache' : 'bundled',
      };
    }
  }

  async fetchOrders(): Promise<{ count: number; source: 'live' | 'cache' }> {
    if (!this.apiUrl || !this.isOnline) {
      return { count: this.history.length, source: 'cache' };
    }

    this.isLoadingOrders = true;
    this.emit();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(`${this.apiUrl}?action=getOrders&t=${Date.now()}`, {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        status?: string;
        orders?: SalesHistoryItem[];
      };
      if (data.status === 'ok' && Array.isArray(data.orders)) {
        this.remoteOrders = data.orders;
        writeRemoteOrdersCache(data.orders);
        this.recomputeHistory();
        return { count: this.history.length, source: 'live' };
      }
      throw new Error('Respons pesanan tidak dikenali. Perbarui Code.gs ke versi terbaru.');
    } finally {
      clearTimeout(timer);
      this.isLoadingOrders = false;
      this.emit();
    }
  }

  async restockProduct(
    product: Product,
    addQty: number
  ): Promise<{ previous_stock: number; new_stock: number }> {
    if (!this.apiUrl) {
      throw new Error('URL Apps Script belum diatur.');
    }
    if (!this.isOnline) {
      throw new Error('Restock memerlukan koneksi internet.');
    }
    const cleanQty = Math.round(Number(addQty) || 0);
    if (cleanQty <= 0) {
      throw new Error('Jumlah tambah stok harus lebih dari 0.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(this.apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'restockProduct',
          productId: product.id,
          sku: product.sku,
          name: product.name,
          add_qty: cleanQty,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        status?: string;
        message?: string;
        previous_stock?: number;
        new_stock?: number;
      };
      if (data.status !== 'ok' || typeof data.new_stock !== 'number') {
        throw new Error(
          data.message || 'Gagal restock. Pastikan Code.gs sudah diperbarui ke versi terbaru.'
        );
      }
      return {
        previous_stock:
          typeof data.previous_stock === 'number' ? data.previous_stock : product.stock,
        new_stock: data.new_stock,
      };
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  dispose() {
    if (this.periodicTimer) clearInterval(this.periodicTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('offline', this.handleOffline);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }
}

export const syncEngine = new SyncEngine();
