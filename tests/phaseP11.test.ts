import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialProducts, createInitialTransactions } from '../src/data/initialData';
import { CreditEntry, Product, Transaction } from '../src/types/business';
import { createBackupPayload, parseAndValidateBackup } from '../src/utils/backup';
import {
  closeBolSakhiDatabase,
  computeDatasetChecksum,
  IDB_STORES,
  INDEXEDDB_NAME,
  INDEXEDDB_VERSION,
  initializeShopPersistence,
  META_KEYS,
  MigrationMetaRecord,
  persistShopStateToIndexedDb,
} from '../src/utils/indexedDbStorage';
import { STORAGE_KEYS, StorageLike } from '../src/utils/storage';
import { createMemoryIdbEnvironment } from './helpers/memoryIdb';

function createMemoryLocalStorage(initial?: Record<string, string>): StorageLike & {
  snapshot: () => Record<string, string>;
} {
  const store = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    snapshot: () => Object.fromEntries(store.entries()),
  };
}

function makeSampleShopRecords() {
  const products: Product[] = [
    {
      id: 'prod-rice',
      name: 'Basmati Rice',
      hindiName: 'बासमती चावल',
      aliases: ['rice', 'chawal', 'basmati'],
      category: 'Grains & Staples',
      quantity: 24.5,
      unit: 'kg',
      pricePerUnit: 85,
      costPrice: 68.5,
      lowStockThreshold: 5,
      updatedAt: '2026-10-01T10:00:00.000Z',
    },
    {
      id: 'prod-oil',
      name: 'Mustard Oil',
      hindiName: 'सरसों का तेल',
      aliases: ['oil', 'tel', 'sarson'],
      category: 'Oils & Ghee',
      quantity: 12,
      unit: 'litre',
      pricePerUnit: 170,
      costPrice: 145,
      lowStockThreshold: 4,
      updatedAt: '2026-10-01T09:00:00.000Z',
    },
  ];

  // Intentionally mixed timestamp ordering to assert exact order preservation
  const transactions: Transaction[] = [
    {
      id: 'tx-first',
      type: 'sale',
      amount: 170,
      category: 'Daily Sales',
      description: 'Sold 2 kg Basmati Rice',
      productId: 'prod-rice',
      itemName: 'Basmati Rice',
      quantity: 2,
      unit: 'kg',
      unitCost: 68.5,
      timestamp: '2026-10-01T12:00:00.000Z',
      source: 'voice',
    },
    {
      id: 'tx-second',
      type: 'expense',
      amount: 320,
      category: 'Utilities',
      description: 'Shop electricity bill',
      timestamp: '2026-10-02T08:00:00.000Z',
      source: 'manual',
    },
    {
      id: 'tx-third',
      type: 'sale',
      amount: 340,
      category: 'Daily Sales',
      description: 'Sold 2 litre Mustard Oil',
      productId: 'prod-oil',
      itemName: 'Mustard Oil',
      quantity: 2,
      unit: 'litre',
      unitCost: 145,
      timestamp: '2026-10-01T15:00:00.000Z',
      source: 'voice',
    },
  ];

  const creditEntries: CreditEntry[] = [
    {
      id: 'cred-1',
      partyName: 'Ramesh',
      amount: 500,
      direction: 'owed_to_shop',
      status: 'pending',
      note: '2 kg rice + oil credit',
      createdAt: '2026-10-01T11:00:00.000Z',
      source: 'voice',
    },
    {
      id: 'cred-2',
      partyName: 'Sharma Wholesalers',
      amount: 1200,
      direction: 'owed_by_shop',
      status: 'paid',
      note: 'Wholesale rice settlement',
      createdAt: '2026-09-29T11:00:00.000Z',
      paidAt: '2026-10-01T14:00:00.000Z',
      settledTransactionId: 'tx-second',
      source: 'manual',
    },
  ];

  return { products, transactions, creditEntries };
}

