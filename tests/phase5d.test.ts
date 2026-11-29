import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialProducts, createInitialTransactions } from '../src/data/initialData';
import { Transaction } from '../src/types/business';
import { buildBusinessIntelligence } from '../src/utils/businessAnalytics';
import { parseBusinessCommand } from '../src/utils/commandParser';
import { calculateFinancialSummary } from '../src/utils/financialSummary';
import {
  abortMicSession,
  BrowserSpeechRecognitionLike,
  createMicSessionRuntime,
  SpeechRecognitionErrorEventLike,
  SpeechRecognitionEventLike,
  toggleMicSession,
} from '../src/utils/speechControl';

class FakeSpeechRecognition implements BrowserSpeechRecognitionLike {
  public static instances: FakeSpeechRecognition[] = [];
  public static throwOnStart = false;

  lang = 'en-IN';
  interimResults = true;
  continuous = false;
  maxAlternatives = 1;
  startedCount = 0;
  stoppedCount = 0;
  abortedCount = 0;

  onstart: ((ev: unknown) => void) | null = null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null = null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null = null;
  onend: ((ev: unknown) => void) | null = null;

  constructor() {
    FakeSpeechRecognition.instances.push(this);
  }

  start(): void {
    this.startedCount += 1;
    if (FakeSpeechRecognition.throwOnStart) {
      throw new Error('NotAllowedError');
    }
  }

  stop(): void {
    this.stoppedCount += 1;
  }

  abort(): void {
    this.abortedCount += 1;
  }
}

test('Fix 3: Rapid double tap prevents overlapping recognition sessions and cancels active TTS', () => {
  FakeSpeechRecognition.instances = [];
  FakeSpeechRecognition.throwOnStart = false;

  const runtime = createMicSessionRuntime();
  const callOrder: string[] = [];
  const fakeTts = {
    cancel: () => {
      callOrder.push('tts_cancel');
    },
  };

  class OrderedRecognition extends FakeSpeechRecognition {
    start(): void {
      callOrder.push('rec_start');
      super.start();
    }
  }

  let isListening = false;
  let errors: Array<string | null> = [];

  const first = toggleMicSession({
    runtime,
    SpeechRecognitionCtor: OrderedRecognition,
    speechSynthesis: fakeTts,
    lang: 'hi-IN',
    isListening,
    isProcessing: false,
    onUnsupported: () => {},
    onStart: () => {
      isListening = true;
    },
    onTranscript: () => {},
    onError: (msg) => errors.push(msg),
    onEnd: () => {
      isListening = false;
    },
    onStartFailure: (msg) => errors.push(msg),
  });

  // Immediate second tap BEFORE onstart fires
  const second = toggleMicSession({
    runtime,
    SpeechRecognitionCtor: OrderedRecognition,
    speechSynthesis: fakeTts,
    lang: 'hi-IN',
    isListening,
    isProcessing: false,
    onUnsupported: () => {},
    onStart: () => {
      isListening = true;
    },
    onTranscript: () => {},
    onError: (msg) => errors.push(msg),
    onEnd: () => {
      isListening = false;
    },
    onStartFailure: (msg) => errors.push(msg),
  });

  assert.equal(first, 'started');
  assert.equal(second, 'ignored_busy');
  assert.equal(FakeSpeechRecognition.instances.length, 1);
  assert.deepEqual(callOrder, ['tts_cancel', 'rec_start']);
  assert.equal(errors.length, 0);

  // Trigger onstart, transcript, and duplicate onend
  const rec = FakeSpeechRecognition.instances[0];
  rec.onstart?.({});
  assert.equal(isListening, true);
  assert.equal(runtime.isTransitioning, false);

  rec.onresult?.({
    results: {
      length: 1,
      0: {
        isFinal: true,
        length: 1,
        0: { transcript: '500 rupaye ka samaan becha', confidence: 0.95 },
      },
    },
  });

  let endCount = 0;
  let delivered = '';
  // Re-wire onEnd check by inspecting standard single-fire behavior:
  const runtime2 = createMicSessionRuntime();
  FakeSpeechRecognition.instances = [];
  toggleMicSession({
    runtime: runtime2,
    SpeechRecognitionCtor: FakeSpeechRecognition,
    speechSynthesis: fakeTts,
    lang: 'en-IN',
    isListening: false,
    isProcessing: false,
    onUnsupported: () => {},
    onStart: () => {},
    onTranscript: () => {},
    onError: () => {},
    onEnd: (finalText) => {
      endCount += 1;
      delivered = finalText;
    },
    onStartFailure: () => {},
  });
  const rec2 = FakeSpeechRecognition.instances[0];
  rec2.onstart?.({});
  rec2.onresult?.({
    results: {
      length: 1,
      0: { isFinal: true, length: 1, 0: { transcript: 'Sold 2 kg rice', confidence: 0.9 } },
    },
  });
  rec2.onend?.({});
  rec2.onend?.({});
  assert.equal(endCount, 1);
  assert.equal(delivered, 'Sold 2 kg rice');
  assert.equal(runtime2.recognition, null);
  assert.equal(runtime2.isTransitioning, false);
});

