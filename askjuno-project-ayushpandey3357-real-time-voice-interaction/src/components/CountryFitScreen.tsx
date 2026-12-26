// ============================================================================
// ASK JUNO — Your Best-Fit Study Destinations
// ============================================================================
// Dedicated results screen shown after the country-priority question. All
// figures and facts come from the reusable countryRecommendation service and
// the live /api/country-fit/data route. Missing data is shown as
// "Information unavailable"; nothing is invented.
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GraduationCap,
  Info,
  Landmark,
  Plane,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import {
  COUNTRY_FACTOR_LABELS,
  COUNTRY_PRIORITY_HELP,
  COUNTRY_PRIORITY_OPTIONS,
  INFORMATION_UNAVAILABLE,
  buildCountryRecommendations,
  formatINR,
  loadCountryFitData,
  normalizePriorities,
  normalizeWeights,
  weightsForPriorities,
  type CountryRecommendation,
} from '../lib/countryRecommendation';
import type { CountryPriority, StudentProfile } from '../types';
import { Badge } from './ui';

type LoadResult = Awaited<ReturnType<typeof loadCountryFitData>>;
type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; result: LoadResult }
  | { status: 'error'; error: string };

const PRIORITY_SHORT: Record<CountryPriority, string> = {
  'Affordable education': 'Affordable education',
  'Better university rankings': 'Better university rankings',
  'Employment opportunities': 'Employment opportunities',
  'Post-study work opportunities': 'Post-study work opportunities',
  'Scholarships and financial support': 'Scholarships and financial support',
  'International exposure': 'International exposure',
  'Immigration opportunities (subject to eligibility)': 'Immigration (subject to eligibility)',
};

const COMPARISON_ROWS: { label: string; value: (rec: CountryRecommendation) => string }[] = [
  { label: 'Country-fit assessment', value: (rec) => rec.fitLabel },
  { label: 'Listed tuition fees', value: (rec) => rec.lowestTuitionText },
  { label: 'Living expenses', value: (rec) => rec.livingExpenses },
  { label: 'Total annual cost', value: (rec) => `${rec.totalAnnualCost} ${rec.totalAnnualCostNote}` },
  { label: 'Budget status', value: (rec) => `${rec.budgetStatusLabel}. ${rec.fundingGap}` },
  { label: 'Programme eligibility', value: (rec) => rec.programmeEligibility.summary },
  { label: 'Programme availability', value: (rec) => rec.mba.summary },
  { label: 'Admission requirements', value: (rec) => rec.admission.summary },
  { label: 'Work-experience requirements', value: (rec) => `${rec.workExperience.requirement} ${rec.workExperience.note}` },
  { label: 'Scholarship opportunities', value: (rec) => rec.scholarships.summary },
  { label: 'Education loans', value: (rec) => rec.loans.length ? `${rec.loans.map((loan) => loan.bank).join(', ')} — official lender links. Terms unavailable from connected APIs; verify on the official pages.` : rec.loansSummary },
  { label: 'Post-study work conditions', value: (rec) => rec.postStudyWork.summary },
  { label: 'Employment opportunities', value: (rec) => rec.employment.summary },
  { label: 'Scored factors and weights', value: (rec) => rec.factors.map((factor) => `${COUNTRY_FACTOR_LABELS[factor.key]}: ${factor.score == null ? INFORMATION_UNAVAILABLE : `${factor.score}/100`}${factor.effectiveWeight != null ? ` (${factor.effectiveWeight}%)` : ''}`).join(' · ') },
  { label: 'Important disadvantages or limitations', value: (rec) => rec.disadvantages.join(' ') },
];

function workExperienceLabel(profile: StudentProfile): string {
  const answer = profile.profileFitAnswers?.workExperience?.trim();
  return answer || 'Not shared';
}

function budgetLabel(profile: StudentProfile): string {
  const amount = Number(profile.budget) || 0;
  if (amount <= 0) return profile.budgetSkipped ? 'Not shared yet' : 'Flexible / not shared';
  return `Up to ${formatINR(amount)} per year (all-in)`;
}

