import { Product, Transaction } from '../types/business';
import { calculateFinancialSummary, FinancialSummary } from './financialSummary';
import { findProductForTransaction, roundStockQty } from './inventoryIntegrity';

export interface DailyBusinessMetrics {
  dateKey: string;
  shortLabel: string;
  fullDateLabel: string;
  isToday: boolean;
  summary: FinancialSummary;
}

export interface ProductSalesMetric {
  key: string;
  productId?: string;
  name: string;
  hindiName?: string;
  unit?: string;
  quantityUnitConsistent: boolean;
  totalQuantity: number;
  totalRevenue: number;
  saleCount: number;
  currentStock?: number;
  lowStockThreshold?: number;
  isOutOfStock: boolean;
  isLowStock: boolean;
  isProductDeleted: boolean;
}

export interface ProductAnalyticsCoverage {
  totalSalesRevenue: number;
  linkedSalesRevenue: number;
  unlinkedSalesRevenue: number;
  linkedSaleCount: number;
  unlinkedSaleCount: number;
  ambiguousLegacySaleCount: number;
  isIncomplete: boolean;
}

export interface ExpenseCategoryMetric {
  category: string;
  amount: number;
  count: number;
  sharePercent: number;
  isRefundCategory: boolean;
}

export interface ExpenseAnalysis {
  todayTotal: number;
  current7DaysTotal: number;
  previous7DaysTotal: number;
  deltaVsPrevious7Days: number;
  hasPrevious7DaysData: boolean;
  todayCategories: ExpenseCategoryMetric[];
  current7DaysCategories: ExpenseCategoryMetric[];
  topCategoryToday: ExpenseCategoryMetric | null;
  topCategory7d: ExpenseCategoryMetric | null;
  refundTotalToday: number;
  refundTotal7d: number;
  hasRefundExpenses7d: boolean;
}

export interface InventoryHealthSummary {
  totalProducts: number;
  healthyCount: number;
  outOfStockItems: Product[];
  lowStockItems: Product[];
  attentionItems: Product[];
  totalRetailStockValue: number;
  productsWithCostCount: number;
}

export interface PeriodComparison {
  currentSales: number;
  previousSales: number;
  deltaSales: number;
  percentChange: number | null;
  direction: 'up' | 'down' | 'flat' | 'unavailable';
  hasCurrentData: boolean;
  hasPreviousData: boolean;
  currentTransactionCount: number;
  previousTransactionCount: number;
  isCurrentInProgress?: boolean;
}

export interface BusinessRecommendation {
  id: string;
  severity: 'urgent' | 'warning' | 'info';
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  reasonEn: string;
  reasonHi: string;
}

export interface BusinessIntelligenceReport {
  referenceDateKey: string;
  validTransactionCount: number;
  invalidTransactionCount: number;
  todaySummary: FinancialSummary;
  yesterdaySummary: FinancialSummary;
  current7DaysSummary: FinancialSummary;
  previous7DaysSummary: FinancialSummary;
  dailySeries: DailyBusinessMetrics[];
  topProductsByRevenue: ProductSalesMetric[];
  topProductsByQuantity: ProductSalesMetric[];
  productAnalyticsCoverage: ProductAnalyticsCoverage;
  expenseAnalysis: ExpenseAnalysis;
  inventoryHealth: InventoryHealthSummary;
  comparisons: {
    todayVsYesterday: PeriodComparison;
    thisWeekVsLastWeek: PeriodComparison;
  };
  recommendations: BusinessRecommendation[];
}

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

