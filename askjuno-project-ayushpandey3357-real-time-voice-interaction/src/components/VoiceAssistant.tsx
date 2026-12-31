import { useState } from 'react';
import { Mic, MicOff, Radio, Volume2, VolumeX } from 'lucide-react';
import { useVoiceSession } from '../lib/useVoiceSession';

interface VoiceAssistantProps {
  latestMessage: { id: number; text: string } | null;
  onTranscript: (transcript: string) => boolean;
}

/**
 * The full "Talk with Juno" voice card.
 *
 * The speech engine lives in `useVoiceSession` so the counselling composer and
 * this card share one implementation. For the chat composer inside the
 * counselling conversation, see `journey/ChatComposer.tsx`.
 */
export function VoiceAssistant({ latestMessage, onTranscript }: VoiceAssistantProps) {
  const [expanded, setExpanded] = useState(false);
  const {
    supported,
    sessionActive,
    listening,
    interimTranscript,
    error,
    voices,
    selectedVoice,
    setSelectedVoice,
    speechEnabled,
    toggleSpeech,
    start,
    stop,
    statusLabel,
  } = useVoiceSession({ latestMessage, onTranscript });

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
              {statusLabel}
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
                onClick={stop}
                className="inline-flex items-center gap-2 rounded-full bg-neutral-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2"
              >
                <MicOff className="size-4" aria-hidden="true" /> End voice
              </button>
            ) : (
              <button
                type="button"
                onClick={start}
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
              onClick={toggleSpeech}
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
