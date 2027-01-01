import { Product, QueuedOrder, SalesHistoryItem } from '../types';

const DB_NAME = 'plastikaa_pos_db';
const DB_VERSION = 1;
const STORE_QUEUE = 'order_queue';
const STORE_HISTORY = 'sales_history';
const STORE_CONFIG = 'config';

const LS_QUEUE_KEY = 'PLASTIKAA_QUEUE_LS_V1';
const LS_HISTORY_KEY = 'PLASTIKAA_HISTORY_LS_V1';
const LS_CONFIG_KEY = 'PLASTIKAA_CONFIG_LS_V1';
const MENU_CACHE_KEY = 'PLASTIKAA_MENU_CACHE_V1';

let dbPromise: Promise<IDBDatabase> | null = null;
let activeDb: IDBDatabase | null = null;

function resetDB(): void {
  if (activeDb) {
    try {
      activeDb.close();
    } catch {
      // ignore
    }
    activeDb = null;
  }
  dbPromise = null;
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      resetDB();
    }
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => resetDB());
}

function openDB(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB tidak tersedia.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      dbPromise = null;
      reject(err);
      return;
    }

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'order_id' });
      }
      if (!db.objectStoreNames.contains(STORE_HISTORY)) {
        db.createObjectStore(STORE_HISTORY, { keyPath: 'order_id' });
      }
      if (!db.objectStoreNames.contains(STORE_CONFIG)) {
        db.createObjectStore(STORE_CONFIG, { keyPath: 'key' });
      }
    };

    req.onsuccess = () => {
      const db = req.result;
      activeDb = db;
      db.onclose = () => {
        if (activeDb === db) resetDB();
      };
      db.onversionchange = () => {
        if (activeDb === db) resetDB();
      };
      resolve(db);
    };

    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Gagal membuka IndexedDB.'));
    };

    req.onblocked = () => {
      dbPromise = null;
      reject(new Error('IndexedDB terblokir oleh tab lain.'));
    };
  });

  return dbPromise;
}

function runTxOnce<T>(
  db: IDBDatabase,
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(storeName, mode);
    } catch (err) {
      reject(err);
      return;
    }
    tx.onerror = () => reject(tx.error || new Error('Transaksi IndexedDB gagal.'));
    tx.onabort = () => reject(tx.error || new Error('Transaksi IndexedDB dibatalkan.'));
    try {
      const store = tx.objectStore(storeName);
      const req = fn(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Operasi IndexedDB gagal.'));
    } catch (err) {
      reject(err);
    }
  });
}

async function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  try {
    const db = await openDB();
    return await runTxOnce(db, storeName, mode, fn);
  } catch {
    // iOS/iPadOS WKWebView (Bluefy) often closes IDB connections after backgrounding.
    // Reopen once and retry before falling back to localStorage.
    resetDB();
    const freshDb = await openDB();
    return await runTxOnce(freshDb, storeName, mode, fn);
  }
}

function lsRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function lsWrite(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function lsSaveHistory(item: SalesHistoryItem): void {
  const list = lsRead<SalesHistoryItem[]>(LS_HISTORY_KEY, []);
  const next = [item, ...list.filter((h) => h.order_id !== item.order_id)].slice(0, 200);
  if (lsWrite(LS_HISTORY_KEY, next)) return;
  // Quota fallback: strip base64 photos from older entries so checkout never throws.
  const trimmed = next.map((h, idx) =>
    idx === 0 ? h : { ...h, photo_base64: undefined }
  );
  if (lsWrite(LS_HISTORY_KEY, trimmed)) return;
  const noPhotos = trimmed.map((h) => ({ ...h, photo_base64: undefined }));
  lsWrite(LS_HISTORY_KEY, noPhotos);
}

function lsSaveQueue(order: QueuedOrder): boolean {
  const list = lsRead<QueuedOrder[]>(LS_QUEUE_KEY, []);
  const next = [...list.filter((q) => q.order_id !== order.order_id), order];
  if (lsWrite(LS_QUEUE_KEY, next)) return true;
  // Avoid dropping the order text if base64 photo exceeds localStorage quota.
  if (order.photo_base64) {
    return lsWrite(LS_QUEUE_KEY, [
      ...list.filter((q) => q.order_id !== order.order_id),
      { ...order, photo_base64: '', photo_mime: '' },
    ]);
  }
  return false;
}

function lsRemoveQueue(orderId: string): void {
  const list = lsRead<QueuedOrder[]>(LS_QUEUE_KEY, []);
  const next = list.filter((q) => q.order_id !== orderId);
  lsWrite(LS_QUEUE_KEY, next);
}

function lsRemoveHistory(orderId: string): void {
  const list = lsRead<SalesHistoryItem[]>(LS_HISTORY_KEY, []);
  const next = list.filter((h) => h.order_id !== orderId);
  if (next.length !== list.length) {
    lsWrite(LS_HISTORY_KEY, next);
  }
}

export async function saveQueuedOrder(order: QueuedOrder): Promise<void> {
  try {
    await runTx(STORE_QUEUE, 'readwrite', (s) => s.put(order));
  } catch {
    if (!lsSaveQueue(order)) {
      throw new Error('Penyimpanan penuh. Tidak dapat menyimpan pesanan offline.');
    }
    return;
  }
  lsRemoveQueue(order.order_id);
}

export async function removeQueuedOrder(orderId: string): Promise<void> {
  lsRemoveQueue(orderId);
  try {
    await runTx(STORE_QUEUE, 'readwrite', (s) => s.delete(orderId));
  } catch {
    // ignore if IDB is unavailable
  }
}

export async function getAllQueuedOrders(): Promise<QueuedOrder[]> {
  let idbRows: QueuedOrder[] = [];
  try {
    idbRows = (await runTx<QueuedOrder[]>(STORE_QUEUE, 'readonly', (s) => s.getAll())) || [];
  } catch {
    idbRows = [];
  }
  const lsRows = lsRead<QueuedOrder[]>(LS_QUEUE_KEY, []);
  const merged = new Map<string, QueuedOrder>();
  for (const r of lsRows) merged.set(r.order_id, r);
  for (const r of idbRows) merged.set(r.order_id, r);
  return Array.from(merged.values()).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

export async function saveHistoryItem(item: SalesHistoryItem): Promise<void> {
  try {
    await runTx(STORE_HISTORY, 'readwrite', (s) => s.put(item));
  } catch {
    lsSaveHistory(item);
    return;
  }
  // Keep lightweight copy synced in localStorage fallback only if already present
  const lsRows = lsRead<SalesHistoryItem[]>(LS_HISTORY_KEY, []);
  if (lsRows.some((h) => h.order_id === item.order_id)) {
    lsSaveHistory(item);
  }
}

export async function removeHistoryItem(orderId: string): Promise<void> {
  lsRemoveHistory(orderId);
  try {
    await runTx(STORE_HISTORY, 'readwrite', (s) => s.delete(orderId));
  } catch {
    // ignore if IDB is unavailable
  }
}

export async function pruneSyncedHistory(keepDays = 7): Promise<void> {
  const cutoffDate = new Date(Date.now() - keepDays * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const cutoff = `${cutoffDate.getFullYear()}-${pad(cutoffDate.getMonth() + 1)}-${pad(cutoffDate.getDate())} 00:00:00`;

  // Prune localStorage fallback
  const lsRows = lsRead<SalesHistoryItem[]>(LS_HISTORY_KEY, []);
  const keptLs = lsRows
    .filter((h) => h.is_local_pending || String(h.timestamp || '') >= cutoff)
    .map((h) => (!h.is_local_pending && h.photo_base64 ? { ...h, photo_base64: undefined } : h));
  if (keptLs.length !== lsRows.length || lsRows.some((h) => !h.is_local_pending && h.photo_base64)) {
    lsWrite(LS_HISTORY_KEY, keptLs);
  }

  // Prune IndexedDB synced history + strip synced base64 photos
  try {
    const rows = (await runTx<SalesHistoryItem[]>(STORE_HISTORY, 'readonly', (s) => s.getAll())) || [];
    for (const row of rows) {
      if (row.is_local_pending) continue;
      if (String(row.timestamp || '') < cutoff) {
        await runTx(STORE_HISTORY, 'readwrite', (s) => s.delete(row.order_id));
      } else if (row.photo_base64) {
        await runTx(STORE_HISTORY, 'readwrite', (s) =>
          s.put({ ...row, photo_base64: undefined })
        );
      }
    }
  } catch {
    // ignore IDB errors during background pruning
  }
}

export async function getAllHistory(): Promise<SalesHistoryItem[]> {
  let idbRows: SalesHistoryItem[] = [];
  try {
    idbRows = (await runTx<SalesHistoryItem[]>(STORE_HISTORY, 'readonly', (s) => s.getAll())) || [];
  } catch {
    idbRows = [];
  }
  const lsRows = lsRead<SalesHistoryItem[]>(LS_HISTORY_KEY, []);
  const merged = new Map<string, SalesHistoryItem>();
  for (const r of lsRows) merged.set(r.order_id, r);
  for (const r of idbRows) merged.set(r.order_id, r);
  return Array.from(merged.values()).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export async function setConfigValue<T>(key: string, value: T): Promise<void> {
  try {
    await runTx(STORE_CONFIG, 'readwrite', (s) => s.put({ key, value }));
  } catch {
    const cfg = lsRead<Record<string, unknown>>(LS_CONFIG_KEY, {});
    cfg[key] = value;
    lsWrite(LS_CONFIG_KEY, cfg);
  }
}

export async function getConfigValue<T>(key: string): Promise<T | null> {
  try {
    const row = await runTx<{ key: string; value: T } | undefined>(STORE_CONFIG, 'readonly', (s) =>
      s.get(key)
    );
    if (row) return row.value;
  } catch {
    // fall through to localStorage
  }
  const cfg = lsRead<Record<string, unknown>>(LS_CONFIG_KEY, {});
  return key in cfg ? (cfg[key] as T) : null;
}

export function readMenuCache(): Product[] | null {
  try {
    const raw = localStorage.getItem(MENU_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function writeMenuCache(products: Product[]): void {
  try {
    localStorage.setItem(MENU_CACHE_KEY, JSON.stringify(products));
  } catch {
    // ignore storage quota errors
  }
}
