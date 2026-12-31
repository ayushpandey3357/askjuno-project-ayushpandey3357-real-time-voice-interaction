// ============================================================================
// ASK JUNO — chat composer
// ============================================================================
// The compact pill composer at the bottom of the counselling conversation.
//
// One conversation, two ways in:
//   • Typed text goes through `onSubmit`, which is the same answer resolver the
//     voice transcripts use — so typing and speaking fill the same profile.
//   • The microphone starts the shared voice session (`useVoiceSession`) that
//     was previously only reachable from the "Talk with Juno" card. Speech is
//     recognised, spoken back by `speechSynthesis`, and handed to the very same
//     answer handler, so the transcript, profile and progress stay in one place.
//
// The three-dot menu switches the *conversation mode* (Discovery / Full Plan).
// That is the existing counselling-plan switch, not the three paid journey
// stages (Discover, Evaluate, Plan) — the menu says so explicitly.
// ============================================================================

import { useEffect, useId, useRef, useState } from 'react';
import type { ComponentType, KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Check,
  ClipboardList,
  Compass,
  Mic,
  MicOff,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import type { VoiceSession } from '../../lib/useVoiceSession';

export type ConversationMode = 'discover' | 'full';

const MODES: Array<{
  value: ConversationMode;
  label: string;
  summary: string;
  description: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
}> = [
  {
    value: 'discover',
    label: 'Discovery',
    summary: 'Short guided conversation',
    description: 'Only the essentials, then an indicative country, course and university match report.',
    icon: Compass,
  },
  {
    value: 'full',
    label: 'Full Plan',
    summary: 'Complete admission plan',
    description: 'Academics, tests, experience, documents, funding and admission strategy.',
    icon: ClipboardList,
  },
];

export interface ChatComposerProps {
  /** Active conversation mode. */
  mode: ConversationMode;
  onModeChange: (mode: ConversationMode) => void;
  /** The journey switch only exists in builds where the Stage 1 journey is on. */
  showModeMenu: boolean;
  /** Shared voice session — the same one any other voice surface would use. */
  voice: VoiceSession;
  /** Send typed text through the conversation. Returns false when unused. */
  onSubmit: (text: string) => boolean;
  /** Existing conversation actions exposed behind the "+" button. */
  onEditEarlierAnswer?: () => void;
  onStartOver?: () => void;
  placeholder?: string;
  /** True when there is no question to answer (plan complete, or read-only). */
  disabled?: boolean;
  disabledHint?: string;
  /** Small right-aligned note under the composer. */
  note?: string;
}

interface MenuEntry {
  id: string;
  label: string;
  badge?: string;
  description?: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  checked?: boolean;
  onSelect: () => void;
}

/** Keyboard-driven, dismissible menu used by both composer menus. */
function ComposerMenu({
  entries,
  label,
  onClose,
  className = '',
}: {
  entries: MenuEntry[];
  label: string;
  onClose: () => void;
  className?: string;
}) {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const radio = entries.some((entry) => entry.checked !== undefined);
  const labelId = useId();

  const focusAt = (index: number) => {
    const items = itemRefs.current.filter((item): item is HTMLButtonElement => Boolean(item));
    if (items.length === 0) return;
    const next = (index + items.length) % items.length;
    items[next]?.focus();
  };

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current.filter((item): item is HTMLButtonElement => Boolean(item));
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusAt(current + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusAt(current - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusAt(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusAt(items.length - 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'Tab') {
      onClose();
    }
  };

  return (
    <div
      className={`absolute bottom-full left-0 z-30 mb-2 w-[19rem] max-w-[calc(100vw-2rem)] rounded-2xl border border-neutral-200 bg-white p-1.5 shadow-xl ${className}`}
    >
      <p id={labelId} className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
        {label}
      </p>
      <div role="menu" aria-labelledby={labelId} onKeyDown={onMenuKeyDown}>
        {entries.map((entry, index) => {
          const Icon = entry.icon;
          return (
            <button
              key={entry.id}
              ref={(node) => {
                itemRefs.current[index] = node;
              }}
              type="button"
              role={radio ? 'menuitemradio' : 'menuitem'}
              aria-checked={radio ? Boolean(entry.checked) : undefined}
              onClick={() => {
                entry.onSelect();
                onClose();
              }}
              className={`flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-indigo-50/70 focus-visible:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-300 ${
                entry.checked ? 'bg-indigo-50/60' : ''
              }`}
            >
              <Icon className={`mt-0.5 size-4 shrink-0 ${entry.checked ? 'text-indigo-600' : 'text-neutral-400'}`} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-neutral-800">{entry.label}</span>
                  {entry.badge && (
                    <span className="rounded-full bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-500">
                      {entry.badge}
                    </span>
                  )}
                </span>
                {entry.description && (
                  <span className="mt-0.5 block text-[11px] leading-relaxed text-neutral-500">{entry.description}</span>
                )}
              </span>
              {entry.checked !== undefined && (
                <Check className={`mt-0.5 size-3.5 shrink-0 ${entry.checked ? 'text-indigo-600' : 'text-transparent'}`} aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>
      {radio && (
        <p className="mt-1 border-t border-neutral-100 px-2.5 pb-1 pt-2 text-[10px] leading-relaxed text-neutral-400">
          Conversation mode — separate from the Discover, Evaluate and Plan stages. Switching keeps every answer so far.
        </p>
      )}
    </div>
  );
}

export function ChatComposer({
  mode,
  onModeChange,
  showModeMenu,
  voice,
  onSubmit,
  onEditEarlierAnswer,
  onStartOver,
  placeholder = 'Talk with Juno...',
  disabled = false,
  disabledHint,
  note,
}: ChatComposerProps) {
  const [value, setValue] = useState('');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [actionMenuOpen, setActionMenuOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const modeRootRef = useRef<HTMLDivElement | null>(null);
  const modeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const actionRootRef = useRef<HTMLDivElement | null>(null);
  const actionTriggerRef = useRef<HTMLButtonElement | null>(null);
  const hintId = useId();

  const activeMode = MODES.find((item) => item.value === mode) ?? MODES[0];
  const ActiveModeIcon = activeMode.icon;
  const hasText = value.trim().length > 0;
  const canSend = hasText && !disabled;

  // One row grows with the text, up to about four lines, then scrolls.
  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = '0px';
    node.style.height = `${Math.min(node.scrollHeight, 116)}px`;
  }, [value]);

  useEffect(() => {
    if (!modeMenuOpen && !actionMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      const insideMode = modeRootRef.current?.contains(target);
      const insideAction = actionRootRef.current?.contains(target);
      if (!insideMode) setModeMenuOpen(false);
      if (!insideAction) setActionMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [modeMenuOpen, actionMenuOpen]);

  useEffect(() => {
    if (!modeMenuOpen) return;
    const focusTimer = window.setTimeout(() => {
      const checkedIndex = MODES.findIndex((item) => item.value === mode);
      const items = modeRootRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
      items?.[checkedIndex >= 0 ? checkedIndex : 0]?.focus();
    }, 0);
    return () => window.clearTimeout(focusTimer);
  }, [modeMenuOpen, mode]);

  const restoreModeFocus = () => {
    modeTriggerRef.current?.focus();
  };

  const send = () => {
    const text = value.trim();
    if (!text || disabled) return;
    const accepted = onSubmit(text);
    if (accepted) setValue('');
    // Keep the caret in the composer without letting the browser scroll the page.
    textareaRef.current?.focus({ preventScroll: true });
  };

  const toggleVoice = () => {
    if (voice.sessionActive) {
      voice.stop();
      return;
    }
    voice.start();
  };

  const quickActions: MenuEntry[] = [
    ...(onEditEarlierAnswer
      ? [{
          id: 'edit-answer',
          label: 'Edit an earlier answer',
          description: 'Open your plan so far and change any answer.',
          icon: Pencil,
          onSelect: onEditEarlierAnswer,
        }]
      : []),
    ...(onStartOver
      ? [{
          id: 'start-over',
          label: 'Start over',
          description: 'Clear the answers in this conversation.',
          icon: RotateCcw,
          onSelect: onStartOver,
        }]
      : []),
  ];

  const modeEntries: MenuEntry[] = MODES.map((item) => ({
    id: item.value,
    label: item.label,
    badge: item.summary,
    description: item.description,
    icon: item.icon,
    checked: item.value === mode,
    onSelect: () => onModeChange(item.value),
  }));

  return (
    <form
      aria-label="Message Juno"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      className="border-t border-neutral-200 bg-white/95 px-3 pb-3 pt-2.5 backdrop-blur sm:px-4"
    >
      {/* Recording / speaking state */}
      {voice.sessionActive && (
        <div className="mb-2 flex items-center gap-2.5 rounded-2xl border border-indigo-100 bg-indigo-50/70 px-3 py-2">
          <span className="relative grid size-6 shrink-0 place-items-center" aria-hidden="true">
            <span className={`absolute inset-0 rounded-full bg-indigo-400/40 motion-reduce:animate-none ${voice.listening ? 'animate-ping' : ''}`} />
            <span className="relative grid size-6 place-items-center rounded-full bg-indigo-600 text-white">
              <Mic className="size-3.5" />
            </span>
          </span>
          <span className="min-w-0 flex-1">
            <span role="status" aria-live="polite" className="block truncate text-[11px] font-semibold text-indigo-800">
              {voice.statusLabel}
            </span>
            <span className="block truncate text-[11px] text-indigo-700/80">
              {voice.interimTranscript
                ? `“${voice.interimTranscript}”`
                : voice.supported
                  ? 'Speak normally — your words join this conversation.'
                  : 'Voice input isn’t available in this browser. Keep typing instead.'}
            </span>
          </span>
          <span className="hidden h-5 items-center gap-0.5 text-indigo-500 sm:flex" aria-hidden="true">
            {Array.from({ length: 9 }, (_, index) => (
              <span
                key={index}
                className={`voice-wave-bar rounded-full ${voice.listening ? 'voice-wave-active' : ''}`}
                style={{ animationDelay: `${index * 60}ms`, height: `${6 + ((index * 5) % 12)}px` }}
              />
            ))}
          </span>
          <button
            type="button"
            onClick={voice.stop}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:border-indigo-400 hover:text-indigo-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <MicOff className="size-3" aria-hidden="true" /> Stop
          </button>
        </div>
      )}

      {/* The composer pill */}
      <div className="flex items-end gap-0.5 rounded-[1.75rem] border border-neutral-200 bg-white p-1 shadow-sm transition focus-within:border-indigo-300 focus-within:shadow-md sm:gap-1 sm:p-1.5">
        {quickActions.length > 0 && (
          <div className="relative" ref={actionRootRef}>
            <button
              ref={actionTriggerRef}
              type="button"
              aria-label="More conversation actions"
              aria-haspopup="menu"
              aria-expanded={actionMenuOpen}
              onClick={() => {
                setModeMenuOpen(false);
                setActionMenuOpen((open) => !open);
              }}
              className={`grid size-8 shrink-0 place-items-center rounded-full text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 sm:size-9 ${
                actionMenuOpen ? 'bg-neutral-100 text-neutral-700' : ''
              }`}
            >
              <Plus className={`size-4 transition-transform duration-200 ${actionMenuOpen ? 'rotate-45' : ''}`} aria-hidden="true" />
            </button>
            {actionMenuOpen && (
              <ComposerMenu
                label="Conversation actions"
                entries={quickActions}
                onClose={() => {
                  setActionMenuOpen(false);
                  actionTriggerRef.current?.focus();
                }}
              />
            )}
          </div>
        )}

        <label htmlFor="juno-composer-input" className="sr-only">
          Message Juno
        </label>
        <textarea
          id="juno-composer-input"
          ref={textareaRef}
          rows={1}
          value={value}
          disabled={disabled}
          placeholder={disabled ? disabledHint || placeholder : placeholder}
          aria-describedby={hintId}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              send();
            }
          }}
          className="max-h-[7.25rem] min-h-8 min-w-0 flex-1 resize-none bg-transparent px-1 py-1.5 text-sm leading-6 text-neutral-800 placeholder:text-neutral-400 focus:outline-none disabled:cursor-not-allowed disabled:text-neutral-400 sm:min-h-9 sm:px-1.5 sm:py-2"
        />

        {showModeMenu && (
          <div className="relative" ref={modeRootRef}>
            <button
              ref={modeTriggerRef}
              type="button"
              aria-label={`Conversation mode: ${activeMode.label}. Change mode`}
              aria-haspopup="menu"
              aria-expanded={modeMenuOpen}
              onClick={() => {
                setActionMenuOpen(false);
                setModeMenuOpen((open) => !open);
              }}
              className={`grid size-8 shrink-0 place-items-center rounded-full text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 sm:size-9 ${
                modeMenuOpen ? 'bg-neutral-100 text-neutral-700' : ''
              }`}
            >
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </button>
            {modeMenuOpen && (
              <ComposerMenu
                label="Conversation mode"
                entries={modeEntries}
                onClose={() => {
                  setModeMenuOpen(false);
                  restoreModeFocus();
                }}
                className="left-auto right-0"
              />
            )}
          </div>
        )}

        <button
          type="button"
          onClick={toggleVoice}
          disabled={disabled}
          aria-label={voice.sessionActive ? 'Stop voice input' : 'Start voice input'}
          aria-pressed={voice.sessionActive}
          title={voice.supported ? 'Speak your answer' : 'This browser has no speech recognition — type instead'}
          className={`grid size-8 shrink-0 place-items-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 disabled:cursor-not-allowed disabled:text-neutral-300 sm:size-9 ${
            voice.sessionActive
              ? 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-700'
              : 'text-neutral-500 hover:bg-neutral-100 hover:text-indigo-600'
          }`}
        >
          {voice.sessionActive ? <MicOff className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
        </button>

        {canSend && (
          <button
            type="submit"
            aria-label="Send message"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-indigo-600 text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 focus-visible:ring-offset-1 sm:size-9"
          >
            <ArrowUp className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Active mode + keyboard hint, kept subtle */}
      <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
        <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-600">
          <ActiveModeIcon className="size-3 text-indigo-500" aria-hidden="true" />
          {activeMode.label} mode
        </span>
        <span id={hintId} className="hidden truncate text-[10px] text-neutral-400 sm:block">
          {disabled ? 'Nothing left to answer in this conversation' : note ?? 'Enter to send · Shift + Enter for a new line · Mic to speak'}
        </span>
      </div>

      {/* Voice is browser-native here: say so when this browser has no recognition. */}
      {!voice.supported && !disabled && (
        <p className="mt-1 flex items-start gap-1 px-1 text-[10px] leading-relaxed text-amber-700">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          Voice input isn’t available in this browser — typing works exactly the same.
        </p>
      )}

      {/* Microphone permissions and playback problems from the shared voice session. */}
      {voice.error && (
        <p role="alert" className="mt-1 flex items-start gap-1.5 px-1 text-[11px] leading-relaxed text-rose-700">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span className="flex-1">{voice.error}</span>
          <button
            type="button"
            onClick={voice.clearError}
            aria-label="Dismiss voice message"
            className="grid size-4 shrink-0 place-items-center rounded-full text-rose-500 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        </p>
      )}
    </form>
  );
}