test('Phase P1.1 Case 1: Fresh install with no legacy data initializes IndexedDB atomically', async () => {
  const idbEnv = createMemoryIdbEnvironment();
  const legacyStorage = createMemoryLocalStorage();

  const init = await initializeShopPersistence({
    idbFactory: idbEnv.factory,
    localStorage: legacyStorage,
  });

  assert.equal(init.storageMode, 'indexeddb');
  assert.equal(init.migrationStatus, 'fresh');
  assert.equal(init.isFirstLaunch, true);
  assert.equal(init.storageError, null);
  assert.equal(init.products.length, createInitialProducts().length);
  assert.equal(init.transactions.length, createInitialTransactions().length);
  assert.equal(init.creditEntries.length, 0);
  assert.equal(init.isDemoData, true);
  assert.equal(init.migrationMeta?.status, 'completed');
  assert.equal(init.migrationMeta?.source, 'fresh_install');

  closeBolSakhiDatabase(init.db);

  // Subsequent launch reads from IndexedDB directly without resetting
  const relaunch = await initializeShopPersistence({
    idbFactory: idbEnv.factory,
    localStorage: legacyStorage,
  });
  assert.equal(relaunch.migrationStatus, 'completed');
  assert.equal(relaunch.isFirstLaunch, false);
  assert.equal(relaunch.products.length, init.products.length);
  closeBolSakhiDatabase(relaunch.db);
});

test('Phase P1.1 Case 2-6: Legacy localStorage migration preserves exact counts, order, quantities, aliases, credits & unitCost while keeping legacy keys untouched', async () => {
  const idbEnv = createMemoryIdbEnvironment();
  const { products, transactions, creditEntries } = makeSampleShopRecords();

  const rawLegacy: Record<string, string> = {
    [STORAGE_KEYS.products]: JSON.stringify(products),
    [STORAGE_KEYS.transactions]: JSON.stringify(transactions),
    [STORAGE_KEYS.credits]: JSON.stringify(creditEntries),
    [STORAGE_KEYS.isDemoData]: 'false',
    [STORAGE_KEYS.hasMixedDemoData]: 'true',
    [STORAGE_KEYS.speechLang]: 'hi-IN',
  };
  const legacyStorage = createMemoryLocalStorage(rawLegacy);

  const init = await initializeShopPersistence({
    idbFactory: idbEnv.factory,
    localStorage: legacyStorage,
  });

  // Case 2: Migration succeeded and legacy localStorage was NEVER deleted or altered
  assert.equal(init.storageMode, 'indexeddb');
  assert.equal(init.migrationStatus, 'completed');
  assert.equal(init.migrationMeta?.source, 'legacy_local_storage');
  assert.equal(init.isDemoData, false);
  assert.equal(init.hasMixedDemoData, true);
  assert.equal(init.speechLang, 'hi-IN');
  assert.deepEqual(legacyStorage.snapshot(), rawLegacy);

  // Case 3: Exact transaction count & order parity
  assert.equal(init.transactions.length, transactions.length);
  assert.deepEqual(
    init.transactions.map((t) => t.id),
    transactions.map((t) => t.id)
  );

  // Case 4: Product quantity & alias parity
  assert.equal(init.products.length, products.length);
  assert.equal(init.products[0].quantity, 24.5);
  assert.deepEqual(init.products[0].aliases, ['rice', 'chawal', 'basmati']);
  assert.equal(init.products[1].quantity, 12);
  assert.deepEqual(init.products[1].aliases, ['oil', 'tel', 'sarson']);

  // Case 5: Credit balance & status parity
  assert.equal(init.creditEntries.length, 2);
  assert.equal(init.creditEntries[0].partyName, 'Ramesh');
  assert.equal(init.creditEntries[0].amount, 500);
  assert.equal(init.creditEntries[0].status, 'pending');
  assert.equal(init.creditEntries[1].status, 'paid');
  assert.equal(init.creditEntries[1].settledTransactionId, 'tx-second');

  // Case 6: Historical unitCost snapshot preservation
  assert.equal(init.transactions[0].unitCost, 68.5);
  assert.equal(init.transactions[1].unitCost, undefined);
  assert.equal(init.transactions[2].unitCost, 145);

  closeBolSakhiDatabase(init.db);
});

