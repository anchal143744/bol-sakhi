import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Pencil,
  RotateCcw,
  Send,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import {
  CommandOutcome,
  ConversationContext,
  CreditDirection,
  ConversationTurn,
  SpeechLang,
  TransactionType,
  VoiceStatus,
} from '../types/business';
import { formatINR } from '../utils/formatters';
import { roundStockQty } from '../utils/inventoryIntegrity';
import {
  abortMicSession,
  BrowserSpeechRecognitionLike,
  cancelActiveSpeech,
  createMicSessionRuntime,
  isInsecureHttpOrigin,
  toggleMicSession,
} from '../utils/speechControl';
import {
  buildTransactionReviewSummary,
  prepareOutcomeForPipeline,
  shouldAcceptVoiceCommandEvent,
  VoiceSignature,
} from '../utils/voiceSafety';
import { useOnlineStatus } from '../utils/usePWAInstall';

declare global {
  interface Window {
    SpeechRecognition?: new () => BrowserSpeechRecognitionLike;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognitionLike;
  }
}

interface VoiceAssistantHubProps {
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
  onUndoLast?: () => void;
  canUndo: boolean;
  lastUndoLabel?: string | null;
  undoFeedback?: { type: 'success' | 'error'; message: string } | null;
  onDismissUndoFeedback?: () => void;
  shopResetNonce?: number;
}

const EXAMPLE_COMMANDS_EN = [
  'I sold goods worth 500 rupees',
  'Sold 2 kg rice',
  'How much did I sell today?',
  'What sold the most?',
  'How much rice is left?',
  'Pending credit',
  'Low stock items',
  'Gave 500 credit to Ramesh',
];

const EXAMPLE_COMMANDS_HI = [
  'Aaj 500 rupaye da samaan vechya',
  'Do kilo chawal vech ditta',
  'Ajj kinni sale hoi?',
  'Sabse zyada kya bika?',
  'Chawal kinne bache ne?',
  'Mere paise kitne pending hain?',
  'Kitna munafa hoya aaj?',
  'Ramesh ko 500 ka udhaar diya',
];

