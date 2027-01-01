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
//   · the fourth, promotional card that opens the ₹9 Stage 1 unlock
//   · the unlock confirmation dialog (presentation only — see stageOneUnlock.ts)
//   · the complimentary Country Guidance Webinar, after a confirmed payment
//   · the next stage (Evaluate) with a real navigation action
//
// The three live matches and the scholarship recommendations are never gated by
// payment; only the extra matches and the webinar are.
// ============================================================================

import { ArrowRight, Check, GraduationCap, Info, Lock, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Badge, Button, Card } from './ui';
import { PROVIDER_DATA_NOTE } from '../lib/provenance';
import { COUNTRY_WEBINAR, getStage } from '../lib/threeStageJourney.ts';
import { PriceTag } from './journey/primitives.tsx';

const REPORT_POINTS = [
  'Matches are checked against live MeetUniversity and Scholarship Engine records — not an admission decision, and not a guarantee of a place, a fee or a deadline.',
  'Tuition, costs and application timing appear only where the provider publishes them. Anything missing stays marked as unavailable instead of being estimated.',
  'Eligibility gaps are shown as gaps so you know what to confirm with the university before you apply.',
] as const;

/** What the ₹9 Stage 1 unlock is meant to deliver. */
const UNLOCK_BENEFITS = [
  'Every matching university and programme the MeetUniversity catalogue returns for your answers, ranked the same way as your first three.',
  'The same match, cost, eligibility and intake fields as the free cards, with comparison, saving and navigation.',
  'The complimentary Country Guidance Webinar seat, once this unlock is paid.',
] as const;

/**
 * The fourth card in the match list. It is a promotional unlock, not a
 * university: it carries no university name, city, fee or ranking, and it never
 * renders records from the MeetUniversity catalogue. The whole card is the
 * button, so the card and the CTA open the same unlock step.
 */
export function StageOneMoreMatchesCard({ onUnlock }: { onUnlock?: () => void }) {
  const stage = getStage('discover');
  return (
    <button
      id="more-university-matches"
      type="button"
      onClick={onUnlock}
      className="group flex h-full min-w-0 flex-col justify-between gap-3 rounded-2xl border border-dashed border-indigo-300 bg-indigo-50/60 p-4 text-left transition hover:border-indigo-400 hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
    >
      <span className="block">
        <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-600">
          <Lock className="size-3" aria-hidden="true" /> Locked · Stage 1 unlock
        </span>
        <span className="mt-1 block text-base font-semibold text-neutral-900">250+ More University Matches</span>
        <span className="mt-1 block text-xs leading-relaxed text-neutral-600">
          Additional university and programme matches are available for your profile. Unlock them to see the rest of
          the live MeetUniversity catalogue, ranked and filtered the same way as your first three.
        </span>
      </span>
      {/* Locked placeholder rows — pure UI, no university data behind them. */}
      <span className="block space-y-1.5" aria-hidden="true">
        {[0, 1, 2].map((slot) => (
          <span
            key={slot}
            className="flex items-center gap-2 rounded-lg border border-dashed border-indigo-200 bg-white/60 px-2 py-2"
          >
            <Lock className="size-3 shrink-0 text-indigo-300" />
            <span className="h-1.5 flex-1 rounded-full bg-indigo-100" />
            <span className="h-1.5 w-8 rounded-full bg-indigo-100/70" />
          </span>
        ))}
      </span>
      <span className="block space-y-2">
        <span className="flex w-full items-center justify-center gap-1.5 rounded-full bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition group-hover:bg-indigo-700">
          <Lock className="size-3.5" aria-hidden="true" /> Unlock for {stage.price.display}
        </span>
        <span className="block text-[10px] leading-relaxed text-neutral-500">
          Promotional preview. The exact number of additional matches depends on your profile, and no extra records
          are loaded from MeetUniversity until the unlock is available.
        </span>
      </span>
    </button>
  );
}

/**
 * The ₹9 Stage 1 unlock confirmation. Presentation only: no payment provider is
 * connected in this build, so `onProceed` explains that instead of charging, and
 * nothing here claims a payment or a booking happened.
 */
export function StageOneUnlockDialog({
  open,
  onClose,
  onProceed,
}: {
  open: boolean;
  onClose: () => void;
  onProceed: () => void;
}) {
  const stage = getStage('discover');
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
        aria-labelledby="stage-one-unlock-title"
        aria-describedby="stage-one-unlock-description"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-indigo-600">
              <Lock className="size-3" aria-hidden="true" /> Stage 1 unlock · proposed
            </p>
            <h2
              id="stage-one-unlock-title"
              className="mt-1 font-serif text-2xl leading-tight text-neutral-900"
            >
              Unlock 250+ more university matches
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

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-700">Price</p>
            <p className="text-sm text-neutral-700">One payment for this Stage 1 unlock.</p>
          </div>
          <div className="shrink-0 text-right">
            <PriceTag price={stage.price} />
          </div>
        </div>

        <p id="stage-one-unlock-description" className="mt-4 text-sm leading-relaxed text-neutral-700">
          This unlocks the rest of the live MeetUniversity matches for the answers you just gave — the same records,
          ranking, eligibility and cost detail as your first three, plus the complimentary Country Guidance Webinar.
        </p>

        <ul className="mt-3 space-y-1.5">
          {UNLOCK_BENEFITS.map((benefit) => (
            <li key={benefit} className="flex items-start gap-2 text-xs leading-relaxed text-neutral-700">
              <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{benefit}</span>
            </li>
          ))}
        </ul>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          <Button variant="secondary" onClick={onClose}>
            Not now
          </Button>
          <Button onClick={onProceed} className="gap-1.5">
            <Lock className="size-3.5" aria-hidden="true" /> Continue to pay {stage.price.display}
          </Button>
        </div>

        <p className="mt-3 rounded-lg bg-neutral-50 px-3 py-2 text-[11px] leading-relaxed text-neutral-500">
          No payment provider is connected on this deployment, so choosing to pay only explains the missing payment
          step. Nothing is charged and no paid access is created until a payment backend confirms it.
        </p>
      </section>
    </div>
  );
}

/** Complimentary Country Guidance Webinar, shown only after a confirmed unlock. */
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
        No separate charge — the webinar is included with the ₹9 Stage 1 unlock, and it is complimentary.
        {' '}{COUNTRY_WEBINAR.note}
      </p>
    </Card>
  );
}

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