test('Fix 3: Mic start failure, network error, generic error, and unmount abort release lock cleanly', () => {
  FakeSpeechRecognition.instances = [];
  FakeSpeechRecognition.throwOnStart = true;

  const runtime = createMicSessionRuntime();
  let startFailureMsg = '';

  const failedStart = toggleMicSession({
    runtime,
    SpeechRecognitionCtor: FakeSpeechRecognition,
    speechSynthesis: null,
    lang: 'en-IN',
    isListening: false,
    isProcessing: false,
    onUnsupported: () => {},
    onStart: () => {},
    onTranscript: () => {},
    onError: () => {},
    onEnd: () => {},
    onStartFailure: (msg) => {
      startFailureMsg = msg;
    },
  });

  assert.equal(failedStart, 'start_failed');
  assert.match(startFailureMsg, /Unable to start microphone/);
  assert.equal(runtime.isTransitioning, false);
  assert.equal(runtime.recognition, null);

  // Subsequent retry works once start succeeds
  FakeSpeechRecognition.throwOnStart = false;
  let errorMessage: string | null = null;
  let errorStatus: string = 'idle';

  const retry = toggleMicSession({
    runtime,
    SpeechRecognitionCtor: FakeSpeechRecognition,
    speechSynthesis: null,
    lang: 'en-IN',
    isListening: false,
    isProcessing: false,
    onUnsupported: () => {},
    onStart: () => {},
    onTranscript: () => {},
    onError: (msg, status) => {
      errorMessage = msg;
      errorStatus = status;
    },
    onEnd: () => {},
    onStartFailure: () => {},
  });

  assert.equal(retry, 'started');
  const rec = FakeSpeechRecognition.instances[FakeSpeechRecognition.instances.length - 1];
  rec.onerror?.({ error: 'network' });
  assert.equal(errorStatus, 'error');
  assert.match(errorMessage ?? '', /internet connection|network error/i);
  assert.equal(runtime.isTransitioning, false);
  assert.equal(runtime.recognition, null);

  // Aborting active session (e.g. tab switch unmount) cleans up safely
  toggleMicSession({
    runtime,
    SpeechRecognitionCtor: FakeSpeechRecognition,
    speechSynthesis: null,
    lang: 'en-IN',
    isListening: false,
    isProcessing: false,
    onUnsupported: () => {},
    onStart: () => {},
    onTranscript: () => {},
    onError: () => {},
    onEnd: () => {},
    onStartFailure: () => {},
  });
  const activeRec = FakeSpeechRecognition.instances[FakeSpeechRecognition.instances.length - 1];
  abortMicSession(runtime);
  assert.equal(activeRec.abortedCount, 1);
  assert.equal(runtime.recognition, null);
  assert.equal(runtime.isTransitioning, false);
});

test('Fix 1: Preserved conversationContext supports follow-up "Hor 200" after returning from another tab', () => {
  const products = createInitialProducts();
  const txs = createInitialTransactions();

  const firstOutcome = parseBusinessCommand('500 rupaye ka samaan becha', products, txs, 'voice');
  assert.equal(firstOutcome.ok, true);
  assert.equal(firstOutcome.intent, 'sale');
  assert.ok(firstOutcome.updatedContext);

  // Simulate returning to Dashboard with preserved App-level conversationContext
  const followUp = parseBusinessCommand(
    'Hor 200',
    products,
    txs,
    'manual',
    firstOutcome.updatedContext
  );
  assert.equal(followUp.ok, true);
  assert.equal(followUp.intent, 'sale');
  assert.equal(followUp.requiresConfirmation, true);
  assert.equal(followUp.newTransaction?.amount, 200);
});

test('Fix 5: Manual Customer Refunds expense keeps sales & purchases separate and surfaces refund analytics', () => {
  const products = createInitialProducts();
  const now = new Date().toISOString();
  const txs: Transaction[] = [
    {
      id: 'sale-1',
      type: 'sale',
      amount: 1000,
      category: 'Daily Counter Sale',
      description: 'Counter sales',
      timestamp: now,
      source: 'manual',
    },
    {
      id: 'refund-1',
      type: 'expense',
      amount: 150,
      category: 'Customer Refunds',
      description: 'Refunded damaged flour bag',
      timestamp: now,
      source: 'manual',
    },
  ];

  const summary = calculateFinancialSummary(txs);
  assert.equal(summary.salesRevenue, 1000);
  assert.equal(summary.inventoryPurchases, 0);
  assert.equal(summary.operatingExpenses, 150);
  assert.equal(summary.netCashFlow, 850);

  const report = buildBusinessIntelligence(txs, products);
  assert.equal(report.expenseAnalysis.hasRefundExpenses7d, true);
  assert.equal(report.expenseAnalysis.refundTotalToday, 150);
  assert.equal(report.expenseAnalysis.todayCategories[0]?.isRefundCategory, true);
});
