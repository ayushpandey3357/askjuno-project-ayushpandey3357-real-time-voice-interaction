// ============================================================================
// ASK JUNO — Stage 2 · Evaluate (Profile Strength Assessment)
// ============================================================================
// The complete Stage 2 screen: what the assessment is and costs (proposed),
// the questionnaire, the document checklist, the brief the expert will read and
// the report layout. Everything is UI-only: no payment, no submission and no
// generated assessment.
// ============================================================================

import { ArrowRight, CalendarClock, ClipboardCheck, Info, Lock, Sparkles } from 'lucide-react';
import { Badge, Button, Card } from '../ui';
import {
  DRAFT_NOTE,
  STAGE_STATE_LABELS,
  getStage,
  stageTwoProgress,
  type JourneyStatuses,
  type StageTwoDraft,
} from '../../lib/threeStageJourney.ts';
import type { AcademicDocument, StudentProfile } from '../../types.ts';
import type { JourneyTab } from './JourneyNav.tsx';
import { AssessmentQuestionnaire } from './AssessmentQuestionnaire.tsx';
import { DocumentChecklist, type DocumentLibraryState } from './DocumentChecklist.tsx';
import { AssessmentPreview, AssessmentReport } from './AssessmentViews.tsx';
import {
  InlineNote,
  PageHeader,
  PriceTag,
  ProposedPriceNote,
  SectionCard,
  TickList,
  type PendingActionContent,
} from './primitives.tsx';

export function StageTwoEvaluate({
  profile,
  draft,
  onChange,
  documents,
  libraryState,
  isGuest,
  statuses,
  discoverComplete,
  onOpenStage,
  onPendingAction,
}: {
  profile: StudentProfile;
  draft: StageTwoDraft;
  onChange: (patch: Partial<StageTwoDraft>) => void;
  documents: AcademicDocument[] | null;
  libraryState: DocumentLibraryState;
  isGuest: boolean;
  statuses: JourneyStatuses;
  discoverComplete: boolean;
  onOpenStage: (next: JourneyTab) => void;
  onPendingAction: (content: PendingActionContent) => void;
}) {
  const stage = getStage('evaluate');
  const progress = stageTwoProgress(profile, draft);
  const state = statuses.evaluate;
  const locked = state === 'locked';

  const scrollTo = (id: string) => {
    const node = document.getElementById(id);
    node?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        stage="Stage 2 · Evaluate"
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
        <InlineNote tone="info" title="Finish Stage 1 to open the assessment">
          The questions below are ready, but the assessment only makes sense once your discovery answers exist.{' '}
          <button
            type="button"
            onClick={() => onOpenStage('discover')}
            className="font-semibold text-indigo-700 underline decoration-indigo-200 underline-offset-2"
          >
            Go back to discovery
          </button>
        </InlineNote>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <SectionCard
          eyebrow="What this stage is"
          title="A structured read on how strong your profile is today"
          description={stage.description}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">You receive</p>
              <div className="mt-2">
                <TickList items={stage.deliverables} />
              </div>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Assessment covers</p>
              <div className="mt-2">
                <TickList items={stage.coverage ?? []} />
              </div>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button
              onClick={() => (locked ? onOpenStage('discover') : scrollTo('assessment-questions'))}
              className="gap-1.5"
            >
              {locked ? 'Finish discovery first' : 'Answer the assessment questions'}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
            <Button variant="secondary" onClick={() => scrollTo('stage-two-documents')}>
              Go to documents
            </Button>
          </div>
        </SectionCard>

        <div className="space-y-4">
          <Card className="p-5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Price</p>
            <div className="mt-1">
              <PriceTag price={stage.price} />
            </div>
            <p className="mt-2 flex items-start gap-1.5 text-sm leading-relaxed text-neutral-700">
              <CalendarClock className="mt-0.5 size-4 shrink-0 text-indigo-500" aria-hidden="true" />
              <span>{stage.duration}</span>
            </p>
            <div className="mt-3">
              <ProposedPriceNote />
            </div>
            <div className="mt-3">
              <InlineNote tone="warning" title="Payment is not connected">
                The assessment form is open in this build so the experience can be reviewed. No payment is taken and
                no paid access is created.
              </InlineNote>
            </div>
            <Button
              variant="secondary"
              className="mt-3 w-full justify-center gap-1.5"
              onClick={() =>
                onPendingAction({
                  title: 'Assessment purchase is not connected',
                  description:
                    'This build has no payment gateway and no order flow, so nothing can be bought here. The ₹1,999 price is a proposal for review.',
                  points: [
                    'No card is charged and no entitlement is created.',
                    'The assessment form itself is open for review below.',
                    'The 15-minute expert session needs counsellor scheduling, which is not connected.',
                  ],
                  footnote: 'When the payment service is approved, this button becomes the purchase step.',
                })
              }
            >
              <Lock className="size-3.5" aria-hidden="true" /> How purchase will work
            </Button>
          </Card>

          <Card className="p-5">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
              <ClipboardCheck className="size-3.5" aria-hidden="true" /> Progress
            </p>
            <p className="mt-1 font-serif text-2xl text-neutral-900">
              {progress.answered} of {progress.total} required
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              {progress.complete
                ? 'All required answers are in. The report layout is ready for review.'
                : `${progress.missingLabels.length} required answer${
                    progress.missingLabels.length === 1 ? '' : 's'
                  } still open.`}
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">{DRAFT_NOTE}</p>
          </Card>
        </div>
      </div>

      <div id="assessment-questions" className="scroll-mt-20">
        <AssessmentQuestionnaire
          profile={profile}
          draft={draft}
          onChange={onChange}
          onContinue={() => scrollTo('stage-two-documents')}
        />
      </div>

      <DocumentChecklist
        profile={profile}
        draft={draft}
        onChange={onChange}
        documents={documents}
        libraryState={libraryState}
        isGuest={isGuest}
      />

      <AssessmentPreview
        profile={profile}
        draft={draft}
        documents={documents}
        libraryState={libraryState}
      />

      <div id="stage-two-report" className="scroll-mt-20">
        <AssessmentReport profile={profile} draft={draft} documents={documents} libraryState={libraryState} />
      </div>

      <Card className="p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-indigo-600">
              <Sparkles className="size-3.5" aria-hidden="true" /> Next stage
            </p>
            <h2 className="mt-1 font-serif text-xl leading-tight text-neutral-900">
              Turn this assessment into a plan
            </h2>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-neutral-600">
              Stage 3 is a one-to-one session with an admissions expert (proposed 45–60 minutes) that ends in a written
              Admission Strategy Summary.
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-start gap-2">
            <Button onClick={() => onOpenStage('plan')} className="gap-1.5">
              {discoverComplete && !progress.complete ? 'Preview Stage 3' : 'Open Stage 3'}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
            {!progress.complete && (
              <p className="flex items-center gap-1 text-[11px] text-neutral-500">
                <Info className="size-3" aria-hidden="true" /> Stage 3 opens when this assessment is complete.
              </p>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
