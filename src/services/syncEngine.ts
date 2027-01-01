import { MIN_API_VERSION } from '../constants';
import { DEFAULT_PRODUCTS } from '../data/defaultProducts';
import { mergeOrders, skuKey } from '../domain/orders';
import { Product, QueuedOrder, SalesHistoryItem } from '../types';
import {
  getAllHistory,
  getAllQueuedOrders,
  pruneSyncedHistory,
  readMenuCache,
  removeHistoryItem,
  removeQueuedOrder,
  saveHistoryItem,
  saveQueuedOrder,
  writeMenuCache,
} from './indexedDBStorage';

export const DEFAULT_API_URL =
  'https://script.google.com/macros/s/AKfycbyu_AYeIlNfOPPSVUtfGP5jiNko2LW3ymNUnOCtWuIzHbzwVSIoXCawiymvlq_3j0msxw/exec';
const API_URL_KEY = 'PLASTIKAA_API_URL';
const REMOTE_ORDERS_CACHE_KEY = 'PLASTIKAA_REMOTE_ORDERS_V1';
const TIMEOUT_FAST_MS = 10000;
const TIMEOUT_PHOTO_MS = 25000;
const DEFAULT_ORDERS_DAYS = 30;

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
  ordersDays: number;
  ordersHasMore: boolean;
  menuWarnings: string[];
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

