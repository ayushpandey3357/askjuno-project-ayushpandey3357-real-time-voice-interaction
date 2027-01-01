// ============================================================================
// ASK JUNO — Stage 1 (Discover) report framing
// ============================================================================
// Stage 1 ends with an *indicative* match report. The report itself is the
// existing results surface (CounsellingResults): live MeetUniversity university
// records, live Scholarship Engine awards and the permanent requirements summary
// panel, all of which already show "unavailable" instead of guessing a field a
// provider does not publish.
//
// These cards frame that surface:
//   · what the student is looking at, and how far to trust it
//   · the next stage (Evaluate) with a real navigation action
//
// There is no paid unlock: the three matches and the scholarship
// recommendations are the whole Stage 1 report, and nothing is gated.
// ============================================================================

import { ArrowRight, Info, ShieldCheck, Sparkles } from 'lucide-react';
import { Badge, Button, Card } from './ui';
import { PROVIDER_DATA_NOTE } from '../lib/provenance';
import { getStage } from '../lib/threeStageJourney.ts';

const REPORT_POINTS = [
  'Matches are checked against live MeetUniversity and Scholarship Engine records — not an admission decision, and not a guarantee of a place, a fee or a deadline.',
  'Tuition, costs and application timing appear only where the provider publishes them. Anything missing stays marked as unavailable instead of being estimated.',
  'Eligibility gaps are shown as gaps so you know what to confirm with the university before you apply.',
] as const;

export function StageOneReportIntro() {
  return (
    <Card className="border-indigo-100 bg-indigo-50/60 p-5">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-600">
        <Sparkles className="size-3.5" aria-hidden="true" /> Stage 1 · Discovery complete
      </p>
      <h2 className="mt-1 font-serif text-2xl leading-tight text-neutral-900">
        Your indicative university match report
      </h2>
      <p className="mt-2 max-w-2xl text-sm text-neutral-700">
        Built from the answers you just gave, using the live provider records below. Nothing here is stored or
        unlocked by a payment.
      </p>
      <ul className="mt-3 space-y-1.5">
        {REPORT_POINTS.map((point) => (
          <li key={point} className="flex items-start gap-2 text-xs leading-relaxed text-neutral-700">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-indigo-500" aria-hidden="true" />
            <span>{point}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-neutral-500">
        <Info className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
        <span>{PROVIDER_DATA_NOTE}</span>
      </p>
    </Card>
  );
}

/** Hand-off to Stage 2. */
export function StageOneNextSteps({
  stageTwoAvailable = false,
  onOpenStage,
  onNavigate,
  onSavePlan,
}: {
  /** The three-stage journey UI is enabled, so Stage 2 exists as a screen. */
  stageTwoAvailable?: boolean;
  onOpenStage?: () => void;
  onNavigate?: (key: 'colleges' | 'scholarships' | 'compare') => void;
  onSavePlan?: () => void;
}) {
  const stage = getStage('evaluate');
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="stage-two-heading" className="font-serif text-2xl leading-tight text-neutral-900">
          Stage 2 — Evaluate
        </h2>
        <Badge tone={stageTwoAvailable ? 'indigo' : 'amber'}>
          {stageTwoAvailable ? `${stage.price.display} proposed` : 'Not available in this build'}
        </Badge>
      </div>
      <p className="mt-1 text-sm font-medium text-neutral-700">Now find out how strong your profile is</p>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-neutral-600">
        Stage 2 checks your tests, experience, projects and documents against the programmes you are targeting, and
        ends with a written Profile Strength Assessment.
      </p>
      <ul className="mt-3 space-y-1.5">
        {stage.deliverables.slice(0, 4).map((point) => (
          <li key={point} className="flex items-start gap-2 text-sm text-neutral-700">
            <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-neutral-300" />
            <span>{point}</span>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {onOpenStage && (
          <Button onClick={onOpenStage} className="gap-1.5">
            Open Stage 2 · Evaluate <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
        )}
        {onNavigate && (
          <Button variant="secondary" onClick={() => onNavigate('colleges')}>
            Explore matched universities
          </Button>
        )}
        {!onNavigate && onSavePlan && (
          <Button variant="secondary" onClick={onSavePlan}>
            Save my plan
          </Button>
        )}
      </div>

      <p className="mt-3 rounded-lg bg-neutral-50 px-3 py-2 text-[11px] leading-relaxed text-neutral-500">
        Payments and bookings are not connected in this build. Later stages will require backend-verified access and
        an approved price before any payment screen is shown — nothing on this page is a purchase, a quote or an
        unlocked entitlement.
      </p>
    </Card>
  );
}