export function getLocalDayStart(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

export function addLocalDays(dayStart: Date, offsetDays: number): Date {
  return new Date(
    dayStart.getFullYear(),
    dayStart.getMonth(),
    dayStart.getDate() + offsetDays,
    0,
    0,
    0,
    0
  );
}

export function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isValidTransaction(tx: Transaction): boolean {
  if (!tx || typeof tx !== 'object') return false;
  if (tx.type !== 'sale' && tx.type !== 'expense' && tx.type !== 'purchase') return false;
  if (typeof tx.amount !== 'number' || !Number.isFinite(tx.amount) || tx.amount <= 0) return false;
  if (typeof tx.timestamp !== 'string' || !tx.timestamp.trim()) return false;
  const parsed = Date.parse(tx.timestamp);
  return !Number.isNaN(parsed);
}

function aggregateExpenseCategories(
  transactions: Transaction[],
  totalOperatingExpenses: number
): ExpenseCategoryMetric[] {
  const map = new Map<string, { amount: number; count: number }>();

  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    const category = tx.category?.trim() || 'General Expense';
    const current = map.get(category) ?? { amount: 0, count: 0 };
    current.amount += tx.amount;
    current.count += 1;
    map.set(category, current);
  }

  return Array.from(map.entries())
    .map(([category, data]) => {
      const amount = roundCurrency(data.amount);
      const sharePercent =
        totalOperatingExpenses > 0
          ? Math.min(100, Math.round((amount / totalOperatingExpenses) * 100))
          : 0;
      return {
        category,
        amount,
        count: data.count,
        sharePercent,
        isRefundCategory: category.toLowerCase() === 'customer refunds',
      };
    })
    .sort((a, b) => b.amount - a.amount || b.count - a.count || a.category.localeCompare(b.category));
}

function buildPeriodComparison(
  currentSummary: FinancialSummary,
  previousSummary: FinancialSummary,
  isCurrentInProgress = false
): PeriodComparison {
  const currentSales = currentSummary.salesRevenue;
  const previousSales = previousSummary.salesRevenue;
  const deltaSales = roundCurrency(currentSales - previousSales);
  const hasCurrentData = currentSummary.transactionCount > 0;
  const hasPreviousData = previousSummary.transactionCount > 0;

  let percentChange: number | null = null;
  let direction: PeriodComparison['direction'] = 'unavailable';

  if (hasPreviousData) {
    if (previousSales > 0) {
      percentChange = Number((((currentSales - previousSales) / previousSales) * 100).toFixed(1));
    }
    if (deltaSales > 0.005) {
      direction = 'up';
    } else if (deltaSales < -0.005) {
      direction = 'down';
    } else {
      direction = 'flat';
    }
  }

  return {
    currentSales,
    previousSales,
    deltaSales,
    percentChange,
    direction,
    hasCurrentData,
    hasPreviousData,
    currentTransactionCount: currentSummary.transactionCount,
    previousTransactionCount: previousSummary.transactionCount,
    isCurrentInProgress,
  };
}

