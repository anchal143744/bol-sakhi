import assert from 'node:assert/strict';
import test from 'node:test';
import { CreditEntry, Product, Transaction } from '../src/types/business';
import {
  InsightPriority,
  runBusinessIntelligenceEngine,
} from '../src/utils/businessIntelligenceEngine';

const REF_DATE = new Date(2026, 10, 27, 14, 0, 0); // Nov 27, 2026 14:00 local

function daysAgoIso(daysAgo: number, hour = 11): string {
  const d = new Date(REF_DATE.getFullYear(), REF_DATE.getMonth(), REF_DATE.getDate() - daysAgo, hour, 0, 0);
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
    category: overrides.type === 'sale' ? 'General Sale' : overrides.type === 'purchase' ? 'Inventory Restock' : 'Misc',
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
    note: 'Udhaar entry',
    createdAt: daysAgoIso(1),
    source: 'manual',
    ...overrides,
  };
}

const PRIORITY_RANK: Record<InsightPriority, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

test('Phase 6B: Handles empty / insufficient data honestly without fabricating trends or profits', () => {
  const result = runBusinessIntelligenceEngine({
    transactions: [],
    products: [],
    creditEntries: [],
    referenceDate: REF_DATE,
  });

  assert.equal(result.pulse.status, 'learning');
  assert.equal(result.pulse.hasEnoughDataForTrends, false);
  assert.equal(result.salesPerformance.dataSufficiency, 'insufficient');
  assert.equal(result.salesPerformance.current7dSales, 0);
  assert.equal(result.salesPerformance.weekVsPriorWeek.hasPreviousData, false);
  assert.equal(result.salesPerformance.weekVsPriorWeek.percentChange, null);
  assert.equal(result.productIntelligence.hasComparableTrendBaseline, false);
  assert.equal(result.financialIntelligence.grossMarginPercent7d, null);
  assert.equal(result.financialIntelligence.last7Days.grossProfit, null);
  assert.equal(result.insights.length, 1);
  assert.equal(result.insights[0].id, 'insight-learning-empty');
  assert.equal(result.insights[0].dataSufficiency, 'insufficient');
});

test('Phase 6B: Sales performance distinguishes count vs revenue and suppresses percentages without prior baseline', () => {
  const rice = makeProduct({ id: 'p-rice', name: 'Basmati Rice', pricePerUnit: 120, costPrice: 95 });
  const transactions: Transaction[] = [
    makeTx({ id: 's1', type: 'sale', amount: 240, productId: 'p-rice', quantity: 2, unitCost: 95, timestamp: daysAgoIso(0, 10) }),
    makeTx({ id: 's2', type: 'sale', amount: 360, productId: 'p-rice', quantity: 3, unitCost: 95, timestamp: daysAgoIso(0, 12) }),
    makeTx({ id: 's3', type: 'sale', amount: 120, productId: 'p-rice', quantity: 1, unitCost: 95, timestamp: daysAgoIso(1, 16) }),
  ];

  const noBaseline = runBusinessIntelligenceEngine({
    transactions,
    products: [rice],
    referenceDate: REF_DATE,
  });

  assert.equal(noBaseline.salesPerformance.todaySaleCount, 2);
  assert.equal(noBaseline.salesPerformance.todaySales, 600);
  assert.equal(noBaseline.salesPerformance.yesterdaySaleCount, 1);
  assert.equal(noBaseline.salesPerformance.yesterdaySales, 120);
  assert.equal(noBaseline.salesPerformance.current7dSaleCount, 3);
  assert.equal(noBaseline.salesPerformance.current7dSales, 720);
  assert.equal(noBaseline.salesPerformance.weekVsPriorWeek.hasPreviousData, false);
  assert.equal(noBaseline.salesPerformance.weekVsPriorWeek.percentChange, null);
  assert.equal(noBaseline.pulse.hasEnoughDataForTrends, false);

  // Now add comparable prior 7-day sales (days 8..10 ago)
  const withBaseline = runBusinessIntelligenceEngine({
    transactions: [
      ...transactions,
      makeTx({ id: 'p1', type: 'sale', amount: 480, productId: 'p-rice', quantity: 4, unitCost: 95, timestamp: daysAgoIso(9, 13) }),
    ],
    products: [rice],
    referenceDate: REF_DATE,
  });

  assert.equal(withBaseline.salesPerformance.weekVsPriorWeek.hasPreviousData, true);
  assert.equal(withBaseline.salesPerformance.previous7dSales, 480);
  assert.equal(withBaseline.salesPerformance.weekVsPriorWeek.percentChange, 50);
  assert.equal(withBaseline.pulse.hasEnoughDataForTrends, true);
  assert.equal(withBaseline.pulse.status, 'growing');
});

