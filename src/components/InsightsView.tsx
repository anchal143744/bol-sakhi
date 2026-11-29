import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Lightbulb,
  Minus,
  Package,
  RotateCcw,
  Trash2,
  TrendingUp,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { CreditEntry, NavTab, Product, SpeechLang, Transaction } from '../types/business';
import { BolSakhiBackup, parseAndValidateBackup } from '../utils/backup';
import { PeriodComparison } from '../utils/businessAnalytics';
import {
  InsightActionDestination,
  InsightCategory,
  InsightPriority,
  runBusinessIntelligenceEngine,
} from '../utils/businessIntelligenceEngine';
import { formatINR } from '../utils/formatters';
import { ConfirmDialog } from './ConfirmDialog';
import { PWAInstallButton } from './PWAInstallButton';

interface InsightsViewProps {
  transactions: Transaction[];
  products: Product[];
  creditEntries?: CreditEntry[];
  speechLang: SpeechLang;
  onSpeechLangChange: (lang: SpeechLang) => void;
  onQuickRestock: (productId: string, addQty: number) => void;
  onResetSampleData: () => void;
  onStartEmptyShop: () => void;
  creditEntryCount?: number;
  onExportBackup: () => { ok: true; exportedAt?: string } | { ok: false; error: string } | void;
  onExportCsv: () => { ok: true } | { ok: false; error: string } | void;
  onRestoreBackup: (backup: BolSakhiBackup) => void;
  onNavigate?: (tab: NavTab) => void;
  onOpenQuickEntry?: () => void;
}

function renderComparisonBadge(cmp: PeriodComparison, isHi: boolean, baselineLabel: string) {
  if (!cmp.hasPreviousData) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#525E57]">
        <Minus className="w-3 h-3" />
        <span>{isHi ? `${baselineLabel} data nahi` : `No ${baselineLabel} data`}</span>
      </span>
    );
  }

  if (cmp.previousSales === 0 || cmp.percentChange === null) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#173F35]">
        <ArrowUpRight className="w-3 h-3" />
        <span className="font-mono-num">
          +{formatINR(cmp.deltaSales)} ({isHi ? `${baselineLabel} ₹0 tha` : `vs ₹0 ${baselineLabel}`})
        </span>
      </span>
    );
  }

  if (cmp.percentChange > 0) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#173F35]">
        <ArrowUpRight className="w-3.5 h-3.5" />
        <span className="font-mono-num">
          +{cmp.percentChange}% (+{formatINR(cmp.deltaSales)})
        </span>
      </span>
    );
  }

  if (cmp.percentChange < 0) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#92400E]">
        <ArrowDownRight className="w-3.5 h-3.5" />
        <span className="font-mono-num">
          {cmp.percentChange}% ({formatINR(cmp.deltaSales)})
        </span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#525E57]">
      <Minus className="w-3 h-3" />
      <span className="font-mono-num">0% ({isHi ? 'barabar' : 'flat'})</span>
    </span>
  );
}

