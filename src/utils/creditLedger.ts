import { createInitialProducts, createInitialTransactions } from '../data/initialData';
import {
  CreditDirection,
  CreditEntry,
  CreditStatus,
  Product,
  Transaction,
  TransactionType,
} from '../types/business';
import { applyStockDelta, findProductForTransaction } from './inventoryIntegrity';

export interface RevertedCreditSnapshot {
  creditId: string;
  previousStatus: CreditStatus;
  previousPaidAt?: string;
  previousSettledTransactionId?: string;
}

export type SettleCreditResult =
  | {
      ok: true;
      creditEntries: CreditEntry[];
      transactions: Transaction[];
      settledEntry: CreditEntry;
      settledTransaction?: Transaction;
    }
  | {
      ok: false;
      reason: 'not_found' | 'already_paid' | 'duplicate_settlement';
    };

export function settleCreditEntrySafely(params: {
  creditEntries: CreditEntry[];
  transactions: Transaction[];
  creditId: string;
  settlementMode: 'none' | 'sale' | 'purchase' | 'expense';
  nowIso?: string;
  txId?: string;
}): SettleCreditResult {
  const { creditEntries, transactions, creditId, settlementMode } = params;
  const target = creditEntries.find((c) => c.id === creditId);
  if (!target) {
    return { ok: false, reason: 'not_found' };
  }
  if (target.status === 'paid') {
    return { ok: false, reason: 'already_paid' };
  }
  if (
    target.settledTransactionId &&
    transactions.some((t) => t.id === target.settledTransactionId)
  ) {
    return { ok: false, reason: 'duplicate_settlement' };
  }

  const paidAt = params.nowIso ?? new Date().toISOString();
  let settledTransaction: Transaction | undefined;
  let nextTransactions = transactions;

  if (settlementMode !== 'none') {
    const candidateId =
      params.txId ?? `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (transactions.some((t) => t.id === candidateId)) {
      return { ok: false, reason: 'duplicate_settlement' };
    }
    const txType: TransactionType = settlementMode;
    settledTransaction = {
      id: candidateId,
      type: txType,
      amount: target.amount,
      category:
        txType === 'sale'
          ? 'Udhaar Settlement'
          : txType === 'purchase'
          ? 'Stock Purchase'
          : 'Shop Expense',
      description:
        txType === 'sale'
          ? `Udhaar paid by ${target.partyName}`
          : `Paid Udhaar to ${target.partyName}`,
      timestamp: paidAt,
      source: 'manual',
    };
    nextTransactions = [settledTransaction, ...transactions];
  }

  const settledEntry: CreditEntry = {
    ...target,
    status: 'paid',
    paidAt,
    settledTransactionId: settledTransaction?.id,
  };

  const nextCreditEntries = creditEntries.map((c) =>
    c.id === creditId ? settledEntry : c
  );

  return {
    ok: true,
    creditEntries: nextCreditEntries,
    transactions: nextTransactions,
    settledEntry,
    settledTransaction,
  };
}

export interface DeleteTransactionOutcome {
  transactions: Transaction[];
  products: Product[];
  creditEntries: CreditEntry[];
  deletedTx: { tx: Transaction; index: number };
  productQtyDelta?: { productId: string; inverseDelta: number };
  revertedCredits: RevertedCreditSnapshot[];
}

export function deleteTransactionSafely(params: {
  transactions: Transaction[];
  products: Product[];
  creditEntries: CreditEntry[];
  transactionId: string;
}): DeleteTransactionOutcome | null {
  const { transactions, products, creditEntries, transactionId } = params;
  const index = transactions.findIndex((t) => t.id === transactionId);
  if (index === -1) return null;

  const target = transactions[index];
  let nextProducts = products;
  let productQtyDelta: { productId: string; inverseDelta: number } | undefined;

  if (
    (target.productId || target.itemName) &&
    target.quantity &&
    target.quantity > 0 &&
    (target.type === 'sale' || target.type === 'purchase')
  ) {
    const linked = findProductForTransaction(products, target);
    if (linked) {
      const reverseDelta = target.type === 'sale' ? target.quantity : -target.quantity;
      const applied = applyStockDelta(products, linked.id, reverseDelta);
      nextProducts = applied.products;
      if (applied.actualDelta !== 0) {
        productQtyDelta = {
          productId: linked.id,
          inverseDelta: -applied.actualDelta,
        };
      }
    }
  }

  const revertedCredits: RevertedCreditSnapshot[] = [];
  const nextCreditEntries = creditEntries.map((entry) => {
    if (entry.settledTransactionId !== transactionId) {
      return entry;
    }
    revertedCredits.push({
      creditId: entry.id,
      previousStatus: entry.status,
      previousPaidAt: entry.paidAt,
      previousSettledTransactionId: entry.settledTransactionId,
    });
    return {
      ...entry,
      status: 'pending' as const,
      paidAt: undefined,
      settledTransactionId: undefined,
    };
  });

  const nextTransactions = transactions.filter((t) => t.id !== transactionId);

  return {
    transactions: nextTransactions,
    products: nextProducts,
    creditEntries: nextCreditEntries,
    deletedTx: { tx: target, index },
    productQtyDelta,
    revertedCredits,
  };
}

export function undoTransactionDeletionSafely(params: {
  transactions: Transaction[];
  products: Product[];
  creditEntries: CreditEntry[];
  deletedTx: { tx: Transaction; index: number };
  productQtyDelta?: { productId: string; inverseDelta: number };
  revertedCredits?: RevertedCreditSnapshot[];
}): {
  transactions: Transaction[];
  products: Product[];
  creditEntries: CreditEntry[];
} {
  const { transactions, products, creditEntries, deletedTx, productQtyDelta, revertedCredits } =
    params;

  let nextTransactions = transactions;
  if (!transactions.some((t) => t.id === deletedTx.tx.id)) {
    const copy = [...transactions];
    copy.splice(Math.min(deletedTx.index, copy.length), 0, deletedTx.tx);
    nextTransactions = copy;
  }

  const nextProducts = productQtyDelta
    ? applyStockDelta(products, productQtyDelta.productId, productQtyDelta.inverseDelta).products
    : products;

  let nextCreditEntries = creditEntries;
  if (revertedCredits && revertedCredits.length > 0) {
    const snapshotMap = new Map(revertedCredits.map((s) => [s.creditId, s]));
    nextCreditEntries = creditEntries.map((entry) => {
      const snap = snapshotMap.get(entry.id);
      if (!snap) return entry;
      return {
        ...entry,
        status: snap.previousStatus,
        paidAt: snap.previousPaidAt,
        settledTransactionId: snap.previousSettledTransactionId,
      };
    });
  }

  return {
    transactions: nextTransactions,
    products: nextProducts,
    creditEntries: nextCreditEntries,
  };
}

export function isDuplicatePendingCreditEntry(
  entries: CreditEntry[],
  candidate: { partyName: string; amount: number; direction: CreditDirection },
  nowMs: number = Date.now()
): boolean {
  const key = candidate.partyName.trim().toLowerCase();
  return entries.some(
    (entry) =>
      entry.status === 'pending' &&
      entry.direction === candidate.direction &&
      entry.partyName.trim().toLowerCase() === key &&
      Math.abs(entry.amount - candidate.amount) < 0.01 &&
      nowMs - Date.parse(entry.createdAt) < 120_000
  );
}

export interface ShopDatasetState {
  transactions: Transaction[];
  products: Product[];
  creditEntries: CreditEntry[];
  isDemoData: boolean;
  hasMixedDemoData: boolean;
}

export function buildEmptyShopState(): ShopDatasetState {
  return {
    transactions: [],
    products: [],
    creditEntries: [],
    isDemoData: false,
    hasMixedDemoData: false,
  };
}

export function buildResetDemoState(): ShopDatasetState {
  return {
    transactions: createInitialTransactions(),
    products: createInitialProducts(),
    creditEntries: [],
    isDemoData: true,
    hasMixedDemoData: false,
  };
}
