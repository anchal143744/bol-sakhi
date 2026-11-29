import { CommandOutcome } from '../types/business';
import { formatINR } from './formatters';

export interface VoiceSignature {
  text: string;
  time: number;
}

export interface TransactionReviewSummary {
  recognizedCommand: string;
  transactionTypeLabel: string;
  productName: string | null;
  quantityLabel: string | null;
  amountLabel: string | null;
  isStockOnly: boolean;
}

export function isMutatingCommandOutcome(outcome: CommandOutcome | null | undefined): boolean {
  if (!outcome || !outcome.ok) return false;
  return Boolean(outcome.newTransaction || outcome.inventoryDelta || outcome.udhaarDraft);
}

export function shouldAcceptVoiceCommandEvent(
  prevSignature: VoiceSignature | null,
  rawText: string,
  nowMs: number = Date.now(),
  windowMs: number = 3500
): { accepted: boolean; nextSignature: VoiceSignature | null } {
  const cleaned = rawText.trim();
  if (!cleaned) {
    return { accepted: false, nextSignature: prevSignature };
  }
  const normalized = cleaned.toLowerCase();
  if (
    prevSignature &&
    prevSignature.text === normalized &&
    nowMs - prevSignature.time < windowMs
  ) {
    return { accepted: false, nextSignature: prevSignature };
  }
  return {
    accepted: true,
    nextSignature: { text: normalized, time: nowMs },
  };
}

function buildVoiceReviewReason(outcome: CommandOutcome, recognizedCommand: string): string {
  if (outcome.udhaarDraft) {
    return `Review Udhaar entry from "${recognizedCommand}" before saving to Udhaar Khata.`;
  }
  if (outcome.newTransaction) {
    const typeText =
      outcome.newTransaction.type === 'sale'
        ? 'Sale'
        : outcome.newTransaction.type === 'purchase'
        ? 'Stock Purchase'
        : 'Expense';
    const itemText = outcome.newTransaction.itemName
      ? outcome.newTransaction.quantity
        ? ` · ${outcome.newTransaction.quantity} ${outcome.newTransaction.unit || 'units'} ${outcome.newTransaction.itemName}`
        : ` · ${outcome.newTransaction.itemName}`
      : '';
    return `Review ${typeText} (${formatINR(outcome.newTransaction.amount)}${itemText}) before saving.`;
  }
  if (outcome.inventoryDelta) {
    const delta = outcome.inventoryDelta;
    const changePrefix = delta.quantityChange > 0 ? '+' : '';
    return delta.newProduct
      ? `Review new product "${delta.productName}" (${delta.quantityChange} ${delta.unit}) before saving.`
      : `Review inventory update for ${delta.productName} (${changePrefix}${delta.quantityChange} ${delta.unit}) before saving.`;
  }
  return 'Review the detected details below before saving.';
}

export function prepareOutcomeForPipeline(params: {
  outcome: CommandOutcome;
  source: 'voice' | 'manual';
  requireMutationConfirmation?: boolean;
  recognizedCommand: string;
}): { outcome: CommandOutcome; shouldConfirm: boolean } {
  const { outcome, source, requireMutationConfirmation = false, recognizedCommand } = params;

  if (!outcome.ok) {
    return { outcome, shouldConfirm: false };
  }

  if (outcome.requiresConfirmation) {
    return { outcome, shouldConfirm: true };
  }

  const mutates = isMutatingCommandOutcome(outcome);
  if (mutates && (source === 'voice' || requireMutationConfirmation)) {
    return {
      shouldConfirm: true,
      outcome: {
        ...outcome,
        requiresConfirmation: true,
        ambiguityReason:
          outcome.ambiguityReason || buildVoiceReviewReason(outcome, recognizedCommand),
      },
    };
  }

  return { outcome, shouldConfirm: false };
}

export function buildTransactionReviewSummary(
  outcome: CommandOutcome,
  recognizedCommand: string
): TransactionReviewSummary {
  const commandText =
    recognizedCommand.trim() || outcome.udhaarDraft?.rawCommand || outcome.title;

  if (outcome.udhaarDraft) {
    const draft = outcome.udhaarDraft;
    return {
      recognizedCommand: commandText,
      transactionTypeLabel:
        draft.direction === 'owed_to_shop'
          ? 'Customer Credit (Udhaar — Lena hai)'
          : 'Supplier Credit (Udhaar — Dena hai)',
      productName: draft.productName || null,
      quantityLabel:
        draft.quantity !== undefined ? `${draft.quantity} ${draft.unit || 'units'}` : null,
      amountLabel: draft.amount !== undefined ? formatINR(draft.amount) : null,
      isStockOnly: false,
    };
  }

  if (outcome.newTransaction) {
    const tx = outcome.newTransaction;
    const typeLabel =
      tx.type === 'sale' ? 'Sale' : tx.type === 'purchase' ? 'Stock Purchase' : 'Expense';
    return {
      recognizedCommand: commandText,
      transactionTypeLabel: typeLabel,
      productName: tx.itemName || null,
      quantityLabel: tx.quantity !== undefined ? `${tx.quantity} ${tx.unit || 'units'}` : null,
      amountLabel: formatINR(tx.amount),
      isStockOnly: false,
    };
  }

  if (outcome.inventoryDelta) {
    const delta = outcome.inventoryDelta;
    const sign = delta.quantityChange > 0 ? '+' : '';
    return {
      recognizedCommand: commandText,
      transactionTypeLabel: delta.newProduct
        ? 'Add New Inventory Item'
        : delta.quantityChange >= 0
        ? 'Inventory Restock'
        : 'Inventory Adjustment',
      productName: delta.productName,
      quantityLabel: `${sign}${delta.quantityChange} ${delta.unit}`,
      amountLabel: null,
      isStockOnly: true,
    };
  }

  return {
    recognizedCommand: commandText,
    transactionTypeLabel: outcome.intent,
    productName: null,
    quantityLabel: null,
    amountLabel: null,
    isStockOnly: false,
  };
}
