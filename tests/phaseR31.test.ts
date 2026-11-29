import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialProducts, createInitialTransactions } from '../src/data/initialData';
import { CreditEntry, Transaction } from '../src/types/business';
import {
  createBackupPayload,
  parseAndValidateBackup,
  triggerFileDownload,
} from '../src/utils/backup';
import { parseBusinessCommand } from '../src/utils/commandParser';
import {
  deleteTransactionSafely,
  settleCreditEntrySafely,
  undoTransactionDeletionSafely,
} from '../src/utils/creditLedger';
import {
  createMicSessionRuntime,
  isInsecureHttpOrigin,
  mapSpeechErrorMessage,
  toggleMicSession,
} from '../src/utils/speechControl';
import {
  buildTransactionReviewSummary,
  isMutatingCommandOutcome,
  prepareOutcomeForPipeline,
  shouldAcceptVoiceCommandEvent,
} from '../src/utils/voiceSafety';

test('Phase R3.1: Every voice-triggered mutation requires confirmation while read-only queries stay direct', () => {
  const products = createInitialProducts();
  const transactions = createInitialTransactions();

  const voiceMutationInputs = [
    'I sold goods worth 500 rupees',
    'Sold 2 kg rice for 150 rupees',
    'Spent 120 rupees on electricity bill',
    'Bought 300 rupees stock',
    'Add 5 kg rice to stock',
    'Reduce rice by 2 kg',
    'Ramesh ko 500 ka udhaar diya',
  ];

  for (const cmd of voiceMutationInputs) {
    const parsed = parseBusinessCommand(cmd, products, transactions, 'voice');
    assert.equal(parsed.ok, true, `Expected ok=true for "${cmd}"`);
    assert.equal(isMutatingCommandOutcome(parsed), true, `Expected mutating outcome for "${cmd}"`);

    const prepared = prepareOutcomeForPipeline({
      outcome: parsed,
      source: 'voice',
      recognizedCommand: cmd,
    });
    assert.equal(prepared.shouldConfirm, true, `Voice command "${cmd}" must require confirmation`);
    assert.equal(prepared.outcome.requiresConfirmation, true);

    const summary = buildTransactionReviewSummary(prepared.outcome, cmd);
    assert.equal(summary.recognizedCommand, cmd);
    assert.ok(summary.transactionTypeLabel.length > 0);
  }

  const readOnlyQueries = [
    'How much did I sell today?',
    'Chawal ka stock kitna baki hai?',
    'Pending credit',
  ];

  for (const query of readOnlyQueries) {
    const parsed = parseBusinessCommand(query, products, transactions, 'voice');
    assert.equal(parsed.ok, true, `Expected ok=true for "${query}"`);
    assert.equal(isMutatingCommandOutcome(parsed), false);
    const prepared = prepareOutcomeForPipeline({
      outcome: parsed,
      source: 'voice',
      recognizedCommand: query,
    });
    assert.equal(prepared.shouldConfirm, false);
  }
});

test('Phase R3.1: Edited transcript re-submission requires confirmation while normal clear text entry works', () => {
  const products = createInitialProducts();
  const transactions = createInitialTransactions();
  const cmd = 'I sold goods worth 500 rupees';

  const parsedManual = parseBusinessCommand(cmd, products, transactions, 'manual');
  assert.equal(parsedManual.ok, true);

  // Regular text entry workflow remains intact
  const normalManual = prepareOutcomeForPipeline({
    outcome: parsedManual,
    source: 'manual',
    requireMutationConfirmation: false,
    recognizedCommand: cmd,
  });
  assert.equal(normalManual.shouldConfirm, false);

  // Corrected transcript after clicking Edit must require confirmation before executing
  const editedManual = prepareOutcomeForPipeline({
    outcome: parsedManual,
    source: 'manual',
    requireMutationConfirmation: true,
    recognizedCommand: cmd,
  });
  assert.equal(editedManual.shouldConfirm, true);
  assert.equal(editedManual.outcome.requiresConfirmation, true);

  // Stock-only review summary exposes product name and quantity
  const stockCmd = 'Add 5 kg rice to stock';
  const stockParsed = parseBusinessCommand(stockCmd, products, transactions, 'voice');
  const stockPrepared = prepareOutcomeForPipeline({
    outcome: stockParsed,
    source: 'voice',
    recognizedCommand: stockCmd,
  });
  const stockSummary = buildTransactionReviewSummary(stockPrepared.outcome, stockCmd);
  assert.equal(stockSummary.isStockOnly, true);
  assert.equal(stockSummary.productName, 'Basmati Rice');
  assert.equal(stockSummary.quantityLabel, '+5 kg');
  assert.equal(stockSummary.amountLabel, null);
});

test('Phase R3.1: Duplicate voice event guard blocks rapid repeats and accepts distinct or later commands', () => {
  const first = shouldAcceptVoiceCommandEvent(null, 'Sold 2 kg rice', 1000);
  assert.equal(first.accepted, true);
  assert.ok(first.nextSignature);

  const dup = shouldAcceptVoiceCommandEvent(first.nextSignature, '  sold 2 kg rice ', 2500);
  assert.equal(dup.accepted, false);

  const distinct = shouldAcceptVoiceCommandEvent(first.nextSignature, 'Sold 3 kg rice', 2500);
  assert.equal(distinct.accepted, true);

  const afterWindow = shouldAcceptVoiceCommandEvent(first.nextSignature, 'Sold 2 kg rice', 5000);
  assert.equal(afterWindow.accepted, true);

  const empty = shouldAcceptVoiceCommandEvent(first.nextSignature, '   ', 2000);
  assert.equal(empty.accepted, false);
});