test('Phase 6B: Inventory intelligence flags out-of-stock, low-stock using custom thresholds, and fast-moving attention items', () => {
  const milk = makeProduct({
    id: 'p-milk',
    name: 'Amul Milk',
    unit: 'packet',
    pricePerUnit: 30,
    costPrice: 26,
    quantity: 3,
    lowStockThreshold: 6,
  });
  const sugar = makeProduct({
    id: 'p-sugar',
    name: 'Sugar',
    unit: 'kg',
    pricePerUnit: 45,
    quantity: 0,
    lowStockThreshold: 5,
  });
  const tea = makeProduct({
    id: 'p-tea',
    name: 'Tea Powder',
    unit: 'packet',
    pricePerUnit: 150,
    costPrice: 120,
    quantity: 25,
    lowStockThreshold: 4,
  });

  const transactions: Transaction[] = [
    makeTx({ id: 's-milk-1', type: 'sale', amount: 180, productId: 'p-milk', quantity: 6, unitCost: 26, timestamp: daysAgoIso(1) }),
    makeTx({ id: 's-milk-2', type: 'sale', amount: 120, productId: 'p-milk', quantity: 4, unitCost: 26, timestamp: daysAgoIso(0) }),
  ];

  const result = runBusinessIntelligenceEngine({
    transactions,
    products: [milk, sugar, tea],
    referenceDate: REF_DATE,
  });

  assert.deepEqual(
    result.inventoryIntelligence.outOfStockItems.map((p) => p.id),
    ['p-sugar']
  );
  assert.deepEqual(
    result.inventoryIntelligence.lowStockItems.map((p) => p.id),
    ['p-milk']
  );
  assert.deepEqual(
    result.inventoryIntelligence.fastMovingAttentionItems.map((p) => p.id),
    ['p-milk']
  );
  assert.deepEqual(
    result.inventoryIntelligence.productsMissingCost.map((p) => p.id),
    ['p-sugar']
  );

  const outInsight = result.insights.find((i) => i.dedupeKey === 'inventory:out_of_stock');
  const lowInsight = result.insights.find((i) => i.dedupeKey === 'inventory:low_stock');
  assert.equal(outInsight?.priority, 'critical');
  assert.equal(lowInsight?.priority, 'high');
  assert.ok(lowInsight?.titleEn.includes('Amul Milk'));
});

test('Phase 6B: Credit intelligence tracks receivables, payables, aged dues, settlements, and keeps pending Udhaar separate from sales revenue', () => {
  const creditEntries: CreditEntry[] = [
    makeCredit({ id: 'c1', partyName: 'Ramesh', amount: 750, direction: 'owed_to_shop', createdAt: daysAgoIso(10) }),
    makeCredit({ id: 'c2', partyName: 'Suresh', amount: 500, direction: 'owed_to_shop', createdAt: daysAgoIso(2) }),
    makeCredit({ id: 'c3', partyName: 'Ramesh', amount: 250, direction: 'owed_to_shop', createdAt: daysAgoIso(1) }),
    makeCredit({ id: 'c4', partyName: 'Gupta Wholesale', amount: 400, direction: 'owed_by_shop', createdAt: daysAgoIso(3) }),
    makeCredit({
      id: 'c5',
      partyName: 'Meena',
      amount: 300,
      direction: 'owed_to_shop',
      status: 'paid',
      createdAt: daysAgoIso(12),
      paidAt: daysAgoIso(1),
    }),
  ];

  const transactions: Transaction[] = [
    makeTx({ id: 's1', type: 'sale', amount: 600, timestamp: daysAgoIso(0) }),
  ];

  const result = runBusinessIntelligenceEngine({
    transactions,
    products: [],
    creditEntries,
    referenceDate: REF_DATE,
  });

  // Pending Udhaar (1500 receivable, 400 payable) MUST NOT inflate salesRevenue (600)
  assert.equal(result.financialIntelligence.last7Days.salesRevenue, 600);
  assert.equal(result.salesPerformance.current7dSales, 600);

  assert.equal(result.creditIntelligence.pendingCount, 4);
  assert.equal(result.creditIntelligence.paidCount, 1);
  assert.equal(result.creditIntelligence.pendingReceivable, 1500);
  assert.equal(result.creditIntelligence.pendingPayable, 400);
  assert.equal(result.creditIntelligence.netPendingCredit, 1100);
  assert.equal(result.creditIntelligence.agedPendingCount, 1);
  assert.equal(result.creditIntelligence.agedPendingReceivable, 750);
  assert.equal(result.creditIntelligence.settledLast7dCount, 1);
  assert.equal(result.creditIntelligence.settledLast7dAmount, 300);
  assert.equal(result.creditIntelligence.settledStandaloneCount, 1);
  assert.deepEqual(result.creditIntelligence.topPendingReceivableParty, {
    partyName: 'Ramesh',
    amount: 1000,
  });

  const creditInsight = result.insights.find((i) => i.dedupeKey === 'credit:pending_balance');
  assert.equal(creditInsight?.priority, 'high');
  assert.equal(creditInsight?.actionDestination, 'sales');
});

