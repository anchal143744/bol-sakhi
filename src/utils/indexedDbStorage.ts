import { createInitialProducts, createInitialTransactions } from '../data/initialData';
import { CreditEntry, Product, SpeechLang, Transaction } from '../types/business';
import { roundStockQty } from './inventoryIntegrity';
import {
  CorruptedStorageRecord,
  inspectLegacyLocalStorage,
  LegacyRawSnapshot,
  loadBusinessStorage,
  normalizeStoredCreditEntry,
  normalizeStoredProduct,
  normalizeStoredTransaction,
  StorageLike,
} from './storage';

export const INDEXEDDB_NAME = 'bol_sakhi_db';
export const INDEXEDDB_VERSION = 1;

export const IDB_STORES = {
  products: 'products',
  transactions: 'transactions',
  creditEntries: 'creditEntries',
  meta: 'meta',
} as const;

export const META_KEYS = {
  settings: 'shop_settings',
  migrationV1: 'migration_v1',
} as const;

export type IndexedDbErrorCode =
  | 'unavailable'
  | 'blocked'
  | 'open_failed'
  | 'quota_exceeded'
  | 'transaction_aborted'
  | 'parity_failed'
  | 'migration_failed';

export type MigrationSource =
  | 'legacy_local_storage'
  | 'fresh_install'
  | 'backup_restore'
  | 'recovery_action';

export interface ShopRecordOrder {
  products: string[];
  transactions: string[];
  creditEntries: string[];
}

export interface ShopSettingsRecord {
  key: typeof META_KEYS.settings;
  isDemoData: boolean;
  hasMixedDemoData: boolean;
  speechLang: SpeechLang;
  recordOrder?: ShopRecordOrder;
  updatedAt: string;
}

export interface MigrationMetaRecord {
  key: typeof META_KEYS.migrationV1;
  status: 'in_progress' | 'completed';
  sourceSchemaVersion: 1;
  source: MigrationSource;
  checksum: string;
  counts: {
    products: number;
    transactions: number;
    creditEntries: number;
  };
  startedAt: string;
  completedAt?: string;
  verifiedAt?: string;
  legacySnapshotPresent: boolean;
}

export interface ShopDatasetSnapshot {
  products: Product[];
  transactions: Transaction[];
  creditEntries: CreditEntry[];
  isDemoData: boolean;
  hasMixedDemoData: boolean;
  speechLang: SpeechLang;
}

export type StorageEngineMode =
  | 'indexeddb'
  | 'legacy_corrupted_recovery'
  | 'fallback_readonly';

export interface PersistenceInitResult {
  db: IDBDatabase | null;
  storageMode: StorageEngineMode;
  products: Product[];
  transactions: Transaction[];
  creditEntries: CreditEntry[];
  isDemoData: boolean;
  hasMixedDemoData: boolean;
  speechLang: SpeechLang;
  corruptedRecords: CorruptedStorageRecord[];
  corruptedKeys: string[];
  storageError: string | null;
  errorCode: IndexedDbErrorCode | null;
  migrationStatus: 'completed' | 'corrupted_pending' | 'failed' | 'fresh';
  migrationMeta: MigrationMetaRecord | null;
  legacySnapshot: LegacyRawSnapshot;
  isFirstLaunch: boolean;
}

export type PersistResult =
  | { ok: true }
  | { ok: false; code: IndexedDbErrorCode; error: string };

export function getBrowserIndexedDbFactory(): IDBFactory | null {
  try {
    if (typeof window !== 'undefined' && window.indexedDB) {
      return window.indexedDB;
    }
    if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && globalThis.indexedDB) {
      return globalThis.indexedDB;
    }
  } catch {
    return null;
  }
  return null;
}

function classifyIdbError(err: unknown, fallback: IndexedDbErrorCode): IndexedDbErrorCode {
  if (err && typeof err === 'object') {
    const record = err as { name?: string; code?: number; message?: string };
    const name = record.name || '';
    const msg = (record.message || '').toLowerCase();
    if (
      name === 'QuotaExceededError' ||
      record.code === 22 ||
      record.code === 1014 ||
      msg.includes('quota')
    ) {
      return 'quota_exceeded';
    }
    if (name === 'SecurityError') {
      return 'unavailable';
    }
  }
  return fallback;
}

