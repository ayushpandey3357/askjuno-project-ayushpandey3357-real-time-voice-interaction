// ============================================================================
// ASK JUNO — Stage 3 · Plan (One-to-One Admission Strategy)
// ============================================================================
// The complete Stage 3 screen: what the session is and costs (proposed), the
// booking-preference form, the demonstration slot picker and the layout of the
// written Admission Strategy Summary.
//
// Nothing here books, reserves, confirms or pays. Slots are demonstration times
// and the strategy document is a labelled layout preview.
// ============================================================================

import { CalendarDays, Clock, Info, Lock, Sparkles, Users } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card } from '../ui';
import {
  BOOKING_FOCUS_AREAS,
  DECISION_MAKER_OPTIONS,
  DRAFT_NOTE,
  SLOT_NOTE,
  STAGE_STATE_LABELS,
  demoSlotDays,
  getStage,
  stageThreeProgress,
  type JourneyStatuses,
  type StageThreeDraft,
} from '../../lib/threeStageJourney.ts';
import type { StudentProfile } from '../../types.ts';
import type { JourneyTab } from './JourneyNav.tsx';
import {
  ChoiceGroup,
  InlineNote,
  PageHeader,
  PriceTag,
  ProposedPriceNote,
  SectionCard,
  StatePill,
  TextField,
  TickList,
  type PendingActionContent,
} from './primitives.tsx';

const STRATEGY_SECTIONS = [
  {
    title: 'Priority universities',
    detail: 'The shortlist the expert recommends, in application order, with the reason for each position.',
  },
  {
    title: 'Application timeline',
    detail: 'Deadlines for each programme, working backwards from your intended intake.',
  },
  {
    title: 'Funding and scholarship actions',
    detail: 'Which awards to apply for, what each needs, and when to submit.',
  },
  {
    title: 'Required documents',
    detail: 'Exactly what each application needs, and which items are still missing.',
  },
  {
    title: 'Action items',
    detail: 'The concrete tasks agreed in the session, with the owner for each one.',
  },
  {
    title: 'Responsible person',
    detail: 'Who does what — student, parent or Juno counsellor.',
  },
  {
    title: 'Target dates',
    detail: 'Dates for every action item, aligned to the intake you are aiming for.',
  },
] as const;