test('Phase 6B: Financial integrity distinguishes stock purchases, operating expenses, cash flow, and missing vs full cost coverage', () => {
  const flourNoCost = makeProduct({ id: 'p-atta', name: 'Atta', pricePerUnit: 320, quantity: 15 });
  const oilWithCost = makeProduct({ id: 'p-oil', name: 'Cooking Oil', pricePerUnit: 160, costPrice: 130, quantity: 20 });

  // Case 1: Missing cost on sales => profit withheld, negative cash flow explained separately
  const missingCostResult = runBusinessIntelligenceEngine({
    transactions: [
      makeTx({ id: 's1', type: 'sale', amount: 640, productId: 'p-atta', quantity: 2, timestamp: daysAgoIso(0) }),
      makeTx({ id: 'pur1', type: 'purchase', amount: 1500, timestamp: daysAgoIso(0) }),
      makeTx({ id: 'exp1', type: 'expense', amount: 200, category: 'Electricity', timestamp: daysAgoIso(0) }),
    ],
    products: [flourNoCost],
    referenceDate: REF_DATE,
  });

  assert.equal(missingCostResult.financialIntelligence.last7Days.inventoryPurchases, 1500);
  assert.equal(missingCostResult.financialIntelligence.last7Days.operatingExpenses, 200);
  assert.equal(missingCostResult.financialIntelligence.last7Days.netCashFlow, -1060);
  assert.equal(missingCostResult.financialIntelligence.last7Days.coverageStatus, 'none');
  assert.equal(missingCostResult.financialIntelligence.last7Days.grossProfit, null);
  assert.equal(missingCostResult.financialIntelligence.grossMarginPercent7d, null);
  assert.ok(missingCostResult.insights.some((i) => i.id === 'insight-data-missing-cost'));
  assert.ok(missingCostResult.insights.some((i) => i.id === 'insight-financial-negative-cashflow'));

  // Case 2: 100% cost coverage => exact grossProfit, netOperatingProfit, grossMarginPercent7d
  const fullCostResult = runBusinessIntelligenceEngine({
    transactions: [
      makeTx({ id: 's2', type: 'sale', amount: 320, productId: 'p-oil', quantity: 2, unitCost: 130, timestamp: daysAgoIso(0) }),
      makeTx({ id: 'pur2', type: 'purchase', amount: 1000, timestamp: daysAgoIso(1) }),
      makeTx({ id: 'exp2', type: 'expense', amount: 25, category: 'Packaging', timestamp: daysAgoIso(0) }),
    ],
    products: [oilWithCost],
    referenceDate: REF_DATE,
  });

  assert.equal(fullCostResult.financialIntelligence.last7Days.coverageStatus, 'full');
  assert.equal(fullCostResult.financialIntelligence.last7Days.grossProfit, 60); // 320 - 260
  assert.equal(fullCostResult.financialIntelligence.last7Days.netOperatingProfit, 35); // 60 - 25
  assert.equal(fullCostResult.financialIntelligence.last7Days.netCashFlow, -705); // 320 - 1000 - 25
  assert.equal(fullCostResult.financialIntelligence.grossMarginPercent7d, 18.8);
});