function formatUserStorageError(code: IndexedDbErrorCode, context?: string): string {
  switch (code) {
    case 'unavailable':
      return (
        context ||
        'IndexedDB browser storage is unavailable (private browsing or restricted storage). Export a JSON backup to protect your shop data.'
      );
    case 'blocked':
      return (
        context ||
        'Another open Bol Sakhi tab is blocking a storage update. Close extra tabs and reload, or export a JSON backup.'
      );
    case 'quota_exceeded':
      return 'Device browser storage is full (storage quota exceeded). Your latest changes were NOT saved. Free up device space and export a JSON backup now.';
    case 'parity_failed':
      return 'Legacy data migration verification failed before completion. Your original LocalStorage data was preserved untouched — export a JSON backup and retry.';
    case 'migration_failed':
      return (
        context ||
        'Could not complete IndexedDB migration. Your original LocalStorage data has been kept untouched.'
      );
    case 'transaction_aborted':
      return (
        context ||
        'Could not save changes to IndexedDB (transaction did not complete). Export a JSON backup if this repeats.'
      );
    case 'open_failed':
    default:
      return (
        context ||
        'Could not open IndexedDB storage in this browser. Export a JSON backup so your records stay safe.'
      );
  }
}

function fnv1a32(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function canonicalProduct(p: Product) {
  return {
    id: p.id,
    name: p.name,
    hindiName: p.hindiName ?? null,
    aliases: [...p.aliases],
    category: p.category,
    quantity: roundStockQty(p.quantity),
    unit: p.unit,
    pricePerUnit: Number(p.pricePerUnit.toFixed(2)),
    costPrice: p.costPrice !== undefined ? Number(p.costPrice.toFixed(2)) : null,
    lowStockThreshold: roundStockQty(p.lowStockThreshold),
    updatedAt: p.updatedAt,
  };
}

function canonicalTransaction(t: Transaction) {
  return {
    id: t.id,
    type: t.type,
    amount: Number(t.amount.toFixed(2)),
    category: t.category,
    description: t.description,
    productId: t.productId ?? null,
    itemName: t.itemName ?? null,
    quantity: t.quantity !== undefined ? roundStockQty(t.quantity) : null,
    unit: t.unit ?? null,
    unitCost: t.unitCost !== undefined ? Number(t.unitCost.toFixed(2)) : null,
    timestamp: t.timestamp,
    source: t.source,
  };
}

function canonicalCredit(c: CreditEntry) {
  return {
    id: c.id,
    partyName: c.partyName,
    amount: Number(c.amount.toFixed(2)),
    direction: c.direction,
    status: c.status,
    note: c.note,
    createdAt: c.createdAt,
    paidAt: c.paidAt ?? null,
    settledTransactionId: c.settledTransactionId ?? null,
    source: c.source,
  };
}

/**
 * Computes a deterministic 64-bit integrity fingerprint over canonicalized shop data.
 * Order-independent across stores so IndexedDB key-ordered reads match array snapshots.
 */
export function computeDatasetChecksum(snapshot: ShopDatasetSnapshot): string {
  const canonicalPayload = JSON.stringify({
    products: [...snapshot.products].sort((a, b) => a.id.localeCompare(b.id)).map(canonicalProduct),
    transactions: [...snapshot.transactions]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(canonicalTransaction),
    creditEntries: [...snapshot.creditEntries]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(canonicalCredit),
    settings: {
      isDemoData: snapshot.isDemoData,
      hasMixedDemoData: snapshot.hasMixedDemoData,
      speechLang: snapshot.speechLang,
    },
  });

  return `${fnv1a32(canonicalPayload, 0x811c9dc5)}${fnv1a32(canonicalPayload, 0x9e3779b1)}`;
}

export function verifyDatasetParity(
  expected: ShopDatasetSnapshot,
  actual: ShopDatasetSnapshot
): { ok: true } | { ok: false; reason: string } {
  if (expected.products.length !== actual.products.length) {
    return {
      ok: false,
      reason: `Product count mismatch (${actual.products.length} vs ${expected.products.length})`,
    };
  }
  if (expected.transactions.length !== actual.transactions.length) {
    return {
      ok: false,
      reason: `Transaction count mismatch (${actual.transactions.length} vs ${expected.transactions.length})`,
    };
  }
  if (expected.creditEntries.length !== actual.creditEntries.length) {
    return {
      ok: false,
      reason: `Credit count mismatch (${actual.creditEntries.length} vs ${expected.creditEntries.length})`,
    };
  }
  if (
    expected.isDemoData !== actual.isDemoData ||
    expected.hasMixedDemoData !== actual.hasMixedDemoData ||
    expected.speechLang !== actual.speechLang
  ) {
    return { ok: false, reason: 'Shop settings parity mismatch' };
  }

  const expectedChecksum = computeDatasetChecksum(expected);
  const actualChecksum = computeDatasetChecksum(actual);
  if (expectedChecksum !== actualChecksum) {
    return { ok: false, reason: 'Integrity checksum mismatch after IndexedDB readback' };
  }

  return { ok: true };
}

function applySavedOrder<T extends { id: string }>(
  items: T[],
  orderedIds: string[] | undefined,
  fallbackCompare: (a: T, b: T) => number
): T[] {
  if (!orderedIds || orderedIds.length === 0) {
    return [...items].sort(fallbackCompare);
  }
  const rank = new Map<string, number>();
  orderedIds.forEach((id, idx) => rank.set(id, idx));

  return [...items].sort((a, b) => {
    const ra = rank.get(a.id);
    const rb = rank.get(b.id);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return fallbackCompare(a, b);
  });
}

function extractRecordOrder(snapshot: ShopDatasetSnapshot): ShopRecordOrder {
  return {
    products: snapshot.products.map((p) => p.id),
    transactions: snapshot.transactions.map((t) => t.id),
    creditEntries: snapshot.creditEntries.map((c) => c.id),
  };
}

export async function openBolSakhiDatabase(
  idbFactory: IDBFactory | null = getBrowserIndexedDbFactory()
): Promise<
  | { ok: true; db: IDBDatabase }
  | { ok: false; code: IndexedDbErrorCode; error: string }
> {
  if (!idbFactory) {
    return {
      ok: false,
      code: 'unavailable',
      error: formatUserStorageError('unavailable'),
    };
  }

  return new Promise((resolve) => {
    let settled = false;
    let request: IDBOpenDBRequest;

    try {
      request = idbFactory.open(INDEXEDDB_NAME, INDEXEDDB_VERSION);
    } catch (err) {
      const code = classifyIdbError(err, 'open_failed');
      resolve({
        ok: false,
        code,
        error: formatUserStorageError(code),
      });
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORES.products)) {
        db.createObjectStore(IDB_STORES.products, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(IDB_STORES.transactions)) {
        const txStore = db.createObjectStore(IDB_STORES.transactions, { keyPath: 'id' });
        txStore.createIndex('by_timestamp', 'timestamp', { unique: false });
      }
      if (!db.objectStoreNames.contains(IDB_STORES.creditEntries)) {
        const creditStore = db.createObjectStore(IDB_STORES.creditEntries, { keyPath: 'id' });
        creditStore.createIndex('by_createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(IDB_STORES.meta)) {
        db.createObjectStore(IDB_STORES.meta, { keyPath: 'key' });
      }
    };

    request.onblocked = () => {
      if (settled) return;
      settled = true;
      resolve({
        ok: false,
        code: 'blocked',
        error: formatUserStorageError('blocked'),
      });
    };

    request.onerror = () => {
      if (settled) return;
      settled = true;
      const code = classifyIdbError(request.error, 'open_failed');
      resolve({
        ok: false,
        code,
        error: formatUserStorageError(code),
      });
    };

    request.onsuccess = () => {
      if (settled) {
        try {
          request.result.close();
        } catch {
          // ignore close error on late success
        }
        return;
      }
      settled = true;
      const db = request.result;
      db.onversionchange = () => {
        try {
          db.close();
        } catch {
          // ignore close error
        }
      };
      resolve({ ok: true, db });
    };
  });
}

function idbRequestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

async function readAllFromIndexedDb(db: IDBDatabase): Promise<{
  snapshot: ShopDatasetSnapshot;
  migrationMeta: MigrationMetaRecord | null;
  rawRecordCounts: { products: number; transactions: number; creditEntries: number };
}> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(
        [IDB_STORES.products, IDB_STORES.transactions, IDB_STORES.creditEntries, IDB_STORES.meta],
        'readonly'
      );
    } catch (err) {
      reject(err);
      return;
    }

    const prodReq = tx.objectStore(IDB_STORES.products).getAll();
    const txReq = tx.objectStore(IDB_STORES.transactions).getAll();
    const credReq = tx.objectStore(IDB_STORES.creditEntries).getAll();
    const settingsReq = tx.objectStore(IDB_STORES.meta).get(META_KEYS.settings);
    const migReq = tx.objectStore(IDB_STORES.meta).get(META_KEYS.migrationV1);

    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB read transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB read transaction aborted'));
    tx.oncomplete = () => {
      const rawProducts = Array.isArray(prodReq.result) ? prodReq.result : [];
      const rawTxs = Array.isArray(txReq.result) ? txReq.result : [];
      const rawCreds = Array.isArray(credReq.result) ? credReq.result : [];
      const settings = settingsReq.result as ShopSettingsRecord | undefined;
      const migrationMeta = (migReq.result as MigrationMetaRecord | undefined) ?? null;

      const normalizedProducts = rawProducts
        .map((item) => normalizeStoredProduct(item))
        .filter((item): item is Product => item !== null);
      const normalizedTxs = rawTxs
        .map((item) => normalizeStoredTransaction(item))
        .filter((item): item is Transaction => item !== null);
      const normalizedCreds = rawCreds
        .map((item) => normalizeStoredCreditEntry(item))
        .filter((item): item is CreditEntry => item !== null);

      const orderedProducts = applySavedOrder(
        normalizedProducts,
        settings?.recordOrder?.products,
        (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
      );
      const orderedTxs = applySavedOrder(
        normalizedTxs,
        settings?.recordOrder?.transactions,
        (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)
      );
      const orderedCreds = applySavedOrder(
        normalizedCreds,
        settings?.recordOrder?.creditEntries,
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
      );

      resolve({
        snapshot: {
          products: orderedProducts,
          transactions: orderedTxs,
          creditEntries: orderedCreds,
          isDemoData: Boolean(settings?.isDemoData),
          hasMixedDemoData: Boolean(settings?.hasMixedDemoData),
          speechLang: settings?.speechLang === 'hi-IN' ? 'hi-IN' : 'en-IN',
        },
        migrationMeta,
        rawRecordCounts: {
          products: rawProducts.length,
          transactions: rawTxs.length,
          creditEntries: rawCreds.length,
        },
      });
    };
  });
}