async function fetchJson<T>(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    const data = (await res.json()) as T;
    return { ok: true, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function normalizeProducts(raw: unknown[]): Product[] {
  const out: Product[] = [];
  const skuCounts = new Map<string, number>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<Product>;
    const key = skuKey(p.sku);
    if (key) skuCounts.set(key, (skuCounts.get(key) || 0) + 1);
  }

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<Product> & { sold?: number; lastOpnameDate?: string };
    const name = String(p.name || '').trim();
    const price = Math.round(Number(p.price || 0));
    if (!name || price <= 0) continue;

    const sku = String(p.sku || '').trim();
    const key = skuKey(sku);
    const id = key && skuCounts.get(key) === 1 ? key : String(p.id || name);
    const serverSold =
      typeof p.sold === 'number' && !isNaN(p.sold) ? Math.max(0, Math.round(p.sold)) : undefined;

    out.push({
      id,
      sku,
      name,
      price,
      stock:
        typeof p.stock === 'number' && !isNaN(p.stock)
          ? Math.max(0, Math.round(p.stock))
          : 0,
      trackInventory: typeof p.trackInventory === 'boolean' ? p.trackInventory : true,
      category: String(p.category || 'Lainnya'),
      unit: String(p.unit || 'Pack'),
      serverSold,
      lastOpnameDate: p.lastOpnameDate ? String(p.lastOpnameDate) : undefined,
    });
  }
  return out;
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
  private ordersDays = DEFAULT_ORDERS_DAYS;
  private ordersHasMore = false;
  private menuWarnings: string[] = [];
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
      if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
        void navigator.storage.persist().catch(() => {});
      }
    }
    void this.init();
  }

  private async init() {
    try {
      const [queue, localHistory] = await Promise.all([
        getAllQueuedOrders(),
        getAllHistory(),
      ]);
      this.queue = queue;
      this.localHistory = localHistory;
      this.syncErrorStateFromQueue();
      this.recomputeHistory();
      this.emit();

      void pruneSyncedHistory(7);

      if (this.hasAutoRetryableQueue() && this.isOnline) {
        void this.flushQueue();
      }
      this.periodicTimer = setInterval(() => {
        if (this.hasAutoRetryableQueue() && this.isOnline && !this.isSyncing) {
          void this.flushQueue();
        }
      }, 30000);
    } catch {
      this.emit();
    }
  }

  private hasAutoRetryableQueue(): boolean {
    return this.queue.some((q) => !q.is_permanent_error);
  }

  private syncErrorStateFromQueue(): void {
    const failed = this.queue.find((q) => q.is_permanent_error || q.last_error);
    if (failed) {
      this.hasError = true;
      this.lastError = failed.last_error || this.lastError || 'Gagal sinkronisasi pesanan.';
    } else if (!this.isSyncing && this.queue.length === 0) {
      this.hasError = false;
      this.lastError = '';
    }
  }

  private recomputeHistory() {
    this.history = mergeOrders(this.localHistory, this.remoteOrders);
  }

  private handleOnline = () => {
    this.isOnline = true;
    this.retryAttempt = 0;
    this.emit();
    if (this.hasAutoRetryableQueue()) {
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
    if (this.hasAutoRetryableQueue() && this.isOnline) {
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
      ordersDays: this.ordersDays,
      ordersHasMore: this.ordersHasMore,
      menuWarnings: this.menuWarnings,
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

  setApiUrl(url: string): void {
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
    this.emit();
    if (this.hasAutoRetryableQueue() && this.isOnline) {
      void this.flushQueue();
    }
  }

  async enqueueOrder(order: QueuedOrder): Promise<SalesHistoryItem> {
    const historyItem: SalesHistoryItem = {
      order_id: order.order_id,
      receipt_no: order.receipt_no,
      ref_order: order.ref_order,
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

    // Persist to durable storage FIRST so checkout throws if both IDB and LS are full
    await saveQueuedOrder(order);
    await saveHistoryItem(historyItem).catch(() => {});

    this.queue = [...this.queue, order];
    this.localHistory = [
      historyItem,
      ...this.localHistory.filter((h) => h.order_id !== order.order_id),
    ];
    this.recomputeHistory();
    this.emit();

    if (this.isOnline) {
      if (this.isSyncing) {
        this.pendingResync = true;
      } else {
        void this.flushQueue();
      }
    }
    return historyItem;
  }

  private async markQueuedOrderError(
    order: QueuedOrder,
    msg: string,
    permanent: boolean
  ): Promise<void> {
    const updatedOrder: QueuedOrder = {
      ...order,
      last_error: msg,
      attempts: (order.attempts || 0) + 1,
      is_permanent_error: permanent,
    };
    this.queue = this.queue.map((q) => (q.order_id === order.order_id ? updatedOrder : q));
    await saveQueuedOrder(updatedOrder).catch(() => {});

    const hist = this.localHistory.find((h) => h.order_id === order.order_id);
    if (hist) {
      const updatedHist: SalesHistoryItem = {
        ...hist,
        last_error: msg,
        is_permanent_error: permanent,
      };
      this.localHistory = this.localHistory.map((h) =>
        h.order_id === order.order_id ? updatedHist : h
      );
      await saveHistoryItem(updatedHist).catch(() => {});
    }
    this.recomputeHistory();
  }

  async retryOrder(orderId: string): Promise<void> {
    const target = this.queue.find((q) => q.order_id === orderId);
    if (!target) return;
    const cleared: QueuedOrder = {
      ...target,
      is_permanent_error: false,
      last_error: undefined,
    };
    this.queue = this.queue.map((q) => (q.order_id === orderId ? cleared : q));
    await saveQueuedOrder(cleared).catch(() => {});
    const hist = this.localHistory.find((h) => h.order_id === orderId);
    if (hist) {
      const clearedHist: SalesHistoryItem = {
        ...hist,
        is_permanent_error: false,
        last_error: undefined,
      };
      this.localHistory = this.localHistory.map((h) => (h.order_id === orderId ? clearedHist : h));
      await saveHistoryItem(clearedHist).catch(() => {});
    }
    this.recomputeHistory();
    this.syncErrorStateFromQueue();
    this.emit();
    await this.flushQueue();
  }

  async retryOrderWithoutPhoto(orderId: string): Promise<void> {
    const target = this.queue.find((q) => q.order_id === orderId);
    if (!target) return;
    const cleared: QueuedOrder = {
      ...target,
      photo_base64: '',
      photo_mime: '',
      is_permanent_error: false,
      last_error: undefined,
    };
    this.queue = this.queue.map((q) => (q.order_id === orderId ? cleared : q));
    await saveQueuedOrder(cleared).catch(() => {});
    const hist = this.localHistory.find((h) => h.order_id === orderId);
    if (hist) {
      const clearedHist: SalesHistoryItem = {
        ...hist,
        photo_base64: undefined,
        is_permanent_error: false,
        last_error: undefined,
      };
      this.localHistory = this.localHistory.map((h) => (h.order_id === orderId ? clearedHist : h));
      await saveHistoryItem(clearedHist).catch(() => {});
    }
    this.recomputeHistory();
    this.syncErrorStateFromQueue();
    this.emit();
    await this.flushQueue();
  }

  async discardQueuedOrder(orderId: string): Promise<void> {
    await Promise.all([removeQueuedOrder(orderId), removeHistoryItem(orderId)]);
    this.queue = this.queue.filter((q) => q.order_id !== orderId);
    this.localHistory = this.localHistory.filter((h) => h.order_id !== orderId);
    this.recomputeHistory();
    this.syncErrorStateFromQueue();
    this.emit();
  }

  async flushQueue(): Promise<void> {
    if (!this.isOnline || this.queue.length === 0) return;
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
    let syncedAny = false;

    try {
      const pending = [...this.queue].filter((q) => !q.is_permanent_error);
      for (const order of pending) {
        const timeoutMs = order.photo_base64 ? TIMEOUT_PHOTO_MS : TIMEOUT_FAST_MS;

        try {
          const res = await fetchJson<{
            status?: string;
            message?: string;
            retryable?: boolean;
            ref_order?: string;
            photo_url?: string;
          }>(
            this.apiUrl,
            {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify(order),
            },
            timeoutMs
          );

          if (!res.ok || !res.data) {
            const msg = `HTTP ${res.status}`;
            if (res.status >= 400 && res.status < 500) {
              sawPermanentError = true;
              lastErrMsg = msg;
              await this.markQueuedOrderError(order, msg, true);
              continue;
            }
            throw new Error(msg);
          }

          const data = res.data;
          if (data.status !== 'ok') {
            const msg = data.message || 'Gagal menyimpan pesanan.';
            if (data.retryable) {
              await this.markQueuedOrderError(order, msg, false);
              throw new Error(msg);
            }
            sawPermanentError = true;
            lastErrMsg = msg;
            await this.markQueuedOrderError(order, msg, true);
            continue;
          }

          await removeQueuedOrder(order.order_id);
          this.queue = this.queue.filter((q) => q.order_id !== order.order_id);
          syncedAny = true;

          const updated = this.localHistory.find((h) => h.order_id === order.order_id);
          if (updated) {
            const next: SalesHistoryItem = {
              ...updated,
              is_local_pending: false,
              last_error: undefined,
              is_permanent_error: undefined,
              // Drop bulky base64 photo once Drive URL (or sync completion) is confirmed
              photo_base64: data.photo_url ? undefined : updated.photo_base64,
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
          sawRetryableError = true;
          lastErrMsg = err instanceof Error ? err.message : String(err);
          await this.markQueuedOrderError(order, lastErrMsg, false);
          break;
        }
      }

      if (syncedAny) {
        void pruneSyncedHistory(7);
      }

      if (sawRetryableError || sawPermanentError) {
        this.hasError = true;
        this.lastError = lastErrMsg;
      } else {
        this.syncErrorStateFromQueue();
      }

      if (sawRetryableError) {
        this.retryAttempt += 1;
        const delay = Math.min(60000, 3000 * Math.pow(2, this.retryAttempt - 1));
        this.retryTimer = setTimeout(() => {
          if (this.isOnline && this.hasAutoRetryableQueue()) {
            void this.flushQueue();
          }
        }, delay);
      } else if (!sawPermanentError) {
        this.retryAttempt = 0;
      }
    } finally {
      this.isSyncing = false;
      this.emit();
      if (this.pendingResync && this.isOnline && this.hasAutoRetryableQueue()) {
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

  async fetchMenu(): Promise<{
    products: Product[];
    source: 'live' | 'cache' | 'bundled';
    warnings: string[];
    apiOutdated: boolean;
  }> {
    if (!this.isOnline) {
      const cached = readMenuCache();
      return {
        products: cached ? normalizeProducts(cached) : DEFAULT_PRODUCTS,
        source: cached ? 'cache' : 'bundled',
        warnings: this.menuWarnings,
        apiOutdated: false,
      };
    }

    try {
      const res = await fetchJson<{
        status?: string;
        products?: unknown[];
        warnings?: string[];
        api_version?: number;
      }>(`${this.apiUrl}?action=getProducts&t=${Date.now()}`, undefined, 15000);

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (
        res.data?.status === 'ok' &&
        Array.isArray(res.data.products) &&
        res.data.products.length > 0
      ) {
        const normalized = normalizeProducts(res.data.products);
        const warnings = Array.isArray(res.data.warnings) ? [...res.data.warnings] : [];
        const serverVer = Number(res.data.api_version || 0);
        const apiOutdated = serverVer < MIN_API_VERSION;
        if (apiOutdated) {
          warnings.unshift(
            `Code.gs versi lama (v${serverVer}, butuh v${MIN_API_VERSION}). Buka Apps Script → Deploy → Manage deployments → New version.`
          );
        }
        this.menuWarnings = warnings;
        writeMenuCache(normalized);
        this.emit();
        return { products: normalized, source: 'live', warnings, apiOutdated };
      }
      throw new Error('Respons menu kosong.');
    } catch {
      const cached = readMenuCache();
      return {
        products: cached ? normalizeProducts(cached) : DEFAULT_PRODUCTS,
        source: cached ? 'cache' : 'bundled',
        warnings: this.menuWarnings,
        apiOutdated: false,
      };
    }
  }

  async fetchOrders(days = this.ordersDays): Promise<{
    count: number;
    source: 'live' | 'cache';
    hasMore: boolean;
  }> {
    if (!this.isOnline) {
      return { count: this.history.length, source: 'cache', hasMore: this.ordersHasMore };
    }

    this.isLoadingOrders = true;
    this.emit();

    try {
      const res = await fetchJson<{
        status?: string;
        orders?: SalesHistoryItem[];
        hasMore?: boolean;
      }>(`${this.apiUrl}?action=getOrders&days=${days}&t=${Date.now()}`, undefined, 15000);

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (res.data?.status === 'ok' && Array.isArray(res.data.orders)) {
        this.ordersDays = days;
        this.ordersHasMore = Boolean(res.data.hasMore);
        this.remoteOrders = res.data.orders;
        writeRemoteOrdersCache(res.data.orders);
        this.recomputeHistory();
        return { count: this.history.length, source: 'live', hasMore: this.ordersHasMore };
      }
      throw new Error('Respons pesanan tidak dikenali. Perbarui Code.gs ke versi terbaru.');
    } finally {
      this.isLoadingOrders = false;
      this.emit();
    }
  }
}

export const syncEngine = new SyncEngine();
