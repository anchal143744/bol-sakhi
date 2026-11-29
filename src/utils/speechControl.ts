export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

export interface SpeechRecognitionEventLike {
  results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
}

export interface BrowserSpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: ((ev: unknown) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: ((ev: unknown) => void) | null;
}

export interface SpeechSynthesisLike {
  cancel: () => void;
}

export interface MicSessionRuntime {
  recognition: BrowserSpeechRecognitionLike | null;
  isTransitioning: boolean;
}

export function createMicSessionRuntime(): MicSessionRuntime {
  return {
    recognition: null,
    isTransitioning: false,
  };
}

export function cancelActiveSpeech(speechSynthesis?: SpeechSynthesisLike | null): void {
  if (!speechSynthesis) return;
  try {
    speechSynthesis.cancel();
  } catch {
    // Ignore speech synthesis cancellation failures cleanly
  }
}

export interface OriginLike {
  protocol?: string;
  hostname?: string;
  isSecureContext?: boolean;
}

export function isInsecureHttpOrigin(origin?: OriginLike | null): boolean {
  if (!origin) return false;
  if (origin.isSecureContext === false) return true;
  const protocol = (origin.protocol || '').toLowerCase();
  const hostname = (origin.hostname || '').toLowerCase();
  if (protocol !== 'http:') return false;
  if (!hostname) return false;
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost')
  ) {
    return false;
  }
  return true;
}

export function mapSpeechErrorMessage(
  errorCode: string,
  options?: { isSecureOrigin?: boolean }
): {
  message: string | null;
  nextStatus: 'idle' | 'error';
} {
  if (errorCode === 'aborted') {
    return { message: null, nextStatus: 'idle' };
  }
  if (errorCode === 'not-allowed' || errorCode === 'service-not-allowed') {
    if (options?.isSecureOrigin === false) {
      return {
        message:
          'Voice microphone is blocked on plain HTTP addresses (such as a local network IP). Open Bol Sakhi via HTTPS or localhost to use voice, or type your command in the box below.',
        nextStatus: 'error',
      };
    }
    return {
      message:
        'Microphone permission was denied. Allow microphone access in your browser site settings and try again, or type your command in the box below.',
      nextStatus: 'error',
    };
  }
  if (errorCode === 'no-speech') {
    return {
      message:
        'No speech was detected. Tap the microphone and speak clearly, or type your command in the box below.',
      nextStatus: 'error',
    };
  }
  if (errorCode === 'network') {
    return {
      message:
        'Voice recognition needs an active internet connection (network error). Check your connection, or type your command in the box below — typing works anytime.',
      nextStatus: 'error',
    };
  }
  if (errorCode === 'audio-capture') {
    return {
      message:
        'Microphone unavailable: no working microphone was detected or another app is using it. Check your mic or type your command in the box below.',
      nextStatus: 'error',
    };
  }
  return {
    message:
      'Voice recognition is unavailable right now. Please try again or type your command in the box below.',
    nextStatus: 'error',
  };
}

export type MicToggleResult =
  | 'unsupported'
  | 'ignored_processing'
  | 'ignored_busy'
  | 'stopping'
  | 'started'
  | 'start_failed';

export function toggleMicSession(params: {
  runtime: MicSessionRuntime;
  SpeechRecognitionCtor?: new () => BrowserSpeechRecognitionLike;
  speechSynthesis?: SpeechSynthesisLike | null;
  lang: string;
  isListening: boolean;
  isProcessing: boolean;
  isSecureOrigin?: boolean;
  onUnsupported: (message: string) => void;
  onStart: () => void;
  onTranscript: (text: string) => void;
  onError: (message: string | null, nextStatus: 'idle' | 'error') => void;
  onEnd: (finalTranscript: string) => void;
  onStartFailure: (message: string) => void;
}): MicToggleResult {
  const {
    runtime,
    SpeechRecognitionCtor,
    speechSynthesis,
    lang,
    isListening,
    isProcessing,
    isSecureOrigin = true,
    onUnsupported,
    onStart,
    onTranscript,
    onError,
    onEnd,
    onStartFailure,
  } = params;

  if (!isSecureOrigin) {
    onUnsupported(
      'Voice microphone is unavailable on plain HTTP network addresses. Browsers require HTTPS or localhost for voice input — please type your command in the box below.'
    );
    return 'unsupported';
  }

  if (!SpeechRecognitionCtor) {
    onUnsupported(
      'Voice input is not supported in this browser (try Chrome or Edge). You can type your command in the box below or tap an example.'
    );
    return 'unsupported';
  }

  if (isProcessing) {
    return 'ignored_processing';
  }

  if (runtime.isTransitioning) {
    return 'ignored_busy';
  }

  if (isListening && runtime.recognition) {
    runtime.isTransitioning = true;
    try {
      runtime.recognition.stop();
    } catch {
      runtime.isTransitioning = false;
      runtime.recognition = null;
    }
    return 'stopping';
  }

  // Clean up any stale unstarted/unlistening instance defensively
  if (runtime.recognition) {
    const stale = runtime.recognition;
    runtime.recognition = null;
    try {
      stale.abort();
    } catch {
      // ignore cleanup error
    }
  }

  // Stop any spoken TTS reply before opening the microphone so TTS audio is not captured
  cancelActiveSpeech(speechSynthesis);

  runtime.isTransitioning = true;

  let recognition: BrowserSpeechRecognitionLike;
  try {
    recognition = new SpeechRecognitionCtor();
  } catch {
    runtime.isTransitioning = false;
    onStartFailure('Unable to start microphone. You can still type commands below.');
    return 'start_failed';
  }

  recognition.lang = lang;
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;

  let finalTranscript = '';
  let handledEnd = false;

  recognition.onstart = () => {
    runtime.isTransitioning = false;
    onStart();
  };

  recognition.onresult = (event: SpeechRecognitionEventLike) => {
    let interim = '';
    let collectedFinal = '';
    for (let i = 0; i < event.results.length; i++) {
      const result = event.results[i];
      const text = result[0]?.transcript || '';
      if (result.isFinal) {
        collectedFinal += text + ' ';
      } else {
        interim += text;
      }
    }
    if (collectedFinal.trim()) {
      finalTranscript = collectedFinal.trim();
    }
    onTranscript((finalTranscript || interim).trim());
  };

  recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
    runtime.isTransitioning = false;
    if (runtime.recognition === recognition) {
      runtime.recognition = null;
    }
    const mapped = mapSpeechErrorMessage(event.error, { isSecureOrigin });
    onError(mapped.message, mapped.nextStatus);
  };

  recognition.onend = () => {
    if (handledEnd) return;
    handledEnd = true;
    runtime.isTransitioning = false;
    if (runtime.recognition === recognition) {
      runtime.recognition = null;
    }
    onEnd(finalTranscript.trim());
  };

  runtime.recognition = recognition;
  try {
    recognition.start();
    return 'started';
  } catch {
    runtime.isTransitioning = false;
    if (runtime.recognition === recognition) {
      runtime.recognition = null;
    }
    onStartFailure('Unable to start microphone. You can still type commands below.');
    return 'start_failed';
  }
}

export function abortMicSession(runtime: MicSessionRuntime): void {
  runtime.isTransitioning = false;
  if (!runtime.recognition) return;
  const active = runtime.recognition;
  runtime.recognition = null;
  try {
    active.abort();
  } catch {
    // ignore cleanup error
  }
}