export function StageThreePlan({
  profile,
  draft,
  onChange,
  statuses,
  onOpenStage,
  onPendingAction,
}: {
  profile: StudentProfile;
  draft: StageThreeDraft;
  onChange: (patch: Partial<StageThreeDraft>) => void;
  statuses: JourneyStatuses;
  onOpenStage: (next: JourneyTab) => void;
  onPendingAction: (content: PendingActionContent) => void;
}) {
  const stage = getStage('plan');
  const progress = stageThreeProgress(draft);
  const state = statuses.plan;
  const locked = state === 'locked';
  const [showErrors, setShowErrors] = useState(false);
  const [days] = useState(() => demoSlotDays(new Date(), 5));

  const focusError =
    showErrors && draft.focusAreas.length === 0 ? 'Choose at least one focus area.' : undefined;
  const peopleError = showErrors && !draft.decisionMakers ? 'Tell us who will join the session.' : undefined;
  const slotError = showErrors && !draft.slot ? 'Pick a demonstration time to record a preference.' : undefined;

  const chosenSlot = days
    .flatMap((day) => day.slots)
    .find((slot) => slot.id === draft.slot);

  const requestSession = () => {
    if (!progress.complete) {
      setShowErrors(true);
      const node = document.getElementById('booking-focus-areas');
      node?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    onPendingAction({
      title: 'Booking and payment are not connected',
      description:
        'Your preferences are saved on this device, but no session has been requested, held or confirmed. There is no counsellor calendar, no booking system and no payment gateway in this build.',
      points: [
        chosenSlot ? `Preferred time recorded: ${chosenSlot.dateLabel}, ${chosenSlot.timeLabel}` : 'No time recorded yet.',
        'The ₹2,999 price is a proposal for review, not a live offer.',
        'No card is charged and no expert has been assigned.',
      ],
      footnote: 'When scheduling and payments are approved and connected, this becomes the request-and-pay step.',
    });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        stage="Stage 3 · Plan"
        title={stage.name}
        description={stage.tagline}
        actions={
          <>
            <PriceTag price={stage.price} />
            <Badge tone={locked ? 'neutral' : progress.complete ? 'emerald' : 'indigo'}>
              {STAGE_STATE_LABELS[state]}
            </Badge>
          </>
        }
      />

      {locked && (
        <InlineNote tone="info" title="Finish Stage 2 to open the strategy session">
          You can read everything the session includes below, but the booking form opens once the assessment is
          complete.{' '}
          <button
            type="button"
            onClick={() => onOpenStage('evaluate')}
            className="font-semibold text-indigo-700 underline decoration-indigo-200 underline-offset-2"
          >
            Go to the assessment
          </button>
        </InlineNote>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <SectionCard
          eyebrow="What this stage is"
          title="A private session, then a written plan you keep"
          description={stage.description}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                The expert helps you finalise
              </p>
              <div className="mt-2">
                <TickList items={stage.coverage ?? []} />
              </div>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">You receive</p>
              <div className="mt-2">
                <TickList items={stage.deliverables} />
              </div>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button onClick={() => document.getElementById('booking-preferences')?.scrollIntoView({ behavior: 'smooth' })} className="gap-1.5">
              Set your session preferences
            </Button>
            <Button
              variant="secondary"
              onClick={() => document.getElementById('strategy-summary')?.scrollIntoView({ behavior: 'smooth' })}
            >
              See the strategy summary layout
            </Button>
          </div>
        </SectionCard>

        <div className="space-y-4">
          <Card className="p-5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Session and price</p>
            <div className="mt-1">
              <PriceTag price={stage.price} />
            </div>
            <ul className="mt-2 space-y-1.5 text-sm text-neutral-700">
              <li className="flex items-start gap-2">
                <Clock className="mt-0.5 size-4 shrink-0 text-indigo-500" aria-hidden="true" />
                <span>{stage.duration}</span>
              </li>
              <li className="flex items-start gap-2">
                <Users className="mt-0.5 size-4 shrink-0 text-indigo-500" aria-hidden="true" />
                <span>Parents or guardians can join — tell us below.</span>
              </li>
              <li className="flex items-start gap-2">
                <CalendarDays className="mt-0.5 size-4 shrink-0 text-indigo-500" aria-hidden="true" />
                <span>Written Admission Strategy Summary after the session.</span>
              </li>
            </ul>
            <div className="mt-3">
              <ProposedPriceNote />
            </div>
            <Button variant="secondary" className="mt-3 w-full justify-center gap-1.5" onClick={requestSession}>
              <Lock className="size-3.5" aria-hidden="true" /> Request session ({stage.price.display} proposed)
            </Button>
            <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-neutral-500">
              <Info className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
              <span>No booking, hold or payment happens in this build.</span>
            </p>
          </Card>

          <Card className="p-5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Preferences</p>
            <p className="mt-1 font-serif text-2xl text-neutral-900">
              {progress.answered} of {progress.total}
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              {progress.complete
                ? 'Preferences complete. Booking itself is not connected.'
                : `Still open: ${progress.missingLabels.join(', ')}.`}
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">{DRAFT_NOTE}</p>
          </Card>
        </div>
      </div>

      <SectionCard
        id="booking-preferences"
        eyebrow="Booking preferences"
        title="What should the session focus on?"
        description="These preferences only shape the session brief. They are saved on this device."
        className="scroll-mt-20"
      >
        <div className="space-y-5">
          <div id="booking-focus-areas">
            <ChoiceGroup
              name="focusAreas"
              legend="Session focus areas"
              helper="Choose everything you want covered."
              options={BOOKING_FOCUS_AREAS}
              multiple
              selected={draft.focusAreas}
              onChange={(next) => {
                const values = Array.isArray(next) ? next : [next];
                onChange({ focusAreas: values });
              }}
              error={focusError}
            />
          </div>

          <ChoiceGroup
            name="decisionMakers"
            legend="Will parents or decision-makers join?"
            options={DECISION_MAKER_OPTIONS}
            value={draft.decisionMakers}
            onChange={(next) => onChange({ decisionMakers: String(next) })}
            error={peopleError}
          />

          <TextField
            id="session-notes"
            label="Anything else the expert should know?"
            helper="Optional — deadlines you are working towards, or questions you want answered first."
            optional
            multiline
            maxLength={600}
            placeholder="e.g. I need to decide between two countries before my January deadline."
            value={draft.notes}
            onChange={(notes) => onChange({ notes })}
          />
        </div>
      </SectionCard>

      <SectionCard
        id="session-slots"
        eyebrow="Preferred session time"
        title="Pick a demonstration time"
        description="Choose a time that suits you. This records a preference on this device — it does not hold or confirm anything."
        className="scroll-mt-20"
      >
        <div className="mb-3">
          <InlineNote tone="warning" title="These times are examples">
            {SLOT_NOTE}
          </InlineNote>
        </div>
        <div
          role="radiogroup"
          aria-label="Demonstration session times"
          aria-describedby="slot-note"
          className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5"
        >
          {days.map((day) => (
            <div key={day.dateKey} className="rounded-xl border border-neutral-200 p-2.5 sm:p-3">
              <p className="text-xs font-semibold text-neutral-800">{day.dateLabel}</p>
              <div className="mt-2 space-y-1.5">
                {day.slots.map((slot) => {
                  const checked = draft.slot === slot.id;
                  return (
                    <label
                      key={slot.id}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition focus-within:ring-2 focus-within:ring-indigo-300 ${
                        checked
                          ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                          : 'border-neutral-300 bg-white text-neutral-700 hover:border-indigo-400 hover:text-indigo-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="session-slot"
                        value={slot.id}
                        checked={checked}
                        className="sr-only"
                        onChange={() => onChange({ slot: slot.id })}
                      />
                      <span>{slot.timeLabel}</span>
                      <span
                        className={`ml-auto hidden text-[10px] uppercase tracking-wide sm:inline ${
                          checked ? 'text-indigo-100' : 'text-neutral-400'
                        }`}
                      >
                        Demo
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <p id="slot-note" className="mt-2 text-[11px] leading-relaxed text-neutral-500">
          {chosenSlot
            ? `Preference recorded on this device: ${chosenSlot.dateLabel}, ${chosenSlot.timeLabel}. No booking exists.`
            : 'No time selected yet.'}
        </p>
        {slotError && (
          <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
            {slotError}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button onClick={requestSession} className="gap-1.5">
            Review request summary <Sparkles className="size-4" aria-hidden="true" />
          </Button>
          {showErrors && !progress.complete && (
            <p role="alert" className="text-xs font-medium text-rose-700">
              Finish the preferences above first.
            </p>
          )}
        </div>
      </SectionCard>

      <div id="strategy-summary" className="scroll-mt-20">
      <Card className="overflow-hidden p-0">
        <div className="border-b border-neutral-200 bg-neutral-50/70 px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">
                Stage 3 · Deliverable layout
              </p>
              <h2 className="mt-1 font-serif text-2xl leading-tight text-neutral-900">
                Admission Strategy Summary
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-neutral-600">
                This is the document you receive after the session. The layout is ready; the content is written by the
                expert and is not generated in this build.
              </p>
            </div>
            <StatePill state="pending" label="Awaiting counsellor" />
          </div>
        </div>
        <ol className="divide-y divide-neutral-100">
          {STRATEGY_SECTIONS.map((section, index) => (
            <li key={section.title} className="px-5 py-3.5">
              <div className="flex items-start gap-3">
                <span
                  className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-neutral-100 text-[11px] font-bold text-neutral-600"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-neutral-900">{section.title}</h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-neutral-500">{section.detail}</p>
                  <div className="mt-1.5 rounded-lg border border-dashed border-neutral-300 bg-neutral-50/60 px-3 py-1.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                      Awaiting counsellor-generated content
                    </p>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ol>
        <div className="border-t border-neutral-200 bg-neutral-50/70 px-5 py-3">
          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-neutral-500">
            <Info className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
            <span>
              No strategy document has been created, stored or delivered. Prepared for{' '}
              {profile.studentName ? profile.studentName : 'a guest'} — this is a layout preview only.
            </span>
          </p>
        </div>
      </Card>
      </div>
    </div>
  );
}
