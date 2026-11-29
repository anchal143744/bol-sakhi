import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Download,
  Mic,
  Package,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  CreditDirection,
  CreditEntry,
  Transaction,
  TransactionType,
} from '../types/business';
import { calculateFinancialSummary } from '../utils/financialSummary';
import { formatINR, formatTransactionDate, isSameDay } from '../utils/formatters';
import { ConfirmDialog } from './ConfirmDialog';
import { FeedbackBanner } from './FeedbackBanner';
import { MetricTile } from './MetricTile';

interface SalesViewProps {
  transactions: Transaction[];
  creditEntries: CreditEntry[];
  onDeleteTransaction: (id: string) => void;
  onOpenQuickEntry: () => void;
  onExportCsv: () => void;
  onAddCreditEntry: (payload: {
    partyName: string;
    amount: number;
    direction: CreditDirection;
    note: string;
  }) => { ok: true; entry: CreditEntry } | { ok: false; error: string };
  onMarkCreditPaid: (
    creditId: string,
    settlementMode: 'none' | 'sale' | 'purchase' | 'expense'
  ) => void;
  deletedTxUndoLabel?: string | null;
  onUndoDeletedTx?: () => void;
  undoFeedback?: { type: 'success' | 'error'; message: string } | null;
  onDismissUndoFeedback?: () => void;
}

type TypeFilter = 'all' | TransactionType;
type DateFilter = 'today' | 'all';