test('Phase P1.1 Case 7: Migration retry is idempotent with zero duplicate records', async () => {
  const idbEnv = createMemoryIdbEnvironment();
  const { products, transactions, creditEntries } = makeSampleShopRecords();
  const legacyStorage = createMemoryLocalStorage({
    [STORAGE_KEYS.products]: JSON.stringify(products),
    [STORAGE_KEYS.transactions]: JSON.stringify(transactions),
    [STORAGE_KEYS.credits]: JSON.stringify(creditEntries),
    [STORAGE_KEYS.isDemoData]: 'false',
    [STORAGE_KEYS.hasMixedDemoData]: 'false',
    [STORAGE_KEYS.speechLang]: 'en-IN',
  });

  const first = await initializeShopPersistence({
    idbFactory: idbEnv.factory,
    localStorage: legacyStorage,
  });
  assert.equal(first.migrationStatus, 'completed');
  closeBolSakhiDatabase(first.db);

  // Add one post-migration mutation into IndexedDB (Single Source of Truth)
  const second = await initializeShopPersistence({
    idbFactory: idbEnv.factory,
    localStorage: legacyStorage,
  });
  const extraTx: Transaction = {
    id: 'tx-post-migration',
    type: 'sale',
    amount: 95,
    category: 'Daily Sales',
    description: 'Post-migration cash sale',
    timestamp: '2026-10-03T10:00:00.000Z',
    source: 'manual',
  };
  const writeRes = await persistShopStateToIndexedDb(second.db, {
    products: second.products,
    transactions: [extraTx, ...second.transactions],
    creditEntries: second.creditEntries,
    isDemoData: second.isDemoData,
    hasMixedDemoData: second.hasMixedDemoData,
    speechLang: second.speechLang,
  });
  assert.equal(writeRes.ok, true);
  closeBolSakhiDatabase(second.db);

  // Re-initializing when legacy localStorage still exists must use IndexedDB and NOT duplicate or revert
  const third = await initializeShopPersistence({
    idbFactory: idbEnv.factory,
    localStorage: legacyStorage,
  });
  assert.equal(third.transactions.length, transactions.length + 1);
  assert.equal(third.transactions[0].id, 'tx-post-migration');
  assert.equal(third.products.length, products.length);
  assert.equal(third.creditEntries.length, creditEntries.length);
  closeBolSakhiDatabase(third.db);
});

test('Phase P1.1 Case 8: Interrupted migration (in_progress) recovers cleanly and completes parity verification without duplicates', async () => {
  const idbEnv = createMemoryIdbEnvironment();
  const { products, transactions, creditEntries } = makeSampleShopRecords();

  const expectedChecksum = computeDatasetChecksum({
    products,
    transactions,
    creditEntries,
    isDemoData: false,
    hasMixedDemoData: false,
    speechLang: 'en-IN',
  });

  const interruptedMeta: MigrationMetaRecord = {
    key: META_KEYS.migrationV1,
    status: 'in_progress',
    sourceSchemaVersion: 1,
    source: 'legacy_local_storage',
    checksum: expectedChecksum,
    counts: {
      products: products.length,
      transactions: transactions.length,
      creditEntries: creditEntries.length,
    },
    startedAt: '2026-10-02T09:00:00.000Z',
    legacySnapshotPresent: true,
  };

  // Seed partial/interrupted IndexedDB state (only 1 product, 1 tx, in_progress meta)
  idbEnv.seedRawStore(INDEXEDDB_NAME, INDEXEDDB_VERSION, {
    [IDB_STORES.products]: { keyPath: 'id', rows: [products[0] as unknown as Record<string, unknown>] },
    [IDB_STORES.transactions]: { keyPath: 'id', rows: [transactions[0] as unknown as Record<string, unknown>] },
    [IDB_STORES.creditEntries]: { keyPath: 'id', rows: [] },
    [IDB_STORES.meta]: { keyPath: 'key', rows: [interruptedMeta as unknown as Record<string, unknown>] },
  });

  const legacyStorage = createMemoryLocalStorage({
    [STORAGE_KEYS.products]: JSON.stringify(products),
    [STORAGE_KEYS.transactions]: JSON.stringify(transactions),
    [STORAGE_KEYS.credits]: JSON.stringify(creditEntries),
    [STORAGE_KEYS.isDemoData]: 'false',
    [STORAGE_KEYS.hasMixedDemoData]: 'false',
    [STORAGE_KEYS.speechLang]: 'en-IN',
  });

  const recovered = await initializeShopPersistence({
    idbFactory: idbEnv.factory,
    localStorage: legacyStorage,
  });

  assert.equal(recovered.storageMode, 'indexeddb');
  assert.equal(recovered.migrationStatus, 'completed');
  assert.equal(recovered.migrationMeta?.status, 'completed');
  assert.equal(recovered.migrationMeta?.checksum, expectedChecksum);
  assert.equal(recovered.products.length, products.length);
  assert.equal(recovered.transactions.length, transactions.length);
  assert.equal(recovered.creditEntries.length, creditEntries.length);

  closeBolSakhiDatabase(recovered.db);
});