async function writeDatasetTransaction(
  db: IDBDatabase,
  snapshot: ShopDatasetSnapshot,
  migrationMeta?: MigrationMetaRecord
): Promise<PersistResult> {
  return new Promise((resolve) => {
    let settled = false;
    let tx: IDBTransaction;
    try {
      tx = db.transaction(
        [IDB_STORES.products, IDB_STORES.transactions, IDB_STORES.creditEntries, IDB_STORES.meta],
        'readwrite'
      );
    } catch (err) {
      const code = classifyIdbError(err, 'transaction_aborted');
      resolve({ ok: false, code, error: formatUserStorageError(code) });
      return;
    }

    const finishError = (err: unknown) => {
      if (settled) return;
      settled = true;
      const code = classifyIdbError(err, 'transaction_aborted');
      resolve({ ok: false, code, error: formatUserStorageError(code) });
    };

    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve({ ok: true });
    };
    tx.onerror = () => finishError(tx.error);
    tx.onabort = () => finishError(tx.error);

    try {
      const prodStore = tx.objectStore(IDB_STORES.products);
      const txStore = tx.objectStore(IDB_STORES.transactions);
      const creditStore = tx.objectStore(IDB_STORES.creditEntries);
      const metaStore = tx.objectStore(IDB_STORES.meta);

      prodStore.clear();
      txStore.clear();
      creditStore.clear();

      for (const product of snapshot.products) {
        prodStore.put(product);
      }
      for (const item of snapshot.transactions) {
        txStore.put(item);
      }
      for (const credit of snapshot.creditEntries) {
        creditStore.put(credit);
      }

      const settingsRecord: ShopSettingsRecord = {
        key: META_KEYS.settings,
        isDemoData: snapshot.isDemoData,
        hasMixedDemoData: snapshot.hasMixedDemoData,
        speechLang: snapshot.speechLang,
        recordOrder: extractRecordOrder(snapshot),
        updatedAt: new Date().toISOString(),
      };
      metaStore.put(settingsRecord);

      if (migrationMeta) {
        metaStore.put(migrationMeta);
      }
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // ignore abort error
      }
      finishError(err);
    }
  });
}

