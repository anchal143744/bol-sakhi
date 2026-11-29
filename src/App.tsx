import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Download,
  IndianRupee,
  LayoutDashboard,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from './components/ConfirmDialog';
import { DashboardView } from './components/DashboardView';
import { FeedbackBanner } from './components/FeedbackBanner';
import { InsightsView } from './components/InsightsView';
import { InventoryView } from './components/InventoryView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { QuickEntryModal } from './components/QuickEntryModal';
import { SalesView } from './components/SalesView';
import {
  CommandOutcome,
  ConversationContext,
  ConversationTurn,
  CreditDirection,
  CreditEntry,
  NavTab,
  Product,
  SpeechLang,
  Transaction,
  TransactionType,
} from './types/business';
import {
  BolSakhiBackup,
  createBackupPayload,
  generateTransactionsCsv,
  getDateStamp,
  triggerFileDownload,
} from './utils/backup';
import { parseBusinessCommand } from './utils/commandParser';
import {
  buildEmptyShopState,
  buildResetDemoState,
  deleteTransactionSafely,
  isDuplicatePendingCreditEntry,
  RevertedCreditSnapshot,
  settleCreditEntrySafely,
  undoTransactionDeletionSafely,
} from './utils/creditLedger';
import { formatINR } from './utils/formatters';
import {
  applyStockDelta,
  findDuplicateProductByName,
  roundStockQty,
  saveProductSafely,
} from './utils/inventoryIntegrity';
import { DeletedProductSnapshot, restoreDeletedProduct } from './utils/productUndo';
import {
  closeBolSakhiDatabase,
  initializeShopPersistence,
  MigrationSource,
  PersistenceInitResult,
  persistShopStateToIndexedDb,
  ShopDatasetSnapshot,
} from './utils/indexedDbStorage';
import {
  CorruptedStorageRecord,
  getBrowserLocalStorage,
} from './utils/storage';

interface UndoAction {
  label: string;
  addedTxId?: string;
  deletedTx?: { tx: Transaction; index: number };
  addedProductId?: string;
  deletedProduct?: DeletedProductSnapshot;
  productQtyDelta?: { productId: string; inverseDelta: number };
  addedCreditId?: string;
  revertedCredits?: RevertedCreditSnapshot[];
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'sales', label: 'Sales', icon: IndianRupee },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'insights', label: 'Insights', icon: BarChart3 },
];

