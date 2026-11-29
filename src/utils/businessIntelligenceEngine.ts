import { CreditEntry, NavTab, Product, Transaction } from '../types/business';
import {
  addLocalDays,
  buildBusinessIntelligence,
  BusinessIntelligenceReport,
  getLocalDayStart,
  PeriodComparison,
  ProductSalesMetric,
  toLocalDateKey,
} from './businessAnalytics';
import { FinancialSummary, ProfitCoverageStatus } from './financialSummary';
import { findProductForTransaction, roundStockQty } from './inventoryIntegrity';

export type InsightCategory =
  | 'inventory'
  | 'credit'
  | 'sales'
  | 'financial'
  | 'product'
  | 'data_quality';

export type InsightPriority = 'critical' | 'high' | 'medium' | 'low';

export type DataSufficiencyStatus = 'sufficient' | 'partial' | 'insufficient';

export type InsightActionDestination = NavTab | 'quick_entry';

export interface BusinessInsight {
  id: string;
  dedupeKey: string;
  category: InsightCategory;
  priority: InsightPriority;
  titleEn: string;
  titleHi: string;
  explanationEn: string;
  explanationHi: string;
  supportingDataEn: string;
  supportingDataHi: string;
  actionLabelEn?: string;
  actionLabelHi?: string;
  actionDestination?: InsightActionDestination;
  dataSufficiency: DataSufficiencyStatus;
}

export interface ProductTrendMetric {
  productId: string;
  name: string;
  hindiName?: string;
  unit: string;
  currentRevenue: number;
  previousRevenue: number;
  deltaRevenue: number;
  percentChange: number;
  direction: 'increasing' | 'decreasing';
  currentQuantity: number;
  previousQuantity: number;
}

export interface ProductContributionMetric extends ProductSalesMetric {
  revenueSharePercent: number;
}

export interface SalesPerformanceIntelligence {
  todaySales: number;
  todaySaleCount: number;
  yesterdaySales: number;
  yesterdaySaleCount: number;
  current7dSales: number;
  current7dSaleCount: number;
  previous7dSales: number;
  previous7dSaleCount: number;
  todayVsYesterday: PeriodComparison;
  weekVsPriorWeek: PeriodComparison;
  activeDaysLast7: number;
  attributedSalesRevenue: number;
  unlinkedSalesRevenue: number;
  attributionPercent: number;
  dataSufficiency: DataSufficiencyStatus;
}

export interface InventoryIntelligenceSummary {
  totalProducts: number;
  healthyCount: number;
  outOfStockItems: Product[];
  lowStockItems: Product[];
  attentionItems: Product[];
  fastMovingAttentionItems: Product[];
  productsMissingCost: Product[];
  productsWithoutThresholds: Product[];
  totalRetailStockValue: number;
}

export interface CreditIntelligenceSummary {
  totalEntries: number;
  pendingCount: number;
  paidCount: number;
  pendingReceivable: number;
  pendingPayable: number;
  netPendingCredit: number;
  agedPendingCount: number;
  agedPendingReceivable: number;
  settledLast7dCount: number;
  settledLast7dAmount: number;
  settledStandaloneCount: number;
  topPendingReceivableParty: { partyName: string; amount: number } | null;
}

export interface FinancialIntelligenceSummary {
  today: FinancialSummary;
  last7Days: FinancialSummary;
  cashFlowPositive7d: boolean;
  /** Computed only when 100% of 7-day sales have cost data; otherwise null */
  grossMarginPercent7d: number | null;
}

export interface ProductIntelligenceSummary {
  topByRevenue: ProductContributionMetric[];
  topByQuantity: ProductContributionMetric[];
  increasingProducts: ProductTrendMetric[];
  decreasingProducts: ProductTrendMetric[];
  hasComparableTrendBaseline: boolean;
}

export interface DataQualityLimitation {
  id: string;
  labelEn: string;
  labelHi: string;
  detailEn: string;
  detailHi: string;
}

export interface DataQualityIntelligence {
  status: 'good' | 'partial' | 'limited';
  missingCostProductsCount: number;
  unlinkedSalesCount: number;
  unlinkedSalesRevenue: number;
  profitCoverageStatus7d: ProfitCoverageStatus;
  profitCoveragePercent7d: number;
  hasInsufficientHistory: boolean;
  limitations: DataQualityLimitation[];
}

export type BusinessPulseStatus = 'learning' | 'attention_needed' | 'growing' | 'steady';

export interface BusinessPulseSummary {
  status: BusinessPulseStatus;
  statusLabelEn: string;
  statusLabelHi: string;
  headlineEn: string;
  headlineHi: string;
  observationEn: string;
  observationHi: string;
  hasEnoughDataForTrends: boolean;
  primaryRecommendation: BusinessInsight | null;
}

export interface BusinessIntelligenceEngineResult {
  report: BusinessIntelligenceReport;
  salesPerformance: SalesPerformanceIntelligence;
  inventoryIntelligence: InventoryIntelligenceSummary;
  creditIntelligence: CreditIntelligenceSummary;
  financialIntelligence: FinancialIntelligenceSummary;
  productIntelligence: ProductIntelligenceSummary;
  dataQuality: DataQualityIntelligence;
  pulse: BusinessPulseSummary;
  insights: BusinessInsight[];
  topAlerts: BusinessInsight[];
}

const PRIORITY_RANK: Record<InsightPriority, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

function roundCurrency(value: number): number {
  return Number(value.toFixed(2));
}

function formatINRSimple(amount: number): string {
  const absRounded = Number(Math.abs(amount).toFixed(2));
  const hasFraction = absRounded % 1 !== 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(absRounded);
  return amount < 0 ? `-₹${formatted}` : `₹${formatted}`;
}

