import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialProducts, createInitialTransactions } from '../src/data/initialData';
import { CreditEntry, Product, Transaction } from '../src/types/business';
import { createBackupPayload, parseAndValidateBackup } from '../src/utils/backup';
import { extractNumberEntities, parseBusinessCommand } from '../src/utils/commandParser';
import {
  buildEmptyShopState,
  buildResetDemoState,
  deleteTransactionSafely,
  settleCreditEntrySafely,
  undoTransactionDeletionSafely,
} from '../src/utils/creditLedger';
import { calculateFinancialSummary } from '../src/utils/financialSummary';
import { applyStockDelta } from '../src/utils/inventoryIntegrity';
import {
  loadBusinessStorage,
  STORAGE_KEYS,
  StorageLike,
  writeStorageSafely,
} from '../src/utils/storage';

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  public throwOnGet = false;
  public throwOnSet = false;

  constructor(initial?: Record<string, string>) {
    if (initial) {
      for (const [k, v] of Object.entries(initial)) {
        this.map.set(k, v);
      }
    }
  }

  getItem(key: string): string | null {
    if (this.throwOnGet) {
      throw new Error('SecurityError: storage blocked');
    }
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    if (this.throwOnSet) {
      throw new Error('QuotaExceededError: storage quota exceeded');
    }
    this.map.set(key, value);
  }

  peek(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
}

test('1. Stock question parsing does not misclassify as Udhaar and keeps real Udhaar intact', () => {
  const products = createInitialProducts();
  const transactions = createInitialTransactions();

  const stockQueries = [
    'Chawal ka stock kitna baki hai?',
    'Kitna chawal bacha hai?',
    'How much rice is left?',
    'Chawal ki inventory kitni hai?',
  ];

  for (const query of stockQueries) {
    const res = parseBusinessCommand(query, products, transactions, 'voice');
    assert.equal(res.ok, true, `Expected ok=true for "${query}"`);
    assert.equal(res.intent, 'query_stock', `Expected query_stock for "${query}", got ${res.intent}`);
    assert.match(res.title, /Basmati Rice/i);
    assert.match(res.title, /18 kg left/i);
  }

  const realUdhaarCases = [
    { input: 'Ramesh ka 500 baki hai', party: 'Ramesh', amount: 500 },
    { input: 'Ramesh ko 500 ka udhaar diya', party: 'Ramesh', amount: 500 },
    { input: 'Ramesh ka kitna baki hai?', party: 'Ramesh', amount: undefined },
    { input: 'Customer ke paise baaki hain', party: 'Customer', amount: undefined },
  ];

  for (const tc of realUdhaarCases) {
    const res = parseBusinessCommand(tc.input, products, transactions, 'voice');
    assert.equal(res.ok, true, `Expected ok=true for "${tc.input}"`);
    assert.equal(res.intent, 'udhaar', `Expected udhaar for "${tc.input}", got ${res.intent}`);
    assert.ok(res.udhaarDraft, `Expected udhaarDraft for "${tc.input}"`);
    assert.equal(res.udhaarDraft.partyName, tc.party);
    assert.equal(res.udhaarDraft.amount, tc.amount);
  }
});

test('2. Compound Hindi numbers parse accurately without unsafe merging', () => {
  const products = createInitialProducts();
  const transactions = createInitialTransactions();

  const entities = extractNumberEntities('2 hazaar 500 rupaye');
  assert.equal(entities.length, 1);
  assert.equal(entities[0].value, 2500);
  assert.equal(entities[0].role, 'currency');

  const saleCompound = parseBusinessCommand(
    '2 hazaar 500 rupaye ka samaan becha',
    products,
    transactions,
    'voice'
  );
  assert.equal(saleCompound.ok, true);
  assert.equal(saleCompound.intent, 'sale');
  assert.equal(saleCompound.newTransaction?.amount, 2500);

  const saleNumeric = parseBusinessCommand('2500 rupaye becha', products, transactions, 'voice');
  assert.equal(saleNumeric.ok, true);
  assert.equal(saleNumeric.intent, 'sale');
  assert.equal(saleNumeric.newTransaction?.amount, 2500);

  const saleLakh = parseBusinessCommand('1 lakh 25 hazaar ka sale', products, transactions, 'voice');
  assert.equal(saleLakh.ok, true);
  assert.equal(saleLakh.intent, 'sale');
  assert.equal(saleLakh.newTransaction?.amount, 125000);

  const saleLakhHundred = parseBusinessCommand(
    '1 lakh 25 hazaar 500 rupaye ka samaan becha',
    products,
    transactions,
    'voice'
  );
  assert.equal(saleLakhHundred.ok, true);
  assert.equal(saleLakhHundred.intent, 'sale');
  assert.equal(saleLakhHundred.newTransaction?.amount, 125500);

  const expense = parseBusinessCommand('500 rupaye ka kharcha', products, transactions, 'voice');
  assert.equal(expense.ok, true);
  assert.equal(expense.intent, 'expense');
  assert.equal(expense.newTransaction?.amount, 500);

  // Safety checks: quantity must not merge into subsequent currency, and invalid larger numbers must not merge
  const qtyPlusPrice = parseBusinessCommand('Sold 2 kg rice 500', products, transactions, 'voice');
  assert.equal(qtyPlusPrice.ok, true);
  assert.equal(qtyPlusPrice.intent, 'sale');
  assert.equal(qtyPlusPrice.newTransaction?.quantity, 2);
  assert.equal(qtyPlusPrice.newTransaction?.amount, 500);

  const invalidScaleOrder = extractNumberEntities('2 hazaar 3000 rupaye');
  assert.equal(invalidScaleOrder.length, 2);
  assert.equal(invalidScaleOrder[0].value, 2000);
  assert.equal(invalidScaleOrder[1].value, 3000);
});

