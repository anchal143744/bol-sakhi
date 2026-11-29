import assert from 'node:assert/strict';
import test from 'node:test';
import { CreditEntry, Product, Transaction } from '../src/types/business';
import { parseBusinessCommand } from '../src/utils/commandParser';

const REF_DATE = new Date(2026, 10, 27, 15, 0, 0); // Nov 27, 2026 15:00 local

function daysAgoIso(daysAgo: number, hour = 11): string {
  const d = new Date(
    REF_DATE.getFullYear(),
    REF_DATE.getMonth(),
    REF_DATE.getDate() - daysAgo,
    hour,
    0,
    0
  );
  return d.toISOString();
}

function makeProduct(overrides: Partial<Product> & { id: string; name: string }): Product {
  return {
    aliases: [],
    unit: 'kg',
    pricePerUnit: 100,
    quantity: 20,
    lowStockThreshold: 5,
    category: 'Groceries',
    updatedAt: REF_DATE.toISOString(),
    ...overrides,
  };
}

function makeTx(
  overrides: Partial<Transaction> & { id: string; type: Transaction['type']; amount: number }
): Transaction {
  return {
    description: 'Test transaction',
    category:
      overrides.type === 'sale'
        ? 'Daily Counter Sale'
        : overrides.type === 'purchase'
        ? 'Stock Purchase'
        : 'Rent & Utilities',
    timestamp: daysAgoIso(0),
    source: 'manual',
    ...overrides,
  };
}

function makeCredit(
  overrides: Partial<CreditEntry> & {
    id: string;
    partyName: string;
    amount: number;
    direction: CreditEntry['direction'];
  }
): CreditEntry {
  return {
    status: 'pending',
    note: 'Udhaar khata entry',
    createdAt: daysAgoIso(2),
    source: 'manual',
    ...overrides,
  };
}

function assertReadOnly(outcome: ReturnType<typeof parseBusinessCommand>, label: string) {
  assert.equal(outcome.newTransaction, undefined, `${label} must not produce newTransaction`);
  assert.equal(outcome.inventoryDelta, undefined, `${label} must not produce inventoryDelta`);
  assert.equal(outcome.udhaarDraft, undefined, `${label} must not produce udhaarDraft`);
  assert.notEqual(
    outcome.requiresConfirmation,
    true,
    `${label} must not open write confirmation`
  );
}

