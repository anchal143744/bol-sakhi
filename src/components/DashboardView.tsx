import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  ChevronRight,
  Download,
  Info,
  Mic,
  Package,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  CommandOutcome,
  ConversationContext,
  ConversationTurn,
  CreditEntry,
  NavTab,
  Product,
  SpeechLang,
  Transaction,
} from '../types/business';
import {
  InsightActionDestination,
  InsightPriority,
  runBusinessIntelligenceEngine,
} from '../utils/businessIntelligenceEngine';
import { calculateFinancialSummary } from '../utils/financialSummary';
import { formatINR, formatTransactionDate, isSameDay } from '../utils/formatters';
import { BusinessPulseCard } from './BusinessPulseCard';
import { ConfirmDialog } from './ConfirmDialog';
import { FeedbackBanner } from './FeedbackBanner';
import { MetricTile } from './MetricTile';
import { VoiceAssistantHub } from './VoiceAssistantHub';

interface DashboardViewProps {
  transactions: Transaction[];
  products: Product[];
  creditEntryCount: number;
  creditEntries?: CreditEntry[];
  speechLang: SpeechLang;
  onSpeechLangChange: (lang: SpeechLang) => void;
  voiceReplyEnabled: boolean;
  onVoiceReplyEnabledChange: (enabled: boolean) => void;
  conversationContext: ConversationContext;
  onConversationContextChange: (context: ConversationContext) => void;
  conversationLog: ConversationTurn[];
  onAppendConversation: (
    userText: string,
    assistantText: string,
    status: ConversationTurn['status']
  ) => void;
  pendingOutcome: CommandOutcome | null;
  onPendingOutcomeChange: (outcome: CommandOutcome | null) => void;
  lastOutcome: CommandOutcome | null;
  onLastOutcomeChange: (outcome: CommandOutcome | null) => void;
  onParseCommand: (
    text: string,
    source: 'voice' | 'manual',
    context?: ConversationContext
  ) => CommandOutcome;
  onCommitOutcome: (outcome: CommandOutcome) => void;
  onUndoLast: () => void;
  canUndo: boolean;
  lastUndoLabel: string | null;
  undoFeedback?: { type: 'success' | 'error'; message: string } | null;
  onDismissUndoFeedback?: () => void;
  isDemoData: boolean;
  hasMixedDemoData: boolean;
  onResetSampleData: () => void;
  onStartEmptyShop: () => void;
  shopResetNonce: number;
  onNavigate: (tab: NavTab) => void;
  onOpenQuickEntry: () => void;
  onExportBackup?: () => { ok: true; exportedAt?: string } | { ok: false; error: string } | void;
  lastBackupAt?: string | null;
}

