// ============================================================================
// ASK JUNO — journey dashboard
// ============================================================================
// One screen that explains the whole paid journey: what each stage is, what it
// costs (proposed), what the student gets, where they are, and the single next
// step. Pricing is a presentation only — nothing is purchasable here.
// ============================================================================

import { ArrowRight, CalendarDays, FileText, Info, Lock, Sparkles } from 'lucide-react';
import { Badge, Button, Card } from '../ui';
import {
  JOURNEY_STAGES,
  STAGE_STATE_LABELS,
  getStage,
  type JourneyStageId,
  type JourneyStatuses,
  type StageState,
  type StageThreeProgress,
  type StageTwoProgress,
} from '../../lib/threeStageJourney.ts';
import type { StudentProfile } from '../../types.ts';
import type { JourneyTab } from './JourneyNav.tsx';
import {
  InlineNote,
  PriceTag,
  ProgressBar,
  ProposedPriceNote,
  SectionCard,
  StatePill,
  TickList,
} from './primitives.tsx';

const NEXT_STEP_COPY: Record<StageState, string> = {
  complete: 'Reviewed — you can reopen this stage at any time.',
  'in-progress': 'Continue where you left off.',
  available: 'Ready to start.',
  locked: 'Opens once the previous stage is complete.',
  pending: 'Waiting on a connected service.',
};