function buildSampleShop() {
  const products: Product[] = [
    makeProduct({
      id: 'prod-rice',
      name: 'Basmati Rice',
      hindiName: 'बासमती चावल',
      aliases: ['rice', 'chawal', 'basmati'],
      unit: 'kg',
      pricePerUnit: 75,
      costPrice: 60,
      quantity: 14,
      lowStockThreshold: 5,
    }),
    makeProduct({
      id: 'prod-milk',
      name: 'Amul Milk',
      hindiName: 'अमूल दूध',
      aliases: ['milk', 'doodh'],
      unit: 'packet',
      pricePerUnit: 30,
      costPrice: 26,
      quantity: 3,
      lowStockThreshold: 6,
    }),
    makeProduct({
      id: 'prod-salt',
      name: 'Tata Salt',
      hindiName: 'नमक',
      aliases: ['salt', 'namak'],
      unit: 'packet',
      pricePerUnit: 25,
      quantity: 0,
      lowStockThreshold: 4,
    }),
  ];

  const transactions: Transaction[] = [
    // Today (daysAgo 0): 2 sales (300 + 150 = 450), 1 purchase (500), 1 expense (120)
    makeTx({
      id: 'tx-t1',
      type: 'sale',
      amount: 300,
      productId: 'prod-rice',
      itemName: 'Basmati Rice',
      quantity: 4,
      unit: 'kg',
      unitCost: 60,
      timestamp: daysAgoIso(0, 10),
    }),
    makeTx({
      id: 'tx-t2',
      type: 'sale',
      amount: 150,
      productId: 'prod-milk',
      itemName: 'Amul Milk',
      quantity: 5,
      unit: 'packet',
      unitCost: 26,
      timestamp: daysAgoIso(0, 12),
    }),
    makeTx({
      id: 'tx-t3',
      type: 'purchase',
      amount: 500,
      category: 'Stock Purchase',
      description: 'Restocked rice',
      timestamp: daysAgoIso(0, 9),
    }),
    makeTx({
      id: 'tx-t4',
      type: 'expense',
      amount: 120,
      category: 'Electricity',
      description: 'Shop electricity',
      timestamp: daysAgoIso(0, 13),
    }),
    // Yesterday (daysAgo 1): 1 sale (225 rice), 1 unlinked counter sale (100), 1 expense (80)
    makeTx({
      id: 'tx-y1',
      type: 'sale',
      amount: 225,
      productId: 'prod-rice',
      itemName: 'Basmati Rice',
      quantity: 3,
      unit: 'kg',
      unitCost: 60,
      timestamp: daysAgoIso(1, 14),
    }),
    makeTx({
      id: 'tx-y2',
      type: 'sale',
      amount: 100,
      description: 'Loose counter sale',
      timestamp: daysAgoIso(1, 16),
    }),
    makeTx({
      id: 'tx-y3',
      type: 'expense',
      amount: 80,
      category: 'Packaging',
      description: 'Carry bags',
      timestamp: daysAgoIso(1, 17),
    }),
    // Prior 7 days (daysAgo 9): 1 sale (500)
    makeTx({
      id: 'tx-p1',
      type: 'sale',
      amount: 500,
      productId: 'prod-rice',
      itemName: 'Basmati Rice',
      quantity: 6,
      unit: 'kg',
      unitCost: 60,
      timestamp: daysAgoIso(9, 11),
    }),
  ];

  const creditEntries: CreditEntry[] = [
    makeCredit({
      id: 'c-aman-1',
      partyName: 'Aman',
      amount: 450,
      direction: 'owed_to_shop',
      status: 'pending',
      createdAt: daysAgoIso(8),
    }),
    makeCredit({
      id: 'c-aman-2',
      partyName: 'Aman',
      amount: 200,
      direction: 'owed_to_shop',
      status: 'paid',
      createdAt: daysAgoIso(10),
      paidAt: daysAgoIso(2),
    }),
    makeCredit({
      id: 'c-meena-1',
      partyName: 'Meena',
      amount: 300,
      direction: 'owed_to_shop',
      status: 'paid',
      createdAt: daysAgoIso(5),
      paidAt: daysAgoIso(1),
    }),
    makeCredit({
      id: 'c-supplier-1',
      partyName: 'Sharma Wholesalers',
      amount: 900,
      direction: 'owed_by_shop',
      status: 'pending',
      createdAt: daysAgoIso(3),
    }),
  ];

  return { products, transactions, creditEntries };
}

