import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Lightbulb,
  Minus,
  TrendingUp,
} from 'lucide-react';
import { SpeechLang } from '../types/business';
import {
  BusinessIntelligenceEngineResult,
  BusinessPulseStatus,
  InsightActionDestination,
} from '../utils/businessIntelligenceEngine';
import { formatINR } from '../utils/formatters';

interface BusinessPulseCardProps {
  intelligence: BusinessIntelligenceEngineResult;
  speechLang?: SpeechLang;
  onOpenInsights: () => void;
  onInsightAction?: (destination: InsightActionDestination) => void;
  /** Extensible slot for additional Business Pulse analytics modules */
  extensibleSlot?: React.ReactNode;
}

const PULSE_STATUS_BADGE: Record<BusinessPulseStatus, string> = {
  learning: 'bg-[#F0EDE4] text-[#434E48] border-[#E7E1D6]',
  attention_needed: 'bg-[#FFFBEB] text-[#92400E] border-[#E5C97B]',
  growing: 'bg-[#DCE7DF] text-[#173F35] border-[#B7D0BE]',
  steady: 'bg-[#DCE7DF]/70 text-[#173F35] border-[#B7D0BE]',
};

export const BusinessPulseCard: React.FC<BusinessPulseCardProps> = ({
  intelligence,
  speechLang = 'en-IN',
  onOpenInsights,
  onInsightAction,
  extensibleSlot,
}) => {
  const isHi = speechLang === 'hi-IN';
  const { report, pulse, salesPerformance, financialIntelligence } = intelligence;
  const weekSummary = financialIntelligence.last7Days;
  const weekComparison = salesPerformance.weekVsPriorWeek;
  const dayComparison = salesPerformance.todayVsYesterday;

  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);

  const maxDayValue = Math.max(
    ...report.dailySeries.map((d) => Math.max(d.summary.salesRevenue, d.summary.totalCashOutflow)),
    100
  );

  const hasAny7DayActivity = report.dailySeries.some((d) => d.summary.transactionCount > 0);
  const topRec = pulse.primaryRecommendation;
  const selectedDay =
    report.dailySeries.find((d) => d.dateKey === selectedDateKey) ?? null;

  const handleAction = (destination?: InsightActionDestination) => {
    if (!destination) return;
    if (onInsightAction) {
      onInsightAction(destination);
    } else if (destination === 'insights') {
      onOpenInsights();
    }
  };

  return (
    <section
      aria-label="Business Pulse"
      className="card-luxury rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#E7E1D6]">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-[#DCE7DF] text-[#173F35] flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" aria-hidden="true" />
            </span>
            <h2 className="font-display text-base sm:text-lg font-semibold text-[#202824]">
              Business Pulse
            </h2>
            <span
              className={`px-2.5 py-0.5 rounded-full border text-xs font-semibold ${PULSE_STATUS_BADGE[pulse.status]}`}
            >
              {isHi ? pulse.statusLabelHi : pulse.statusLabelEn}
            </span>
          </div>
          <p className="text-sm font-medium text-[#202824] mt-2">
            {isHi ? pulse.headlineHi : pulse.headlineEn}
          </p>
          <p className="text-xs text-[#525E57] mt-0.5 leading-relaxed">
            {isHi ? pulse.observationHi : pulse.observationEn}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenInsights}
          className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1 rounded-xl border border-[#E7E1D6] bg-[#F7F5EF] hover:bg-[#DCE7DF]/50 text-xs font-semibold text-[#173F35] transition-ui whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>{isHi ? 'Poora Analytics' : 'Full Analytics'}</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Real 7-Day Key Figures (Hairline-divided strip) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#E7E1D6]">
        <div className="pb-3 sm:pb-0 sm:pr-4">
          <p className="text-xs font-medium text-[#525E57]">
            {isHi ? '7-Din Bikri' : '7-Day Sales'}
          </p>
          <p className="mt-1 font-mono-num text-xl sm:text-2xl font-semibold text-[#173F35]">
            {formatINR(weekSummary.salesRevenue)}
          </p>
          <p className="mt-0.5 text-xs text-[#525E57] font-mono-num">
            {weekSummary.saleCount} {weekSummary.saleCount === 1 ? 'sale' : 'sales'} logged
          </p>
        </div>

        <div className="py-3 sm:py-0 sm:px-4">
          <p className="text-xs font-medium text-[#525E57]">
            {isHi ? '7-Din Net Cash' : '7-Day Net Cash'}
          </p>
          <p
            className={`mt-1 font-mono-num text-xl sm:text-2xl font-semibold ${
              weekSummary.netCashFlow >= 0 ? 'text-[#173F35]' : 'text-[#B91C1C]'
            }`}
          >
            {formatINR(weekSummary.netCashFlow)}
          </p>
          <p className="mt-0.5 text-xs text-[#525E57] font-mono-num">
            Outflow: {formatINR(weekSummary.totalCashOutflow)}
          </p>
        </div>

        <div className="pt-3 sm:pt-0 sm:pl-4">
          <p className="text-xs font-medium text-[#525E57]">
            {isHi ? '7-Din Munafa Coverage' : '7-Day Profit Coverage'}
          </p>
          <p className="mt-1 font-mono-num text-xl sm:text-2xl font-semibold text-[#202824]">
            {weekSummary.salesRevenue > 0 ? `${weekSummary.coveragePercent}%` : '—'}
          </p>
          <p className="mt-0.5 text-xs text-[#525E57] font-mono-num">
            {weekSummary.coverageStatus === 'full' && weekSummary.netOperatingProfit !== null
              ? `Net: ${formatINR(weekSummary.netOperatingProfit)}`
              : weekSummary.coverageStatus === 'partial' && weekSummary.netOperatingProfit !== null
              ? `Partial net: ${formatINR(weekSummary.netOperatingProfit)}`
              : `${report.inventoryHealth.productsWithCostCount}/${report.inventoryHealth.totalProducts} items priced`}
          </p>
        </div>
      </div>

      {/* 7-Day Daily Pulse Bar Visualization (Strictly grounded in stored dailySeries) */}
      <div className="pt-4 border-t border-[#E7E1D6]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <span className="text-xs font-semibold text-[#202824]">
            {isHi ? 'Pichhle 7 Din Ki Raftar' : 'Last 7 Days Activity'}
          </span>
          <div className="flex items-center gap-3.5 text-xs text-[#525E57]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#173F35]" aria-hidden="true" />
              {isHi ? 'Bikri' : 'Sales'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#B79A62]" aria-hidden="true" />
              {isHi ? 'Kharch' : 'Outflow'}
            </span>
          </div>
        </div>

        {!hasAny7DayActivity ? (
          <div className="py-5 px-4 rounded-xl bg-[#F7F5EF] border border-[#E7E1D6] text-center">
            <p className="text-xs sm:text-sm font-medium text-[#202824]">
              {isHi
                ? 'Jaise hi aap bikri aur kharch darj karenge, yahan 7-din ka asli graph dikhega.'
                : 'Your 7-day business pulse will appear here as you record sales and expenses.'}
            </p>
            <p className="text-xs text-[#525E57] mt-1">
              {isHi
                ? 'Bina asli entries ke koi andaza ya nakli trend nahi dikhaya jata.'
                : 'Bol Sakhi only plots verified local transactions — never estimated figures.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div
              className="grid grid-cols-7 gap-1 sm:gap-2 items-end h-32 pt-2 px-1 rounded-xl bg-[#F7F5EF]/60 border border-[#E7E1D6]/70"
              role="group"
              aria-label="7-day daily sales and outflow bar chart. Select a day to inspect figures."
            >
              {report.dailySeries.map((day) => {
                const salesHeight =
                  day.summary.salesRevenue > 0
                    ? Math.max(10, Math.round((day.summary.salesRevenue / maxDayValue) * 100))
                    : 4;
                const outHeight =
                  day.summary.totalCashOutflow > 0
                    ? Math.max(10, Math.round((day.summary.totalCashOutflow / maxDayValue) * 100))
                    : 0;
                const isSelected = selectedDateKey === day.dateKey;

                return (
                  <button
                    key={day.dateKey}
                    type="button"
                    onClick={() =>
                      setSelectedDateKey((prev) => (prev === day.dateKey ? null : day.dateKey))
                    }
                    aria-pressed={isSelected}
                    aria-label={`${day.fullDateLabel}: Sales ${formatINR(
                      day.summary.salesRevenue
                    )}, Outflow ${formatINR(day.summary.totalCashOutflow)}`}
                    title={`${day.fullDateLabel} · Sales ${formatINR(
                      day.summary.salesRevenue
                    )} · Outflow ${formatINR(day.summary.totalCashOutflow)}`}
                    className={`flex flex-col items-center gap-1.5 h-full py-1.5 rounded-lg transition-ui cursor-pointer ${
                      isSelected ? 'bg-[#DCE7DF]/70 ring-1 ring-[#173F35]/30' : 'hover:bg-white/70'
                    }`}
                  >
                    <div className="w-full flex-1 flex items-end justify-center gap-1 px-0.5">
                      <div
                        className={`w-2.5 sm:w-3.5 rounded-t-sm transition-ui ${
                          day.summary.salesRevenue > 0 ? 'bg-[#173F35]' : 'bg-[#E7E1D6]'
                        }`}
                        style={{ height: `${salesHeight}%` }}
                      />
                      {outHeight > 0 && (
                        <div
                          className="w-2.5 sm:w-3.5 rounded-t-sm bg-[#B79A62] transition-ui"
                          style={{ height: `${outHeight}%` }}
                        />
                      )}
                    </div>
                    <span
                      className={`text-xs whitespace-nowrap ${
                        day.isToday
                          ? 'font-semibold text-[#173F35]'
                          : isSelected
                          ? 'font-semibold text-[#202824]'
                          : 'text-[#525E57]'
                      }`}
                    >
                      {day.isToday ? (isHi ? 'Aaj' : 'Today') : day.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedDay ? (
              <div className="px-3.5 py-2.5 rounded-xl bg-[#F7F5EF] border border-[#E7E1D6] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#202824]">{selectedDay.fullDateLabel}</span>
                <div className="flex flex-wrap items-center gap-3 font-mono-num">
                  <span className="text-[#173F35] font-semibold">
                    Sales: {formatINR(selectedDay.summary.salesRevenue)}
                  </span>
                  <span className="text-[#7A5E2B] font-semibold">
                    Outflow: {formatINR(selectedDay.summary.totalCashOutflow)}
                  </span>
                  <span className="text-[#525E57]">
                    {selectedDay.summary.transactionCount} entries
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#525E57]">
                {isHi
                  ? 'Kisi bhi din par tap karke us din ki bikri aur kharch dekhein.'
                  : 'Tap any day bar above to inspect daily sales and outflow totals.'}
              </p>
            )}

            <ul className="sr-only">
              {report.dailySeries.map((day) => (
                <li key={`sr-${day.dateKey}`}>
                  {day.fullDateLabel}: Sales {formatINR(day.summary.salesRevenue)}, Outflow{' '}
                  {formatINR(day.summary.totalCashOutflow)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Primary Actionable Insight Highlight */}
      {topRec && (
        <div
          className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            topRec.priority === 'critical'
              ? 'bg-[#FEF2F2] border-[#FECACA]'
              : topRec.priority === 'high'
              ? 'bg-[#FFFBEB] border-[#E5C97B]'
              : 'bg-[#F7F5EF] border-[#E7E1D6]'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {topRec.priority === 'critical' ? (
              <AlertCircle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" aria-hidden="true" />
            ) : topRec.priority === 'high' ? (
              <AlertTriangle className="w-4 h-4 text-[#92400E] shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <Lightbulb className="w-4 h-4 text-[#173F35] shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-[#202824]">
                {isHi ? topRec.titleHi : topRec.titleEn}
              </p>
              <p className="text-xs text-[#434E48] mt-0.5 leading-relaxed">
                {isHi ? topRec.explanationHi : topRec.explanationEn}
              </p>
            </div>
          </div>

          {topRec.actionDestination && (
            <button
              type="button"
              onClick={() => handleAction(topRec.actionDestination)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-[#DCE7DF]/45 border border-[#E7E1D6] text-xs font-semibold text-[#173F35] whitespace-nowrap shrink-0 transition-ui cursor-pointer"
            >
              {isHi
                ? topRec.actionLabelHi || 'Dekhein'
                : topRec.actionLabelEn || 'Open'}
            </button>
          )}
        </div>
      )}

      {/* Period Comparison Strip + Extensible Slot */}
      <div className="pt-3 border-t border-[#E7E1D6] flex flex-wrap items-center justify-between gap-2 text-xs text-[#525E57]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1">
            {dayComparison.direction === 'up' ? (
              <ArrowUpRight className="w-3.5 h-3.5 text-[#173F35]" aria-hidden="true" />
            ) : dayComparison.direction === 'down' ? (
              <ArrowDownRight className="w-3.5 h-3.5 text-[#92400E]" aria-hidden="true" />
            ) : (
              <Minus className="w-3.5 h-3.5 text-[#525E57]" aria-hidden="true" />
            )}
            <span>
              Today vs Yesterday:{' '}
              <strong className="font-mono-num text-[#202824]">
                {dayComparison.hasPreviousData && dayComparison.percentChange !== null
                  ? `${dayComparison.percentChange > 0 ? '+' : ''}${dayComparison.percentChange}%`
                  : formatINR(dayComparison.currentSales)}
              </strong>
            </span>
          </span>

          <span className="text-[#B79A62]" aria-hidden="true">
            ·
          </span>

          <span>
            Prior 7d comparison:{' '}
            <strong className="font-mono-num text-[#202824]">
              {weekComparison.hasPreviousData && weekComparison.percentChange !== null
                ? `${weekComparison.percentChange > 0 ? '+' : ''}${weekComparison.percentChange}%`
                : isHi
                ? 'Data ban raha hai'
                : 'Building baseline'}
            </strong>
          </span>
        </div>

        {extensibleSlot}
      </div>
    </section>
  );
};
