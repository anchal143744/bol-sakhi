import {
  CommandOutcome,
  ConversationContext,
  CreditEntry,
  FollowUpSuggestion,
  Product,
  QueryTimePeriod,
  QueryTopic,
  Transaction,
} from '../types/business';
import {
  buildBusinessIntelligence,
  PeriodComparison,
  ProductSalesMetric,
} from './businessAnalytics';
import {
  BusinessIntelligenceEngineResult,
  runBusinessIntelligenceEngine,
} from './businessIntelligenceEngine';
import { FinancialSummary } from './financialSummary';
import { formatINR } from './formatters';
import { findProductForTransaction, roundStockQty } from './inventoryIntegrity';

const CONTEXT_TTL_MS = 10 * 60 * 1000;

export interface BusinessQueryInput {
  text: string;
  lower: string;
  products: Product[];
  transactions: Transaction[];
  creditEntries: CreditEntry[];
  matchedProduct?: Product;
  ambiguousProducts?: Product[];
  numbers: number[];
  context?: ConversationContext;
  referenceDate: Date;
}

const STOP_QUERY_PARTIES = new Set([
  'aaj',
  'ajj',
  'today',
  'kal',
  'yesterday',
  'abhi',
  'shop',
  'dukaan',
  'dukan',
  'me',
  'my',
  'i',
  'we',
  'us',
  'our',
  'mere',
  'mera',
  'meri',
  'customer',
  'customers',
  'grahak',
  'supplier',
  'suppliers',
  'vendor',
  'party',
  'someone',
  'anyone',
  'who',
  'kisko',
  'kis',
  'kisne',
  'he',
  'she',
  'they',
  'him',
  'his',
  'her',
  'them',
  'their',
  'usne',
  'uska',
  'uski',
  'unke',
  'unka',
  'unhone',
  'woh',
  'vo',
  'ye',
  'yeh',
  'it',
  'this',
  'that',
  'paise',
  'paisa',
  'money',
  'credit',
  'udhaar',
  'udhar',
  'udhaari',
  'udhari',
  'khata',
  'pending',
  'baki',
  'baaki',
  'total',
  'kitna',
  'kitne',
  'kina',
  'kinna',
  'kinni',
  'kinne',
  'how',
  'much',
  'settlement',
  'settlements',
  'entries',
  'entry',
]);

function isFresh(context: ConversationContext | undefined, nowMs: number): ConversationContext | undefined {
  if (!context || !context.lastTimestamp) return undefined;
  if (nowMs - context.lastTimestamp > CONTEXT_TTL_MS) return undefined;
  return context;
}

function buildContext(
  nowMs: number,
  updates: Partial<ConversationContext>
): ConversationContext {
  return {
    lastTimestamp: nowMs,
    ...updates,
  };
}

function detectTimePeriod(lower: string): QueryTimePeriod | undefined {
  if (/(prior\s*7\s*days|previous\s*7\s*days|previous\s*week|last\s*to\s*last|pichhle\s*se\s*pichhle)/.test(lower)) {
    return 'prior_7d';
  }
  if (
    /(this\s*week|last\s*week|past\s*7\s*days|last\s*7\s*days|7\s*days|7\s*din|weekly|is\s*hafte|iss\s*hafte|ish\s*hafte|hafte|hafta|pichhle\s*hafte|pichle\s*hafte|पिछले\s*7\s*दिन|इस\s*हफ्ते|7\s*दिन)/.test(
      lower
    )
  ) {
    return '7d';
  }
  if (/(yesterday|kal|कल)/.test(lower)) {
    return 'yesterday';
  }
  if (/(today|aaj|ajj|आज)/.test(lower)) {
    return 'today';
  }
  return undefined;
}

function getSummaryForPeriod(
  engine: BusinessIntelligenceEngineResult,
  period: QueryTimePeriod
): FinancialSummary {
  if (period === 'yesterday') return engine.report.yesterdaySummary;
  if (period === '7d') return engine.financialIntelligence.last7Days;
  if (period === 'prior_7d') return engine.report.previous7DaysSummary;
  return engine.financialIntelligence.today;
}

function getPeriodLabels(period: QueryTimePeriod): {
  enTitle: string;
  enPhrase: string;
  hiPhrase: string;
} {
  switch (period) {
    case 'yesterday':
      return { enTitle: "Yesterday's", enPhrase: 'yesterday', hiPhrase: 'Kal' };
    case '7d':
      return { enTitle: '7-Day', enPhrase: 'the last 7 days', hiPhrase: 'Pichhle 7 din mein' };
    case 'prior_7d':
      return { enTitle: 'Prior 7-Day', enPhrase: 'the prior 7 days', hiPhrase: 'Usse pichhle 7 din mein' };
    case 'today':
    default:
      return { enTitle: "Today's", enPhrase: 'today', hiPhrase: 'Aaj' };
  }
}

function getExpenseBreakdownForPeriod(
  engine: BusinessIntelligenceEngineResult,
  period: QueryTimePeriod
) {
  if (period === '7d') {
    return {
      total: engine.report.expenseAnalysis.current7DaysTotal,
      categories: engine.report.expenseAnalysis.current7DaysCategories,
      topCategory: engine.report.expenseAnalysis.topCategory7d,
    };
  }
  if (period === 'today') {
    return {
      total: engine.report.expenseAnalysis.todayTotal,
      categories: engine.report.expenseAnalysis.todayCategories,
      topCategory: engine.report.expenseAnalysis.todayCategories[0] ?? null,
    };
  }
  const summary = getSummaryForPeriod(engine, period);
  return {
    total: summary.operatingExpenses,
    categories: [],
    topCategory: null,
  };
}