function computeProductTrends(params: {
  transactions: Transaction[];
  products: Product[];
  referenceDate: Date;
}): {
  increasingProducts: ProductTrendMetric[];
  decreasingProducts: ProductTrendMetric[];
  hasComparableTrendBaseline: boolean;
} {
  const { transactions, products, referenceDate } = params;
  const todayStart = getLocalDayStart(referenceDate);

  const currentKeys = new Set<string>();
  for (let offset = -6; offset <= 0; offset += 1) {
    currentKeys.add(toLocalDateKey(addLocalDays(todayStart, offset)));
  }
  const previousKeys = new Set<string>();
  for (let offset = -13; offset <= -7; offset += 1) {
    previousKeys.add(toLocalDateKey(addLocalDays(todayStart, offset)));
  }

  const productById = new Map(products.map((p) => [p.id, p]));
  const currentMap = new Map<string, { revenue: number; qty: number; count: number }>();
  const previousMap = new Map<string, { revenue: number; qty: number; count: number }>();

  let previousLinkedSaleCount = 0;

  for (const tx of transactions) {
    if (!tx || tx.type !== 'sale' || !Number.isFinite(tx.amount) || tx.amount <= 0) continue;
    const parsedTime = Date.parse(tx.timestamp);
    if (Number.isNaN(parsedTime)) continue;
    const key = toLocalDateKey(new Date(parsedTime));

    const inCurrent = currentKeys.has(key);
    const inPrevious = previousKeys.has(key);
    if (!inCurrent && !inPrevious) continue;

    const matched = findProductForTransaction(products, tx);
    if (!matched) continue;

    const targetMap = inCurrent ? currentMap : previousMap;
    if (inPrevious) previousLinkedSaleCount += 1;

    const entry = targetMap.get(matched.id) ?? { revenue: 0, qty: 0, count: 0 };
    entry.revenue += tx.amount;
    entry.count += 1;
    if (typeof tx.quantity === 'number' && Number.isFinite(tx.quantity) && tx.quantity > 0) {
      entry.qty = roundStockQty(entry.qty + tx.quantity);
    }
    targetMap.set(matched.id, entry);
  }

  const hasComparableTrendBaseline = previousLinkedSaleCount > 0;
  if (!hasComparableTrendBaseline) {
    return {
      increasingProducts: [],
      decreasingProducts: [],
      hasComparableTrendBaseline: false,
    };
  }

  const increasingProducts: ProductTrendMetric[] = [];
  const decreasingProducts: ProductTrendMetric[] = [];

  for (const [productId, prev] of previousMap.entries()) {
    if (prev.revenue <= 0) continue;
    const product = productById.get(productId);
    if (!product) continue;

    const curr = currentMap.get(productId) ?? { revenue: 0, qty: 0, count: 0 };
    const currRev = roundCurrency(curr.revenue);
    const prevRev = roundCurrency(prev.revenue);
    const deltaRevenue = roundCurrency(currRev - prevRev);
    const percentChange = Number((((currRev - prevRev) / prevRev) * 100).toFixed(1));

    // Only surface meaningful shifts backed by real baseline
    if (percentChange >= 15 && deltaRevenue >= 50) {
      increasingProducts.push({
        productId,
        name: product.name,
        hindiName: product.hindiName,
        unit: product.unit,
        currentRevenue: currRev,
        previousRevenue: prevRev,
        deltaRevenue,
        percentChange,
        direction: 'increasing',
        currentQuantity: curr.qty,
        previousQuantity: prev.qty,
      });
    } else if (percentChange <= -15 && Math.abs(deltaRevenue) >= 50) {
      decreasingProducts.push({
        productId,
        name: product.name,
        hindiName: product.hindiName,
        unit: product.unit,
        currentRevenue: currRev,
        previousRevenue: prevRev,
        deltaRevenue,
        percentChange,
        direction: 'decreasing',
        currentQuantity: curr.qty,
        previousQuantity: prev.qty,
      });
    }
  }

  increasingProducts.sort((a, b) => b.deltaRevenue - a.deltaRevenue);
  decreasingProducts.sort((a, b) => a.deltaRevenue - b.deltaRevenue);

  return {
    increasingProducts,
    decreasingProducts,
    hasComparableTrendBaseline,
  };
}

function computeCreditIntelligence(
  creditEntries: CreditEntry[],
  referenceDate: Date
): CreditIntelligenceSummary {
  const refMs = referenceDate.getTime();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  let pendingCount = 0;
  let paidCount = 0;
  let pendingReceivable = 0;
  let pendingPayable = 0;
  let agedPendingCount = 0;
  let agedPendingReceivable = 0;
  let settledLast7dCount = 0;
  let settledLast7dAmount = 0;
  let settledStandaloneCount = 0;

  const partyPendingReceivables = new Map<string, { displayName: string; amount: number }>();

  for (const entry of creditEntries) {
    if (!entry || typeof entry.amount !== 'number' || !Number.isFinite(entry.amount) || entry.amount <= 0) {
      continue;
    }

    if (entry.status === 'pending') {
      pendingCount += 1;
      const createdMs = Date.parse(entry.createdAt);
      const isAged = !Number.isNaN(createdMs) && refMs - createdMs >= sevenDaysMs;
      if (isAged) agedPendingCount += 1;

      if (entry.direction === 'owed_to_shop') {
        pendingReceivable += entry.amount;
        if (isAged) agedPendingReceivable += entry.amount;
        const partyKey = entry.partyName.trim().toLowerCase();
        const existing = partyPendingReceivables.get(partyKey) ?? {
          displayName: entry.partyName.trim(),
          amount: 0,
        };
        existing.amount += entry.amount;
        partyPendingReceivables.set(partyKey, existing);
      } else {
        pendingPayable += entry.amount;
      }
    } else if (entry.status === 'paid') {
      paidCount += 1;
      if (!entry.settledTransactionId) {
        settledStandaloneCount += 1;
      }
      if (entry.paidAt) {
        const paidMs = Date.parse(entry.paidAt);
        if (!Number.isNaN(paidMs) && refMs - paidMs <= sevenDaysMs && paidMs <= refMs + 60_000) {
          settledLast7dCount += 1;
          settledLast7dAmount += entry.amount;
        }
      }
    }
  }

  let topPendingReceivableParty: { partyName: string; amount: number } | null = null;
  for (const candidate of partyPendingReceivables.values()) {
    const rounded = roundCurrency(candidate.amount);
    if (!topPendingReceivableParty || rounded > topPendingReceivableParty.amount) {
      topPendingReceivableParty = { partyName: candidate.displayName, amount: rounded };
    }
  }

  return {
    totalEntries: pendingCount + paidCount,
    pendingCount,
    paidCount,
    pendingReceivable: roundCurrency(pendingReceivable),
    pendingPayable: roundCurrency(pendingPayable),
    netPendingCredit: roundCurrency(pendingReceivable - pendingPayable),
    agedPendingCount,
    agedPendingReceivable: roundCurrency(agedPendingReceivable),
    settledLast7dCount,
    settledLast7dAmount: roundCurrency(settledLast7dAmount),
    settledStandaloneCount,
    topPendingReceivableParty,
  };
}

