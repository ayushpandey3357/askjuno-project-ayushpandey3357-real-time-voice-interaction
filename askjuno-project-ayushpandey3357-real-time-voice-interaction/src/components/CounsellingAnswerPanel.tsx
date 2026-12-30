// ============================================================================
// ASK JUNO — answer controls for the conversational counselling flow
// ============================================================================
// Renders the appropriate control for one counselling question: selectable
// chips, a multi-select with a confirm action, free text, or a budget amount
// with a currency selector. Voice answers are handled by the parent component
// and land in exactly the same handlers as these controls.
// ============================================================================

import { useState } from 'react';
import { AlertTriangle, ArrowRight, Check, Loader2 } from 'lucide-react';
import { QUESTIONNAIRE_CURRENCIES } from '../lib/questionnaire.ts';
import {
  OPEN_TO_SUGGESTIONS,
  SKIP_LABEL,
  type CounsellingAnswerInput,
  type CounsellingStep,
} from '../lib/counsellingFlow.ts';
import type { StudentProfile } from '../types.ts';

const CHIP_LIMIT = 9;
const CUSTOM_OPTION = '__custom__';

export function AnswerPanel({
  step,
  profile,
  error,
  countryStatus,
  currency,
  onCurrencyChange,
  fxStatus,
  onRetryFx,
  onRetryCountries,
  onAnswer,
}: {
  step: CounsellingStep;
  profile: StudentProfile;
  error: string;
  countryStatus: 'loading' | 'ready' | 'unavailable';
  currency: string;
  onCurrencyChange: (currency: string) => void;
  fxStatus: 'loading' | 'ready' | 'unavailable';
  onRetryFx: () => void;
  onRetryCountries: () => void;
  onAnswer: (input: CounsellingAnswerInput) => boolean;
}) {
  const initialSelected = step.selectedValues?.(profile) ?? [];
  const options = step.options ?? [];
  const isCountryStep = step.id === 'flow:countries';
  const initialText = (() => {
    if (step.id === 'flow:tuition-budget') {
      const value = profile.budgetInput ?? profile.budget;
      return value === '' || value === undefined ? '' : String(value);
    }
    if (step.id === 'flow:total-budget') {
      return profile.totalBudgetSkipped ? '' : String(profile.totalBudget ?? '');
    }
    if (step.id === 'flow:specialization' && profile.specializationSkipped) return '';
    if (step.id === 'flow:accommodation' && profile.accommodationSkipped) return '';
    if (step.onboardingId) return String(profile.onboardingAnswers?.[step.onboardingId] || '');
    return step.answerText(profile) || initialSelected[0] || '';
  })();
  const initialCustom = initialSelected.some(
    (value) => options.length > 0 && !options.some((option) => option.value === value),
  );
  const [selected, setSelected] = useState<string[]>(initialSelected);
  const [text, setText] = useState(initialText);
  const [customMode, setCustomMode] = useState(initialCustom);

  const submit = (input: CounsellingAnswerInput) => {
    const accepted = onAnswer(input);
    if (accepted) {
      setText('');
      setCustomMode(false);
    }
    return accepted;
  };

  const submitText = () => {
    const value = text.trim();
    if (!value) return;
    submit(
      step.currencyPicker
        ? { value, currency }
        : { value },
    );
  };

  const skip = () => submit({ value: '', skipped: true });

  const toggleMulti = (value: string) => {
    setSelected((previous) => {
      if (value === OPEN_TO_SUGGESTIONS) {
        return previous.includes(OPEN_TO_SUGGESTIONS) ? [] : [OPEN_TO_SUGGESTIONS];
      }
      const withoutOpen = previous.filter((item) => item !== OPEN_TO_SUGGESTIONS);
      return withoutOpen.includes(value)
        ? withoutOpen.filter((item) => item !== value)
        : [...withoutOpen, value];
    });
  };

  const errorBlock = error ? (
    <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {error}
    </p>
  ) : null;

  const helper = step.helper ? (
    <p className="text-xs leading-relaxed text-neutral-500">{step.helper}</p>
  ) : null;

  const skipButton = step.optional && step.kind !== 'multi' ? (
    <button
      type="button"
      onClick={skip}
      className="self-start text-xs font-medium text-neutral-500 underline decoration-neutral-300 underline-offset-2 hover:text-indigo-600"
    >
      {step.skipLabel ?? SKIP_LABEL}
    </button>
  ) : null;

  // ---- Single choice -----------------------------------------------------
  if (step.kind === 'single') {
    if (options.length === 0 || customMode) {
      return (
        <div className="space-y-2" data-step={step.id}>
          {options.length === 0 && helper}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submitText();
            }}
            className="flex items-center gap-2 rounded-2xl border border-neutral-300 bg-white p-2 focus-within:ring-2 focus-within:ring-indigo-300"
          >
            <input
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={step.placeholder || 'Type your answer'}
              maxLength={200}
              aria-label={step.question}
              className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-neutral-400"
            />
            <button
              type="submit"
              disabled={!text.trim()}
              className="grid size-9 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white disabled:opacity-40"
              aria-label="Submit answer"
            >
              <ArrowRight className="size-4" />
            </button>
          </form>
          {errorBlock}
          {customMode && (
            <button
              type="button"
              onClick={() => {
                setCustomMode(false);
                setText('');
              }}
              className="text-xs font-medium text-neutral-500 underline"
            >
              Back to the options
            </button>
          )}
          {skipButton}
        </div>
      );
    }

    if (options.length > CHIP_LIMIT) {
      return (
        <div className="space-y-2" data-step={step.id}>
          {helper}
          <div className="flex items-center gap-2">
            <select
              value={initialSelected[0] || ''}
              onChange={(event) => {
                const value = event.target.value;
                if (value === CUSTOM_OPTION) {
                  setCustomMode(true);
                  setText('');
                  return;
                }
                if (value) submit({ value });
              }}
              aria-label={step.question}
              className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Choose an option</option>
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
              {step.allowCustom && <option value={CUSTOM_OPTION}>Other (custom answer)</option>}
            </select>
          </div>
          {errorBlock}
          {skipButton}
        </div>
      );
    }

    return (
      <div className="space-y-2" data-step={step.id}>
        {helper}
        <div className="flex flex-wrap gap-2">
          {options.map((option) => {
            const active = initialSelected.includes(option.value);
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                data-selected={active ? 'true' : undefined}
                onClick={() => submit({ value: option.value })}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-neutral-300 bg-white text-neutral-700 hover:border-indigo-500 hover:bg-indigo-50 hover:text-indigo-700'
                }`}
              >
                {active && <Check className="size-3" />}
                <span>{option.label}</span>
                {option.hint && (
                  <span className={`text-[10px] ${active ? 'text-indigo-100' : 'text-neutral-400'}`}>({option.hint})</span>
                )}
              </button>
            );
          })}
          {step.allowCustom && (
            <button
              type="button"
              onClick={() => setCustomMode(true)}
              className="rounded-full border border-dashed border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600"
            >
              Other
            </button>
          )}
        </div>
        {errorBlock}
        {skipButton}
      </div>
    );
  }

  // ---- Multiple choice ---------------------------------------------------
  if (step.kind === 'multi') {
    if (options.length === 0 || (isCountryStep && countryStatus === 'unavailable')) {
      return (
        <div className="space-y-2" data-step={step.id}>
          {helper}
          {isCountryStep && countryStatus === 'unavailable' && (
            <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <AlertTriangle className="size-4 shrink-0" />
              <span className="flex-1">The live country list is unavailable right now. Type countries separated by commas.</span>
              <button type="button" onClick={onRetryCountries} className="font-semibold underline">
                Retry
              </button>
            </div>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const values = text.split(',').map((part) => part.trim()).filter(Boolean);
              if (values.length > 0) submit({ values, value: values.join(', ') });
            }}
            className="flex items-center gap-2 rounded-2xl border border-neutral-300 bg-white p-2 focus-within:ring-2 focus-within:ring-indigo-300"
          >
            <input
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={step.placeholder || 'Type your answer'}
              aria-label={step.question}
              className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-neutral-400"
            />
            <button
              type="submit"
              disabled={!text.trim()}
              className="grid size-9 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white disabled:opacity-40"
              aria-label="Submit answer"
            >
              <ArrowRight className="size-4" />
            </button>
          </form>
          {errorBlock}
          {step.optional && (
            <button type="button" onClick={skip} className="text-xs font-medium text-neutral-500 underline">
              {step.skipLabel ?? SKIP_LABEL}
            </button>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-2" data-step={step.id}>
        {helper}
        {isCountryStep && countryStatus === 'loading' && (
          <p role="status" className="flex items-center gap-2 text-xs text-neutral-500">
            <Loader2 className="size-3.5 animate-spin" /> Loading supported countries from MeetUniversity…
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {options.map((option) => {
            const active = selected.includes(option.value);
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => toggleMulti(option.value)}
                className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-neutral-300 bg-white text-neutral-700 hover:border-indigo-500 hover:bg-indigo-50 hover:text-indigo-700'
                }`}
              >
                {active && <Check className="size-3" />}
                <span>{option.label}</span>
                {option.hint && (
                  <span className={`text-[10px] ${active ? 'text-indigo-100' : 'text-neutral-400'}`}>({option.hint})</span>
                )}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={selected.length === 0}
            onClick={() => submit({ values: selected, value: selected.join(', ') })}
            className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
          >
            Continue {selected.length > 0 && `(${selected.length} selected)`} <ArrowRight className="size-3.5" />
          </button>
          {step.optional && selected.length === 0 && (
            <button type="button" onClick={skip} className="text-xs font-medium text-neutral-500 underline">
              {step.skipLabel ?? SKIP_LABEL}
            </button>
          )}
        </div>
        {step.allowCustom && !customMode && (
          <button
            type="button"
            onClick={() => setCustomMode(true)}
            className="self-start rounded-full border border-dashed border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600"
          >
            {isCountryStep ? 'Type another country' : 'Other'}
          </button>
        )}
        {step.allowCustom && customMode && (
          <div className="space-y-2">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const values = text.split(',').map((part) => part.trim()).filter(Boolean);
                if (values.length > 0) submit({ values, value: values.join(', ') });
              }}
              className="flex items-center gap-2 rounded-2xl border border-neutral-300 bg-white p-2 focus-within:ring-2 focus-within:ring-indigo-300"
            >
              <input
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder={isCountryStep ? 'Type countries, separated by commas' : step.placeholder || 'Type your answer'}
                aria-label={step.question}
                className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-neutral-400"
              />
              <button
                type="submit"
                disabled={!text.trim()}
                className="grid size-9 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white disabled:opacity-40"
                aria-label="Submit answer"
              >
                <ArrowRight className="size-4" />
              </button>
            </form>
            <button
              type="button"
              onClick={() => {
                setCustomMode(false);
                setText('');
              }}
              className="text-xs font-medium text-neutral-500 underline"
            >
              Back to the options
            </button>
          </div>
        )}
        {errorBlock}
      </div>
    );
  }

  // ---- Text and amount ---------------------------------------------------
  return (
    <div className="space-y-2" data-step={step.id}>
      {helper}
      {step.currencyPicker && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
          <label className="flex items-center gap-1.5">
            Currency
            <select
              value={currency}
              onChange={(event) => onCurrencyChange(event.target.value)}
              className="rounded-lg border border-neutral-300 bg-white px-2 py-1 text-xs"
            >
              {QUESTIONNAIRE_CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </label>
          {currency !== 'INR' && fxStatus !== 'ready' && (
            <span className="inline-flex items-center gap-1 text-amber-700">
              <AlertTriangle className="size-3.5" /> Live exchange rates unavailable.
              <button type="button" onClick={onRetryFx} className="font-semibold underline">
                Retry
              </button>
            </span>
          )}
          {currency !== 'INR' && fxStatus === 'ready' && (
            <span>Converted with live exchange rates.</span>
          )}
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submitText();
        }}
        className="flex items-center gap-2 rounded-2xl border border-neutral-300 bg-white p-2 focus-within:ring-2 focus-within:ring-indigo-300"
      >
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          inputMode={step.kind === 'number' || step.format === 'year' || step.format === 'score' ? 'decimal' : 'text'}
          placeholder={step.placeholder || (step.kind === 'number' ? 'Enter an amount' : 'Type your answer')}
          maxLength={step.kind === 'number' ? 20 : 200}
          aria-label={step.question}
          className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-neutral-400"
        />
        <button
          type="submit"
          disabled={!text.trim()}
          className="grid size-9 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40"
          aria-label="Submit answer"
        >
          <ArrowRight className="size-4" />
        </button>
      </form>
      {errorBlock}
      {skipButton}
    </div>
  );
}