function findPartyFromQuery(
  text: string,
  lower: string,
  creditEntries: CreditEntry[]
): { partyName?: string; matchedEntries: CreditEntry[] } {
  // 1. Direct match against existing party names in ledger (longest first)
  const uniqueNames = Array.from(
    new Map(
      creditEntries
        .map((c) => c.partyName.trim())
        .filter((n) => n.length >= 2)
        .map((n) => [n.toLowerCase(), n])
    ).values()
  ).sort((a, b) => b.length - a.length);

  for (const name of uniqueNames) {
    const escaped = name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`, 'iu');
    if (regex.test(lower)) {
      const matchedEntries = creditEntries.filter(
        (c) => c.partyName.trim().toLowerCase() === name.toLowerCase()
      );
      return { partyName: name, matchedEntries };
    }
  }

  // 2. Grammatical extraction even when party has 0 ledger records yet
  const patterns = [
    /\b(?:does|did|has|is)\s+([A-Za-z][A-Za-z.']*(?:\s+[A-Za-z][A-Za-z.']*)?)\s+(?:owe|owes|pay|paid|have)\b/i,
    /(?:^|\b)([A-Za-z][A-Za-z.']*(?:\s+[A-Za-z][A-Za-z.']*)?)\s+(?:da|di|de|ka|ki|ke|ko|ne|se)\s+(?:udhaar|udhar|udhari|credit|khata|kitna|kina|kinna|baki|baaki|pending|chukta|paid)\b/i,
    /(?:^|\s)([\u0900-\u097F]+(?:\s+[\u0900-\u097F]+)?)\s+(?:का|की|के|को|ने|से)\s+(?:उधार|उधारी|खाता|कितना|बाकी|बकाया)/,
    /\b(?:from|for|to|of)\s+([A-Za-z][A-Za-z.']*(?:\s+[A-Za-z][A-Za-z.']*)?)\b/i,
  ];

  for (const pat of patterns) {
    const m = text.match(pat);
    if (!m) continue;
    const raw = m[1].trim();
    const words = raw.split(/\s+/);
    if (words.every((w) => STOP_QUERY_PARTIES.has(w.toLowerCase()))) continue;
    if (STOP_QUERY_PARTIES.has(words[0].toLowerCase())) continue;
    const formatted = words
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
    const matchedEntries = creditEntries.filter(
      (c) => c.partyName.trim().toLowerCase() === formatted.toLowerCase()
    );
    return { partyName: formatted, matchedEntries };
  }

  return { matchedEntries: [] };
}

function buildPartyCreditOutcome(params: {
  partyName: string;
  creditEntries: CreditEntry[];
  focusSettlements: boolean;
  nowMs: number;
}): CommandOutcome {
  const { partyName, creditEntries, focusSettlements, nowMs } = params;
  const key = partyName.trim().toLowerCase();
  const entries = creditEntries.filter((c) => c.partyName.trim().toLowerCase() === key);

  if (entries.length === 0) {
    return {
      ok: true,
      intent: 'query_credit',
      title: `No Udhaar records found for ${partyName}`,
      detail: `Checked your Udhaar Khata: ${partyName} has ₹0 pending and no recorded settlements.`,
      spokenReply: `There are no Udhaar or settlement records found for ${partyName}.`,
      hindiReply: `Udhaar Khata mein ${partyName} ke naam par koi baki ya settlement record nahi mila.`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_credit',
        lastQueryTopic: 'credit',
        lastPartyName: partyName,
      }),
      followUpSuggestions: [
        { labelEn: 'Pending credit', labelHi: 'Kul pending udhaar', queryText: 'Pending credit' },
        { labelEn: 'Show settlements', labelHi: 'Chukta hisaab', queryText: 'Show settlements' },
      ],
    };
  }

  let pendingOwedToShop = 0;
  let pendingOwedByShop = 0;
  let pendingCount = 0;
  let paidCount = 0;
  let paidOwedToShop = 0;
  let paidOwedByShop = 0;

  for (const e of entries) {
    if (e.status === 'pending') {
      pendingCount += 1;
      if (e.direction === 'owed_to_shop') pendingOwedToShop += e.amount;
      else pendingOwedByShop += e.amount;
    } else {
      paidCount += 1;
      if (e.direction === 'owed_to_shop') paidOwedToShop += e.amount;
      else paidOwedByShop += e.amount;
    }
  }

  pendingOwedToShop = Number(pendingOwedToShop.toFixed(2));
  pendingOwedByShop = Number(pendingOwedByShop.toFixed(2));
  paidOwedToShop = Number(paidOwedToShop.toFixed(2));
  paidOwedByShop = Number(paidOwedByShop.toFixed(2));
  const totalPaid = Number((paidOwedToShop + paidOwedByShop).toFixed(2));

  const followUps: FollowUpSuggestion[] = focusSettlements
    ? [
        {
          labelEn: `Pending for ${partyName}`,
          labelHi: `${partyName} ka baki`,
          queryText: `How much does ${partyName} owe?`,
        },
        { labelEn: 'All credit entries', labelHi: 'Sabhi udhaar', queryText: 'Show credit entries' },
      ]
    : [
        {
          labelEn: 'Did they pay anything?',
          labelHi: 'Chukta kiya kya?',
          queryText: 'Did he pay anything?',
        },
        { labelEn: 'All credit entries', labelHi: 'Sabhi udhaar', queryText: 'Show credit entries' },
      ];

  if (focusSettlements) {
    if (paidCount === 0) {
      return {
        ok: true,
        intent: 'query_credit',
        title: `No settlements recorded for ${partyName}`,
        detail: `${partyName} has ${pendingCount} pending Khata ${
          pendingCount === 1 ? 'entry' : 'entries'
        } (${formatINR(pendingOwedToShop)} owed to shop, ${formatINR(pendingOwedByShop)} owed by shop) and 0 paid entries.`,
        spokenReply: `${partyName} has not settled any Udhaar yet. ${
          pendingOwedToShop > 0
            ? `${pendingOwedToShop} rupees is still owed to the shop.`
            : `${pendingOwedByShop} rupees is owed by the shop.`
        }`,
        hindiReply: `${partyName} ki koi settlement ya chukta entry abhi nahi hai. Abhi ${
          pendingOwedToShop > 0
            ? `${pendingOwedToShop} rupaye lena baki hai.`
            : `${pendingOwedByShop} rupaye dena baki hai.`
        }`,
        updatedContext: buildContext(nowMs, {
          lastIntent: 'query_credit',
          lastQueryTopic: 'credit',
          lastPartyName: entries[0].partyName,
        }),
        followUpSuggestions: followUps,
      };
    }

    return {
      ok: true,
      intent: 'query_credit',
      title: `${entries[0].partyName} settled ${formatINR(totalPaid)} (${paidCount} ${
        paidCount === 1 ? 'entry' : 'entries'
      })`,
      detail: `${entries[0].partyName} has ${paidCount} paid ${
        paidCount === 1 ? 'entry' : 'entries'
      } totaling ${formatINR(totalPaid)}${
        pendingCount > 0
          ? `, and still has ${formatINR(pendingOwedToShop || pendingOwedByShop)} pending.`
          : ' — no pending balance left.'
      }`,
      spokenReply: `Yes, ${entries[0].partyName} has ${paidCount} settled ${
        paidCount === 1 ? 'entry' : 'entries'
      } totaling ${totalPaid} rupees.${
        pendingCount > 0 ? ` ${pendingOwedToShop || pendingOwedByShop} rupees remains pending.` : ''
      }`,
      hindiReply: `Haan, ${entries[0].partyName} ke ${paidCount} chukta records hain (kul ${totalPaid} rupaye).${
        pendingCount > 0
          ? ` Abhi ${pendingOwedToShop || pendingOwedByShop} rupaye aur baki hain.`
          : ' Koi baki nahi hai.'
      }`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_credit',
        lastQueryTopic: 'credit',
        lastPartyName: entries[0].partyName,
      }),
      followUpSuggestions: followUps,
    };
  }

  const primaryBalanceText =
    pendingOwedToShop > 0
      ? `${entries[0].partyName} owes ${formatINR(pendingOwedToShop)}`
      : pendingOwedByShop > 0
      ? `Shop owes ${entries[0].partyName} ${formatINR(pendingOwedByShop)}`
      : `${entries[0].partyName} has ₹0 pending`;

  return {
    ok: true,
    intent: 'query_credit',
    title: primaryBalanceText,
    detail: `Udhaar Khata for ${entries[0].partyName}: ${formatINR(
      pendingOwedToShop
    )} Lena (owed to shop) · ${formatINR(pendingOwedByShop)} Dena (shop owes) across ${pendingCount} pending and ${paidCount} paid (${formatINR(totalPaid)} settled).`,
    spokenReply:
      pendingOwedToShop > 0
        ? `${entries[0].partyName} owes your shop ${pendingOwedToShop} rupees across ${pendingCount} pending ${
            pendingCount === 1 ? 'entry' : 'entries'
          }.${paidCount > 0 ? ` ${totalPaid} rupees was already settled.` : ''}`
        : pendingOwedByShop > 0
        ? `Your shop owes ${entries[0].partyName} ${pendingOwedByShop} rupees.`
        : `${entries[0].partyName} has zero pending Udhaar right now (${totalPaid} rupees settled).`,
    hindiReply:
      pendingOwedToShop > 0
        ? `${entries[0].partyName} par ${pendingOwedToShop} rupaye udhaar (Lena) baki hain.${
            paidCount > 0 ? ` Pehle ${totalPaid} rupaye chukta ho chuke hain.` : ''
          }`
        : pendingOwedByShop > 0
        ? `Dukaan ko ${entries[0].partyName} ko ${pendingOwedByShop} rupaye dene hain.`
        : `${entries[0].partyName} par abhi ₹0 baki hai (${totalPaid} rupaye chukta ho chuke).`,
    updatedContext: buildContext(nowMs, {
      lastIntent: 'query_credit',
      lastQueryTopic: 'credit',
      lastPartyName: entries[0].partyName,
    }),
    followUpSuggestions: followUps,
  };
}

function buildProductSalesOutcome(params: {
  product: Product;
  transactions: Transaction[];
  products: Product[];
  engine: BusinessIntelligenceEngineResult;
  nowMs: number;
}): CommandOutcome {
  const { product, transactions, products, engine, nowMs } = params;
  const metric: ProductSalesMetric | undefined = engine.productIntelligence.topByRevenue.find(
    (m) => m.productId === product.id
  );
  const contribution = engine.productIntelligence.topByRevenue.find(
    (m) => m.productId === product.id
  );

  // Also check total all-time linked sales if 7d is zero
  let allTimeRev = 0;
  let allTimeQty = 0;
  let allTimeCount = 0;
  for (const tx of transactions) {
    if (tx.type !== 'sale' || !Number.isFinite(tx.amount) || tx.amount <= 0) continue;
    const matched = findProductForTransaction(products, tx);
    if (matched?.id === product.id) {
      allTimeRev += tx.amount;
      allTimeCount += 1;
      if (typeof tx.quantity === 'number' && Number.isFinite(tx.quantity) && tx.quantity > 0) {
        allTimeQty = roundStockQty(allTimeQty + tx.quantity);
      }
    }
  }

  const followUps: FollowUpSuggestion[] = [
    {
      labelEn: `Check ${product.name} stock`,
      labelHi: `${product.hindiName || product.name} ka stock`,
      queryText: `How much ${product.name} is left?`,
    },
    {
      labelEn: 'Top selling products',
      labelHi: 'Sabse zyada bika',
      queryText: 'What sold the most?',
    },
    {
      labelEn: 'Compare last week',
      labelHi: 'Pichhle hafte se tulna',
      queryText: 'Compare sales to last week',
    },
  ];

  if (!metric) {
    return {
      ok: true,
      intent: 'query_earnings',
      title: `${product.name}: ₹0 product-linked sales in last 7 days`,
      detail:
        allTimeCount > 0
          ? `No sales linked to ${product.name} in the last 7 days. Older recorded sales total ${formatINR(allTimeRev)} (${allTimeCount} ${allTimeCount === 1 ? 'sale' : 'sales'}). Current stock: ${product.quantity} ${product.unit}.`
          : `No recorded sales are linked to ${product.name} yet. Current stock: ${product.quantity} ${product.unit}. Note: unlinked counter sales are excluded rather than estimated.`,
      spokenReply: `There are no recorded sales linked to ${product.name} in the last 7 days. Current stock is ${product.quantity} ${product.unit}.`,
      hindiReply: `Pichhle 7 din mein ${product.hindiName || product.name} se judi koi bikri darj nahi hai. Abhi stock ${product.quantity} ${product.unit} hai.`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_earnings',
        lastQueryTopic: 'products',
        lastProductId: product.id,
        lastTimePeriod: '7d',
      }),
      followUpSuggestions: followUps,
    };
  }

  const shareNote =
    contribution && contribution.revenueSharePercent > 0
      ? ` (${contribution.revenueSharePercent}% of 7-day sales)`
      : '';

  return {
    ok: true,
    intent: 'query_earnings',
    title: `${product.name} 7-day sales: ${formatINR(metric.totalRevenue)}${shareNote}`,
    detail: `Recorded ${metric.saleCount} ${metric.saleCount === 1 ? 'sale' : 'sales'} of ${product.name} in the last 7 days totaling ${formatINR(metric.totalRevenue)} (${metric.totalQuantity} ${product.unit}). Remaining stock: ${product.quantity} ${product.unit}.`,
    spokenReply: `In the last 7 days, ${product.name} recorded ${metric.totalRevenue} rupees across ${metric.saleCount} ${metric.saleCount === 1 ? 'sale' : 'sales'} (${metric.totalQuantity} ${product.unit}). ${product.quantity} ${product.unit} remains in stock.`,
    hindiReply: `Pichhle 7 din mein ${product.hindiName || product.name} ki ${metric.saleCount} bikri se ${metric.totalRevenue} rupaye aaye (${metric.totalQuantity} ${product.unit}). Abhi ${product.quantity} ${product.unit} stock bacha hai.`,
    updatedContext: buildContext(nowMs, {
      lastIntent: 'query_earnings',
      lastQueryTopic: 'products',
      lastProductId: product.id,
      lastTimePeriod: '7d',
    }),
    followUpSuggestions: followUps,
  };
}

function buildStockForProductOutcome(
  product: Product,
  nowMs: number
): CommandOutcome {
  const isOut = product.quantity <= 0;
  const isLow = product.quantity <= product.lowStockThreshold;
  const statusText = isOut
    ? 'Out of stock — reorder immediately.'
    : isLow
    ? 'Low stock — consider reordering soon.'
    : 'Stock level is healthy.';

  return {
    ok: true,
    intent: 'query_stock',
    title: `${product.name}: ${product.quantity} ${product.unit} left`,
    detail: `${statusText} Minimum threshold: ${product.lowStockThreshold} ${product.unit} · Rate: ${formatINR(product.pricePerUnit)}/${product.unit}.`,
    spokenReply: `You have ${product.quantity} ${product.unit} of ${product.name} left in stock.${
      isOut ? ' It is out of stock.' : isLow ? ' Stock is running low.' : ''
    }`,
    hindiReply: `${product.hindiName || product.name} abhi ${product.quantity} ${product.unit} bacha hai.${
      isOut ? ' Stock khatam ho chuka hai.' : isLow ? ' Stock kam ho raha hai.' : ''
    }`,
    updatedContext: buildContext(nowMs, {
      lastIntent: 'query_stock',
      lastQueryTopic: 'inventory',
      lastProductId: product.id,
    }),
    followUpSuggestions: [
      {
        labelEn: `Show ${product.name} sales`,
        labelHi: `${product.hindiName || product.name} ki bikri`,
        queryText: `How much ${product.name} sold?`,
      },
      { labelEn: 'Low stock items', labelHi: 'Kam stock items', queryText: 'Low stock items' },
    ],
  };
}

function buildSalesOutcome(params: {
  engine: BusinessIntelligenceEngineResult;
  period: QueryTimePeriod;
  nowMs: number;
}): CommandOutcome {
  const { engine, period, nowMs } = params;
  const s = getSummaryForPeriod(engine, period);
  const { enTitle, enPhrase, hiPhrase } = getPeriodLabels(period);

  const profitLine =
    s.coverageStatus === 'full' && s.netOperatingProfit !== null
      ? `Net Profit: ${formatINR(s.netOperatingProfit)}`
      : s.coverageStatus === 'partial' && s.netOperatingProfit !== null
      ? `Partial Profit (${s.coveragePercent}% coverage): ${formatINR(s.netOperatingProfit)}`
      : 'Profit unavailable (missing item buying costs)';

  const followUps: FollowUpSuggestion[] =
    period === 'today'
      ? [
          { labelEn: "Yesterday's sales", labelHi: 'Kal ki bikri', queryText: 'Yesterday?' },
          { labelEn: 'Weekly sales', labelHi: 'Is hafte ki bikri', queryText: 'This week sales' },
          { labelEn: 'Top selling product', labelHi: 'Sabse zyada bika', queryText: 'What sold the most?' },
        ]
      : period === 'yesterday'
      ? [
          { labelEn: "Today's sales", labelHi: 'Aaj ki bikri', queryText: "Today's sales" },
          { labelEn: 'Compare to yesterday', labelHi: 'Aaj vs Kal', queryText: 'Compare today to yesterday' },
        ]
      : [
          { labelEn: 'Compare prior week', labelHi: 'Pichhle hafte se tulna', queryText: 'Compare sales to last week' },
          { labelEn: 'Top selling product', labelHi: 'Sabse zyada bika', queryText: 'What sold the most?' },
          { labelEn: '7-day cash flow', labelHi: '7-din cash flow', queryText: 'Cash flow this week' },
        ];

  return {
    ok: true,
    intent: 'query_earnings',
    title: `${enTitle} Sales: ${formatINR(s.salesRevenue)} (${s.saleCount} ${
      s.saleCount === 1 ? 'sale' : 'sales'
    })`,
    detail: `Recorded ${s.saleCount} ${s.saleCount === 1 ? 'sale' : 'sales'} for ${enPhrase} totaling ${formatINR(
      s.salesRevenue
    )}. Operating Expenses: ${formatINR(s.operatingExpenses)} · Stock Purchases: ${formatINR(
      s.inventoryPurchases
    )} (separate) · Net Cash Flow: ${formatINR(s.netCashFlow)} · ${profitLine}. Pending Udhaar is excluded.`,
    spokenReply: `${enTitle} sales total ${s.salesRevenue} rupees across ${s.saleCount} ${
      s.saleCount === 1 ? 'sale' : 'sales'
    }. Operating expenses are ${s.operatingExpenses} rupees, stock purchases are ${s.inventoryPurchases} rupees, and net cash flow is ${s.netCashFlow} rupees.`,
    hindiReply: `${hiPhrase} kul bikri ${s.salesRevenue} rupaye (${s.saleCount} sales) rahi. Dukaan kharch ${s.operatingExpenses} rupaye aur stock khareed ${s.inventoryPurchases} rupaye alag hain; Net Cash Flow ${s.netCashFlow} rupaye hai.`,
    updatedContext: buildContext(nowMs, {
      lastIntent: 'query_earnings',
      lastQueryTopic: 'sales',
      lastTimePeriod: period,
    }),
    followUpSuggestions: followUps,
  };
}

function buildExpensesOutcome(params: {
  engine: BusinessIntelligenceEngineResult;
  period: QueryTimePeriod;
  nowMs: number;
}): CommandOutcome {
  const { engine, period, nowMs } = params;
  const s = getSummaryForPeriod(engine, period);
  const { enTitle, enPhrase, hiPhrase } = getPeriodLabels(period);
  const breakdown = getExpenseBreakdownForPeriod(engine, period);

  const topCatText =
    breakdown.topCategory && breakdown.total > 0
      ? ` Top category: ${breakdown.topCategory.category} (${formatINR(
          breakdown.topCategory.amount
        )}, ${breakdown.topCategory.sharePercent}%).`
      : '';

  return {
    ok: true,
    intent: 'query_earnings',
    title: `${enTitle} Operating Expenses: ${formatINR(s.operatingExpenses)}`,
    detail: `Operating Expenses: ${formatINR(s.operatingExpenses)} (${s.expenseCount} ${
      s.expenseCount === 1 ? 'entry' : 'entries'
    } for ${enPhrase}) · Inventory Purchases: ${formatINR(s.inventoryPurchases)} (separate) · Sales Revenue: ${formatINR(
      s.salesRevenue
    )} · Net Cash Flow: ${formatINR(s.netCashFlow)}.${topCatText}`,
    spokenReply: `${enTitle} operating expenses are ${s.operatingExpenses} rupees across ${s.expenseCount} ${
      s.expenseCount === 1 ? 'entry' : 'entries'
    }. Inventory purchases of ${s.inventoryPurchases} rupees are kept separate.${topCatText}`,
    hindiReply: `${hiPhrase} dukaan ke Operating Expenses ${s.operatingExpenses} rupaye hain (${s.expenseCount} entries). Stock khareed (${s.inventoryPurchases} rupaye) isse alag hai.${
      breakdown.topCategory && breakdown.total > 0
        ? ` Sabse zyada kharch ${breakdown.topCategory.category} (${breakdown.topCategory.amount} rupaye) par hua.`
        : ''
    }`,
    updatedContext: buildContext(nowMs, {
      lastIntent: 'query_earnings',
      lastQueryTopic: 'expenses',
      lastTimePeriod: period,
      lastCategory: breakdown.topCategory?.category,
    }),
    followUpSuggestions: [
      { labelEn: 'Expense categories', labelHi: 'Kharch categories', queryText: 'Where did I spend the most?' },
      { labelEn: 'Stock purchases', labelHi: 'Stock khareed', queryText: 'How much stock did I purchase?' },
      { labelEn: 'Yesterday?', labelHi: 'Kal ka kharch?', queryText: 'Yesterday?' },
    ],
  };
}

function buildPurchasesOutcome(params: {
  engine: BusinessIntelligenceEngineResult;
  period: QueryTimePeriod;
  nowMs: number;
}): CommandOutcome {
  const { engine, period, nowMs } = params;
  const s = getSummaryForPeriod(engine, period);
  const { enTitle, enPhrase, hiPhrase } = getPeriodLabels(period);

  return {
    ok: true,
    intent: 'query_earnings',
    title: `${enTitle} Stock Purchases: ${formatINR(s.inventoryPurchases)}`,
    detail: `Inventory Purchases: ${formatINR(s.inventoryPurchases)} (${s.purchaseCount} ${
      s.purchaseCount === 1 ? 'purchase' : 'purchases'
    } for ${enPhrase}) · Operating Expenses: ${formatINR(s.operatingExpenses)} (separate) · Sales Revenue: ${formatINR(
      s.salesRevenue
    )} · Net Cash Flow: ${formatINR(s.netCashFlow)}.`,
    spokenReply: `${enTitle} inventory purchases total ${s.inventoryPurchases} rupees across ${s.purchaseCount} ${
      s.purchaseCount === 1 ? 'purchase' : 'purchases'
    }. Operating expenses of ${s.operatingExpenses} rupees are tracked separately.`,
    hindiReply: `${hiPhrase} kul Stock Khareed ${s.inventoryPurchases} rupaye rahi (${s.purchaseCount} entries). Baaki Operating Expenses (${s.operatingExpenses} rupaye) isse alag hain.`,
    updatedContext: buildContext(nowMs, {
      lastIntent: 'query_earnings',
      lastQueryTopic: 'purchases',
      lastTimePeriod: period,
    }),
    followUpSuggestions: [
      { labelEn: 'Operating expenses', labelHi: 'Dukaan kharch', queryText: 'Today expenses' },
      { labelEn: 'Low stock items', labelHi: 'Kam stock items', queryText: 'Low stock items' },
    ],
  };
}

function buildFinancialOutcome(params: {
  engine: BusinessIntelligenceEngineResult;
  period: QueryTimePeriod;
  focus: 'cashflow' | 'coverage' | 'gross' | 'net' | 'profit';
  nowMs: number;
}): CommandOutcome {
  const { engine, period, focus, nowMs } = params;
  const s = getSummaryForPeriod(engine, period);
  const { enTitle, enPhrase, hiPhrase } = getPeriodLabels(period);

  if (focus === 'cashflow') {
    return {
      ok: true,
      intent: 'query_earnings',
      title: `${enTitle} Net Cash Flow: ${formatINR(s.netCashFlow)}`,
      detail: `Cash in (${formatINR(s.salesRevenue)} sales) minus cash out (${formatINR(
        s.inventoryPurchases
      )} stock purchases + ${formatINR(s.operatingExpenses)} operating expenses = ${formatINR(
        s.totalCashOutflow
      )}) for ${enPhrase}. Cash flow differs from profit because restocked inventory may remain unsold.`,
      spokenReply: `${enTitle} net cash flow is ${s.netCashFlow} rupees: ${s.salesRevenue} rupees in sales minus ${s.inventoryPurchases} rupees in stock purchases and ${s.operatingExpenses} rupees in operating expenses. Cash flow is separate from profit.`,
      hindiReply: `${hiPhrase} Net Cash Flow ${s.netCashFlow} rupaye hai (${s.salesRevenue} rupaye bikri mein se ${s.inventoryPurchases} rupaye stock khareed aur ${s.operatingExpenses} rupaye kharch ghatakar). Yeh asli profit se alag hai.`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_earnings',
        lastQueryTopic: 'financial',
        lastTimePeriod: period,
      }),
      followUpSuggestions: [
        { labelEn: 'Check profit & coverage', labelHi: 'Munafa aur cost coverage', queryText: 'What is my profit and cost coverage?' },
        { labelEn: 'Weekly cash flow', labelHi: '7-din cash flow', queryText: 'Cash flow this week' },
      ],
    };
  }

  if (focus === 'coverage') {
    const missingCount = engine.dataQuality.missingCostProductsCount;
    return {
      ok: true,
      intent: 'query_earnings',
      title: `${enTitle} Cost Coverage: ${s.coveragePercent}% (${s.coveredSaleCount}/${s.saleCount} sales)`,
      detail: `${formatINR(s.coveredSalesRevenue)} of ${formatINR(s.salesRevenue)} sales in ${enPhrase} have buying costs. ${
        s.uncoveredSalesRevenue > 0
          ? `${formatINR(s.uncoveredSalesRevenue)} lacks buying cost data. `
          : ''
      }${missingCount > 0 ? `${missingCount} products in Inventory currently lack a Buying Price.` : 'All inventory items have Buying Prices.'}`,
      spokenReply: `For ${enPhrase}, cost coverage is ${s.coveragePercent} percent across ${s.coveredSaleCount} of ${s.saleCount} sales. ${
        missingCount > 0
          ? `${missingCount} inventory items are missing a buying price.`
          : 'All inventory items have buying prices set.'
      }`,
      hindiReply: `${hiPhrase} bikri par cost coverage ${s.coveragePercent}% hai (${s.coveredSaleCount}/${s.saleCount} sales par buying cost darj hai). ${
        missingCount > 0 ? `Inventory mein ${missingCount} items par Buying Price abhi darj nahi hai.` : ''
      }`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_earnings',
        lastQueryTopic: 'financial',
        lastTimePeriod: period,
      }),
      followUpSuggestions: [
        { labelEn: 'Cash flow', labelHi: 'Cash flow dekhein', queryText: `Cash flow ${period === '7d' ? 'this week' : 'today'}` },
        { labelEn: 'Top selling products', labelHi: 'Top products', queryText: 'What sold the most?' },
      ],
    };
  }

  if (s.coverageStatus === 'full' && s.grossProfit !== null && s.netOperatingProfit !== null) {
    const gp = s.grossProfit;
    const np = s.netOperatingProfit;
    const title =
      focus === 'gross'
        ? `${enTitle} Gross Profit: ${formatINR(gp)} · Net Profit ${formatINR(np)}`
        : `${enTitle} Net Profit: ${formatINR(np)} · Gross Profit ${formatINR(gp)}`;

    return {
      ok: true,
      intent: 'query_earnings',
      title,
      detail: `${enTitle} (100% cost coverage across ${s.saleCount} sales): Sales Revenue ${formatINR(
        s.salesRevenue
      )}, Item Cost (COGS) ${formatINR(s.eligibleCogs)}, Gross Profit ${formatINR(
        gp
      )}, Operating Expenses ${formatINR(s.operatingExpenses)} → Net Operating Profit ${formatINR(
        np
      )}. Inventory Purchases (${formatINR(s.inventoryPurchases)}) are kept separate; Net Cash Flow is ${formatINR(
        s.netCashFlow
      )}.`,
      spokenReply:
        focus === 'gross'
          ? `${enTitle} gross profit is ${gp} rupees on ${s.salesRevenue} rupees of sales after ${s.eligibleCogs} rupees in item cost. Net operating profit is ${np} rupees.`
          : `${enTitle} net operating profit is ${np} rupees, with ${gp} rupees gross profit on ${s.salesRevenue} rupees of sales and ${s.operatingExpenses} rupees in operating expenses. Stock purchases of ${s.inventoryPurchases} rupees are separate.`,
      hindiReply: `${hiPhrase} 100% hisaab ke saath Net Profit ${np} rupaye aur Gross Profit ${gp} rupaye hai. Kul bikri ${s.salesRevenue} rupaye, laagat ${s.eligibleCogs} rupaye, baaki kharch ${s.operatingExpenses} rupaye aur stock khareed ${s.inventoryPurchases} rupaye alag raha.`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_earnings',
        lastQueryTopic: 'financial',
        lastTimePeriod: period,
      }),
      followUpSuggestions: [
        { labelEn: 'Net cash flow', labelHi: 'Net Cash Flow', queryText: `Cash flow ${period === '7d' ? 'this week' : 'today'}` },
        { labelEn: 'Compare last week', labelHi: 'Pichhle hafte se tulna', queryText: 'Compare sales to last week' },
      ],
    };
  }

  if (s.coverageStatus === 'partial' && s.grossProfit !== null && s.netOperatingProfit !== null) {
    const gp = s.grossProfit;
    const np = s.netOperatingProfit;
    const title =
      focus === 'gross'
        ? `Partial Gross Profit ${formatINR(gp)} (${s.coveragePercent}% cost coverage)`
        : `Partial Net Profit ${formatINR(np)} (${s.coveragePercent}% cost coverage)`;

    return {
      ok: true,
      intent: 'query_earnings',
      title,
      detail: `Partial profit only (${enPhrase}): Sales Revenue ${formatINR(s.salesRevenue)} (${formatINR(
        s.coveredSalesRevenue
      )} across ${s.coveredSaleCount}/${s.saleCount} sales have buying costs). Eligible COGS: ${formatINR(
        s.eligibleCogs
      )}, Partial Gross Profit: ${formatINR(gp)}, Operating Expenses: ${formatINR(
        s.operatingExpenses
      )}, Partial Net Profit: ${formatINR(np)}. Remaining ${formatINR(
        s.uncoveredSalesRevenue
      )} lacks buying costs. Net Cash Flow: ${formatINR(s.netCashFlow)}.`,
      spokenReply: `Partial profit only for ${enPhrase}, covering ${s.coveragePercent} percent of sales. Partial gross profit is ${gp} rupees and partial net profit after ${s.operatingExpenses} rupees in expenses is ${np} rupees. ${s.uncoveredSalesRevenue} rupees of sales lack buying costs.`,
      hindiReply: `Adhoora munafa (${hiPhrase}, ${s.coveragePercent}% hisaab): ${s.salesRevenue} rupaye bikri mein se ${s.coveredSalesRevenue} rupaye par buying cost hai. Partial Gross Profit ${gp} rupaye aur Partial Net Profit ${np} rupaye hai; baaki ${s.uncoveredSalesRevenue} rupaye par cost nahi hai.`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_earnings',
        lastQueryTopic: 'financial',
        lastTimePeriod: period,
      }),
      followUpSuggestions: [
        { labelEn: 'Cost coverage details', labelHi: 'Cost coverage dekhein', queryText: 'What is my cost coverage?' },
        { labelEn: 'Net cash flow', labelHi: 'Net Cash Flow', queryText: `Cash flow ${period === '7d' ? 'this week' : 'today'}` },
      ],
    };
  }

  return {
    ok: true,
    intent: 'query_earnings',
    title: `${enTitle} Profit unavailable · Sales: ${formatINR(s.salesRevenue)} · Cash Flow ${formatINR(s.netCashFlow)}`,
    detail: `Sales Revenue: ${formatINR(s.salesRevenue)}, Inventory Purchases: ${formatINR(
      s.inventoryPurchases
    )} (separate), Operating Expenses: ${formatINR(s.operatingExpenses)} across ${
      s.transactionCount
    } entries. Net Cash Flow: ${formatINR(s.netCashFlow)}. Profit is unavailable because none of the sales in ${enPhrase} have item buying costs recorded.`,
    spokenReply: `For ${enPhrase}, you sold ${s.salesRevenue} rupees, spent ${s.inventoryPurchases} rupees on stock, and ${s.operatingExpenses} rupees on operating expenses. Net cash flow is ${s.netCashFlow} rupees. Profit cannot be calculated without item buying costs in inventory.`,
    hindiReply: `${hiPhrase} kul bikri ${s.salesRevenue} rupaye, stock khareed ${s.inventoryPurchases} rupaye aur Operating Expenses ${s.operatingExpenses} rupaye raha. Net Cash Flow ${s.netCashFlow} rupaye hai. Asli munafa dekhne ke liye Inventory mein khareed keemat jodein.`,
    updatedContext: buildContext(nowMs, {
      lastIntent: 'query_earnings',
      lastQueryTopic: 'financial',
      lastTimePeriod: period,
    }),
    followUpSuggestions: [
      { labelEn: 'Cost coverage details', labelHi: 'Cost coverage dekhein', queryText: 'What is my cost coverage?' },
      { labelEn: '7-day summary', labelHi: '7-din ka hisaab', queryText: 'Weekly sales' },
    ],
  };
}

function buildComparisonOutcome(params: {
  engine: BusinessIntelligenceEngineResult;
  asksYesterday: boolean;
  asksExpenseComparison: boolean;
  nowMs: number;
}): CommandOutcome {
  const { engine, asksYesterday, asksExpenseComparison, nowMs } = params;
  const report = engine.report;

  if (asksExpenseComparison) {
    const currExp = report.current7DaysSummary.operatingExpenses;
    const prevExp = report.previous7DaysSummary.operatingExpenses;
    const hasPrev = report.previous7DaysSummary.transactionCount > 0;
    if (!hasPrev) {
      return {
        ok: true,
        intent: 'query_earnings',
        title: `7-Day Operating Expenses: ${formatINR(currExp)} (no prior 7d data)`,
        detail: `Last 7 days operating expenses total ${formatINR(
          currExp
        )} (stock purchases ${formatINR(
          report.current7DaysSummary.inventoryPurchases
        )} separate), with no prior 7-day baseline to compare yet.`,
        spokenReply: `Last 7 days operating expenses are ${currExp} rupees, with no prior 7-day data recorded to compare yet.`,
        hindiReply: `Pichhle 7 din mein dukaan kharch ${currExp} rupaye raha, aur tulna ke liye usse pehle ka data abhi nahi hai.`,
        updatedContext: buildContext(nowMs, {
          lastIntent: 'query_earnings',
          lastQueryTopic: 'expenses',
          lastTimePeriod: '7d',
        }),
      };
    }

    const delta = Number((currExp - prevExp).toFixed(2));
    return {
      ok: true,
      intent: 'query_earnings',
      title: `7-Day Expenses: ${formatINR(currExp)} vs ${formatINR(prevExp)} prior 7d`,
      detail: `Operating expenses over the last 7 days are ${formatINR(currExp)} compared to ${formatINR(
        prevExp
      )} in the prior 7 days (${delta >= 0 ? `+${formatINR(delta)}` : formatINR(delta)}). Stock purchases are separate.`,
      spokenReply: `Operating expenses in the last 7 days are ${currExp} rupees compared to ${prevExp} rupees in the prior 7 days.`,
      hindiReply: `Is 7-din mein dukaan kharch ${currExp} rupaye raha, jabki usse pichhle 7 din mein ${prevExp} rupaye tha.`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_earnings',
        lastQueryTopic: 'expenses',
        lastTimePeriod: '7d',
      }),
    };
  }

  const cmp: PeriodComparison = asksYesterday
    ? report.comparisons.todayVsYesterday
    : report.comparisons.thisWeekVsLastWeek;
  const periodEn = asksYesterday ? 'today vs yesterday' : 'this week vs the prior 7 days';
  const currentLabelEn = asksYesterday ? 'Today' : 'Last 7 days';
  const prevLabelEn = asksYesterday ? 'yesterday' : 'the prior 7 days';

  if (!cmp.hasPreviousData) {
    const missingTitleLabel = asksYesterday ? 'yesterday' : 'prior 7-day';
    return {
      ok: true,
      intent: 'query_earnings',
      title: `No ${missingTitleLabel} data to compare (${currentLabelEn}: ${formatINR(cmp.currentSales)})`,
      detail: `${currentLabelEn} sales are ${formatINR(
        cmp.currentSales
      )}, but no transactions are recorded for ${prevLabelEn}, so growth percentage cannot be calculated honestly.`,
      spokenReply: `${currentLabelEn} sales are ${cmp.currentSales} rupees, but there are no transactions recorded for ${prevLabelEn} to compare against.`,
      hindiReply: `${asksYesterday ? 'Aaj' : 'Is 7-din mein'} bikri ${cmp.currentSales} rupaye hai, lekin ${
        asksYesterday ? 'kal' : 'pichhle 7 din'
      } ka koi data nahi hai, isliye badhotri calculate nahi ki ja sakti.`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_earnings',
        lastQueryTopic: 'sales',
        lastTimePeriod: asksYesterday ? 'today' : '7d',
      }),
    };
  }

  if (cmp.previousSales === 0 || cmp.percentChange === null) {
    return {
      ok: true,
      intent: 'query_earnings',
      title: `${currentLabelEn}: ${formatINR(cmp.currentSales)} vs ${formatINR(0)} ${prevLabelEn}`,
      detail: `${currentLabelEn} sales are ${formatINR(cmp.currentSales)} compared to ₹0 sales in ${prevLabelEn} (+${formatINR(
        cmp.deltaSales
      )}). Percentage change is omitted because the baseline was ₹0.`,
      spokenReply: `${currentLabelEn} sales are ${cmp.currentSales} rupees compared to zero rupees in ${prevLabelEn}, an increase of ${cmp.deltaSales} rupees.`,
      hindiReply: `${asksYesterday ? 'Aaj' : 'Is hafte'} bikri ${cmp.currentSales} rupaye rahi, jabki ${
        asksYesterday ? 'kal' : 'pichhle hafte'
      } bikri 0 rupaye thi (kul ${cmp.deltaSales} rupaye zyada).`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_earnings',
        lastQueryTopic: 'sales',
        lastTimePeriod: asksYesterday ? 'today' : '7d',
      }),
    };
  }

  const changeWordEn =
    cmp.percentChange > 0
      ? `up ${cmp.percentChange}% (+${formatINR(cmp.deltaSales)})`
      : cmp.percentChange < 0
      ? `down ${Math.abs(cmp.percentChange)}% (${formatINR(cmp.deltaSales)})`
      : 'unchanged (0%)';
  const progressNoteEn = asksYesterday ? ' Note: today is still in progress.' : '';

  return {
    ok: true,
    intent: 'query_earnings',
    title: `Sales ${changeWordEn} (${periodEn})`,
    detail: `${currentLabelEn} sales: ${formatINR(cmp.currentSales)} vs ${prevLabelEn}: ${formatINR(
      cmp.previousSales
    )}.${progressNoteEn}`,
    spokenReply: `Sales for ${periodEn} are ${changeWordEn}: ${cmp.currentSales} rupees compared to ${cmp.previousSales} rupees.${progressNoteEn}`,
    hindiReply: `${asksYesterday ? 'Kal ke mukable aaj' : 'Pichhle hafte ke mukable is hafte'} bikri ${
      cmp.percentChange >= 0
        ? `${cmp.percentChange}% badhi hai`
        : `${Math.abs(cmp.percentChange)}% kam hai`
    }: ${cmp.currentSales} rupaye vs ${cmp.previousSales} rupaye.`,
    updatedContext: buildContext(nowMs, {
      lastIntent: 'query_earnings',
      lastQueryTopic: 'sales',
      lastTimePeriod: asksYesterday ? 'today' : '7d',
    }),
    followUpSuggestions: [
      { labelEn: 'Top selling products', labelHi: 'Top products', queryText: 'What sold the most?' },
      { labelEn: 'Product trends', labelHi: 'Product raftar', queryText: 'Product sales comparison' },
    ],
  };
}

/**
 * Deterministic read-only query engine for Phase 6C ("Adaptive Ask My Business").
 * Returns `null` for transactional write commands or inputs that belong to write parsing.
 */
export function tryAnswerBusinessQuery(input: BusinessQueryInput): CommandOutcome | null {
  const {
    text,
    lower,
    products,
    transactions,
    creditEntries,
    matchedProduct,
    ambiguousProducts,
    numbers,
    context,
    referenceDate,
  } = input;

  const nowMs = referenceDate.getTime();
  const freshCtx = isFresh(context, nowMs);

  // Never hijack numeric transactional inputs (e.g. "Sold 2 kg rice", "Hor 200", "500 ka kharcha").
  // Allow only the literal "7 days" / "7 din" phrase when no currency markers or write actions exist.
  const hasExplicitCurrencyMarker =
    /(₹|\brs\b|\binr\b|rupee|rupees|rupaye|rupaya|रुपये|रुपए)/i.test(lower);
  const onlySevenDayToken =
    numbers.length === 1 &&
    numbers[0] === 7 &&
    /(7\s*(?:days?|din|दिन))/i.test(lower) &&
    !hasExplicitCurrencyMarker;

  if (numbers.length > 0 && !onlySevenDayToken) {
    return null;
  }

  const hasWriteMutationVerb =
    /(?:\b(?:add|restock|put|increase|reduce|remove|deduct|minus|subtract|set|make|update)\b|(?:jodo|daalo|badhao|kam karo|ghatao|hatao|जोड़ो|डालो|बढ़ाओ|कम करो|घटाओ|हटाओ|bech ditta|vech ditta|vechya|khareedeya|kharidya|refunded))/i.test(
      lower
    );
  const isQuestionForm =
    /\?/.test(text) ||
    /(?:\b(?:how much|how many|what|which|who|where|when|did|does|do|is|are|can|show|tell|check|compare|list)\b|(?:batao|bataiye|kitna|kitni|kitne|kinna|kinni|kinne|kya|kaun|kaunsa|kaunse|kahan|kis|kisne|kisko|क्या|कितना|कितनी|कितने|कौन|कहाँ|कहां|बताओ))/i.test(
      lower
    );
  const hasBareSaleOrPurchaseStatement =
    /(?:\b(?:sold|sell|bought|buy|purchased|purchase|spent|paid|gave)\b|(?:becha|bechi|beche|vech|veche|kharida|kharidi|diya|ditta|liya|बेचा|बेची|खरीदा|दिया))/i.test(
      lower
    ) && !isQuestionForm;

  if (hasWriteMutationVerb || hasBareSaleOrPurchaseStatement) {
    return null;
  }

  const getEngine = () =>
    runBusinessIntelligenceEngine({
      transactions,
      products,
      creditEntries,
      referenceDate,
    });

  // 0. PENDING CLARIFICATION RESOLUTION (only when the prior turn explicitly asked to clarify)
  if (freshCtx?.pendingClarification === 'metric') {
    const period = freshCtx.lastTimePeriod ?? detectTimePeriod(lower) ?? 'today';
    const isShortClarification = text.split(/\s+/).length <= 4 || Boolean(freshCtx.lastTimePeriod);
    if (isShortClarification && /(sale|sales|bikri|sold|बिक्री)/i.test(lower)) {
      return buildSalesOutcome({ engine: getEngine(), period, nowMs });
    }
    if (isShortClarification && /(expense|expenses|kharch|kharcha|खर्च)/i.test(lower)) {
      return buildExpensesOutcome({ engine: getEngine(), period, nowMs });
    }
    if (isShortClarification && /(purchase|purchases|stock kharid|stock kharida)/i.test(lower)) {
      return buildPurchasesOutcome({ engine: getEngine(), period, nowMs });
    }
    if (isShortClarification && /(profit|munafa|nafa|earn|kamai|मुनाफा|कमाई)/i.test(lower)) {
      return buildFinancialOutcome({ engine: getEngine(), period, focus: 'profit', nowMs });
    }
    if (isShortClarification && /(cash\s*flow|cashflow|cash)/i.test(lower)) {
      return buildFinancialOutcome({ engine: getEngine(), period, focus: 'cashflow', nowMs });
    }
  }

  if (freshCtx?.pendingClarification === 'product' && matchedProduct && !hasWriteMutationVerb) {
    return buildStockForProductOutcome(matchedProduct, nowMs);
  }

  if (
    freshCtx?.pendingClarification === 'party' &&
    !matchedProduct &&
    text.split(/\s+/).length <= 3
  ) {
    const { partyName } = findPartyFromQuery(text, lower, creditEntries);
    const cleanedWord = text.replace(/[?.!,]/g, '').trim();
    const resolvedParty =
      partyName ??
      (cleanedWord.length >= 2 && !STOP_QUERY_PARTIES.has(cleanedWord.toLowerCase())
        ? cleanedWord
            .split(/\s+/)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ')
        : undefined);
    if (resolvedParty) {
      return buildPartyCreditOutcome({
        partyName: resolvedParty,
        creditEntries,
        focusSettlements: false,
        nowMs,
      });
    }
  }

  // 1. CONTEXTUAL PARTY CREDIT PRONOUN FOLLOW-UP ("Did he pay anything?", "Kya usne chukta kiya?")
  const hasPronounReference =
    /\b(he|she|they|him|his|her|them|their|usne|uska|uski|unke|unka|unhone|woh|vo)\b/i.test(
      lower
    );
  const hasSettlementOrPaymentCue =
    /(pay|paid|payment|settle|settled|settlement|chukta|diye|diya|mila|clear|cleared|recover|recovered|pending|owe|baki|baaki|chukaya)/i.test(
      lower
    );

  if (hasPronounReference && hasSettlementOrPaymentCue && !matchedProduct) {
    if (freshCtx?.lastQueryTopic === 'credit' && freshCtx.lastPartyName) {
      const focusSettlements =
        /(pay|paid|payment|settle|settled|settlement|chukta|chukaya|mila|cleared)/i.test(lower);
      return buildPartyCreditOutcome({
        partyName: freshCtx.lastPartyName,
        creditEntries,
        focusSettlements,
        nowMs,
      });
    }
    return {
      ok: false,
      intent: 'query_credit',
      title: 'Which customer or supplier do you mean?',
      detail:
        'Please include the customer or supplier name (for example: "How much does Aman owe?" or "Did Ramesh pay?").',
      spokenReply: 'Please tell me which customer or supplier name you are asking about.',
      hindiReply: 'Kripya grahak ya vyapari ka naam batayein (jaise "Aman ka udhaar kitna hai?").',
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_credit',
        lastQueryTopic: 'credit',
        pendingClarification: 'party',
      }),
    };
  }

  // 2. EXPLICIT CREDIT / UDHAAR READ QUERIES
  const hasCreditReadCue =
    /(udhaar|udhar|udhaari|udhari|credit|khata|khate|owe|owes|owed|settlement|settlements|chukta|receivable|payable|lena hai|dena hai|उधार|उधारी|खाता)/i.test(
      lower
    ) ||
    /(mere\s+paise.*pending|paise\s+kitne\s+pending|pending\s+paise|who\s+owes)/i.test(lower);

  // Preserve Phase 5B Udhaar draft behavior for bare "Ramesh ka kitna baki hai?" / "Customer ke paise baaki hain"
  const isPhase5BUdhaarDraftPhrase =
    /\b(baaki|baki|बाकी)\b/i.test(lower) &&
    !/(udhaar|udhar|credit|khata|owe|owes|pending|settlement|chukta|lena|dena|who\s+owes|mere\s+paise)/i.test(
      lower
    );

  if (hasCreditReadCue && !isPhase5BUdhaarDraftPhrase && (isQuestionForm || /(show|list|check|settlements|entries|pending)/i.test(lower))) {
    const asksSettlements = /(settlement|settlements|settled|chukta|paid\s+entries|kisne\s+chukta)/i.test(lower);
    const asksWhoOwesShop =
      /(who\s+owes|customers?\s+(?:who\s+)?owe|grahak.*baki|kis\s+par\s+udhaar|show\s+credit\s+entries|credit\s+entries)/i.test(
        lower
      );
    const asksShopOwes =
      /(do\s+i\s+owe|we\s+owe|shop\s+owes|supplier.*udhaar|dena\s+baki|kitna\s+dena)/i.test(lower);

    const { partyName } = findPartyFromQuery(text, lower, creditEntries);
    if (partyName && !asksWhoOwesShop && !asksShopOwes && !asksSettlements) {
      return buildPartyCreditOutcome({
        partyName,
        creditEntries,
        focusSettlements: /(did\s+.*\s+pay|paid|chukta|settled)/i.test(lower),
        nowMs,
      });
    }

    const engine = getEngine();
    const c = engine.creditIntelligence;

    if (asksSettlements) {
      const paidEntries = creditEntries.filter((e) => e.status === 'paid');
      if (paidEntries.length === 0) {
        return {
          ok: true,
          intent: 'query_credit',
          title: 'No settled Udhaar entries recorded yet',
          detail:
            c.pendingCount > 0
              ? `0 settled entries. You currently have ${c.pendingCount} pending Khata entries totaling ${formatINR(
                  c.pendingReceivable
                )} Lena and ${formatINR(c.pendingPayable)} Dena.`
              : 'Your Udhaar Khata has no pending or settled entries yet.',
          spokenReply: 'There are no settled Udhaar entries recorded yet.',
          hindiReply: 'Abhi tak koi Udhaar chukta (settlement) record darj nahi hai.',
          updatedContext: buildContext(nowMs, {
            lastIntent: 'query_credit',
            lastQueryTopic: 'credit',
          }),
          followUpSuggestions: [
            { labelEn: 'Pending credit', labelHi: 'Pending udhaar', queryText: 'Pending credit' },
            { labelEn: 'Customers who owe', labelHi: 'Baki grahak', queryText: 'Who owes me?' },
          ],
        };
      }

      const recentNames = paidEntries
        .slice(0, 4)
        .map((e) => `${e.partyName} (${formatINR(e.amount)})`)
        .join(', ');

      return {
        ok: true,
        intent: 'query_credit',
        title: `${c.paidCount} settled Khata ${c.paidCount === 1 ? 'entry' : 'entries'} (${formatINR(
          c.settledLast7dAmount
        )} in last 7d)`,
        detail: `${c.settledLast7dCount} settled in the last 7 days (${formatINR(
          c.settledLast7dAmount
        )}). Recent settlements: ${recentNames}. (${c.settledStandaloneCount} settled Khata-only without duplicating sales.)`,
        spokenReply: `You have ${c.paidCount} settled credit entries, with ${c.settledLast7dCount} settled in the last 7 days totaling ${c.settledLast7dAmount} rupees.`,
        hindiReply: `Kul ${c.paidCount} Udhaar entries chukta ho chuki hain, jismein pichhle 7 din mein ${c.settledLast7dCount} entries (${c.settledLast7dAmount} rupaye) chukta huin.`,
        updatedContext: buildContext(nowMs, {
          lastIntent: 'query_credit',
          lastQueryTopic: 'credit',
        }),
        followUpSuggestions: [
          { labelEn: 'Pending credit', labelHi: 'Pending udhaar', queryText: 'Pending credit' },
          { labelEn: 'Customers who owe', labelHi: 'Baki grahak', queryText: 'Who owes me?' },
        ],
      };
    }

    if (asksShopOwes) {
      const payables = creditEntries.filter(
        (e) => e.status === 'pending' && e.direction === 'owed_by_shop'
      );
      const list = payables
        .slice(0, 4)
        .map((e) => `${e.partyName} (${formatINR(e.amount)})`)
        .join(', ');

      return {
        ok: true,
        intent: 'query_credit',
        title: `Shop owes (Dena): ${formatINR(c.pendingPayable)} across ${payables.length} ${
          payables.length === 1 ? 'entry' : 'entries'
        }`,
        detail:
          payables.length > 0
            ? `Pending payables: ${list}${payables.length > 4 ? ` +${payables.length - 4} more` : ''}. Pending customer receivables (Lena): ${formatINR(c.pendingReceivable)}.`
            : `Your shop has ₹0 pending payable Udhaar to suppliers. Customer receivables (Lena): ${formatINR(c.pendingReceivable)}.`,
        spokenReply:
          payables.length > 0
            ? `Your shop owes ${c.pendingPayable} rupees across ${payables.length} pending ${
                payables.length === 1 ? 'entry' : 'entries'
              }: ${list}.`
            : 'Your shop has zero pending payable Udhaar to suppliers.',
        hindiReply:
          payables.length > 0
            ? `Dukaan ko ${payables.length} entries mein kul ${c.pendingPayable} rupaye dene baki hain (${list}).`
            : 'Dukaan par kisi supplier ka udhaar dena baki nahi hai.',
        updatedContext: buildContext(nowMs, {
          lastIntent: 'query_credit',
          lastQueryTopic: 'credit',
        }),
        followUpSuggestions: [
          { labelEn: 'Customers who owe', labelHi: 'Grahak Lena baki', queryText: 'Who owes me?' },
          { labelEn: 'Show settlements', labelHi: 'Chukta hisaab', queryText: 'Show settlements' },
        ],
      };
    }

    if (asksWhoOwesShop) {
      const receivables = creditEntries.filter(
        (e) => e.status === 'pending' && e.direction === 'owed_to_shop'
      );
      if (receivables.length === 0) {
        return {
          ok: true,
          intent: 'query_credit',
          title: '₹0 pending customer Udhaar',
          detail:
            c.pendingPayable > 0
              ? `No customers owe your shop right now. Shop owes ${formatINR(c.pendingPayable)} to suppliers.`
              : 'No pending customer credit entries are recorded in Udhaar Khata.',
          spokenReply: 'No customers currently owe pending Udhaar to your shop.',
          hindiReply: 'Abhi kisi grahak par koi udhaar baki nahi hai.',
          updatedContext: buildContext(nowMs, {
            lastIntent: 'query_credit',
            lastQueryTopic: 'credit',
          }),
        };
      }

      const summaryList = receivables
        .slice(0, 5)
        .map((e) => `${e.partyName} (${formatINR(e.amount)})`)
        .join(', ');

      return {
        ok: true,
        intent: 'query_credit',
        title: `${formatINR(c.pendingReceivable)} owed by customers (${receivables.length} pending)`,
        detail: `Pending customer entries: ${summaryList}${
          receivables.length > 5 ? ` +${receivables.length - 5} more` : ''
        }. Kept separate from Sales revenue until settled.`,
        spokenReply: `Customers owe ${c.pendingReceivable} rupees across ${receivables.length} pending entries: ${summaryList}.`,
        hindiReply: `Grahakon par kul ${c.pendingReceivable} rupaye udhaar baki hain (${receivables.length} entries): ${summaryList}.`,
        updatedContext: buildContext(nowMs, {
          lastIntent: 'query_credit',
          lastQueryTopic: 'credit',
          lastPartyName: c.topPendingReceivableParty?.partyName,
        }),
        followUpSuggestions: [
          { labelEn: 'Show settlements', labelHi: 'Chukta hisaab', queryText: 'Show settlements' },
          { labelEn: 'Shop owes (Dena)', labelHi: 'Dena baki', queryText: 'How much do I owe suppliers?' },
        ],
      };
    }

    // General pending credit summary
    return {
      ok: true,
      intent: 'query_credit',
      title: `Pending Udhaar: ${formatINR(c.pendingReceivable)} Lena · ${formatINR(
        c.pendingPayable
      )} Dena`,
      detail: `${c.pendingCount} pending Khata ${c.pendingCount === 1 ? 'entry' : 'entries'} (${
        c.agedPendingCount
      } aged 7+ days · ${formatINR(c.agedPendingReceivable)}).${
        c.topPendingReceivableParty
          ? ` Largest receivable: ${c.topPendingReceivableParty.partyName} (${formatINR(
              c.topPendingReceivableParty.amount
            )}).`
          : ''
      } Pending Udhaar stays separate from Sales revenue until settled.`,
      spokenReply:
        c.pendingCount > 0
          ? `You have ${c.pendingReceivable} rupees owed to your shop and ${c.pendingPayable} rupees owed by the shop across ${c.pendingCount} pending entries.${
              c.topPendingReceivableParty
                ? ` Highest pending is ${c.topPendingReceivableParty.partyName} at ${c.topPendingReceivableParty.amount} rupees.`
                : ''
            }`
          : 'You have zero pending Udhaar entries in Khata.',
      hindiReply:
        c.pendingCount > 0
          ? `Udhaar Khata mein ${c.pendingCount} pending entries hain: grahakon se ${c.pendingReceivable} rupaye lena aur ${c.pendingPayable} rupaye dena baki hai.`
          : 'Udhaar Khata mein abhi koi pending entry nahi hai.',
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_credit',
        lastQueryTopic: 'credit',
        lastPartyName: c.topPendingReceivableParty?.partyName,
      }),
      followUpSuggestions: [
        { labelEn: 'Show credit entries', labelHi: 'Udhaar entries dekhein', queryText: 'Show credit entries' },
        { labelEn: 'Show settlements', labelHi: 'Chukta hisaab', queryText: 'Show settlements' },
      ],
    };
  }

  // 3. LOW-STOCK / OUT-OF-STOCK INVENTORY HEALTH QUERY
  const isLowStockQuery =
    /(low stock|out of stock|kam stock|stock kam|khatam|running low|reorder|needs restock|कम स्टॉक|स्टॉक खत्म)/i.test(
      lower
    );

  if (isLowStockQuery) {
    const report = buildBusinessIntelligence(transactions, products, referenceDate);
    const { outOfStockItems, lowStockItems, attentionItems, totalProducts } =
      report.inventoryHealth;

    if (matchedProduct) {
      return buildStockForProductOutcome(matchedProduct, nowMs);
    }

    if (/(out of stock|khatam|स्टॉक खत्म)/i.test(lower) && !/(low stock|kam stock|stock kam)/i.test(lower)) {
      if (outOfStockItems.length === 0) {
        return {
          ok: true,
          intent: 'query_stock',
          title: `0 out-of-stock products (${totalProducts} tracked)`,
          detail:
            lowStockItems.length > 0
              ? `No products are at 0 stock, though ${lowStockItems.length} item(s) are low: ${lowStockItems
                  .map((p) => `${p.name} (${p.quantity} ${p.unit})`)
                  .join(', ')}.`
              : `All ${totalProducts} tracked products are above 0 and healthy.`,
          spokenReply: `Zero products are out of stock.${
            lowStockItems.length > 0 ? ` ${lowStockItems.length} items are running low.` : ''
          }`,
          hindiReply: `Koi bhi product poori tarah khatam (0 stock) nahi hai.${
            lowStockItems.length > 0 ? ` ${lowStockItems.length} items low stock par hain.` : ''
          }`,
          updatedContext: buildContext(nowMs, {
            lastIntent: 'query_stock',
            lastQueryTopic: 'inventory',
          }),
          followUpSuggestions: [
            { labelEn: 'Low stock items', labelHi: 'Low stock dekhein', queryText: 'Low stock items' },
          ],
        };
      }

      const outList = outOfStockItems.slice(0, 5).map((p) => p.name).join(', ');
      return {
        ok: true,
        intent: 'query_stock',
        title: `${outOfStockItems.length} out-of-stock ${
          outOfStockItems.length === 1 ? 'product' : 'products'
        }`,
        detail: `Products at 0 stock: ${outList}${
          outOfStockItems.length > 5 ? ` +${outOfStockItems.length - 5} more` : ''
        }.`,
        spokenReply: `${outOfStockItems.length} products are out of stock: ${outList}.`,
        hindiReply: `${outOfStockItems.length} products ka stock khatam hai: ${outList}.`,
        updatedContext: buildContext(nowMs, {
          lastIntent: 'query_stock',
          lastQueryTopic: 'inventory',
          lastProductId: outOfStockItems[0].id,
        }),
        followUpSuggestions: [
          {
            labelEn: `Check ${outOfStockItems[0].name} sales`,
            labelHi: `${outOfStockItems[0].hindiName || outOfStockItems[0].name} ki bikri`,
            queryText: `How much ${outOfStockItems[0].name} sold?`,
          },
          { labelEn: 'All low stock items', labelHi: 'Sabhi kam stock', queryText: 'Low stock items' },
        ],
      };
    }

    if (attentionItems.length === 0) {
      return {
        ok: true,
        intent: 'query_stock',
        title: `0 low-stock products (${totalProducts} healthy)`,
        detail: `All ${totalProducts} tracked products are currently above their minimum stock thresholds.`,
        spokenReply: `Zero products are low or out of stock. All ${totalProducts} items have healthy stock.`,
        hindiReply: `Koi bhi product low stock mein nahi hai. Sabhi ${totalProducts} items ka stock minimum se upar hai.`,
        updatedContext: buildContext(nowMs, {
          lastIntent: 'query_stock',
          lastQueryTopic: 'inventory',
        }),
      };
    }

    const listText = attentionItems
      .slice(0, 5)
      .map((p) => `${p.name} (${p.quantity} ${p.unit})`)
      .join(', ');
    const moreText = attentionItems.length > 5 ? ` and ${attentionItems.length - 5} more` : '';

    return {
      ok: true,
      intent: 'query_stock',
      title: `${attentionItems.length} ${
        attentionItems.length === 1 ? 'product needs' : 'products need'
      } restocking`,
      detail: `${outOfStockItems.length} out of stock and ${lowStockItems.length} low stock out of ${totalProducts} total items: ${listText}${moreText}.`,
      spokenReply: `${attentionItems.length} products need restocking (${outOfStockItems.length} out of stock, ${lowStockItems.length} low stock): ${attentionItems
        .slice(0, 4)
        .map((p) => `${p.name} with ${p.quantity} ${p.unit}`)
        .join(', ')}.`,
      hindiReply: `Dukaan mein kul ${attentionItems.length} products restock karne hain (${outOfStockItems.length} khatam, ${lowStockItems.length} low stock): ${attentionItems
        .slice(0, 4)
        .map((p) => `${p.hindiName || p.name} (${p.quantity} ${p.unit})`)
        .join(', ')}.`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_stock',
        lastQueryTopic: 'inventory',
        lastProductId: attentionItems[0].id,
      }),
      followUpSuggestions: [
        {
          labelEn: `Check ${attentionItems[0].name} sales`,
          labelHi: `${attentionItems[0].hindiName || attentionItems[0].name} ki bikri`,
          queryText: `How much ${attentionItems[0].name} sold?`,
        },
        { labelEn: 'Top selling products', labelHi: 'Sabse zyada bika', queryText: 'What sold the most?' },
      ],
    };
  }

  // 4. PRODUCT INTELLIGENCE QUERIES (Top selling, product momentum, specific product sales)
  const isTopSellingQuery =
    /(sabse zyada|sabse jyada|top selling|best selling|best seller|highest selling|most popular|most sold|sold\s+the\s+most|sell(?:s|ing)?\s+(?:the\s+)?most|top product|top products|zyada bika|jyada bika|zyada sell|jyada sell|सबसे ज्यादा.*बिका|सबसे ज्यादा.*बिक्री)/i.test(
      lower
    ) &&
    !/(kharch|kharcha|expense|spent|spend|खर्च)/i.test(lower);

  if (isTopSellingQuery) {
    const engine = getEngine();
    const { topByRevenue, topByQuantity } = engine.productIntelligence;
    const cov = engine.report.productAnalyticsCoverage;

    if (topByRevenue.length === 0) {
      const unlinkedNote =
        cov.unlinkedSaleCount > 0
          ? ` ${formatINR(cov.unlinkedSalesRevenue)} was recorded across ${cov.unlinkedSaleCount} general counter sales without specific product links.`
          : '';
      return {
        ok: true,
        intent: 'query_earnings',
        title: 'No product-linked sales in the last 7 days',
        detail: `No item-linked sales were found in the past 7 days to rank top-selling products.${unlinkedNote}`,
        spokenReply:
          cov.unlinkedSaleCount > 0
            ? `No item-linked sales are recorded in the last 7 days, though ${cov.unlinkedSalesRevenue} rupees were logged as general counter sales.`
            : 'No product sales are recorded in the last 7 days yet.',
        hindiReply:
          cov.unlinkedSaleCount > 0
            ? `Pichhle 7 din mein kisi specific product se judi bikri darj nahi hai (${cov.unlinkedSalesRevenue} rupaye general counter bikri ke hain).`
            : 'Pichhle 7 din mein koi product bikri darj nahi hui hai.',
        updatedContext: buildContext(nowMs, {
          lastIntent: 'query_earnings',
          lastQueryTopic: 'products',
          lastTimePeriod: '7d',
        }),
      };
    }

    const topRev = topByRevenue[0];
    const topQty = topByQuantity[0];
    const coverageCaveatEn = cov.isIncomplete
      ? ` Note: excludes ${formatINR(cov.unlinkedSalesRevenue)} in unlinked counter sales.`
      : '';
    const coverageCaveatHi = cov.isIncomplete
      ? ` Dhyan dein: ${cov.unlinkedSalesRevenue} rupaye ki general bina-product bikri ismein shamil nahi hai.`
      : '';
    const qtySuffix =
      topQty && topQty.key !== topRev.key
        ? ` Most units sold: ${topQty.name} (${topQty.totalQuantity} ${topQty.unit ?? ''}).`
        : '';

    return {
      ok: true,
      intent: 'query_earnings',
      title: `Top product (7 days): ${topRev.name} (${formatINR(topRev.totalRevenue)})`,
      detail: `Over the last 7 days, ${topRev.name} led revenue with ${formatINR(
        topRev.totalRevenue
      )} (${topRev.revenueSharePercent}% share · ${topRev.totalQuantity} ${
        topRev.unit ?? ''
      } across ${topRev.saleCount} ${topRev.saleCount === 1 ? 'sale' : 'sales'}).${qtySuffix}${coverageCaveatEn}`,
      spokenReply: `In the last 7 days, your top-selling product by revenue is ${topRev.name} with ${topRev.totalRevenue} rupees (${topRev.revenueSharePercent} percent of sales) from ${topRev.totalQuantity} ${topRev.unit ?? ''}.${qtySuffix}${coverageCaveatEn}`,
      hindiReply: `Pichhle 7 din mein sabse zyada ${topRev.hindiName || topRev.name} bika hai: kul ${topRev.totalRevenue} rupaye (${topRev.revenueSharePercent}% hissa, ${topRev.totalQuantity} ${topRev.unit ?? ''}).${
        topQty && topQty.key !== topRev.key
          ? ` Matra ke hisaab se ${topQty.hindiName || topQty.name} (${topQty.totalQuantity} ${topQty.unit ?? ''}) sabse aage hai.`
          : ''
      }${coverageCaveatHi}`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_earnings',
        lastQueryTopic: 'products',
        lastProductId: topRev.productId,
        lastTimePeriod: '7d',
      }),
      followUpSuggestions: [
        { labelEn: 'Check remaining stock', labelHi: 'Bacha stock dekhein', queryText: 'How much is left?' },
        { labelEn: 'Show recorded sales', labelHi: 'Is item ki bikri', queryText: 'Show recorded sales for it' },
        { labelEn: 'Compare last week', labelHi: 'Pichhle hafte se tulna', queryText: 'Compare sales to last week' },
      ],
    };
  }

  // Product trend / comparison query
  if (/(product.*(trend|compar|growth|grow|slow|drop|badha|badhi|kam)|which products?.*(grow|increas|decreas|slow))/i.test(lower)) {
    const engine = getEngine();
    const { increasingProducts, decreasingProducts, hasComparableTrendBaseline } =
      engine.productIntelligence;

    if (!hasComparableTrendBaseline) {
      return {
        ok: true,
        intent: 'query_earnings',
        title: 'Product trends need prior 7-day baseline',
        detail:
          'Prior 7-day product-linked sales history is not yet available, so Bol Sakhi withholds product growth percentages instead of guessing.',
        spokenReply:
          'Prior 7-day product sales history is still building, so product trends cannot be calculated yet.',
        hindiReply:
          'Pichhle 7 din ke product sales ka data na hone se abhi product trend andaze se nahi bataya ja raha.',
        updatedContext: buildContext(nowMs, {
          lastIntent: 'query_earnings',
          lastQueryTopic: 'products',
          lastTimePeriod: '7d',
        }),
      };
    }

    const incText = increasingProducts
      .slice(0, 2)
      .map((p) => `${p.name} (+${p.percentChange}%)`)
      .join(', ');
    const decText = decreasingProducts
      .slice(0, 2)
      .map((p) => `${p.name} (${p.percentChange}%)`)
      .join(', ');

    return {
      ok: true,
      intent: 'query_earnings',
      title:
        increasingProducts.length > 0 || decreasingProducts.length > 0
          ? `Product Trends vs Prior 7d`
          : 'Tracked products are steady vs prior 7 days',
      detail:
        increasingProducts.length === 0 && decreasingProducts.length === 0
          ? 'All tracked products remained within ±15% of their prior 7-day sales.'
          : `${incText ? `Growing: ${incText}. ` : ''}${decText ? `Slowing: ${decText}.` : ''}`,
      spokenReply:
        increasingProducts.length === 0 && decreasingProducts.length === 0
          ? 'Tracked products are steady compared to the prior 7 days.'
          : `${incText ? `Growing products: ${incText}. ` : ''}${decText ? `Slowing products: ${decText}.` : ''}`,
      hindiReply:
        increasingProducts.length === 0 && decreasingProducts.length === 0
          ? 'Sabhi tracked products ki bikri pichhle 7 din ke barabar sthir hai.'
          : `${incText ? `Badh rahe hain: ${incText}. ` : ''}${decText ? `Kam hue hain: ${decText}.` : ''}`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_earnings',
        lastQueryTopic: 'products',
        lastTimePeriod: '7d',
      }),
    };
  }

  // Specific product sales / revenue contribution (explicit product OR contextual "Show recorded sales for it")
  const asksProductSales =
    /(sale|sales|sold|bikri|bika|becha|revenue|share|contribution|कमाई|बिक्री|बिका)/i.test(lower) &&
    !/(today|aaj|ajj|yesterday|kal|this week|last week|7 days|7 din)/i.test(lower);
  const contextProduct =
    freshCtx?.lastProductId ? products.find((p) => p.id === freshCtx.lastProductId) : undefined;
  const hasPronounForProduct = /\b(it|its|this|that|uske|uska|iski|is item|same)\b/i.test(lower);

  if (asksProductSales && (matchedProduct || (hasPronounForProduct && contextProduct))) {
    const targetProduct = matchedProduct ?? contextProduct!;
    return buildProductSalesOutcome({
      product: targetProduct,
      transactions,
      products,
      engine: getEngine(),
      nowMs,
    });
  }

  // 5. PERIOD COMPARISON QUERIES ("Pichhle hafte naalo sale vadhi?", "Compare sales to last week", "Compare to yesterday")
  const hasComparisonTrigger =
    /(pichhle hafte|pichle hafte|last week|previous week|week over week|pichhle 7 din|kal se|kal naalo|yesterday|compared to|compare|comparison|mukable|naalo|vs)/i.test(
      lower
    );
  const hasComparisonMetricOrVerb =
    /(sale|sales|bikri|revenue|income|earn|kamai|expense|expenses|kharch|kharcha|badhi|badha|vadhi|vadha|ghati|ghata|grew|growth|up|down|compare|comparison|kaisi|बिक्री|बढ़ी|घटी|खर्च)/i.test(
      lower
    );
  const isBareCompareWithPeriod =
    /(compare|comparison|compared to|vs|mukable)/i.test(lower) &&
    /(yesterday|kal|last week|prior week|pichhle hafte|pichle hafte)/i.test(lower);

  const isPeriodComparisonQuery =
    (hasComparisonTrigger && hasComparisonMetricOrVerb) || isBareCompareWithPeriod;

  if (isPeriodComparisonQuery) {
    const asksYesterday =
      /(kal|yesterday)/i.test(lower) && !/(hafta|hafte|week|7)/i.test(lower);
    const asksExpenseComparison =
      (/(expense|expenses|kharch|kharcha|खर्च)/i.test(lower) &&
        !/(sale|sales|bikri|revenue)/i.test(lower)) ||
      (isBareCompareWithPeriod && freshCtx?.lastQueryTopic === 'expenses');

    return buildComparisonOutcome({
      engine: getEngine(),
      asksYesterday,
      asksExpenseComparison,
      nowMs,
    });
  }

  // 6. HIGHEST EXPENSE CATEGORY QUERY ("Mera kharcha kis cheez mein zyada hua?", "Expense categories")
  const isTopExpenseQuery =
    /(kis cheez|kis chiz|kahan|where|which|what|sabse zyada|sabse jyada|highest|top|most|biggest|largest|categor|breakdown|किस चीज़|किस चीज|कहाँ|कहां|सबसे ज्यादा)/i.test(
      lower
    ) && /(kharch|kharcha|expense|expenses|spent|spend|spending|खर्च|खर्चा)/i.test(lower);

  if (isTopExpenseQuery) {
    const engine = getEngine();
    const { expenseAnalysis, current7DaysSummary } = engine.report;

    if (expenseAnalysis.current7DaysTotal <= 0 || !expenseAnalysis.topCategory7d) {
      const stockNoteEn =
        current7DaysSummary.inventoryPurchases > 0
          ? ` Stock purchases of ${formatINR(
              current7DaysSummary.inventoryPurchases
            )} are tracked separately from shop operating expenses.`
          : '';
      const stockNoteHi =
        current7DaysSummary.inventoryPurchases > 0
          ? ` Stock khareed (${current7DaysSummary.inventoryPurchases} rupaye) ko dukaan kharch se alag rakha gaya hai.`
          : '';
      return {
        ok: true,
        intent: 'query_earnings',
        title: 'No operating expenses in the last 7 days',
        detail: `No shop operating expenses were recorded over the past 7 days.${stockNoteEn}`,
        spokenReply: `You have no shop operating expenses recorded in the last 7 days.${stockNoteEn}`,
        hindiReply: `Pichhle 7 din mein koi dukaan kharch darj nahi hua hai.${stockNoteHi}`,
        updatedContext: buildContext(nowMs, {
          lastIntent: 'query_earnings',
          lastQueryTopic: 'expenses',
          lastTimePeriod: '7d',
        }),
      };
    }

    const top = expenseAnalysis.topCategory7d;
    const second = expenseAnalysis.current7DaysCategories[1];
    const secondNoteEn = second
      ? ` Next: ${second.category} (${formatINR(second.amount)}, ${second.sharePercent}%).`
      : '';
    const refundNoteEn = expenseAnalysis.hasRefundExpenses7d
      ? ' Note: Customer Refunds are included in operating expenses.'
      : '';

    return {
      ok: true,
      intent: 'query_earnings',
      title: `Top expense (7 days): ${top.category} (${formatINR(top.amount)})`,
      detail: `Over the last 7 days, ${top.category} was your highest operating expense at ${formatINR(
        top.amount
      )} (${top.sharePercent}% of ${formatINR(
        expenseAnalysis.current7DaysTotal
      )} total shop expenses).${secondNoteEn} Stock purchases (${formatINR(
        current7DaysSummary.inventoryPurchases
      )}) are excluded.${refundNoteEn}`,
      spokenReply: `In the last 7 days, your highest shop expense was ${top.category} at ${top.amount} rupees, which is ${top.sharePercent} percent of your ${expenseAnalysis.current7DaysTotal} rupees in operating expenses. Stock purchases are tracked separately.`,
      hindiReply: `Pichhle 7 din mein sabse zyada kharch ${top.category} par hua: ${top.amount} rupaye (kul ${expenseAnalysis.current7DaysTotal} rupaye dukaan kharch ka ${top.sharePercent}%). Stock khareed (${current7DaysSummary.inventoryPurchases} rupaye) isse alag hai.`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_earnings',
        lastQueryTopic: 'expenses',
        lastTimePeriod: '7d',
        lastCategory: top.category,
      }),
      followUpSuggestions: [
        { labelEn: "Today's expenses", labelHi: 'Aaj ka kharch', queryText: "Today's expenses?" },
        { labelEn: 'Compare expenses', labelHi: 'Kharch tulna', queryText: 'Compare expenses to last week' },
      ],
    };
  }

  // 7. STOCK QUERIES (Explicit product, contextual "How much is left?", or general inventory overview)
  const hasStockNoun =
    /(stock|inventory|item|items|product|products|samaan|maal|store|shop|dukaan|स्टॉक|सामान|माल)/i.test(
      lower
    );
  const hasRemainingCue =
    /(how much|how many|check|left|remaining|available|kitna|kitni|kitne|kinna|kinni|kinne|bacha|bache|bacche|baki|baaki|कितना|कितनी|कितने|बचा|बचे|स्टॉक में)/i.test(
      lower
    );
  const hasExplicitRemainingWord =
    /(left|remaining|available|bacha|bache|bacche|बचा|बचे)/i.test(lower);
  const hasFinancialTerm =
    /(earn|earned|profit|gross|net|income|kamaya|kamai|munafa|sale|sales|sell|sold|bikri|becha|bechi|beche|kharch|kharcha|expense|expenses|spend|spent|purchase|purchases|bought|buy|kharid|khareed|kharida|cash|coverage|कमाया|कमाई|मुनाफा|बिक्री|खर्च|खरीदा)/i.test(
      lower
    );

  if (
    hasRemainingCue &&
    !hasFinancialTerm &&
    (hasStockNoun || hasExplicitRemainingWord || matchedProduct || (ambiguousProducts && ambiguousProducts.length > 1))
  ) {
    if (ambiguousProducts && ambiguousProducts.length > 1) {
      const names = ambiguousProducts.slice(0, 4).map((p) => p.name).join(', ');
      return {
        ok: false,
        intent: 'unknown',
        title: 'Multiple products matched — please clarify',
        detail: `Matched ${names}. Please specify one product clearly.`,
        spokenReply: `Multiple items matched: ${names}. Please tell me which specific item you mean.`,
        hindiReply: `Ek se zyada samaan match hue: ${names}. Kripya ek item ka naam saaf bolein.`,
      };
    }

    if (matchedProduct) {
      return buildStockForProductOutcome(matchedProduct, nowMs);
    }

    // Contextual product resolution ("What sold the most?" -> "How much is left?")
    if (contextProduct && !hasStockNoun) {
      return buildStockForProductOutcome(contextProduct, nowMs);
    }

    if (hasStockNoun) {
      const lowItems = products.filter((p) => p.quantity <= p.lowStockThreshold);
      const lowNames = lowItems.map((p) => `${p.name} (${p.quantity} ${p.unit})`).join(', ');
      return {
        ok: true,
        intent: 'query_stock',
        title: `${products.length} products tracked in inventory`,
        detail:
          lowItems.length > 0
            ? `Low stock alert (${lowItems.length}): ${lowNames}`
            : 'All inventory items are currently above minimum stock levels.',
        spokenReply:
          lowItems.length > 0
            ? `You have ${products.length} products in stock, and ${lowItems.length} items are running low: ${lowItems
                .map((i) => i.name)
                .join(', ')}.`
            : `All ${products.length} products in your shop have healthy stock levels.`,
        hindiReply:
          lowItems.length > 0
            ? `Dukaan mein ${products.length} items hain, jismein ${lowItems.length} items kam ho rahe hain.`
            : `Dukaan mein sabhi ${products.length} items ka stock theek hai.`,
        updatedContext: buildContext(nowMs, {
          lastIntent: 'query_stock',
          lastQueryTopic: 'inventory',
        }),
      };
    }

    // Ambiguous "How much is left?" with NO product in context -> ask safely instead of guessing
    return {
      ok: false,
      intent: 'query_stock',
      title: 'Which product stock do you want to check?',
      detail: 'Please name the product (for example: "How much rice is left?" or "Chawal kinne bache?").',
      spokenReply: 'Please tell me which product stock you want to check.',
      hindiReply: 'Kripya batayein kis samaan ka stock check karna hai (jaise "Chawal kinne bache?")?',
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_stock',
        lastQueryTopic: 'inventory',
        pendingClarification: 'product',
      }),
    };
  }

  // 8. TIME-PERIOD-ONLY FOLLOW-UP ("Yesterday?", "Kal?", "This week?", "What about yesterday?")
  const detectedPeriod = detectTimePeriod(lower);
  const hasFinancialOrMetricNoun =
    /(sale|sales|sell|sold|bikri|revenue|income|expense|expenses|kharch|kharcha|kharche|spend|spent|purchase|purchases|bought|buy|kharida|kharidi|khareed|profit|gross|net|munafa|nafa|earn|earned|kamai|cash\s*flow|cashflow|coverage|udhaar|credit|stock|inventory)/i.test(
      lower
    );

  if (
    detectedPeriod &&
    !hasFinancialOrMetricNoun &&
    !matchedProduct &&
    /(yesterday|kal|today|aaj|ajj|this\s*week|last\s*week|7\s*days|7\s*din|is\s*hafte|pichhle\s*hafte|what\s+about|aur\s+kal|कल|आज)/i.test(
      lower
    )
  ) {
    const topic: QueryTopic | undefined = freshCtx?.lastQueryTopic;
    if (topic === 'sales') {
      return buildSalesOutcome({ engine: getEngine(), period: detectedPeriod, nowMs });
    }
    if (topic === 'expenses') {
      return buildExpensesOutcome({ engine: getEngine(), period: detectedPeriod, nowMs });
    }
    if (topic === 'purchases') {
      return buildPurchasesOutcome({ engine: getEngine(), period: detectedPeriod, nowMs });
    }
    if (topic === 'financial') {
      return buildFinancialOutcome({
        engine: getEngine(),
        period: detectedPeriod,
        focus: 'profit',
        nowMs,
      });
    }

    // No unambiguous prior time-scoped topic -> ask safely!
    const periodLabel = getPeriodLabels(detectedPeriod).enPhrase;
    return {
      ok: false,
      intent: 'query_earnings',
      title: `What would you like to check for ${periodLabel}?`,
      detail: `Ask for sales, expenses, stock purchases, or profit for ${periodLabel} — or tap an option below.`,
      spokenReply: `What figure would you like for ${periodLabel} — sales, expenses, or profit?`,
      hindiReply: `Kripya batayein ${periodLabel} ke liye bikri, kharch ya munafa kya dekhna hai?`,
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_earnings',
        lastTimePeriod: detectedPeriod,
        pendingClarification: 'metric',
      }),
      followUpSuggestions: [
        {
          labelEn: `Sales (${periodLabel})`,
          labelHi: 'Bikri',
          queryText: 'Sales',
        },
        {
          labelEn: `Expenses (${periodLabel})`,
          labelHi: 'Kharch',
          queryText: 'Expenses',
        },
        {
          labelEn: `Profit (${periodLabel})`,
          labelHi: 'Munafa',
          queryText: 'Profit',
        },
      ],
    };
  }

  // 9. PERIOD-AWARE FINANCIAL, SALES, EXPENSE & PURCHASE QUERIES
  const period: QueryTimePeriod = detectedPeriod ?? 'today';

  const asksCashFlow = /(cash\s*flow|cashflow|net cash|cash hisaab)/i.test(lower);
  const asksCostCoverageOrLimitations =
    /(cost\s*coverage|coverage|profit\s*limitation|limitations|why.*profit.*unavailable|buying\s*cost\s*missing)/i.test(
      lower
    );

  if (asksCashFlow) {
    return buildFinancialOutcome({ engine: getEngine(), period, focus: 'cashflow', nowMs });
  }
  if (asksCostCoverageOrLimitations) {
    return buildFinancialOutcome({ engine: getEngine(), period, focus: 'coverage', nowMs });
  }

  const asksPurchaseFocus =
    (/(stock kharida|stock kharid|stock purchase|stock purchases|inventory purchase|inventory purchases|spend on stock|spent on stock|stock pe kharch|stock par kharch|kharida|kharidi|khareeda|bought stock|स्टॉक खरीदा|खरीदा)/i.test(
      lower
    ) ||
      (/(stock|inventory|maal)/i.test(lower) &&
        /(purchase|purchases|bought|buy|kharid|khareed|spend|spent)/i.test(lower))) &&
    !/(profit|munafa|nafa|earn|earned|kamai|operating expense|मुनाफा|कमाई)/i.test(lower);

  const asksExpenseFocus =
    /(expense|expenses|kharch|kharcha|kharche|spending|spent|खर्च|खर्चा)/i.test(lower) &&
    !asksPurchaseFocus &&
    !/(profit|munafa|nafa|earn|earned|kamai|gross|net profit|मुनाफा|कमाई)/i.test(lower);

  const asksSalesFocus =
    /(?:\b(?:sale|sales|sell|sold)\b|(?:bikri|sale count|how many sales|kitni sale|kinni sale|kitni bikri|बिक्री))/i.test(
      lower
    ) &&
    !asksExpenseFocus &&
    !asksPurchaseFocus &&
    !/(profit|munafa|nafa|earn|earned|kamai|gross|net|मुनाफा|कमाई)/i.test(lower);

  const asksProfitOrEarn =
    /(profit|gross|net|earn|earned|income|made today|kamaya|kamai|munafa|nafa|मुनाफा|कमाई|कमाया)/i.test(
      lower
    );

  // Weekly mixed summary fallback (if user asked e.g. "This week's summary / report")
  const asksWeeklySummary =
    period === '7d' && /(summary|report|hisaab|hisab)/i.test(lower) && !asksSalesFocus && !asksExpenseFocus;

  if (asksWeeklySummary) {
    return buildSalesOutcome({ engine: getEngine(), period: '7d', nowMs });
  }

  if (asksPurchaseFocus && (isQuestionForm || detectedPeriod !== undefined || /(stock\s*purchase|inventory\s*purchase)/i.test(lower))) {
    return buildPurchasesOutcome({ engine: getEngine(), period, nowMs });
  }

  if (asksExpenseFocus && (isQuestionForm || detectedPeriod !== undefined || /(today'?s?\s+expenses?|aaj\s+ka\s+kharch)/i.test(lower))) {
    return buildExpensesOutcome({ engine: getEngine(), period, nowMs });
  }

  if (asksSalesFocus && (isQuestionForm || detectedPeriod !== undefined || /(today'?s?\s+sales?|yesterday'?s?\s+sales?|weekly\s+sales?|aaj\s+ki\s+bikri|kal\s+ki\s+bikri)/i.test(lower))) {
    return buildSalesOutcome({ engine: getEngine(), period, nowMs });
  }

  if (asksProfitOrEarn) {
    const asksGross = /\bgross\b/i.test(lower);
    const asksNet = /\bnet\b/i.test(lower);
    const focus = asksGross && !asksNet ? 'gross' : asksNet ? 'net' : 'profit';
    return buildFinancialOutcome({ engine: getEngine(), period, focus, nowMs });
  }

  // 10. AMBIGUOUS METRIC QUERY CLARIFICATION ("Hisaab", "Summary", "Report", "How is business?")
  const isAmbiguousMetricQuery =
    !matchedProduct &&
    /(hisaab|hisab|summary|report|analytics|kitna hua|kitni hui|kaisa chal|business status|हिसाब|रिपोर्ट|कितना हुआ)/i.test(
      lower
    );

  if (isAmbiguousMetricQuery) {
    return {
      ok: false,
      ambiguityReason: 'ambiguous_query',
      intent: 'unknown',
      title: 'Please specify what business metric you want',
      detail:
        'Choose or ask: today’s sales, weekly summary, top selling product, pending Udhaar, or low-stock items.',
      spokenReply:
        'Please specify which figure you want — today’s sales, this week’s sales, pending Udhaar, or top selling products.',
      hindiReply:
        'Kripya saaf puchein — kya aap aaj ki bikri, is hafte ki bikri, pending udhaar, ya sabse zyada bikne wala samaan jaanna chahte hain?',
      updatedContext: buildContext(nowMs, {
        lastIntent: 'query_earnings',
        pendingClarification: 'metric',
      }),
      followUpSuggestions: [
        { labelEn: "Today's sales", labelHi: 'Aaj ki bikri', queryText: 'How much did I sell today?' },
        { labelEn: 'Weekly summary', labelHi: '7-din hisaab', queryText: 'Weekly sales' },
        { labelEn: 'Pending credit', labelHi: 'Pending udhaar', queryText: 'Pending credit' },
        { labelEn: 'Low stock items', labelHi: 'Kam stock', queryText: 'Low stock items' },
      ],
    };
  }

  return null;
}