export function JourneyDashboard({
  profile,
  statuses,
  discoverPercent,
  stageTwo,
  stageThree,
  onOpenStage,
}: {
  profile: StudentProfile;
  statuses: JourneyStatuses;
  discoverPercent: number;
  stageTwo: StageTwoProgress;
  stageThree: StageThreeProgress;
  onOpenStage: (next: JourneyTab) => void;
}) {
  const completedStages = (['discover', 'evaluate', 'plan'] as JourneyStageId[]).filter(
    (id) => statuses[id] === 'complete',
  ).length;
  const nextStage: JourneyStageId =
    statuses.evaluate === 'locked'
      ? 'discover'
      : statuses.plan === 'locked'
        ? 'evaluate'
        : statuses.plan === 'complete'
          ? 'plan'
          : 'plan';
  const next = getStage(nextStage);

  const progressFor = (id: JourneyStageId): { percent: number; label: string } => {
    if (id === 'discover') {
      return { percent: discoverPercent, label: 'Discovery answers' };
    }
    if (id === 'evaluate') {
      return {
        percent: stageTwo.percent,
        label: `${stageTwo.answered} of ${stageTwo.total} required answers`,
      };
    }
    return { percent: stageThree.percent, label: `${stageThree.answered} of ${stageThree.total} preferences` };
  };

  return (
    <div className="space-y-5">
      <header>
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-600">
          <Sparkles className="size-3.5" aria-hidden="true" /> Your journey
        </p>
        <h1 className="mt-1 max-w-3xl font-serif text-3xl leading-tight text-neutral-900 sm:text-4xl">
          Discover, evaluate, then plan — one step at a time
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-neutral-600">
          Each stage answers a different question. Stage 1 shows what fits, Stage 2 shows how strong your profile is,
          and Stage 3 turns both into a written plan with an admissions expert.
        </p>
      </header>

      <Card className="border-indigo-100 bg-indigo-50/50 p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">Next step</p>
            <h2 className="mt-1 font-serif text-2xl leading-tight text-neutral-900">
              Stage {next.index} · {next.name}
            </h2>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-neutral-700">
              {NEXT_STEP_COPY[statuses[nextStage]]} {next.tagline}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-neutral-600">
              <Badge tone="indigo">{STAGE_STATE_LABELS[statuses[nextStage]]}</Badge>
              <span>{next.price.display} proposed</span>
              <span aria-hidden="true">·</span>
              <span>{next.duration ?? 'Self-serve, about 5 minutes'}</span>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-start gap-2">
            <Button onClick={() => onOpenStage(nextStage)} className="gap-1.5">
              {statuses[nextStage] === 'complete'
                ? 'Review this stage'
                : statuses[nextStage] === 'locked'
                  ? 'See what is included'
                  : next.cta}{' '}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
            <button
              type="button"
              onClick={() => onOpenStage('discover')}
              className="text-xs font-medium text-indigo-700 underline decoration-indigo-200 underline-offset-2 hover:text-indigo-800"
            >
              Back to my discovery answers
            </button>
          </div>
        </div>
        <div className="mt-4">
          <ProgressBar
            percent={(completedStages / JOURNEY_STAGES.length) * 100}
            label={`${completedStages} of ${JOURNEY_STAGES.length} stages complete`}
            valueText={`${completedStages}/${JOURNEY_STAGES.length}`}
            ariaLabel="Stages completed"
          />
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        {JOURNEY_STAGES.map((stage) => {
          const state = statuses[stage.id];
          const progress = progressFor(stage.id);
          const locked = state === 'locked';
          return (
            <Card key={stage.id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                    Stage {stage.index}
                  </p>
                  <h3 className="mt-0.5 font-serif text-xl leading-tight text-neutral-900">{stage.name}</h3>
                </div>
                <StatePill state={state} />
              </div>

              <div className="mt-2">
                <PriceTag price={stage.price} size="sm" />
              </div>
              <p className="mt-2 text-sm leading-relaxed text-neutral-600">{stage.tagline}</p>

              <div className="mt-3">
                <TickList items={stage.deliverables.slice(0, 4)} />
                {stage.deliverables.length > 4 && (
                  <p className="mt-1.5 pl-5 text-[11px] text-neutral-500">
                    +{stage.deliverables.length - 4} more deliverables
                  </p>
                )}
              </div>

              <div className="mt-3.5 space-y-1.5">
                <ProgressBar
                  percent={progress.percent}
                  label={
                    locked && progress.percent > 0 ? `${progress.label} saved on this device` : progress.label
                  }
                  tone={locked ? 'neutral' : 'indigo'}
                  ariaLabel={`${stage.label} progress`}
                />
                {stage.duration && (
                  <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-neutral-500">
                    <CalendarDays className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                    <span>{stage.duration}</span>
                  </p>
                )}
              </div>

              <div className="mt-auto pt-4">
                <Button
                  variant={locked ? 'secondary' : 'primary'}
                  onClick={() => onOpenStage(stage.id)}
                  className="w-full justify-center gap-1.5"
                >
                  {locked ? (
                    <>
                      <Lock className="size-3.5" aria-hidden="true" /> Preview stage
                    </>
                  ) : state === 'complete' ? (
                    'Review stage'
                  ) : state === 'in-progress' ? (
                    'Continue'
                  ) : (
                    stage.cta
                  )}
                </Button>
                {locked && (
                  <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">
                    {stage.id === 'evaluate'
                      ? 'Opens after your discovery answers are complete.'
                      : 'Opens after the Stage 2 assessment is complete.'}
                  </p>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard
          eyebrow="Before you start"
          title="What each stage needs from you"
          description="Gathering this first keeps the assessment and the strategy session useful."
        >
          <ul className="space-y-3">
            <li className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                <FileText className="size-3.5" aria-hidden="true" /> Stage 1 · Discover
              </p>
              <p className="mt-1 text-sm text-neutral-700">
                Your current qualification, marks or CGPA, intended intake and a rough budget. Nothing to upload.
              </p>
            </li>
            <li className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                <FileText className="size-3.5" aria-hidden="true" /> Stage 2 · Evaluate
              </p>
              <p className="mt-1 text-sm text-neutral-700">
                Test status and scores, experience and project details, and a view of which documents already exist.
                Transcripts and a CV are required; the rest can follow.
              </p>
            </li>
            <li className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                <FileText className="size-3.5" aria-hidden="true" /> Stage 3 · Plan
              </p>
              <p className="mt-1 text-sm text-neutral-700">
                What you need decided before the session: target universities, funding questions, and whether parents
                or guardians will join.
              </p>
            </li>
          </ul>
        </SectionCard>

        <SectionCard
          eyebrow="Prices"
          title="What each stage costs (proposed)"
          description="These are proposed prices for review. They are not live offers and nothing is charged."
        >
          <div className="divide-y divide-neutral-100">
            {JOURNEY_STAGES.map((stage) => (
              <div key={stage.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-neutral-800">
                    Stage {stage.index} · {stage.label}
                  </p>
                  <p className="text-xs text-neutral-500">{stage.name}</p>
                </div>
                <div className="text-right">
                  <p className="font-serif text-lg text-neutral-900">{stage.price.display}</p>
                  <p className="text-[10px] uppercase tracking-wide text-amber-700">Proposed</p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 space-y-2">
            <ProposedPriceNote />
            <InlineNote tone="warning" title="No payment is connected">
              Unlock and booking buttons only explain what the flow will do once payments and scheduling are
              approved and connected. No card is charged, no seat is held and no entitlement is created.
            </InlineNote>
          </div>
        </SectionCard>
      </div>

      <InlineNote tone="info" title="Your answers stay yours">
        Stage 1 answers are part of your counselling profile, exactly as before. Stage 2 and Stage 3 preferences in
        this build are drafts saved on this device only — they are not submitted to anyone.
      </InlineNote>

      <p className="text-[11px] text-neutral-400">
        Signed in as {profile.studentName ? profile.studentName : 'a guest'}. Nothing on this page changes your
        saved profile.
      </p>
    </div>
  );
}

export function LockedStageNote({ stage }: { stage: 'evaluate' | 'plan' }) {
  return (
    <InlineNote tone="info" title="This stage is not open yet">
      {stage === 'evaluate'
        ? 'Finish the discovery questions in Stage 1 to unlock the assessment. You can read what it includes below.'
        : 'Complete the Stage 2 assessment to unlock the strategy session. You can read what it includes below.'}
      <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-indigo-700">
        <Info className="size-3" aria-hidden="true" /> Nothing here is locked by payment — only by stage order.
      </span>
    </InlineNote>
  );
}