function buildPrioritizedInsights(params: {
  report: BusinessIntelligenceReport;
  salesPerformance: SalesPerformanceIntelligence;
  inventoryIntelligence: InventoryIntelligenceSummary;
  creditIntelligence: CreditIntelligenceSummary;
  financialIntelligence: FinancialIntelligenceSummary;
  productIntelligence: ProductIntelligenceSummary;
  dataQuality: DataQualityIntelligence;
}): BusinessInsight[] {
  const {
    report,
    salesPerformance,
    inventoryIntelligence,
    creditIntelligence,
    financialIntelligence,
    productIntelligence,
    dataQuality,
  } = params;

  const candidates: BusinessInsight[] = [];

  // 1. Critical: Out-of-stock products
  if (inventoryIntelligence.outOfStockItems.length > 0) {
    const outItems = inventoryIntelligence.outOfStockItems;
    const first = outItems[0];
    const recentMetric = productIntelligence.topByRevenue.find((m) => m.productId === first.id);
    const namesEn = outItems.slice(0, 3).map((p) => p.name).join(', ');
    const namesHi = outItems.slice(0, 3).map((p) => p.hindiName || p.name).join(', ');
    const moreCount = outItems.length > 3 ? ` +${outItems.length - 3} more` : '';

    candidates.push({
      id: 'insight-inventory-out-of-stock',
      dedupeKey: 'inventory:out_of_stock',
      category: 'inventory',
      priority: 'critical',
      titleEn: `${outItems.length} ${outItems.length === 1 ? 'item is' : 'items are'} out of stock`,
      titleHi: `${outItems.length} samaan ka stock khatam ho gaya hai`,
      explanationEn: `${namesEn}${moreCount} ${outItems.length === 1 ? 'has' : 'have'} 0 stock remaining.${
        recentMetric
          ? ` ${first.name} sold ${formatINRSimple(recentMetric.totalRevenue)} in the last 7 days.`
          : ' Restock soon to prevent missed sales.'
      }`,
      explanationHi: `${namesHi}${moreCount} ka stock 0 bacha hai.${
        recentMetric
          ? ` Pichhle 7 din mein ${first.hindiName || first.name} se ${formatINRSimple(recentMetric.totalRevenue)} bikri hui.`
          : ' Bikri rukne se bachane ke liye restock karein.'
      }`,
      supportingDataEn: `${outItems.length} products at 0 stock`,
      supportingDataHi: `${outItems.length} items 0 stock par`,
      actionLabelEn: 'Review Inventory',
      actionLabelHi: 'Inventory Dekhein',
      actionDestination: 'inventory',
      dataSufficiency: 'sufficient',
    });
  }

  // 2. High: Low-stock products (prioritizing fast-moving ones without duplicating generic low-stock)
  if (inventoryIntelligence.lowStockItems.length > 0) {
    const lowItems = inventoryIntelligence.lowStockItems;
    const fastLow = inventoryIntelligence.fastMovingAttentionItems.filter((p) => p.quantity > 0);
    const leadItem = fastLow[0] ?? lowItems[0];
    const leadMetric = productIntelligence.topByRevenue.find((m) => m.productId === leadItem.id);

    candidates.push({
      id: fastLow.length > 0 ? 'insight-inventory-fast-low-stock' : 'insight-inventory-low-stock',
      dedupeKey: 'inventory:low_stock',
      category: 'inventory',
      priority: 'high',
      titleEn:
        fastLow.length > 0
          ? `Restock ${leadItem.name} (${leadItem.quantity} ${leadItem.unit} left)`
          : `${lowItems.length} ${lowItems.length === 1 ? 'item is' : 'items are'} running low`,
      titleHi:
        fastLow.length > 0
          ? `Jaldi mangwayein: ${leadItem.hindiName || leadItem.name} (${leadItem.quantity} ${leadItem.unit} bacha)`
          : `${lowItems.length} samaan minimum stock se neeche hain`,
      explanationEn:
        fastLow.length > 0 && leadMetric
          ? `${leadItem.name} generated ${formatINRSimple(leadMetric.totalRevenue)} across ${leadMetric.saleCount} ${leadMetric.saleCount === 1 ? 'sale' : 'sales'} in 7 days and is below its ${leadItem.lowStockThreshold} ${leadItem.unit} threshold.${
              lowItems.length > 1 ? ` ${lowItems.length - 1} other item(s) are also low.` : ''
            }`
          : `${lowItems.slice(0, 3).map((p) => `${p.name} (${p.quantity} ${p.unit})`).join(', ')} ${
              lowItems.length === 1 ? 'is' : 'are'
            } at or below minimum stock thresholds.`,
      explanationHi:
        fastLow.length > 0 && leadMetric
          ? `Pichhle 7 din mein ${leadItem.hindiName || leadItem.name} ki ${formatINRSimple(leadMetric.totalRevenue)} bikri hui aur ab sirf ${leadItem.quantity} ${leadItem.unit} bacha hai (min ${leadItem.lowStockThreshold} ${leadItem.unit}).`
          : `${lowItems.slice(0, 3).map((p) => `${p.hindiName || p.name} (${p.quantity} ${p.unit})`).join(', ')} minimum limit par ya usse kam hain.`,
      supportingDataEn: `${lowItems.length} low-stock ${lowItems.length === 1 ? 'item' : 'items'}`,
      supportingDataHi: `${lowItems.length} kam stock items`,
      actionLabelEn: 'Restock in Inventory',
      actionLabelHi: 'Stock Update Karein',
      actionDestination: 'inventory',
      dataSufficiency: 'sufficient',
    });
  }

  // 3. Credit Intelligence: Pending Udhaar receivables / payables
  if (creditIntelligence.pendingCount > 0) {
    const hasAgedReceivable = creditIntelligence.agedPendingReceivable > 0;
    const isHighCredit =
      hasAgedReceivable ||
      creditIntelligence.pendingReceivable >= 1000 ||
      creditIntelligence.pendingCount >= 3;

    const topPartyNoteEn = creditIntelligence.topPendingReceivableParty
      ? ` Largest due: ${creditIntelligence.topPendingReceivableParty.partyName} (${formatINRSimple(
          creditIntelligence.topPendingReceivableParty.amount
        )}).`
      : '';
    const topPartyNoteHi = creditIntelligence.topPendingReceivableParty
      ? ` Sabse bada baki: ${creditIntelligence.topPendingReceivableParty.partyName} (${formatINRSimple(
          creditIntelligence.topPendingReceivableParty.amount
        )}).`
      : '';

    candidates.push({
      id: 'insight-credit-pending',
      dedupeKey: 'credit:pending_balance',
      category: 'credit',
      priority: isHighCredit ? 'high' : 'medium',
      titleEn:
        creditIntelligence.pendingReceivable > 0
          ? `${formatINRSimple(creditIntelligence.pendingReceivable)} customer Udhaar pending`
          : `${formatINRSimple(creditIntelligence.pendingPayable)} supplier Udhaar payable`,
      titleHi:
        creditIntelligence.pendingReceivable > 0
          ? `Grahakon par ${formatINRSimple(creditIntelligence.pendingReceivable)} udhaar baki hai`
          : `Supplier ko ${formatINRSimple(creditIntelligence.pendingPayable)} dena baki hai`,
      explanationEn: `${creditIntelligence.pendingCount} pending Khata ${
        creditIntelligence.pendingCount === 1 ? 'entry' : 'entries'
      } (${formatINRSimple(creditIntelligence.pendingReceivable)} Lena · ${formatINRSimple(
        creditIntelligence.pendingPayable
      )} Dena).${topPartyNoteEn} Pending Udhaar stays separate from Sales revenue until settled.`,
      explanationHi: `${creditIntelligence.pendingCount} pending Udhaar entries (${formatINRSimple(
        creditIntelligence.pendingReceivable
      )} Lena · ${formatINRSimple(creditIntelligence.pendingPayable)} Dena).${topPartyNoteHi} Chukta hone tak yeh bikri mein nahi joda jata.`,
      supportingDataEn: `${creditIntelligence.pendingCount} pending · ${
        hasAgedReceivable
          ? `${creditIntelligence.agedPendingCount} older than 7d`
          : 'Khata separate from sales'
      }`,
      supportingDataHi: `${creditIntelligence.pendingCount} pending Udhaar`,
      actionLabelEn: 'Open Udhaar Khata',
      actionLabelHi: 'Udhaar Khata Kholein',
      actionDestination: 'sales',
      dataSufficiency: 'sufficient',
    });
  }

  // 4. Financial & Data Quality: Negative cash flow OR missing buying cost
  const weekFin = financialIntelligence.last7Days;
  if (weekFin.transactionCount > 0 && weekFin.netCashFlow < 0 && weekFin.salesRevenue > 0) {
    candidates.push({
      id: 'insight-financial-negative-cashflow',
      dedupeKey: 'financial:cashflow_warning',
      category: 'financial',
      priority: 'high',
      titleEn: `7-day cash outflow exceeds sales by ${formatINRSimple(Math.abs(weekFin.netCashFlow))}`,
      titleHi: `7-din mein bikri se ${formatINRSimple(Math.abs(weekFin.netCashFlow))} zyada cash kharch hua`,
      explanationEn: `7-day sales were ${formatINRSimple(weekFin.salesRevenue)}, while stock restocking (${formatINRSimple(
        weekFin.inventoryPurchases
      )}) and operating expenses (${formatINRSimple(weekFin.operatingExpenses)}) totaled ${formatINRSimple(
        weekFin.totalCashOutflow
      )}. Cash flow differs from profit because stock bought may still be in inventory.`,
      explanationHi: `7 din mein bikri ${formatINRSimple(weekFin.salesRevenue)} rahi, jabki stock khareed (${formatINRSimple(
        weekFin.inventoryPurchases
      )}) aur baaki kharch (${formatINRSimple(weekFin.operatingExpenses)}) milakar ${formatINRSimple(
        weekFin.totalCashOutflow
      )} bahar gaye.`,
      supportingDataEn: `Net cash flow: ${formatINRSimple(weekFin.netCashFlow)}`,
      supportingDataHi: `Net cash flow: ${formatINRSimple(weekFin.netCashFlow)}`,
      actionLabelEn: 'Inspect Cash Ledger',
      actionLabelHi: 'Hisaab Dekhein',
      actionDestination: 'insights',
      dataSufficiency: 'sufficient',
    });
  }

  if (weekFin.salesRevenue > 0 && weekFin.coverageStatus === 'none') {
    candidates.push({
      id: 'insight-data-missing-cost',
      dedupeKey: 'data_quality:cost_coverage',
      category: 'data_quality',
      priority: 'high',
      titleEn: 'Add product Buying Prices to unlock real profit tracking',
      titleHi: 'Asli munafa dekhne ke liye Buying Price jodein',
      explanationEn: `None of your ${formatINRSimple(
        weekFin.salesRevenue
      )} in 7-day sales has buying cost data yet, so profit is marked unavailable instead of guessed.`,
      explanationHi: `7-din ki ${formatINRSimple(
        weekFin.salesRevenue
      )} bikri par abhi khareed keemat (Buying Price) nahi hai, isliye munafa andaze se nahi dikhaya gaya.`,
      supportingDataEn: `0% cost coverage across ${weekFin.saleCount} sales`,
      supportingDataHi: `0% cost coverage`,
      actionLabelEn: 'Add Buying Prices',
      actionLabelHi: 'Buying Price Jodein',
      actionDestination: 'inventory',
      dataSufficiency: 'insufficient',
    });
  } else if (weekFin.salesRevenue > 0 && weekFin.coverageStatus === 'partial') {
    candidates.push({
      id: 'insight-data-partial-cost',
      dedupeKey: 'data_quality:cost_coverage',
      category: 'data_quality',
      priority: 'medium',
      titleEn: `Profit covers ${weekFin.coveragePercent}% of 7-day sales`,
      titleHi: `7-din ke sirf ${weekFin.coveragePercent}% bikri par munafa hisaab hai`,
      explanationEn: `Gross profit (${formatINRSimple(
        weekFin.grossProfit ?? 0
      )}) reflects only the ${formatINRSimple(weekFin.coveredSalesRevenue)} with recorded buying costs. ${formatINRSimple(
        weekFin.uncoveredSalesRevenue
      )} lacks item cost data.`,
      explanationHi: `Sirf ${formatINRSimple(weekFin.coveredSalesRevenue)} bikri par buying cost darj hai; baaki ${formatINRSimple(
        weekFin.uncoveredSalesRevenue
      )} par cost na hone se yeh poora profit nahi hai.`,
      supportingDataEn: `${weekFin.coveredSaleCount}/${weekFin.saleCount} sales cost-covered`,
      supportingDataHi: `${weekFin.coveredSaleCount}/${weekFin.saleCount} bikri covered`,
      actionLabelEn: 'Review Product Costs',
      actionLabelHi: 'Product Cost Dekhein',
      actionDestination: 'inventory',
      dataSufficiency: 'partial',
    });
  }

  // 5. Sales Performance Comparison (ONLY when valid prior baseline exists)
  const weekCmp = salesPerformance.weekVsPriorWeek;
  if (weekCmp.hasPreviousData && weekCmp.previousSales > 0 && weekCmp.percentChange !== null) {
    if (weekCmp.percentChange <= -15) {
      candidates.push({
        id: 'insight-sales-weekly-drop',
        dedupeKey: 'sales:weekly_trend',
        category: 'sales',
        priority: 'high',
        titleEn: `7-day sales are down ${Math.abs(weekCmp.percentChange)}% vs prior 7 days`,
        titleHi: `Pichhle 7 din ke mukable bikri ${Math.abs(weekCmp.percentChange)}% kam hai`,
        explanationEn: `Current 7-day sales total ${formatINRSimple(
          weekCmp.currentSales
        )} vs ${formatINRSimple(weekCmp.previousSales)} in the prior 7-day period (${formatINRSimple(
          weekCmp.deltaSales
        )}). Today is still in progress.`,
        explanationHi: `Is 7-din mein ${formatINRSimple(
          weekCmp.currentSales
        )} bikri hui jabki usse pichhle 7 din mein ${formatINRSimple(weekCmp.previousSales)} thi.`,
        supportingDataEn: `${formatINRSimple(weekCmp.currentSales)} vs ${formatINRSimple(weekCmp.previousSales)}`,
        supportingDataHi: `${formatINRSimple(weekCmp.currentSales)} vs ${formatINRSimple(weekCmp.previousSales)}`,
        actionLabelEn: 'View Sales Trend',
        actionLabelHi: 'Sales Trend Dekhein',
        actionDestination: 'insights',
        dataSufficiency: 'sufficient',
      });
    } else if (weekCmp.percentChange >= 15) {
      candidates.push({
        id: 'insight-sales-weekly-growth',
        dedupeKey: 'sales:weekly_trend',
        category: 'sales',
        priority: 'medium',
        titleEn: `7-day sales grew ${weekCmp.percentChange}% vs prior 7 days`,
        titleHi: `Pichhle 7 din se bikri ${weekCmp.percentChange}% badhi hai`,
        explanationEn: `Sales reached ${formatINRSimple(
          weekCmp.currentSales
        )} in the last 7 days compared to ${formatINRSimple(weekCmp.previousSales)} in the preceding 7 days.`,
        explanationHi: `Is 7-din mein ${formatINRSimple(
          weekCmp.currentSales
        )} ki bikri hui jabki pichhle 7 din mein ${formatINRSimple(weekCmp.previousSales)} thi.`,
        supportingDataEn: `+${formatINRSimple(weekCmp.deltaSales)} over prior 7 days`,
        supportingDataHi: `+${formatINRSimple(weekCmp.deltaSales)} badhotari`,
        actionLabelEn: 'View Analytics',
        actionLabelHi: 'Analytics Dekhein',
        actionDestination: 'insights',
        dataSufficiency: 'sufficient',
      });
    }
  } else {
    const dayCmp = salesPerformance.todayVsYesterday;
    if (
      dayCmp.hasPreviousData &&
      dayCmp.previousSales > 0 &&
      dayCmp.percentChange !== null &&
      dayCmp.percentChange <= -25
    ) {
      candidates.push({
        id: 'insight-sales-today-trailing',
        dedupeKey: 'sales:daily_trend',
        category: 'sales',
        priority: 'medium',
        titleEn: `Today's sales (${formatINRSimple(dayCmp.currentSales)}) trail yesterday's ${formatINRSimple(dayCmp.previousSales)}`,
        titleHi: `Aaj ki bikri (${formatINRSimple(dayCmp.currentSales)}) kal ki ${formatINRSimple(dayCmp.previousSales)} se abhi kam hai`,
        explanationEn: `Today is still in progress, currently ${Math.abs(
          dayCmp.percentChange
        )}% below yesterday's full-day sales total.`,
        explanationHi: `Aaj ka din abhi chal raha hai; abhi tak bikri kal ke poore din se ${Math.abs(
          dayCmp.percentChange
        )}% kam hai.`,
        supportingDataEn: `${salesPerformance.todaySaleCount} sales today vs ${salesPerformance.yesterdaySaleCount} yesterday`,
        supportingDataHi: `Aaj ${salesPerformance.todaySaleCount} sales`,
        actionLabelEn: 'Log Sale',
        actionLabelHi: 'Sale Darj Karein',
        actionDestination: 'sales',
        dataSufficiency: 'sufficient',
      });
    }
  }

  // 6. Product Intelligence: Top seller contribution or comparable trend
  if (productIntelligence.decreasingProducts.length > 0) {
    const drop = productIntelligence.decreasingProducts[0];
    candidates.push({
      id: `insight-product-drop-${drop.productId}`,
      dedupeKey: `product:trend_${drop.productId}`,
      category: 'product',
      priority: 'medium',
      titleEn: `${drop.name} sales slowed (${drop.percentChange}% vs prior 7d)`,
      titleHi: `${drop.hindiName || drop.name} ki bikri ${Math.abs(drop.percentChange)}% kam hui`,
      explanationEn: `${drop.name} dropped from ${formatINRSimple(
        drop.previousRevenue
      )} in the prior 7 days to ${formatINRSimple(drop.currentRevenue)} in the last 7 days.`,
      explanationHi: `Pichhle 7 din mein ${formatINRSimple(drop.previousRevenue)} ke mukable is hafte ${formatINRSimple(
        drop.currentRevenue
      )} ki bikri hui.`,
      supportingDataEn: `${formatINRSimple(drop.deltaRevenue)} vs prior 7d`,
      supportingDataHi: `${formatINRSimple(drop.deltaRevenue)} kam`,
      actionLabelEn: 'Check Stock & Price',
      actionLabelHi: 'Stock aur Daam Dekhein',
      actionDestination: 'inventory',
      dataSufficiency: 'sufficient',
    });
  } else if (productIntelligence.increasingProducts.length > 0) {
    const rise = productIntelligence.increasingProducts[0];
    candidates.push({
      id: `insight-product-rise-${rise.productId}`,
      dedupeKey: `product:trend_${rise.productId}`,
      category: 'product',
      priority: 'medium',
      titleEn: `${rise.name} sales grew +${rise.percentChange}% vs prior 7d`,
      titleHi: `${rise.hindiName || rise.name} ki bikri +${rise.percentChange}% badhi`,
      explanationEn: `${rise.name} rose from ${formatINRSimple(
        rise.previousRevenue
      )} to ${formatINRSimple(rise.currentRevenue)} over comparable 7-day periods.`,
      explanationHi: `${rise.hindiName || rise.name} ki bikri ${formatINRSimple(
        rise.previousRevenue
      )} se badhkar ${formatINRSimple(rise.currentRevenue)} ho gayi.`,
      supportingDataEn: `+${formatINRSimple(rise.deltaRevenue)} vs prior 7d`,
      supportingDataHi: `+${formatINRSimple(rise.deltaRevenue)} badhotari`,
      actionLabelEn: 'Check Stock Level',
      actionLabelHi: 'Stock Check Karein',
      actionDestination: 'inventory',
      dataSufficiency: 'sufficient',
    });
  } else if (productIntelligence.topByRevenue.length > 0) {
    const top = productIntelligence.topByRevenue[0];
    candidates.push({
      id: `insight-product-top-${top.key}`,
      dedupeKey: 'product:top_contributor',
      category: 'product',
      priority: 'low',
      titleEn: `Top seller: ${top.name} (${top.revenueSharePercent}% of 7d sales)`,
      titleHi: `Sabse zyada bika: ${top.hindiName || top.name} (${top.revenueSharePercent}% hissa)`,
      explanationEn: `${top.name} brought ${formatINRSimple(top.totalRevenue)} across ${top.saleCount} ${
        top.saleCount === 1 ? 'sale' : 'sales'
      } in the last 7 days.`,
      explanationHi: `Pichhle 7 din mein ${top.hindiName || top.name} se ${formatINRSimple(
        top.totalRevenue
      )} ki bikri hui.`,
      supportingDataEn: `${top.totalQuantity > 0 ? `${top.totalQuantity} ${top.unit ?? ''}` : `${top.saleCount} sales`}`,
      supportingDataHi: `${top.totalQuantity > 0 ? `${top.totalQuantity} ${top.unit ?? ''}` : `${top.saleCount} sales`}`,
      actionLabelEn: 'View Product Breakdown',
      actionLabelHi: 'Product Hisaab Dekhein',
      actionDestination: 'insights',
      dataSufficiency: report.productAnalyticsCoverage.isIncomplete ? 'partial' : 'sufficient',
    });
  }

  // 7. Expense concentration
  if (
    report.expenseAnalysis.topCategory7d &&
    report.expenseAnalysis.current7DaysTotal > 0 &&
    report.expenseAnalysis.topCategory7d.sharePercent >= 40
  ) {
    const topExp = report.expenseAnalysis.topCategory7d;
    candidates.push({
      id: 'insight-expense-concentration',
      dedupeKey: 'financial:expense_concentration',
      category: 'financial',
      priority: 'medium',
      titleEn: `${topExp.category} is ${topExp.sharePercent}% of 7-day operating expenses`,
      titleHi: `7-din ke kharch ka ${topExp.sharePercent}% sirf ${topExp.category} par hua`,
      explanationEn: `${topExp.category} totaled ${formatINRSimple(topExp.amount)} out of ${formatINRSimple(
        report.expenseAnalysis.current7DaysTotal
      )} in operating expenses (stock purchases excluded).`,
      explanationHi: `Kul ${formatINRSimple(report.expenseAnalysis.current7DaysTotal)} operating kharch mein se ${formatINRSimple(
        topExp.amount
      )} ${topExp.category} mein gaya.`,
      supportingDataEn: `${topExp.count} ${topExp.count === 1 ? 'entry' : 'entries'} in 7 days`,
      supportingDataHi: `7 din mein ${topExp.count} entries`,
      actionLabelEn: 'Inspect Expenses',
      actionLabelHi: 'Kharch Dekhein',
      actionDestination: 'insights',
      dataSufficiency: 'sufficient',
    });
  }

  // 8. Data Quality: Unlinked product attribution
  if (dataQuality.unlinkedSalesCount > 0 && salesPerformance.current7dSales > 0) {
    candidates.push({
      id: 'insight-data-unlinked-sales',
      dedupeKey: 'data_quality:unlinked_sales',
      category: 'data_quality',
      priority: 'low',
      titleEn: `${dataQuality.unlinkedSalesCount} ${
        dataQuality.unlinkedSalesCount === 1 ? 'sale is' : 'sales are'
      } not linked to inventory items`,
      titleHi: `${dataQuality.unlinkedSalesCount} bikri kisi product se link nahi hai`,
      explanationEn: `${formatINRSimple(
        dataQuality.unlinkedSalesRevenue
      )} of 7-day sales came from general counter entries without item selection, so product-level rankings exclude it rather than guessing.`,
      explanationHi: `${formatINRSimple(
        dataQuality.unlinkedSalesRevenue
      )} ki bikri bina item chune darj hui hai, isliye top products list mein isse andaze se nahi joda gaya.`,
      supportingDataEn: `${salesPerformance.attributionPercent}% sales attributed to products`,
      supportingDataHi: `${salesPerformance.attributionPercent}% bikri product-linked`,
      actionLabelEn: 'Log Item-Linked Sale',
      actionLabelHi: 'Item Link Sale Darj Karein',
      actionDestination: 'quick_entry',
      dataSufficiency: 'partial',
    });
  }

  // 9. Honest empty / learning state when shop has no transactions yet
  if (report.validTransactionCount === 0 && creditIntelligence.totalEntries === 0) {
    candidates.push({
      id: 'insight-learning-empty',
      dedupeKey: 'sales:learning_state',
      category: 'sales',
      priority: 'low',
      titleEn: 'Start recording transactions to unlock daily intelligence',
      titleHi: 'Bikri aur kharch darj karein taaki sahi salah mil sake',
      explanationEn:
        'No sales, expenses, or Udhaar entries are recorded yet. Log your first transaction by voice or Quick Entry — Bol Sakhi will never invent trends without real entries.',
      explanationHi:
        'Abhi koi bikri, kharch ya Udhaar darj nahi hai. Pehli entry darj karte hi yahan asli business salah dikhne lagegi.',
      supportingDataEn: `${inventoryIntelligence.totalProducts} products in catalog`,
      supportingDataHi: `${inventoryIntelligence.totalProducts} products catalog mein`,
      actionLabelEn: 'Record First Entry',
      actionLabelHi: 'Pehli Entry Darj Karein',
      actionDestination: 'quick_entry',
      dataSufficiency: 'insufficient',
    });
  } else if (dataQuality.hasInsufficientHistory && salesPerformance.current7dSales > 0) {
    candidates.push({
      id: 'insight-data-learning-history',
      dedupeKey: 'data_quality:insufficient_history',
      category: 'data_quality',
      priority: 'low',
      titleEn: 'Building historical baseline for comparisons',
      titleHi: 'Tulna (comparison) ke liye pichhla data ban raha hai',
      explanationEn:
        'Prior-period sales history is not yet available, so week-over-week growth percentages are withheld until comparable days are recorded.',
      explanationHi:
        'Pichhle dino ka poora data na hone ke karan abhi growth percentage andaze se nahi dikhaya ja raha.',
      supportingDataEn: `${salesPerformance.activeDaysLast7} active ${
        salesPerformance.activeDaysLast7 === 1 ? 'day' : 'days'
      } in last 7d`,
      supportingDataHi: `7 din mein ${salesPerformance.activeDaysLast7} din ki entries`,
      dataSufficiency: 'insufficient',
    });
  }

  // Deduplicate by dedupeKey keeping highest priority (lowest rank)
  const dedupedMap = new Map<string, BusinessInsight>();
  for (const item of candidates) {
    const existing = dedupedMap.get(item.dedupeKey);
    if (!existing || PRIORITY_RANK[item.priority] < PRIORITY_RANK[existing.priority]) {
      dedupedMap.set(item.dedupeKey, item);
    }
  }

  return Array.from(dedupedMap.values()).sort(
    (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
  );
}

function buildBusinessPulse(params: {
  report: BusinessIntelligenceReport;
  salesPerformance: SalesPerformanceIntelligence;
  inventoryIntelligence: InventoryIntelligenceSummary;
  creditIntelligence: CreditIntelligenceSummary;
  insights: BusinessInsight[];
}): BusinessPulseSummary {
  const { report, salesPerformance, inventoryIntelligence, creditIntelligence, insights } = params;
  const week = report.current7DaysSummary;
  const weekCmp = salesPerformance.weekVsPriorWeek;
  const dayCmp = salesPerformance.todayVsYesterday;

  const hasAnyTransactions = report.validTransactionCount > 0;
  const hasEnoughDataForTrends =
    weekCmp.hasPreviousData && weekCmp.previousSales > 0 && weekCmp.percentChange !== null;

  const primaryRecommendation = insights[0] ?? null;

  const hasCriticalOrHighStock =
    inventoryIntelligence.outOfStockItems.length > 0 ||
    inventoryIntelligence.lowStockItems.length > 0;
  const hasHighAlert = insights.some((i) => i.priority === 'critical' || i.priority === 'high');

  let status: BusinessPulseStatus = 'steady';
  if (!hasAnyTransactions || (salesPerformance.activeDaysLast7 <= 1 && week.salesRevenue === 0)) {
    status = 'learning';
  } else if (inventoryIntelligence.outOfStockItems.length > 0 || hasHighAlert) {
    status = 'attention_needed';
  } else if (hasEnoughDataForTrends && (weekCmp.percentChange ?? 0) >= 10) {
    status = 'growing';
  }

  const statusLabelEn =
    status === 'learning'
      ? 'Learning baseline'
      : status === 'attention_needed'
      ? 'Needs attention'
      : status === 'growing'
      ? 'Growing vs prior 7d'
      : 'Steady operations';

  const statusLabelHi =
    status === 'learning'
      ? 'Data shuru ho raha hai'
      : status === 'attention_needed'
      ? 'Dhyan dene ki zaroorat'
      : status === 'growing'
      ? 'Bikri badh rahi hai'
      : 'Sthir vyapar';

  if (status === 'learning') {
    const creditNoteEn =
      creditIntelligence.pendingCount > 0
        ? ` ${creditIntelligence.pendingCount} pending Udhaar ${
            creditIntelligence.pendingCount === 1 ? 'entry is' : 'entries are'
          } tracked separately in Khata.`
        : '';
    const creditNoteHi =
      creditIntelligence.pendingCount > 0
        ? ` ${creditIntelligence.pendingCount} pending Udhaar Khata mein alag darj hain.`
        : '';

    return {
      status,
      statusLabelEn,
      statusLabelHi,
      headlineEn:
        inventoryIntelligence.totalProducts > 0
          ? `Ready with ${inventoryIntelligence.totalProducts} products in Inventory — waiting for sales entries.`
          : 'Your shop ledger is clean — log your first sale, stock purchase, or expense.',
      headlineHi:
        inventoryIntelligence.totalProducts > 0
          ? `Inventory mein ${inventoryIntelligence.totalProducts} items hain — bikri darj karna shuru karein.`
          : 'Aapki dukaan ka khata taiyar hai — pehli bikri ya kharch darj karein.',
      observationEn: `Not enough transaction history yet to calculate sales trends or cash flow averages.${creditNoteEn}`,
      observationHi: `Abhi trend dikhane ke liye pichhla data uplabdh nahi hai.${creditNoteHi}`,
      hasEnoughDataForTrends: false,
      primaryRecommendation,
    };
  }

  const headlineEn = `7-day sales total ${formatINRSimple(week.salesRevenue)} across ${
    week.saleCount
  } ${week.saleCount === 1 ? 'sale' : 'sales'}, with ${formatINRSimple(
    week.netCashFlow
  )} net cash flow.`;
  const headlineHi = `Pichhle 7 din mein ${week.saleCount} bikri se ${formatINRSimple(
    week.salesRevenue
  )} aaye aur net cash flow ${formatINRSimple(week.netCashFlow)} raha.`;

  let observationEn: string;
  let observationHi: string;

  if (hasEnoughDataForTrends && weekCmp.percentChange !== null) {
    observationEn = `7-day revenue is ${
      weekCmp.percentChange > 0 ? `+${weekCmp.percentChange}%` : `${weekCmp.percentChange}%`
    } vs the prior 7 days (${formatINRSimple(weekCmp.previousSales)}).`;
    observationHi = `Pichhle 7 din (${formatINRSimple(weekCmp.previousSales)}) ke mukable bikri ${
      weekCmp.percentChange > 0 ? `+${weekCmp.percentChange}%` : `${weekCmp.percentChange}%`
    } rahi.`;
  } else if (dayCmp.hasPreviousData && dayCmp.previousSales > 0 && dayCmp.percentChange !== null) {
    observationEn = `Today's sales (${formatINRSimple(dayCmp.currentSales)}) are ${
      dayCmp.percentChange > 0 ? `+${dayCmp.percentChange}%` : `${dayCmp.percentChange}%`
    } vs yesterday (${formatINRSimple(dayCmp.previousSales)}); today is still in progress.`;
    observationHi = `Aaj ki bikri (${formatINRSimple(dayCmp.currentSales)}) kal (${formatINRSimple(
      dayCmp.previousSales
    )}) ke mukable ${
      dayCmp.percentChange > 0 ? `+${dayCmp.percentChange}%` : `${dayCmp.percentChange}%`
    } hai.`;
  } else if (hasCriticalOrHighStock) {
    observationEn = `${inventoryIntelligence.attentionItems.length} inventory ${
      inventoryIntelligence.attentionItems.length === 1 ? 'item needs' : 'items need'
    } restocking; prior-week baseline is still building.`;
    observationHi = `${inventoryIntelligence.attentionItems.length} items restock karne ki zaroorat hai; pichhle hafte ka comparison abhi ban raha hai.`;
  } else {
    observationEn = `${salesPerformance.activeDaysLast7} active ${
      salesPerformance.activeDaysLast7 === 1 ? 'day' : 'days'
    } recorded in the last 7 days; prior-week comparison will unlock once 8+ days are logged.`;
    observationHi = `Pichhle 7 din mein ${salesPerformance.activeDaysLast7} din entries hui hain; pichhle hafte se tulna 8+ din baad dikhegi.`;
  }

  return {
    status,
    statusLabelEn,
    statusLabelHi,
    headlineEn,
    headlineHi,
    observationEn,
    observationHi,
    hasEnoughDataForTrends,
    primaryRecommendation,
  };
}

/**
 * Unified, deterministic Dynamic Business Intelligence Engine (Phase 6B).
 * Reuses calculateFinancialSummary, buildBusinessIntelligence, and inventoryIntegrity
 * directly from stored local data with zero fabricated metrics or external calls.
 */
export function runBusinessIntelligenceEngine(params: {
  transactions: Transaction[];
  products: Product[];
  creditEntries?: CreditEntry[];
  referenceDate?: Date;
}): BusinessIntelligenceEngineResult {
  const referenceDate = params.referenceDate ?? new Date();
  const creditEntries = params.creditEntries ?? [];

  const report = buildBusinessIntelligence(params.transactions, params.products, referenceDate);
  const week = report.current7DaysSummary;
  const today = report.todaySummary;

  const activeDaysLast7 = report.dailySeries.filter((d) => d.summary.transactionCount > 0).length;
  const cov = report.productAnalyticsCoverage;
  const attributionPercent =
    cov.totalSalesRevenue > 0
      ? Math.min(100, Math.round((cov.linkedSalesRevenue / cov.totalSalesRevenue) * 100))
      : 0;

  const salesDataSufficiency: DataSufficiencyStatus =
    week.saleCount === 0
      ? 'insufficient'
      : report.comparisons.thisWeekVsLastWeek.hasPreviousData
      ? 'sufficient'
      : 'partial';

  const salesPerformance: SalesPerformanceIntelligence = {
    todaySales: today.salesRevenue,
    todaySaleCount: today.saleCount,
    yesterdaySales: report.yesterdaySummary.salesRevenue,
    yesterdaySaleCount: report.yesterdaySummary.saleCount,
    current7dSales: week.salesRevenue,
    current7dSaleCount: week.saleCount,
    previous7dSales: report.previous7DaysSummary.salesRevenue,
    previous7dSaleCount: report.previous7DaysSummary.saleCount,
    todayVsYesterday: report.comparisons.todayVsYesterday,
    weekVsPriorWeek: report.comparisons.thisWeekVsLastWeek,
    activeDaysLast7,
    attributedSalesRevenue: cov.linkedSalesRevenue,
    unlinkedSalesRevenue: cov.unlinkedSalesRevenue,
    attributionPercent,
    dataSufficiency: salesDataSufficiency,
  };

  const productsMissingCost = params.products.filter(
    (p) => typeof p.costPrice !== 'number' || !Number.isFinite(p.costPrice) || p.costPrice < 0
  );
  const productsWithoutThresholds = params.products.filter(
    (p) => !Number.isFinite(p.lowStockThreshold) || p.lowStockThreshold <= 0
  );

  const sold7dProductIds = new Set(
    report.topProductsByRevenue
      .map((m) => m.productId)
      .filter((id): id is string => Boolean(id))
  );
  const fastMovingAttentionItems = report.inventoryHealth.attentionItems.filter((p) =>
    sold7dProductIds.has(p.id)
  );

  const inventoryIntelligence: InventoryIntelligenceSummary = {
    totalProducts: report.inventoryHealth.totalProducts,
    healthyCount: report.inventoryHealth.healthyCount,
    outOfStockItems: report.inventoryHealth.outOfStockItems,
    lowStockItems: report.inventoryHealth.lowStockItems,
    attentionItems: report.inventoryHealth.attentionItems,
    fastMovingAttentionItems,
    productsMissingCost,
    productsWithoutThresholds,
    totalRetailStockValue: report.inventoryHealth.totalRetailStockValue,
  };

  const creditIntelligence = computeCreditIntelligence(creditEntries, referenceDate);

  const grossMarginPercent7d =
    week.coverageStatus === 'full' &&
    week.grossProfit !== null &&
    week.coveredSalesRevenue > 0
      ? Number(((week.grossProfit / week.coveredSalesRevenue) * 100).toFixed(1))
      : null;

  const financialIntelligence: FinancialIntelligenceSummary = {
    today,
    last7Days: week,
    cashFlowPositive7d: week.netCashFlow >= 0,
    grossMarginPercent7d,
  };

  const denominator = week.salesRevenue > 0 ? week.salesRevenue : cov.linkedSalesRevenue;
  const attachShare = (items: ProductSalesMetric[]): ProductContributionMetric[] =>
    items.map((item) => ({
      ...item,
      revenueSharePercent:
        denominator > 0 ? Math.min(100, Math.round((item.totalRevenue / denominator) * 100)) : 0,
    }));

  const { increasingProducts, decreasingProducts, hasComparableTrendBaseline } = computeProductTrends({
    transactions: params.transactions,
    products: params.products,
    referenceDate,
  });

  const productIntelligence: ProductIntelligenceSummary = {
    topByRevenue: attachShare(report.topProductsByRevenue),
    topByQuantity: attachShare(report.topProductsByQuantity),
    increasingProducts,
    decreasingProducts,
    hasComparableTrendBaseline,
  };

  const limitations: DataQualityLimitation[] = [];
  if (productsMissingCost.length > 0) {
    limitations.push({
      id: 'lim-missing-cost',
      labelEn: `${productsMissingCost.length} ${
        productsMissingCost.length === 1 ? 'product lacks' : 'products lack'
      } Buying Price`,
      labelHi: `${productsMissingCost.length} items par khareed keemat nahi hai`,
      detailEn:
        'Profit is only computed on sales of items that had a Buying Price at sale time.',
      detailHi:
        'Munafa sirf un bikri par joda jata hai jinmein bikri ke samay Buying Price darj thi.',
    });
  }
  if (cov.unlinkedSaleCount > 0) {
    limitations.push({
      id: 'lim-unlinked-sales',
      labelEn: `${cov.unlinkedSaleCount} unlinked counter ${
        cov.unlinkedSaleCount === 1 ? 'sale' : 'sales'
      } (${formatINRSimple(cov.unlinkedSalesRevenue)})`,
      labelHi: `${cov.unlinkedSaleCount} general bikri bina product link ke`,
      detailEn:
        'General counter sales without a product link are excluded from product rankings instead of estimated.',
      detailHi:
        'Bina product link wali bikri ko top products ranking mein andaze se nahi joda jata.',
    });
  }
  const hasInsufficientHistory =
    !report.comparisons.thisWeekVsLastWeek.hasPreviousData || activeDaysLast7 < 2;
  if (hasInsufficientHistory) {
    limitations.push({
      id: 'lim-history',
      labelEn: 'Limited prior-period history',
      labelHi: 'Pichhle dino ka poora data abhi uplabdh nahi',
      detailEn:
        'Week-over-week comparisons and product momentum require transactions across both current and prior 7-day periods.',
      detailHi:
        'Hafta-dar-hafta tulna ke liye maujooda aur pichhle 7 din dono mein entries honi zaroori hain.',
    });
  }

  const dataQualityStatus: DataQualityIntelligence['status'] =
    report.validTransactionCount === 0 || (week.saleCount > 0 && week.coverageStatus === 'none')
      ? 'limited'
      : limitations.length > 0
      ? 'partial'
      : 'good';

  const dataQuality: DataQualityIntelligence = {
    status: dataQualityStatus,
    missingCostProductsCount: productsMissingCost.length,
    unlinkedSalesCount: cov.unlinkedSaleCount,
    unlinkedSalesRevenue: cov.unlinkedSalesRevenue,
    profitCoverageStatus7d: week.coverageStatus,
    profitCoveragePercent7d: week.coveragePercent,
    hasInsufficientHistory,
    limitations,
  };

  const insights = buildPrioritizedInsights({
    report,
    salesPerformance,
    inventoryIntelligence,
    creditIntelligence,
    financialIntelligence,
    productIntelligence,
    dataQuality,
  });

  const pulse = buildBusinessPulse({
    report,
    salesPerformance,
    inventoryIntelligence,
    creditIntelligence,
    insights,
  });

  return {
    report,
    salesPerformance,
    inventoryIntelligence,
    creditIntelligence,
    financialIntelligence,
    productIntelligence,
    dataQuality,
    pulse,
    insights,
    topAlerts: insights.slice(0, 4),
  };
}