export default function App() {
  const [storageReady, setStorageReady] = useState<boolean>(false);
  const [migrationStatus, setMigrationStatus] = useState<
    'completed' | 'corrupted_pending' | 'failed' | 'fresh'
  >('fresh');
  const [hasLegacySnapshot, setHasLegacySnapshot] = useState<boolean>(false);
  const [isRetryingMigration, setIsRetryingMigration] = useState<boolean>(false);

  const dbRef = useRef<IDBDatabase | null>(null);
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const skipNextAutoWriteRef = useRef<boolean>(false);
  const hydratedRef = useRef<boolean>(false);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [creditEntries, setCreditEntries] = useState<CreditEntry[]>([]);
  const [isDemoData, setIsDemoData] = useState<boolean>(false);
  const [hasMixedDemoData, setHasMixedDemoData] = useState<boolean>(false);
  const [speechLang, setSpeechLang] = useState<SpeechLang>('en-IN');
  const [corruptedRecords, setCorruptedRecords] = useState<CorruptedStorageRecord[]>([]);
  const [protectedStorageKeys, setProtectedStorageKeys] = useState<string[]>([]);
  const [storageWriteError, setStorageWriteError] = useState<string | null>(null);
  const [storageConfirmAction, setStorageConfirmAction] = useState<
    'empty' | 'demo' | 'recover_valid' | null
  >(null);
  const [shopResetNonce, setShopResetNonce] = useState<number>(0);

  const [quickEntryOpen, setQuickEntryOpen] = useState<boolean>(false);
  const [undoAction, setUndoAction] = useState<UndoAction | null>(null);
  const [undoFeedback, setUndoFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Lifted voice assistant state so navigating across tabs preserves conversation & preferences
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState<boolean>(true);
  const [assistantContext, setAssistantContext] = useState<ConversationContext>({});
  const [assistantLog, setAssistantLog] = useState<ConversationTurn[]>([]);
  const [assistantPendingOutcome, setAssistantPendingOutcome] =
    useState<CommandOutcome | null>(null);
  const [assistantLastOutcome, setAssistantLastOutcome] = useState<CommandOutcome | null>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);

  const applyInitResult = useCallback((res: PersistenceInitResult) => {
    if (dbRef.current && dbRef.current !== res.db) {
      closeBolSakhiDatabase(dbRef.current);
    }
    dbRef.current = res.db;
    skipNextAutoWriteRef.current = true;
    hydratedRef.current = true;

    setTransactions(res.transactions);
    setProducts(res.products);
    setCreditEntries(res.creditEntries);
    setIsDemoData(res.isDemoData);
    setHasMixedDemoData(res.hasMixedDemoData);
    setSpeechLang(res.speechLang);
    setCorruptedRecords(res.corruptedRecords);
    setProtectedStorageKeys(res.corruptedKeys);
    setStorageWriteError(res.storageError);
    setMigrationStatus(res.migrationStatus);
    setHasLegacySnapshot(Object.keys(res.legacySnapshot).length > 0);
    setStorageReady(true);
  }, []);

  useEffect(() => {
    let cancelled = false;

    void initializeShopPersistence({
      localStorage: getBrowserLocalStorage(),
    }).then((res) => {
      if (cancelled) {
        closeBolSakhiDatabase(res.db);
        return;
      }
      applyInitResult(res);
    });

    return () => {
      cancelled = true;
      closeBolSakhiDatabase(dbRef.current);
      dbRef.current = null;
    };
  }, [applyInitResult]);

  const enqueueIndexedDbWrite = useCallback(
    (
      snapshot: ShopDatasetSnapshot,
      options?: {
        markMigrationCompleted?: boolean;
        source?: MigrationSource;
        legacySnapshotPresent?: boolean;
      }
    ) => {
      writeQueueRef.current = writeQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          const res = await persistShopStateToIndexedDb(dbRef.current, snapshot, options);
          if (res.ok === false) {
            setStorageWriteError(res.error);
          } else {
            setStorageWriteError(null);
            if (options?.markMigrationCompleted) {
              setMigrationStatus('completed');
            }
          }
        });
    },
    []
  );

  const handleRetryMigration = async () => {
    setIsRetryingMigration(true);
    try {
      closeBolSakhiDatabase(dbRef.current);
      dbRef.current = null;
      const res = await initializeShopPersistence({
        localStorage: getBrowserLocalStorage(),
      });
      applyInitResult(res);
    } finally {
      setIsRetryingMigration(false);
    }
  };

  const handleAppendConversation = (
    userText: string,
    assistantText: string,
    turnStatus: ConversationTurn['status']
  ) => {
    setAssistantLog((prev) => [
      ...prev.slice(-3),
      {
        id: `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userText,
        assistantText,
        timestamp: new Date().toLocaleTimeString('en-IN', {
          hour: 'numeric',
          minute: '2-digit',
          hour12: true,
        }),
        status: turnStatus,
      },
    ]);
  };

  useEffect(() => {
    if (!storageReady || !hydratedRef.current) return;
    if (skipNextAutoWriteRef.current) {
      skipNextAutoWriteRef.current = false;
      return;
    }
    if (
      protectedStorageKeys.length > 0 ||
      migrationStatus === 'corrupted_pending' ||
      migrationStatus === 'failed' ||
      !dbRef.current
    ) {
      return;
    }

    enqueueIndexedDbWrite({
      products,
      transactions,
      creditEntries,
      isDemoData,
      hasMixedDemoData,
      speechLang,
    });
  }, [
    storageReady,
    transactions,
    products,
    creditEntries,
    isDemoData,
    hasMixedDemoData,
    speechLang,
    protectedStorageKeys,
    migrationStatus,
    enqueueIndexedDbWrite,
  ]);

  const markDemoModifiedIfNeeded = () => {
    if (isDemoData) {
      setIsDemoData(false);
      setHasMixedDemoData(true);
    }
  };

  const handleParseCommand = (
    text: string,
    source: 'voice' | 'manual',
    context?: ConversationContext
  ): CommandOutcome => {
    return parseBusinessCommand(text, products, transactions, source, context, creditEntries);
  };

  const handleAddCreditEntry = (payload: {
    partyName: string;
    amount: number;
    direction: CreditDirection;
    note: string;
    source: 'voice' | 'manual';
    stockAdjustment?: { productId: string; quantity: number };
  }): { ok: true; entry: CreditEntry } | { ok: false; error: string } => {
    const cleanParty = payload.partyName.trim();
    if (!cleanParty) {
      return { ok: false, error: 'Customer or supplier name is required.' };
    }
    if (!Number.isFinite(payload.amount) || payload.amount <= 0) {
      return { ok: false, error: 'Udhaar amount must be greater than ₹0.' };
    }
    const cleanAmount = Number(payload.amount.toFixed(2));
    if (
      isDuplicatePendingCreditEntry(creditEntries, {
        partyName: cleanParty,
        amount: cleanAmount,
        direction: payload.direction,
      })
    ) {
      return {
        ok: false,
        error: `A pending Udhaar entry for ${cleanParty} (${formatINR(cleanAmount)}) was already saved just now.`,
      };
    }

    let productQtyDelta: { productId: string; inverseDelta: number } | undefined;
    if (payload.stockAdjustment && payload.stockAdjustment.quantity > 0) {
      const targetProd = products.find((p) => p.id === payload.stockAdjustment?.productId);
      const deductQty = roundStockQty(payload.stockAdjustment.quantity);
      if (targetProd && deductQty > 0 && deductQty <= targetProd.quantity) {
        const applied = applyStockDelta(products, targetProd.id, -deductQty);
        setProducts(applied.products);
        if (applied.actualDelta !== 0) {
          productQtyDelta = {
            productId: targetProd.id,
            inverseDelta: -applied.actualDelta,
          };
        }
      }
    }

    const newEntry: CreditEntry = {
      id: `cred-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      partyName: cleanParty,
      amount: cleanAmount,
      direction: payload.direction,
      status: 'pending',
      note: payload.note.trim() || `${cleanParty} Udhaar`,
      createdAt: new Date().toISOString(),
      source: payload.source,
    };

    markDemoModifiedIfNeeded();
    setCreditEntries((prev) => [newEntry, ...prev]);
    setUndoFeedback(null);
    setUndoAction({
      label: `Udhaar ${formatINR(cleanAmount)} (${cleanParty})`,
      addedCreditId: newEntry.id,
      productQtyDelta,
    });
    return { ok: true, entry: newEntry };
  };

  const handleMarkCreditPaid = (
    creditId: string,
    settlementMode: 'none' | 'sale' | 'purchase' | 'expense'
  ) => {
    const result = settleCreditEntrySafely({
      creditEntries,
      transactions,
      creditId,
      settlementMode,
    });
    if (result.ok === false) {
      if (result.reason === 'already_paid' || result.reason === 'duplicate_settlement') {
        setUndoFeedback({
          type: 'error',
          message: 'This Udhaar entry has already been settled.',
        });
      }
      return;
    }

    markDemoModifiedIfNeeded();
    setTransactions(result.transactions);
    setCreditEntries(result.creditEntries);

    const target = result.settledEntry;
    setUndoFeedback({
      type: 'success',
      message:
        settlementMode === 'none'
          ? `Marked ${target.partyName}'s ${formatINR(target.amount)} Udhaar as paid (Khata only).`
          : `Marked ${target.partyName}'s ${formatINR(target.amount)} Udhaar as paid and recorded in ${
              settlementMode === 'sale'
                ? "Today's Sales"
                : settlementMode === 'purchase'
                ? 'Stock Purchases'
                : 'Shop Expenses'
            }.`,
    });
  };

  const handleCommitOutcome = (outcome: CommandOutcome) => {
    if (
      !outcome.ok ||
      outcome.insufficientStock ||
      (!outcome.newTransaction && !outcome.inventoryDelta && !outcome.udhaarDraft)
    ) {
      return;
    }

    if (outcome.udhaarDraft) {
      const draft = outcome.udhaarDraft;
      const stockAdjustment =
        draft.deductStock &&
        draft.direction === 'owed_to_shop' &&
        draft.productId &&
        draft.quantity &&
        draft.quantity > 0
          ? { productId: draft.productId, quantity: draft.quantity }
          : undefined;
      const res = handleAddCreditEntry({
        partyName: draft.partyName,
        amount: draft.amount ?? 0,
        direction: draft.direction,
        note: draft.note,
        source: 'voice',
        stockAdjustment,
      });
      if (!res.ok) {
        setUndoFeedback({ type: 'error', message: res.error });
      }
      return;
    }

    const nextUndo: UndoAction = {
      label: outcome.title,
      addedTxId: outcome.newTransaction?.id,
    };

    if (outcome.inventoryDelta?.newProduct) {
      const candidate = outcome.inventoryDelta.newProduct;
      const duplicate = findDuplicateProductByName(products, candidate.name);
      if (duplicate) {
        setUndoFeedback({
          type: 'error',
          message: `A product named "${duplicate.name}" already exists in inventory.`,
        });
        return;
      }
      nextUndo.addedProductId = candidate.id;
      setProducts((prev) =>
        findDuplicateProductByName(prev, candidate.name)
          ? prev
          : [{ ...candidate, quantity: roundStockQty(candidate.quantity) }, ...prev]
      );
    } else if (outcome.inventoryDelta?.productId) {
      const { productId, quantityChange } = outcome.inventoryDelta;
      const { products: nextProducts, actualDelta } = applyStockDelta(
        products,
        productId,
        quantityChange
      );
      if (actualDelta !== 0) {
        nextUndo.productQtyDelta = {
          productId,
          inverseDelta: -actualDelta,
        };
      }
      setProducts(nextProducts);
    }

    markDemoModifiedIfNeeded();

    if (outcome.newTransaction) {
      const committedTx = outcome.newTransaction;
      setTransactions((prev) =>
        prev.some((t) => t.id === committedTx.id) ? prev : [committedTx, ...prev]
      );
    }

    setUndoFeedback(null);
    setUndoAction(nextUndo);
  };

  const handleUndoLast = () => {
    if (!undoAction) return;

    let nextFeedback: { type: 'success' | 'error'; message: string } | null = null;

    if (undoAction.addedTxId) {
      setTransactions((prev) => prev.filter((t) => t.id !== undoAction.addedTxId));
    }

    if (undoAction.deletedTx) {
      const restored = undoTransactionDeletionSafely({
        transactions,
        products,
        creditEntries,
        deletedTx: undoAction.deletedTx,
        productQtyDelta: undoAction.productQtyDelta,
        revertedCredits: undoAction.revertedCredits,
      });
      setTransactions(restored.transactions);
      setProducts(restored.products);
      setCreditEntries(restored.creditEntries);
      if (undoAction.revertedCredits && undoAction.revertedCredits.length > 0) {
        nextFeedback = {
          type: 'success',
          message: `Restored "${undoAction.deletedTx.tx.description}" and restored linked Udhaar Paid status.`,
        };
      }
    }

    if (undoAction.addedProductId) {
      setProducts((prev) => prev.filter((p) => p.id !== undoAction.addedProductId));
    }

    if (undoAction.deletedProduct) {
      const result = restoreDeletedProduct(products, undoAction.deletedProduct);
      if (result.restored) {
        setProducts(result.products);
        nextFeedback = {
          type: 'success',
          message: `Restored "${undoAction.deletedProduct.product.name}" to inventory.`,
        };
      } else {
        nextFeedback = {
          type: 'error',
          message: result.error,
        };
      }
    }

    if (!undoAction.deletedTx && undoAction.productQtyDelta) {
      const { productId, inverseDelta } = undoAction.productQtyDelta;
      setProducts((prev) => applyStockDelta(prev, productId, inverseDelta).products);
    }

    if (undoAction.addedCreditId) {
      setCreditEntries((prev) => prev.filter((c) => c.id !== undoAction.addedCreditId));
    }

    setUndoFeedback(nextFeedback);
    setAssistantLastOutcome(null);
    setUndoAction(null);
  };

  const handleAddManualTransaction = (payload: {
    type: TransactionType;
    amount: number;
    category: string;
    description: string;
    productId?: string;
    quantity?: number;
  }) => {
    const canLinkStock = payload.type === 'sale' || payload.type === 'purchase';
    const linkedProduct =
      canLinkStock && payload.productId
        ? products.find((p) => p.id === payload.productId)
        : undefined;
    const cleanQty =
      linkedProduct && payload.quantity && payload.quantity > 0
        ? roundStockQty(payload.quantity)
        : undefined;

    if (payload.type === 'sale' && linkedProduct && cleanQty && cleanQty > linkedProduct.quantity) {
      setUndoFeedback({
        type: 'error',
        message: `Insufficient stock: only ${linkedProduct.quantity} ${linkedProduct.unit} of ${linkedProduct.name} available.`,
      });
      return;
    }

    const snapshotUnitCost =
      payload.type === 'sale' &&
      linkedProduct &&
      cleanQty &&
      cleanQty > 0 &&
      typeof linkedProduct.costPrice === 'number' &&
      Number.isFinite(linkedProduct.costPrice) &&
      linkedProduct.costPrice >= 0
        ? Number(linkedProduct.costPrice.toFixed(2))
        : undefined;

    const newTx: Transaction = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: payload.type,
      amount: payload.amount,
      category: payload.category,
      description: payload.description,
      productId: linkedProduct?.id,
      itemName: linkedProduct?.name,
      quantity: cleanQty,
      unit: linkedProduct?.unit,
      unitCost: snapshotUnitCost,
      timestamp: new Date().toISOString(),
      source: 'manual',
    };

    const nextUndo: UndoAction = {
      label: `${payload.type === 'sale' ? 'Sale' : payload.type === 'purchase' ? 'Stock' : 'Expense'} ${formatINR(payload.amount)}`,
      addedTxId: newTx.id,
    };

    markDemoModifiedIfNeeded();
    setTransactions((prev) => [newTx, ...prev]);

    if (linkedProduct && cleanQty && cleanQty > 0) {
      const qtyDelta = payload.type === 'sale' ? -cleanQty : cleanQty;
      const { products: nextProducts, actualDelta } = applyStockDelta(
        products,
        linkedProduct.id,
        qtyDelta
      );
      if (actualDelta !== 0) {
        nextUndo.productQtyDelta = {
          productId: linkedProduct.id,
          inverseDelta: -actualDelta,
        };
      }
      setProducts(nextProducts);
    }

    setUndoFeedback(null);
    setUndoAction(nextUndo);
  };

  const handleDeleteTransaction = (id: string) => {
    const outcome = deleteTransactionSafely({
      transactions,
      products,
      creditEntries,
      transactionId: id,
    });
    if (!outcome) return;

    const revertedNames = outcome.revertedCredits
      .map((snap) => creditEntries.find((c) => c.id === snap.creditId)?.partyName)
      .filter((name): name is string => Boolean(name));

    const nextUndo: UndoAction = {
      label:
        revertedNames.length > 0
          ? `Deleted settlement (${revertedNames.join(', ')} reverted to Pending Udhaar)`
          : `Deleted ${outcome.deletedTx.tx.description}`,
      deletedTx: outcome.deletedTx,
      productQtyDelta: outcome.productQtyDelta,
      revertedCredits:
        outcome.revertedCredits.length > 0 ? outcome.revertedCredits : undefined,
    };

    markDemoModifiedIfNeeded();
    setProducts(outcome.products);
    setCreditEntries(outcome.creditEntries);
    setTransactions(outcome.transactions);
    setUndoFeedback(
      revertedNames.length > 0
        ? {
            type: 'success',
            message: `Deleted settlement transaction and reverted ${revertedNames.join(', ')}'s Udhaar back to Pending.`,
          }
        : null
    );
    setUndoAction(nextUndo);
  };

  const handleAdjustQuantity = (productId: string, delta: number) => {
    markDemoModifiedIfNeeded();
    setProducts((prev) => applyStockDelta(prev, productId, delta).products);
  };

  const handleSaveProduct = (
    data: Omit<Product, 'id' | 'updatedAt' | 'aliases'> & { id?: string }
  ): { ok: true } | { ok: false; error: string } => {
    const result = saveProductSafely(products, data);
    if (!result.ok) {
      return { ok: false, error: result.error };
    }
    markDemoModifiedIfNeeded();
    setUndoFeedback(null);
    setProducts(result.products);
    return { ok: true };
  };

  const handleDeleteProduct = (productId: string) => {
    const index = products.findIndex((p) => p.id === productId);
    if (index === -1) return;
    const target = products[index];

    markDemoModifiedIfNeeded();
    setUndoFeedback(null);
    setUndoAction({
      label: `Deleted ${target.name}`,
      deletedProduct: { product: target, index },
    });
    setProducts((prev) => prev.filter((p) => p.id !== productId));
  };

  const resetAssistantTransientState = () => {
    setAssistantContext({});
    setAssistantLog([]);
    setAssistantPendingOutcome(null);
    setAssistantLastOutcome(null);
    setShopResetNonce((n) => n + 1);
  };

  const handleResetSampleData = () => {
    const demoState = buildResetDemoState();
    skipNextAutoWriteRef.current = true;
    setTransactions(demoState.transactions);
    setProducts(demoState.products);
    setCreditEntries(demoState.creditEntries);
    setIsDemoData(demoState.isDemoData);
    setHasMixedDemoData(demoState.hasMixedDemoData);
    setCorruptedRecords([]);
    setProtectedStorageKeys([]);
    setUndoAction(null);
    setUndoFeedback(null);
    resetAssistantTransientState();
    enqueueIndexedDbWrite(
      {
        products: demoState.products,
        transactions: demoState.transactions,
        creditEntries: demoState.creditEntries,
        isDemoData: demoState.isDemoData,
        hasMixedDemoData: demoState.hasMixedDemoData,
        speechLang,
      },
      {
        markMigrationCompleted: true,
        source: 'recovery_action',
        legacySnapshotPresent: hasLegacySnapshot,
      }
    );
  };

  const handleStartEmptyShop = () => {
    const emptyState = buildEmptyShopState();
    skipNextAutoWriteRef.current = true;
    setTransactions(emptyState.transactions);
    setProducts(emptyState.products);
    setCreditEntries(emptyState.creditEntries);
    setIsDemoData(emptyState.isDemoData);
    setHasMixedDemoData(emptyState.hasMixedDemoData);
    setCorruptedRecords([]);
    setProtectedStorageKeys([]);
    setUndoAction(null);
    setUndoFeedback({
      type: 'success',
      message: 'Started fresh with an empty shop. All sample and local records were cleared.',
    });
    resetAssistantTransientState();
    enqueueIndexedDbWrite(
      {
        products: emptyState.products,
        transactions: emptyState.transactions,
        creditEntries: emptyState.creditEntries,
        isDemoData: emptyState.isDemoData,
        hasMixedDemoData: emptyState.hasMixedDemoData,
        speechLang,
      },
      {
        markMigrationCompleted: true,
        source: 'recovery_action',
        legacySnapshotPresent: hasLegacySnapshot,
      }
    );
  };

  const handleConfirmRecoverValid = () => {
    skipNextAutoWriteRef.current = true;
    setCorruptedRecords([]);
    setProtectedStorageKeys([]);
    setUndoFeedback({
      type: 'success',
      message: 'Recovered valid local records and unlocked IndexedDB storage saving.',
    });
    enqueueIndexedDbWrite(
      {
        products,
        transactions,
        creditEntries,
        isDemoData,
        hasMixedDemoData,
        speechLang,
      },
      {
        markMigrationCompleted: true,
        source: 'recovery_action',
        legacySnapshotPresent: hasLegacySnapshot,
      }
    );
  };

  const handleDownloadCorruptedRaw = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      note: 'Preserved raw browser storage entries detected as malformed by Bol Sakhi',
      records: corruptedRecords,
    };
    triggerFileDownload(
      `bol-sakhi-corrupted-raw-${getDateStamp()}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const handleExportBackup = (): { ok: true; exportedAt: string } | { ok: false; error: string } => {
    const payload = createBackupPayload({
      products,
      transactions,
      creditEntries,
      speechLang,
      isDemoData,
    });
    const downloadRes = triggerFileDownload(
      `bol-sakhi-backup-${getDateStamp()}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    if (!downloadRes.ok) {
      return downloadRes;
    }
    setLastBackupAt(payload.exportedAt);
    return { ok: true, exportedAt: payload.exportedAt };
  };

  const handleExportCsv = (): { ok: true } | { ok: false; error: string } => {
    const csv = generateTransactionsCsv(transactions);
    return triggerFileDownload(
      `bol-sakhi-transactions-${getDateStamp()}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
  };

  const handleRestoreBackup = (backup: BolSakhiBackup) => {
    const nextCredits = backup.creditEntries ?? [];
    skipNextAutoWriteRef.current = true;
    setProducts(backup.products);
    setTransactions(backup.transactions);
    setCreditEntries(nextCredits);
    setSpeechLang(backup.settings.speechLang);
    setIsDemoData(backup.settings.isDemoData);
    setHasMixedDemoData(false);
    setCorruptedRecords([]);
    setProtectedStorageKeys([]);
    setUndoAction(null);
    setUndoFeedback(null);
    resetAssistantTransientState();
    enqueueIndexedDbWrite(
      {
        products: backup.products,
        transactions: backup.transactions,
        creditEntries: nextCredits,
        isDemoData: backup.settings.isDemoData,
        hasMixedDemoData: false,
        speechLang: backup.settings.speechLang,
      },
      {
        markMigrationCompleted: true,
        source: 'backup_restore',
        legacySnapshotPresent: hasLegacySnapshot,
      }
    );
  };

  if (!storageReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F5EF] text-[#202824] px-4">
        <div
          role="status"
          aria-live="polite"
          className="card-luxury rounded-2xl px-6 py-7 max-w-sm w-full text-center space-y-3"
        >
          <span
            aria-hidden="true"
            className="mx-auto w-11 h-11 rounded-2xl bg-[#173F35] ring-1 ring-[#B79A62]/70 flex items-center justify-center font-display text-lg font-bold text-[#F7F5EF] shadow-xs"
          >
            ₹
          </span>
          <h1 className="font-display text-lg font-semibold text-[#173F35]">Bol Sakhi</h1>
          <p className="text-xs sm:text-sm text-[#525E57]">
            Preparing your offline shop ledger and verifying local records...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F5EF] text-[#202824]">
      {/* Top Bar: Clean 3-Zone Quiet Luxury Header */}
      <header className="bg-[#F7F5EF]/95 backdrop-blur-md border-b border-[#E7E1D6] sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-15 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand Wordmark + Monogram */}
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="min-h-[44px] inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer text-left"
          >
            <span
              aria-hidden="true"
              className="w-8 h-8 rounded-xl bg-[#173F35] ring-1 ring-[#B79A62]/70 flex items-center justify-center font-display text-sm font-bold text-[#F7F5EF] shadow-2xs"
            >
              ₹
            </span>
            <span className="flex flex-col">
              <span className="font-display text-base sm:text-lg font-bold tracking-tight text-[#173F35] leading-none">
                Bol Sakhi
              </span>
              <span className="hidden sm:inline text-xs font-medium text-[#525E57] leading-tight mt-0.5">
                Your Sakhi
              </span>
            </span>
          </button>

          {/* Zone 2: Primary Nav Links (Desktop) */}
          <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-7">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative min-h-[44px] py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-ui cursor-pointer ${
                    isActive ? 'text-[#173F35] font-semibold' : 'text-[#525E57] hover:text-[#202824]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#173F35] rounded-full"
                    >
                      <span className="block mx-auto w-3 h-0.5 bg-[#B79A62] rounded-full" />
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact className="hidden sm:inline-flex" />
            <button
              type="button"
              onClick={() => setQuickEntryOpen(true)}
              className="min-h-[44px] px-3.5 sm:px-4 py-2 inline-flex items-center gap-1.5 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-xs sm:text-sm font-medium shadow-xs whitespace-nowrap shrink-0 transition-ui cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#DCE7DF]" />
              <span>Quick Entry</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-24 md:pb-12">
        {corruptedRecords.length > 0 && (
          <div
            role="alert"
            className="mb-6 p-4 sm:p-5 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-[#7F1D1D] space-y-3"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#B91C1C] shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs sm:text-sm">
                <p className="font-semibold">
                  Browser Storage Data Issue Detected — Original Stored Data Preserved
                </p>
                <p>
                  Bol Sakhi detected malformed data in:{' '}
                  <strong>{corruptedRecords.map((r) => r.label).join(', ')}</strong>. To protect
                  recoverable records, automatic saving to those keys is paused and your original
                  stored browser data has <strong>not</strong> been overwritten.
                </p>
                <ul className="list-disc pl-5 space-y-0.5 text-xs">
                  {corruptedRecords.map((rec) => (
                    <li key={rec.storageKey}>
                      {rec.label}:{' '}
                      {rec.reason === 'invalid_json'
                        ? 'Unreadable JSON format'
                        : rec.reason === 'invalid_format'
                        ? 'Unexpected non-list format'
                        : `${rec.validCount} valid items found, ${rec.droppedCount} invalid items skipped`}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:pl-8">
              <button
                type="button"
                onClick={handleDownloadCorruptedRaw}
                className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#FCA5A5] text-xs font-medium text-[#7F1D1D] hover:bg-[#FEE2E2] transition-ui cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Raw Stored Data</span>
              </button>

              {corruptedRecords.some((r) => r.validCount > 0) && (
                <button
                  type="button"
                  onClick={() => setStorageConfirmAction('recover_valid')}
                  className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-xs font-medium text-white transition-ui cursor-pointer"
                >
                  <span>Keep Recovered Valid Records</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setStorageConfirmAction('empty')}
                className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-xs font-medium text-white transition-ui cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Reset to Empty Shop</span>
              </button>

              <button
                type="button"
                onClick={() => setStorageConfirmAction('demo')}
                className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#E7E1D6] text-xs font-medium text-[#202824] hover:bg-[#F7F5EF] transition-ui cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Demo Data</span>
              </button>
            </div>
          </div>
        )}

        {storageWriteError && (
          <div className="mb-6">
            <FeedbackBanner
              tone="warning"
              role="alert"
              title="Changes May Not Persist to IndexedDB Storage"
              message={storageWriteError}
              onDismiss={() => setStorageWriteError(null)}
              dismissLabel="Dismiss storage warning"
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  {migrationStatus === 'failed' && (
                    <button
                      type="button"
                      disabled={isRetryingMigration}
                      onClick={() => void handleRetryMigration()}
                      className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl border border-[#B79A62] bg-white hover:bg-[#F7F5EF] text-[#173F35] text-xs font-medium transition-ui cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isRetryingMigration ? 'animate-spin' : ''}`}
                      />
                      <span>{isRetryingMigration ? 'Retrying...' : 'Retry Storage'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      handleExportBackup();
                    }}
                    className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-xs font-medium transition-ui cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Backup</span>
                  </button>
                </div>
              }
            />
          </div>
        )}

        {activeTab === 'dashboard' && (
          <DashboardView
            transactions={transactions}
            products={products}
            creditEntryCount={creditEntries.length}
            creditEntries={creditEntries}
            speechLang={speechLang}
            onSpeechLangChange={setSpeechLang}
            voiceReplyEnabled={voiceReplyEnabled}
            onVoiceReplyEnabledChange={setVoiceReplyEnabled}
            conversationContext={assistantContext}
            onConversationContextChange={setAssistantContext}
            conversationLog={assistantLog}
            onAppendConversation={handleAppendConversation}
            pendingOutcome={assistantPendingOutcome}
            onPendingOutcomeChange={setAssistantPendingOutcome}
            lastOutcome={assistantLastOutcome}
            onLastOutcomeChange={setAssistantLastOutcome}
            onParseCommand={handleParseCommand}
            onCommitOutcome={handleCommitOutcome}
            onUndoLast={handleUndoLast}
            canUndo={Boolean(undoAction)}
            lastUndoLabel={undoAction?.label || null}
            undoFeedback={undoFeedback}
            onDismissUndoFeedback={() => setUndoFeedback(null)}
            isDemoData={isDemoData}
            hasMixedDemoData={hasMixedDemoData}
            onResetSampleData={handleResetSampleData}
            onStartEmptyShop={handleStartEmptyShop}
            shopResetNonce={shopResetNonce}
            onNavigate={setActiveTab}
            onOpenQuickEntry={() => setQuickEntryOpen(true)}
            onExportBackup={handleExportBackup}
            lastBackupAt={lastBackupAt}
          />
        )}

        {activeTab === 'sales' && (
          <SalesView
            transactions={transactions}
            creditEntries={creditEntries}
            onDeleteTransaction={handleDeleteTransaction}
            onOpenQuickEntry={() => setQuickEntryOpen(true)}
            onExportCsv={handleExportCsv}
            onAddCreditEntry={(payload) =>
              handleAddCreditEntry({ ...payload, source: 'manual' })
            }
            onMarkCreditPaid={handleMarkCreditPaid}
            deletedTxUndoLabel={undoAction?.deletedTx ? undoAction.label : null}
            onUndoDeletedTx={handleUndoLast}
            undoFeedback={undoFeedback}
            onDismissUndoFeedback={() => setUndoFeedback(null)}
          />
        )}

        {activeTab === 'inventory' && (
          <InventoryView
            products={products}
            onAdjustQuantity={handleAdjustQuantity}
            onSaveProduct={handleSaveProduct}
            onDeleteProduct={handleDeleteProduct}
            deletedProductUndoLabel={undoAction?.deletedProduct ? undoAction.label : null}
            onUndoDeletedProduct={handleUndoLast}
            undoFeedback={undoFeedback}
            onDismissUndoFeedback={() => setUndoFeedback(null)}
          />
        )}

        {activeTab === 'insights' && (
          <InsightsView
            transactions={transactions}
            products={products}
            creditEntries={creditEntries}
            speechLang={speechLang}
            onSpeechLangChange={setSpeechLang}
            onQuickRestock={handleAdjustQuantity}
            onResetSampleData={handleResetSampleData}
            onStartEmptyShop={handleStartEmptyShop}
            creditEntryCount={creditEntries.length}
            onExportBackup={handleExportBackup}
            onExportCsv={handleExportCsv}
            onRestoreBackup={handleRestoreBackup}
            onNavigate={setActiveTab}
            onOpenQuickEntry={() => setQuickEntryOpen(true)}
          />
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation (4 tabs) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E7E1D6] shadow-[0_-4px_20px_-10px_rgba(32,40,36,0.12)]"
      >
        <div className="grid grid-cols-4 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 transition-ui cursor-pointer ${
                  isActive ? 'text-[#173F35]' : 'text-[#525E57] hover:text-[#202824]'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-10 h-0.5 bg-[#173F35] rounded-b-full"
                  >
                    <span className="block mx-auto w-3 h-0.5 bg-[#B79A62] rounded-full" />
                  </span>
                )}
                <Icon className="w-5 h-5" strokeWidth={isActive ? 2.25 : 1.75} />
                <span
                  className={`text-xs whitespace-nowrap leading-none ${
                    isActive ? 'font-semibold' : 'font-medium'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Manual Quick Entry Modal */}
      <QuickEntryModal
        isOpen={quickEntryOpen}
        onClose={() => setQuickEntryOpen(false)}
        products={products}
        onSubmitTransaction={handleAddManualTransaction}
      />

      <ConfirmDialog
        isOpen={storageConfirmAction !== null}
        title={
          storageConfirmAction === 'empty'
            ? 'Replace corrupted storage with an empty shop?'
            : storageConfirmAction === 'demo'
            ? 'Replace corrupted storage with sample demo data?'
            : 'Overwrite corrupted storage with recovered valid records?'
        }
        message={
          storageConfirmAction === 'empty'
            ? 'Download Raw Stored Data first if you want a copy of the malformed browser data. Confirming will clear the corrupted browser storage keys and start a clean empty shop.'
            : storageConfirmAction === 'demo'
            ? 'Download Raw Stored Data first if you want a copy of the malformed browser data. Confirming will overwrite the corrupted storage keys with sample kirana demo data.'
            : 'Download Raw Stored Data first if you want a copy of skipped entries. Confirming will save only the valid recovered items back to browser storage and resume normal saving.'
        }
        confirmLabel={
          storageConfirmAction === 'empty'
            ? 'Yes, Start Empty Shop'
            : storageConfirmAction === 'demo'
            ? 'Yes, Load Demo Data'
            : 'Yes, Save Valid Records'
        }
        tone={storageConfirmAction === 'recover_valid' ? 'warning' : 'danger'}
        onConfirm={() => {
          const action = storageConfirmAction;
          setStorageConfirmAction(null);
          if (action === 'empty') {
            handleStartEmptyShop();
          } else if (action === 'demo') {
            handleResetSampleData();
          } else if (action === 'recover_valid') {
            handleConfirmRecoverValid();
          }
        }}
        onCancel={() => setStorageConfirmAction(null)}
      />

      <OfflineIndicator />
    </div>
  );
}
