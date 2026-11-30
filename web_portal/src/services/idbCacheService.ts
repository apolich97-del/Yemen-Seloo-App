import type { CatalogProduct } from '../types/seloo';

const DB_NAME = 'seloo_cache_db';
const DB_VERSION = 1;
const STORE_CATALOG = 'catalog';
const STORE_VARIANTS = 'shein_variants';

const CATALOG_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const VARIANT_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

export interface CachedSheinVariantEntry {
  goodsId: string;
  titleAr?: string;
  imageUrl?: string;
  priceSar: number;
  colors: string[];
  sizes: string[];
  variantPrices?: Record<string, number>;
  productUrl?: string;
  updatedAt: number;
}

interface CatalogSnapshotRecord {
  id: string;
  items: CatalogProduct[];
  updatedAt: number;
}

function openSelooDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CATALOG)) {
          db.createObjectStore(STORE_CATALOG, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_VARIANTS)) {
          db.createObjectStore(STORE_VARIANTS, { keyPath: 'goodsId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCachedCatalogSnapshot(): Promise<CatalogProduct[] | null> {
  const db = await openSelooDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CATALOG, 'readonly');
      const store = tx.objectStore(STORE_CATALOG);
      const req = store.get('main');
      req.onsuccess = () => {
        const rec = req.result as CatalogSnapshotRecord | undefined;
        if (!rec || !Array.isArray(rec.items) || rec.items.length === 0) {
          resolve(null);
          return;
        }
        if (Date.now() - rec.updatedAt > CATALOG_TTL_MS) {
          resolve(rec.items); // Return stale snapshot gracefully for fast offline load
          return;
        }
        resolve(rec.items);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function saveCachedCatalogSnapshot(items: CatalogProduct[]): Promise<void> {
  const db = await openSelooDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CATALOG, 'readwrite');
      const store = tx.objectStore(STORE_CATALOG);
      const payload: CatalogSnapshotRecord = {
        id: 'main',
        items,
        updatedAt: Date.now(),
      };
      store.put(payload);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function getCachedSheinVariant(
  goodsId: string,
): Promise<CachedSheinVariantEntry | null> {
  const cleanId = goodsId.trim();
  if (!cleanId) return null;
  const db = await openSelooDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_VARIANTS, 'readonly');
      const store = tx.objectStore(STORE_VARIANTS);
      const req = store.get(cleanId);
      req.onsuccess = () => {
        const rec = req.result as CachedSheinVariantEntry | undefined;
        if (!rec) {
          resolve(null);
          return;
        }
        if (Date.now() - rec.updatedAt > VARIANT_TTL_MS) {
          resolve(null);
          return;
        }
        resolve(rec);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function saveCachedSheinVariant(
  entry: Omit<CachedSheinVariantEntry, 'updatedAt'>,
): Promise<void> {
  const cleanId = entry.goodsId.trim();
  if (!cleanId) return;
  const db = await openSelooDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_VARIANTS, 'readwrite');
      const store = tx.objectStore(STORE_VARIANTS);
      store.put({
        ...entry,
        goodsId: cleanId,
        updatedAt: Date.now(),
      } satisfies CachedSheinVariantEntry);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function getSelooCacheStats(): Promise<{
  supported: boolean;
  catalogCount: number;
  variantCount: number;
}> {
  const db = await openSelooDb();
  if (!db) return { supported: false, catalogCount: 0, variantCount: 0 };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_CATALOG, STORE_VARIANTS], 'readonly');
      const catReq = tx.objectStore(STORE_CATALOG).get('main');
      const varCountReq = tx.objectStore(STORE_VARIANTS).count();
      let catalogCount = 0;
      let variantCount = 0;
      catReq.onsuccess = () => {
        const rec = catReq.result as CatalogSnapshotRecord | undefined;
        catalogCount = Array.isArray(rec?.items) ? rec.items.length : 0;
      };
      varCountReq.onsuccess = () => {
        variantCount = varCountReq.result || 0;
      };
      tx.oncomplete = () => {
        db.close();
        resolve({ supported: true, catalogCount, variantCount });
      };
      tx.onerror = () => {
        db.close();
        resolve({ supported: true, catalogCount: 0, variantCount: 0 });
      };
    } catch {
      db.close();
      resolve({ supported: false, catalogCount: 0, variantCount: 0 });
    }
  });
}

export async function clearSelooIndexedDbCache(): Promise<void> {
  const db = await openSelooDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_CATALOG, STORE_VARIANTS], 'readwrite');
      tx.objectStore(STORE_CATALOG).clear();
      tx.objectStore(STORE_VARIANTS).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