test('Phase P1.1 Case 9: IndexedDB unavailable, blocked, and QuotaExceededError are handled explicitly without wiping legacy data', async () => {
  const { products, transactions, creditEntries } = makeSampleShopRecords();
  const legacyStorage = createMemoryLocalStorage({
    [STORAGE_KEYS.products]: JSON.stringify(products),
    [STORAGE_KEYS.transactions]: JSON.stringify(transactions),
    [STORAGE_KEYS.credits]: JSON.stringify(creditEntries),
    [STORAGE_KEYS.isDemoData]: 'false',
    [STORAGE_KEYS.hasMixedDemoData]: 'false',
    [STORAGE_KEYS.speechLang]: 'en-IN',
  });

  // 9a. Unavailable IndexedDB (null factory) preserves legacy records read-safe
  const unavailable = await initializeShopPersistence({
    idbFactory: null,
    localStorage: legacyStorage,
  });
  assert.equal(unavailable.storageMode, 'fallback_readonly');
  assert.equal(unavailable.errorCode, 'unavailable');
  assert.equal(unavailable.migrationStatus, 'failed');
  assert.equal(unavailable.products.length, products.length);
  assert.equal(unavailable.transactions.length, transactions.length);
  assert.ok(unavailable.storageError?.includes('IndexedDB'));

  // 9b. Blocked database upgrade/open
  const blockedEnv = createMemoryIdbEnvironment({ blockedOnOpen: true });
  const blocked = await initializeShopPersistence({
    idbFactory: blockedEnv.factory,
    localStorage: legacyStorage,
  });
  assert.equal(blocked.storageMode, 'fallback_readonly');
  assert.equal(blocked.errorCode, 'blocked');
  assert.equal(blocked.products.length, products.length);
  assert.ok(blocked.storageError?.toLowerCase().includes('tab'));

  // 9c. QuotaExceededError during migration surfaces explicit error and leaves migration incomplete
  const quotaEnv = createMemoryIdbEnvironment({
    failOnPutNth: 2,
    putError: { name: 'QuotaExceededError', message: 'Quota exceeded', code: 22 },
  });
  const quotaRes = await initializeShopPersistence({
    idbFactory: quotaEnv.factory,
    localStorage: legacyStorage,
  });
  assert.equal(quotaRes.storageMode, 'fallback_readonly');
  assert.equal(quotaRes.errorCode, 'quota_exceeded');
  assert.equal(quotaRes.migrationStatus, 'failed');
  assert.ok(quotaRes.storageError?.toLowerCase().includes('quota'));
  closeBolSakhiDatabase(quotaRes.db);
});

test('Phase P1.1 Case 10: Legacy v1 JSON backup restores cleanly into IndexedDB', async () => {
  const idbEnv = createMemoryIdbEnvironment();
  const { products, transactions, creditEntries } = makeSampleShopRecords();

  const init = await initializeShopPersistence({
    idbFactory: idbEnv.factory,
    localStorage: createMemoryLocalStorage(),
  });
  assert.equal(init.isFirstLaunch, true);

  const v1Json = JSON.stringify(
    createBackupPayload({
      products,
      transactions,
      creditEntries,
      speechLang: 'hi-IN',
      isDemoData: false,
    })
  );
  const parsed = parseAndValidateBackup(v1Json);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) throw new Error('Expected backup validation to succeed');

  const persistRes = await persistShopStateToIndexedDb(
    init.db,
    {
      products: parsed.backup.products,
      transactions: parsed.backup.transactions,
      creditEntries: parsed.backup.creditEntries ?? [],
      isDemoData: parsed.backup.settings.isDemoData,
      hasMixedDemoData: false,
      speechLang: parsed.backup.settings.speechLang,
    },
    { markMigrationCompleted: true, source: 'backup_restore' }
  );
  assert.equal(persistRes.ok, true);
  closeBolSakhiDatabase(init.db);

  // Reopen and verify restored backup persists across restart
  const reopened = await initializeShopPersistence({
    idbFactory: idbEnv.factory,
    localStorage: createMemoryLocalStorage(),
  });
  assert.equal(reopened.products.length, products.length);
  assert.equal(reopened.transactions.length, transactions.length);
  assert.equal(reopened.creditEntries.length, creditEntries.length);
  assert.equal(reopened.transactions[0].unitCost, 68.5);
  assert.equal(reopened.speechLang, 'hi-IN');
  assert.equal(reopened.migrationMeta?.source, 'backup_restore');
  closeBolSakhiDatabase(reopened.db);
});