test('Phase 6C: Resolves read-only business queries accurately with financial & inventory integrity', () => {
  const { products, transactions, creditEntries } = buildSampleShop();

  // Today sales: ₹450 across 2 sales (pending Udhaar ₹450 NOT added to sales!)
  const todaySales = parseBusinessCommand(
    'How much did I sell today?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(todaySales.ok, true);
  assert.equal(todaySales.intent, 'query_earnings');
  assert.match(todaySales.title, /Today's Sales: ₹450 \(2 sales\)/);
  assert.match(todaySales.detail, /Stock Purchases: ₹500 \(separate\)/);
  assert.ok((todaySales.followUpSuggestions?.length ?? 0) >= 2);
  assertReadOnly(todaySales, 'todaySales');

  // Stock purchases vs operating expenses separation
  const spendOnStock = parseBusinessCommand(
    'How much did I spend on stock today?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(spendOnStock.ok, true);
  assert.match(spendOnStock.title, /Today's Stock Purchases: ₹500/);
  assert.match(spendOnStock.detail, /Operating Expenses: ₹120 \(separate\)/);
  assertReadOnly(spendOnStock, 'spendOnStock');

  // Net Cash Flow vs Profit separation
  const cashFlow = parseBusinessCommand(
    'What is my cash flow today?',
    products,
    transactions,
    'manual',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(cashFlow.ok, true);
  // Cash flow today = 450 - 500 - 120 = -170
  assert.match(cashFlow.title, /Today's Net Cash Flow: -₹170/);
  assertReadOnly(cashFlow, 'cashFlow');

  // Today 100% cost-covered profit: Sales 450, COGS (240 + 130 = 370), Gross = 80, OpExp = 120, Net = -40
  const todayProfit = parseBusinessCommand(
    'What is my net profit today?',
    products,
    transactions,
    'manual',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(todayProfit.ok, true);
  assert.match(todayProfit.title, /Net Profit: -₹40 · Gross Profit ₹80/);
  assertReadOnly(todayProfit, 'todayProfit');

  // Yesterday partial cost coverage due to unlinked ₹100 sale (225 covered of 325 = 69.2%)
  const yesterdayCoverage = parseBusinessCommand(
    'What is my cost coverage yesterday?',
    products,
    transactions,
    'manual',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(yesterdayCoverage.ok, true);
  assert.match(yesterdayCoverage.title, /Yesterday's Cost Coverage: 69% \(1\/2 sales\)/);
  assertReadOnly(yesterdayCoverage, 'yesterdayCoverage');

  // Low-stock and out-of-stock queries
  const outStock = parseBusinessCommand(
    'Which items are out of stock?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(outStock.ok, true);
  assert.equal(outStock.intent, 'query_stock');
  assert.match(outStock.title, /1 out-of-stock product/);
  assert.match(outStock.detail, /Tata Salt/);
  assertReadOnly(outStock, 'outStock');

  // Top expense category
  const topExpense = parseBusinessCommand(
    'Where did I spend the most?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(topExpense.ok, true);
  assert.match(topExpense.title, /Top expense \(7 days\): Electricity \(₹120\)/);
  assertReadOnly(topExpense, 'topExpense');
});

test('Phase 6C: Product contextual follow-ups ("What sold the most?" -> "How much is left?" -> "Show recorded sales for it")', () => {
  const { products, transactions, creditEntries } = buildSampleShop();

  const topSelling = parseBusinessCommand(
    'What sold the most?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(topSelling.ok, true);
  assert.match(topSelling.title, /Top product \(7 days\): Basmati Rice \(₹525\)/);
  // Excludes ₹100 unlinked counter sale with explicit caveat
  assert.match(topSelling.detail, /excludes ₹100 in unlinked counter sales/i);
  assert.equal(topSelling.updatedContext?.lastProductId, 'prod-rice');
  assert.equal(topSelling.updatedContext?.lastQueryTopic, 'products');
  assertReadOnly(topSelling, 'topSelling');

  // Follow-up 1: "How much is left?" -> resolves to Basmati Rice
  const howMuchLeft = parseBusinessCommand(
    'How much is left?',
    products,
    transactions,
    'manual',
    topSelling.updatedContext,
    creditEntries,
    REF_DATE
  );
  assert.equal(howMuchLeft.ok, true);
  assert.equal(howMuchLeft.intent, 'query_stock');
  assert.match(howMuchLeft.title, /Basmati Rice: 14 kg left/);
  assertReadOnly(howMuchLeft, 'howMuchLeft');

  // Follow-up 2: "Show recorded sales for it" -> resolves to Basmati Rice sales
  const recordedForIt = parseBusinessCommand(
    'Show recorded sales for it',
    products,
    transactions,
    'manual',
    howMuchLeft.updatedContext,
    creditEntries,
    REF_DATE
  );
  assert.equal(recordedForIt.ok, true);
  assert.equal(recordedForIt.intent, 'query_earnings');
  assert.match(recordedForIt.title, /Basmati Rice 7-day sales: ₹525/);
  assertReadOnly(recordedForIt, 'recordedForIt');
});

test('Phase 6C: Time-period contextual follow-ups across sales and expenses', () => {
  const { products, transactions, creditEntries } = buildSampleShop();

  const todaySales = parseBusinessCommand(
    'How much did I sell today?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(todaySales.updatedContext?.lastQueryTopic, 'sales');

  // Follow-up: "Yesterday?" -> yesterday's sales (225 + 100 = 325 across 2 sales)
  const yesterdaySales = parseBusinessCommand(
    'Yesterday?',
    products,
    transactions,
    'manual',
    todaySales.updatedContext,
    creditEntries,
    REF_DATE
  );
  assert.equal(yesterdaySales.ok, true);
  assert.match(yesterdaySales.title, /Yesterday's Sales: ₹325 \(2 sales\)/);
  assertReadOnly(yesterdaySales, 'yesterdaySales');

  // Switch to expenses, then ask "Yesterday?" -> yesterday's expenses (₹80)
  const todayExpenses = parseBusinessCommand(
    "Today's expenses?",
    products,
    transactions,
    'manual',
    yesterdaySales.updatedContext,
    creditEntries,
    REF_DATE
  );
  assert.equal(todayExpenses.ok, true);
  assert.match(todayExpenses.title, /Today's Operating Expenses: ₹120/);

  const yesterdayExpenses = parseBusinessCommand(
    'Yesterday?',
    products,
    transactions,
    'manual',
    todayExpenses.updatedContext,
    creditEntries,
    REF_DATE
  );
  assert.equal(yesterdayExpenses.ok, true);
  assert.match(yesterdayExpenses.title, /Yesterday's Operating Expenses: ₹80/);
  assertReadOnly(yesterdayExpenses, 'yesterdayExpenses');
});

test('Phase 6C: Party credit context ("How much does Aman owe?" -> "Did he pay anything?") and Khata queries', () => {
  const { products, transactions, creditEntries } = buildSampleShop();

  const amanOwe = parseBusinessCommand(
    'How much does Aman owe?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(amanOwe.ok, true);
  assert.equal(amanOwe.intent, 'query_credit');
  assert.match(amanOwe.title, /Aman owes ₹450/);
  assert.equal(amanOwe.updatedContext?.lastPartyName, 'Aman');
  assert.equal(amanOwe.updatedContext?.lastQueryTopic, 'credit');
  assertReadOnly(amanOwe, 'amanOwe');

  // Follow-up pronoun "he" resolves to Aman and checks paid/settled entries
  const didHePay = parseBusinessCommand(
    'Did he pay anything?',
    products,
    transactions,
    'manual',
    amanOwe.updatedContext,
    creditEntries,
    REF_DATE
  );
  assert.equal(didHePay.ok, true);
  assert.equal(didHePay.intent, 'query_credit');
  assert.match(didHePay.title, /Aman settled ₹200 \(1 entry\)/);
  assert.match(didHePay.detail, /₹450 pending/);
  assertReadOnly(didHePay, 'didHePay');

  // General credit queries
  const pendingOverview = parseBusinessCommand(
    'Mere paise kitne pending hain?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(pendingOverview.ok, true);
  assert.equal(pendingOverview.intent, 'query_credit');
  assert.match(pendingOverview.title, /Pending Udhaar: ₹450 Lena · ₹900 Dena/);
  assertReadOnly(pendingOverview, 'pendingOverview');

  const supplierDena = parseBusinessCommand(
    'How much do I owe suppliers?',
    products,
    transactions,
    'manual',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(supplierDena.ok, true);
  assert.match(supplierDena.title, /Shop owes \(Dena\): ₹900 across 1 entry/);
  assert.match(supplierDena.detail, /Sharma Wholesalers/);
  assertReadOnly(supplierDena, 'supplierDena');

  const settlements = parseBusinessCommand(
    'Show settlements',
    products,
    transactions,
    'manual',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(settlements.ok, true);
  assert.match(settlements.title, /2 settled Khata entries/);
  assertReadOnly(settlements, 'settlements');
});

test('Phase 6C: Ambiguous follow-ups ask safely and resolve cleanly when clarified', () => {
  const { products, transactions, creditEntries } = buildSampleShop();

  // Bare "Yesterday?" with no context asks for metric instead of guessing
  const bareYesterday = parseBusinessCommand(
    'Yesterday?',
    products,
    transactions,
    'manual',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(bareYesterday.ok, false);
  assert.equal(bareYesterday.updatedContext?.pendingClarification, 'metric');
  assert.equal(bareYesterday.updatedContext?.lastTimePeriod, 'yesterday');
  assert.ok((bareYesterday.followUpSuggestions?.length ?? 0) >= 3);
  assertReadOnly(bareYesterday, 'bareYesterday');

  // Replying "Sales" resolves yesterday's sales cleanly
  const clarifiedSales = parseBusinessCommand(
    'Sales',
    products,
    transactions,
    'manual',
    bareYesterday.updatedContext,
    creditEntries,
    REF_DATE
  );
  assert.equal(clarifiedSales.ok, true);
  assert.match(clarifiedSales.title, /Yesterday's Sales: ₹325/);

  // Bare "Did he pay anything?" with no prior party asks safely
  const barePronoun = parseBusinessCommand(
    'Did he pay anything?',
    products,
    transactions,
    'manual',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(barePronoun.ok, false);
  assert.equal(barePronoun.updatedContext?.pendingClarification, 'party');
  assertReadOnly(barePronoun, 'barePronoun');

  // Replying "Aman" resolves Aman's Khata status
  const clarifiedParty = parseBusinessCommand(
    'Aman',
    products,
    transactions,
    'manual',
    barePronoun.updatedContext,
    creditEntries,
    REF_DATE
  );
  assert.equal(clarifiedParty.ok, true);
  assert.match(clarifiedParty.title, /Aman owes ₹450/);

  // Bare "How much is left?" with no prior product asks safely
  const bareLeft = parseBusinessCommand(
    'How much is left?',
    products,
    transactions,
    'manual',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(bareLeft.ok, false);
  assert.equal(bareLeft.updatedContext?.pendingClarification, 'product');
  assertReadOnly(bareLeft, 'bareLeft');

  // Replying "Chawal" resolves Basmati Rice stock
  const clarifiedProduct = parseBusinessCommand(
    'Chawal',
    products,
    transactions,
    'manual',
    bareLeft.updatedContext,
    creditEntries,
    REF_DATE
  );
  assert.equal(clarifiedProduct.ok, true);
  assert.match(clarifiedProduct.title, /Basmati Rice: 14 kg left/);
});

test('Phase 6C: Context expires after 10 minutes and topic switching invalidates stale entities', () => {
  const { products, transactions, creditEntries } = buildSampleShop();

  const amanOwe = parseBusinessCommand(
    'How much does Aman owe?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(amanOwe.updatedContext?.lastPartyName, 'Aman');

  // Switching topic to today's sales clears lastPartyName so "Did he pay anything?" does not leak Aman
  const switchToSales = parseBusinessCommand(
    'How much did I sell today?',
    products,
    transactions,
    'manual',
    amanOwe.updatedContext,
    creditEntries,
    REF_DATE
  );
  assert.equal(switchToSales.updatedContext?.lastQueryTopic, 'sales');
  assert.equal(switchToSales.updatedContext?.lastPartyName, undefined);

  const stalePartyCheck = parseBusinessCommand(
    'Did he pay anything?',
    products,
    transactions,
    'manual',
    switchToSales.updatedContext,
    creditEntries,
    REF_DATE
  );
  assert.equal(stalePartyCheck.ok, false);
  assert.match(stalePartyCheck.title, /Which customer or supplier/i);

  // Stale context (> 10 minutes old) is ignored
  const expiredContext = {
    ...amanOwe.updatedContext,
    lastTimestamp: REF_DATE.getTime() - 11 * 60 * 1000,
  };
  const expiredFollowUp = parseBusinessCommand(
    'Did he pay anything?',
    products,
    transactions,
    'manual',
    expiredContext,
    creditEntries,
    REF_DATE
  );
  assert.equal(expiredFollowUp.ok, false);
  assert.equal(expiredFollowUp.updatedContext?.pendingClarification, 'party');
});

test('Phase 6C: Missing data and unsupported queries never fabricate figures or execute writes', () => {
  const emptyProducts: Product[] = [];
  const emptyTxs: Transaction[] = [];
  const emptyCredit: CreditEntry[] = [];

  // Empty shop profit query states profit unavailable honestly
  const emptyProfit = parseBusinessCommand(
    'What is my profit today?',
    emptyProducts,
    emptyTxs,
    'voice',
    undefined,
    emptyCredit,
    REF_DATE
  );
  assert.equal(emptyProfit.ok, true);
  assert.match(emptyProfit.title, /Profit unavailable/i);
  assert.match(emptyProfit.title, /Sales: ₹0/);
  assertReadOnly(emptyProfit, 'emptyProfit');

  // Comparison without prior baseline refuses to fabricate % growth
  const noBaselineCompare = parseBusinessCommand(
    'Compare sales to last week',
    emptyProducts,
    [makeTx({ id: 's1', type: 'sale', amount: 400, timestamp: daysAgoIso(0) })],
    'manual',
    undefined,
    emptyCredit,
    REF_DATE
  );
  assert.equal(noBaselineCompare.ok, true);
  assert.match(noBaselineCompare.title, /No prior 7-day data to compare/i);
  assertReadOnly(noBaselineCompare, 'noBaselineCompare');

  // Unsupported non-business command fails safely without mutation
  const unsupported = parseBusinessCommand(
    'Play Bollywood songs please',
    emptyProducts,
    emptyTxs,
    'voice',
    undefined,
    emptyCredit,
    REF_DATE
  );
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.intent, 'unknown');
  assertReadOnly(unsupported, 'unsupported');
});

test('Phase 6C: Multilingual Hindi, Hinglish, and Punjabi questions resolve accurately', () => {
  const { products, transactions, creditEntries } = buildSampleShop();

  const punjabiTodaySales = parseBusinessCommand(
    'Ajj kinni sale hoi?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(punjabiTodaySales.ok, true);
  assert.match(punjabiTodaySales.title, /Today's Sales: ₹450 \(2 sales\)/);
  assertReadOnly(punjabiTodaySales, 'punjabiTodaySales');

  const punjabiYesterdaySales = parseBusinessCommand(
    'Kal kinni sale hoi?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(punjabiYesterdaySales.ok, true);
  assert.match(punjabiYesterdaySales.title, /Yesterday's Sales: ₹325 \(2 sales\)/);

  const punjabiStock = parseBusinessCommand(
    'Chawal kinne bache?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(punjabiStock.ok, true);
  assert.match(punjabiStock.title, /Basmati Rice: 14 kg left/);

  const punjabiCredit = parseBusinessCommand(
    'Aman da udhaar kina hai?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(punjabiCredit.ok, true);
  assert.match(punjabiCredit.title, /Aman owes ₹450/);

  const punjabiComparison = parseBusinessCommand(
    'Pichhle hafte naalo sale vadhi?',
    products,
    transactions,
    'voice',
    undefined,
    creditEntries,
    REF_DATE
  );
  assert.equal(punjabiComparison.ok, true);
  // Current 7d sales = 450 + 325 = 775 vs prior 7d = 500 -> +55%
  assert.match(punjabiComparison.title, /up 55%/i);
  assertReadOnly(punjabiComparison, 'punjabiComparison');
});