export const VoiceAssistantHub: React.FC<VoiceAssistantHubProps> = ({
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
  shopResetNonce = 0,
}) => {
  const [status, setStatus] = useState<VoiceStatus>(() =>
    pendingOutcome ? 'confirming' : lastOutcome ? (lastOutcome.ok ? 'completed' : 'error') : 'idle'
  );
  const [transcript, setTranscript] = useState<string>('');
  const [textInput, setTextInput] = useState<string>('');
  const [pendingType, setPendingType] = useState<TransactionType>(
    () => pendingOutcome?.newTransaction?.type ?? 'sale'
  );
  const [pendingAmount, setPendingAmount] = useState<string>(() =>
    pendingOutcome?.newTransaction ? String(pendingOutcome.newTransaction.amount) : ''
  );
  const [pendingPartyName, setPendingPartyName] = useState<string>(
    () => pendingOutcome?.udhaarDraft?.partyName ?? ''
  );
  const [pendingCreditAmount, setPendingCreditAmount] = useState<string>(() =>
    pendingOutcome?.udhaarDraft?.amount !== undefined ? String(pendingOutcome.udhaarDraft.amount) : ''
  );
  const [pendingCreditDirection, setPendingCreditDirection] = useState<CreditDirection>(
    () => pendingOutcome?.udhaarDraft?.direction ?? 'owed_to_shop'
  );
  const [pendingDeductStock, setPendingDeductStock] = useState<boolean>(false);
  const [pendingCommandText, setPendingCommandText] = useState<string>(
    () => pendingOutcome?.udhaarDraft?.rawCommand || ''
  );
  const [requireConfirmNextManual, setRequireConfirmNextManual] = useState<boolean>(false);
  const [micError, setMicError] = useState<string | null>(null);

  const micRuntimeRef = useRef(createMicSessionRuntime());
  const processingTimeoutRef = useRef<number | null>(null);
  const lastVoiceSignatureRef = useRef<VoiceSignature | null>(null);
  const committedPendingRef = useRef<WeakSet<CommandOutcome>>(new WeakSet());
  const confirmInFlightRef = useRef<boolean>(false);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const isOnline = useOnlineStatus();

  useEffect(() => {
    confirmInFlightRef.current = false;
  }, [pendingOutcome]);

  useEffect(() => {
    if (shopResetNonce === 0) return;
    abortMicSession(micRuntimeRef.current);
    setStatus('idle');
    setTranscript('');
    setTextInput('');
    setPendingCommandText('');
    setRequireConfirmNextManual(false);
    setPendingDeductStock(false);
    setMicError(null);
    lastVoiceSignatureRef.current = null;
    confirmInFlightRef.current = false;
  }, [shopResetNonce]);

  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : undefined;
  const isSecureMicOrigin =
    typeof window === 'undefined'
      ? true
      : !isInsecureHttpOrigin({
          protocol: window.location.protocol,
          hostname: window.location.hostname,
          isSecureContext: window.isSecureContext,
        });
  const isSpeechSupported = Boolean(SpeechRecognitionCtor);

  useEffect(() => {
    return () => {
      abortMicSession(micRuntimeRef.current);
      if (processingTimeoutRef.current) {
        window.clearTimeout(processingTimeoutRef.current);
      }
    };
  }, []);

  const speakResponse = (textToSpeak: string, lang: SpeechLang) => {
    if (!voiceReplyEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      utterance.lang = lang;
      utterance.rate = 0.96;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Speech synthesis failed silently; visual feedback remains complete
    }
  };

  const handleEditCommand = (rawCommandToEdit: string) => {
    const cleaned = rawCommandToEdit.trim();
    if (!cleaned) return;
    setTextInput(cleaned);
    setRequireConfirmNextManual(true);
    setMicError(null);
    onPendingOutcomeChange(null);
    setPendingCommandText('');
    setStatus('idle');
    window.requestAnimationFrame(() => {
      textInputRef.current?.focus();
    });
  };

  const runCommandPipeline = (
    rawText: string,
    source: 'voice' | 'manual',
    forceConfirmManual: boolean = false
  ) => {
    const cleaned = rawText.trim();
    if (!cleaned) return;

    if (source === 'voice') {
      if (status === 'processing') return;
      const dedupe = shouldAcceptVoiceCommandEvent(lastVoiceSignatureRef.current, cleaned);
      if (!dedupe.accepted) {
        return;
      }
      lastVoiceSignatureRef.current = dedupe.nextSignature;
    }

    setMicError(null);
    onPendingOutcomeChange(null);
    setStatus('processing');
    setTranscript(cleaned);

    if (processingTimeoutRef.current) {
      window.clearTimeout(processingTimeoutRef.current);
    }

    processingTimeoutRef.current = window.setTimeout(() => {
      const parsedOutcome = onParseCommand(cleaned, source, conversationContext);
      const { outcome, shouldConfirm } = prepareOutcomeForPipeline({
        outcome: parsedOutcome,
        source,
        requireMutationConfirmation: forceConfirmManual,
        recognizedCommand: cleaned,
      });
      const replyText = speechLang === 'hi-IN' ? outcome.hindiReply : outcome.spokenReply;

      if (outcome.updatedContext) {
        onConversationContextChange(outcome.updatedContext);
      }

      if (outcome.ok && shouldConfirm) {
        setPendingCommandText(cleaned);
        onPendingOutcomeChange(outcome);
        onLastOutcomeChange(null);
        setPendingDeductStock(false);
        if (outcome.udhaarDraft) {
          setPendingPartyName(outcome.udhaarDraft.partyName);
          setPendingCreditAmount(
            outcome.udhaarDraft.amount !== undefined ? String(outcome.udhaarDraft.amount) : ''
          );
          setPendingCreditDirection(outcome.udhaarDraft.direction);
          setPendingAmount('');
        } else if (outcome.newTransaction) {
          setPendingType(outcome.newTransaction.type);
          setPendingAmount(String(outcome.newTransaction.amount));
        } else {
          setPendingAmount('');
        }
        setStatus('confirming');
        onAppendConversation(cleaned, replyText, 'pending');
        speakResponse(replyText, speechLang);
        return;
      }

      if (outcome.ok && (outcome.newTransaction || outcome.inventoryDelta)) {
        onCommitOutcome(outcome);
        onAppendConversation(cleaned, replyText, 'recorded');
      } else if (outcome.ok) {
        onAppendConversation(cleaned, replyText, 'answered');
      } else {
        onAppendConversation(cleaned, replyText, 'info');
      }

      onLastOutcomeChange(outcome);
      setStatus(outcome.ok ? 'completed' : 'error');
      speakResponse(replyText, speechLang);
    }, 200);
  };

  const handleConfirmPending = (mode: 'normal' | 'use_available_stock' = 'normal') => {
    if (!pendingOutcome) return;
    if (confirmInFlightRef.current || committedPendingRef.current.has(pendingOutcome)) return;
    confirmInFlightRef.current = true;

    let finalOutcome: CommandOutcome = { ...pendingOutcome, requiresConfirmation: false };

    if (pendingOutcome.udhaarDraft) {
      const cleanParty = pendingPartyName.trim();
      const parsedCredit = parseFloat(pendingCreditAmount);
      if (!cleanParty || Number.isNaN(parsedCredit) || parsedCredit <= 0) {
        confirmInFlightRef.current = false;
        return;
      }
      const cleanCreditAmount = Number(parsedCredit.toFixed(2));
      const dirText =
        pendingCreditDirection === 'owed_to_shop'
          ? `${cleanParty} owes shop`
          : `Shop owes ${cleanParty}`;

      const draft = pendingOutcome.udhaarDraft;
      const canDeductStock = Boolean(
        pendingDeductStock &&
          pendingCreditDirection === 'owed_to_shop' &&
          draft.productId &&
          draft.quantity &&
          draft.quantity > 0 &&
          (draft.availableStock === undefined || draft.quantity <= draft.availableStock)
      );
      const stockDetailSuffix = canDeductStock
        ? ` · Deducted ${draft.quantity} ${draft.unit} ${draft.productName} from stock`
        : draft.quantity
        ? ' · Inventory unchanged'
        : '';

      finalOutcome = {
        ...finalOutcome,
        intent: 'udhaar',
        title: `Udhaar saved: ${formatINR(cleanCreditAmount)} (${cleanParty})`,
        detail: `${dirText} · Saved to Udhaar Khata (kept separate from Sales & Expenses)${stockDetailSuffix}.`,
        spokenReply: `Saved Udhaar of ${cleanCreditAmount} rupees for ${cleanParty}.${
          canDeductStock
            ? ` Deducted ${draft.quantity} ${draft.unit} of ${draft.productName} from inventory.`
            : ''
        }`,
        hindiReply: `${cleanParty} ke liye ${cleanCreditAmount} rupaye ka udhaar Khata mein save kar diya gaya.${
          canDeductStock
            ? ` ${draft.productName} stock mein se ${draft.quantity} ${draft.unit} kam kar diya gaya.`
            : ''
        }`,
        udhaarDraft: {
          ...draft,
          partyName: cleanParty,
          amount: cleanCreditAmount,
          direction: pendingCreditDirection,
          deductStock: canDeductStock,
        },
        updatedContext: {
          lastIntent: 'udhaar',
          lastAmount: cleanCreditAmount,
          lastTimestamp: Date.now(),
        },
      };
    } else if (pendingOutcome.newTransaction) {
      const parsedAmount = parseFloat(pendingAmount);
      if (mode === 'normal' && (Number.isNaN(parsedAmount) || parsedAmount <= 0)) {
        confirmInFlightRef.current = false;
        return;
      }
      const finalAmount =
        !Number.isNaN(parsedAmount) && parsedAmount > 0
          ? Number(parsedAmount.toFixed(2))
          : pendingOutcome.newTransaction.amount;

      const typeChanged = pendingType !== pendingOutcome.newTransaction.type;
      const amountChanged = finalAmount !== pendingOutcome.newTransaction.amount;
      const nextCategory = !typeChanged
        ? pendingOutcome.newTransaction.category
        : pendingType === 'sale'
        ? 'Daily Counter Sale'
        : pendingType === 'purchase'
        ? 'Stock Purchase'
        : 'Shop Expense';

      let nextDescription = pendingOutcome.newTransaction.description;
      if (!pendingOutcome.newTransaction.itemName && (typeChanged || amountChanged)) {
        nextDescription =
          pendingType === 'sale'
            ? `Counter sale (${formatINR(finalAmount)})`
            : pendingType === 'purchase'
            ? `Stock purchase (${formatINR(finalAmount)})`
            : `Shop expense (${formatINR(finalAmount)})`;
      }

      let updatedTx = {
        ...pendingOutcome.newTransaction,
        type: pendingType,
        amount: finalAmount,
        category: nextCategory,
        description: nextDescription,
        unitCost: pendingType === 'sale' ? pendingOutcome.newTransaction.unitCost : undefined,
      };

      let updatedDelta = pendingType === 'expense' ? undefined : pendingOutcome.inventoryDelta;

      if (mode === 'use_available_stock' && pendingOutcome.insufficientStock) {
        const info = pendingOutcome.insufficientStock;
        const adjustedQty = roundStockQty(info.availableQty);
        if (adjustedQty <= 0) {
          confirmInFlightRef.current = false;
          return;
        }
        const calculatedAmount = Number((adjustedQty * info.pricePerUnit).toFixed(2));
        const adjustedAmount = calculatedAmount > 0 ? calculatedAmount : finalAmount;
        if (adjustedAmount <= 0) {
          confirmInFlightRef.current = false;
          return;
        }
        updatedTx = {
          ...updatedTx,
          productId: info.productId,
          itemName: info.productName,
          unit: info.unit,
          amount: adjustedAmount,
          quantity: adjustedQty,
          description: `Sold ${adjustedQty} ${info.unit} ${info.productName}`,
        };
        updatedDelta = {
          productId: info.productId,
          productName: info.productName,
          unit: info.unit,
          quantityChange: -adjustedQty,
        };
      } else if (pendingOutcome.insufficientStock) {
        // Prevent inconsistent inventory deduction when stock is insufficient
        confirmInFlightRef.current = false;
        return;
      }

      const typeLabel =
        updatedTx.type === 'sale'
          ? 'Sale'
          : updatedTx.type === 'purchase'
          ? 'Stock purchase'
          : 'Expense';

      finalOutcome = {
        ...finalOutcome,
        intent: updatedTx.type,
        title: `${typeLabel} ${formatINR(updatedTx.amount)} recorded`,
        detail: `${updatedTx.description} · Category: ${updatedTx.category}`,
        spokenReply: `${typeLabel} of ${updatedTx.amount} rupees recorded.`,
        hindiReply: `${typeLabel === 'Sale' ? 'Sale' : typeLabel === 'Expense' ? 'Kharcha' : 'Stock khareed'} ₹${updatedTx.amount} record kar ditti.`,
        newTransaction: updatedTx,
        inventoryDelta: updatedDelta,
        updatedContext: {
          lastIntent: updatedTx.type,
          lastAmount: updatedTx.amount,
          lastProductId: updatedTx.productId,
          lastCategory: updatedTx.category,
          lastTimestamp: Date.now(),
        },
      };
    } else if (pendingOutcome.insufficientStock) {
      if (mode !== 'use_available_stock') {
        confirmInFlightRef.current = false;
        return;
      }
      const info = pendingOutcome.insufficientStock;
      const adjustedQty = roundStockQty(info.availableQty);
      if (adjustedQty <= 0) {
        confirmInFlightRef.current = false;
        return;
      }
      finalOutcome = {
        ...finalOutcome,
        title: `Reduced ${info.productName} by ${adjustedQty} ${info.unit}`,
        detail: `New stock: 0 ${info.unit}`,
        spokenReply: `Reduced ${info.productName} by ${adjustedQty} ${info.unit}. Stock is now 0.`,
        hindiReply: `${info.productName} mein se ${adjustedQty} ${info.unit} kam kar diya gaya.`,
        inventoryDelta: {
          productId: info.productId,
          productName: info.productName,
          unit: info.unit,
          quantityChange: -adjustedQty,
        },
      };
    }

    committedPendingRef.current.add(pendingOutcome);
    onCommitOutcome(finalOutcome);
    if (finalOutcome.updatedContext) {
      onConversationContextChange(finalOutcome.updatedContext);
    }

    const replyText = speechLang === 'hi-IN' ? finalOutcome.hindiReply : finalOutcome.spokenReply;
    onAppendConversation('Confirmed', replyText, 'confirmed');
    speakResponse(replyText, speechLang);

    onPendingOutcomeChange(null);
    setPendingCommandText('');
    onLastOutcomeChange(finalOutcome);
    setStatus('completed');
  };

  const handleCancelPending = () => {
    confirmInFlightRef.current = false;
    onPendingOutcomeChange(null);
    setPendingCommandText('');
    setStatus('idle');
    onAppendConversation(
      'Cancelled',
      speechLang === 'hi-IN'
        ? 'Theek hai, yeh entry darj nahi ki gayi.'
        : 'Cancelled. Nothing was recorded.',
      'cancelled'
    );
  };

  const handleToggleListening = () => {
    toggleMicSession({
      runtime: micRuntimeRef.current,
      SpeechRecognitionCtor,
      speechSynthesis: typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null,
      lang: speechLang,
      isListening: status === 'listening',
      isProcessing: status === 'processing',
      isSecureOrigin: isSecureMicOrigin,
      onUnsupported: (msg) => {
        setMicError(msg);
        setStatus('error');
      },
      onStart: () => {
        setMicError(null);
        setRequireConfirmNextManual(false);
        onLastOutcomeChange(null);
        onPendingOutcomeChange(null);
        setPendingCommandText('');
        setTranscript('');
        setStatus('listening');
      },
      onTranscript: (text) => setTranscript(text),
      onError: (message, nextStatus) => {
        if (message) {
          setMicError(message);
        }
        setStatus(nextStatus);
      },
      onEnd: (finalText) => {
        if (finalText) {
          runCommandPipeline(finalText, 'voice');
        } else {
          setStatus((prev) => (prev === 'listening' ? 'idle' : prev));
        }
      },
      onStartFailure: (message) => {
        setMicError(message);
        setStatus('error');
      },
    });
  };

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput.trim() || status === 'processing') return;
    const cmd = textInput.trim();
    const shouldConfirmEdited = requireConfirmNextManual;
    setRequireConfirmNextManual(false);
    setTextInput('');
    runCommandPipeline(cmd, 'manual', shouldConfirmEdited);
  };

  const examples = speechLang === 'hi-IN' ? EXAMPLE_COMMANDS_HI : EXAMPLE_COMMANDS_EN;

  const visualState: VoiceStatus = micError
    ? 'error'
    : pendingOutcome
    ? 'confirming'
    : status;

  const statusMeta: Record<
    VoiceStatus,
    { label: string; hint: string; labelColor: string; stageClass: string }
  > = {
    idle: {
      label: speechLang === 'hi-IN' ? 'बोलने के लिए माइक दबाएं' : 'Tap microphone & speak',
      hint:
        speechLang === 'hi-IN'
          ? 'बिक्री, स्टॉक, खर्च या उधार — जो चाहें बोलें या लिखें'
          : 'Speak naturally in English, Hindi, Hinglish, or Punjabi',
      labelColor: 'text-[#202824]',
      stageClass: 'bg-gradient-to-b from-[#F7F5EF] to-[#DCE7DF]/35 border-[#E7E1D6]',
    },
    listening: {
      label: speechLang === 'hi-IN' ? 'सुन रही हूँ... बोलें' : 'Listening... Speak now',
      hint:
        speechLang === 'hi-IN'
          ? 'रोकने के लिए माइक दोबारा दबाएं'
          : 'Tap the button again when you finish speaking',
      labelColor: 'text-[#B91C1C]',
      stageClass: 'bg-[#FEF2F2]/65 border-[#FECACA]',
    },
    processing: {
      label: speechLang === 'hi-IN' ? 'समझ रही हूँ...' : 'Processing command...',
      hint:
        speechLang === 'hi-IN'
          ? 'आपके हिसाब और स्टॉक से मिलाया जा रहा है'
          : 'Matching amounts, products, and shop context',
      labelColor: 'text-[#173F35]',
      stageClass: 'bg-[#DCE7DF]/45 border-[#B7D0BE]',
    },
    confirming: {
      label: speechLang === 'hi-IN' ? 'कृपया विवरण जांचें और पुष्टि करें' : 'Confirmation required',
      hint:
        speechLang === 'hi-IN'
          ? 'सेव करने से पहले नीचे दिए गए विवरण जांच लें'
          : 'Review and confirm the detected details below before saving',
      labelColor: 'text-[#92400E]',
      stageClass: 'bg-[#FFFBEB]/75 border-[#E5C97B]',
    },
    completed: {
      label: speechLang === 'hi-IN' ? 'पूरा हुआ' : 'Recorded & updated',
      hint:
        speechLang === 'hi-IN'
          ? 'आप चाहें तो तुरंत Undo कर सकते हैं'
          : 'Ready for your next command — or undo below if needed',
      labelColor: 'text-[#173F35]',
      stageClass: 'bg-[#DCE7DF]/45 border-[#B7D0BE]',
    },
    error: {
      label: speechLang === 'hi-IN' ? 'समझ नहीं आया — दोबारा प्रयास करें' : 'Could not complete command',
      hint:
        speechLang === 'hi-IN'
          ? 'नीचे दिए उदाहरण आज़माएं या साफ़ शब्दों में लिखें'
          : 'Check the message below or try one of the quick sample phrases',
      labelColor: 'text-[#B91C1C]',
      stageClass: 'bg-[#FEF2F2]/60 border-[#FECACA]',
    },
  };

  const activeMeta = statusMeta[visualState];

  return (
    <section
      aria-label="Voice Assistant"
      className="relative card-luxury-elevated rounded-3xl p-5 sm:p-7 space-y-5 overflow-hidden"
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-8 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#B79A62] to-transparent"
      />

      {/* Top Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E7E1D6]">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-lg sm:text-xl font-semibold text-[#202824] tracking-tight">
              Ask Bol Sakhi
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-[#DCE7DF]/70 text-[#173F35] text-xs font-semibold">
              Voice Sakhi
            </span>
          </div>
          <p className="text-xs sm:text-sm text-[#525E57] mt-1">
            Record sales, expenses, stock updates, Udhaar, or check profit in your language
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Voice recognition language"
            className="inline-flex items-center p-1 bg-[#F7F5EF] border border-[#E7E1D6] rounded-xl"
          >
            <button
              type="button"
              onClick={() => onSpeechLangChange('en-IN')}
              className={`min-h-[44px] px-3.5 py-1.5 text-xs font-medium rounded-lg transition-ui whitespace-nowrap shrink-0 cursor-pointer ${
                speechLang === 'en-IN'
                  ? 'bg-white text-[#173F35] font-semibold shadow-xs'
                  : 'text-[#525E57] hover:text-[#202824]'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => onSpeechLangChange('hi-IN')}
              className={`min-h-[44px] px-3.5 py-1.5 text-xs font-medium rounded-lg transition-ui whitespace-nowrap shrink-0 cursor-pointer ${
                speechLang === 'hi-IN'
                  ? 'bg-white text-[#173F35] font-semibold shadow-xs'
                  : 'text-[#525E57] hover:text-[#202824]'
              }`}
            >
              हिन्दी / Hinglish
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !voiceReplyEnabled;
              if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                cancelActiveSpeech(window.speechSynthesis);
              }
              onVoiceReplyEnabledChange(next);
            }}
            title={voiceReplyEnabled ? 'Mute spoken replies' : 'Enable spoken replies'}
            aria-label={voiceReplyEnabled ? 'Mute spoken replies' : 'Enable spoken replies'}
            className="min-h-[44px] min-w-[44px] px-3.5 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E7E1D6] bg-[#F7F5EF] text-xs font-medium text-[#202824] hover:bg-[#DCE7DF]/45 transition-ui whitespace-nowrap shrink-0 cursor-pointer"
          >
            {voiceReplyEnabled ? (
              <>
                <Volume2 className="w-4 h-4 text-[#173F35]" />
                <span className="hidden sm:inline">Voice Reply On</span>
              </>
            ) : (
              <>
                <VolumeX className="w-4 h-4 text-[#525E57]" />
                <span className="hidden sm:inline">Muted</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Central Microphone Stage with 6 Distinct Visual States */}
      <div
        className={`rounded-2xl border px-4 py-6 sm:px-6 sm:py-7 flex flex-col items-center text-center transition-ui ${activeMeta.stageClass}`}
      >
        <div className="relative flex items-center justify-center">
          {visualState === 'listening' && (
            <>
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full bg-[#B91C1C]/20 animate-voice-ring"
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full bg-[#B91C1C]/15 animate-voice-ring-delayed"
              />
            </>
          )}

          <button
            type="button"
            onClick={handleToggleListening}
            aria-label={status === 'listening' ? 'Stop listening' : 'Start voice command'}
            className={`relative z-10 w-20 h-20 sm:w-24 sm:h-24 rounded-full flex items-center justify-center transition-ui active:scale-95 cursor-pointer ${
              visualState === 'listening'
                ? 'bg-[#B91C1C] text-white shadow-lg shadow-[#B91C1C]/25 ring-2 ring-[#B91C1C]/35 ring-offset-4 ring-offset-[#FEF2F2]'
                : visualState === 'processing'
                ? 'bg-[#173F35] text-white ring-2 ring-[#B79A62]/80 ring-offset-4 ring-offset-[#F7F5EF]'
                : visualState === 'confirming'
                ? 'bg-[#92400E] hover:bg-[#78350F] text-white ring-2 ring-[#B79A62] ring-offset-4 ring-offset-[#FFFBEB]'
                : visualState === 'error'
                ? 'bg-[#173F35] hover:bg-[#12332B] text-white ring-4 ring-[#FECACA]'
                : isSpeechSupported
                ? 'bg-[#173F35] hover:bg-[#12332B] text-[#F7F5EF] ring-2 ring-[#B79A62]/70 ring-offset-4 ring-offset-[#F7F5EF] shadow-lg shadow-[#173F35]/20'
                : 'bg-[#E7E1D6] text-[#434E48]'
            }`}
          >
            {visualState === 'processing' ? (
              <Loader2 className="w-8 h-8 sm:w-9 sm:h-9 animate-spin" />
            ) : visualState === 'listening' ? (
              <MicOff className="w-8 h-8 sm:w-9 sm:h-9" />
            ) : visualState === 'confirming' ? (
              <AlertTriangle className="w-8 h-8 sm:w-9 sm:h-9" />
            ) : visualState === 'completed' ? (
              <CheckCircle2 className="w-8 h-8 sm:w-9 sm:h-9" />
            ) : (
              <Mic className="w-8 h-8 sm:w-9 sm:h-9" />
            )}
          </button>
        </div>

        <p className={`mt-5 text-sm sm:text-base font-semibold ${activeMeta.labelColor}`}>
          {activeMeta.label}
        </p>
        <p className="mt-1 text-xs text-[#525E57] max-w-md">{activeMeta.hint}</p>

        {visualState === 'processing' && (
          <div
            aria-hidden="true"
            className="mt-3 w-40 h-1 rounded-full bg-[#DCE7DF] overflow-hidden"
          >
            <div className="w-1/2 h-full rounded-full bg-[#173F35] animate-processing-bar" />
          </div>
        )}

        {!isSecureMicOrigin ? (
          <p className="mt-2.5 text-xs text-[#525E57] max-w-lg">
            Voice microphone requires HTTPS or localhost (unavailable on plain HTTP network addresses) — type your command in the box below.
          </p>
        ) : !isSpeechSupported ? (
          <p className="mt-2.5 text-xs text-[#525E57] max-w-lg">
            Voice recognition is unsupported in this browser — type your command in the box below.
          </p>
        ) : !isOnline ? (
          <p
            role="status"
            className="mt-3 inline-flex items-start gap-2 rounded-xl bg-[#FFFBEB] border border-[#E5C97B] px-3.5 py-2 text-xs text-[#78350F] max-w-lg text-left"
          >
            <WifiOff className="w-4 h-4 text-[#92400E] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {speechLang === 'hi-IN'
                ? 'आप अभी ऑफलाइन हैं — ब्राउज़र वॉइस पहचान के लिए इंटरनेट ज़रूरी है। नीचे कमांड टाइप करें या उदाहरण चुनें; आपका हिसाब ऑफलाइन भी सुरक्षित सेव होगा।'
                : 'You are offline — browser speech recognition needs an internet connection. Type commands below or tap examples; your records save locally offline.'}
            </span>
          </p>
        ) : null}

        {transcript && (
          <div className="mt-4 w-full max-w-xl px-4 py-2.5 rounded-xl bg-white border border-[#E7E1D6] flex flex-wrap items-center justify-between gap-2 text-left shadow-2xs">
            <p className="text-xs sm:text-sm text-[#434E48] min-w-0 flex-1">
              <span className="font-semibold text-[#202824]">
                {speechLang === 'hi-IN' ? 'सुना गया:' : 'Heard:'}
              </span>{' '}
              &ldquo;{transcript}&rdquo;
            </p>
            <button
              type="button"
              onClick={() => handleEditCommand(transcript)}
              className="min-h-[44px] px-3.5 py-1.5 inline-flex items-center gap-1.5 rounded-xl border border-[#E7E1D6] bg-[#F7F5EF] hover:bg-[#DCE7DF]/50 text-xs font-semibold text-[#173F35] whitespace-nowrap shrink-0 transition-ui cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Edit</span>
            </button>
          </div>
        )}

        {micError && (
          <div
            role="alert"
            className="mt-4 w-full max-w-xl flex items-start gap-3 p-3.5 rounded-xl bg-white border border-[#FECACA] text-left"
          >
            <AlertCircle className="w-5 h-5 text-[#B91C1C] shrink-0 mt-0.5" />
            <p className="text-xs sm:text-sm text-[#7F1D1D]">{micError}</p>
          </div>
        )}

        {/* Confirmation Card for Voice Mutations, Ambiguous Entries, Udhaar, or Insufficient-Stock */}
        {pendingOutcome && !micError && (() => {
          const reviewSummary = buildTransactionReviewSummary(
            pendingOutcome,
            pendingCommandText || transcript
          );
          return (
          <div className="mt-5 w-full max-w-xl p-4 sm:p-5 rounded-2xl bg-white border border-[#B79A62] shadow-md text-left space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#92400E] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#202824]">{pendingOutcome.title}</p>
                <p className="text-xs sm:text-sm text-[#5C4415] mt-0.5">
                  {pendingOutcome.ambiguityReason || pendingOutcome.detail}
                </p>
                <p className="mt-2 text-xs text-[#434E48] bg-[#F7F5EF] border border-[#E7E1D6] rounded-xl px-3 py-2">
                  <span className="font-semibold text-[#202824]">Recognized command:</span>{' '}
                  &ldquo;{reviewSummary.recognizedCommand}&rdquo;
                </p>
              </div>
            </div>

            {pendingOutcome.udhaarDraft && (
              <div className="pt-3 border-t border-[#E7E1D6] space-y-3">
                <p className="text-xs font-medium text-[#5C4415] bg-[#FFFBEB] border border-[#E5C97B] rounded-xl px-3 py-2">
                  Udhaar safety: this will NOT be added to Shop Expenses or Today&apos;s Sales. Review
                  details before saving to Udhaar Khata.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label htmlFor="udhaar-party" className="text-[#434E48] font-medium block mb-1">
                      Customer / Supplier Name
                    </label>
                    <input
                      id="udhaar-party"
                      type="text"
                      value={pendingPartyName}
                      onChange={(e) => setPendingPartyName(e.target.value)}
                      placeholder="e.g. Ramesh"
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl input-luxury text-base sm:text-sm font-medium"
                    />
                  </div>

                  <div>
                    <label htmlFor="udhaar-amount" className="text-[#434E48] font-medium block mb-1">
                      Udhaar Amount (₹)
                    </label>
                    <input
                      id="udhaar-amount"
                      type="number"
                      inputMode="decimal"
                      min="0.01"
                      step="any"
                      value={pendingCreditAmount}
                      onChange={(e) => setPendingCreditAmount(e.target.value)}
                      placeholder="Enter ₹ amount"
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl input-luxury font-mono-num text-base sm:text-sm font-semibold"
                    />
                  </div>
                </div>

                <div>
                  <p className="text-xs font-medium text-[#5C4415] mb-1.5">Credit Direction</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingCreditDirection('owed_to_shop')}
                      className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-medium border text-left transition-ui cursor-pointer ${
                        pendingCreditDirection === 'owed_to_shop'
                          ? 'bg-[#173F35] text-white border-[#173F35]'
                          : 'bg-[#F7F5EF] text-[#202824] border-[#E7E1D6] hover:bg-[#DCE7DF]/45'
                      }`}
                    >
                      Customer owes Shop (Lena hai)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingCreditDirection('owed_by_shop')}
                      className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-medium border text-left transition-ui cursor-pointer ${
                        pendingCreditDirection === 'owed_by_shop'
                          ? 'bg-[#173F35] text-white border-[#173F35]'
                          : 'bg-[#F7F5EF] text-[#202824] border-[#E7E1D6] hover:bg-[#DCE7DF]/45'
                      }`}
                    >
                      Shop owes Supplier (Dena hai)
                    </button>
                  </div>
                </div>

                <p className="text-xs text-[#5C4415]">
                  Captured command: &ldquo;{pendingOutcome.udhaarDraft.rawCommand}&rdquo;
                </p>

                {(pendingOutcome.udhaarDraft.productName ||
                  pendingOutcome.udhaarDraft.quantity !== undefined) && (
                  <div className="p-3 rounded-xl bg-[#F7F5EF] border border-[#E7E1D6] space-y-2 text-xs text-[#434E48]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong>Detected Item:</strong>{' '}
                        {pendingOutcome.udhaarDraft.productName || 'Item (not in inventory)'}
                      </span>
                      {pendingOutcome.udhaarDraft.quantity !== undefined && (
                        <span className="font-mono-num font-semibold text-[#202824]">
                          Qty: {pendingOutcome.udhaarDraft.quantity}{' '}
                          {pendingOutcome.udhaarDraft.unit || 'units'}
                        </span>
                      )}
                    </div>

                    {pendingOutcome.udhaarDraft.estimatedAmount &&
                      pendingOutcome.udhaarDraft.amount !== undefined && (
                        <p className="text-xs text-[#5C4415]">
                          Amount estimated from catalog selling rate — adjust above if needed.
                        </p>
                      )}

                    {pendingOutcome.udhaarDraft.productId &&
                    pendingOutcome.udhaarDraft.quantity !== undefined &&
                    pendingCreditDirection === 'owed_to_shop' ? (
                      pendingOutcome.udhaarDraft.availableStock !== undefined &&
                      pendingOutcome.udhaarDraft.quantity >
                        pendingOutcome.udhaarDraft.availableStock ? (
                        <p className="text-xs font-medium text-[#92400E]">
                          Only {pendingOutcome.udhaarDraft.availableStock}{' '}
                          {pendingOutcome.udhaarDraft.unit} in stock — inventory will NOT change
                          automatically.
                        </p>
                      ) : (
                        <div className="space-y-1">
                          <label className="flex items-start gap-2.5 cursor-pointer select-none min-h-[44px] py-1">
                            <input
                              type="checkbox"
                              checked={pendingDeductStock}
                              onChange={(e) => setPendingDeductStock(e.target.checked)}
                              className="mt-0.5 h-4 w-4 accent-[#173F35] rounded cursor-pointer"
                            />
                            <span className="font-medium text-[#202824]">
                              Also deduct {pendingOutcome.udhaarDraft.quantity}{' '}
                              {pendingOutcome.udhaarDraft.unit} from{' '}
                              {pendingOutcome.udhaarDraft.productName} stock
                              {pendingOutcome.udhaarDraft.availableStock !== undefined
                                ? ` (Available: ${pendingOutcome.udhaarDraft.availableStock} ${pendingOutcome.udhaarDraft.unit})`
                                : ''}
                            </span>
                          </label>
                          <p className="text-xs text-[#5C4415] pl-6">
                            {pendingDeductStock
                              ? `Confirmed: ${pendingOutcome.udhaarDraft.quantity} ${pendingOutcome.udhaarDraft.unit} will be deducted from inventory when saved.`
                              : 'Inventory will NOT automatically change unless checked above.'}
                          </p>
                        </div>
                      )
                    ) : (
                      <p className="text-xs text-[#5C4415]">
                        Inventory will NOT automatically change — only the Udhaar Khata record will
                        be saved.
                      </p>
                    )}
                  </div>
                )}

                {(!pendingPartyName.trim() ||
                  Number.isNaN(parseFloat(pendingCreditAmount)) ||
                  parseFloat(pendingCreditAmount) <= 0) && (
                  <p className="text-xs text-[#B91C1C]">
                    Enter both a customer/party name and an amount greater than ₹0 to save to Udhaar Khata.
                  </p>
                )}
              </div>
            )}

            {pendingOutcome.newTransaction && (
              <div className="pt-3 border-t border-[#E7E1D6] space-y-3">
                {!pendingOutcome.insufficientStock && !pendingOutcome.newTransaction.itemName && (
                  <div>
                    <p className="text-xs font-medium text-[#5C4415] mb-1.5">Transaction Type</p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'sale', label: 'Sale (+)' },
                          { id: 'purchase', label: 'Stock Buy (-)' },
                          { id: 'expense', label: 'Expense (-)' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPendingType(opt.id)}
                          className={`min-h-[44px] px-2 py-1.5 rounded-xl text-xs font-medium border transition-ui cursor-pointer ${
                            pendingType === opt.id
                              ? 'bg-[#173F35] text-white border-[#173F35]'
                              : 'bg-[#F7F5EF] text-[#202824] border-[#E7E1D6] hover:bg-[#DCE7DF]/45'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-[#525E57] block">Transaction Type</span>
                    <span className="font-semibold text-[#202824]">
                      {pendingType === 'sale'
                        ? 'Sale'
                        : pendingType === 'purchase'
                        ? 'Stock Purchase'
                        : 'Expense'}
                    </span>
                  </div>
                  <div>
                    <label htmlFor="confirm-amount" className="text-[#525E57] block">
                      Amount (₹)
                    </label>
                    <input
                      id="confirm-amount"
                      type="number"
                      inputMode="decimal"
                      min="0.01"
                      step="any"
                      value={pendingAmount}
                      onChange={(e) => setPendingAmount(e.target.value)}
                      className="mt-1 w-full min-h-[44px] px-2.5 py-1.5 rounded-xl input-luxury font-mono-num text-base sm:text-sm font-semibold"
                    />
                  </div>
                  <div>
                    <span className="text-[#525E57] block">Product Name</span>
                    <span className="font-medium text-[#202824]">
                      {pendingOutcome.newTransaction.itemName || 'General'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#525E57] block">
                      {pendingOutcome.newTransaction.quantity !== undefined ? 'Quantity' : 'Category'}
                    </span>
                    <span className="font-medium text-[#202824]">
                      {pendingOutcome.newTransaction.quantity !== undefined
                        ? `${pendingOutcome.newTransaction.quantity} ${pendingOutcome.newTransaction.unit || 'units'}`
                        : pendingType === pendingOutcome.newTransaction.type
                        ? pendingOutcome.newTransaction.category
                        : pendingType === 'sale'
                        ? 'Daily Counter Sale'
                        : pendingType === 'purchase'
                        ? 'Stock Purchase'
                        : 'Shop Expense'}
                    </span>
                  </div>
                </div>

                {pendingOutcome.inventoryDelta && pendingType !== 'expense' && (
                  <p className="text-xs text-[#434E48] bg-[#F7F5EF] border border-[#E7E1D6] rounded-xl px-3 py-2">
                    <strong>Stock impact:</strong>{' '}
                    <span className="font-mono-num font-semibold text-[#202824]">
                      {pendingOutcome.inventoryDelta.quantityChange > 0 ? '+' : ''}
                      {pendingOutcome.inventoryDelta.quantityChange} {pendingOutcome.inventoryDelta.unit}
                    </span>{' '}
                    {pendingOutcome.inventoryDelta.productName}
                  </p>
                )}

                {!pendingOutcome.insufficientStock &&
                  (Number.isNaN(parseFloat(pendingAmount)) || parseFloat(pendingAmount) <= 0) && (
                    <p className="text-xs text-[#B91C1C]">
                      Enter an amount greater than ₹0 to confirm.
                    </p>
                  )}
              </div>
            )}

            {reviewSummary.isStockOnly && pendingOutcome.inventoryDelta && (
              <div className="pt-3 border-t border-[#E7E1D6] grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-[#525E57] block">Transaction Type</span>
                  <span className="font-semibold text-[#202824]">
                    {reviewSummary.transactionTypeLabel}
                  </span>
                </div>
                <div>
                  <span className="text-[#525E57] block">Product Name</span>
                  <span className="font-semibold text-[#202824]">
                    {reviewSummary.productName}
                  </span>
                </div>
                <div>
                  <span className="text-[#525E57] block">Quantity</span>
                  <span className="font-mono-num font-semibold text-[#202824]">
                    {reviewSummary.quantityLabel}
                  </span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleEditCommand(reviewSummary.recognizedCommand)}
                className="min-h-[44px] px-4 py-2 inline-flex items-center gap-1.5 rounded-xl bg-[#F7F5EF] border border-[#E7E1D6] text-xs font-semibold text-[#173F35] hover:bg-[#DCE7DF]/50 transition-ui cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>

              <button
                type="button"
                onClick={handleCancelPending}
                className="min-h-[44px] px-4 py-2 inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#E7E1D6] text-xs font-medium text-[#202824] hover:bg-[#F7F5EF] transition-ui cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>

              {pendingOutcome.udhaarDraft ? (
                <button
                  type="button"
                  disabled={
                    !pendingPartyName.trim() ||
                    Number.isNaN(parseFloat(pendingCreditAmount)) ||
                    parseFloat(pendingCreditAmount) <= 0
                  }
                  onClick={() => handleConfirmPending('normal')}
                  className="min-h-[44px] px-4 py-2 inline-flex items-center gap-1.5 rounded-xl bg-[#173F35] hover:bg-[#12332B] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold transition-ui cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Confirm &amp; Save to Udhaar Khata</span>
                </button>
              ) : pendingOutcome.insufficientStock ? (
                pendingOutcome.insufficientStock.availableQty > 0 && (
                  <button
                    type="button"
                    onClick={() => handleConfirmPending('use_available_stock')}
                    className="min-h-[44px] px-4 py-2 inline-flex items-center gap-1.5 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-xs font-semibold transition-ui cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {pendingOutcome.intent === 'inventory_adjust'
                        ? `Confirm & Reduce (${pendingOutcome.insufficientStock.availableQty} ${pendingOutcome.insufficientStock.unit})`
                        : `Confirm & Sell (${pendingOutcome.insufficientStock.availableQty} ${pendingOutcome.insufficientStock.unit})`}
                    </span>
                  </button>
                )
              ) : (
                <button
                  type="button"
                  disabled={
                    Boolean(pendingOutcome.newTransaction) &&
                    (Number.isNaN(parseFloat(pendingAmount)) || parseFloat(pendingAmount) <= 0)
                  }
                  onClick={() => handleConfirmPending('normal')}
                  className="min-h-[44px] px-4 py-2 inline-flex items-center gap-1.5 rounded-xl bg-[#173F35] hover:bg-[#12332B] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold transition-ui cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Confirm &amp; Save</span>
                </button>
              )}
            </div>
          </div>
          );
        })()}

        {/* Completed or Error Feedback Card */}
        {lastOutcome && !pendingOutcome && !micError && (
          <div className="mt-4 w-full max-w-xl flex flex-col gap-2.5 text-left">
            <div
              role={lastOutcome.ok ? 'status' : 'alert'}
              className={`w-full flex items-start justify-between gap-3 p-4 rounded-xl border bg-white shadow-2xs ${
                lastOutcome.ok ? 'border-[#B7D0BE]' : 'border-[#E5C97B]'
              }`}
            >
              <div className="flex items-start gap-3">
                {lastOutcome.ok ? (
                  <CheckCircle2 className="w-5 h-5 text-[#173F35] shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-[#92400E] shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="text-sm font-semibold text-[#202824]">{lastOutcome.title}</p>
                  <p className="text-xs sm:text-sm text-[#434E48] mt-0.5">{lastOutcome.detail}</p>
                </div>
              </div>

              {lastOutcome.ok && canUndo && onUndoLast && (
                <button
                  type="button"
                  onClick={() => {
                    onUndoLast();
                    onLastOutcomeChange(null);
                    setStatus('idle');
                  }}
                  className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl text-xs font-semibold text-[#173F35] bg-[#DCE7DF]/60 border border-[#B7D0BE] hover:bg-[#DCE7DF] transition-ui whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Undo</span>
                </button>
              )}
            </div>

            {lastOutcome.followUpSuggestions && lastOutcome.followUpSuggestions.length > 0 && (
              <div
                aria-label="Contextual follow-up questions"
                className="flex flex-wrap items-center gap-2"
              >
                <span className="text-xs font-medium text-[#525E57]">
                  {speechLang === 'hi-IN' ? 'आगे पूछें:' : 'Follow up:'}
                </span>
                {lastOutcome.followUpSuggestions.map((suggestion) => (
                  <button
                    key={suggestion.queryText}
                    type="button"
                    onClick={() => runCommandPipeline(suggestion.queryText, 'manual')}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-[#DCE7DF]/45 border border-[#E7E1D6] text-xs font-semibold text-[#173F35] transition-ui cursor-pointer"
                  >
                    {speechLang === 'hi-IN' ? suggestion.labelHi : suggestion.labelEn}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Persistent Recent Undo Banner if user just recorded manually or after switching */}
        {!lastOutcome && !pendingOutcome && canUndo && onUndoLast && lastUndoLabel && (
          <div className="mt-4 w-full max-w-xl flex items-center justify-between gap-3 px-4 py-2 rounded-xl bg-white border border-[#E7E1D6] text-left shadow-2xs">
            <span className="text-xs text-[#434E48] truncate">Last saved: {lastUndoLabel}</span>
            <button
              type="button"
              onClick={onUndoLast}
              className="min-h-[44px] px-3 py-1.5 inline-flex items-center gap-1.5 rounded-xl text-xs font-semibold text-[#173F35] hover:bg-[#DCE7DF]/50 whitespace-nowrap shrink-0 transition-ui cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Undo</span>
            </button>
          </div>
        )}

        {undoFeedback && !pendingOutcome && (
          <div
            role="status"
            className={`mt-3 w-full max-w-xl flex items-start justify-between gap-3 p-3.5 rounded-xl border bg-white text-left ${
              undoFeedback.type === 'error'
                ? 'border-[#FECACA] text-[#7F1D1D]'
                : 'border-[#B7D0BE] text-[#173F35]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {undoFeedback.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#173F35] shrink-0 mt-0.5" />
              )}
              <p className="text-xs sm:text-sm font-medium">{undoFeedback.message}</p>
            </div>
            {onDismissUndoFeedback && (
              <button
                type="button"
                onClick={onDismissUndoFeedback}
                aria-label="Dismiss message"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Text Command Fallback / Direct Input */}
      <form onSubmit={handleTextSubmit} className="max-w-3xl mx-auto">
        <div className="flex items-center gap-2">
          <input
            ref={textInputRef}
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder={
              speechLang === 'hi-IN'
                ? 'कमांड लिखें (जैसे: Aaj 500 rupaye da samaan vechya)...'
                : 'Type a command (e.g. "Sold 2 kg rice" or "Hor 200")...'
            }
            aria-label="Type a business command"
            className="flex-1 min-w-0 min-h-[48px] px-4 py-2.5 rounded-xl input-luxury text-base sm:text-sm"
          />
          <button
            type="submit"
            disabled={!textInput.trim() || status === 'processing'}
            className="min-h-[48px] px-5 py-2.5 inline-flex items-center justify-center gap-2 rounded-xl bg-[#173F35] text-white text-sm font-medium hover:bg-[#12332B] disabled:opacity-45 disabled:cursor-not-allowed transition-ui whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>Run</span>
          </button>
        </div>

        {/* Compact Recent Conversation History */}
        {conversationLog.length > 0 && (
          <div className="mt-4 pt-4 border-t border-[#E7E1D6]">
            <div className="flex items-center justify-between gap-2 mb-2">
              <p className="text-xs font-semibold text-[#525E57]">Recent Conversation</p>
              {(conversationContext.lastQueryTopic ||
                conversationContext.lastProductId ||
                conversationContext.lastPartyName ||
                conversationContext.lastTimePeriod) && (
                <button
                  type="button"
                  onClick={() => {
                    onConversationContextChange({});
                    onLastOutcomeChange(null);
                    setStatus('idle');
                  }}
                  className="min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-medium text-[#202824] hover:bg-[#F7F5EF] border border-[#E7E1D6] transition-ui cursor-pointer"
                >
                  {speechLang === 'hi-IN' ? 'नया विषय' : 'New topic'}
                </button>
              )}
            </div>
            <ul className="divide-y divide-[#E7E1D6] rounded-xl border border-[#E7E1D6] bg-[#F7F5EF]/70 text-xs">
              {conversationLog.map((turn) => (
                <li key={turn.id} className="px-3.5 py-2.5 flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2 text-[#525E57]">
                    <span className="font-medium text-[#202824]">You: &ldquo;{turn.userText}&rdquo;</span>
                    <span className="font-mono-num shrink-0">{turn.timestamp}</span>
                  </div>
                  <p className="text-[#173F35] font-medium">Bol Sakhi: {turn.assistantText}</p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* One-tap Sample Command Prompts */}
        <div className="mt-4 pt-4 border-t border-[#E7E1D6]">
          <p className="text-xs font-medium text-[#525E57] mb-2.5">
            {speechLang === 'hi-IN'
              ? 'तुरंत आज़माने के लिए दबाएं (या बोलें):'
              : 'Tap a command to try it (or speak it):'}
          </p>
          <div className="flex sm:flex-wrap gap-2 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
            {examples.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => runCommandPipeline(sample, 'manual')}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F7F5EF] hover:bg-[#DCE7DF]/55 border border-[#E7E1D6] text-xs font-medium text-[#202824] transition-ui text-left whitespace-nowrap shrink-0 sm:whitespace-normal sm:shrink cursor-pointer"
              >
                &ldquo;{sample}&rdquo;
              </button>
            ))}
            <button
              type="button"
              onClick={() => runCommandPipeline('Hor 200', 'manual')}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F7F5EF] hover:bg-[#DCE7DF]/55 border border-[#E7E1D6] text-xs font-medium text-[#202824] transition-ui text-left whitespace-nowrap shrink-0 sm:whitespace-normal sm:shrink cursor-pointer"
            >
              &ldquo;Hor 200&rdquo; (Follow-up)
            </button>
          </div>
        </div>
      </form>
    </section>
  );
};
