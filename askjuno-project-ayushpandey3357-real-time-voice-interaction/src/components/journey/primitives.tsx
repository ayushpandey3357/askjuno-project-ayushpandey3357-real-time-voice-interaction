// ============================================================================
// ASK JUNO — three-stage journey UI primitives
// ============================================================================
// Small, shared building blocks for the journey screens. They follow the
// existing Ask Juno conventions (rounded-2xl white cards, neutral borders,
// indigo accents, serif headings, uppercase micro-labels) so the new screens
// look native next to the counselling conversation.
// ============================================================================

import { useEffect, useRef, type ReactNode } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Circle,
  Info,
  Lock,
  MinusCircle,
  Upload,
  X,
} from 'lucide-react';
import { Badge, Button, Card } from '../ui';
import { PROPOSED_PRICE_NOTE, type StagePrice } from '../../lib/threeStageJourney.ts';

// ---------------------------------------------------------------------------
// Structure
// ---------------------------------------------------------------------------

export function SectionCard({
  eyebrow,
  title,
  description,
  actions,
  children,
  className = '',
  id,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <div id={id}>
    <Card className={className}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {eyebrow && (
            <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">{eyebrow}</p>
          )}
          <h2 className="mt-1 font-serif text-2xl leading-tight text-neutral-900">{title}</h2>
          {description && (
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-neutral-600">{description}</p>
          )}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div className="mt-4">{children}</div>
    </Card>
    </div>
  );
}