test('Phase P1.1 Case 11: Corrupted localStorage data triggers recovery mode without wiping corrupted keys', async () => {
  const idbEnv = createMemoryIdbEnvironment();
  const { products } = makeSampleShopRecords();

  const rawCorrupted = '{malformed-json';
  const legacyStorage = createMemoryLocalStorage({
    [STORAGE_KEYS.transactions]: rawCorrupted,
    [STORAGE_KEYS.products]: JSON.stringify(products),
    [STORAGE_KEYS.isDemoData]: 'false',
  });

  const init = await initializeShopPersistence({
    idbFactory: idbEnv.factory,
    localStorage: legacyStorage,
  });

  assert.equal(init.storageMode, 'legacy_corrupted_recovery');
  assert.equal(init.migrationStatus, 'corrupted_pending');
  assert.equal(init.corruptedRecords.length, 1);
  assert.equal(init.corruptedRecords[0].storageKey, STORAGE_KEYS.transactions);
  assert.deepEqual(init.corruptedKeys, [STORAGE_KEYS.transactions]);
  assert.equal(init.products.length, products.length);
  // Original corrupted string preserved untouched
  assert.equal(legacyStorage.getItem(STORAGE_KEYS.transactions), rawCorrupted);
  // Migration meta must NOT be marked completed
  const metaMap = idbEnv.inspectRawStore(INDEXEDDB_NAME, IDB_STORES.meta);
  assert.equal(metaMap?.get(META_KEYS.migrationV1), undefined);

  closeBolSakhiDatabase(init.db);
});

test('Phase P1.1 Case 12: Multi-store IndexedDB write rolls back atomically on mid-write failure', async () => {
  const idbEnv = createMemoryIdbEnvironment();
  const { products, transactions, creditEntries } = makeSampleShopRecords();

  const init = await initializeShopPersistence({
    idbFactory: idbEnv.factory,
    localStorage: createMemoryLocalStorage(),
  });
  const initialRes = await persistShopStateToIndexedDb(
    init.db,
    {
      products,
      transactions,
      creditEntries,
      isDemoData: false,
      hasMixedDemoData: false,
      speechLang: 'en-IN',
    },
    { markMigrationCompleted: true, source: 'recovery_action' }
  );
  assert.equal(initialRes.ok, true);

  // Inject failure partway through the next multi-store write (after clear + first 2 puts)
  idbEnv.setFailureConfig({
    failOnPutNth: 2,
    putError: { name: 'QuotaExceededError', message: 'Disk full mid-write', code: 22 },
  });

  const newProduct: Product = {
    ...products[0],
    id: 'prod-new',
    name: 'Sugar',
  };
  const failedWrite = await persistShopStateToIndexedDb(init.db, {
    products: [newProduct],
    transactions: [],
    creditEntries: [],
    isDemoData: false,
    hasMixedDemoData: false,
    speechLang: 'hi-IN',
  });

  assert.equal(failedWrite.ok, false);
  if (!failedWrite.ok) {
    assert.equal(failedWrite.code, 'quota_exceeded');
  }
  closeBolSakhiDatabase(init.db);

  // Reopen without failure injection and verify ALL stores rolled back intact to pre-failure state
  idbEnv.clearFailureConfig();
  const afterRollback = await initializeShopPersistence({
    idbFactory: idbEnv.factory,
    localStorage: createMemoryLocalStorage(),
  });
  assert.equal(afterRollback.products.length, products.length);
  assert.equal(afterRollback.transactions.length, transactions.length);
  assert.equal(afterRollback.creditEntries.length, creditEntries.length);
  assert.equal(afterRollback.speechLang, 'en-IN');
  assert.equal(afterRollback.products.some((p) => p.id === 'prod-new'), false);
  closeBolSakhiDatabase(afterRollback.db);
});