test('3. Expense, purchase, sales, and profit query priorities remain distinct and honest', () => {
  const products = createInitialProducts();
  const transactions = createInitialTransactions();

  const hindiExpense = parseBusinessCommand('Aaj kitna kharcha hua?', products, transactions, 'voice');
  assert.equal(hindiExpense.ok, true);
  assert.equal(hindiExpense.intent, 'query_earnings');
  assert.match(hindiExpense.title, /^Today's Operating Expenses: ₹180/);
  assert.match(hindiExpense.detail, /Inventory Purchases: ₹450 \(separate\)/);

  const englishExpense = parseBusinessCommand("Today's expenses?", products, transactions, 'voice');
  assert.equal(englishExpense.ok, true);
  assert.equal(englishExpense.intent, 'query_earnings');
  assert.match(englishExpense.title, /^Today's Operating Expenses: ₹180/);

  const purchaseQuery = parseBusinessCommand('Kitna stock kharida?', products, transactions, 'voice');
  assert.equal(purchaseQuery.ok, true);
  assert.equal(purchaseQuery.intent, 'query_earnings');
  assert.match(purchaseQuery.title, /^Today's Stock Purchases: ₹450/);
  assert.match(purchaseQuery.detail, /Operating Expenses: ₹180 \(separate\)/);

  const salesQuery = parseBusinessCommand('Total sales kitni hui?', products, transactions, 'voice');
  assert.equal(salesQuery.ok, true);
  assert.equal(salesQuery.intent, 'query_earnings');
  assert.match(salesQuery.title, /^Today's Sales: ₹2,340/);

  const profitQuery = parseBusinessCommand('Kitna munafa hoya aaj?', products, transactions, 'voice');
  assert.equal(profitQuery.ok, true);
  assert.equal(profitQuery.intent, 'query_earnings');
  assert.match(profitQuery.title, /Profit/i);
});

test('4. Empty shop start and demo reset produce clean non-mixed states', () => {
  const empty = buildEmptyShopState();
  assert.equal(empty.transactions.length, 0);
  assert.equal(empty.products.length, 0);
  assert.equal(empty.creditEntries.length, 0);
  assert.equal(empty.isDemoData, false);
  assert.equal(empty.hasMixedDemoData, false);

  const demo = buildResetDemoState();
  assert.ok(demo.products.length > 0);
  assert.ok(demo.transactions.length > 0);
  assert.equal(demo.creditEntries.length, 0);
  assert.equal(demo.isDemoData, true);
  assert.equal(demo.hasMixedDemoData, false);
});

test('5. Credit settlement reversal on transaction deletion and Undo restoration', () => {
  const products = createInitialProducts();
  const initialTransactions: Transaction[] = [];
  const pendingRamesh: CreditEntry = {
    id: 'cred-1',
    partyName: 'Ramesh',
    amount: 500,
    direction: 'owed_to_shop',
    status: 'pending',
    note: 'Ramesh grocery credit',
    createdAt: new Date().toISOString(),
    source: 'voice',
  };
  const unrelatedEntry: CreditEntry = {
    id: 'cred-2',
    partyName: 'Sita',
    amount: 300,
    direction: 'owed_to_shop',
    status: 'pending',
    note: 'Sita credit',
    createdAt: new Date().toISOString(),
    source: 'manual',
  };

  // Settle Ramesh's entry with a linked sale transaction
  const settled = settleCreditEntrySafely({
    creditEntries: [pendingRamesh, unrelatedEntry],
    transactions: initialTransactions,
    creditId: 'cred-1',
    settlementMode: 'sale',
    nowIso: '2026-11-27T10:00:00.000Z',
    txId: 'tx-settle-1',
  });
  assert.equal(settled.ok, true);
  assert.equal(settled.settledEntry.status, 'paid');
  assert.equal(settled.settledEntry.settledTransactionId, 'tx-settle-1');
  assert.equal(settled.transactions.length, 1);
  assert.equal(calculateFinancialSummary(settled.transactions).salesRevenue, 500);

  // Prevent duplicate settlement of already-paid credit entry
  const duplicateSettle = settleCreditEntrySafely({
    creditEntries: settled.creditEntries,
    transactions: settled.transactions,
    creditId: 'cred-1',
    settlementMode: 'sale',
  });
  assert.equal(duplicateSettle.ok, false);
  if (!duplicateSettle.ok) {
    assert.equal(duplicateSettle.reason, 'already_paid');
  }

  // Deleting settlement transaction reverts Ramesh's credit back to pending while leaving Sita intact
  const deleted = deleteTransactionSafely({
    transactions: settled.transactions,
    products,
    creditEntries: settled.creditEntries,
    transactionId: 'tx-settle-1',
  });
  assert.ok(deleted);
  assert.equal(deleted.transactions.length, 0);
  assert.equal(calculateFinancialSummary(deleted.transactions).salesRevenue, 0);
  assert.equal(deleted.revertedCredits.length, 1);

  const revertedRamesh = deleted.creditEntries.find((c) => c.id === 'cred-1');
  assert.ok(revertedRamesh);
  assert.equal(revertedRamesh.status, 'pending');
  assert.equal(revertedRamesh.paidAt, undefined);
  assert.equal(revertedRamesh.settledTransactionId, undefined);

  const untouchedSita = deleted.creditEntries.find((c) => c.id === 'cred-2');
  assert.deepEqual(untouchedSita, unrelatedEntry);

  // Undo deletion restores transaction and restores paid credit status + link
  const undone = undoTransactionDeletionSafely({
    transactions: deleted.transactions,
    products: deleted.products,
    creditEntries: deleted.creditEntries,
    deletedTx: deleted.deletedTx,
    productQtyDelta: deleted.productQtyDelta,
    revertedCredits: deleted.revertedCredits,
  });
  assert.equal(undone.transactions.length, 1);
  assert.equal(undone.transactions[0].id, 'tx-settle-1');
  const restoredRamesh = undone.creditEntries.find((c) => c.id === 'cred-1');
  assert.ok(restoredRamesh);
  assert.equal(restoredRamesh.status, 'paid');
  assert.equal(restoredRamesh.paidAt, '2026-11-27T10:00:00.000Z');
  assert.equal(restoredRamesh.settledTransactionId, 'tx-settle-1');
});

test('6. Product quantity in Udhaar commands estimates safely without silently deducting stock', () => {
  const products = createInitialProducts();
  const transactions = createInitialTransactions();

  const riceUdhaar = parseBusinessCommand(
    'Ramesh ko 2 kilo chawal udhaar diya',
    products,
    transactions,
    'voice'
  );
  assert.equal(riceUdhaar.ok, true);
  assert.equal(riceUdhaar.intent, 'udhaar');
  assert.equal(riceUdhaar.requiresConfirmation, true);
  assert.equal(riceUdhaar.inventoryDelta, undefined);
  assert.ok(riceUdhaar.udhaarDraft);
  assert.equal(riceUdhaar.udhaarDraft.partyName, 'Ramesh');
  assert.equal(riceUdhaar.udhaarDraft.direction, 'owed_to_shop');
  assert.equal(riceUdhaar.udhaarDraft.productId, 'prod-rice');
  assert.equal(riceUdhaar.udhaarDraft.productName, 'Basmati Rice');
  assert.equal(riceUdhaar.udhaarDraft.quantity, 2);
  assert.equal(riceUdhaar.udhaarDraft.unit, 'kg');
  assert.equal(riceUdhaar.udhaarDraft.amount, 150);
  assert.equal(riceUdhaar.udhaarDraft.estimatedAmount, true);
  assert.equal(riceUdhaar.udhaarDraft.availableStock, 18);
  assert.equal(riceUdhaar.udhaarDraft.deductStock, undefined);

  // Unit conversion: 500 gram rice => 0.5 kg => ₹37.5
  const halfKiloRice = parseBusinessCommand(
    'Ramesh ko 500 gram chawal udhaar diya',
    products,
    transactions,
    'voice'
  );
  assert.equal(halfKiloRice.ok, true);
  assert.equal(halfKiloRice.intent, 'udhaar');
  assert.equal(halfKiloRice.udhaarDraft?.quantity, 0.5);
  assert.equal(halfKiloRice.udhaarDraft?.unit, 'kg');
  assert.equal(halfKiloRice.udhaarDraft?.amount, 37.5);

  // Unmatched product: quantity 2 kg MUST NOT become ₹2 amount
  const unknownItemUdhaar = parseBusinessCommand(
    'Ramesh ko 2 kilo tamatar udhaar diya',
    products,
    transactions,
    'voice'
  );
  assert.equal(unknownItemUdhaar.ok, true);
  assert.equal(unknownItemUdhaar.intent, 'udhaar');
  assert.equal(unknownItemUdhaar.udhaarDraft?.productId, undefined);
  assert.equal(unknownItemUdhaar.udhaarDraft?.quantity, 2);
  assert.equal(unknownItemUdhaar.udhaarDraft?.unit, 'kg');
  assert.equal(unknownItemUdhaar.udhaarDraft?.amount, undefined);

  // Opt-in stock deduction behaves cleanly and is reversible
  const deducted = applyStockDelta(products, 'prod-rice', -2);
  assert.equal(deducted.actualDelta, -2);
  assert.equal(deducted.products.find((p) => p.id === 'prod-rice')?.quantity, 16);
  const restored = applyStockDelta(deducted.products, 'prod-rice', -deducted.actualDelta);
  assert.equal(restored.products.find((p) => p.id === 'prod-rice')?.quantity, 18);
});

test('7. Storage corruption protection, empty-shop persistence, and write/quota failure detection', () => {
  // True first launch loads demo data cleanly
  const firstLaunchStorage = new MemoryStorage();
  const firstLaunch = loadBusinessStorage(firstLaunchStorage);
  assert.equal(firstLaunch.isFirstLaunch, true);
  assert.equal(firstLaunch.isDemoData, true);
  assert.ok(firstLaunch.products.length > 0);
  assert.equal(firstLaunch.corruptedRecords.length, 0);

  // Persisted empty shop does NOT revert to demo data
  const emptyShopStorage = new MemoryStorage({
    [STORAGE_KEYS.transactions]: '[]',
    [STORAGE_KEYS.products]: '[]',
    [STORAGE_KEYS.credits]: '[]',
    [STORAGE_KEYS.isDemoData]: 'false',
    [STORAGE_KEYS.hasMixedDemoData]: 'false',
  });
  const loadedEmpty = loadBusinessStorage(emptyShopStorage);
  assert.equal(loadedEmpty.isFirstLaunch, false);
  assert.equal(loadedEmpty.isDemoData, false);
  assert.equal(loadedEmpty.products.length, 0);
  assert.equal(loadedEmpty.transactions.length, 0);
  assert.equal(loadedEmpty.corruptedRecords.length, 0);

  // Malformed JSON and invalid format are flagged and raw data is protected from overwriting
  const rawCorruptedTx = '{broken-json';
  const rawBadProducts = '{"notAnArray":true}';
  const partialCredits = JSON.stringify([
    {
      id: 'cred-valid',
      partyName: 'Mohan',
      amount: 200,
      direction: 'owed_to_shop',
      status: 'pending',
      note: 'Milk',
      createdAt: '2026-11-27T08:00:00.000Z',
      source: 'manual',
    },
    { id: '', partyName: 'Broken', amount: -5 },
  ]);

  const corruptedStorage = new MemoryStorage({
    [STORAGE_KEYS.transactions]: rawCorruptedTx,
    [STORAGE_KEYS.products]: rawBadProducts,
    [STORAGE_KEYS.credits]: partialCredits,
    [STORAGE_KEYS.isDemoData]: 'false',
  });

  const loadedCorrupted = loadBusinessStorage(corruptedStorage);
  assert.equal(loadedCorrupted.isFirstLaunch, false);
  assert.equal(loadedCorrupted.corruptedRecords.length, 3);
  assert.equal(loadedCorrupted.corruptedRecords[0].reason, 'invalid_json');
  assert.equal(loadedCorrupted.corruptedRecords[1].reason, 'invalid_format');
  assert.equal(loadedCorrupted.corruptedRecords[2].reason, 'invalid_entries');
  assert.equal(loadedCorrupted.corruptedRecords[2].validCount, 1);
  assert.equal(loadedCorrupted.corruptedRecords[2].droppedCount, 1);

  const protectedKeys = new Set(loadedCorrupted.corruptedKeys);
  const blockedWrite = writeStorageSafely(
    corruptedStorage,
    STORAGE_KEYS.transactions,
    '[]',
    protectedKeys
  );
  assert.deepEqual(blockedWrite, { ok: true, skipped: true });
  assert.equal(corruptedStorage.peek(STORAGE_KEYS.transactions), rawCorruptedTx);

  // Quota/write error surfaces explicit failure
  const quotaStorage = new MemoryStorage();
  quotaStorage.throwOnSet = true;
  const quotaWrite = writeStorageSafely(quotaStorage, STORAGE_KEYS.transactions, '[]');
  assert.equal(quotaWrite.ok, false);
  if (!quotaWrite.ok) {
    assert.match(quotaWrite.error, /Could not save changes|storage/i);
  }

  // Blocked read surfaces explicit readError and protects keys
  const blockedReadStorage = new MemoryStorage();
  blockedReadStorage.throwOnGet = true;
  const blockedLoad = loadBusinessStorage(blockedReadStorage);
  assert.ok(blockedLoad.readError);
  assert.ok(blockedLoad.corruptedKeys.includes(STORAGE_KEYS.transactions));
});

test('8. Existing JSON backup payloads and legacy v1 backups restore cleanly', () => {
  const products: Product[] = [
    ...createInitialProducts(),
    {
      id: 'prod-no-cost',
      name: 'Loose Salt',
      aliases: ['salt', 'namak'],
      category: 'Spices',
      quantity: 10,
      unit: 'kg',
      pricePerUnit: 20,
      lowStockThreshold: 2,
      updatedAt: '2026-11-27T08:00:00.000Z',
    },
  ];
  const transactions = createInitialTransactions();
  const creditEntries: CreditEntry[] = [
    {
      id: 'cred-backup-1',
      partyName: 'Ramesh',
      amount: 150,
      direction: 'owed_to_shop',
      status: 'pending',
      note: '2 kg Rice',
      createdAt: '2026-11-27T09:00:00.000Z',
      source: 'voice',
    },
  ];

  const payload = createBackupPayload({
    products,
    transactions,
    creditEntries,
    speechLang: 'hi-IN',
    isDemoData: false,
  });

  const roundTrip = parseAndValidateBackup(JSON.stringify(payload));
  assert.equal(roundTrip.ok, true);
  if (roundTrip.ok) {
    assert.equal(roundTrip.backup.products.length, products.length);
    assert.equal(roundTrip.backup.transactions.length, transactions.length);
    assert.equal(roundTrip.backup.creditEntries?.length, 1);
    assert.equal(roundTrip.backup.settings.speechLang, 'hi-IN');
    assert.equal(
      roundTrip.backup.products.find((p) => p.id === 'prod-no-cost')?.costPrice,
      undefined
    );
  }

  // Legacy v1 backup without creditEntries field remains valid
  const legacyPayload = {
    app: 'Bol Sakhi',
    version: 1,
    exportedAt: '2026-10-01T10:00:00.000Z',
    settings: { speechLang: 'en-IN', isDemoData: false },
    products: [
      {
        id: 'legacy-p1',
        name: 'Sugar',
        aliases: ['sugar'],
        category: 'Grains',
        quantity: 5,
        unit: 'kg',
        pricePerUnit: 45,
        lowStockThreshold: 2,
        updatedAt: '2026-10-01T10:00:00.000Z',
      },
    ],
    transactions: [
      {
        id: 'legacy-t1',
        type: 'sale',
        amount: 90,
        category: 'Daily Counter Sale',
        description: 'Sold 2 kg Sugar',
        productId: 'legacy-p1',
        itemName: 'Sugar',
        quantity: 2,
        unit: 'kg',
        timestamp: '2026-10-01T10:05:00.000Z',
        source: 'manual',
      },
    ],
  };

  const legacyParsed = parseAndValidateBackup(JSON.stringify(legacyPayload));
  assert.equal(legacyParsed.ok, true);
  if (legacyParsed.ok) {
    assert.equal(legacyParsed.backup.creditEntries?.length, 0);
    assert.equal(legacyParsed.backup.products[0].costPrice, undefined);
  }
});