function aggregateTopProducts(
  salesTransactions: Transaction[],
  products: Product[]
): {
  byRevenue: ProductSalesMetric[];
  byQuantity: ProductSalesMetric[];
  coverage: ProductAnalyticsCoverage;
} {
  const productById = new Map(products.map((p) => [p.id, p]));
  const aggregated = new Map<
    string,
    {
      productId?: string;
      name: string;
      hindiName?: string;
      unit?: string;
      quantityUnitConsistent: boolean;
      totalQuantity: number;
      totalRevenue: number;
      saleCount: number;
      matchedProduct?: Product;
      isProductDeleted: boolean;
    }
  >();

  let totalSalesRevenue = 0;
  let linkedSalesRevenue = 0;
  let unlinkedSalesRevenue = 0;
  let linkedSaleCount = 0;
  let unlinkedSaleCount = 0;
  let ambiguousLegacySaleCount = 0;

  for (const tx of salesTransactions) {
    if (tx.type !== 'sale') continue;
    totalSalesRevenue += tx.amount;

    let resolvedProduct: Product | undefined;
    let key: string | null = null;
    let displayName = tx.itemName?.trim() || '';
    let isDeleted = false;

    if (tx.productId) {
      key = `id:${tx.productId}`;
      resolvedProduct = productById.get(tx.productId);
      if (resolvedProduct) {
        displayName = resolvedProduct.name;
      } else {
        isDeleted = true;
        displayName = displayName || 'Removed Product';
      }
    } else if (displayName) {
      const legacyMatch = findProductForTransaction(products, tx);
      if (legacyMatch) {
        resolvedProduct = legacyMatch;
        key = `id:${legacyMatch.id}`;
        displayName = legacyMatch.name;
      } else {
        const nameKey = displayName.toLowerCase();
        const duplicateMatches = products.filter((p) => p.name.trim().toLowerCase() === nameKey);
        if (duplicateMatches.length > 1) {
          ambiguousLegacySaleCount += 1;
        }
      }
    }

    if (!key) {
      unlinkedSalesRevenue += tx.amount;
      unlinkedSaleCount += 1;
      continue;
    }

    linkedSalesRevenue += tx.amount;
    linkedSaleCount += 1;

    const existing = aggregated.get(key) ?? {
      productId: resolvedProduct?.id ?? tx.productId,
      name: displayName,
      hindiName: resolvedProduct?.hindiName,
      unit: resolvedProduct?.unit ?? tx.unit,
      quantityUnitConsistent: true,
      totalQuantity: 0,
      totalRevenue: 0,
      saleCount: 0,
      matchedProduct: resolvedProduct,
      isProductDeleted: isDeleted,
    };

    existing.totalRevenue += tx.amount;
    existing.saleCount += 1;

    const txQty =
      typeof tx.quantity === 'number' && Number.isFinite(tx.quantity) && tx.quantity > 0
        ? tx.quantity
        : null;
    const txUnit = tx.unit?.trim();

    if (txQty !== null) {
      const expectedUnit = existing.unit ?? txUnit;
      if (!txUnit || !expectedUnit || txUnit.toLowerCase() === expectedUnit.toLowerCase()) {
        existing.unit = expectedUnit;
        existing.totalQuantity = roundStockQty(existing.totalQuantity + txQty);
      } else {
        existing.quantityUnitConsistent = false;
      }
    } else {
      existing.quantityUnitConsistent = false;
    }

    aggregated.set(key, existing);
  }

  const metrics: ProductSalesMetric[] = Array.from(aggregated.entries()).map(([key, item]) => {
    const product = item.matchedProduct;
    const currentStock = product ? product.quantity : undefined;
    const lowStockThreshold = product ? product.lowStockThreshold : undefined;
    return {
      key,
      productId: item.productId,
      name: item.name,
      hindiName: item.hindiName,
      unit: item.unit,
      quantityUnitConsistent: item.quantityUnitConsistent,
      totalQuantity: roundStockQty(item.totalQuantity),
      totalRevenue: roundCurrency(item.totalRevenue),
      saleCount: item.saleCount,
      currentStock,
      lowStockThreshold,
      isOutOfStock: product ? product.quantity <= 0 : false,
      isLowStock: product ? product.quantity > 0 && product.quantity <= product.lowStockThreshold : false,
      isProductDeleted: item.isProductDeleted,
    };
  });

  const byRevenue = [...metrics].sort(
    (a, b) =>
      b.totalRevenue - a.totalRevenue ||
      b.totalQuantity - a.totalQuantity ||
      b.saleCount - a.saleCount ||
      a.name.localeCompare(b.name)
  );

  const byQuantity = metrics
    .filter((item) => item.totalQuantity > 0)
    .sort(
      (a, b) =>
        b.totalQuantity - a.totalQuantity ||
        b.totalRevenue - a.totalRevenue ||
        a.name.localeCompare(b.name)
    );

  return {
    byRevenue,
    byQuantity,
    coverage: {
      totalSalesRevenue: roundCurrency(totalSalesRevenue),
      linkedSalesRevenue: roundCurrency(linkedSalesRevenue),
      unlinkedSalesRevenue: roundCurrency(unlinkedSalesRevenue),
      linkedSaleCount,
      unlinkedSaleCount,
      ambiguousLegacySaleCount,
      isIncomplete: unlinkedSaleCount > 0,
    },
  };
}

