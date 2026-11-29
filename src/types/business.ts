export type NavTab = 'dashboard' | 'sales' | 'inventory' | 'insights';

export type TransactionType = 'sale' | 'expense' | 'purchase';

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  category: string;
  description: string;
  productId?: string;
  itemName?: string;
  quantity?: number;
  unit?: string;
  /** Buying cost per unit captured at the time of sale (prevents retroactive profit distortion) */
  unitCost?: number;
  timestamp: string; // ISO string
  source: 'voice' | 'manual';
}

export interface Product {
  id: string;
  name: string;
  hindiName?: string;
  aliases: string[];
  category: string;
  quantity: number;
  unit: string;
  pricePerUnit: number;
  /** Optional buying cost per unit (₹) used for COGS and honest profit tracking */
  costPrice?: number;
  lowStockThreshold: number;
  updatedAt: string; // ISO string
}

export type VoiceStatus =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'confirming'
  | 'completed'
  | 'error';

export type SpeechLang = 'en-IN' | 'hi-IN';

export interface InventoryDelta {
  productId?: string;
  newProduct?: Product;
  quantityChange: number;
  productName: string;
  unit: string;
}

export interface InsufficientStockInfo {
  productId: string;
  productName: string;
  requestedQty: number;
  availableQty: number;
  unit: string;
  pricePerUnit: number;
}

export type CreditDirection = 'owed_to_shop' | 'owed_by_shop';
export type CreditStatus = 'pending' | 'paid';

export interface CreditEntry {
  id: string;
  partyName: string;
  amount: number;
  direction: CreditDirection;
  status: CreditStatus;
  note: string;
  createdAt: string; // ISO string
  paidAt?: string; // ISO string
  settledTransactionId?: string;
  source: 'voice' | 'manual';
}

export interface UdhaarDraft {
  partyName: string;
  amount?: number;
  direction: CreditDirection;
  note: string;
  rawCommand: string;
  productId?: string;
  productName?: string;
  quantity?: number;
  unit?: string;
  availableStock?: number;
  estimatedAmount?: boolean;
  deductStock?: boolean;
}

export type QueryTopic =
  | 'sales'
  | 'inventory'
  | 'products'
  | 'expenses'
  | 'purchases'
  | 'credit'
  | 'financial'
  | 'unknown';

export type QueryTimePeriod = 'today' | 'yesterday' | '7d' | 'prior_7d';

export interface FollowUpSuggestion {
  labelEn: string;
  labelHi: string;
  queryText: string;
}

export interface ConversationContext {
  lastIntent?:
    | 'sale'
    | 'expense'
    | 'purchase'
    | 'udhaar'
    | 'inventory_add'
    | 'query_earnings'
    | 'query_stock'
    | 'query_credit';
  lastAmount?: number;
  lastProductId?: string;
  lastCategory?: string;
  lastTimestamp?: number;
  /** Phase 6C conversational state (kept minimal in session memory) */
  lastQueryTopic?: QueryTopic;
  lastTimePeriod?: QueryTimePeriod;
  lastPartyName?: string;
  pendingClarification?: 'metric' | 'product' | 'party' | 'time_period';
}

export interface ConversationTurn {
  id: string;
  userText: string;
  assistantText: string;
  timestamp: string;
  status: 'recorded' | 'confirmed' | 'cancelled' | 'answered' | 'pending' | 'info';
}

export interface CommandOutcome {
  ok: boolean;
  requiresConfirmation?: boolean;
  ambiguityReason?: string;
  insufficientStock?: InsufficientStockInfo;
  intent:
    | 'sale'
    | 'expense'
    | 'purchase'
    | 'udhaar'
    | 'inventory_add'
    | 'inventory_adjust'
    | 'query_earnings'
    | 'query_stock'
    | 'query_credit'
    | 'unknown';
  title: string;
  detail: string;
  spokenReply: string;
  hindiReply: string;
  newTransaction?: Transaction;
  inventoryDelta?: InventoryDelta;
  udhaarDraft?: UdhaarDraft;
  updatedContext?: ConversationContext;
  followUpSuggestions?: FollowUpSuggestion[];
}
