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
//   · the ₹9 proposed Stage 1 offer, with an unlock CTA that explains that
//     payment is not connected (no charge, no entitlement, no success claim)
//   · the complimentary Country Guidance Webinar
//   · the next stage (Evaluate) with a real navigation action
// ============================================================================

import { ArrowRight, GraduationCap, Info, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { Badge, Button, Card } from './ui';
import { PROVIDER_DATA_NOTE } from '../lib/provenance';
import {
  COUNTRY_WEBINAR,
  getStage,
  PROPOSED_PRICE_NOTE,
} from '../lib/threeStageJourney.ts';
import { PriceTag } from './journey/primitives.tsx';

const REPORT_POINTS = [
  'Matches are checked against live MeetUniversity and Scholarship Engine records — not an admission decision, and not a guarantee of a place, a fee or a deadline.',
  'Tuition, costs and application timing appear only where the provider publishes them. Anything missing stays marked as unavailable instead of being estimated.',
  'Eligibility gaps are shown as gaps so you know what to confirm with the university before you apply.',
] as const;

const REPORT_CONTENTS = [
  'Complete university and programme matches for your profile',
  'Indicative tuition and cost comparison where providers publish fees',
  'Eligibility indicators and the information each university still needs',
  'Intake and application timing where available',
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

/**
 * The fourth card in the free match list. It is a promotional unlock, not a
 * university: it carries no university name, city, fee or ranking, and it never
 * renders records from the MeetUniversity catalogue.
 */
export function StageOneMoreMatchesCard({ onUnlock }: { onUnlock?: () => void }) {
  const stage = getStage('discover');
  return (
    <Card
      id="more-university-matches"
      className="flex h-full min-w-0 flex-col justify-between gap-3 border-dashed border-indigo-200 bg-indigo-50/50 p-4"
    >
      <div>
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-600">
          <Lock className="size-3" aria-hidden="true" /> Locked · Stage 1 unlock
        </p>
        <h3 className="mt-1 text-base font-semibold text-neutral-900">250+ More University Matches</h3>
        <p className="mt-1 text-xs leading-relaxed text-neutral-600">
          Unlock access to more university recommendations and explore additional opportunities.
        </p>
      </div>
      {/* Locked placeholder rows — pure UI, no university data behind them. */}
      <div className="space-y-1.5" aria-hidden="true">
        {[0, 1, 2].map((slot) => (
          <div
            key={slot}
            className="flex items-center gap-2 rounded-lg border border-dashed border-indigo-200 bg-white/60 px-2 py-2"
          >
            <Lock className="size-3 shrink-0 text-indigo-300" />
            <span className="h-1.5 flex-1 rounded-full bg-indigo-100" />
            <span className="h-1.5 w-8 rounded-full bg-indigo-100/70" />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <Button onClick={onUnlock} className="w-full gap-1.5">
          <Lock className="size-3.5" aria-hidden="true" /> Unlock for {stage.price.display}
        </Button>
        <p className="text-[10px] leading-relaxed text-neutral-500">
          Promotional preview. The exact number of additional matches depends on your profile, and no extra records
          are loaded from MeetUniversity until the unlock is available.
        </p>
      </div>
    </Card>
  );
}

/** The ₹9 Stage 1 offer, presented only. */
export function StageOneOffer({ onUnlock }: { onUnlock: () => void }) {
  const stage = getStage('discover');
  return (
    <Card id="stage-one-offer" className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">
            Stage 1 offer · proposed
          </p>
          <h2 className="mt-1 font-serif text-2xl leading-tight text-neutral-900">
            Unlock 250+ more university matches
          </h2>
        </div>
        <div className="shrink-0">
          <PriceTag price={stage.price} />
        </div>
      </div>

      <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
        {REPORT_CONTENTS.map((item) => (
          <li key={item} className="flex items-start gap-2 text-sm leading-relaxed text-neutral-700">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-indigo-500" aria-hidden="true" />
            <span>{item}</span>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button onClick={onUnlock} className="gap-1.5">
          <Lock className="size-3.5" aria-hidden="true" /> Unlock for {stage.price.display}
        </Button>
        <Badge tone="amber">Payment not connected</Badge>
      </div>

      <p className="mt-3 text-[11px] leading-relaxed text-neutral-500">
        The ₹9 unlock releases the rest of the MeetUniversity matches for your profile. No payment provider is
        connected in this build, so nothing is charged, no entitlement is created and the extra matches stay locked.{' '}
        {PROPOSED_PRICE_NOTE}
      </p>
    </Card>
  );
}

/** Complimentary Country Guidance Webinar. */
export function StageOneWebinar({ onRegister }: { onRegister: () => void }) {
  return (
    <Card id="stage-one-webinar" className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">
            Included with the unlock · complimentary
          </p>
          <h2 className="mt-1 font-serif text-xl leading-tight text-neutral-900">{COUNTRY_WEBINAR.title}</h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-neutral-600">
            {COUNTRY_WEBINAR.description}
          </p>
        </div>
        <Badge tone="indigo">No cost</Badge>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={onRegister} className="gap-1.5">
          <GraduationCap className="size-3.5" aria-hidden="true" /> Reserve a webinar seat
        </Button>
        <span className="text-[11px] text-neutral-500">{COUNTRY_WEBINAR.format}</span>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">
        No separate charge — the webinar is included with the ₹9 Stage 1 unlock. {COUNTRY_WEBINAR.note}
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