export function CountryFitScreen({
  profile,
  priorities,
  onPrioritiesChange,
  onExploreCountry,
  onContinue,
}: {
  profile: StudentProfile;
  priorities: string[];
  onPrioritiesChange: (priorities: CountryPriority[]) => void;
  onExploreCountry: (country: string) => void;
  onContinue: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [selectedPriorities, setSelectedPriorities] = useState<CountryPriority[]>(
    () => normalizePriorities(priorities),
  );
  const [compareCountries, setCompareCountries] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const compareRef = useRef<HTMLDivElement>(null);
  const compareTouchedRef = useRef(false);

  // Fetch country facts only when the programme level or course changes.
  const level = profile.level || 'MBA';
  const course = profile.course || 'Management';
  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    void loadCountryFitData({ ...profile, level, course }).then((result) => {
      if (cancelled) return;
      if (!result.available) {
        setState({ status: 'error', error: result.error || INFORMATION_UNAVAILABLE });
        return;
      }
      setState({ status: 'ready', result });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level, course, attempt]);

  const recommendations = useMemo(
    () =>
      state.status === 'ready'
        ? buildCountryRecommendations(profile, selectedPriorities, state.result.countries, state.result.fx)
        : [],
    [state, profile, selectedPriorities],
  );

  // Default side-by-side comparison to the current top three scored countries
  // until the student picks countries manually.
  useEffect(() => {
    if (state.status !== 'ready' || recommendations.length === 0) return;
    setCompareCountries((previous) => {
      if (compareTouchedRef.current && previous.length > 0) return previous;
      const next = recommendations.slice(0, 3).map((rec) => rec.country);
      if (next.length === previous.length && next.every((country, i) => country === previous[i])) return previous;
      return next;
    });
  }, [state.status, recommendations]);

  const topThree = recommendations.slice(0, 3);
  const compared = compareCountries
    .map((country) => recommendations.find((rec) => rec.country === country))
    .filter((rec): rec is CountryRecommendation => Boolean(rec));
  const weights = weightsForPriorities(selectedPriorities);

  const togglePriority = (priority: CountryPriority) => {
    const next = selectedPriorities.includes(priority)
      ? selectedPriorities.filter((item) => item !== priority)
      : [...selectedPriorities, priority];
    setSelectedPriorities(next);
    onPrioritiesChange(next);
  };

  const toggleCompare = (country: string) => {
    compareTouchedRef.current = true;
    setCompareCountries((previous) => {
      if (previous.includes(country)) return previous.filter((item) => item !== country);
      if (previous.length >= 3) return [...previous.slice(1), country];
      return [...previous, country];
    });
  };

  const openCompareFor = (country: string) => {
    compareTouchedRef.current = true;
    setCompareCountries((previous) => {
      if (previous.includes(country)) return previous;
      if (previous.length >= 3) return [...previous.slice(1), country];
      return [...previous, country];
    });
    window.setTimeout(() => compareRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  const toggleDetails = (country: string) => {
    setExpanded((previous) => ({ ...previous, [country]: !previous[country] }));
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-1">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">Country fit</p>
        <h1 className="text-2xl font-semibold text-neutral-900 sm:text-3xl">
          Your Best-Fit Study Destinations
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-neutral-600">
          We analysed your academic background, MBA specialisation, budget and career priorities to identify destinations worth exploring.
        </p>
      </header>

      {state.status === 'ready' && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-3 text-[11px] text-neutral-600">
          <span className="font-semibold text-neutral-800">Data source:</span> {state.result.source || INFORMATION_UNAVAILABLE}
          {' · '}<span className="font-semibold text-neutral-800">Provider data updated:</span> {state.result.providerUpdatedAt || INFORMATION_UNAVAILABLE}
          {' · '}<span className="font-semibold text-neutral-800">Exchange rates:</span> {state.result.fx?.available ? `${state.result.fx.source}${state.result.fx.updatedAt ? ` (${state.result.fx.updatedAt})` : ''}` : INFORMATION_UNAVAILABLE}
          {' · '}<span className="font-semibold text-neutral-800">Page loaded:</span> {new Date(state.result.fx?.updatedAt || Date.now()).toLocaleString('en-IN')}
        </section>
      )}

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <div className="grid gap-2 text-xs text-neutral-600 sm:grid-cols-2 lg:grid-cols-3">
          <p><span className="font-semibold text-neutral-800">Programme:</span> {profile.level || 'Not shared'}{profile.course ? ` · ${profile.course}` : ''}{profile.specialization ? ` · ${profile.specialization}` : ''}</p>
          <p><span className="font-semibold text-neutral-800">Budget:</span> {budgetLabel(profile)}</p>
          <p><span className="font-semibold text-neutral-800">Academic score:</span> {Number(profile.marks) > 0 ? `${Number(profile.marks)}%` : 'Not shared'}</p>
          <p><span className="font-semibold text-neutral-800">Work experience:</span> {workExperienceLabel(profile)}</p>
          <p><span className="font-semibold text-neutral-800">Funding plan:</span> {profile.needsScholarship ? 'Scholarship or education loan' : 'Self-funded / not shared'}</p>
          <p><span className="font-semibold text-neutral-800">Preferred destination:</span> {profile.destination || 'Abroad'}{profile.location ? ` · ${profile.location}` : ''}</p>
        </div>
      </section>

      {/* Priority editor: changes update the ranking immediately. */}
      <section className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-neutral-900">Your country priorities</h2>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-neutral-600">{COUNTRY_PRIORITY_HELP}</p>
          </div>
          <button
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
            className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:border-indigo-400 hover:text-indigo-600"
          >
            <RefreshCw className="size-3.5" /> Refresh live data
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {COUNTRY_PRIORITY_OPTIONS.map((priority) => {
            const active = selectedPriorities.includes(priority);
            return (
              <button
                key={priority}
                type="button"
                aria-pressed={active}
                onClick={() => togglePriority(priority)}
                className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-neutral-300 bg-white text-neutral-700 hover:border-indigo-500 hover:bg-indigo-50 hover:text-indigo-600'
                }`}
              >
                {active && <CheckCircle2 className="size-3" />}
                <span>{PRIORITY_SHORT[priority]}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-neutral-600">
          {(Object.keys(COUNTRY_FACTOR_LABELS) as (keyof typeof COUNTRY_FACTOR_LABELS)[]).map((key) => (
            <span key={key}>
              {COUNTRY_FACTOR_LABELS[key]}: <strong>{weights[key]}%</strong>
            </span>
          ))}
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">
          Weights start at 30 / 25 / 20 / 15 / 10 for affordability, employment, post-study work, scholarships and university quality. Each selected priority doubles its matching factor, then the weights are normalised to 100%. Changes apply immediately and are saved to your profile.
        </p>
      </section>

      {state.status === 'loading' && (
        <div role="status" className="flex items-center gap-3 rounded-2xl border border-neutral-200 bg-white p-6 text-sm text-neutral-600">
          <span className="size-4 animate-pulse rounded-full bg-indigo-400" />
          Loading live country data from MeetUniversity and checking your budget and priorities…
        </div>
      )}

      {state.status === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          <AlertTriangle className="size-5 shrink-0" />
          <span className="flex-1">{state.error}</span>
          <button
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
            className="inline-flex items-center gap-1.5 rounded-full bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
          >
            <RefreshCw className="size-3.5" /> Retry
          </button>
        </div>
      )}

      {state.status === 'ready' && recommendations.length === 0 && (
        <div className="rounded-2xl border border-neutral-200 bg-white p-6 text-sm text-neutral-600">
          No country results found. MeetUniversity returned no country data for this programme right now. Use Retry, or continue your onboarding and try again later. Missing information is shown as "{INFORMATION_UNAVAILABLE}"
        </div>
      )}

      {state.status === 'ready' && recommendations.length > 0 && (
        <>
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-neutral-900">Top 3 destinations for you</h2>
              <span className="text-xs text-neutral-500">Ranked by the weighted country-fit score from live factors. This is not an admission probability.</span>
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              {topThree.map((rec, index) => {
                const isOpen = Boolean(expanded[rec.country]);
                return (
                  <article
                    key={rec.country}
                    className="flex flex-col rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-2xl" aria-hidden="true">{rec.flag}</span>
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">#{index + 1} ranked destination</p>
                          <h3 className="text-lg font-semibold text-neutral-900">{rec.country}</h3>
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          rec.fitScore == null
                            ? 'bg-neutral-100 text-neutral-600'
                            : rec.fitScore >= 70
                              ? 'bg-emerald-50 text-emerald-700'
                              : rec.fitScore >= 45
                                ? 'bg-indigo-50 text-indigo-700'
                                : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {rec.fitLabel}
                      </span>
                    </div>

                    <div className="mt-3 space-y-2 text-xs leading-relaxed text-neutral-700">
                      <div>
                        <p className="font-semibold text-neutral-900">Why this country matches your preferences</p>
                        <ul className="mt-1 list-disc space-y-1 pl-4">
                          {rec.explanation.slice(0, 4).map((line, i) => <li key={i}>{line}</li>)}
                        </ul>
                      </div>

                      <div>
                        <p className="font-semibold text-neutral-900">Estimated total annual expenses</p>
                        <p>Total: {rec.totalAnnualCost}. Living expenses: {rec.livingExpenses}.</p>
                        <p>Tuition: {rec.lowestTuitionText}</p>
                        <p className="text-neutral-500">{rec.totalAnnualCostNote}</p>
                      </div>

                      <div>
                        <p className="font-semibold text-neutral-900">Budget status</p>
                        <p>{rec.budgetStatusLabel}</p>
                        <p>
                          {rec.withinBudget === true
                            ? 'Listed tuition fits your budget. Living costs are unavailable, so the full annual cost is unknown.'
                            : rec.withinBudget === false
                              ? 'Lowest listed tuition is above your budget before living costs.'
                              : rec.fundingGap}
                        </p>
                        <p>Funding gap: {rec.fundingGap}</p>
                      </div>

                      <div>
                        <p className="font-semibold text-neutral-900">Programme eligibility</p>
                        <p>{rec.programmeEligibility.summary}</p>
                      </div>

                      <div>
                        <p className="font-semibold text-neutral-900">Scholarship availability</p>
                        <p>{rec.scholarships.summary}</p>
                        <p className="text-[11px] text-neutral-500">Scholarships are awards you do not repay. Funding is never guaranteed.</p>
                      </div>

                      <div>
                        <p className="font-semibold text-neutral-900">Employment prospects</p>
                        <p>{rec.employment.summary}</p>
                      </div>

                      <div>
                        <p className="font-semibold text-neutral-900">Post-study work opportunities</p>
                        <p>{rec.postStudyWork.summary}</p>
                      </div>

                      <div>
                        <p className="font-semibold text-neutral-900">Programme admission considerations</p>
                        <p>{rec.mba.summary}</p>
                        <p>Work-experience requirement: {rec.workExperience.requirement}. {rec.workExperience.note}</p>
                        <p>{rec.admission.summary}</p>
                      </div>

                      {rec.warnings.length > 0 && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                          <p className="font-semibold">Warnings</p>
                          <ul className="mt-1 list-disc space-y-1 pl-4">
                            {rec.warnings.slice(0, 4).map((warning, i) => <li key={i}>{warning}</li>)}
                          </ul>
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2 border-t border-neutral-100 pt-3">
                      <button
                        type="button"
                        onClick={() => onExploreCountry(rec.country)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        <GraduationCap className="size-3.5" /> Explore Universities
                      </button>
                      <button
                        type="button"
                        onClick={() => openCompareFor(rec.country)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-700 hover:border-indigo-400 hover:text-indigo-600"
                      >
                        <Wallet className="size-3.5" /> Compare Countries
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleDetails(rec.country)}
                        aria-expanded={isOpen}
                        className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-700 hover:border-indigo-400 hover:text-indigo-600"
                      >
                        {isOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />} View Details
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Expanded details for a top card */}
          {topThree.filter((rec) => expanded[rec.country]).map((rec) => (
            <section key={`details-${rec.country}`} className="rounded-2xl border border-neutral-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-semibold text-neutral-900">
                  <span aria-hidden="true">{rec.flag}</span> {rec.country} — full country fit details
                </h2>
                <Badge tone="indigo">{rec.fitLabel}</Badge>
              </div>
              <div className="mt-3 grid gap-4 md:grid-cols-2">
                <div className="space-y-3 text-xs leading-relaxed text-neutral-700">
                  <DetailBlock title="Overall country-fit score">
                    <p>{rec.fitLabel}. {rec.scoreNote}</p>
                    <ul className="mt-1 space-y-0.5 text-[11px]">
                      {rec.factors.map((factor) => (
                        <li key={factor.key}>
                          {COUNTRY_FACTOR_LABELS[factor.key]}: {factor.score == null ? INFORMATION_UNAVAILABLE : `${factor.score}/100`}
                          {factor.effectiveWeight != null ? ` · used weight ${factor.effectiveWeight}%` : ' · not scored'}
                        </li>
                      ))}
                    </ul>
                  </DetailBlock>
                  <DetailBlock title="Estimated tuition fees">
                    <p>{rec.tuitionSummary}</p>
                    <p>{rec.lowestTuitionText}</p>
                  </DetailBlock>
                  <DetailBlock title="Estimated annual living expenses">
                    <p>{rec.livingExpenses}</p>
                    <p className="text-[11px] text-neutral-500">No connected API provides country-level living costs.</p>
                  </DetailBlock>
                  <DetailBlock title="Total estimated annual cost">
                    <p>{rec.totalAnnualCost}</p>
                    <p>{rec.totalAnnualCostNote}</p>
                  </DetailBlock>
                  <DetailBlock title="Programme eligibility">
                    <p>{rec.programmeEligibility.summary}</p>
                  </DetailBlock>
                  <DetailBlock title="Programme availability">
                    <p>{rec.mba.summary}</p>
                  </DetailBlock>
                  <DetailBlock title="Admission requirements">
                    <p>{rec.admission.summary}</p>
                  </DetailBlock>
                  <DetailBlock title="Work-experience requirements">
                    <p>{rec.workExperience.requirement}</p>
                    <p>{rec.workExperience.note}</p>
                  </DetailBlock>
                </div>
                <div className="space-y-3 text-xs leading-relaxed text-neutral-700">
                  <DetailBlock title="Scholarship opportunities">
                    <p>{rec.scholarships.summary}</p>
                    <p className="text-[11px] text-neutral-500">Scholarships are awards you do not repay. Eligibility is not checked here and funding is not guaranteed.</p>
                  </DetailBlock>
                  <DetailBlock title="Education loan options">
                    {rec.loans.length === 0 ? (
                      <p>{rec.loansSummary}</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {rec.loans.map((loan) => (
                          <li key={`${loan.bank}-${loan.name}`}>
                            <a href={loan.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline">
                              {loan.bank} — {loan.name} <ExternalLink className="size-3" />
                            </a>
                            <p className="text-[11px] text-neutral-500">{loan.note}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="text-[11px] font-medium text-neutral-600">Loans are repaid with interest and are separate from scholarships.</p>
                  </DetailBlock>
                  <DetailBlock title="Post-study work visa conditions">
                    <p>{rec.postStudyWork.summary}</p>
                  </DetailBlock>
                  <DetailBlock title="Employment opportunities">
                    <p>{rec.employment.summary}</p>
                  </DetailBlock>
                  <DetailBlock title="Why this recommendation was generated">
                    <ul className="list-disc space-y-1 pl-4">
                      {rec.explanation.map((line, i) => <li key={i}>{line}</li>)}
                    </ul>
                  </DetailBlock>
                  <DetailBlock title="Important disadvantages and limitations">
                    <ul className="list-disc space-y-1 pl-4">
                      {rec.disadvantages.map((item, i) => <li key={i}>{item}</li>)}
                      {rec.limitations.map((item, i) => <li key={`lim-${i}`} className="text-neutral-500">{item}</li>)}
                    </ul>
                  </DetailBlock>
                  <p className="text-[11px] text-neutral-500">{rec.sourceNote}</p>
                </div>
              </div>
            </section>
          ))}

          {/* Side-by-side comparison */}
          <section ref={compareRef} className="scroll-mt-6 rounded-2xl border border-neutral-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-neutral-900">Compare countries side by side</h2>
                <p className="text-xs text-neutral-500">Pick up to three countries. The top three are selected by default.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {recommendations.map((rec) => {
                  const active = compareCountries.includes(rec.country);
                  return (
                    <button
                      key={`pick-${rec.country}`}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleCompare(rec.country)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium ${
                        active
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-neutral-300 bg-white text-neutral-700 hover:border-indigo-400 hover:text-indigo-600'
                      }`}
                    >
                      {rec.flag} {rec.country}
                    </button>
                  );
                })}
              </div>
            </div>

            {compared.length < 2 ? (
              <p className="mt-3 text-xs text-neutral-500">Select at least two countries to compare.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200">
                      <th className="w-48 py-2 pr-3 font-semibold text-neutral-600">Comparison factor</th>
                      {compared.map((rec) => (
                        <th key={rec.country} className="py-2 pr-3 font-semibold text-neutral-900">
                          <span aria-hidden="true">{rec.flag}</span> {rec.country}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="align-top text-neutral-700">
                    {COMPARISON_ROWS.map(({ label, value }) => (
                      <tr key={label} className="border-b border-neutral-100">
                        <td className="py-2 pr-3 font-medium text-neutral-600">{label}</td>
                        {compared.map((rec) => (
                          <td key={`${label}-${rec.country}`} className="py-2 pr-3 leading-relaxed">
                            {value(rec)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-neutral-200 bg-neutral-50 p-4 text-[11px] leading-relaxed text-neutral-600">
            <p className="flex items-start gap-1.5">
              <Info className="mt-0.5 size-3.5 shrink-0 text-indigo-600" />
              How this is calculated: the weighted score uses only factors with live data. A partial score (fewer than five available factors) is labelled partial. Affordability compares the lowest listed tuition with your budget using live exchange rates from open.er-api.com. It does not include living costs because no connected API returns them. Employment data, post-study work rules, work-experience rules, admission requirements and loans are not in the connected APIs and are shown as "{INFORMATION_UNAVAILABLE}" Check official university, government and lender sources before you decide.
            </p>
            <p className="mt-2">
              Formula weights now: {Object.entries(normalizeWeights(weights)).map(([key, value]) => `${COUNTRY_FACTOR_LABELS[key as keyof typeof COUNTRY_FACTOR_LABELS]} ${value}%`).join(' · ')}.
            </p>
          </section>

          <section className="rounded-2xl border border-neutral-200 bg-white p-5 text-xs text-neutral-700">
            <p className="font-semibold text-neutral-900">Formula factors and what each means</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <p className="flex items-start gap-1.5"><Wallet className="mt-0.5 size-3.5 shrink-0 text-indigo-600" /> Affordability: lowest listed tuition compared with your annual budget.</p>
              <p className="flex items-start gap-1.5"><Briefcase className="mt-0.5 size-3.5 shrink-0 text-indigo-600" /> Employment opportunities: needs verified employment data. {INFORMATION_UNAVAILABLE} now.</p>
              <p className="flex items-start gap-1.5"><Plane className="mt-0.5 size-3.5 shrink-0 text-indigo-600" /> Post-study work: needs official visa rules. {INFORMATION_UNAVAILABLE} now.</p>
              <p className="flex items-start gap-1.5"><Landmark className="mt-0.5 size-3.5 shrink-0 text-indigo-600" /> Scholarship availability: live country-level scholarship count when the feed is connected.</p>
              <p className="flex items-start gap-1.5"><GraduationCap className="mt-0.5 size-3.5 shrink-0 text-indigo-600" /> University quality: best usable rank in the live university list. Mixed ranking systems.</p>
              <p className="flex items-start gap-1.5"><Info className="mt-0.5 size-3.5 shrink-0 text-indigo-600" /> Weights add up to 100% and never include a popularity factor.</p>
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-neutral-500">
              Your selected priorities are saved. You can change them here or return to the chat.
            </p>
            <button
              type="button"
              onClick={onContinue}
              className="inline-flex items-center gap-2 rounded-full bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Continue onboarding <ArrowRight className="size-4" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function DetailBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="font-semibold text-neutral-900">{title}</p>
      <div className="mt-0.5 space-y-1">{children}</div>
    </div>
  );
}