export const SalesView: React.FC<SalesViewProps> = ({
  transactions,
  creditEntries,
  onDeleteTransaction,
  onOpenQuickEntry,
  onExportCsv,
  onAddCreditEntry,
  onMarkCreditPaid,
  deletedTxUndoLabel,
  onUndoDeletedTx,
  undoFeedback,
  onDismissUndoFeedback,
}) => {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [creditModalOpen, setCreditModalOpen] = useState<boolean>(false);
  const [creditParty, setCreditParty] = useState<string>('');
  const [creditAmount, setCreditAmount] = useState<string>('');
  const [creditDirection, setCreditDirection] = useState<CreditDirection>('owed_to_shop');
  const [creditNote, setCreditNote] = useState<string>('');
  const [creditError, setCreditError] = useState<string | null>(null);
  const [pendingSettleEntry, setPendingSettleEntry] = useState<CreditEntry | null>(null);
  const [txPendingDelete, setTxPendingDelete] = useState<Transaction | null>(null);

  useEffect(() => {
    if (!creditModalOpen && !pendingSettleEntry) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (pendingSettleEntry) setPendingSettleEntry(null);
        else if (creditModalOpen) setCreditModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [creditModalOpen, pendingSettleEntry]);

  const creditSummary = useMemo(() => {
    let pendingReceivable = 0;
    let pendingPayable = 0;
    let paidCount = 0;
    for (const c of creditEntries) {
      if (c.status === 'pending') {
        if (c.direction === 'owed_to_shop') pendingReceivable += c.amount;
        else pendingPayable += c.amount;
      } else {
        paidCount += 1;
      }
    }
    return {
      pendingReceivable: Number(pendingReceivable.toFixed(2)),
      pendingPayable: Number(pendingPayable.toFixed(2)),
      paidCount,
    };
  }, [creditEntries]);

  const handleManualCreditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(creditAmount);
    if (!creditParty.trim()) {
      setCreditError('Please enter customer or supplier name.');
      return;
    }
    if (Number.isNaN(parsed) || parsed <= 0) {
      setCreditError('Please enter an Udhaar amount greater than ₹0.');
      return;
    }
    const res = onAddCreditEntry({
      partyName: creditParty.trim(),
      amount: parsed,
      direction: creditDirection,
      note: creditNote.trim() || `${creditParty.trim()} Udhaar`,
    });
    if (!res.ok) {
      setCreditError(res.error);
      return;
    }
    setCreditError(null);
    setCreditParty('');
    setCreditAmount('');
    setCreditNote('');
    setCreditDirection('owed_to_shop');
    setCreditModalOpen(false);
  };

  const dateFiltered = useMemo(() => {
    if (dateFilter === 'today') {
      return transactions.filter((t) => isSameDay(t.timestamp));
    }
    return transactions;
  }, [transactions, dateFilter]);

  const totals = useMemo(() => {
    return calculateFinancialSummary(dateFiltered);
  }, [dateFiltered]);

  const visibleTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateFiltered.filter((t) => {
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (!q) return true;
      return (
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.itemName && t.itemName.toLowerCase().includes(q))
      );
    });
  }, [dateFiltered, typeFilter, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Page Title & Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#202824] tracking-tight">
            Sales &amp; Transactions
          </h1>
          <p className="text-sm text-[#525E57] mt-0.5">
            Track every sale, stock purchase, and daily shop expense
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExportCsv}
            disabled={transactions.length === 0}
            className="min-h-[44px] px-4 py-2 inline-flex items-center gap-2 rounded-xl border border-[#E7E1D6] bg-white hover:bg-[#F7F5EF] disabled:opacity-45 text-sm font-medium text-[#202824] shadow-2xs whitespace-nowrap shrink-0 transition-ui cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#173F35]" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={onOpenQuickEntry}
            className="min-h-[44px] px-4 py-2 inline-flex items-center gap-2 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-sm font-medium shadow-xs whitespace-nowrap shrink-0 transition-ui cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[#DCE7DF]" />
            <span>Record Entry</span>
          </button>
        </div>
      </div>

      {/* Totals Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <MetricTile
          label={dateFilter === 'today' ? "Today's Sales" : 'Total Sales'}
          value={formatINR(totals.salesRevenue)}
          icon={ArrowDownLeft}
          tone="positive"
          featured
        />
        <MetricTile
          label="Spent on Stock"
          value={formatINR(totals.inventoryPurchases)}
          icon={Package}
          tone="neutral"
        />
        <MetricTile
          label="Other Shop Expenses"
          value={formatINR(totals.operatingExpenses)}
          icon={ArrowUpRight}
          tone="warning"
        />
        <MetricTile
          label="Net Cash Flow"
          value={formatINR(totals.netCashFlow)}
          icon={Wallet}
          tone={totals.netCashFlow >= 0 ? 'forest' : 'danger'}
          featured
          footnote="Sales minus stock & expenses (not profit)"
        />
      </div>

      {/* Undo Deleted Transaction Banner */}
      {deletedTxUndoLabel && onUndoDeletedTx && (
        <FeedbackBanner
          tone="info"
          role="status"
          message={deletedTxUndoLabel}
          actions={
            <button
              type="button"
              onClick={onUndoDeletedTx}
              className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl bg-[#DCE7DF]/60 hover:bg-[#DCE7DF] border border-[#B7D0BE] text-xs sm:text-sm font-semibold text-[#173F35] whitespace-nowrap shrink-0 transition-ui cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Undo Delete</span>
            </button>
          }
        />
      )}

      {undoFeedback && (
        <FeedbackBanner
          tone={undoFeedback.type === 'error' ? 'danger' : 'success'}
          role={undoFeedback.type === 'error' ? 'alert' : 'status'}
          message={<span className="font-medium">{undoFeedback.message}</span>}
          onDismiss={onDismissUndoFeedback}
        />
      )}

      {/* Filters & Search Toolbar */}
      <div className="card-luxury rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-[#E7E1D6] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Type Filter Tabs */}
            <div className="inline-flex items-center p-1 bg-[#F7F5EF] border border-[#E7E1D6] rounded-xl overflow-x-auto no-scrollbar max-w-full">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'sale', label: 'Sales' },
                  { id: 'purchase', label: 'Stock' },
                  { id: 'expense', label: 'Expenses' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTypeFilter(tab.id)}
                  className={`min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-ui cursor-pointer ${
                    typeFilter === tab.id
                      ? 'bg-white text-[#173F35] font-semibold shadow-xs'
                      : 'text-[#525E57] hover:text-[#202824]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Date Filter Tabs */}
            <div className="inline-flex items-center p-1 bg-[#F7F5EF] border border-[#E7E1D6] rounded-xl">
              <button
                type="button"
                onClick={() => setDateFilter('today')}
                className={`min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-ui cursor-pointer ${
                  dateFilter === 'today'
                    ? 'bg-white text-[#173F35] font-semibold shadow-xs'
                    : 'text-[#525E57] hover:text-[#202824]'
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setDateFilter('all')}
                className={`min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-ui cursor-pointer ${
                  dateFilter === 'all'
                    ? 'bg-white text-[#173F35] font-semibold shadow-xs'
                    : 'text-[#525E57] hover:text-[#202824]'
                }`}
              >
                All Time
              </button>
            </div>
          </div>

          {/* Search */}
          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-[#525E57] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search note or category..."
              aria-label="Search transactions"
              className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl input-luxury text-base sm:text-sm"
            />
          </div>
        </div>

        {/* Empty State */}
        {visibleTransactions.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-[#202824]">No matching transactions found</p>
            <p className="text-xs text-[#525E57] mt-1">
              Try changing filters or record a new sale or expense.
            </p>
            <button
              type="button"
              onClick={onOpenQuickEntry}
              className="mt-4 min-h-[44px] px-4 py-2 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-sm font-medium transition-ui cursor-pointer"
            >
              Record Entry
            </button>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F7F5EF]/80 border-b border-[#E7E1D6] text-xs font-semibold text-[#525E57]">
                    <th className="py-3 px-5">Description</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Date &amp; Time</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E1D6] text-sm">
                  {visibleTransactions.map((tx) => {
                    const isSale = tx.type === 'sale';
                    return (
                      <tr key={tx.id} className="hover:bg-[#F7F5EF]/60 transition-ui">
                        <td className="py-3.5 px-5 font-medium text-[#202824]">
                          <div className="flex items-center gap-2">
                            <span>{tx.description}</span>
                            {tx.source === 'voice' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#DCE7DF]/65 text-xs font-medium text-[#173F35]">
                                <Mic className="w-3 h-3" />
                                Voice
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-[#434E48]">
                          {tx.type === 'sale'
                            ? 'Sale'
                            : tx.type === 'purchase'
                            ? 'Inventory Purchase'
                            : 'Expense'}
                        </td>
                        <td className="py-3.5 px-4 text-[#525E57]">{tx.category}</td>
                        <td className="py-3.5 px-4 text-[#525E57] font-mono-num text-xs whitespace-nowrap">
                          {formatTransactionDate(tx.timestamp)}
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-mono-num font-semibold whitespace-nowrap ${
                            isSale ? 'text-[#173F35]' : 'text-[#92400E]'
                          }`}
                        >
                          {isSale ? `+${formatINR(tx.amount)}` : `-${formatINR(tx.amount)}`}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setTxPendingDelete(tx)}
                            aria-label={`Delete ${tx.description}`}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#525E57] hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition-ui cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card Rows */}
            <ul className="md:hidden divide-y divide-[#E7E1D6]">
              {visibleTransactions.map((tx) => {
                const isSale = tx.type === 'sale';
                return (
                  <li key={tx.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#202824] truncate">{tx.description}</p>
                      <p className="mt-0.5 text-xs text-[#525E57]">
                        {tx.type === 'sale' ? 'Sale' : tx.type === 'purchase' ? 'Stock' : 'Expense'} ·{' '}
                        {tx.category} · {formatTransactionDate(tx.timestamp)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`font-mono-num text-sm font-semibold ${
                          isSale ? 'text-[#173F35]' : 'text-[#92400E]'
                        }`}
                      >
                        {isSale ? `+${formatINR(tx.amount)}` : `-${formatINR(tx.amount)}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setTxPendingDelete(tx)}
                        aria-label={`Delete ${tx.description}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#525E57] hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition-ui cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      {/* Udhaar / Credit Khata Section (Kept separate from Sales & Expenses) */}
      <section
        aria-label="Udhaar Khata"
        className="card-luxury rounded-2xl overflow-hidden"
      >
        <div className="p-4 sm:px-5 border-b border-[#E7E1D6] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#202824]">
              Udhaar Khata (Credit Ledger)
            </h2>
            <p className="text-xs text-[#525E57] mt-0.5">
              Pending credit stays separate from Sales and Shop Expenses until settled.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setCreditError(null);
              setCreditModalOpen(true);
            }}
            className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl border border-[#E7E1D6] bg-[#F7F5EF] hover:bg-[#DCE7DF]/55 text-xs font-semibold text-[#173F35] whitespace-nowrap shrink-0 transition-ui cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Udhaar</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#E7E1D6] border-b border-[#E7E1D6] bg-[#F7F5EF]/75 text-xs">
          <div className="p-3.5 sm:px-5 flex sm:block items-center justify-between gap-2">
            <span className="text-[#525E57] block">Owed to Shop (Lena)</span>
            <span className="sm:mt-0.5 font-mono-num text-sm sm:text-base font-semibold text-[#173F35]">
              {formatINR(creditSummary.pendingReceivable)}
            </span>
          </div>
          <div className="p-3.5 sm:px-5 flex sm:block items-center justify-between gap-2">
            <span className="text-[#525E57] block">Owed by Shop (Dena)</span>
            <span className="sm:mt-0.5 font-mono-num text-sm sm:text-base font-semibold text-[#92400E]">
              {formatINR(creditSummary.pendingPayable)}
            </span>
          </div>
          <div className="p-3.5 sm:px-5 flex sm:block items-center justify-between gap-2">
            <span className="text-[#525E57] block">Settled Entries</span>
            <span className="sm:mt-0.5 font-mono-num text-sm sm:text-base font-semibold text-[#202824]">
              {creditSummary.paidCount}
            </span>
          </div>
        </div>

        {creditEntries.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#525E57]">
            No Udhaar entries yet. Say &ldquo;Ramesh ko 500 ka udhaar diya&rdquo; on Dashboard or tap
            &ldquo;Add Udhaar&rdquo;.
          </div>
        ) : (
          <ul className="divide-y divide-[#E7E1D6]">
            {creditEntries.map((entry) => {
              const isReceivable = entry.direction === 'owed_to_shop';
              const isPaid = entry.status === 'paid';
              const initial = entry.partyName.trim().charAt(0).toUpperCase() || 'U';
              return (
                <li
                  key={entry.id}
                  className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F7F5EF]/50 transition-ui"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      aria-hidden="true"
                      className={`w-9 h-9 rounded-xl flex items-center justify-center font-display text-sm font-semibold shrink-0 ${
                        isPaid
                          ? 'bg-[#F0EDE4] text-[#525E57]'
                          : isReceivable
                          ? 'bg-[#DCE7DF] text-[#173F35]'
                          : 'bg-[#FEF3C7] text-[#92400E]'
                      }`}
                    >
                      {initial}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-[#202824]">
                          {entry.partyName}
                        </span>
                        <span aria-hidden="true" className="text-[#B79A62]">
                          ·
                        </span>
                        <span
                          className={`text-xs font-medium ${
                            isReceivable ? 'text-[#173F35]' : 'text-[#92400E]'
                          }`}
                        >
                          {isReceivable ? 'Customer owes Shop' : 'Shop owes Supplier'}
                        </span>
                        <span aria-hidden="true" className="text-[#B79A62]">
                          ·
                        </span>
                        {isPaid ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#173F35]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Paid
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-[#92400E]">Pending</span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#434E48] truncate">{entry.note}</p>
                      <p className="mt-0.5 text-xs text-[#525E57] font-mono-num">
                        Created {formatTransactionDate(entry.createdAt)}
                        {entry.paidAt ? ` · Paid ${formatTransactionDate(entry.paidAt)}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <span
                      className={`font-mono-num text-sm sm:text-base font-semibold ${
                        isPaid
                          ? 'text-[#525E57] line-through'
                          : isReceivable
                          ? 'text-[#173F35]'
                          : 'text-[#92400E]'
                      }`}
                    >
                      {formatINR(entry.amount)}
                    </span>

                    {!isPaid && (
                      <button
                        type="button"
                        onClick={() => setPendingSettleEntry(entry)}
                        className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-xs font-semibold whitespace-nowrap transition-ui cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Mark Paid</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Manual Add Udhaar Modal */}
      {creditModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#202824]/45 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="udhaar-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setCreditModalOpen(false);
            }
          }}
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#E7E1D6] p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="w-10 h-1 bg-[#E7E1D6] rounded-full mx-auto mb-3 sm:hidden" aria-hidden="true" />
            <div className="flex items-center justify-between pb-4 border-b border-[#E7E1D6]">
              <h3 id="udhaar-modal-title" className="font-display text-lg font-semibold text-[#202824]">
                Add Udhaar Entry
              </h3>
              <button
                type="button"
                onClick={() => setCreditModalOpen(false)}
                aria-label="Close modal"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#525E57] hover:bg-[#F7F5EF] transition-ui cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleManualCreditSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#434E48] mb-1.5">
                  Direction
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCreditDirection('owed_to_shop')}
                    className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-medium transition-ui cursor-pointer ${
                      creditDirection === 'owed_to_shop'
                        ? 'bg-[#173F35] text-white border-[#173F35]'
                        : 'bg-[#F7F5EF] text-[#202824] border-[#E7E1D6] hover:bg-[#DCE7DF]/45'
                    }`}
                  >
                    Customer owes Shop
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreditDirection('owed_by_shop')}
                    className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-medium transition-ui cursor-pointer ${
                      creditDirection === 'owed_by_shop'
                        ? 'bg-[#173F35] text-white border-[#173F35]'
                        : 'bg-[#F7F5EF] text-[#202824] border-[#E7E1D6] hover:bg-[#DCE7DF]/45'
                    }`}
                  >
                    Shop owes Supplier
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="manual-udhaar-party" className="block text-xs font-semibold text-[#434E48] mb-1.5">
                  Customer / Supplier Name
                </label>
                <input
                  id="manual-udhaar-party"
                  type="text"
                  required
                  value={creditParty}
                  onChange={(e) => {
                    setCreditParty(e.target.value);
                    if (creditError) setCreditError(null);
                  }}
                  placeholder="e.g. Ramesh"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl input-luxury text-base sm:text-sm"
                />
              </div>

              <div>
                <label htmlFor="manual-udhaar-amount" className="block text-xs font-semibold text-[#434E48] mb-1.5">
                  Amount (₹)
                </label>
                <input
                  id="manual-udhaar-amount"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="any"
                  required
                  value={creditAmount}
                  onChange={(e) => {
                    setCreditAmount(e.target.value);
                    if (creditError) setCreditError(null);
                  }}
                  placeholder="e.g. 500"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl input-luxury font-mono-num text-base sm:text-sm"
                />
              </div>

              <div>
                <label htmlFor="manual-udhaar-note" className="block text-xs font-semibold text-[#434E48] mb-1.5">
                  Note (Optional)
                </label>
                <input
                  id="manual-udhaar-note"
                  type="text"
                  value={creditNote}
                  onChange={(e) => setCreditNote(e.target.value)}
                  placeholder="e.g. Grocery credit"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl input-luxury text-base sm:text-sm"
                />
              </div>

              {creditError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#7F1D1D]"
                >
                  <AlertCircle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
                  <span>{creditError}</span>
                </div>
              )}

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreditModalOpen(false)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl border border-[#E7E1D6] text-sm font-medium text-[#202824] hover:bg-[#F7F5EF] transition-ui cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-sm font-medium transition-ui cursor-pointer"
                >
                  Save to Khata
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Mark Udhaar Paid Confirmation Modal */}
      {pendingSettleEntry && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#202824]/45 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settle-udhaar-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPendingSettleEntry(null);
            }
          }}
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#E7E1D6] p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="w-10 h-1 bg-[#E7E1D6] rounded-full mx-auto mb-1 sm:hidden" aria-hidden="true" />
            <div className="flex items-center justify-between pb-3 border-b border-[#E7E1D6]">
              <h3 id="settle-udhaar-title" className="font-display text-lg font-semibold text-[#202824]">
                Confirm Udhaar Settlement
              </h3>
              <button
                type="button"
                onClick={() => setPendingSettleEntry(null)}
                aria-label="Close confirmation"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#525E57] hover:bg-[#F7F5EF] transition-ui cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-[#434E48] leading-relaxed">
              Mark <strong className="text-[#202824]">{pendingSettleEntry.partyName}</strong>&apos;s{' '}
              <strong className="font-mono-num text-[#202824]">{formatINR(pendingSettleEntry.amount)}</strong>{' '}
              ({pendingSettleEntry.direction === 'owed_to_shop'
                ? 'Customer owes Shop'
                : 'Shop owes Supplier'}
              ) as paid. Choose whether to record the cash settlement in your ledger now:
            </p>

            <div className="space-y-2">
              {pendingSettleEntry.direction === 'owed_to_shop' ? (
                <button
                  type="button"
                  onClick={() => {
                    onMarkCreditPaid(pendingSettleEntry.id, 'sale');
                    setPendingSettleEntry(null);
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-sm font-medium text-left transition-ui cursor-pointer"
                >
                  Mark Paid &amp; Add {formatINR(pendingSettleEntry.amount)} to Sales
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onMarkCreditPaid(pendingSettleEntry.id, 'purchase');
                      setPendingSettleEntry(null);
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-sm font-medium text-left transition-ui cursor-pointer"
                  >
                    Mark Paid &amp; Record as Stock Purchase
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onMarkCreditPaid(pendingSettleEntry.id, 'expense');
                      setPendingSettleEntry(null);
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-[#E7E1D6] bg-[#F7F5EF] hover:bg-[#DCE7DF]/45 text-sm font-medium text-[#202824] text-left transition-ui cursor-pointer"
                  >
                    Mark Paid &amp; Record as Shop Expense
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  onMarkCreditPaid(pendingSettleEntry.id, 'none');
                  setPendingSettleEntry(null);
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-[#E7E1D6] bg-white hover:bg-[#F7F5EF] text-sm font-medium text-[#202824] text-left transition-ui cursor-pointer"
              >
                Mark Paid Only (Khata Only — do not change Sales/Expenses)
              </button>

              <button
                type="button"
                onClick={() => setPendingSettleEntry(null)}
                className="w-full min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-[#525E57] hover:bg-[#F7F5EF] transition-ui cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        isOpen={txPendingDelete !== null}
        title="Delete this transaction?"
        message={
          txPendingDelete
            ? `Deleting "${txPendingDelete.description}" (${formatINR(txPendingDelete.amount)}) will update your recorded sales, expenses, stock quantities, and business records${
                creditEntries.some((c) => c.settledTransactionId === txPendingDelete.id)
                  ? ', and revert the linked Udhaar settlement back to Pending'
                  : ''
              }. You can still undo immediately afterward.`
            : ''
        }
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          const target = txPendingDelete;
          setTxPendingDelete(null);
          if (target) {
            onDeleteTransaction(target.id);
          }
        }}
        onCancel={() => setTxPendingDelete(null)}
      />
    </div>
  );
};
