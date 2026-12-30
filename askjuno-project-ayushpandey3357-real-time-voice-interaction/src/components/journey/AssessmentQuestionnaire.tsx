// ============================================================================
// ASK JUNO — Stage 2 assessment questionnaire
// ============================================================================
// The question screens for the Profile Strength Assessment. Fields reuse what
// the counselling profile already knows (English test, entrance test, work
// experience, projects) and add the items the full plan does not ask, such as
// certifications, extracurriculars, CV/SOP readiness and profile confidence.
//
// Answers live in the device-local Stage 2 draft: nothing is submitted, scored
// or sent to an expert from this screen.
// ============================================================================

import { useState } from 'react';
import { ArrowRight, CheckCircle2, Sparkles } from 'lucide-react';
import { Button, Card } from '../ui';
import {
  ASSESS_SECTIONS,
  DRAFT_NOTE,
  assessFieldsFor,
  assessMultiOf,
  assessValueOf,
  stageTwoProgress,
  type AssessField,
  type StageTwoDraft,
} from '../../lib/threeStageJourney.ts';
import type { StudentProfile } from '../../types.ts';
import { ChoiceGroup, InlineNote, ProgressBar, TextField } from './primitives.tsx';

export function AssessmentQuestionnaire({
  profile,
  draft,
  onChange,
  onContinue,
}: {
  profile: StudentProfile;
  draft: StageTwoDraft;
  onChange: (patch: Partial<StageTwoDraft>) => void;
  onContinue: () => void;
}) {
  const [showErrors, setShowErrors] = useState(false);
  const fields = assessFieldsFor(profile, draft);
  const progress = stageTwoProgress(profile, draft);
  const reused = fields.filter(
    (field) => field.fromProfile && !String(draft.answers[field.id] ?? '').trim() && field.prefill?.(profile),
  ).length;

  const missing = (field: AssessField): boolean => {
    if (field.optional) return false;
    return field.kind === 'multi'
      ? assessMultiOf(profile, draft, field.id).length === 0
      : !assessValueOf(profile, draft, field.id).trim();
  };

  const setSingle = (field: AssessField, value: string) => {
    onChange({ answers: { ...draft.answers, [field.id]: value } });
  };
  const setMulti = (field: AssessField, values: string[]) => {
    onChange({ multi: { ...draft.multi, [field.id]: values } });
  };

  const submit = () => {
    const firstMissing = fields.find(missing);
    if (firstMissing) {
      setShowErrors(true);
      const node = document.getElementById(firstMissing.id);
      node?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      node?.focus?.();
      return;
    }
    setShowErrors(false);
    onContinue();
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">Assessment questions</p>
          <h2 className="mt-1 font-serif text-2xl leading-tight text-neutral-900">
            Tell Juno about tests, experience and readiness
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-neutral-600">
            Short questions, and only the ones that apply to your pathway. Conditional questions appear as your
            answers change.
          </p>
        </div>
        <div className="w-full max-w-xs">
          <ProgressBar
            percent={progress.percent}
            label={`${progress.answered} of ${progress.total} required answered`}
            ariaLabel="Assessment progress"
          />
        </div>
      </div>

      {reused > 0 && (
        <div className="mt-3">
          <InlineNote tone="info" title={`${reused} answer${reused === 1 ? '' : 's'} pre-filled from your profile`}>
            These come from your counselling answers, so you only change what is out of date.
          </InlineNote>
        </div>
      )}

      <div className="mt-5 space-y-5">
        {ASSESS_SECTIONS.map((section) => {
          const sectionFields = fields.filter((field) => field.section === section.id);
          if (sectionFields.length === 0) return null;
          const sectionMissing = showErrors ? sectionFields.filter(missing).length : 0;
          return (
            <section
              key={section.id}
              aria-labelledby={`assess-section-${section.id}`}
              className="rounded-2xl border border-neutral-200 bg-neutral-50/40 p-4"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3
                  id={`assess-section-${section.id}`}
                  className="text-sm font-semibold uppercase tracking-wide text-neutral-600"
                >
                  {section.title}
                </h3>
                {sectionMissing > 0 && (
                  <span className="text-[11px] font-medium text-rose-700">
                    {sectionMissing} answer{sectionMissing === 1 ? '' : 's'} needed
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-neutral-500">{section.description}</p>

              <div className="mt-3 space-y-4">
                {sectionFields.map((field) => {
                  const error = showErrors && missing(field) ? 'Choose an option to continue.' : undefined;
                  if (field.kind === 'text') {
                    return (
                      <TextField
                        key={field.id}
                        id={field.id}
                        label={field.label}
                        helper={field.helper}
                        placeholder={field.placeholder}
                        optional={field.optional}
                        value={assessValueOf(profile, draft, field.id)}
                        error={error}
                        onChange={(value) => setSingle(field, value)}
                      />
                    );
                  }
                  return (
                    <ChoiceGroup
                      key={field.id}
                      name={field.id}
                      legend={field.label}
                      helper={field.helper}
                      error={error}
                      options={field.options ?? []}
                      multiple={field.kind === 'multi'}
                      optional={field.optional}
                      value={assessValueOf(profile, draft, field.id)}
                      selected={assessMultiOf(profile, draft, field.id)}
                      onChange={(next) =>
                        Array.isArray(next) ? setMulti(field, next) : setSingle(field, next)
                      }
                      columns={
                        (field.options?.length ?? 0) > 6 &&
                        (field.options ?? []).some((option) => option.length > 26)
                      }
                    />
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <div className="mt-5 flex flex-col gap-3 border-t border-neutral-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-medium text-neutral-600">
            {progress.complete ? (
              <>
                <CheckCircle2 className="size-3.5 text-emerald-600" aria-hidden="true" /> All required answers are in
              </>
            ) : (
              <>
                <Sparkles className="size-3.5 text-indigo-500" aria-hidden="true" />
                {progress.missingLabels.length} required answer
                {progress.missingLabels.length === 1 ? '' : 's'} left
              </>
            )}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-neutral-500">{DRAFT_NOTE}</p>
          {showErrors && progress.missingLabels.length > 0 && (
            <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
              Still needed: {progress.missingLabels.slice(0, 3).join(', ')}
              {progress.missingLabels.length > 3 ? '…' : ''}
            </p>
          )}
        </div>
        <Button onClick={submit} className="shrink-0 gap-1.5">
          Continue to documents <ArrowRight className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </Card>
  );
}
