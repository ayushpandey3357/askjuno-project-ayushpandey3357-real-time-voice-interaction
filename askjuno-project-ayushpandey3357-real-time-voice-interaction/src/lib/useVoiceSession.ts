// ============================================================================
// ASK JUNO — shared voice session hook
// ============================================================================
// One implementation of the browser voice conversation used by every voice
// surface in the app:
//
//   • VoiceAssistant (landing page and the full counselling chat card)
//   • ChatComposer    (the pill composer inside the counselling conversation)
//
// It wraps the browser speech APIs that were already in use — Web Speech
// `SpeechRecognition` for input and `speechSynthesis` for Juno’s spoken replies
// — and hands finished transcripts to the same answer handler that typed input
// uses, so voice and typing share one conversation, one profile and one history.
//
// Nothing here is a new voice service: if the browser has no speech
// recognition, `supported` is false and the UI stays text-only.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from 'react';

interface RecognitionAlternative {
  transcript: string;
}

interface RecognitionResult {
  isFinal: boolean;
  [index: number]: RecognitionAlternative;
}

interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}

interface RecognitionErrorEvent {
  error: string;
}

interface BrowserRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type RecognitionConstructor = new () => BrowserRecognition;

declare global {
  interface Window {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  }
}

export interface VoiceSessionOptions {
  /** The question Juno is currently asking, spoken aloud while the session runs. */
  latestMessage: { id: number; text: string } | null;
  /** Hand a finished transcript to the conversation. Returns false when unused. */
  onTranscript: (transcript: string) => boolean;
}

export interface VoiceSession {
  /** False when this browser has no Web Speech recognition. */
  supported: boolean;
  /** A voice conversation is running (listening, speaking or waiting for a reply). */
  sessionActive: boolean;
  listening: boolean;
  speaking: boolean;
  waitingForReply: boolean;
  /** Words recognised so far but not yet finalised. */
  interimTranscript: string;
  error: string;
  clearError: () => void;
  voices: SpeechSynthesisVoice[];
  selectedVoice: string;
  setSelectedVoice: (voiceURI: string) => void;
  speechEnabled: boolean;
  toggleSpeech: () => void;
  start: () => void;
  stop: () => void;
  /** One-line, human-readable state used by every voice surface. */
  statusLabel: string;
}

function recognitionConstructor(): RecognitionConstructor | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.SpeechRecognition || window.webkitSpeechRecognition;
}

function recognitionErrorMessage(error: string): string {
  if (error === 'not-allowed' || error === 'service-not-allowed') {
    return 'Microphone access was blocked. Allow microphone access in your browser settings, then try again.';
  }
  if (error === 'audio-capture') {
    return 'No microphone was found. Connect a microphone or continue by typing.';
  }
  if (error === 'network') {
    return 'Speech recognition lost its network connection. Check your connection or continue by typing.';
  }
  if (error === 'no-speech') return 'I didn’t hear anything. Try speaking again.';
  if (error === 'aborted') return '';
  return 'Voice recognition stopped unexpectedly. You can try again or continue by typing.';
}