async function putMigrationMeta(
  db: IDBDatabase,
  meta: MigrationMetaRecord
): Promise<PersistResult> {
  return new Promise((resolve) => {
    let settled = false;
    let tx: IDBTransaction;
    try {
      tx = db.transaction([IDB_STORES.meta], 'readwrite');
    } catch (err) {
      const code = classifyIdbError(err, 'transaction_aborted');
      resolve({ ok: false, code, error: formatUserStorageError(code) });
      return;
    }

    const finishError = (err: unknown) => {
      if (settled) return;
      settled = true;
      const code = classifyIdbError(err, 'transaction_aborted');
      resolve({ ok: false, code, error: formatUserStorageError(code) });
    };

    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve({ ok: true });
    };
    tx.onerror = () => finishError(tx.error);
    tx.onabort = () => finishError(tx.error);

    try {
      const req = tx.objectStore(IDB_STORES.meta).put(meta);
      void idbRequestToPromise(req).catch((err) => {
        try {
          tx.abort();
        } catch {
          // ignore
        }
        finishError(err);
      });
    } catch (err) {
      finishError(err);
    }
  });
}

export async function persistShopStateToIndexedDb(
  db: IDBDatabase | null,
  snapshot: ShopDatasetSnapshot,
  options?: {
    markMigrationCompleted?: boolean;
    source?: MigrationSource;
    legacySnapshotPresent?: boolean;
  }
): Promise<PersistResult> {
  if (!db) {
    return {
      ok: false,
      code: 'unavailable',
      error: formatUserStorageError('unavailable'),
    };
  }

  let migrationMeta: MigrationMetaRecord | undefined;
  if (options?.markMigrationCompleted) {
    const now = new Date().toISOString();
    migrationMeta = {
      key: META_KEYS.migrationV1,
      status: 'completed',
      sourceSchemaVersion: 1,
      source: options.source ?? 'recovery_action',
      checksum: computeDatasetChecksum(snapshot),
      counts: {
        products: snapshot.products.length,
        transactions: snapshot.transactions.length,
        creditEntries: snapshot.creditEntries.length,
      },
      startedAt: now,
      completedAt: now,
      verifiedAt: now,
      legacySnapshotPresent: Boolean(options.legacySnapshotPresent),
    };
  }

  return writeDatasetTransaction(db, snapshot, migrationMeta);
}

