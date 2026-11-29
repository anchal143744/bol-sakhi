import { createInitialProducts, createInitialTransactions } from '../data/initialData';
import { CreditEntry, Product, SpeechLang, Transaction } from '../types/business';
import { roundStockQty } from './inventoryIntegrity';

export const STORAGE_KEYS = {
  transactions: 'bol_sakhi_transactions_v1',
  products: 'bol_sakhi_products_v1',
  credits: 'bol_sakhi_credits_v1',
  isDemoData: 'bol_sakhi_is_demo_v1',
  hasMixedDemoData: 'bol_sakhi_mixed_demo_v1',
  speechLang: 'bol_sakhi_lang_v1',
} as const;

export type StorageEntityName = 'transactions' | 'products' | 'credits';

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface CorruptedStorageRecord {
  entity: StorageEntityName;
  storageKey: string;
  label: string;
  reason: 'invalid_json' | 'invalid_format' | 'invalid_entries';
  rawValue: string;
  validCount: number;
  droppedCount: number;
}

export interface StorageLoadResult {
  transactions: Transaction[];
  products: Product[];
  creditEntries: CreditEntry[];
  isDemoData: boolean;
  hasMixedDemoData: boolean;
  speechLang: SpeechLang;
  corruptedRecords: CorruptedStorageRecord[];
  corruptedKeys: string[];
  readError: string | null;
  isFirstLaunch: boolean;
}

export function normalizeStoredTransaction(item: unknown): Transaction | null {
  if (!item || typeof item !== 'object') return null;
  const tx = item as Record<string, unknown>;
  if (typeof tx.id !== 'string' || !tx.id.trim()) return null;
  if (tx.type !== 'sale' && tx.type !== 'expense' && tx.type !== 'purchase') return null;
  if (typeof tx.amount !== 'number' || !Number.isFinite(tx.amount) || tx.amount <= 0) return null;
  if (typeof tx.category !== 'string' || !tx.category.trim()) return null;
  if (typeof tx.description !== 'string' || !tx.description.trim()) return null;
  if (typeof tx.timestamp !== 'string' || Number.isNaN(Date.parse(tx.timestamp))) return null;

  return {
    id: tx.id,
    type: tx.type,
    amount: Number(tx.amount.toFixed(2)),
    category: tx.category.trim(),
    description: tx.description.trim(),
    productId:
      typeof tx.productId === 'string' && tx.productId.trim() ? tx.productId.trim() : undefined,
    itemName:
      typeof tx.itemName === 'string' && tx.itemName.trim() ? tx.itemName.trim() : undefined,
    quantity:
      typeof tx.quantity === 'number' && Number.isFinite(tx.quantity) && tx.quantity > 0
        ? roundStockQty(tx.quantity)
        : undefined,
    unit: typeof tx.unit === 'string' && tx.unit.trim() ? tx.unit.trim() : undefined,
    unitCost:
      typeof tx.unitCost === 'number' && Number.isFinite(tx.unitCost) && tx.unitCost >= 0
        ? Number(tx.unitCost.toFixed(2))
        : undefined,
    timestamp: tx.timestamp,
    source: tx.source === 'voice' ? 'voice' : 'manual',
  };
}

export function normalizeStoredProduct(item: unknown): Product | null {
  if (!item || typeof item !== 'object') return null;
  const p = item as Record<string, unknown>;
  if (typeof p.id !== 'string' || !p.id.trim()) return null;
  if (typeof p.name !== 'string' || !p.name.trim()) return null;
  if (typeof p.quantity !== 'number' || !Number.isFinite(p.quantity) || p.quantity < 0) return null;
  if (typeof p.unit !== 'string' || !p.unit.trim()) return null;
  if (
    typeof p.pricePerUnit !== 'number' ||
    !Number.isFinite(p.pricePerUnit) ||
    p.pricePerUnit < 0
  ) {
    return null;
  }
  if (
    typeof p.lowStockThreshold !== 'number' ||
    !Number.isFinite(p.lowStockThreshold) ||
    p.lowStockThreshold < 0
  ) {
    return null;
  }

  const trimmedName = p.name.trim();
  const aliases = Array.isArray(p.aliases)
    ? p.aliases.filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
    : [trimmedName.toLowerCase()];

  return {
    id: p.id,
    name: trimmedName,
    hindiName:
      typeof p.hindiName === 'string' && p.hindiName.trim() ? p.hindiName.trim() : undefined,
    aliases: aliases.length > 0 ? aliases : [trimmedName.toLowerCase()],
    category:
      typeof p.category === 'string' && p.category.trim() ? p.category.trim() : 'General Store',
    quantity: roundStockQty(p.quantity),
    unit: p.unit.trim(),
    pricePerUnit: Number(p.pricePerUnit.toFixed(2)),
    costPrice:
      typeof p.costPrice === 'number' && Number.isFinite(p.costPrice) && p.costPrice >= 0
        ? Number(p.costPrice.toFixed(2))
        : undefined,
    lowStockThreshold: roundStockQty(p.lowStockThreshold),
    updatedAt:
      typeof p.updatedAt === 'string' && !Number.isNaN(Date.parse(p.updatedAt))
        ? p.updatedAt
        : new Date().toISOString(),
  };
}