function buildRecommendations(params: {
  todaySummary: FinancialSummary;
  current7DaysSummary: FinancialSummary;
  topProductsByRevenue: ProductSalesMetric[];
  expenseAnalysis: ExpenseAnalysis;
  inventoryHealth: InventoryHealthSummary;
  comparisons: {
    todayVsYesterday: PeriodComparison;
    thisWeekVsLastWeek: PeriodComparison;
  };
}): BusinessRecommendation[] {
  const {
    todaySummary,
    current7DaysSummary,
    topProductsByRevenue,
    expenseAnalysis,
    inventoryHealth,
    comparisons,
  } = params;

  const recommendations: BusinessRecommendation[] = [];
  const salesMapByProductId = new Map<string, ProductSalesMetric>();
  for (const metric of topProductsByRevenue) {
    if (metric.productId) {
      salesMapByProductId.set(metric.productId, metric);
    }
  }

  // 1. Out-of-stock urgent alert
  if (inventoryHealth.outOfStockItems.length > 0) {
    const namesEn = inventoryHealth.outOfStockItems.map((p) => p.name).join(', ');
    const namesHi = inventoryHealth.outOfStockItems
      .map((p) => p.hindiName || p.name)
      .join(', ');
    const first = inventoryHealth.outOfStockItems[0];
    const soldRecently = salesMapByProductId.get(first.id);

    recommendations.push({
      id: 'rec-out-of-stock',
      severity: 'urgent',
      titleEn: `${inventoryHealth.outOfStockItems.length} ${
        inventoryHealth.outOfStockItems.length === 1 ? 'item is' : 'items are'
      } out of stock`,
      titleHi: `${inventoryHealth.outOfStockItems.length} samaan ka stock khatam ho gaya hai`,
      bodyEn: `${namesEn} ${
        inventoryHealth.outOfStockItems.length === 1 ? 'has' : 'have'
      } 0 stock left. Restock immediately to avoid lost counter sales.${
        soldRecently
          ? ` ${first.name} sold ${soldRecently.totalQuantity} ${soldRecently.unit ?? first.unit} (${formatINRSimple(soldRecently.totalRevenue)}) in the last 7 days.`
          : ''
      }`,
      bodyHi: `${namesHi} ka stock 0 bacha hai. Bikri rukne se bachane ke liye turant restock karein.${
        soldRecently
          ? ` Pichhle 7 din mein ${first.hindiName || first.name} ki ${soldRecently.totalQuantity} ${soldRecently.unit ?? first.unit} (${formatINRSimple(soldRecently.totalRevenue)}) bikri hui hai.`
          : ''
      }`,
      reasonEn: `Out of stock count: ${inventoryHealth.outOfStockItems.length}`,
      reasonHi: `0 stock wale items: ${inventoryHealth.outOfStockItems.length}`,
    });
  }

  // 2. Frequently sold AND currently low stock
  const fastMovingLowStock = inventoryHealth.lowStockItems
    .map((product) => ({
      product,
      sales: salesMapByProductId.get(product.id),
    }))
    .filter(
      (entry): entry is { product: Product; sales: ProductSalesMetric } =>
        Boolean(entry.sales && entry.sales.saleCount > 0)
    )
    .sort((a, b) => b.sales.totalRevenue - a.sales.totalRevenue);

  if (fastMovingLowStock.length > 0) {
    const top = fastMovingLowStock[0];
    recommendations.push({
      id: 'rec-fast-moving-low-stock',
      severity: 'warning',
      titleEn: `Priority restock: ${top.product.name} is selling & running low`,
      titleHi: `Jaldi mangwayein: ${top.product.hindiName || top.product.name} bik bhi raha hai aur kam bhi hai`,
      bodyEn: `${top.product.name} generated ${formatINRSimple(top.sales.totalRevenue)} (${top.sales.totalQuantity} ${top.product.unit} across ${top.sales.saleCount} ${top.sales.saleCount === 1 ? 'sale' : 'sales'}) in the last 7 days, and only ${top.product.quantity} ${top.product.unit} remains (min ${top.product.lowStockThreshold} ${top.product.unit}).`,
      bodyHi: `Pichhle 7 din mein ${top.product.hindiName || top.product.name} se ${formatINRSimple(top.sales.totalRevenue)} (${top.sales.totalQuantity} ${top.product.unit}) ki bikri hui, aur ab sirf ${top.product.quantity} ${top.product.unit} bacha hai (minimum ${top.product.lowStockThreshold} ${top.product.unit}).`,
      reasonEn: `7-day sales + remaining ${top.product.quantity} ${top.product.unit}`,
      reasonHi: `7 din ki bikri + bacha stock ${top.product.quantity} ${top.product.unit}`,
    });
  } else if (inventoryHealth.lowStockItems.length > 0) {
    const namesEn = inventoryHealth.lowStockItems.map((p) => p.name).join(', ');
    const namesHi = inventoryHealth.lowStockItems.map((p) => p.hindiName || p.name).join(', ');
    const first = inventoryHealth.lowStockItems[0];
    recommendations.push({
      id: 'rec-low-stock',
      severity: 'warning',
      titleEn: `Restock ${inventoryHealth.lowStockItems.length} low-stock ${
        inventoryHealth.lowStockItems.length === 1 ? 'item' : 'items'
      }`,
      titleHi: `${inventoryHealth.lowStockItems.length} kam stock wale samaan mangwayein`,
      bodyEn: `${namesEn} ${
        inventoryHealth.lowStockItems.length === 1 ? 'is' : 'are'
      } at or below minimum stock (${first.name}: ${first.quantity} ${first.unit} left vs min ${first.lowStockThreshold} ${first.unit}).`,
      bodyHi: `${namesHi} minimum limit par ya usse neeche hain (${first.hindiName || first.name}: ${first.quantity} ${first.unit} bacha, min ${first.lowStockThreshold} ${first.unit}).`,
      reasonEn: `Low stock items: ${inventoryHealth.lowStockItems.length}`,
      reasonHi: `Kam stock items: ${inventoryHealth.lowStockItems.length}`,
    });
  }

  // 3. Valid period comparison alerts (never fabricated when baseline missing/zero)
  const weekCmp = comparisons.thisWeekVsLastWeek;
  if (weekCmp.hasPreviousData && weekCmp.previousSales > 0 && weekCmp.percentChange !== null) {
    if (weekCmp.percentChange <= -15) {
      recommendations.push({
        id: 'rec-weekly-sales-drop',
        severity: 'warning',
        titleEn: `7-day sales are down ${Math.abs(weekCmp.percentChange)}% vs prior 7 days`,
        titleHi: `Pichhle 7 din ke mukable is hafte bikri ${Math.abs(weekCmp.percentChange)}% kam hai`,
        bodyEn: `Current 7-day sales are ${formatINRSimple(weekCmp.currentSales)} compared to ${formatINRSimple(weekCmp.previousSales)} in the preceding 7 days (${formatINRSimple(weekCmp.deltaSales)}). Note that today is still in progress.`,
        bodyHi: `Is 7-din mein bikri ${formatINRSimple(weekCmp.currentSales)} rahi, jabki usse pichhle 7 din mein ${formatINRSimple(weekCmp.previousSales)} thi (${formatINRSimple(weekCmp.deltaSales)}). Dhyan rahe ki aaj ka din abhi chal raha hai.`,
        reasonEn: `${formatINRSimple(weekCmp.currentSales)} vs ${formatINRSimple(weekCmp.previousSales)}`,
        reasonHi: `${formatINRSimple(weekCmp.currentSales)} vs ${formatINRSimple(weekCmp.previousSales)}`,
      });
    } else if (weekCmp.percentChange >= 15) {
      recommendations.push({
        id: 'rec-weekly-sales-growth',
        severity: 'info',
        titleEn: `7-day sales grew ${weekCmp.percentChange}% vs prior 7 days`,
        titleHi: `Pichhle 7 din se bikri ${weekCmp.percentChange}% badhi hai`,
        bodyEn: `You recorded ${formatINRSimple(weekCmp.currentSales)} in the last 7 days vs ${formatINRSimple(weekCmp.previousSales)} in the prior 7-day window (+${formatINRSimple(weekCmp.deltaSales)}).`,
        bodyHi: `Is 7-din mein ${formatINRSimple(weekCmp.currentSales)} ki bikri hui, jabki pichhle 7 din mein ${formatINRSimple(weekCmp.previousSales)} thi (+${formatINRSimple(weekCmp.deltaSales)}).`,
        reasonEn: `+${weekCmp.percentChange}% week-over-week`,
        reasonHi: `+${weekCmp.percentChange}% pichhle 7 din se`,
      });
    }
  } else {
    const dayCmp = comparisons.todayVsYesterday;
    if (
      dayCmp.hasPreviousData &&
      dayCmp.previousSales > 0 &&
      dayCmp.percentChange !== null &&
      dayCmp.percentChange <= -25
    ) {
      recommendations.push({
        id: 'rec-today-vs-yesterday',
        severity: 'info',
        titleEn: `Today's sales (${formatINRSimple(dayCmp.currentSales)}) trail yesterday's ${formatINRSimple(dayCmp.previousSales)}`,
        titleHi: `Aaj ki bikri (${formatINRSimple(dayCmp.currentSales)}) kal ki ${formatINRSimple(dayCmp.previousSales)} se abhi kam hai`,
        bodyEn: `Today is still in progress, currently ${Math.abs(dayCmp.percentChange)}% below yesterday's full-day sales of ${formatINRSimple(dayCmp.previousSales)}.`,
        bodyHi: `Aaj ka din abhi chal raha hai; abhi tak ki bikri kal ke poore din (${formatINRSimple(dayCmp.previousSales)}) se ${Math.abs(dayCmp.percentChange)}% kam hai.`,
        reasonEn: `Today vs Yesterday (${dayCmp.percentChange}%)`,
        reasonHi: `Aaj vs Kal (${dayCmp.percentChange}%)`,
      });
    }
  }

  // 4. High concentration in a single operating expense category
  if (
    expenseAnalysis.topCategory7d &&
    expenseAnalysis.current7DaysTotal > 0 &&
    expenseAnalysis.topCategory7d.sharePercent >= 40
  ) {
    const topExp = expenseAnalysis.topCategory7d;
    recommendations.push({
      id: 'rec-expense-concentration',
      severity: 'info',
      titleEn: `${topExp.category} makes up ${topExp.sharePercent}% of 7-day shop expenses`,
      titleHi: `7-din ke kharch ka ${topExp.sharePercent}% sirf ${topExp.category} mein gaya`,
      bodyEn: `${topExp.category} totaled ${formatINRSimple(topExp.amount)} out of ${formatINRSimple(expenseAnalysis.current7DaysTotal)} in operating expenses over the last 7 days (${topExp.count} ${topExp.count === 1 ? 'entry' : 'entries'}). Stock purchases remain excluded from operating expenses.`,
      bodyHi: `Pichhle 7 din mein kul ${formatINRSimple(expenseAnalysis.current7DaysTotal)} dukaan kharch mein se ${formatINRSimple(topExp.amount)} ${topExp.category} par kharch hua (${topExp.count} entries). Stock khareed ko isse alag rakha gaya hai.`,
      reasonEn: `${topExp.sharePercent}% of 7-day expenses`,
      reasonHi: `7-din kharch ka ${topExp.sharePercent}%`,
    });
  }

  // 5. Partial or missing buying cost coverage
  if (current7DaysSummary.salesRevenue > 0 && current7DaysSummary.coverageStatus !== 'full') {
    const uncovered = current7DaysSummary.uncoveredSalesRevenue;
    recommendations.push({
      id: 'rec-cost-coverage',
      severity: 'info',
      titleEn:
        current7DaysSummary.coverageStatus === 'none'
          ? 'Add item Buying Prices to unlock real profit tracking'
          : `${current7DaysSummary.coveragePercent}% of 7-day sales have profit cost coverage`,
      titleHi:
        current7DaysSummary.coverageStatus === 'none'
          ? 'Asli munafa dekhne ke liye samaan ki khareed keemat jodein'
          : `7-din ki bikri ke sirf ${current7DaysSummary.coveragePercent}% par munafa hisaab hai`,
      bodyEn:
        current7DaysSummary.coverageStatus === 'none'
          ? `None of the ${formatINRSimple(current7DaysSummary.salesRevenue)} in 7-day sales have item buying costs yet. Add optional Buying Prices in Inventory and link items when selling.`
          : `${formatINRSimple(uncovered)} of your ${formatINRSimple(current7DaysSummary.salesRevenue)} 7-day sales lacks item buying cost data (general bundle sales or items without Buying Price).`,
      bodyHi:
        current7DaysSummary.coverageStatus === 'none'
          ? `Pichhle 7 din ki ${formatINRSimple(current7DaysSummary.salesRevenue)} bikri par abhi buying cost nahi hai. Inventory mein khareed keemat dalne se asli munafa dikhega.`
          : `7 din ki ${formatINRSimple(current7DaysSummary.salesRevenue)} bikri mein se ${formatINRSimple(uncovered)} par buying cost nahi hai (jaise general bundle bikri ya bina cost wale items).`,
      reasonEn: `${current7DaysSummary.coveragePercent}% 7-day cost coverage`,
      reasonHi: `${current7DaysSummary.coveragePercent}% cost coverage`,
    });
  }

  // 6. Fallback for empty / quiet periods or completely healthy operations
  if (recommendations.length === 0) {
    if (current7DaysSummary.transactionCount === 0 && todaySummary.transactionCount === 0) {
      recommendations.push({
        id: 'rec-start-logging',
        severity: 'info',
        titleEn: 'Start recording sales and expenses by voice or Quick Entry',
        titleHi: 'Voice ya Quick Entry se bikri aur kharch darj karna shuru karein',
        bodyEn:
          'No transactions are recorded in the last 7 days yet. Tap the microphone on Dashboard and say "Sold 2 kg rice" or "Spent 120 on auto fare".',
        bodyHi:
          'Pichhle 7 din mein koi entry nahi hai. Dashboard par mic dabakar bolein "2 kilo chawal becha" ya "120 rupaye auto bhada diya".',
        reasonEn: '0 transactions in last 7 days',
        reasonHi: 'Pichhle 7 din mein 0 entries',
      });
    } else {
      recommendations.push({
        id: 'rec-healthy-operations',
        severity: 'info',
        titleEn: `Steady week: ${formatINRSimple(current7DaysSummary.salesRevenue)} in 7-day sales & healthy stock`,
        titleHi: `7-din mein ${formatINRSimple(current7DaysSummary.salesRevenue)} bikri aur sabhi stock theek hain`,
        bodyEn: `All ${inventoryHealth.totalProducts} inventory items are above minimum thresholds, with ${formatINRSimple(current7DaysSummary.operatingExpenses)} in operating expenses and ${formatINRSimple(current7DaysSummary.inventoryPurchases)} in stock restocking tracked separately.`,
        bodyHi: `Dukaan ke sabhi ${inventoryHealth.totalProducts} items minimum stock se upar hain. ${formatINRSimple(current7DaysSummary.operatingExpenses)} baaki kharch aur ${formatINRSimple(current7DaysSummary.inventoryPurchases)} stock khareed alag-alag darj hain.`,
        reasonEn: '100% stock health & separated costs',
        reasonHi: 'Stock healthy aur hisaab alag',
      });
    }
  }

  return recommendations;
}