export const InsightsView: React.FC<InsightsViewProps> = ({
  transactions,
  products,
  creditEntries = [],
  speechLang,
  onSpeechLangChange,
  onQuickRestock,
  onResetSampleData,
  onStartEmptyShop,
  creditEntryCount = 0,
  onExportBackup,
  onExportCsv,
  onRestoreBackup,
  onNavigate,
  onOpenQuickEntry,
}) => {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [summaryPeriod, setSummaryPeriod] = useState<'7d' | 'today'>('7d');
  const [productRankBy, setProductRankBy] = useState<'revenue' | 'quantity'>('revenue');
  const [expensePeriod, setExpensePeriod] = useState<'7d' | 'today'>('7d');
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    backup: BolSakhiBackup;
  } | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [emptyConfirmOpen, setEmptyConfirmOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore cleanup error
        }
      }
    };
  }, []);

  const isHi = speechLang === 'hi-IN';

  const engine = useMemo(
    () => runBusinessIntelligenceEngine({ transactions, products, creditEntries }),
    [transactions, products, creditEntries]
  );

  const report = engine.report;

  const handleInsightAction = (destination?: InsightActionDestination) => {
    if (!destination) return;
    if (destination === 'quick_entry') {
      onOpenQuickEntry?.();
    } else {
      onNavigate?.(destination);
    }
  };

  const activeSummary =
    summaryPeriod === '7d' ? report.current7DaysSummary : report.todaySummary;

  const activeExpenseCategories =
    expensePeriod === '7d'
      ? report.expenseAnalysis.current7DaysCategories
      : report.expenseAnalysis.todayCategories;

  const activeExpenseTotal =
    expensePeriod === '7d'
      ? report.expenseAnalysis.current7DaysTotal
      : report.expenseAnalysis.todayTotal;

  const rankedProducts =
    productRankBy === 'revenue'
      ? engine.productIntelligence.topByRevenue
      : engine.productIntelligence.topByQuantity;

  const maxSummaryBarValue = Math.max(
    activeSummary.salesRevenue,
    activeSummary.inventoryPurchases,
    activeSummary.operatingExpenses,
    100
  );

  const maxDailySales = Math.max(
    ...report.dailySeries.map((d) => Math.max(d.summary.salesRevenue, d.summary.totalCashOutflow)),
    100
  );

  const handleReadAloud = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }

    const week = report.current7DaysSummary;
    const today = report.todaySummary;
    const topProduct = report.topProductsByRevenue[0];
    const topInsight = engine.insights[0];
    const attentionCount = report.inventoryHealth.attentionItems.length;
    const credit = engine.creditIntelligence;

    const topProductNoteEn = topProduct
      ? `Top product in the last 7 days is ${topProduct.name} with ${topProduct.totalRevenue} rupees.`
      : 'No product-linked sales in the last 7 days.';
    const topProductNoteHi = topProduct
      ? `Pichhle 7 din mein sabse zyada ${topProduct.hindiName || topProduct.name} bika, kul ${topProduct.totalRevenue} rupaye.`
      : 'Pichhle 7 din mein kisi product ki alag bikri darj nahi hai.';

    const profitNoteEn =
      week.canCalculateProfit && week.netOperatingProfit !== null
        ? `${week.isPartialProfit ? `Partial 7-day net profit (${week.coveragePercent}% coverage)` : '7-day net operating profit'} is ${week.netOperatingProfit} rupees.`
        : '7-day profit is unavailable until item buying costs are added in inventory.';
    const profitNoteHi =
      week.canCalculateProfit && week.netOperatingProfit !== null
        ? `${week.isPartialProfit ? `Adhoora 7-din net profit (${week.coveragePercent}% coverage)` : '7-din ka net operating profit'} ${week.netOperatingProfit} rupaye hai.`
        : 'Munafa dekhne ke liye Inventory mein khareed keemat jodein.';

    const stockNoteEn =
      attentionCount > 0
        ? `${attentionCount} items need restocking.`
        : 'All items are well stocked.';
    const stockNoteHi =
      attentionCount > 0
        ? `${attentionCount} items restock karne ki zaroorat hai.`
        : 'Sabhi items ka stock theek hai.';

    const creditNoteEn =
      credit.pendingCount > 0
        ? `Pending customer Udhaar is ${credit.pendingReceivable} rupees.`
        : '';
    const creditNoteHi =
      credit.pendingCount > 0
        ? `Grahakon par ${credit.pendingReceivable} rupaye udhaar baki hai.`
        : '';

    const recNoteEn = topInsight ? `Top insight: ${topInsight.titleEn}.` : '';
    const recNoteHi = topInsight ? `Mukhya salah: ${topInsight.titleHi}.` : '';

    const text = isHi
      ? `Bol Sakhi business report: Aaj ki bikri ${today.salesRevenue} rupaye rahi. Pichhle 7 din mein kul bikri ${week.salesRevenue} rupaye, stock khareed ${week.inventoryPurchases} rupaye aur dukaan kharch ${week.operatingExpenses} rupaye raha. ${profitNoteHi} ${topProductNoteHi} ${stockNoteHi} ${creditNoteHi} ${recNoteHi}`
      : `Bol Sakhi business report: Today's sales are ${today.salesRevenue} rupees. Over the last 7 days, total sales are ${week.salesRevenue} rupees, stock purchases are ${week.inventoryPurchases} rupees, and shop expenses are ${week.operatingExpenses} rupees. ${profitNoteEn} ${topProductNoteEn} ${stockNoteEn} ${creditNoteEn} ${recNoteEn}`;

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = speechLang;
      utterance.rate = 0.95;
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      setIsSpeaking(true);
      window.speechSynthesis.speak(utterance);
    } catch {
      setIsSpeaking(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setRestoreError(null);
    setBackupNotice(null);
    setPendingRestore(null);

    if (file.size > 5 * 1024 * 1024) {
      setRestoreError(
        'Selected file is too large to be a Bol Sakhi backup. Your current shop data was not changed.'
      );
      return;
    }

    try {
      const text = await file.text();
      const result = parseAndValidateBackup(text);
      if (result.ok === false) {
        setRestoreError(result.error);
        return;
      }
      setPendingRestore({
        fileName: file.name,
        backup: result.backup,
      });
    } catch {
      setRestoreError(
        'Unable to read the selected file. Please choose a valid Bol Sakhi JSON backup.'
      );
    }
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore) return;
    const { backup } = pendingRestore;
    onRestoreBackup(backup);
    setPendingRestore(null);
    setRestoreError(null);
    setBackupNotice(
      `Backup restored: ${backup.products.length} products and ${backup.transactions.length} transactions loaded.`
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-[26px] font-semibold text-[#202824] tracking-tight">
            {isHi ? 'Dukaan Business Intelligence' : 'Business Insights & Analytics'}
          </h1>
          <p className="text-sm text-[#525E57] mt-0.5">
            {isHi
              ? '7 din aur aaj ki bikri, top products, kharch hisaab aur stock alerts'
              : '7-day and daily sales, product performance, expense shares, and stock intelligence'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Summary language"
            className="inline-flex items-center p-1 bg-white border border-[#E7E1D6] rounded-xl"
          >
            <button
              type="button"
              onClick={() => onSpeechLangChange('en-IN')}
              className={`min-h-[44px] px-3 py-1.5 text-xs font-medium rounded-lg transition-ui whitespace-nowrap cursor-pointer ${
                !isHi ? 'bg-[#173F35] text-white shadow-xs' : 'text-[#525E57] hover:text-[#202824]'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => onSpeechLangChange('hi-IN')}
              className={`min-h-[44px] px-3 py-1.5 text-xs font-medium rounded-lg transition-ui whitespace-nowrap cursor-pointer ${
                isHi ? 'bg-[#173F35] text-white shadow-xs' : 'text-[#525E57] hover:text-[#202824]'
              }`}
            >
              Hinglish / हिन्दी
            </button>
          </div>

          <button
            type="button"
            onClick={handleReadAloud}
            className="min-h-[44px] px-4 py-2 inline-flex items-center gap-2 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-sm font-medium whitespace-nowrap shrink-0 shadow-xs transition-ui cursor-pointer"
          >
            <Volume2 className="w-4 h-4" />
            <span>
              {isSpeaking
                ? isHi
                  ? 'Bolna Rokein'
                  : 'Stop Reading'
                : isHi
                ? 'Sunaayein'
                : 'Read Aloud'}
            </span>
          </button>
        </div>
      </div>

      {/* 1. Business Summary (Today & Last 7 Days + Honest Comparisons + Cost Coverage) */}
      <section className="card-luxury rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E7E1D6]">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#DCE7DF] border border-[#B7D0BE] flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4 text-[#173F35]" />
            </span>
            <div>
              <h2 className="font-display text-lg font-semibold text-[#202824]">
                {isHi ? 'Business Summary' : 'Business Summary'}
                <span className="ml-2 text-xs font-semibold text-[#7A5E2B]">
                  · {isHi ? engine.pulse.statusLabelHi : engine.pulse.statusLabelEn}
                </span>
              </h2>
              <p className="text-xs text-[#525E57]">
                {isHi
                  ? 'Stock khareed aur Udhaar ismein alag rakhe gaye hain'
                  : 'Stock purchases and pending Udhaar stay separate from expenses and revenue'}
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Summary timeframe"
            className="inline-flex items-center p-1 bg-[#F7F5EF] border border-[#E7E1D6] rounded-xl"
          >
            <button
              type="button"
              onClick={() => setSummaryPeriod('7d')}
              className={`min-h-[44px] px-3 py-1.5 text-xs font-medium rounded-lg transition-ui whitespace-nowrap cursor-pointer ${
                summaryPeriod === '7d'
                  ? 'bg-white text-[#173F35] shadow-xs border border-[#E7E1D6]'
                  : 'text-[#525E57] hover:text-[#202824]'
              }`}
            >
              {isHi ? 'Pichhle 7 Din' : 'Last 7 Days'}
            </button>
            <button
              type="button"
              onClick={() => setSummaryPeriod('today')}
              className={`min-h-[44px] px-3 py-1.5 text-xs font-medium rounded-lg transition-ui whitespace-nowrap cursor-pointer ${
                summaryPeriod === 'today'
                  ? 'bg-white text-[#173F35] shadow-xs border border-[#E7E1D6]'
                  : 'text-[#525E57] hover:text-[#202824]'
              }`}
            >
              {isHi ? 'Sirf Aaj' : 'Today'}
            </button>
          </div>
        </div>

        {/* Comparison Quick Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl bg-[#F7F5EF] border border-[#E7E1D6] px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-[#525E57]">
                {isHi ? 'Aaj vs Kal (Today is in progress)' : 'Today vs Yesterday (in progress)'}
              </p>
              <p className="font-mono-num text-base font-semibold text-[#202824] mt-0.5">
                {formatINR(report.todaySummary.salesRevenue)}
                <span className="text-xs font-normal text-[#525E57]">
                  {' '}
                  / {formatINR(report.yesterdaySummary.salesRevenue)}
                </span>
              </p>
            </div>
            {renderComparisonBadge(
              report.comparisons.todayVsYesterday,
              isHi,
              isHi ? 'kal' : 'yesterday'
            )}
          </div>

          <div className="rounded-xl bg-[#F7F5EF] border border-[#E7E1D6] px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-[#525E57]">
                {isHi ? 'Is 7 Din vs Pichhle 7 Din' : 'Last 7 Days vs Prior 7 Days'}
              </p>
              <p className="font-mono-num text-base font-semibold text-[#202824] mt-0.5">
                {formatINR(report.current7DaysSummary.salesRevenue)}
                <span className="text-xs font-normal text-[#525E57]">
                  {' '}
                  / {formatINR(report.previous7DaysSummary.salesRevenue)}
                </span>
              </p>
            </div>
            {renderComparisonBadge(
              report.comparisons.thisWeekVsLastWeek,
              isHi,
              isHi ? 'pichhle 7 din' : 'prior 7d'
            )}
          </div>
        </div>

        {/* Active Period Detailed Financial Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-3">
            <p className="text-xs font-semibold text-[#173F35]">
              {summaryPeriod === '7d'
                ? isHi
                  ? 'Pichhle 7 Din Ka Hisaab'
                  : 'Last 7 Days Summary'
                : isHi
                ? 'Aaj Ka Hisaab'
                : 'Today at a Glance'}{' '}
              · <span className="font-mono-num">{activeSummary.transactionCount}</span>{' '}
              {isHi
                ? 'entries'
                : activeSummary.transactionCount === 1
                ? 'transaction'
                : 'transactions'}
            </p>
            <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#202824] text-balance">
              {summaryPeriod === '7d'
                ? isHi
                  ? `7 din mein ${formatINR(activeSummary.salesRevenue)} ki bikri hui; stock par ${formatINR(activeSummary.inventoryPurchases)} aur baaki kharch par ${formatINR(activeSummary.operatingExpenses)} lage.`
                  : `Sold ${formatINR(activeSummary.salesRevenue)} over 7 days, spent ${formatINR(activeSummary.inventoryPurchases)} on stock and ${formatINR(activeSummary.operatingExpenses)} on other expenses.`
                : isHi
                ? `Aaj ${formatINR(activeSummary.salesRevenue)} ki bikri hui; stock par ${formatINR(activeSummary.inventoryPurchases)} aur baaki kharch par ${formatINR(activeSummary.operatingExpenses)} lage.`
                : `Sold ${formatINR(activeSummary.salesRevenue)} today, spent ${formatINR(activeSummary.inventoryPurchases)} on stock and ${formatINR(activeSummary.operatingExpenses)} on other expenses.`}
            </h3>

            <div
              className={`flex items-start gap-2.5 p-3.5 rounded-xl border text-xs leading-relaxed ${
                activeSummary.coverageStatus === 'partial'
                  ? 'bg-[#FFFBEB] border-[#E5C97B] text-[#78350F]'
                  : 'bg-[#F7F5EF] border-[#E7E1D6] text-[#434E48]'
              }`}
            >
              {activeSummary.coverageStatus === 'partial' ? (
                <AlertTriangle className="w-4 h-4 text-[#92400E] shrink-0 mt-0.5" />
              ) : (
                <Info className="w-4 h-4 text-[#173F35] shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                {activeSummary.coverageStatus === 'full' &&
                activeSummary.grossProfit !== null &&
                activeSummary.netOperatingProfit !== null ? (
                  <p>
                    {isHi ? (
                      <>
                        <strong>100% Munafa Hisaab:</strong> Sabhi{' '}
                        <span className="font-mono-num">{activeSummary.saleCount}</span> bikri par
                        khareed keemat darj hai. Samaan laagat (COGS){' '}
                        <strong className="font-mono-num">
                          {formatINR(activeSummary.eligibleCogs)}
                        </strong>
                        , Gross Profit{' '}
                        <strong className="font-mono-num">
                          {formatINR(activeSummary.grossProfit)}
                        </strong>{' '}
                        aur baaki kharch{' '}
                        <span className="font-mono-num">
                          {formatINR(activeSummary.operatingExpenses)}
                        </span>{' '}
                        ghatakar Net Profit{' '}
                        <strong className="font-mono-num">
                          {formatINR(activeSummary.netOperatingProfit)}
                        </strong>{' '}
                        hai.
                      </>
                    ) : (
                      <>
                        <strong>Complete Profit Coverage (100%):</strong> All{' '}
                        <span className="font-mono-num">{activeSummary.saleCount}</span> sales have
                        recorded buying costs. COGS is{' '}
                        <strong className="font-mono-num">
                          {formatINR(activeSummary.eligibleCogs)}
                        </strong>
                        , Gross Profit is{' '}
                        <strong className="font-mono-num">
                          {formatINR(activeSummary.grossProfit)}
                        </strong>
                        , and Net Operating Profit after{' '}
                        <span className="font-mono-num">
                          {formatINR(activeSummary.operatingExpenses)}
                        </span>{' '}
                        shop expenses is{' '}
                        <strong className="font-mono-num">
                          {formatINR(activeSummary.netOperatingProfit)}
                        </strong>
                        .
                      </>
                    )}
                  </p>
                ) : activeSummary.coverageStatus === 'partial' &&
                  activeSummary.grossProfit !== null &&
                  activeSummary.netOperatingProfit !== null ? (
                  <p>
                    {isHi ? (
                      <>
                        <strong>
                          Adhoora Munafa ({activeSummary.coveragePercent}% cost coverage):
                        </strong>{' '}
                        <span className="font-mono-num">
                          {formatINR(activeSummary.salesRevenue)}
                        </span>{' '}
                        ki bikri mein se{' '}
                        <strong className="font-mono-num">
                          {formatINR(activeSummary.coveredSalesRevenue)}
                        </strong>{' '}
                        ({activeSummary.coveredSaleCount}/{activeSummary.saleCount} sales) par
                        khareed keemat darj hai. Baaki{' '}
                        <strong className="font-mono-num">
                          {formatINR(activeSummary.uncoveredSalesRevenue)}
                        </strong>{' '}
                        par cost na hone se yeh poora final profit nahi hai.
                      </>
                    ) : (
                      <>
                        <strong>
                          Partial Profit Only ({activeSummary.coveragePercent}% cost coverage):
                        </strong>{' '}
                        Computed only on{' '}
                        <strong className="font-mono-num">
                          {formatINR(activeSummary.coveredSalesRevenue)}
                        </strong>{' '}
                        of{' '}
                        <span className="font-mono-num">
                          {formatINR(activeSummary.salesRevenue)}
                        </span>{' '}
                        sales ({activeSummary.coveredSaleCount}/{activeSummary.saleCount} sales).
                        The remaining{' '}
                        <strong className="font-mono-num">
                          {formatINR(activeSummary.uncoveredSalesRevenue)}
                        </strong>{' '}
                        lacks buying costs, so this is not full-shop profit.
                      </>
                    )}
                  </p>
                ) : (
                  <p>
                    {isHi ? (
                      <>
                        <strong>Munafa (Profit) abhi uplabdh nahi:</strong>{' '}
                        {activeSummary.profitUnavailableReasonHi} Stock khareed ko baaki kharch se
                        alag rakha gaya hai.
                      </>
                    ) : (
                      <>
                        <strong>Why profit is marked unavailable:</strong>{' '}
                        {activeSummary.profitUnavailableReason} Stock purchases remain separate from
                        shop expenses.
                      </>
                    )}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-3.5 pt-4 lg:pt-0 lg:pl-6 border-t lg:border-t-0 lg:border-l border-[#E7E1D6]">
            <div>
              <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                <span className="text-[#434E48]">{isHi ? 'Kul Bikri (Sold)' : 'Total Sold'}</span>
                <span className="font-mono-num font-semibold text-[#173F35]">
                  {formatINR(activeSummary.salesRevenue)}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#EFECE4] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#173F35] transition-all duration-300"
                  style={{
                    width: `${Math.min(
                      100,
                      (activeSummary.salesRevenue / maxSummaryBarValue) * 100
                    )}%`,
                  }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                <span className="text-[#434E48]">
                  {isHi ? 'Stock Khareed (Inventory)' : 'Spent on Stock'}
                </span>
                <span className="font-mono-num font-semibold text-[#202824]">
                  {formatINR(activeSummary.inventoryPurchases)}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#EFECE4] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#434E48] transition-all duration-300"
                  style={{
                    width: `${Math.min(
                      100,
                      (activeSummary.inventoryPurchases / maxSummaryBarValue) * 100
                    )}%`,
                  }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                <span className="text-[#434E48]">
                  {isHi ? 'Baaki Dukaan Kharch (Expenses)' : 'Operating Expenses'}
                </span>
                <span className="font-mono-num font-semibold text-[#92400E]">
                  {formatINR(activeSummary.operatingExpenses)}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#EFECE4] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#B79A62] transition-all duration-300"
                  style={{
                    width: `${Math.min(
                      100,
                      (activeSummary.operatingExpenses / maxSummaryBarValue) * 100
                    )}%`,
                  }}
                />
              </div>
            </div>

            <div className="pt-2.5 border-t border-[#E7E1D6] space-y-1.5 text-xs">
              {activeSummary.canCalculateProfit &&
              activeSummary.grossProfit !== null &&
              activeSummary.netOperatingProfit !== null ? (
                <>
                  <div className="flex items-center justify-between text-[#525E57]">
                    <span>{isHi ? 'Bika Samaan Laagat (COGS)' : 'Item Cost (Eligible COGS)'}</span>
                    <span className="font-mono-num text-[#202824]">
                      {formatINR(activeSummary.eligibleCogs)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#525E57]">
                      {activeSummary.isPartialProfit
                        ? isHi
                          ? 'Gross Profit (Adhoora)'
                          : 'Gross Profit (Partial)'
                        : 'Gross Profit'}
                    </span>
                    <span
                      className={`font-mono-num font-semibold ${
                        activeSummary.grossProfit >= 0 ? 'text-[#173F35]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {formatINR(activeSummary.grossProfit)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#525E57]">
                      {activeSummary.isPartialProfit
                        ? isHi
                          ? 'Net Operating Profit (Adhoora)'
                          : 'Net Operating Profit (Partial)'
                        : 'Net Operating Profit'}
                    </span>
                    <span
                      className={`font-mono-num text-sm font-semibold ${
                        activeSummary.netOperatingProfit >= 0
                          ? 'text-[#173F35]'
                          : 'text-[#B91C1C]'
                      }`}
                    >
                      {formatINR(activeSummary.netOperatingProfit)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[#525E57]">
                    <span>{isHi ? 'Profit Coverage' : 'Cost Coverage'}</span>
                    <span className="font-mono-num">
                      {activeSummary.coveragePercent}% (
                      {formatINR(activeSummary.coveredSalesRevenue)} /{' '}
                      {formatINR(activeSummary.salesRevenue)})
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between">
                  <span className="text-[#525E57]">
                    {isHi ? 'Asli Munafa (Profit)' : 'Actual Profit'}
                  </span>
                  <span className="font-medium text-[#434E48]">
                    {isHi ? 'Uplabdh nahi (Cost data nahi)' : 'Unavailable (needs item cost)'}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between pt-1.5 border-t border-[#EFECE4]">
                <span className="text-[#525E57]">
                  {isHi ? 'Net Cash Flow (Cash Hisaab)' : 'Net Cash Flow'}
                </span>
                <span
                  className={`font-mono-num font-semibold ${
                    activeSummary.netCashFlow >= 0 ? 'text-[#173F35]' : 'text-[#B91C1C]'
                  }`}
                >
                  {formatINR(activeSummary.netCashFlow)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 1B. Udhaar / Credit Intelligence */}
      <section
        aria-label="Credit Intelligence"
        className="card-luxury rounded-2xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E7E1D6]">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#DCE7DF] border border-[#B7D0BE] flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4 text-[#173F35]" />
            </span>
            <div>
              <h2 className="font-display text-lg font-semibold text-[#202824]">
                {isHi ? 'Udhaar / Khata Intelligence' : 'Credit & Udhaar Intelligence'}
              </h2>
              <p className="text-xs text-[#525E57]">
                {isHi
                  ? 'Pending Udhaar chukta hone tak bikri ya kharch mein nahi joda jata'
                  : 'Pending credit stays separate from sales revenue and cash flow until settled'}
              </p>
            </div>
          </div>

          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#E7E1D6] bg-[#F7F5EF] hover:bg-[#DCE7DF] text-xs font-medium text-[#173F35] whitespace-nowrap transition-ui cursor-pointer"
            >
              {isHi ? 'Udhaar Khata Kholein' : 'Open Udhaar Khata'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#EFECE4] gap-y-3">
          <div className="pr-3">
            <p className="text-xs text-[#525E57]">
              {isHi ? 'Lena Baki (Receivable)' : 'Owed to Shop (Lena)'}
            </p>
            <p className="mt-1 font-mono-num text-lg font-semibold text-[#173F35]">
              {formatINR(engine.creditIntelligence.pendingReceivable)}
            </p>
            <p className="mt-0.5 text-xs text-[#525E57] font-mono-num">
              {engine.creditIntelligence.topPendingReceivableParty
                ? `Top: ${engine.creditIntelligence.topPendingReceivableParty.partyName} (${formatINR(
                    engine.creditIntelligence.topPendingReceivableParty.amount
                  )})`
                : isHi
                ? 'Koi grahak baki nahi'
                : 'No pending customer credit'}
            </p>
          </div>

          <div className="lg:px-4">
            <p className="text-xs text-[#525E57]">
              {isHi ? 'Dena Baki (Payable)' : 'Shop Owes (Dena)'}
            </p>
            <p className="mt-1 font-mono-num text-lg font-semibold text-[#92400E]">
              {formatINR(engine.creditIntelligence.pendingPayable)}
            </p>
            <p className="mt-0.5 text-xs text-[#525E57] font-mono-num">
              {engine.creditIntelligence.pendingCount} pending{' '}
              {engine.creditIntelligence.pendingCount === 1 ? 'entry' : 'entries'}
            </p>
          </div>

          <div className="pt-3 lg:pt-0 lg:px-4">
            <p className="text-xs text-[#525E57]">
              {isHi ? '7+ Din Purana Udhaar' : 'Aged Pending (7+ Days)'}
            </p>
            <p
              className={`mt-1 font-mono-num text-lg font-semibold ${
                engine.creditIntelligence.agedPendingCount > 0
                  ? 'text-[#B91C1C]'
                  : 'text-[#202824]'
              }`}
            >
              {engine.creditIntelligence.agedPendingCount}
            </p>
            <p className="mt-0.5 text-xs text-[#525E57] font-mono-num">
              {engine.creditIntelligence.agedPendingReceivable > 0
                ? `${formatINR(engine.creditIntelligence.agedPendingReceivable)} due >7d`
                : isHi
                ? 'Sab 7 din ke andar'
                : 'None overdue beyond 7d'}
            </p>
          </div>

          <div className="pt-3 lg:pt-0 lg:pl-4">
            <p className="text-xs text-[#525E57]">
              {isHi ? '7 Din Mein Chukta' : 'Settled (Last 7 Days)'}
            </p>
            <p className="mt-1 font-mono-num text-lg font-semibold text-[#173F35]">
              {formatINR(engine.creditIntelligence.settledLast7dAmount)}
            </p>
            <p className="mt-0.5 text-xs text-[#525E57] font-mono-num">
              {engine.creditIntelligence.settledLast7dCount}{' '}
              {engine.creditIntelligence.settledLast7dCount === 1 ? 'settlement' : 'settlements'}
            </p>
          </div>
        </div>
      </section>

      {/* 2. 7-Day Sales & Cash Trend */}
      <section className="card-luxury rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E7E1D6]">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#DCE7DF] border border-[#B7D0BE] flex items-center justify-center shrink-0">
              <BarChart3 className="w-4 h-4 text-[#173F35]" />
            </span>
            <div>
              <h2 className="font-display text-lg font-semibold text-[#202824]">
                {isHi ? '7-Din Ki Bikri aur Cash Trend' : '7-Day Sales & Cash Trend'}
              </h2>
              <p className="text-xs text-[#525E57]">
                {isHi
                  ? 'Har din ki local date ke hisaab se bikri, stock khareed aur kharch'
                  : 'Daily sales vs cash outflow across the last 7 local calendar days'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-[#525E57]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#173F35]" />
              <span>{isHi ? 'Bikri' : 'Sales'}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#B79A62]" />
              <span>{isHi ? 'Stock + Kharch' : 'Cash Outflow'}</span>
            </span>
          </div>
        </div>

        <div className="space-y-3">
          {report.dailySeries.map((day) => {
            const s = day.summary;
            const salesWidth =
              s.salesRevenue > 0 ? Math.max(4, (s.salesRevenue / maxDailySales) * 100) : 0;
            const outWidth =
              s.totalCashOutflow > 0 ? Math.max(4, (s.totalCashOutflow / maxDailySales) * 100) : 0;

            return (
              <div
                key={day.dateKey}
                className={`rounded-xl border px-3.5 py-3 ${
                  day.isToday
                    ? 'bg-[#DCE7DF]/35 border-[#B7D0BE]'
                    : 'bg-[#F7F5EF]/70 border-[#E7E1D6]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#202824]">
                      {day.isToday ? (isHi ? 'Aaj (Today)' : 'Today') : day.shortLabel}
                    </span>
                    <span className="text-[#525E57]">{day.fullDateLabel}</span>
                    {s.transactionCount === 0 && (
                      <span className="text-xs text-[#525E57]">
                        · {isHi ? 'Koi entry nahi' : 'No entries'}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-num">
                    <span className="text-[#173F35] font-semibold">
                      {isHi ? 'Bikri' : 'Sales'}: {formatINR(s.salesRevenue)}
                    </span>
                    <span className="text-[#525E57]">
                      {isHi ? 'Stock' : 'Stock'}: {formatINR(s.inventoryPurchases)}
                    </span>
                    <span className="text-[#92400E]">
                      {isHi ? 'Kharch' : 'Exp'}: {formatINR(s.operatingExpenses)}
                    </span>
                    {s.canCalculateProfit && s.grossProfit !== null && (
                      <span className="text-[#173F35] font-medium">
                        {isHi ? 'GP' : 'GP'}
                        {s.isPartialProfit ? '*' : ''}: {formatINR(s.grossProfit)}
                      </span>
                    )}
                  </div>
                </div>

                {(salesWidth > 0 || outWidth > 0) && (
                  <div className="mt-2 space-y-1">
                    <div className="h-1.5 w-full rounded-full bg-[#EFECE4] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#173F35]"
                        style={{ width: `${salesWidth}%` }}
                      />
                    </div>
                    {outWidth > 0 && (
                      <div className="h-1.5 w-full rounded-full bg-[#EFECE4] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#B79A62]"
                          style={{ width: `${outWidth}%` }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 3 & 4. Top-Selling Products & Expense Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* 3. Top-Selling Products */}
        <section className="card-luxury rounded-2xl p-5 sm:p-6 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E7E1D6]">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#202824]">
                {isHi ? 'Sabse Zyada Bikne Wale Samaan' : 'Top-Selling Products (7 Days)'}
              </h2>
              <p className="text-xs text-[#525E57]">
                {isHi
                  ? 'Product-linked bikri ke aadhar par ranking'
                  : 'Ranked from product-linked sales in the last 7 days'}
              </p>
            </div>

            <div className="inline-flex items-center p-1 bg-[#F7F5EF] border border-[#E7E1D6] rounded-xl">
              <button
                type="button"
                onClick={() => setProductRankBy('revenue')}
                className={`min-h-[44px] px-3 py-1.5 text-xs font-medium rounded-lg transition-ui cursor-pointer ${
                  productRankBy === 'revenue'
                    ? 'bg-white text-[#173F35] shadow-xs border border-[#E7E1D6]'
                    : 'text-[#525E57] hover:text-[#202824]'
                }`}
              >
                {isHi ? 'Kamai (₹)' : 'Revenue'}
              </button>
              <button
                type="button"
                onClick={() => setProductRankBy('quantity')}
                className={`min-h-[44px] px-3 py-1.5 text-xs font-medium rounded-lg transition-ui cursor-pointer ${
                  productRankBy === 'quantity'
                    ? 'bg-white text-[#173F35] shadow-xs border border-[#E7E1D6]'
                    : 'text-[#525E57] hover:text-[#202824]'
                }`}
              >
                {isHi ? 'Matra (Qty)' : 'Quantity'}
              </button>
            </div>
          </div>

          {rankedProducts.length === 0 ? (
            <div className="py-8 flex flex-col items-center justify-center text-center flex-1">
              <Package className="w-8 h-8 text-[#525E57]" />
              <p className="mt-2 text-sm font-medium text-[#202824]">
                {isHi
                  ? 'Pichhle 7 din mein koi product-linked bikri nahi hai'
                  : 'No product-linked sales in the last 7 days'}
              </p>
              <p className="mt-1 text-xs text-[#525E57] max-w-sm">
                {report.productAnalyticsCoverage.unlinkedSaleCount > 0
                  ? isHi
                    ? `${formatINR(report.productAnalyticsCoverage.unlinkedSalesRevenue)} ki general counter bikri bina product link ke darj hai, isliye usse item ranking mein nahi joda gaya.`
                    : `${formatINR(report.productAnalyticsCoverage.unlinkedSalesRevenue)} was recorded as unlinked general counter sales and is excluded rather than guessed.`
                  : isHi
                  ? 'Jab aap product ke naam se bikri darj karenge (jaise "2 kilo chawal becha"), yahan top items dikhenge.'
                  : 'Log sales linked to specific products (e.g. "Sold 2 kg rice") to rank top items here.'}
              </p>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between">
              <ul className="divide-y divide-[#EFECE4] mt-2">
                {rankedProducts.slice(0, 6).map((item, idx) => (
                  <li key={item.key} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-[#DCE7DF] border border-[#B7D0BE] text-[#173F35] text-xs font-mono-num font-semibold inline-flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <p className="text-sm font-medium text-[#202824] truncate">
                          {isHi && item.hindiName ? `${item.name} (${item.hindiName})` : item.name}
                        </p>
                        {item.isOutOfStock ? (
                          <span className="text-xs font-semibold text-[#B91C1C] whitespace-nowrap">
                            · Out of stock
                          </span>
                        ) : item.isLowStock ? (
                          <span className="text-xs font-semibold text-[#92400E] whitespace-nowrap">
                            · Low stock
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 pl-7.5 text-xs text-[#525E57] font-mono-num">
                        {item.totalQuantity > 0
                          ? `${item.totalQuantity} ${item.unit ?? ''}${
                              !item.quantityUnitConsistent ? '+' : ''
                            }`
                          : 'Qty not set'}{' '}
                        · {item.saleCount} {item.saleCount === 1 ? 'sale' : 'sales'}
                        {typeof item.currentStock === 'number'
                          ? ` · Stock: ${item.currentStock} ${item.unit ?? ''}`
                          : item.isProductDeleted
                          ? ' · Removed from inventory'
                          : ''}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-mono-num text-sm font-semibold text-[#173F35] block">
                        {formatINR(item.totalRevenue)}
                      </span>
                      <span className="font-mono-num text-xs text-[#525E57]">
                        {item.revenueSharePercent}% {isHi ? 'hissa' : 'share'}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>

              {/* Product Momentum (Strictly requires comparable prior 7-day baseline) */}
              <div className="mt-4 pt-3 border-t border-[#E7E1D6] space-y-2">
                <p className="text-xs font-semibold text-[#202824]">
                  {isHi ? 'Product Raftar (vs Pichhle 7 Din)' : 'Product Momentum (vs Prior 7 Days)'}
                </p>
                {!engine.productIntelligence.hasComparableTrendBaseline ? (
                  <p className="text-xs text-[#525E57]">
                    {isHi
                      ? 'Product badhotari ya girawat dikhane ke liye pichhle 7 dino ke item-linked sales ka data abhi ban raha hai.'
                      : 'Prior 7-day product history is still building — trend shifts are shown only when comparable prior-week sales exist.'}
                  </p>
                ) : engine.productIntelligence.increasingProducts.length === 0 &&
                  engine.productIntelligence.decreasingProducts.length === 0 ? (
                  <p className="text-xs text-[#525E57]">
                    {isHi
                      ? 'Sabhi tracked products ki bikri pichhle 7 din ke barabar sthir hai.'
                      : 'Tracked products are performing steadily within ±15% of the prior 7 days.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    {engine.productIntelligence.increasingProducts.slice(0, 2).map((p) => (
                      <div
                        key={`inc-${p.productId}`}
                        className="p-2.5 rounded-xl bg-[#DCE7DF]/60 border border-[#B7D0BE]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#202824] truncate">
                            {isHi && p.hindiName ? p.hindiName : p.name}
                          </span>
                          <span className="font-mono-num font-semibold text-[#173F35] shrink-0">
                            +{p.percentChange}%
                          </span>
                        </div>
                        <p className="text-xs text-[#434E48] font-mono-num mt-0.5">
                          {formatINR(p.previousRevenue)} → {formatINR(p.currentRevenue)}
                        </p>
                      </div>
                    ))}
                    {engine.productIntelligence.decreasingProducts.slice(0, 2).map((p) => (
                      <div
                        key={`dec-${p.productId}`}
                        className="p-2.5 rounded-xl bg-[#FFFBEB] border border-[#E5C97B]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#202824] truncate">
                            {isHi && p.hindiName ? p.hindiName : p.name}
                          </span>
                          <span className="font-mono-num font-semibold text-[#92400E] shrink-0">
                            {p.percentChange}%
                          </span>
                        </div>
                        <p className="text-xs text-[#434E48] font-mono-num mt-0.5">
                          {formatINR(p.previousRevenue)} → {formatINR(p.currentRevenue)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {report.productAnalyticsCoverage.isIncomplete && (
                <div className="mt-3 p-3 rounded-xl bg-[#F7F5EF] border border-[#E7E1D6] text-xs text-[#434E48] flex items-start gap-2">
                  <Info className="w-4 h-4 text-[#173F35] shrink-0 mt-0.5" />
                  <span>
                    {isHi
                      ? `Adhoori product coverage: ${formatINR(report.productAnalyticsCoverage.unlinkedSalesRevenue)} (${report.productAnalyticsCoverage.unlinkedSaleCount} general counter sales) bina product link ke hain aur unhe yahan andaze se nahi joda gaya.`
                      : `Incomplete product attribution: ${formatINR(report.productAnalyticsCoverage.unlinkedSalesRevenue)} across ${report.productAnalyticsCoverage.unlinkedSaleCount} unlinked/bundle counter ${report.productAnalyticsCoverage.unlinkedSaleCount === 1 ? 'sale is' : 'sales are'} excluded rather than guessed.`}
                  </span>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 4. Expense Breakdown */}
        <section className="card-luxury rounded-2xl p-5 sm:p-6 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E7E1D6]">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#202824]">
                {isHi ? 'Dukaan Kharch Breakdown' : 'Expense Breakdown'}
              </h2>
              <p className="text-xs text-[#525E57]">
                {isHi
                  ? 'Sirf operating expenses (stock khareed alag)'
                  : 'Operating expenses only (stock purchases excluded)'}
              </p>
            </div>

            <div className="inline-flex items-center p-1 bg-[#F7F5EF] border border-[#E7E1D6] rounded-xl">
              <button
                type="button"
                onClick={() => setExpensePeriod('7d')}
                className={`min-h-[44px] px-3 py-1.5 text-xs font-medium rounded-lg transition-ui cursor-pointer ${
                  expensePeriod === '7d'
                    ? 'bg-white text-[#173F35] shadow-xs border border-[#E7E1D6]'
                    : 'text-[#525E57] hover:text-[#202824]'
                }`}
              >
                {isHi ? '7 Din' : '7 Days'}
              </button>
              <button
                type="button"
                onClick={() => setExpensePeriod('today')}
                className={`min-h-[44px] px-3 py-1.5 text-xs font-medium rounded-lg transition-ui cursor-pointer ${
                  expensePeriod === 'today'
                    ? 'bg-white text-[#173F35] shadow-xs border border-[#E7E1D6]'
                    : 'text-[#525E57] hover:text-[#202824]'
                }`}
              >
                {isHi ? 'Aaj' : 'Today'}
              </button>
            </div>
          </div>

          {activeExpenseCategories.length === 0 ? (
            <div className="py-8 flex flex-col items-center justify-center text-center flex-1">
              <CheckCircle2 className="w-8 h-8 text-[#173F35]" />
              <p className="mt-2 text-sm font-medium text-[#202824]">
                {expensePeriod === '7d'
                  ? isHi
                    ? 'Pichhle 7 din mein koi operating kharch nahi'
                    : 'No operating expenses in the last 7 days'
                  : isHi
                  ? 'Aaj koi operating kharch nahi'
                  : 'No operating expenses recorded today'}
              </p>
              <p className="mt-1 text-xs text-[#525E57]">
                {isHi
                  ? `Stock khareed (${formatINR(
                      expensePeriod === '7d'
                        ? report.current7DaysSummary.inventoryPurchases
                        : report.todaySummary.inventoryPurchases
                    )}) alag track hota hai.`
                  : `Stock purchases (${formatINR(
                      expensePeriod === '7d'
                        ? report.current7DaysSummary.inventoryPurchases
                        : report.todaySummary.inventoryPurchases
                    )}) are tracked separately.`}
              </p>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between space-y-4 mt-4">
              <div className="space-y-3">
                {activeExpenseCategories.map((cat, idx) => (
                  <div key={cat.category} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-medium text-[#202824] truncate">
                          {cat.category}
                        </span>
                        {idx === 0 && (
                          <span className="text-xs font-semibold text-[#92400E] whitespace-nowrap">
                            · {isHi ? 'Sabse zyada' : 'Highest'}
                          </span>
                        )}
                        <span className="text-[#525E57] font-mono-num">({cat.count})</span>
                      </div>

                      <div className="flex items-center gap-2 font-mono-num shrink-0">
                        <span className="text-[#525E57]">{cat.sharePercent}%</span>
                        <span className="font-semibold text-[#92400E]">
                          {formatINR(cat.amount)}
                        </span>
                      </div>
                    </div>

                    <div className="h-2 w-full rounded-full bg-[#EFECE4] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#B79A62]"
                        style={{ width: `${Math.max(3, cat.sharePercent)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-[#E7E1D6] space-y-1.5 text-xs text-[#525E57]">
                <div className="flex items-center justify-between font-medium text-xs text-[#202824]">
                  <span>{isHi ? 'Kul Operating Kharch' : 'Total Operating Expenses'}</span>
                  <span className="font-mono-num font-semibold text-[#92400E]">
                    {formatINR(activeExpenseTotal)}
                  </span>
                </div>
                <p>
                  {isHi
                    ? `Stock khareed (${formatINR(
                        expensePeriod === '7d'
                          ? report.current7DaysSummary.inventoryPurchases
                          : report.todaySummary.inventoryPurchases
                      )}) aur Udhaar entries kharch mein shamil nahi hain.`
                    : `Stock purchases (${formatINR(
                        expensePeriod === '7d'
                          ? report.current7DaysSummary.inventoryPurchases
                          : report.todaySummary.inventoryPurchases
                      )}) and Udhaar entries remain separate.`}
                </p>
                {activeExpenseCategories.some((c) => c.isRefundCategory) && (
                  <p>
                    {isHi
                      ? 'Note: Customer Refunds ko operating expense outflow ke roop mein shamil kiya gaya hai.'
                      : 'Note: Customer Refunds are included in operating expenses per Bol Sakhi’s ledger model.'}
                  </p>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 5 & 6. Inventory Alerts & Actionable Data-Grounded Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* 5. Inventory Alerts */}
        <section className="card-luxury rounded-2xl p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between pb-4 border-b border-[#E7E1D6]">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#202824]">
                {isHi ? 'Inventory Stock Alerts' : 'Inventory Alerts'}
              </h2>
              <p className="text-xs text-[#525E57] font-mono-num">
                {isHi
                  ? `Kul Retail Value: ${formatINR(report.inventoryHealth.totalRetailStockValue)} · ${report.inventoryHealth.healthyCount}/${report.inventoryHealth.totalProducts} healthy`
                  : `Retail Stock Value: ${formatINR(report.inventoryHealth.totalRetailStockValue)} · ${report.inventoryHealth.healthyCount}/${report.inventoryHealth.totalProducts} healthy`}
              </p>
            </div>
            <span className="font-mono-num text-xs font-medium text-[#525E57]">
              {report.inventoryHealth.attentionItems.length} {isHi ? 'alerts' : 'flagged'}
            </span>
          </div>

          {report.inventoryHealth.attentionItems.length === 0 ? (
            <div className="py-8 flex flex-col items-center justify-center text-center flex-1">
              <CheckCircle2 className="w-8 h-8 text-[#173F35]" />
              <p className="mt-2 text-sm font-medium text-[#202824]">
                {isHi ? 'Koi bhi samaan kam ya khatam nahi hai' : 'All stock levels are healthy'}
              </p>
              <p className="mt-1 text-xs text-[#525E57]">
                {isHi
                  ? 'Dukaan ke sabhi items minimum stock se upar hain.'
                  : 'Every product in inventory is currently above its minimum threshold.'}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#EFECE4] mt-2">
              {report.inventoryHealth.attentionItems.map((item) => {
                const isOut = item.quantity <= 0;
                return (
                  <li key={item.id} className="py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <AlertTriangle
                          className={`w-4 h-4 shrink-0 ${
                            isOut ? 'text-[#B91C1C]' : 'text-[#92400E]'
                          }`}
                        />
                        <p className="text-sm font-medium text-[#202824] truncate">
                          {item.name} {item.hindiName ? `(${item.hindiName})` : ''}
                        </p>
                        {isOut && (
                          <span className="text-xs font-semibold text-[#B91C1C] whitespace-nowrap">
                            · Out of stock
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#525E57] font-mono-num">
                        Left: {item.quantity} {item.unit} · Min: {item.lowStockThreshold} {item.unit}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onQuickRestock(item.id, 10)}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F7F5EF] hover:bg-[#DCE7DF] border border-[#E7E1D6] text-xs font-medium text-[#173F35] whitespace-nowrap shrink-0 transition-ui cursor-pointer"
                    >
                      +10 {item.unit} Restock
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* 6. Actionable Data-Grounded Insights */}
        <section className="card-luxury rounded-2xl p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-4 border-b border-[#E7E1D6]">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#202824]">
                  {isHi ? 'Kaam Ki Salah (Insights)' : 'Prioritized Insights'}
                </h2>
                <p className="text-xs text-[#525E57]">
                  {isHi
                    ? 'Aapke asli transactions, stock, cost aur Khata data par aadharit'
                    : 'Ranked by priority and deduplicated across stock, credit, costs, and sales'}
                </p>
              </div>
              <span className="w-8 h-8 rounded-xl bg-[#DCE7DF] border border-[#B7D0BE] flex items-center justify-center shrink-0">
                <Lightbulb className="w-4 h-4 text-[#173F35]" />
              </span>
            </div>

            <div className="space-y-3 py-4">
              {engine.insights.map((insight) => {
                const categoryLabelMap: Record<InsightCategory, { en: string; hi: string }> = {
                  inventory: { en: 'Inventory', hi: 'Stock' },
                  credit: { en: 'Udhaar Khata', hi: 'Udhaar' },
                  sales: { en: 'Sales', hi: 'Bikri' },
                  financial: { en: 'Cash & Profit', hi: 'Hisaab' },
                  product: { en: 'Products', hi: 'Samaan' },
                  data_quality: { en: 'Data Quality', hi: 'Data Jaanch' },
                };
                const priorityLabelMap: Record<InsightPriority, { en: string; hi: string; cls: string }> = {
                  critical: { en: 'Critical', hi: 'Zaroori', cls: 'text-[#B91C1C]' },
                  high: { en: 'High', hi: 'Dhyan Dein', cls: 'text-[#92400E]' },
                  medium: { en: 'Medium', hi: 'Suchna', cls: 'text-[#173F35]' },
                  low: { en: 'Note', hi: 'Jaankari', cls: 'text-[#525E57]' },
                };

                const pMeta = priorityLabelMap[insight.priority];
                const cMeta = categoryLabelMap[insight.category];

                return (
                  <div
                    key={insight.id}
                    className={`p-3.5 rounded-xl border space-y-1.5 ${
                      insight.priority === 'critical'
                        ? 'bg-[#FEF2F2] border-[#FECACA]'
                        : insight.priority === 'high'
                        ? 'bg-[#FFFBEB] border-[#E5C97B]'
                        : 'bg-[#F7F5EF] border-[#E7E1D6]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`text-xs font-semibold ${pMeta.cls}`}>
                        {isHi ? `${pMeta.hi} · ${cMeta.hi}` : `${pMeta.en} · ${cMeta.en}`}
                      </span>
                      <span className="text-xs font-mono-num text-[#525E57]">
                        {isHi ? insight.supportingDataHi : insight.supportingDataEn}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-[#202824]">
                      {isHi ? insight.titleHi : insight.titleEn}
                    </p>
                    <p className="text-xs text-[#434E48] leading-relaxed">
                      {isHi ? insight.explanationHi : insight.explanationEn}
                    </p>
                    {insight.actionDestination && (onNavigate || onOpenQuickEntry) && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => handleInsightAction(insight.actionDestination)}
                          className="min-h-[44px] inline-flex items-center text-xs font-semibold text-[#173F35] hover:underline cursor-pointer"
                        >
                          {isHi
                            ? `${insight.actionLabelHi || 'Kholein'} →`
                            : `${insight.actionLabelEn || 'Take Action'} →`}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {engine.dataQuality.limitations.length > 0 && (
              <div className="mb-4 p-3.5 rounded-xl bg-[#F7F5EF] border border-[#E7E1D6] space-y-1.5">
                <p className="text-xs font-semibold text-[#202824]">
                  {isHi ? 'Data Coverage aur Seemaayein' : 'Data Coverage & Limitations'}
                </p>
                <ul className="space-y-1 text-xs text-[#525E57]">
                  {engine.dataQuality.limitations.map((lim) => (
                    <li key={lim.id}>
                      <strong className="text-[#202824]">
                        {isHi ? lim.labelHi : lim.labelEn}:
                      </strong>{' '}
                      {isHi ? lim.detailHi : lim.detailEn}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[#E7E1D6] flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#525E57]">
              {isHi
                ? 'Khaali dukaan se shuru karein ya demo data load karein?'
                : 'Start fresh with an empty shop or reload sample kirana data?'}
            </p>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEmptyConfirmOpen(true)}
                className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-xs font-medium text-[#B91C1C] whitespace-nowrap transition-ui cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Start Empty Shop</span>
              </button>
              <button
                type="button"
                onClick={() => setResetConfirmOpen(true)}
                className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl border border-[#E7E1D6] text-xs font-medium text-[#202824] hover:bg-[#F7F5EF] whitespace-nowrap transition-ui cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Demo Data</span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* 7. Data Backup, CSV Export & Safe Restore */}
      <section
        aria-label="Data Backup and Recovery"
        className="card-luxury rounded-2xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E7E1D6]">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#202824]">
              {isHi ? 'Data Backup aur Recovery' : 'Shop Data Backup & Export'}
            </h2>
            <p className="text-xs sm:text-sm text-[#525E57] mt-0.5">
              {isHi
                ? 'Apne phone ya computer mein poora hisaab surakshit save karein ya Excel ke liye CSV download karein.'
                : 'Save a full copy of your shop inventory, transactions, and settings to your device so you never lose records.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setRestoreError(null);
                setBackupNotice(null);
                const res = onExportBackup();
                if (res && res.ok === false) {
                  setRestoreError(res.error);
                  return;
                }
                if (res && res.ok === true) {
                  setBackupNotice(
                    `Full backup downloaded (${products.length} products, ${transactions.length} transactions).`
                  );
                }
              }}
              className="min-h-[44px] px-4 py-2 inline-flex items-center gap-2 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 shadow-xs transition-ui cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Export Backup (JSON)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setRestoreError(null);
                setBackupNotice(null);
                const res = onExportCsv();
                if (res && res.ok === false) {
                  setRestoreError(res.error);
                  return;
                }
                if (res && res.ok === true) {
                  setBackupNotice(
                    `Transaction CSV downloaded (${transactions.length} rows) for Excel or Google Sheets.`
                  );
                }
              }}
              disabled={transactions.length === 0}
              className="min-h-[44px] px-4 py-2 inline-flex items-center gap-2 rounded-xl border border-[#E7E1D6] bg-[#F7F5EF] hover:bg-[#DCE7DF] disabled:opacity-45 text-xs sm:text-sm font-medium text-[#202824] whitespace-nowrap shrink-0 transition-ui cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#173F35]" />
              <span>Export Transactions (CSV)</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-4 py-2 inline-flex items-center gap-2 rounded-xl border border-[#E7E1D6] bg-white hover:bg-[#F7F5EF] text-xs sm:text-sm font-medium text-[#202824] whitespace-nowrap shrink-0 transition-ui cursor-pointer"
            >
              <Upload className="w-4 h-4 text-[#173F35]" />
              <span>Restore Backup</span>
            </button>

            <PWAInstallButton />

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileSelected}
              aria-label="Select Bol Sakhi JSON backup file"
              className="sr-only"
            />
          </div>
        </div>

        {restoreError && (
          <div className="flex items-start gap-3 p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-left">
            <AlertCircle className="w-5 h-5 text-[#B91C1C] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-[#7F1D1D]">Could not restore backup</p>
              <p className="text-xs sm:text-sm text-[#7F1D1D] mt-0.5">{restoreError}</p>
            </div>
          </div>
        )}

        {pendingRestore && (
          <div className="p-4 sm:p-5 rounded-xl bg-[#FFFBEB] border border-[#E5C97B] space-y-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#92400E] shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-[#202824]">
                  Confirm Restore from &ldquo;{pendingRestore.fileName}&rdquo;
                </p>
                <p className="text-xs sm:text-sm text-[#78350F] mt-1">
                  This backup from{' '}
                  <strong>
                    {new Date(pendingRestore.backup.exportedAt).toLocaleString('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </strong>{' '}
                  contains{' '}
                  <strong className="font-mono-num">
                    {pendingRestore.backup.products.length} products
                  </strong>{' '}
                  and{' '}
                  <strong className="font-mono-num">
                    {pendingRestore.backup.transactions.length} transactions
                  </strong>
                  . Restoring will replace your current{' '}
                  <span className="font-mono-num">{products.length} products</span> and{' '}
                  <span className="font-mono-num">{transactions.length} transactions</span>.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="min-h-[44px] px-4 py-2 inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#E7E1D6] text-xs font-medium text-[#202824] hover:bg-[#F7F5EF] transition-ui cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                className="min-h-[44px] px-4 py-2 inline-flex items-center gap-1.5 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-xs font-medium transition-ui cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Confirm &amp; Restore</span>
              </button>
            </div>
          </div>
        )}

        {backupNotice && !restoreError && !pendingRestore && (
          <div className="flex items-start gap-3 p-3.5 rounded-xl bg-[#DCE7DF]/55 border border-[#B7D0BE]">
            <CheckCircle2 className="w-5 h-5 text-[#173F35] shrink-0 mt-0.5" />
            <p className="text-xs sm:text-sm text-[#173F35] font-medium">{backupNotice}</p>
          </div>
        )}
      </section>

      <ConfirmDialog
        isOpen={resetConfirmOpen}
        title={isHi ? 'Sample demo data wapas load karein?' : 'Reset to sample demo data?'}
        message={
          isHi
            ? `Isse aapki dukaan ke maujooda ${products.length} products, ${transactions.length} transactions aur ${creditEntryCount} Udhaar entries hatkar sample kirana data aa jayega. Zaroori records pehle Backup (JSON) se save kar lein.`
            : `This will replace your existing ${products.length} products, ${transactions.length} transactions, and ${creditEntryCount} Udhaar entries with the initial sample kirana data. Export a JSON backup first if you want to keep your shop records.`
        }
        confirmLabel={isHi ? 'Haan, Reset Karein' : 'Yes, Reset Data'}
        cancelLabel={isHi ? 'Cancel' : 'Cancel'}
        tone="warning"
        onConfirm={() => {
          setResetConfirmOpen(false);
          onResetSampleData();
          setBackupNotice(
            isHi
              ? 'Demo kirana data wapas load kar diya gaya hai.'
              : 'Sample kirana demo data has been restored.'
          );
        }}
        onCancel={() => setResetConfirmOpen(false)}
      />

      <ConfirmDialog
        isOpen={emptyConfirmOpen}
        title={isHi ? 'Khaali dukaan se naya hisaab shuru karein?' : 'Start fresh with an empty shop?'}
        message={
          isHi
            ? `Isse aapke browser mein save maujooda ${products.length} products, ${transactions.length} transactions aur ${creditEntryCount} Udhaar entries hamesha ke liye hat jayenge taaki aap apni asli dukaan ka naya hisaab shuru kar sakein. Zaroori records pehle Backup (JSON) se download kar lein.`
            : `This will permanently remove all current local records (${products.length} products, ${transactions.length} transactions, and ${creditEntryCount} Udhaar entries) so you can start your real shop from zero. Export a JSON backup first if you want to keep anything.`
        }
        confirmLabel={isHi ? 'Haan, Sab Saaf Karein' : 'Yes, Start Empty Shop'}
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          setEmptyConfirmOpen(false);
          onStartEmptyShop();
          setBackupNotice(
            isHi
              ? 'Nayi khaali dukaan shuru ho gayi hai. Sabhi sample records saaf kar diye gaye.'
              : 'Started fresh with an empty shop. All sample and previous local records were cleared.'
          );
        }}
        onCancel={() => setEmptyConfirmOpen(false)}
      />
    </div>
  );
};
