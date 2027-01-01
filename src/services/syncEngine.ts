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
const TIMEOUT_FAST_MS = 10000;
const TIMEOUT_PHOTO_MS = 25000;

export interface SyncState {
  queue: QueuedOrder[];
  history: SalesHistoryItem[];
  isSyncing: boolean;
  hasError: boolean;
  apiUrl: string;
  isOnline: boolean;
  lastError: string;
}

type Listener = (state: SyncState) => void;

class SyncEngine {
  private queue: QueuedOrder[] = [];
  private history: SalesHistoryItem[] = [];
  private isSyncing = false;
  private hasError = false;
  private lastError = '';
  private apiUrl = DEFAULT_API_URL;
  private isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private listeners = new Set<Listener>();
  private retryAttempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        this.apiUrl = localStorage.getItem(API_URL_KEY) || DEFAULT_API_URL;
      } catch {
        this.apiUrl = DEFAULT_API_URL;
      }
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
    }
    void this.init();
  }

  private async init() {
    try {
      const [queue, history, savedUrl] = await Promise.all([
        getAllQueuedOrders(),
        getAllHistory(),
        getConfigValue<string>('apiUrl'),
      ]);
      this.queue = queue;
      this.history = history;
      if (savedUrl) {
        this.apiUrl = savedUrl;
        try {
          localStorage.setItem(API_URL_KEY, savedUrl);
        } catch {
          // ignore
        }
      }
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

  private emit() {
    const snap: SyncState = {
      queue: this.queue,
      history: this.history,
      isSyncing: this.isSyncing,
      hasError: this.hasError,
      apiUrl: this.apiUrl,
      isOnline: this.isOnline,
      lastError: this.lastError,
    };
    this.listeners.forEach((cb) => cb(snap));
  }

  subscribe(cb: Listener): () => void {
    this.listeners.add(cb);
    cb({
      queue: this.queue,
      history: this.history,
      isSyncing: this.isSyncing,
      hasError: this.hasError,
      apiUrl: this.apiUrl,
      isOnline: this.isOnline,
      lastError: this.lastError,
    });
    return () => this.listeners.delete(cb);
  }

  getApiUrl(): string {
    return this.apiUrl;
  }

  async setApiUrl(url: string): Promise<void> {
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
      discount_total: order.discount_total,
      gross_total: order.gross_total,
      net_total: order.net_total,
      items_count: order.items.reduce((sum, i) => sum + i.qty, 0),
      items: order.items,
      photo_base64: order.photo_base64 || undefined,
      is_local_pending: true,
    };

    this.queue = [...this.queue, order];
    this.history = [historyItem, ...this.history.filter((h) => h.order_id !== order.order_id)];
    this.emit();

    await Promise.all([saveQueuedOrder(order), saveHistoryItem(historyItem)]);

    if (this.isOnline && this.apiUrl) {
      void this.flushQueue();
    }
    return historyItem;
  }

  async flushQueue(): Promise<void> {
    if (this.isSyncing || !this.apiUrl || !this.isOnline || this.queue.length === 0) return;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    this.isSyncing = true;
    this.hasError = false;
    this.lastError = '';
    this.emit();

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

          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as {
            status?: string;
            message?: string;
            ref_order?: string;
            photo_url?: string;
          };
          if (data.status !== 'ok') {
            throw new Error(data.message || 'Gagal menyimpan pesanan.');
          }

          await removeQueuedOrder(order.order_id);
          this.queue = this.queue.filter((q) => q.order_id !== order.order_id);

          const updated = this.history.find((h) => h.order_id === order.order_id);
          if (updated) {
            const next: SalesHistoryItem = {
              ...updated,
              is_local_pending: false,
              ref_order: data.ref_order || updated.ref_order,
              photo_url: data.photo_url || updated.photo_url,
            };
            this.history = this.history.map((h) => (h.order_id === order.order_id ? next : h));
            await saveHistoryItem(next);
          }
          this.emit();
        } catch (err) {
          clearTimeout(timer);
          throw err;
        }
      }
      this.retryAttempt = 0;
    } catch (err) {
      this.hasError = true;
      this.lastError = err instanceof Error ? err.message : String(err);
      this.retryAttempt += 1;
      const delay = Math.min(60000, 3000 * Math.pow(2, this.retryAttempt - 1));
      this.retryTimer = setTimeout(() => {
        if (this.isOnline && this.apiUrl && this.queue.length > 0) {
          void this.flushQueue();
        }
      }, delay);
    } finally {
      this.isSyncing = false;
      this.emit();
    }
  }

  getInitialProducts(): Product[] {
    return readMenuCache() || DEFAULT_PRODUCTS;
  }

  async fetchMenu(): Promise<{ products: Product[]; source: 'live' | 'cache' | 'bundled' }> {
    if (!this.apiUrl || !this.isOnline) {
      const cached = readMenuCache();
      return { products: cached || DEFAULT_PRODUCTS, source: cached ? 'cache' : 'bundled' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(`${this.apiUrl}?action=getProducts&t=${Date.now()}`, {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { status?: string; products?: Product[] };
      if (data.status === 'ok' && Array.isArray(data.products) && data.products.length > 0) {
        writeMenuCache(data.products);
        return { products: data.products, source: 'live' };
      }
      throw new Error('Respons menu kosong.');
    } catch {
      clearTimeout(timer);
      const cached = readMenuCache();
      return { products: cached || DEFAULT_PRODUCTS, source: cached ? 'cache' : 'bundled' };
    }
  }

  dispose() {
    if (this.periodicTimer) clearInterval(this.periodicTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('offline', this.handleOffline);
  }
}

export const syncEngine = new SyncEngine();