test('Phase R3.1: Microphone error guidance covers insecure HTTP, unsupported browser, permission denied, unavailable mic, and network failure', () => {
  assert.equal(
    isInsecureHttpOrigin({ protocol: 'http:', hostname: '192.168.1.45', isSecureContext: false }),
    true
  );
  assert.equal(
    isInsecureHttpOrigin({ protocol: 'http:', hostname: '192.168.1.45' }),
    true
  );
  assert.equal(
    isInsecureHttpOrigin({ protocol: 'http:', hostname: 'localhost', isSecureContext: true }),
    false
  );
  assert.equal(
    isInsecureHttpOrigin({ protocol: 'https:', hostname: 'bolsakhi.example', isSecureContext: true }),
    false
  );

  // Insecure HTTP LAN origin stops cleanly with clear guidance toward text box
  const runtime = createMicSessionRuntime();
  let insecureMsg = '';
  const insecureRes = toggleMicSession({
    runtime,
    SpeechRecognitionCtor: undefined,
    lang: 'en-IN',
    isListening: false,
    isProcessing: false,
    isSecureOrigin: false,
    onUnsupported: (m) => {
      insecureMsg = m;
    },
    onStart: () => {},
    onTranscript: () => {},
    onError: () => {},
    onEnd: () => {},
    onStartFailure: () => {},
  });
  assert.equal(insecureRes, 'unsupported');
  assert.match(insecureMsg, /HTTPS or localhost/i);
  assert.match(insecureMsg, /type your command/i);

  // Unsupported browser on secure origin
  let unsupportedMsg = '';
  const unsupportedRes = toggleMicSession({
    runtime,
    SpeechRecognitionCtor: undefined,
    lang: 'en-IN',
    isListening: false,
    isProcessing: false,
    isSecureOrigin: true,
    onUnsupported: (m) => {
      unsupportedMsg = m;
    },
    onStart: () => {},
    onTranscript: () => {},
    onError: () => {},
    onEnd: () => {},
    onStartFailure: () => {},
  });
  assert.equal(unsupportedRes, 'unsupported');
  assert.match(unsupportedMsg, /not supported in this browser/i);
  assert.match(unsupportedMsg, /type your command/i);

  // Permission denied, mic unavailable, network error, and insecure not-allowed
  const denied = mapSpeechErrorMessage('not-allowed', { isSecureOrigin: true });
  assert.match(denied.message ?? '', /permission was denied/i);
  assert.match(denied.message ?? '', /type your command/i);

  const insecureDenied = mapSpeechErrorMessage('not-allowed', { isSecureOrigin: false });
  assert.match(insecureDenied.message ?? '', /plain HTTP/i);
  assert.match(insecureDenied.message ?? '', /type your command/i);

  const unavailable = mapSpeechErrorMessage('audio-capture');
  assert.match(unavailable.message ?? '', /Microphone unavailable/i);
  assert.match(unavailable.message ?? '', /type your command/i);

  const network = mapSpeechErrorMessage('network');
  assert.match(network.message ?? '', /network error/i);
  assert.match(network.message ?? '', /type your command/i);
});

test('Phase R3.1: Backup download reports failure cleanly when unavailable and keeps v1 backup compatibility intact', () => {
  const downloadRes = triggerFileDownload('test.json', '{}', 'application/json');
  assert.equal(downloadRes.ok, false);
  if (!downloadRes.ok) {
    assert.ok(downloadRes.error.length > 0);
  }

  const products = createInitialProducts();
  const transactions = createInitialTransactions();
  const payload = createBackupPayload({
    products,
    transactions,
    creditEntries: [],
    speechLang: 'hi-IN',
    isDemoData: false,
  });
  const validated = parseAndValidateBackup(JSON.stringify(payload));
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.backup.version, 1);
    assert.equal(validated.backup.app, 'Bol Sakhi');
  }
});

test('Phase R3.1: Transaction delete safety reverts settlement cleanly and restores on undo', () => {
  const products = createInitialProducts();
  const credit: CreditEntry = {
    id: 'cred-r31',
    partyName: 'Kiran',
    amount: 400,
    direction: 'owed_to_shop',
    status: 'pending',
    note: 'Kiran Udhaar',
    createdAt: new Date().toISOString(),
    source: 'manual',
  };
  const settled = settleCreditEntrySafely({
    creditEntries: [credit],
    transactions: [] as Transaction[],
    creditId: 'cred-r31',
    settlementMode: 'sale',
    nowIso: '2026-11-28T08:00:00.000Z',
    txId: 'tx-r31-settle',
  });
  assert.equal(settled.ok, true);

  const deleted = deleteTransactionSafely({
    transactions: settled.transactions,
    products,
    creditEntries: settled.creditEntries,
    transactionId: 'tx-r31-settle',
  });
  assert.ok(deleted);
  assert.equal(deleted.transactions.length, 0);
  assert.equal(deleted.creditEntries[0].status, 'pending');

  const undone = undoTransactionDeletionSafely({
    transactions: deleted.transactions,
    products: deleted.products,
    creditEntries: deleted.creditEntries,
    deletedTx: deleted.deletedTx,
    productQtyDelta: deleted.productQtyDelta,
    revertedCredits: deleted.revertedCredits,
  });
  assert.equal(undone.transactions.length, 1);
  assert.equal(undone.creditEntries[0].status, 'paid');
});