export function useVoiceSession({ latestMessage, onTranscript }: VoiceSessionOptions): VoiceSession {
  const [sessionActive, setSessionActive] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [waitingForReply, setWaitingForReply] = useState(false);
  const [speechEnabled, setSpeechEnabled] = useState(true);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [error, setError] = useState('');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoice, setSelectedVoice] = useState('');

  const recognitionRef = useRef<BrowserRecognition | null>(null);
  const activeRef = useRef(false);
  const listeningRef = useRef(false);
  const speakingRef = useRef(false);
  const waitingForReplyRef = useRef(false);
  const onTranscriptRef = useRef(onTranscript);
  const startListeningRef = useRef<() => void>(() => {});
  const restartTimerRef = useRef<number | null>(null);
  const replyTimerRef = useRef<number | null>(null);
  const lastSpokenMessageIdRef = useRef<number | null>(null);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const updateVoices = () => setVoices(window.speechSynthesis.getVoices());
    const timer = window.setTimeout(updateVoices, 0);
    window.speechSynthesis.addEventListener('voiceschanged', updateVoices);
    return () => {
      window.clearTimeout(timer);
      window.speechSynthesis.removeEventListener('voiceschanged', updateVoices);
    };
  }, []);

  const startListening = useCallback(() => {
    const recognition = recognitionRef.current;
    if (!recognition || !activeRef.current || speakingRef.current || listeningRef.current) return;

    try {
      recognition.start();
      listeningRef.current = true;
      setListening(true);
      setWaitingForReply(false);
      setInterimTranscript('');
      setError('');
    } catch (startError) {
      if (startError instanceof DOMException && startError.name === 'NotAllowedError') {
        setError(recognitionErrorMessage('not-allowed'));
        activeRef.current = false;
        setSessionActive(false);
      } else {
        restartTimerRef.current = window.setTimeout(
          () => startListeningRef.current(),
          500,
        );
      }
    }
  }, []);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  useEffect(() => {
    if (
      !sessionActive ||
      !latestMessage ||
      lastSpokenMessageIdRef.current === latestMessage.id
    ) return;

    lastSpokenMessageIdRef.current = latestMessage.id;
    waitingForReplyRef.current = false;
    if (replyTimerRef.current !== null) window.clearTimeout(replyTimerRef.current);

    if (!speechEnabled || !('speechSynthesis' in window)) {
      if (activeRef.current) startListeningRef.current();
      return;
    }

    window.speechSynthesis.cancel();
    speakingRef.current = true;
    if (listeningRef.current) {
      recognitionRef.current?.stop();
      listeningRef.current = false;
    }
    const utterance = new SpeechSynthesisUtterance(latestMessage.text);
    const voice = voices.find((item) => item.voiceURI === selectedVoice);
    if (voice) utterance.voice = voice;
    utterance.rate = 0.96;
    utterance.pitch = 1.02;
    utterance.onstart = () => {
      setSpeaking(true);
      setWaitingForReply(false);
    };
    utterance.onend = () => {
      speakingRef.current = false;
      setSpeaking(false);
      if (activeRef.current) startListeningRef.current();
    };
    utterance.onerror = (event) => {
      if (event.error === 'canceled' || event.error === 'interrupted') return;
      speakingRef.current = false;
      setSpeaking(false);
      setError('Juno’s spoken reply couldn’t play. You can still read the transcript or continue by typing.');
      if (activeRef.current) startListeningRef.current();
    };
    window.speechSynthesis.speak(utterance);
  }, [latestMessage, selectedVoice, sessionActive, speechEnabled, voices]);

  const start = useCallback(() => {
    const Recognition = recognitionConstructor();
    if (!Recognition) {
      setError('Voice input isn’t available in this browser. You can still complete your journey by typing.');
      return;
    }

    window.speechSynthesis?.cancel();
    const recognition = new Recognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-IN';
    recognitionRef.current = recognition;
    activeRef.current = true;
    waitingForReplyRef.current = false;
    lastSpokenMessageIdRef.current = null;
    setError('');
    setSessionActive(true);

    recognition.onresult = (event) => {
      let finalTranscript = '';
      let interim = '';
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) finalTranscript += result[0].transcript;
        else interim += result[0].transcript;
      }
      setInterimTranscript(interim.trim());
      if (!finalTranscript.trim()) return;

      const accepted = onTranscriptRef.current(finalTranscript.trim());
      if (accepted) {
        waitingForReplyRef.current = true;
        setWaitingForReply(true);
        if (replyTimerRef.current !== null) window.clearTimeout(replyTimerRef.current);
        replyTimerRef.current = window.setTimeout(() => {
          waitingForReplyRef.current = false;
          setWaitingForReply(false);
          startListeningRef.current();
        }, 5000);
      }
      recognition.stop();
      setInterimTranscript('');
    };

    recognition.onerror = (event) => {
      const message = recognitionErrorMessage(event.error);
      if (message) setError(message);
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        activeRef.current = false;
        setSessionActive(false);
      }
    };

    recognition.onend = () => {
      listeningRef.current = false;
      setListening(false);
      if (activeRef.current && !speakingRef.current && !waitingForReplyRef.current) {
        restartTimerRef.current = window.setTimeout(
          () => startListeningRef.current(),
          400,
        );
      }
    };
    if (!speechEnabled || !('speechSynthesis' in window) || !latestMessage) {
      startListeningRef.current();
    }
  }, [latestMessage, speechEnabled]);

  const stop = useCallback(() => {
    activeRef.current = false;
    waitingForReplyRef.current = false;
    setWaitingForReply(false);
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    window.speechSynthesis?.cancel();
    speakingRef.current = false;
    listeningRef.current = false;
    setSessionActive(false);
    setListening(false);
    setSpeaking(false);
    setInterimTranscript('');
  }, []);

  // Turning Juno’s spoken replies off must release the synthesiser at once, so
  // the microphone can start listening again without waiting for an utterance.
  const toggleSpeech = () => {
    if (speechEnabled) {
      window.speechSynthesis?.cancel();
      speakingRef.current = false;
      setSpeaking(false);
      if (activeRef.current) startListeningRef.current();
    }
    setSpeechEnabled(!speechEnabled);
  };

  const clearError = useCallback(() => setError(''), []);

  useEffect(() => () => {
    activeRef.current = false;
    recognitionRef.current?.abort();
    window.speechSynthesis?.cancel();
    if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
    if (replyTimerRef.current !== null) window.clearTimeout(replyTimerRef.current);
  }, []);

  const supported = !!recognitionConstructor();
  const statusLabel = speaking
    ? 'Juno is speaking'
    : listening
      ? 'Listening to you…'
      : waitingForReply
        ? 'Juno is preparing a reply…'
        : sessionActive
          ? 'Ready for your next answer'
          : 'Speak naturally, or keep typing';

  return {
    supported,
    sessionActive,
    listening,
    speaking,
    waitingForReply,
    interimTranscript,
    error,
    clearError,
    voices,
    selectedVoice,
    setSelectedVoice,
    speechEnabled,
    toggleSpeech,
    start,
    stop,
    statusLabel,
  };
}