function getTimeGreeting(lang: SpeechLang): string {
  const hour = new Date().getHours();
  if (lang === 'hi-IN') {
    if (hour < 12) return 'सुप्रभात, दुकानदार साथी';
    if (hour < 17) return 'नमस्कार, आपका आज का हिसाब';
    return 'शुभ संध्या, आज का व्यापार';
  }
  if (hour < 12) return 'Good morning, Shopkeeper';
  if (hour < 17) return 'Good afternoon, Shopkeeper';
  return 'Good evening, Shopkeeper';
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  transactions,
  products,
  creditEntryCount,
  creditEntries = [],
  speechLang,
  onSpeechLangChange,
  voiceReplyEnabled,
  onVoiceReplyEnabledChange,
  conversationContext,
  onConversationContextChange,
  conversationLog,
  onAppendConversation,
  pendingOutcome,
  onPendingOutcomeChange,
  lastOutcome,
  onLastOutcomeChange,
  onParseCommand,
  onCommitOutcome,
  onUndoLast,
  canUndo,
  lastUndoLabel,
  undoFeedback,
  onDismissUndoFeedback,
  isDemoData,
  hasMixedDemoData,
  onResetSampleData,
  onStartEmptyShop,
  shopResetNonce,
  onNavigate,
  onOpenQuickEntry,
  onExportBackup,
  lastBackupAt,
}) => {
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [emptyConfirmOpen, setEmptyConfirmOpen] = useState(false);
  const [backupStatus, setBackupStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const isHi = speechLang === 'hi-IN';

  const handleDashboardBackupClick = () => {
    if (!onExportBackup) return;
    const res = onExportBackup();
    if (res && res.ok === false) {
      setBackupStatus({
        type: 'error',
        message: res.error,
      });
      return;
    }
    if (res && res.ok === true) {
      setBackupStatus({
        type: 'success',
        message: isHi
          ? `JSON backup download ho gaya (${products.length} products, ${transactions.length} entries).`
          : `JSON backup downloaded (${products.length} products, ${transactions.length} transactions).`,
      });
    }
  };

  const todayTransactions = useMemo(
    () => transactions.filter((t) => isSameDay(t.timestamp)),
    [transactions]
  );
  const todaySummary = useMemo(
    () => calculateFinancialSummary(todayTransactions),
    [todayTransactions]
  );
  const intelligence = useMemo(
    () => runBusinessIntelligenceEngine({ transactions, products, creditEntries }),
    [transactions, products, creditEntries]
  );

  const lowStockCount = intelligence.inventoryIntelligence.attentionItems.length;
  const recentTransactions = transactions.slice(0, 6);
  const topAlerts = intelligence.topAlerts;
  const creditSummary = intelligence.creditIntelligence;

  const handleInsightAction = (destination?: InsightActionDestination) => {
    if (!destination) return;
    if (destination === 'quick_entry') {
      onOpenQuickEntry();
    } else {
      onNavigate(destination);
    }
  };

  const todayLabel = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  return (
    <div className="space-y-6">
      {/* 1. Welcome Header */}
      <section
        aria-label="Welcome Overview"
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-3"
      >
        <div>
          <p className="text-xs font-semibold text-[#7A5E2B] tracking-wide uppercase">
            {todayLabel} · Your business. Your language. Your Sakhi.
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-[28px] font-semibold text-[#202824] tracking-tight">
            {getTimeGreeting(speechLang)}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#525E57]">
            <span className="font-mono-num font-medium text-[#202824]">{products.length}</span>{' '}
            products tracked ·{' '}
            <span className="font-mono-num font-medium text-[#202824]">
              {todaySummary.transactionCount}
            </span>{' '}
            entries today ·{' '}
            <span className="font-mono-num font-medium text-[#202824]">{creditEntryCount}</span>{' '}
            Khata records
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenQuickEntry}
            className="min-h-[44px] px-4 py-2 inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-[#F7F5EF] border border-[#E7E1D6] text-xs sm:text-sm font-medium text-[#202824] shadow-2xs transition-ui whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[#173F35]" />
            <span>Manual Entry</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('insights')}
            className="min-h-[44px] px-4 py-2 inline-flex items-center gap-1.5 rounded-xl bg-[#DCE7DF]/65 hover:bg-[#DCE7DF] border border-[#B7D0BE] text-xs sm:text-sm font-semibold text-[#173F35] transition-ui whitespace-nowrap cursor-pointer"
          >
            <BarChart3 className="w-4 h-4" />
            <span>Insights</span>
          </button>
        </div>
      </section>

      {/* Honest Demo / Mixed / Empty Shop Clarity Strip */}
      {hasMixedDemoData ? (
        <FeedbackBanner
          tone="warning"
          role="status"
          message={
            <span>
              <strong>Sample + Real Data Mixed</strong> · Sample kirana demo items or entries are
              still mixed with your new records. Clear sample data when ready for your real shop.
            </span>
          }
          actions={
            <>
              <button
                type="button"
                onClick={() => setEmptyConfirmOpen(true)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-ui cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Start Empty Shop</span>
              </button>
              <button
                type="button"
                onClick={() => setResetConfirmOpen(true)}
                className="min-h-[44px] px-3 py-2 inline-flex items-center gap-1 text-xs font-medium text-[#7C2D12] hover:underline whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Demo</span>
              </button>
            </>
          }
        />
      ) : isDemoData ? (
        <FeedbackBanner
          tone="neutral"
          role="status"
          message={
            <span>
              <strong>Sample Shop Data</strong> · Preloaded kirana demo entries for previewing. Start
              with a clean empty shop when ready for real records.
            </span>
          }
          actions={
            <>
              <button
                type="button"
                onClick={() => setEmptyConfirmOpen(true)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-ui cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Start Empty Shop</span>
              </button>
              <button
                type="button"
                onClick={() => setResetConfirmOpen(true)}
                className="min-h-[44px] px-3 py-2 inline-flex items-center gap-1 text-xs font-medium text-[#173F35] hover:underline whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Demo</span>
              </button>
            </>
          }
        />
      ) : products.length === 0 && transactions.length === 0 && creditEntryCount === 0 ? (
        <FeedbackBanner
          tone="success"
          role="status"
          message={
            <span>
              <strong>Empty Shop Ready</strong> · Add your own products in Inventory or record your
              first sale below.
            </span>
          }
          actions={
            <button
              type="button"
              onClick={() => setResetConfirmOpen(true)}
              className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#B7D0BE] text-xs font-medium text-[#173F35] hover:bg-[#DCE7DF]/60 whitespace-nowrap transition-ui cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Load Sample Demo</span>
            </button>
          }
        />
      ) : null}

      {/* Device-Only Data Notice & Quick Backup Shortcut */}
      <section
        aria-label="Local Storage and Backup Notice"
        className="card-luxury rounded-2xl px-4 py-3.5 sm:px-5 space-y-2.5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#DCE7DF] text-[#173F35] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="text-xs sm:text-sm text-[#434E48] leading-snug">
              <p className="font-semibold text-[#202824]">
                Your business data is stored on this device.
              </p>
              <p className="text-xs text-[#525E57] mt-0.5">
                {isHi
                  ? 'कोई ऑटोमैटिक क्लाउड सिंक नहीं है — ब्राउज़र डेटा साफ़ होने से पहले JSON बैकअप डाउनलोड करें।'
                  : 'There is no automatic cloud sync — download a JSON backup regularly to avoid losing records.'}
                {lastBackupAt && (
                  <span className="ml-1.5 font-mono-num text-[#173F35] font-medium">
                    · Last backup:{' '}
                    {new Date(lastBackupAt).toLocaleTimeString('en-IN', {
                      hour: 'numeric',
                      minute: '2-digit',
                      hour12: true,
                    })}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onExportBackup && (
              <button
                type="button"
                onClick={handleDashboardBackupClick}
                className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-xs font-medium whitespace-nowrap transition-ui cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Backup Data (JSON)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('insights')}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#E7E1D6] bg-[#F7F5EF] hover:bg-[#DCE7DF]/50 text-xs font-medium text-[#173F35] whitespace-nowrap transition-ui cursor-pointer"
            >
              Restore / CSV
            </button>
          </div>
        </div>

        {backupStatus && (
          <div
            role={backupStatus.type === 'error' ? 'alert' : 'status'}
            className={`text-xs px-3.5 py-2 rounded-xl border ${
              backupStatus.type === 'error'
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#7F1D1D]'
                : 'bg-[#DCE7DF]/55 border-[#B7D0BE] text-[#173F35]'
            }`}
          >
            {backupStatus.message}
          </div>
        )}
      </section>

      {/* 2. Prominent Voice Assistant Entry Point */}
      <VoiceAssistantHub
        speechLang={speechLang}
        onSpeechLangChange={onSpeechLangChange}
        voiceReplyEnabled={voiceReplyEnabled}
        onVoiceReplyEnabledChange={onVoiceReplyEnabledChange}
        conversationContext={conversationContext}
        onConversationContextChange={onConversationContextChange}
        conversationLog={conversationLog}
        onAppendConversation={onAppendConversation}
        pendingOutcome={pendingOutcome}
        onPendingOutcomeChange={onPendingOutcomeChange}
        lastOutcome={lastOutcome}
        onLastOutcomeChange={onLastOutcomeChange}
        onParseCommand={onParseCommand}
        onCommitOutcome={onCommitOutcome}
        onUndoLast={onUndoLast}
        canUndo={canUndo}
        lastUndoLabel={lastUndoLabel}
        undoFeedback={undoFeedback}
        onDismissUndoFeedback={onDismissUndoFeedback}
        shopResetNonce={shopResetNonce}
      />

      {/* 3. Financial Overview (4 Key Business Metrics) */}
      <section aria-label="Financial Overview" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base sm:text-lg font-semibold text-[#202824]">
            Today&apos;s Financial Overview
          </h2>
          <span className="text-xs text-[#525E57]">Stock purchases kept separate from expenses</span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
          <MetricTile
            label="Today's Sales"
            value={formatINR(todaySummary.salesRevenue)}
            icon={ArrowDownLeft}
            tone="positive"
            featured
            subtext={
              <span className="font-mono-num">
                {todaySummary.saleCount} {todaySummary.saleCount === 1 ? 'sale' : 'sales'} logged
                today
              </span>
            }
          />

          <MetricTile
            label="Other Expenses"
            value={formatINR(todaySummary.operatingExpenses)}
            icon={ArrowUpRight}
            tone="warning"
            subtext={
              <span>
                Stock bought:{' '}
                <span className="font-mono-num font-medium text-[#202824]">
                  {formatINR(todaySummary.inventoryPurchases)}
                </span>
              </span>
            }
          />

          <MetricTile
            label={
              todaySummary.coverageStatus === 'partial'
                ? "Today's Profit (Partial)"
                : "Today's Profit"
            }
            value={
              todaySummary.coverageStatus !== 'none' &&
              todaySummary.netOperatingProfit !== null
                ? formatINR(todaySummary.netOperatingProfit)
                : 'Unavailable'
            }
            icon={TrendingUp}
            featured
            tone={
              todaySummary.coverageStatus === 'none' || todaySummary.netOperatingProfit === null
                ? 'neutral'
                : todaySummary.netOperatingProfit >= 0
                ? 'forest'
                : 'danger'
            }
            subtext={
              todaySummary.coverageStatus !== 'none' && todaySummary.grossProfit !== null ? (
                <span>
                  Gross:{' '}
                  <span className="font-mono-num font-medium text-[#202824]">
                    {formatINR(todaySummary.grossProfit)}
                  </span>{' '}
                  · COGS: <span className="font-mono-num">{formatINR(todaySummary.eligibleCogs)}</span>
                </span>
              ) : (
                <span>
                  Cash flow:{' '}
                  <span
                    className={`font-mono-num font-medium ${
                      todaySummary.netCashFlow >= 0 ? 'text-[#173F35]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {formatINR(todaySummary.netCashFlow)}
                  </span>
                </span>
              )
            }
            footnote={
              todaySummary.coverageStatus === 'partial' ? (
                <span className="text-[#92400E] font-medium">
                  Partial ({todaySummary.coveragePercent}% ·{' '}
                  {formatINR(todaySummary.coveredSalesRevenue)}/
                  {formatINR(todaySummary.salesRevenue)} sales)
                </span>
              ) : todaySummary.coverageStatus === 'full' ? (
                <span>
                  100% cost coverage · Cash flow {formatINR(todaySummary.netCashFlow)}
                </span>
              ) : (
                'Tap to add Buying Price in Inventory'
              )
            }
            onClick={todaySummary.coverageStatus === 'none' ? () => onNavigate('inventory') : undefined}
          />

          <MetricTile
            label="Inventory Catalog"
            value={String(products.length)}
            icon={Package}
            tone={lowStockCount > 0 ? 'danger' : 'forest'}
            subtext={
              <span className={lowStockCount > 0 ? 'font-medium text-[#B91C1C]' : 'text-[#525E57]'}>
                {lowStockCount > 0
                  ? `${lowStockCount} ${lowStockCount === 1 ? 'item needs' : 'items need'} restocking`
                  : 'All stock levels healthy'}
              </span>
            }
            footnote={
              <span className="font-mono-num">
                Retail value: {formatINR(intelligence.inventoryIntelligence.totalRetailStockValue)}
              </span>
            }
            onClick={() => onNavigate('inventory')}
          />
        </div>
      </section>

      {/* 4. Business Overview: Business Pulse + Smart Actionable Alerts & Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7">
          <BusinessPulseCard
            intelligence={intelligence}
            speechLang={speechLang}
            onOpenInsights={() => onNavigate('insights')}
            onInsightAction={handleInsightAction}
          />
        </div>

        <div className="lg:col-span-5 space-y-6">
          {/* Smart Actionable Alerts */}
          <section
            aria-label="Smart Actionable Alerts"
            className="card-luxury rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E7E1D6]">
              <div>
                <h2 className="font-display text-base font-semibold text-[#202824]">
                  {isHi ? 'Smart Shop Alerts' : 'Smart Shop Alerts'}
                </h2>
                <p className="text-xs text-[#525E57]">
                  {isHi
                    ? 'Stock, bikri, munafa aur Khata ke aadhar par zaroori suchna'
                    : 'Prioritized signals from your stock, sales, costs, and Khata'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('insights')}
                className="min-h-[44px] px-3 rounded-xl text-xs font-semibold text-[#173F35] hover:bg-[#DCE7DF]/50 whitespace-nowrap transition-ui cursor-pointer"
              >
                {isHi ? 'Sab Dekhein' : 'See all'}
              </button>
            </div>

            <ul className="divide-y divide-[#E7E1D6]">
              {topAlerts.map((alert) => {
                const priorityStyles: Record<
                  InsightPriority,
                  { Icon: typeof AlertCircle; color: string; labelEn: string; labelHi: string }
                > = {
                  critical: {
                    Icon: AlertCircle,
                    color: 'text-[#B91C1C]',
                    labelEn: 'Critical',
                    labelHi: 'Zaroori',
                  },
                  high: {
                    Icon: AlertTriangle,
                    color: 'text-[#92400E]',
                    labelEn: 'High',
                    labelHi: 'Dhyan Dein',
                  },
                  medium: {
                    Icon: Info,
                    color: 'text-[#173F35]',
                    labelEn: 'Medium',
                    labelHi: 'Suchna',
                  },
                  low: {
                    Icon: Info,
                    color: 'text-[#525E57]',
                    labelEn: 'Note',
                    labelHi: 'Jaankari',
                  },
                };

                const { Icon: AlertIcon, color, labelEn, labelHi } = priorityStyles[alert.priority];

                return (
                  <li key={alert.id} className="py-3 first:pt-0 last:pb-0 flex items-start gap-2.5">
                    <AlertIcon
                      className={`w-4 h-4 shrink-0 mt-0.5 ${color}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-xs sm:text-sm font-semibold text-[#202824]">
                          {isHi ? alert.titleHi : alert.titleEn}
                        </p>
                        <span className={`text-xs font-semibold whitespace-nowrap ${color}`}>
                          {isHi ? labelHi : labelEn}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#434E48] leading-relaxed">
                        {isHi ? alert.explanationHi : alert.explanationEn}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-mono-num text-[#525E57]">
                          {isHi ? alert.supportingDataHi : alert.supportingDataEn}
                        </span>
                        {alert.actionDestination && (
                          <button
                            type="button"
                            onClick={() => handleInsightAction(alert.actionDestination)}
                            className="min-h-[44px] px-2.5 -mr-2 rounded-lg text-xs font-semibold text-[#173F35] hover:bg-[#DCE7DF]/50 whitespace-nowrap transition-ui cursor-pointer"
                          >
                            {isHi
                              ? alert.actionLabelHi || 'Kholein'
                              : alert.actionLabelEn || 'Open'}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {creditSummary.pendingCount > 0 &&
              topAlerts.every((alert) => alert.category !== 'credit') && (
                <div className="pt-3 border-t border-[#E7E1D6] flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#525E57] font-mono-num">
                    Khata: {creditSummary.pendingCount} pending ({formatINR(creditSummary.pendingReceivable)} Lena)
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('sales')}
                    className="min-h-[44px] px-2.5 rounded-lg font-semibold text-[#173F35] hover:bg-[#DCE7DF]/50 whitespace-nowrap transition-ui cursor-pointer"
                  >
                    {isHi ? 'Khata Kholein' : 'Open Khata'}
                  </button>
                </div>
              )}
          </section>

          {/* Quick Actions */}
          <section
            aria-label="Quick Actions"
            className="card-luxury rounded-2xl p-5 space-y-3"
          >
            <h2 className="font-display text-base font-semibold text-[#202824]">Quick Actions</h2>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={onOpenQuickEntry}
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-ui cursor-pointer"
              >
                <Plus className="w-4 h-4 text-[#DCE7DF] shrink-0" />
                <span>Log Sale / Expense</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('sales')}
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-[#F7F5EF] hover:bg-[#DCE7DF]/55 border border-[#E7E1D6] text-[#202824] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-ui cursor-pointer"
              >
                <BookOpen className="w-4 h-4 text-[#173F35] shrink-0" />
                <span>Udhaar Khata</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-[#F7F5EF] hover:bg-[#DCE7DF]/55 border border-[#E7E1D6] text-[#202824] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-ui cursor-pointer"
              >
                <Package className="w-4 h-4 text-[#173F35] shrink-0" />
                <span>Update Stock</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('insights')}
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-[#F7F5EF] hover:bg-[#DCE7DF]/55 border border-[#E7E1D6] text-[#202824] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-ui cursor-pointer"
              >
                <BarChart3 className="w-4 h-4 text-[#173F35] shrink-0" />
                <span>7-Day Report</span>
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* 5. Recent Activity Section */}
      <section aria-label="Recent Activity" className="card-luxury rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[#E7E1D6]">
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold text-[#202824]">
              Recent Activity
            </h2>
            <p className="text-xs text-[#525E57]">
              Latest sales, stock purchases, and shop expenses
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenQuickEntry}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#E7E1D6] text-xs font-medium text-[#202824] hover:bg-[#F7F5EF] whitespace-nowrap shrink-0 transition-ui cursor-pointer"
            >
              + Add Entry
            </button>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1 rounded-xl text-xs font-semibold text-[#173F35] hover:bg-[#DCE7DF]/55 whitespace-nowrap shrink-0 transition-ui cursor-pointer"
            >
              <span>View All</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {recentTransactions.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-[#202824]">No transactions recorded yet.</p>
            <p className="text-xs text-[#525E57] mt-1">
              Use Ask Bol Sakhi above or add your first sale manually.
            </p>
            <button
              type="button"
              onClick={onOpenQuickEntry}
              className="mt-4 min-h-[44px] px-4 py-2 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-sm font-medium transition-ui cursor-pointer"
            >
              Log First Sale
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-[#E7E1D6]">
            {recentTransactions.map((tx) => {
              const isSale = tx.type === 'sale';
              return (
                <li
                  key={tx.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[#F7F5EF]/60 transition-ui"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#202824] truncate">{tx.description}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#525E57]">
                      <span>{tx.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">{formatTransactionDate(tx.timestamp)}</span>
                      {tx.source === 'voice' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-[#173F35] font-medium">
                            <Mic className="w-3 h-3" aria-hidden="true" />
                            Voice
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p
                      className={`font-mono-num text-sm sm:text-base font-semibold ${
                        isSale ? 'text-[#173F35]' : 'text-[#92400E]'
                      }`}
                    >
                      {isSale ? `+${formatINR(tx.amount)}` : `-${formatINR(tx.amount)}`}
                    </p>
                    <p className="text-xs text-[#525E57]">
                      {tx.type === 'sale' ? 'Sale' : tx.type === 'purchase' ? 'Stock' : 'Expense'}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ConfirmDialog
        isOpen={resetConfirmOpen}
        title="Reset to sample demo data?"
        message="This will replace all current shop products, transactions, and Udhaar entries with the initial sample kirana data. Export a JSON backup first if you want to keep your current records."
        confirmLabel="Yes, Reset Data"
        cancelLabel="Cancel"
        tone="warning"
        onConfirm={() => {
          setResetConfirmOpen(false);
          onResetSampleData();
        }}
        onCancel={() => setResetConfirmOpen(false)}
      />

      <ConfirmDialog
        isOpen={emptyConfirmOpen}
        title="Start fresh with an empty shop?"
        message={`This will permanently remove all current local business records (${products.length} products, ${transactions.length} transactions, and ${creditEntryCount} Udhaar Khata entries) and clear assistant context so you can run a clean shop. Export a JSON backup in Insights first if you want to keep anything.`}
        confirmLabel="Yes, Start Empty Shop"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          setEmptyConfirmOpen(false);
          onStartEmptyShop();
        }}
        onCancel={() => setEmptyConfirmOpen(false)}
      />
    </div>
  );
};