export function PageHeader({
  stage,
  title,
  description,
  actions,
}: {
  stage: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <header>
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-600">
        {stage}
      </p>
      <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="max-w-3xl font-serif text-3xl leading-tight text-neutral-900 sm:text-4xl">{title}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-neutral-600">{description}</p>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

// ---------------------------------------------------------------------------
// Price and status
// ---------------------------------------------------------------------------

export function PriceTag({ price, size = 'lg' }: { price: StagePrice; size?: 'sm' | 'lg' }) {
  return (
    <div className="flex flex-wrap items-baseline gap-2">
      <span
        className={`font-serif text-neutral-900 ${size === 'lg' ? 'text-3xl' : 'text-xl'}`}
      >
        {price.display}
      </span>
      <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700">
        Proposed
      </span>
    </div>
  );
}

export function ProposedPriceNote({ className = '' }: { className?: string }) {
  return (
    <p className={`flex items-start gap-1.5 text-[11px] leading-relaxed text-neutral-500 ${className}`}>
      <Info className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
      <span>{PROPOSED_PRICE_NOTE}</span>
    </p>
  );
}

const STATE_TONES: Record<string, 'neutral' | 'indigo' | 'emerald' | 'amber' | 'rose'> = {
  complete: 'emerald',
  uploaded: 'emerald',
  'in-progress': 'indigo',
  selected: 'indigo',
  available: 'indigo',
  pending: 'amber',
  'optional-missing': 'neutral',
  locked: 'neutral',
  'not-applicable': 'neutral',
  unavailable: 'neutral',
  missing: 'rose',
  error: 'rose',
};

const STATE_LABELS: Record<string, string> = {
  complete: 'Completed',
  'in-progress': 'In progress',
  available: 'Available',
  locked: 'Locked',
  pending: 'Pending',
  uploaded: 'Uploaded',
  selected: 'Selected on this device',
  'optional-missing': 'Optional — not added',
  'not-applicable': 'Not needed',
  unavailable: 'Could not check',
  missing: 'Missing',
  error: 'Needs attention',
};

export function StatePill({ state, label }: { state: string; label?: string }) {
  return <Badge tone={STATE_TONES[state] ?? 'neutral'}>{label ?? STATE_LABELS[state] ?? state}</Badge>;
}

export function ProgressBar({
  percent,
  label,
  valueText,
  ariaLabel = 'Progress',
  tone = 'indigo',
}: {
  percent: number;
  label?: string;
  valueText?: string;
  ariaLabel?: string;
  /** Locked stages use a neutral tone so a saved draft never looks "done". */
  tone?: 'indigo' | 'neutral';
}) {
  const safe = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div>
      {label && (
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
          <span>{label}</span>
          <span className={`font-semibold ${tone === 'neutral' ? 'text-neutral-500' : 'text-indigo-600'}`}>
            {valueText ?? `${safe}%`}
          </span>
        </div>
      )}
      <div
        className="h-2 overflow-hidden rounded-full bg-neutral-100"
        role="progressbar"
        aria-valuenow={safe}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={valueText ?? `${safe}% complete`}
        aria-label={ariaLabel}
      >
        <div
          className={`h-full rounded-full transition-all duration-500 ${
            tone === 'neutral' ? 'bg-neutral-300' : 'bg-indigo-600'
          }`}
          style={{ width: `${safe}%` }}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Lists and notes
// ---------------------------------------------------------------------------

export function TickList({ items, icon = 'check' }: { items: string[]; icon?: 'check' | 'dot' }) {
  return (
    <ul className="space-y-1.5">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-2 text-sm leading-relaxed text-neutral-700">
          {icon === 'check' ? (
            <Check className="mt-1 size-3.5 shrink-0 text-indigo-500" aria-hidden="true" />
          ) : (
            <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-neutral-300" />
          )}
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export function InlineNote({
  tone = 'neutral',
  children,
  title,
}: {
  tone?: 'neutral' | 'info' | 'warning' | 'success';
  children: ReactNode;
  title?: string;
}) {
  const tones = {
    neutral: 'border-neutral-200 bg-neutral-50 text-neutral-600',
    info: 'border-indigo-100 bg-indigo-50/70 text-indigo-900',
    warning: 'border-amber-200 bg-amber-50 text-amber-900',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  } as const;
  const Icon = tone === 'warning' ? AlertCircle : tone === 'success' ? CheckCircle2 : Info;
  return (
    <div className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed ${tones[tone]}`}>
      <Icon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Accessible form controls
// ---------------------------------------------------------------------------

const CHIP_BASE =
  'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition focus-within:ring-2 focus-within:ring-indigo-300 focus-within:ring-offset-1';
const CHIP_OFF = 'border-neutral-300 bg-white text-neutral-700 hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-700';
const CHIP_ON = 'border-indigo-600 bg-indigo-600 text-white shadow-sm';

export function ChoiceGroup({
  legend,
  helper,
  error,
  name,
  options,
  value,
  selected,
  onChange,
  multiple = false,
  optional,
  columns = false,
}: {
  legend: string;
  helper?: string;
  error?: string;
  name: string;
  options: readonly string[];
  /** Single-choice value. */
  value?: string;
  /** Multi-choice values. */
  selected?: string[];
  onChange: (next: string | string[]) => void;
  multiple?: boolean;
  optional?: boolean;
  columns?: boolean;
}) {
  const helperId = helper ? `${name}-helper` : undefined;
  const errorId = error ? `${name}-error` : undefined;
  return (
    <fieldset
      className="border-0 p-0"
      aria-describedby={[helperId, errorId].filter(Boolean).join(' ') || undefined}
      aria-invalid={error ? true : undefined}
    >
      <legend className="text-sm font-medium text-neutral-800">
        {legend}
        {optional && <span className="ml-1.5 text-[11px] font-normal text-neutral-400">Optional</span>}
      </legend>
      {helper && (
        <p id={helperId} className="mt-1 text-xs leading-relaxed text-neutral-500">
          {helper}
        </p>
      )}
      <div
        className={`mt-2 flex flex-wrap gap-2 ${columns ? 'sm:grid sm:grid-cols-2 sm:justify-items-start sm:gap-2' : ''}`}
      >
        {options.map((option) => {
          const checked = multiple ? Boolean(selected?.includes(option)) : value === option;
          const inputType = multiple ? 'checkbox' : 'radio';
          return (
            <label key={option} className={`${CHIP_BASE} ${checked ? CHIP_ON : CHIP_OFF}`}>
              <input
                type={inputType}
                name={name}
                value={option}
                checked={checked}
                className="sr-only"
                onChange={() => {
                  if (!multiple) {
                    onChange(option);
                    return;
                  }
                  const current = new Set(selected ?? []);
                  if (current.has(option)) current.delete(option);
                  else current.add(option);
                  onChange([...current]);
                }}
              />
              {checked && <Check className="size-3" aria-hidden="true" />}
              <span>{option}</span>
            </label>
          );
        })}
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-1.5 flex items-center gap-1 text-xs font-medium text-rose-700">
          <AlertCircle className="size-3.5" aria-hidden="true" /> {error}
        </p>
      )}
    </fieldset>
  );
}

export function TextField({
  id,
  label,
  helper,
  error,
  value,
  onChange,
  placeholder,
  optional,
  multiline = false,
  maxLength,
  type = 'text',
}: {
  id: string;
  label: string;
  helper?: string;
  error?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  optional?: boolean;
  multiline?: boolean;
  maxLength?: number;
  type?: 'text' | 'email' | 'tel';
}) {
  const helperId = helper ? `${id}-helper` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [helperId, errorId].filter(Boolean).join(' ') || undefined;
  const shared = {
    id,
    value,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    placeholder,
    maxLength,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
    className:
      'mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800 shadow-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200',
  } as const;
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-neutral-800">
        {label}
        {optional && <span className="ml-1.5 text-[11px] font-normal text-neutral-400">Optional</span>}
      </label>
      {helper && (
        <p id={helperId} className="mt-0.5 text-xs leading-relaxed text-neutral-500">
          {helper}
        </p>
      )}
      {multiline ? (
        <textarea {...shared} rows={3} className={`${shared.className} resize-y`} />
      ) : (
        <input {...shared} type={type} />
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1 flex items-center gap-1 text-xs font-medium text-rose-700">
          <AlertCircle className="size-3.5" aria-hidden="true" /> {error}
        </p>
      )}
    </div>
  );
}

/** A compact file picker that never claims the file was uploaded. */
export function LocalFilePicker({
  id,
  label,
  onPick,
  disabled,
}: {
  id: string;
  label: string;
  onPick: (file: { name: string; size: number }) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <div className="flex items-center gap-2">
      <input
        ref={inputRef}
        id={id}
        type="file"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onPick({ name: file.name, size: file.size });
          event.target.value = '';
        }}
      />
      <Button
        variant="secondary"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="gap-1.5 px-3 py-1.5 text-xs"
      >
        <Upload className="size-3.5" aria-hidden="true" /> {label}
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Icon states for the checklist and report
// ---------------------------------------------------------------------------

export function StateIcon({ state }: { state: string }) {
  if (state === 'uploaded') return <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />;
  if (state === 'selected') return <Upload className="size-4 text-indigo-600" aria-hidden="true" />;
  if (state === 'pending' || state === 'missing') {
    return <AlertCircle className="size-4 text-amber-600" aria-hidden="true" />;
  }
  if (state === 'locked') return <Lock className="size-4 text-neutral-400" aria-hidden="true" />;
  if (state === 'not-applicable') return <MinusCircle className="size-4 text-neutral-300" aria-hidden="true" />;
  if (state === 'optional-missing') return <Circle className="size-4 text-neutral-300" aria-hidden="true" />;
  return <Info className="size-4 text-neutral-400" aria-hidden="true" />;
}

// ---------------------------------------------------------------------------
// Pending-integration dialog (payment, booking, registration, upload)
// ---------------------------------------------------------------------------

/** Content for the shared pending-integration dialog. */
export interface PendingActionContent {
  title: string;
  description: string;
  points?: string[];
  footnote?: string;
}

export function PendingActionDialog({
  open,
  title,
  description,
  points,
  footnote,
  onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  points?: string[];
  footnote?: string;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-neutral-900/40 p-4"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="pending-action-title"
        aria-describedby="pending-action-description"
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-600">
              Pending integration
            </p>
            <h2 id="pending-action-title" className="mt-1 font-serif text-xl leading-tight text-neutral-900">
              {title}
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid size-8 shrink-0 place-items-center rounded-full border border-neutral-200 text-neutral-500 hover:border-indigo-300 hover:text-indigo-600"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <p id="pending-action-description" className="mt-3 text-sm leading-relaxed text-neutral-700">
          {description}
        </p>
        {points && points.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {points.map((point) => (
              <li key={point} className="flex items-start gap-2 text-xs leading-relaxed text-neutral-600">
                <Circle className="mt-1 size-2 shrink-0 text-neutral-300" aria-hidden="true" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        )}
        {footnote && <p className="mt-3 text-[11px] leading-relaxed text-neutral-500">{footnote}</p>}
        <div className="mt-5 flex justify-end">
          <Button onClick={onClose}>Close</Button>
        </div>
      </section>
    </div>
  );
}