/**
 * Initializes Bol Sakhi persistence safely:
 * 1. Inspects legacy bol_sakhi_*_v1 localStorage keys without clearing or overwriting them.
 * 2. Opens IndexedDB bol_sakhi_db (v1).
 * 3. If IndexedDB is unavailable/blocked and legacy data exists, preserves legacy data in read-safe fallback.
 * 4. If migration_v1 is already completed, uses IndexedDB as the single source of truth.
 * 5. If legacy data exists and migration is not yet completed (including interrupted in_progress retries),
 *    runs the checksum-verified transactional migration (Steps A-H) idempotently without duplicating records.
 * 6. Only initializes sample demo data on a verified clean first launch.
 */
export async function initializeShopPersistence(options?: {
  idbFactory?: IDBFactory | null;
  localStorage?: StorageLike | null;
}): Promise<PersistenceInitResult> {
  const idbFactory =
    options && 'idbFactory' in options
      ? (options.idbFactory ?? null)
      : getBrowserIndexedDbFactory();
  const legacyStorage =
    options && 'localStorage' in options ? (options.localStorage ?? null) : null;

  const legacyInspect = inspectLegacyLocalStorage(legacyStorage);
  const openResult = await openBolSakhiDatabase(idbFactory);

  // If IndexedDB cannot be opened, NEVER wipe or initialize an empty shop over existing legacy records.
  if (openResult.ok === false) {
    if (legacyInspect.hasLegacyKeys || legacyInspect.readError) {
      const legacyLoad = loadBusinessStorage(legacyStorage);
      return {
        db: null,
        storageMode: 'fallback_readonly',
        products: legacyLoad.products,
        transactions: legacyLoad.transactions,
        creditEntries: legacyLoad.creditEntries,
        isDemoData: legacyLoad.isDemoData,
        hasMixedDemoData: legacyLoad.hasMixedDemoData,
        speechLang: legacyLoad.speechLang,
        corruptedRecords: legacyLoad.corruptedRecords,
        corruptedKeys: legacyLoad.corruptedKeys,
        storageError: openResult.error,
        errorCode: openResult.code,
        migrationStatus: 'failed',
        migrationMeta: null,
        legacySnapshot: legacyInspect.snapshot,
        isFirstLaunch: false,
      };
    }

    const demoProducts = createInitialProducts();
    const demoTransactions = createInitialTransactions();
    return {
      db: null,
      storageMode: 'fallback_readonly',
      products: demoProducts,
      transactions: demoTransactions,
      creditEntries: [],
      isDemoData: true,
      hasMixedDemoData: false,
      speechLang: 'en-IN',
      corruptedRecords: [],
      corruptedKeys: [],
      storageError: openResult.error,
      errorCode: openResult.code,
      migrationStatus: 'failed',
      migrationMeta: null,
      legacySnapshot: {},
      isFirstLaunch: true,
    };
  }

  const db = openResult.db;

  let existing: Awaited<ReturnType<typeof readAllFromIndexedDb>>;
  try {
    existing = await readAllFromIndexedDb(db);
  } catch (err) {
    const code = classifyIdbError(err, 'open_failed');
    const legacyLoad = legacyInspect.hasLegacyKeys ? loadBusinessStorage(legacyStorage) : null;
    return {
      db: null,
      storageMode: 'fallback_readonly',
      products: legacyLoad?.products ?? [],
      transactions: legacyLoad?.transactions ?? [],
      creditEntries: legacyLoad?.creditEntries ?? [],
      isDemoData: legacyLoad?.isDemoData ?? false,
      hasMixedDemoData: legacyLoad?.hasMixedDemoData ?? false,
      speechLang: legacyLoad?.speechLang ?? 'en-IN',
      corruptedRecords: legacyLoad?.corruptedRecords ?? [],
      corruptedKeys: legacyLoad?.corruptedKeys ?? [],
      storageError: formatUserStorageError(code),
      errorCode: code,
      migrationStatus: 'failed',
      migrationMeta: null,
      legacySnapshot: legacyInspect.snapshot,
      isFirstLaunch: false,
    };
  }

  // Case 1: IndexedDB is already the verified single source of truth
  if (existing.migrationMeta?.status === 'completed') {
    return {
      db,
      storageMode: 'indexeddb',
      products: existing.snapshot.products,
      transactions: existing.snapshot.transactions,
      creditEntries: existing.snapshot.creditEntries,
      isDemoData: existing.snapshot.isDemoData,
      hasMixedDemoData: existing.snapshot.hasMixedDemoData,
      speechLang: existing.snapshot.speechLang,
      corruptedRecords: [],
      corruptedKeys: [],
      storageError: null,
      errorCode: null,
      migrationStatus: 'completed',
      migrationMeta: existing.migrationMeta,
      legacySnapshot: legacyInspect.snapshot,
      isFirstLaunch: false,
    };
  }

  // Case 2: Legacy bol_sakhi_*_v1 data exists and needs safe, verified migration (or retry after interruption)
  if (legacyInspect.hasLegacyKeys) {
    // Step A & B: Snapshot & validate legacy data using existing validator
    const legacyLoad = loadBusinessStorage(legacyStorage);

    // Protect corrupted legacy keys — never overwrite or mark migration complete until user resolves
    if (legacyLoad.corruptedRecords.length > 0 || legacyLoad.readError) {
      return {
        db,
        storageMode: 'legacy_corrupted_recovery',
        products: legacyLoad.products,
        transactions: legacyLoad.transactions,
        creditEntries: legacyLoad.creditEntries,
        isDemoData: legacyLoad.isDemoData,
        hasMixedDemoData: legacyLoad.hasMixedDemoData,
        speechLang: legacyLoad.speechLang,
        corruptedRecords: legacyLoad.corruptedRecords,
        corruptedKeys: legacyLoad.corruptedKeys,
        storageError: legacyLoad.readError,
        errorCode: legacyLoad.readError ? 'migration_failed' : null,
        migrationStatus: 'corrupted_pending',
        migrationMeta: existing.migrationMeta,
        legacySnapshot: legacyInspect.snapshot,
        isFirstLaunch: false,
      };
    }

    const expectedSnapshot: ShopDatasetSnapshot = {
      products: legacyLoad.products,
      transactions: legacyLoad.transactions,
      creditEntries: legacyLoad.creditEntries,
      isDemoData: legacyLoad.isDemoData,
      hasMixedDemoData: legacyLoad.hasMixedDemoData,
      speechLang: legacyLoad.speechLang,
    };

    // Step C: Compute deterministic migration checksum
    const checksum = computeDatasetChecksum(expectedSnapshot);
    const startedAt = new Date().toISOString();

    const inProgressMeta: MigrationMetaRecord = {
      key: META_KEYS.migrationV1,
      status: 'in_progress',
      sourceSchemaVersion: 1,
      source: 'legacy_local_storage',
      checksum,
      counts: {
        products: expectedSnapshot.products.length,
        transactions: expectedSnapshot.transactions.length,
        creditEntries: expectedSnapshot.creditEntries.length,
      },
      startedAt,
      legacySnapshotPresent: true,
    };

    // Steps D, E, F: Atomic transaction clears any prior interrupted attempt and imports cleanly
    const writeRes = await writeDatasetTransaction(db, expectedSnapshot, inProgressMeta);
    if (writeRes.ok === false) {
      return {
        db,
        storageMode: 'fallback_readonly',
        ...expectedSnapshot,
        corruptedRecords: [],
        corruptedKeys: [],
        storageError: writeRes.error,
        errorCode: writeRes.code,
        migrationStatus: 'failed',
        migrationMeta: existing.migrationMeta,
        legacySnapshot: legacyInspect.snapshot,
        isFirstLaunch: false,
      };
    }

    // Step G: Read back migrated records from IndexedDB and verify content parity
    let readBack: Awaited<ReturnType<typeof readAllFromIndexedDb>>;
    try {
      readBack = await readAllFromIndexedDb(db);
    } catch (err) {
      const code = classifyIdbError(err, 'parity_failed');
      return {
        db,
        storageMode: 'fallback_readonly',
        ...expectedSnapshot,
        corruptedRecords: [],
        corruptedKeys: [],
        storageError: formatUserStorageError(code),
        errorCode: code,
        migrationStatus: 'failed',
        migrationMeta: inProgressMeta,
        legacySnapshot: legacyInspect.snapshot,
        isFirstLaunch: false,
      };
    }

    const parity = verifyDatasetParity(expectedSnapshot, readBack.snapshot);
    if (parity.ok === false) {
      return {
        db,
        storageMode: 'fallback_readonly',
        ...expectedSnapshot,
        corruptedRecords: [],
        corruptedKeys: [],
        storageError: formatUserStorageError('parity_failed', parity.reason),
        errorCode: 'parity_failed',
        migrationStatus: 'failed',
        migrationMeta: inProgressMeta,
        legacySnapshot: legacyInspect.snapshot,
        isFirstLaunch: false,
      };
    }

    // Step H: Mark migration as complete ONLY after parity verification succeeds
    const verifiedAt = new Date().toISOString();
    const completedMeta: MigrationMetaRecord = {
      ...inProgressMeta,
      status: 'completed',
      completedAt: verifiedAt,
      verifiedAt,
    };
    const markRes = await putMigrationMeta(db, completedMeta);
    if (markRes.ok === false) {
      return {
        db,
        storageMode: 'fallback_readonly',
        ...expectedSnapshot,
        corruptedRecords: [],
        corruptedKeys: [],
        storageError: markRes.error,
        errorCode: markRes.code,
        migrationStatus: 'failed',
        migrationMeta: inProgressMeta,
        legacySnapshot: legacyInspect.snapshot,
        isFirstLaunch: false,
      };
    }

    return {
      db,
      storageMode: 'indexeddb',
      ...readBack.snapshot,
      corruptedRecords: [],
      corruptedKeys: [],
      storageError: null,
      errorCode: null,
      migrationStatus: 'completed',
      migrationMeta: completedMeta,
      legacySnapshot: legacyInspect.snapshot,
      isFirstLaunch: false,
    };
  }

  // Case 3: No legacy keys and no completed meta, but check if IDB already has partial records
  // (e.g. legacy localStorage was cleared externally while IDB had data)
  const hasExistingIdbRecords =
    existing.rawRecordCounts.products > 0 ||
    existing.rawRecordCounts.transactions > 0 ||
    existing.rawRecordCounts.creditEntries > 0;

  if (hasExistingIdbRecords) {
    const verifiedAt = new Date().toISOString();
    const repairedMeta: MigrationMetaRecord = {
      key: META_KEYS.migrationV1,
      status: 'completed',
      sourceSchemaVersion: 1,
      source: 'recovery_action',
      checksum: computeDatasetChecksum(existing.snapshot),
      counts: {
        products: existing.snapshot.products.length,
        transactions: existing.snapshot.transactions.length,
        creditEntries: existing.snapshot.creditEntries.length,
      },
      startedAt: verifiedAt,
      completedAt: verifiedAt,
      verifiedAt,
      legacySnapshotPresent: false,
    };
    await putMigrationMeta(db, repairedMeta);
    return {
      db,
      storageMode: 'indexeddb',
      ...existing.snapshot,
      corruptedRecords: [],
      corruptedKeys: [],
      storageError: null,
      errorCode: null,
      migrationStatus: 'completed',
      migrationMeta: repairedMeta,
      legacySnapshot: {},
      isFirstLaunch: false,
    };
  }

  // Case 4: True clean fresh installation — initialize sample demo data atomically in IndexedDB
  const now = new Date().toISOString();
  const freshSnapshot: ShopDatasetSnapshot = {
    products: createInitialProducts(),
    transactions: createInitialTransactions(),
    creditEntries: [],
    isDemoData: true,
    hasMixedDemoData: false,
    speechLang: 'en-IN',
  };
  const freshMeta: MigrationMetaRecord = {
    key: META_KEYS.migrationV1,
    status: 'completed',
    sourceSchemaVersion: 1,
    source: 'fresh_install',
    checksum: computeDatasetChecksum(freshSnapshot),
    counts: {
      products: freshSnapshot.products.length,
      transactions: freshSnapshot.transactions.length,
      creditEntries: 0,
    },
    startedAt: now,
    completedAt: now,
    verifiedAt: now,
    legacySnapshotPresent: false,
  };

  const freshWrite = await writeDatasetTransaction(db, freshSnapshot, freshMeta);
  if (freshWrite.ok === false) {
    return {
      db,
      storageMode: 'fallback_readonly',
      ...freshSnapshot,
      corruptedRecords: [],
      corruptedKeys: [],
      storageError: freshWrite.error,
      errorCode: freshWrite.code,
      migrationStatus: 'failed',
      migrationMeta: null,
      legacySnapshot: {},
      isFirstLaunch: true,
    };
  }

  return {
    db,
    storageMode: 'indexeddb',
    ...freshSnapshot,
    corruptedRecords: [],
    corruptedKeys: [],
    storageError: null,
    errorCode: null,
    migrationStatus: 'fresh',
    migrationMeta: freshMeta,
    legacySnapshot: {},
    isFirstLaunch: true,
  };
}

export function closeBolSakhiDatabase(db: IDBDatabase | null): void {
  if (!db) return;
  try {
    db.close();
  } catch {
    // ignore close errors
  }
}