export function buildBusinessIntelligence(
  transactions: Transaction[],
  products: Product[],
  referenceDate: Date = new Date()
): BusinessIntelligenceReport {
  const todayStart = getLocalDayStart(referenceDate);
  const referenceDateKey = toLocalDateKey(todayStart);
  const yesterdayKey = toLocalDateKey(addLocalDays(todayStart, -1));

  // Build chronologically ordered 7-day keys: [day-6, ..., today]
  const current7DayDates: Date[] = [];
  const current7DayKeySet = new Set<string>();
  for (let offset = -6; offset <= 0; offset += 1) {
    const d = addLocalDays(todayStart, offset);
    current7DayDates.push(d);
    current7DayKeySet.add(toLocalDateKey(d));
  }

  // Strictly disjoint previous 7-day keys: [day-13, ..., day-7]
  const previous7DayKeySet = new Set<string>();
  for (let offset = -13; offset <= -7; offset += 1) {
    previous7DayKeySet.add(toLocalDateKey(addLocalDays(todayStart, offset)));
  }

  const txByDateKey = new Map<string, Transaction[]>();
  const todayTxs: Transaction[] = [];
  const yesterdayTxs: Transaction[] = [];
  const current7DaysTxs: Transaction[] = [];
  const previous7DaysTxs: Transaction[] = [];

  let validTransactionCount = 0;
  let invalidTransactionCount = 0;

  for (const tx of transactions) {
    if (!isValidTransaction(tx)) {
      invalidTransactionCount += 1;
      continue;
    }
    validTransactionCount += 1;
    const txDate = new Date(Date.parse(tx.timestamp));
    const dateKey = toLocalDateKey(txDate);

    const dayList = txByDateKey.get(dateKey) ?? [];
    dayList.push(tx);
    txByDateKey.set(dateKey, dayList);

    if (dateKey === referenceDateKey) {
      todayTxs.push(tx);
    }
    if (dateKey === yesterdayKey) {
      yesterdayTxs.push(tx);
    }
    if (current7DayKeySet.has(dateKey)) {
      current7DaysTxs.push(tx);
    } else if (previous7DayKeySet.has(dateKey)) {
      previous7DaysTxs.push(tx);
    }
  }

  const todaySummary = calculateFinancialSummary(todayTxs);
  const yesterdaySummary = calculateFinancialSummary(yesterdayTxs);
  const current7DaysSummary = calculateFinancialSummary(current7DaysTxs);
  const previous7DaysSummary = calculateFinancialSummary(previous7DaysTxs);

  const dailySeries: DailyBusinessMetrics[] = current7DayDates.map((d) => {
    const dateKey = toLocalDateKey(d);
    const isToday = dateKey === referenceDateKey;
    const dayTxs = txByDateKey.get(dateKey) ?? [];
    const weekdayLabel = d.toLocaleDateString('en-IN', { weekday: 'short' });
    const fullDateLabel = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    return {
      dateKey,
      shortLabel: isToday ? 'Today' : weekdayLabel,
      fullDateLabel,
      isToday,
      summary: calculateFinancialSummary(dayTxs),
    };
  });

  const current7DaySales = current7DaysTxs.filter((tx) => tx.type === 'sale');
  const { byRevenue, byQuantity, coverage } = aggregateTopProducts(current7DaySales, products);

  const todayCategories = aggregateExpenseCategories(todayTxs, todaySummary.operatingExpenses);
  const current7DaysCategories = aggregateExpenseCategories(
    current7DaysTxs,
    current7DaysSummary.operatingExpenses
  );

  const refundToday =
    todayCategories.find((c) => c.isRefundCategory)?.amount ?? 0;
  const refund7d =
    current7DaysCategories.find((c) => c.isRefundCategory)?.amount ?? 0;

  const expenseAnalysis: ExpenseAnalysis = {
    todayTotal: todaySummary.operatingExpenses,
    current7DaysTotal: current7DaysSummary.operatingExpenses,
    previous7DaysTotal: previous7DaysSummary.operatingExpenses,
    deltaVsPrevious7Days: roundCurrency(
      current7DaysSummary.operatingExpenses - previous7DaysSummary.operatingExpenses
    ),
    hasPrevious7DaysData: previous7DaysTxs.length > 0,
    todayCategories,
    current7DaysCategories,
    topCategoryToday: todayCategories[0] ?? null,
    topCategory7d: current7DaysCategories[0] ?? null,
    refundTotalToday: refundToday,
    refundTotal7d: refund7d,
    hasRefundExpenses7d: refund7d > 0,
  };

  const outOfStockItems = products.filter((p) => p.quantity <= 0);
  const lowStockItems = products.filter(
    (p) => p.quantity > 0 && p.quantity <= p.lowStockThreshold
  );
  const attentionItems = [
    ...outOfStockItems,
    ...[...lowStockItems].sort(
      (a, b) =>
        a.quantity / Math.max(a.lowStockThreshold, 1) -
        b.quantity / Math.max(b.lowStockThreshold, 1)
    ),
  ];

  const totalRetailStockValue = roundCurrency(
    products.reduce((sum, p) => {
      const qty = Number.isFinite(p.quantity) ? Math.max(0, p.quantity) : 0;
      const price = Number.isFinite(p.pricePerUnit) ? Math.max(0, p.pricePerUnit) : 0;
      return sum + qty * price;
    }, 0)
  );
  const productsWithCostCount = products.filter(
    (p) => typeof p.costPrice === 'number' && Number.isFinite(p.costPrice) && p.costPrice >= 0
  ).length;

  const inventoryHealth: InventoryHealthSummary = {
    totalProducts: products.length,
    healthyCount: Math.max(0, products.length - attentionItems.length),
    outOfStockItems,
    lowStockItems,
    attentionItems,
    totalRetailStockValue,
    productsWithCostCount,
  };

  const comparisons = {
    todayVsYesterday: buildPeriodComparison(todaySummary, yesterdaySummary, true),
    thisWeekVsLastWeek: buildPeriodComparison(current7DaysSummary, previous7DaysSummary, false),
  };

  const recommendations = buildRecommendations({
    todaySummary,
    current7DaysSummary,
    topProductsByRevenue: byRevenue,
    expenseAnalysis,
    inventoryHealth,
    comparisons,
  });

  return {
    referenceDateKey,
    validTransactionCount,
    invalidTransactionCount,
    todaySummary,
    yesterdaySummary,
    current7DaysSummary,
    previous7DaysSummary,
    dailySeries,
    topProductsByRevenue: byRevenue,
    topProductsByQuantity: byQuantity,
    productAnalyticsCoverage: coverage,
    expenseAnalysis,
    inventoryHealth,
    comparisons,
    recommendations,
  };
}
