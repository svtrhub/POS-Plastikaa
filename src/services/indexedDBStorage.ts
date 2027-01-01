import { Product, QueuedOrder, SalesHistoryItem } from '../types';

const DB_NAME = 'plastikaa_pos_db';
const DB_VERSION = 1;
const STORE_QUEUE = 'order_queue';
const STORE_HISTORY = 'sales_history';
const STORE_CONFIG = 'config';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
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
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveQueuedOrder(order: QueuedOrder): Promise<void> {
  await runTx(STORE_QUEUE, 'readwrite', (s) => s.put(order));
}

export async function removeQueuedOrder(orderId: string): Promise<void> {
  await runTx(STORE_QUEUE, 'readwrite', (s) => s.delete(orderId));
}

export async function getAllQueuedOrders(): Promise<QueuedOrder[]> {
  const rows = await runTx<QueuedOrder[]>(STORE_QUEUE, 'readonly', (s) => s.getAll());
  return (rows || []).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

export async function saveHistoryItem(item: SalesHistoryItem): Promise<void> {
  await runTx(STORE_HISTORY, 'readwrite', (s) => s.put(item));
}

export async function getAllHistory(): Promise<SalesHistoryItem[]> {
  const rows = await runTx<SalesHistoryItem[]>(STORE_HISTORY, 'readonly', (s) => s.getAll());
  return (rows || []).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export async function setConfigValue<T>(key: string, value: T): Promise<void> {
  await runTx(STORE_CONFIG, 'readwrite', (s) => s.put({ key, value }));
}

export async function getConfigValue<T>(key: string): Promise<T | null> {
  const row = await runTx<{ key: string; value: T } | undefined>(STORE_CONFIG, 'readonly', (s) =>
    s.get(key)
  );
  return row ? row.value : null;
}

const MENU_CACHE_KEY = 'PLASTIKAA_MENU_CACHE_V1';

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
