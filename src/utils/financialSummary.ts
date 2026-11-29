import { Transaction } from '../types/business';

export type ProfitCoverageStatus = 'none' | 'partial' | 'full';

export interface FinancialSummary {
  /** Total sales revenue across all sales (type === 'sale') */
  salesRevenue: number;
  /** Sales revenue from transactions that have reliable unitCost + quantity data */
  coveredSalesRevenue: number;
  /** Sales revenue lacking reliable cost data */
  uncoveredSalesRevenue: number;
  /** Cost of Goods Sold computed from eligible product-linked sales (quantity * unitCost) */
  eligibleCogs: number;
  /** Percentage of total sales revenue covered by reliable cost data (0-100) */
  coveragePercent: number;
  /** 'none' when no sales have cost data; 'partial' when some lack cost data; 'full' when 100% of sales have cost data */
  coverageStatus: ProfitCoverageStatus;
  /** True when profit is computed on only a subset of sales */
  isPartialProfit: boolean;
  /** Total spent buying inventory stock (type === 'purchase'), kept distinct from operating expenses and profit */
  inventoryPurchases: number;
  /** Total operating expenses (type === 'expense': rent, electricity, bags, transport, refunds, etc.) */
  operatingExpenses: number;
  /** Combined cash paid out = inventoryPurchases + operatingExpenses */
  totalCashOutflow: number;
  /** Cash in minus cash out = salesRevenue - totalCashOutflow (NOT accounting profit) */
  netCashFlow: number;
  /** Eligible Sales Revenue - Eligible COGS, or null when no sales have reliable cost data */
  grossProfit: number | null;
  /** Gross Profit - Operating Expenses, or null when no sales have reliable cost data */
  netOperatingProfit: number | null;
  /** True when at least one sale has reliable cost data to compute gross/net profit */
  canCalculateProfit: boolean;
  profitUnavailableReason: string;
  profitUnavailableReasonHi: string;
  transactionCount: number;
  saleCount: number;
  coveredSaleCount: number;
  uncoveredSaleCount: number;
  purchaseCount: number;
  expenseCount: number;
}

function roundCurrency(value: number): number {
  return Number(value.toFixed(2));
}

function hasReliableSaleCost(tx: Transaction): tx is Transaction & { quantity: number; unitCost: number } {
  return (
    tx.type === 'sale' &&
    typeof tx.quantity === 'number' &&
    Number.isFinite(tx.quantity) &&
    tx.quantity > 0 &&
    typeof tx.unitCost === 'number' &&
    Number.isFinite(tx.unitCost) &&
    tx.unitCost >= 0
  );
}

/**
 * Computes consistent, honest financial totals from transactions without
 * treating inventory stock purchases as operating expenses or fabricating
 * gross/net profit for sales that lack historical buying cost snapshots.
 */
export function calculateFinancialSummary(transactions: Transaction[]): FinancialSummary {
  let salesRevenue = 0;
  let coveredSalesRevenue = 0;
  let uncoveredSalesRevenue = 0;
  let eligibleCogs = 0;
  let inventoryPurchases = 0;
  let operatingExpenses = 0;
  let saleCount = 0;
  let coveredSaleCount = 0;
  let uncoveredSaleCount = 0;
  let purchaseCount = 0;
  let expenseCount = 0;

  for (const tx of transactions) {
    if (!Number.isFinite(tx.amount)) continue;
    if (tx.type === 'sale') {
      salesRevenue += tx.amount;
      saleCount += 1;
      if (hasReliableSaleCost(tx)) {
        coveredSalesRevenue += tx.amount;
        eligibleCogs += tx.quantity * tx.unitCost;
        coveredSaleCount += 1;
      } else {
        uncoveredSalesRevenue += tx.amount;
        uncoveredSaleCount += 1;
      }
    } else if (tx.type === 'purchase') {
      inventoryPurchases += tx.amount;
      purchaseCount += 1;
    } else if (tx.type === 'expense') {
      operatingExpenses += tx.amount;
      expenseCount += 1;
    }
  }

  salesRevenue = roundCurrency(salesRevenue);
  coveredSalesRevenue = roundCurrency(coveredSalesRevenue);
  uncoveredSalesRevenue = roundCurrency(uncoveredSalesRevenue);
  eligibleCogs = roundCurrency(eligibleCogs);
  inventoryPurchases = roundCurrency(inventoryPurchases);
  operatingExpenses = roundCurrency(operatingExpenses);

  const totalCashOutflow = roundCurrency(inventoryPurchases + operatingExpenses);
  const netCashFlow = roundCurrency(salesRevenue - totalCashOutflow);

  const canCalculateProfit = coveredSaleCount > 0 && coveredSalesRevenue > 0;
  const coverageStatus: ProfitCoverageStatus = !canCalculateProfit
    ? 'none'
    : uncoveredSaleCount === 0
    ? 'full'
    : 'partial';
  const isPartialProfit = coverageStatus === 'partial';
  const coveragePercent =
    salesRevenue > 0 ? Math.min(100, Math.round((coveredSalesRevenue / salesRevenue) * 100)) : 0;

  const grossProfit = canCalculateProfit ? roundCurrency(coveredSalesRevenue - eligibleCogs) : null;
  const netOperatingProfit =
    grossProfit !== null ? roundCurrency(grossProfit - operatingExpenses) : null;

  return {
    salesRevenue,
    coveredSalesRevenue,
    uncoveredSalesRevenue,
    eligibleCogs,
    coveragePercent,
    coverageStatus,
    isPartialProfit,
    inventoryPurchases,
    operatingExpenses,
    totalCashOutflow,
    netCashFlow,
    grossProfit,
    netOperatingProfit,
    canCalculateProfit,
    profitUnavailableReason:
      'Add a Buying Price to products in Inventory so product-linked sales can calculate real gross and net profit.',
    profitUnavailableReasonHi:
      'Inventory mein samaan ki khareed keemat (Buying Price) jodein taaki bikri par asli gross aur net munafa dikh sake.',
    transactionCount: transactions.length,
    saleCount,
    coveredSaleCount,
    uncoveredSaleCount,
    purchaseCount,
    expenseCount,
  };
}