test('Phase 6B: Product intelligence tracks share, increasing/decreasing trends only with baseline, and flags unlinked sales', () => {
  const biscuits = makeProduct({ id: 'p-bis', name: 'Biscuits', unit: 'packet', pricePerUnit: 20, costPrice: 15, quantity: 40 });
  const soap = makeProduct({ id: 'p-soap', name: 'Soap', unit: 'piece', pricePerUnit: 40, costPrice: 30, quantity: 30 });

  const transactions: Transaction[] = [
    // Current 7d: Biscuits rose from 100 -> 300 (+200%), Soap dropped from 400 -> 160 (-60%), Unlinked = 140
    makeTx({ id: 'c1', type: 'sale', amount: 300, productId: 'p-bis', quantity: 15, unitCost: 15, timestamp: daysAgoIso(1) }),
    makeTx({ id: 'c2', type: 'sale', amount: 160, productId: 'p-soap', quantity: 4, unitCost: 30, timestamp: daysAgoIso(2) }),
    makeTx({ id: 'c3', type: 'sale', amount: 140, description: 'Counter cash sale', timestamp: daysAgoIso(0) }),
    // Prior 7d (days 8..10 ago)
    makeTx({ id: 'p1', type: 'sale', amount: 100, productId: 'p-bis', quantity: 5, unitCost: 15, timestamp: daysAgoIso(8) }),
    makeTx({ id: 'p2', type: 'sale', amount: 400, productId: 'p-soap', quantity: 10, unitCost: 30, timestamp: daysAgoIso(9) }),
  ];

  const result = runBusinessIntelligenceEngine({
    transactions,
    products: [biscuits, soap],
    referenceDate: REF_DATE,
  });

  assert.equal(result.productIntelligence.hasComparableTrendBaseline, true);
  assert.equal(result.productIntelligence.increasingProducts.length, 1);
  assert.equal(result.productIntelligence.increasingProducts[0].productId, 'p-bis');
  assert.equal(result.productIntelligence.increasingProducts[0].percentChange, 200);

  assert.equal(result.productIntelligence.decreasingProducts.length, 1);
  assert.equal(result.productIntelligence.decreasingProducts[0].productId, 'p-soap');
  assert.equal(result.productIntelligence.decreasingProducts[0].percentChange, -60);

  // Top product Biscuits has 300 / 600 = 50% share; unlinked 140 excluded from product list & surfaced in dataQuality
  assert.equal(result.productIntelligence.topByRevenue.length, 2);
  assert.equal(result.productIntelligence.topByRevenue[0].productId, 'p-bis');
  assert.equal(result.productIntelligence.topByRevenue[0].revenueSharePercent, 50);
  assert.equal(result.dataQuality.unlinkedSalesCount, 1);
  assert.equal(result.dataQuality.unlinkedSalesRevenue, 140);
  assert.ok(result.insights.some((i) => i.dedupeKey === 'data_quality:unlinked_sales'));
});

test('Phase 6B: Insights are strictly prioritized (critical -> high -> medium -> low) and deduplicated by dedupeKey', () => {
  const products: Product[] = [
    makeProduct({ id: 'p-out', name: 'Salt', quantity: 0, lowStockThreshold: 5, pricePerUnit: 20 }),
    makeProduct({ id: 'p-low', name: 'Dal', quantity: 2, lowStockThreshold: 5, pricePerUnit: 110 }),
  ];
  const transactions: Transaction[] = [
    makeTx({ id: 's1', type: 'sale', amount: 220, productId: 'p-low', quantity: 2, timestamp: daysAgoIso(0) }),
    makeTx({ id: 's2', type: 'sale', amount: 80, description: 'Misc cash sale', timestamp: daysAgoIso(1) }),
    makeTx({ id: 'pur1', type: 'purchase', amount: 900, timestamp: daysAgoIso(1) }),
    makeTx({ id: 'exp1', type: 'expense', amount: 500, category: 'Rent', timestamp: daysAgoIso(1) }),
  ];
  const creditEntries: CreditEntry[] = [
    makeCredit({ id: 'c1', partyName: 'Vikram', amount: 1200, direction: 'owed_to_shop', createdAt: daysAgoIso(9) }),
  ];

  const result = runBusinessIntelligenceEngine({
    transactions,
    products,
    creditEntries,
    referenceDate: REF_DATE,
  });

  assert.ok(result.insights.length >= 4);
  assert.ok(result.topAlerts.length <= 4);

  // Verify monotonic priority ordering
  for (let i = 1; i < result.insights.length; i += 1) {
    assert.ok(
      PRIORITY_RANK[result.insights[i - 1].priority] <= PRIORITY_RANK[result.insights[i].priority],
      `Expected ${result.insights[i - 1].id} (${result.insights[i - 1].priority}) before ${result.insights[i].id} (${result.insights[i].priority})`
    );
  }

  // Verify no duplicate dedupeKeys
  const keys = result.insights.map((i) => i.dedupeKey);
  assert.equal(new Set(keys).size, keys.length);

  // Critical out-of-stock must be ranked #1
  assert.equal(result.insights[0].priority, 'critical');
  assert.equal(result.insights[0].dedupeKey, 'inventory:out_of_stock');
});