export function normalizeStoredCreditEntry(item: unknown): CreditEntry | null {
  if (!item || typeof item !== 'object') return null;
  const c = item as Record<string, unknown>;
  if (typeof c.id !== 'string' || !c.id.trim()) return null;
  if (typeof c.partyName !== 'string' || !c.partyName.trim()) return null;
  if (typeof c.amount !== 'number' || !Number.isFinite(c.amount) || c.amount <= 0) return null;
  if (c.direction !== 'owed_to_shop' && c.direction !== 'owed_by_shop') return null;
  if (c.status !== 'pending' && c.status !== 'paid') return null;
  if (typeof c.note !== 'string') return null;
  if (typeof c.createdAt !== 'string' || Number.isNaN(Date.parse(c.createdAt))) return null;

  return {
    id: c.id,
    partyName: c.partyName.trim(),
    amount: Number(c.amount.toFixed(2)),
    direction: c.direction,
    status: c.status,
    note: c.note.trim(),
    createdAt: c.createdAt,
    paidAt:
      typeof c.paidAt === 'string' && !Number.isNaN(Date.parse(c.paidAt)) ? c.paidAt : undefined,
    settledTransactionId:
      typeof c.settledTransactionId === 'string' && c.settledTransactionId.trim()
        ? c.settledTransactionId.trim()
        : undefined,
    source: c.source === 'voice' ? 'voice' : 'manual',
  };
}

function parseStoredArray<T>(params: {
  raw: string | null;
  entity: StorageEntityName;
  storageKey: string;
  label: string;
  normalizer: (item: unknown) => T | null;
}): { items: T[]; corruption?: CorruptedStorageRecord } {
  const { raw, entity, storageKey, label, normalizer } = params;
  if (raw === null) {
    return { items: [] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      items: [],
      corruption: {
        entity,
        storageKey,
        label,
        reason: 'invalid_json',
        rawValue: raw,
        validCount: 0,
        droppedCount: 0,
      },
    };
  }

  if (!Array.isArray(parsed)) {
    return {
      items: [],
      corruption: {
        entity,
        storageKey,
        label,
        reason: 'invalid_format',
        rawValue: raw,
        validCount: 0,
        droppedCount: 0,
      },
    };
  }

  const validItems: T[] = [];
  let droppedCount = 0;
  for (const entry of parsed) {
    const normalized = normalizer(entry);
    if (normalized) {
      validItems.push(normalized);
    } else {
      droppedCount += 1;
    }
  }

  if (droppedCount > 0) {
    return {
      items: validItems,
      corruption: {
        entity,
        storageKey,
        label,
        reason: 'invalid_entries',
        rawValue: raw,
        validCount: validItems.length,
        droppedCount,
      },
    };
  }

  return { items: validItems };
}

/**
 * Safely loads business data from browser storage without ever silently
 * overwriting malformed or unreadable data with sample demo records.
 */
