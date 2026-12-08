import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Radio, Volume2, VolumeX } from 'lucide-react';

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

interface VoiceAssistantProps {
  latestMessage: { id: number; text: string } | null;
  onTranscript: (transcript: string) => boolean;
}

function recognitionConstructor(): RecognitionConstructor | undefined {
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

export function VoiceAssistant({ latestMessage, onTranscript }: VoiceAssistantProps) {
  const [expanded, setExpanded] = useState(false);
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
    if (!('speechSynthesis' in window)) return;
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

  useEffect(() => () => {
    activeRef.current = false;
    recognitionRef.current?.abort();
    window.speechSynthesis?.cancel();
    if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
    if (replyTimerRef.current !== null) window.clearTimeout(replyTimerRef.current);
  }, []);

  const startVoiceSession = () => {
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
  };

  const stopVoiceSession = () => {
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
  };

  const supported = !!recognitionConstructor();

  return (
    <section className="overflow-hidden rounded-2xl border border-indigo-100 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-3">
          <div className={`grid size-10 place-items-center rounded-full ${sessionActive ? 'bg-indigo-100 text-indigo-700' : 'bg-neutral-100 text-neutral-500'}`}>
            <Mic className="size-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-neutral-800">Talk with Juno</h2>
            <p className="text-xs text-neutral-500">Voice and text share your journey</p>
          </div>
        </div>
        <button
          type="button"
          aria-label={expanded ? 'Close voice controls' : 'Open microphone and voice controls'}
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="rounded-full border border-neutral-200 px-3.5 py-1.5 text-xs font-semibold text-neutral-700 transition hover:border-indigo-300 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          {expanded ? 'Close voice' : 'Open voice'}
        </button>
      </div>

      {expanded && (
        <div className="border-t border-indigo-50 bg-gradient-to-br from-indigo-50/80 via-white to-violet-50/70 px-4 py-5 sm:px-6">
          <div className="flex flex-col items-center text-center">
            <div className={`voice-orb mb-3 grid size-[74px] place-items-center rounded-full text-white shadow-lg shadow-indigo-200 ${listening ? 'voice-orb-listening' : 'bg-gradient-to-br from-indigo-500 to-violet-600'}`}>
              {listening ? <Mic className="size-7" aria-hidden="true" /> : <Radio className="size-7" aria-hidden="true" />}
            </div>
            <p className="text-sm font-semibold text-neutral-800" role="status" aria-live="polite">
              {speaking ? 'Juno is speaking' : listening ? 'Listening to you…' : waitingForReply ? 'Juno is preparing a reply…' : sessionActive ? 'Ready for your next answer' : 'Speak naturally, or keep typing'}
            </p>
            <div className={`my-3 flex h-7 items-center justify-center gap-1 ${listening ? 'text-indigo-500' : 'text-indigo-200'}`} aria-hidden="true">
              {Array.from({ length: 19 }, (_, index) => (
                <span
                  key={index}
                  className={`voice-wave-bar rounded-full ${listening ? 'voice-wave-active' : ''}`}
                  style={{ animationDelay: `${index * 45}ms`, height: `${8 + ((index * 7) % 17)}px` }}
                />
              ))}
            </div>
            <p className="min-h-5 max-w-xl text-xs text-neutral-500">
              {interimTranscript || (listening ? 'Go ahead — Juno will listen after each reply.' : 'Your spoken answers appear in the conversation transcript.')}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {sessionActive ? (
              <button
                type="button"
                onClick={stopVoiceSession}
                className="inline-flex items-center gap-2 rounded-full bg-neutral-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2"
              >
                <MicOff className="size-4" aria-hidden="true" /> End voice
              </button>
            ) : (
              <button
                type="button"
                onClick={startVoiceSession}
                disabled={!supported}
                className="inline-flex items-center gap-2 rounded-full bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-neutral-300"
              >
                <Mic className="size-4" aria-hidden="true" /> Start talking
              </button>
            )}
            <button
              type="button"
              aria-label="Read Juno’s replies aloud"
              aria-pressed={speechEnabled}
              onClick={() => {
                if (speechEnabled) {
                  window.speechSynthesis?.cancel();
                  speakingRef.current = false;
                  setSpeaking(false);
                  if (activeRef.current) startListeningRef.current();
                }
                setSpeechEnabled((enabled) => !enabled);
              }}
              className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white px-4 py-2.5 text-sm font-medium text-neutral-700 transition hover:border-indigo-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              {speechEnabled ? <Volume2 className="size-4" aria-hidden="true" /> : <VolumeX className="size-4" aria-hidden="true" />}
              {speechEnabled ? 'Replies on' : 'Replies off'}
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            {voices.length > 0 && (
              <label className="flex items-center gap-2 text-xs text-neutral-500">
                Juno’s voice
                <select
                  value={selectedVoice}
                  onChange={(event) => setSelectedVoice(event.target.value)}
                  className="max-w-[220px] rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-xs text-neutral-700 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                >
                  <option value="">Default browser voice</option>
                  {voices.map((voice) => (
                    <option key={voice.voiceURI} value={voice.voiceURI}>
                      {voice.name} {voice.lang ? `(${voice.lang})` : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!supported && (
              <p className="text-xs text-amber-700">Voice input isn’t supported by this browser. The chat is still available by text.</p>
            )}
          </div>
          {error && <p role="alert" className="mx-auto mt-3 max-w-xl text-center text-xs text-rose-700">{error}</p>}
          <p className="mt-3 text-center text-[11px] text-neutral-400">Voice availability depends on your browser and microphone permissions.</p>
        </div>
      )}
    </section>
  );
}