export function loadBusinessStorage(storage: StorageLike | null): StorageLoadResult {
  if (!storage) {
    return {
      transactions: [],
      products: [],
      creditEntries: [],
      isDemoData: false,
      hasMixedDemoData: false,
      speechLang: 'en-IN',
      corruptedRecords: [],
      corruptedKeys: [STORAGE_KEYS.transactions, STORAGE_KEYS.products, STORAGE_KEYS.credits],
      readError:
        'Browser storage is unavailable in this session. Changes will stay in memory only and may not persist.',
      isFirstLaunch: false,
    };
  }

  let rawTx: string | null = null;
  let rawProd: string | null = null;
  let rawCred: string | null = null;
  let rawDemo: string | null = null;
  let rawMixed: string | null = null;
  let rawLang: string | null = null;

  try {
    rawTx = storage.getItem(STORAGE_KEYS.transactions);
    rawProd = storage.getItem(STORAGE_KEYS.products);
    rawCred = storage.getItem(STORAGE_KEYS.credits);
    rawDemo = storage.getItem(STORAGE_KEYS.isDemoData);
    rawMixed = storage.getItem(STORAGE_KEYS.hasMixedDemoData);
    rawLang = storage.getItem(STORAGE_KEYS.speechLang);
  } catch {
    return {
      transactions: [],
      products: [],
      creditEntries: [],
      isDemoData: false,
      hasMixedDemoData: false,
      speechLang: 'en-IN',
      corruptedRecords: [],
      corruptedKeys: [STORAGE_KEYS.transactions, STORAGE_KEYS.products, STORAGE_KEYS.credits],
      readError:
        'Could not read browser localStorage (storage access may be blocked). Your changes may not persist.',
      isFirstLaunch: false,
    };
  }

  const speechLang: SpeechLang = rawLang === 'hi-IN' ? 'hi-IN' : 'en-IN';
  const isFirstLaunch =
    rawTx === null &&
    rawProd === null &&
    rawCred === null &&
    rawDemo === null &&
    rawMixed === null;

  if (isFirstLaunch) {
    return {
      transactions: createInitialTransactions(),
      products: createInitialProducts(),
      creditEntries: [],
      isDemoData: true,
      hasMixedDemoData: false,
      speechLang,
      corruptedRecords: [],
      corruptedKeys: [],
      readError: null,
      isFirstLaunch: true,
    };
  }

  const txParsed = parseStoredArray({
    raw: rawTx,
    entity: 'transactions',
    storageKey: STORAGE_KEYS.transactions,
    label: 'Transactions',
    normalizer: normalizeStoredTransaction,
  });
  const prodParsed = parseStoredArray({
    raw: rawProd,
    entity: 'products',
    storageKey: STORAGE_KEYS.products,
    label: 'Inventory Products',
    normalizer: normalizeStoredProduct,
  });
  const credParsed = parseStoredArray({
    raw: rawCred,
    entity: 'credits',
    storageKey: STORAGE_KEYS.credits,
    label: 'Udhaar Khata',
    normalizer: normalizeStoredCreditEntry,
  });

  const corruptedRecords: CorruptedStorageRecord[] = [];
  if (txParsed.corruption) corruptedRecords.push(txParsed.corruption);
  if (prodParsed.corruption) corruptedRecords.push(prodParsed.corruption);
  if (credParsed.corruption) corruptedRecords.push(credParsed.corruption);

  return {
    transactions: txParsed.items,
    products: prodParsed.items,
    creditEntries: credParsed.items,
    isDemoData: rawDemo === 'true',
    hasMixedDemoData: rawMixed === 'true',
    speechLang,
    corruptedRecords,
    corruptedKeys: corruptedRecords.map((r) => r.storageKey),
    readError: null,
    isFirstLaunch: false,
  };
}

export type StorageWriteResult =
  | { ok: true; skipped: boolean }
  | { ok: false; error: string };

/**
 * Persists a single storage key safely. Refuses to overwrite keys locked by
 * unresolved corruption and surfaces write/quota failures instead of swallowing them.
 */
export function writeStorageSafely(
  storage: StorageLike | null,
  key: string,
  value: string,
  protectedKeys?: ReadonlySet<string>
): StorageWriteResult {
  if (protectedKeys?.has(key)) {
    return { ok: true, skipped: true };
  }
  if (!storage) {
    return {
      ok: false,
      error:
        'Browser storage is unavailable. Your latest changes may NOT persist after closing this tab.',
    };
  }

  try {
    storage.setItem(key, value);
    return { ok: true, skipped: false };
  } catch {
    return {
      ok: false,
      error:
        'Could not save changes to browser storage (storage may be full or blocked). Your latest changes may NOT persist — export a JSON backup now.',
    };
  }
}

export function getBrowserLocalStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export const LEGACY_BUSINESS_DATA_KEYS = [
  STORAGE_KEYS.transactions,
  STORAGE_KEYS.products,
  STORAGE_KEYS.credits,
  STORAGE_KEYS.isDemoData,
  STORAGE_KEYS.hasMixedDemoData,
  STORAGE_KEYS.speechLang,
] as const;

export type LegacyRawSnapshot = Partial<Record<(typeof LEGACY_BUSINESS_DATA_KEYS)[number], string>>;

/**
 * Checks whether any legacy bol_sakhi_*_v1 key exists in localStorage.
 * Returns { hasData, readError } so blocked reads are never misclassified as a fresh install.
 */
export function inspectLegacyLocalStorage(storage: StorageLike | null): {
  hasLegacyKeys: boolean;
  snapshot: LegacyRawSnapshot;
  readError: string | null;
} {
  if (!storage) {
    return { hasLegacyKeys: false, snapshot: {}, readError: null };
  }

  const snapshot: LegacyRawSnapshot = {};
  let hasLegacyKeys = false;

  try {
    for (const key of LEGACY_BUSINESS_DATA_KEYS) {
      const value = storage.getItem(key);
      if (value !== null) {
        snapshot[key] = value;
        hasLegacyKeys = true;
      }
    }
    return { hasLegacyKeys, snapshot, readError: null };
  } catch {
    return {
      hasLegacyKeys: false,
      snapshot: {},
      readError:
        'Could not inspect browser localStorage for legacy records (storage access may be blocked).',
    };
  }
}
