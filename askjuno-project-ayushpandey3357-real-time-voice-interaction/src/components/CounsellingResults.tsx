// ============================================================================
// ASK JUNO — final counselling recommendations
// ============================================================================
// Two card-based sections built only from live data:
//   • Your university matches — MeetUniversity rows via the existing
//     server-side proxy (/api/portal/university-results)
//   • Scholarship recommendations — the live Scholarship Engine catalogue via
//     the existing /api/scholarships route
// Loading, empty and error states are explicit, and every field the API does
// not publish stays marked "Not available".
// ============================================================================

import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  GraduationCap,
  Heart,
  MapPin,
  RefreshCw,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { Badge, Button, Card, EmptyState } from './ui';
import { CollegeDetails } from './CollegeDetails';
import { ComparisonDashboard } from './ComparisonDashboard';
import { loadLiveFxRates } from '../lib/fx';
import {
  NOT_LISTED,
  bestMatchesHeading,
  buildUniversityCards,
  rankCatalogueScholarships,
  rankUniversityRecommendations,
  type ScholarshipCardModel,
  type UniversityCardModel,
} from '../lib/counsellingResults';
import { parseUniversityRank } from '../lib/universityRanking';
import {
  INITIAL_SCHOLARSHIP_VIEW_STATE,
  performScholarshipLoad,
  type ScholarshipViewState,
} from '../lib/scholarshipService';
import { PROVIDER_DATA_NOTE } from '../lib/provenance';
import { StageOneMoreMatchesCard } from './StageOneReport';
import type { AudienceRole } from '../lib/roles';
import type { College, StudentProfile } from '../types';
import {
  loadUniversityDiscovery,
  type UniversityDiscoveryResult,
} from '../lib/universityDiscovery';

// Page sizes for progressive disclosure. These are not result caps: each
// Load more button reveals the next page until every matched record is visible.
/** Free cards shown before the ₹9 unlock: three full university matches. */
const FREE_UNIVERSITY_CARDS = 3;
const UNIVERSITY_RESULTS_PAGE_SIZE = 12;
const SCHOLARSHIP_RESULTS_PAGE_SIZE = 12;

interface UniversityViewState {
  loading: boolean;
  items: College[];
  total: number;
  totalPages: number;
  pagesLoaded: number;
  source: string;
  updatedAt: string;
  error: string;
  code: string;
  partial: boolean;
  truncated: boolean;
  dataset: UniversityDiscoveryResult['dataset'] | null;
}

const EMPTY_UNIVERSITY_STATE: UniversityViewState = {
  loading: true,
  items: [],
  total: 0,
  totalPages: 0,
  pagesLoaded: 0,
  source: 'MeetUniversity',
  updatedAt: '',
  error: '',
  code: '',
  partial: false,
  truncated: false,
  dataset: null,
};

function matchBadgeTone(tone: 'emerald' | 'indigo' | 'amber' | 'neutral'): 'emerald' | 'indigo' | 'amber' | 'neutral' {
  return tone;
}

function UniversityCard({
  model,
  saved,
  compared,
  onToggleSave,
  onToggleCompare,
  onViewDetails,
}: {
  model: UniversityCardModel;
  saved: boolean;
  compared: boolean;
  onToggleSave: () => void;
  onToggleCompare: () => void;
  onViewDetails: () => void;
}) {
  return (
    <Card className="flex h-full min-w-0 flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-neutral-900" title={model.name}>
            {model.name}
          </h3>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-neutral-500">
            <MapPin className="size-3.5 shrink-0" /> <span className="truncate">{model.location}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleSave}
          aria-pressed={saved}
          aria-label={saved ? `Remove ${model.name} from saved universities` : `Save ${model.name}`}
          className={`shrink-0 rounded-full border p-1.5 transition ${
            saved
              ? 'border-rose-200 bg-rose-50 text-rose-600'
              : 'border-neutral-200 text-neutral-400 hover:border-rose-300 hover:text-rose-500'
          }`}
        >
          <Heart className={`size-3.5 ${saved ? 'fill-current' : ''}`} />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={matchBadgeTone(model.match.tone)}>{model.match.label}</Badge>
        <Badge tone="neutral">{model.match.eligibility}</Badge>
        {model.countryPreferred && <Badge tone="emerald">Preferred country</Badge>}
        {parseUniversityRank(model.college.ranking) && (
          <Badge tone="neutral">Rank {model.college.ranking}</Badge>
        )}
        {model.scholarshipCountForCountry > 0 && (
          <Badge tone="indigo">
            {model.scholarshipCountForCountry} destination scholarship{model.scholarshipCountForCountry === 1 ? '' : 's'}
          </Badge>
        )}
      </div>

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Relevant courses</p>
        {model.courses.length > 0 ? (
          <ul className="mt-1 space-y-1">
            {model.courses.map((course) => (
              <li key={`${course.name}-${course.level}`} className="flex items-start gap-1.5 text-xs text-neutral-700">
                <GraduationCap className="mt-0.5 size-3.5 shrink-0 text-indigo-500" />
                <span className="min-w-0">
                  <span className="font-medium">{course.name}</span>
                  {(course.level || course.duration) && (
                    <span className="text-neutral-400"> · {[course.level, course.duration].filter(Boolean).join(' · ')}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-neutral-500">{NOT_LISTED} — the API did not list individual courses.</p>
        )}
      </div>

      <div className="rounded-xl bg-neutral-50 px-3 py-2">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          <Wallet className="size-3.5" /> Tuition
        </p>
        <p className="mt-0.5 text-sm font-semibold text-neutral-800">{model.tuition.listed}</p>
        {model.tuition.inr && <p className="text-xs text-neutral-500">{model.tuition.inr}</p>}
      </div>

      <div className="text-xs text-neutral-600">
        <p className="font-medium text-neutral-700">Budget fit: {model.match.budget}</p>
        {model.match.reasons.length > 0 && (
          <ul className="mt-1 space-y-0.5">
            {model.match.reasons.map((reason) => (
              <li key={reason} className="flex items-start gap-1.5 text-[11px] leading-relaxed text-neutral-500">
                <span className="mt-1 size-1 shrink-0 rounded-full bg-neutral-300" />
                <span>{reason}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        <Button onClick={onViewDetails} className="px-4 py-2 text-xs">
          View details <ArrowRight className="size-3.5" />
        </Button>
        <Button variant="secondary" onClick={onToggleCompare} className="px-4 py-2 text-xs">
          {compared ? 'Remove from compare' : 'Compare'}
        </Button>
      </div>
    </Card>
  );
}

function UniversitySkeleton() {
  return (
    <div className="grid gap-3 md:grid-cols-2" aria-hidden="true">
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="animate-pulse rounded-2xl border border-neutral-200 bg-white p-4">
          <div className="h-4 w-2/3 rounded bg-neutral-100" />
          <div className="mt-2 h-3 w-1/2 rounded bg-neutral-100" />
          <div className="mt-4 h-3 w-full rounded bg-neutral-100" />
          <div className="mt-2 h-3 w-5/6 rounded bg-neutral-100" />
          <div className="mt-4 h-10 w-full rounded bg-neutral-100" />
        </div>
      ))}
    </div>
  );
}

export function ScholarshipCard({ model }: { model: ScholarshipCardModel }) {
  const { scholarship, tier, tierLabel, reasons, deadlineState } = model;
  const link = String(scholarship.link || '').trim();
  const hasLink = Boolean(link);
  return (
    <Card className="flex h-full flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-neutral-900">{scholarship.name}</h3>
          <p className="mt-0.5 text-xs text-neutral-500">{scholarship.provider || 'Provider not listed'}</p>
        </div>
        <Badge tone={tier === 'strong' ? 'emerald' : tier === 'possible' ? 'indigo' : 'neutral'}>{tierLabel}</Badge>
      </div>

      <div className="rounded-xl bg-neutral-50 px-3 py-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Funding amount</p>
        <p className="mt-0.5 text-sm font-semibold text-indigo-700">{scholarship.amount || NOT_LISTED}</p>
      </div>

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Eligibility</p>
        <p className="mt-0.5 text-xs leading-relaxed text-neutral-600">{scholarship.eligibility || NOT_LISTED}</p>
      </div>

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Country requirements</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-neutral-700">
          <MapPin className="size-3.5 shrink-0 text-indigo-500" /> {model.countryLabel}
        </p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-neutral-500">{model.countryNote}</p>
      </div>

      <p className="flex items-center gap-1.5 text-xs text-neutral-600">
        <CalendarClock className="size-3.5 shrink-0 text-neutral-400" />
        <span>
          Deadline: <span className="font-medium">{scholarship.deadline || 'See official page'}</span>
        </span>
        {deadlineState === 'expired' && <Badge tone="amber">Passed?</Badge>}
        {deadlineState === 'closed' && <Badge tone="amber">Closed</Badge>}
        {deadlineState === 'closing_soon' && <Badge tone="amber">Closing soon</Badge>}
      </p>

      {reasons.length > 0 && (
        <ul className="space-y-0.5">
          {reasons.map((reason) => (
            <li key={reason} className="flex items-start gap-1.5 text-[11px] leading-relaxed text-neutral-500">
              <span className="mt-1 size-1 shrink-0 rounded-full bg-neutral-300" />
              <span>{reason}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto pt-1">
        {hasLink ? (
          <a
            href={link}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Official application page <ArrowUpRight className="size-3.5" />
          </a>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 px-4 py-2 text-xs font-medium text-neutral-500">
            Official link not listed
          </span>
        )}
      </div>
    </Card>
  );
}

const PROGRESSIVE_ITEM_CAP = 600;

export function CounsellingResults({
  profile,
  role,
  mode,
  saved,
  onToggleSave,
  compareIds,
  onToggleCompare,
  onClearCompare,
  compareColleges,
  onStartSignup,
  onEditAnswer,
  onRecommendationsLoaded,
  onOpenCompare,
  onOpenColleges,
  onOpenScholarships,
  matchesUnlocked = false,
  onRequestUnlock,
  afterUniversities,
}: {
  profile: StudentProfile;
  role: AudienceRole;
  mode: 'guest' | 'account';
  saved: Set<string>;
  onToggleSave: (college: College) => void;
  compareIds: string[];
  onToggleCompare: (college: College) => void;
  onClearCompare: () => void;
  compareColleges: Record<string, College>;
  onStartSignup?: () => void;
  onEditAnswer: (stepId: string) => void;
  onRecommendationsLoaded?: (ids: string[]) => void;
  onOpenCompare?: () => void;
  onOpenColleges?: () => void;
  onOpenScholarships?: () => void;
  /**
   * True only after a verified ₹9 unlock. No payment provider is connected in
   * this build, so the dashboard always renders the free three-card view.
   */
  matchesUnlocked?: boolean;
  /** Opens the ₹9 unlock/payment step from the fourth (promotional) card. */
  onRequestUnlock?: () => void;
  /** The ₹9 unlock step and the complimentary webinar, between the two sections. */
  afterUniversities?: ReactNode;
}) {
  const queryKey = `${profile.destination}|${profile.location}|${profile.level}|${profile.course}|${profile.specialization || ''}`;
  const [reloadTick, setReloadTick] = useState(0);
  const [university, setUniversity] = useState<UniversityViewState>(EMPTY_UNIVERSITY_STATE);
  const [fxRates, setFxRates] = useState<Record<string, number> | null>(null);
  const [fxNote, setFxNote] = useState('');
  const [detailsCollege, setDetailsCollege] = useState<College | null>(null);
  const [showComparison, setShowComparison] = useState(false);
  const [scholarshipView, setScholarshipView] = useState<ScholarshipViewState>(INITIAL_SCHOLARSHIP_VIEW_STATE);
  const [visibleScholarships, setVisibleScholarships] = useState(SCHOLARSHIP_RESULTS_PAGE_SIZE);
  const [showNearMisses, setShowNearMisses] = useState(false);
  const [visibleBest, setVisibleBest] = useState(UNIVERSITY_RESULTS_PAGE_SIZE);
  const [visiblePreferred, setVisiblePreferred] = useState(UNIVERSITY_RESULTS_PAGE_SIZE);
  const [visibleGlobal, setVisibleGlobal] = useState(UNIVERSITY_RESULTS_PAGE_SIZE);
  // One stable clock for the ranking calculation on this render pass.
  const [catalogueNow] = useState(() => new Date());

  useEffect(() => {
    let cancelled = false;
    void loadLiveFxRates().then((fx) => {
      if (cancelled) return;
      if (fx?.available) {
        setFxRates(fx.rates);
        setFxNote('');
      } else {
        setFxRates(null);
        setFxNote('Live exchange rates are unavailable, so INR estimates are hidden.');
      }
    });
    return () => { cancelled = true; };
  }, []);

  // A new profile starts a new global catalogue. Old cards are cleared so the
  // loading/error state cannot be mistaken for the previous profile.
  useEffect(() => {
    setUniversity(EMPTY_UNIVERSITY_STATE);
    setReloadTick(0);
    setVisibleBest(UNIVERSITY_RESULTS_PAGE_SIZE);
    setVisiblePreferred(UNIVERSITY_RESULTS_PAGE_SIZE);
    setVisibleGlobal(UNIVERSITY_RESULTS_PAGE_SIZE);
    setVisibleScholarships(SCHOLARSHIP_RESULTS_PAGE_SIZE);
    setShowNearMisses(false);
  }, [queryKey]);

  useEffect(() => {
    let cancelled = false;
    setUniversity((previous) => ({
      ...previous,
      loading: true,
      error: '',
      code: '',
    }));
    loadUniversityDiscovery(profile, {
      force: reloadTick > 0,
      // Three matches are shown free, so only the first provider page is fetched.
      // The rest of the catalogue waits for a verified unlock.
      maxPages: matchesUnlocked ? undefined : 1,
      onProgress: (result) => {
        if (cancelled || result.items.length === 0) return;
        // Keep the first paint cheap: the full result may contain thousands of
        // cards, but the view only renders a handful at a time. The final
        // result below replaces this preview with the whole ranked catalogue.
        setUniversity({
          loading: true,
          items: result.items.slice(0, PROGRESSIVE_ITEM_CAP),
          total: result.total,
          totalPages: result.totalPages,
          pagesLoaded: result.pagesLoaded,
          source: result.source || 'MeetUniversity',
          updatedAt: result.updatedAt,
          error: result.error,
          code: '',
          partial: result.partial,
          truncated: result.truncated,
          dataset: result.dataset,
        });
      },
    }).then((result) => {
      if (cancelled) return;
      setUniversity({
        loading: false,
        items: result.items,
        total: result.total,
        totalPages: result.totalPages,
        pagesLoaded: result.pagesLoaded,
        source: result.source || 'MeetUniversity',
        updatedAt: result.updatedAt,
        error: result.error,
        code: '',
        partial: result.partial,
        truncated: result.truncated,
        dataset: result.dataset,
      });
    }).catch((error: unknown) => {
      if (cancelled) return;
      const message = error instanceof Error && error.message
        ? error.message
        : 'Live university recommendations are unavailable right now. Retry to load MeetUniversity data.';
      setUniversity((previous) => ({
        ...previous,
        loading: false,
        items: previous.items,
        error: message,
        code: message.toLowerCase().includes('not configured') ? 'portal_not_configured' : '',
      }));
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, reloadTick, matchesUnlocked]);

  useEffect(() => {
    // Use the module cache when it has data. A forced refresh on every mount
    // used to block the results page behind the provider crawl.
    void performScholarshipLoad(false, setScholarshipView);
  }, []);

  const universityCards = useMemo(
    () => buildUniversityCards(
      university.items,
      profile,
      fxRates,
      scholarshipView.result.scholarships,
    ),
    [university.items, profile, fxRates, scholarshipView.result.scholarships],
  );
  const universitySections = useMemo(
    () => rankUniversityRecommendations(universityCards, profile),
    [universityCards, profile],
  );
  const scholarshipCards = useMemo(
    () => rankCatalogueScholarships(scholarshipView.result.scholarships, profile, catalogueNow),
    [scholarshipView.result.scholarships, profile, catalogueNow],
  );
  const liveScholarships = scholarshipView.result.scholarships;
  // Awards that exist but were excluded by the destination/level filters.
  // They are shown only on request, clearly labelled as an uncertain match.
  const nearMissCards = useMemo(
    () => (scholarshipCards.length > 0
      ? []
      : rankCatalogueScholarships(liveScholarships, profile, catalogueNow, {
          relaxDestination: true,
          relaxLevel: true,
        })),
    [scholarshipCards.length, liveScholarships, profile, catalogueNow],
  );
  const scholarshipList = showNearMisses && nearMissCards.length > 0 ? nearMissCards : scholarshipCards;

  useEffect(() => {
    // Progressive discovery repaints the catalogue several times. Persist the
    // recommendation ids only once the walk is complete, otherwise each partial
    // page would copy thousands of ids into the parent's saved state.
    if (!onRecommendationsLoaded || university.loading) return;
    onRecommendationsLoaded(university.items.map((college) => college.id));
  }, [university.items, university.loading, onRecommendationsLoaded]);

  const comparisonColleges = compareIds
    .map((id) => compareColleges[id])
    .filter((college): college is College => Boolean(college));

  if (detailsCollege) {
    return (
      <div className="mx-auto max-w-5xl">
        <CollegeDetails
          college={detailsCollege}
          profile={profile}
          onBack={() => setDetailsCollege(null)}
          onCompare={(college) => onToggleCompare(college)}
        />
      </div>
    );
  }

  if (showComparison && comparisonColleges.length >= 2) {
    return (
      <ComparisonDashboard
        colleges={comparisonColleges}
        onBack={() => setShowComparison(false)}
        onRemove={(id) => {
          const college = comparisonColleges.find((item) => item.id === id);
          if (college) onToggleCompare(college);
          if (comparisonColleges.length <= 2) setShowComparison(false);
        }}
        onOpenDetails={(college) => setDetailsCollege(college)}
      />
    );
  }

  const retryUniversities = () => setReloadTick((value) => value + 1);

  const scholarshipResult = scholarshipView.result;
  const shownScholarships = scholarshipList.slice(0, visibleScholarships);
  const remainingScholarships = Math.max(0, scholarshipList.length - shownScholarships.length);

  const renderUniversityCards = (cards: UniversityCardModel[], trailing?: ReactNode) => (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {cards.map((model) => (
        <UniversityCard
          key={model.college.id}
          model={model}
          saved={saved.has(model.college.id)}
          compared={compareIds.includes(model.college.id)}
          onToggleSave={() => onToggleSave(model.college)}
          onToggleCompare={() => onToggleCompare(model.college)}
          onViewDetails={() => setDetailsCollege(model.college)}
        />
      ))}
      {trailing}
    </div>
  );

  const preferredCards = universitySections.preferred;
  const globalCards = universitySections.global;
  const hasPreferredCountries = universitySections.preferredCountries.length > 0;
  const shortlistsPreferredOnly = universitySections.preferredShortlist;
  const preferredCountryLabels = universitySections.preferredCountries
    .map((country) => country.toUpperCase())
    .join(', ');
  const renderAlreadyShown = (cards: UniversityCardModel[], label: string) => (
    <div className="rounded-xl border border-dashed border-neutral-200 bg-white px-3 py-2">
      <p className="text-xs text-neutral-500">{label}</p>
      <ul className="mt-1 space-y-1">
        {cards.map((card) => (
          <li key={card.college.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-700">
            <button
              type="button"
              onClick={() => setDetailsCollege(card.college)}
              className="font-medium text-indigo-600 underline decoration-indigo-200 underline-offset-2 hover:text-indigo-700"
            >
              {card.name}
            </button>
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
              In Best Matches
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
  const bestPreferredCards = universitySections.bestMatches.filter((card) => card.countryPreferred);
  const bestGlobalCards = universitySections.bestMatches.filter((card) => !card.countryPreferred);
  const shownBest = universitySections.bestMatches.slice(0, visibleBest);
  const remainingBest = Math.max(0, universitySections.bestMatches.length - shownBest.length);
  const shownPreferred = preferredCards.slice(0, visiblePreferred);
  const shownGlobal = globalCards.slice(0, visibleGlobal);
  const remainingPreferred = Math.max(0, preferredCards.length - shownPreferred.length);
  const remainingGlobal = Math.max(0, globalCards.length - shownGlobal.length);
  // Ranked order across the existing groups, capped at the three free cards.
  const freeMatchCards = (() => {
    const seen = new Set<string>();
    const ordered: UniversityCardModel[] = [];
    for (const card of [...universitySections.bestMatches, ...preferredCards, ...globalCards]) {
      if (seen.has(card.college.id)) continue;
      seen.add(card.college.id);
      ordered.push(card);
      if (ordered.length === FREE_UNIVERSITY_CARDS) break;
    }
    return ordered;
  })();
  const dataset = university.dataset;
  const pageFailures = Array.isArray(dataset?.pageErrors) ? dataset.pageErrors : [];
  const limitReached = Boolean(
    dataset?.maxPages
    && dataset?.requestedPages
    && dataset.requestedPages >= dataset.maxPages,
  );
  const providerTotal = dataset?.providerTotal ?? dataset?.upstreamTotal;
  const providerCoverageNote = dataset?.complete === false
    ? `MeetUniversity reports ${providerTotal != null ? `${providerTotal} course ${providerTotal === 1 ? 'record' : 'records'} provider-wide` : 'more course records in its catalogue'}; ${dataset.fetchedCourses} matching ${dataset.fetchedCourses === 1 ? 'record was' : 'records were'} fetched${dataset.requestedPages ? ` across ${dataset.requestedPages} page ${dataset.requestedPages === 1 ? 'request' : 'requests'}` : ''}${dataset.maxPages ? ` (${limitReached ? `${dataset.maxPages}-page cap reached` : `configured cap ${dataset.maxPages} pages`} × ${dataset.pageLimit ?? 200} courses)` : ''}.`
    : '';
  const pageFailureNote = pageFailures.length > 0
    ? `${pageFailures.length} provider ${pageFailures.length === 1 ? 'page' : 'pages'} failed (${pageFailures.map((failure) => `page ${failure.page}`).join(', ')}), so those records are missing.`
    : '';
  const catalogueIncomplete = dataset?.complete === false || university.partial || university.truncated;
  const completenessNote = catalogueIncomplete
    ? 'The provider catalogue is not complete for this query; counts and rankings cover only the loaded records.'
    : '';

  return (
    <div className="space-y-6">
      {/* University recommendations — three disjoint sections, or one
          ranking-ordered list when the student chose university rankings. */}
      <section aria-labelledby="university-recommendations-heading" className="space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="university-recommendations-heading" className="flex items-center gap-2 text-lg font-semibold text-neutral-800">
              <GraduationCap className="size-5 text-indigo-600" /> Your university matches
            </h2>
            <p className="text-xs text-neutral-500">
              {university.loading && university.items.length === 0
                ? `Loading ${university.source || 'MeetUniversity'} records`
                : university.error && university.items.length === 0
                  ? `${university.source || 'MeetUniversity'} records could not be loaded`
                  : `Live ${university.source || 'MeetUniversity'} records`} for {profile.level || 'your level'} ·{' '}
              {profile.course || 'your course'}
              {universitySections.ranked.length > 0 && ` · ${universitySections.ranked.length} unique across ${universitySections.countries.length} countr${universitySections.countries.length === 1 ? 'y' : 'ies'}`}
            </p>
          </div>
          {fxNote && <p className="text-[11px] text-amber-700">{fxNote}</p>}
        </div>

        {university.loading && university.items.length === 0 ? (
          <div className="space-y-2">
            <p role="status" className="flex items-center gap-2 text-xs font-medium text-indigo-700">
              <RefreshCw className="size-3.5 animate-spin" /> Loading live university recommendations from MeetUniversity…
            </p>
            <UniversitySkeleton />
          </div>
        ) : university.error && university.items.length === 0 ? (
          <div role="alert" className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 sm:flex-row sm:items-center">
            <AlertTriangle className="size-5 shrink-0" />
            <span className="flex-1">
              {university.code === 'portal_not_configured'
                ? 'MeetUniversity is not configured on this Ask Juno deployment, so live universities cannot load.'
                : university.error}
            </span>
            <button
              type="button"
              onClick={retryUniversities}
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 sm:self-auto"
            >
              <RefreshCw className="size-3.5" /> Retry
            </button>
          </div>
        ) : universityCards.length === 0 ? (
          <EmptyState
            icon={<GraduationCap className="size-8" />}
            title="No universities matched this profile yet"
            description="MeetUniversity did not return a university for this destination, level and course combination. Try a broader course or a different level."
            action={(
              <Button
                variant="secondary"
                onClick={() => onEditAnswer(profile.destination === 'India' ? 'flow:level' : 'flow:countries')}
              >
                Adjust my preferences
              </Button>
            )}
          />
        ) : (
          <>
            {university.loading && (
              <div role="status" className="flex items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs text-indigo-700">
                <RefreshCw className="size-3.5 animate-spin" />
                Loading the rest of the catalogue in the background
                {university.totalPages > 0 ? ` (${university.pagesLoaded}/${university.totalPages} pages).` : '.'}
              </div>
            )}
            {university.error && (
              <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="size-4 shrink-0" />
                <span className="flex-1">{university.error}</span>
                <button type="button" onClick={retryUniversities} className="font-semibold underline">
                  Retry
                </button>
              </div>
            )}
            {matchesUnlocked && completenessNote && (
              <div role="status" className="flex items-start gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-600">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                <span>
                  {providerCoverageNote && `${providerCoverageNote} `}
                  {pageFailureNote && `${pageFailureNote} `}
                  {completenessNote}
                  {university.total > 0 && ` The proxy reported ${university.total} matching universit${university.total === 1 ? 'y' : 'ies'}; ${universityCards.length} unique record${universityCards.length === 1 ? '' : 's'} loaded.`}
                </span>
              </div>
            )}

            {matchesUnlocked ? (
            <>
            <div className="space-y-2">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-neutral-800">
                    {shortlistsPreferredOnly
                      ? (universitySections.rankingPriority
                        ? 'Best Matches in Your Preferred Countries by University Ranking'
                        : 'Best Matches in Your Preferred Countries')
                      : (universitySections.rankingPriority
                        ? 'Best Matches by University Ranking'
                        : bestMatchesHeading(catalogueIncomplete))}
                  </h3>
                  <p className="text-[11px] text-neutral-500">
                    {shortlistsPreferredOnly
                      ? universitySections.rankingPriority
                        ? `Ordered by the live published university ranking (best first) within ${preferredCountryLabels}. Universities without a usable ranking follow the ranked list. Worldwide options outside your selected countries are listed separately below.`
                        : `Top ranked within ${preferredCountryLabels} by course and specialisation fit, published eligibility, budget, scholarship signals and intake availability. Worldwide options outside your selected countries are listed separately below.`
                      : universitySections.rankingPriority
                        ? `Ordered by the live published university ranking (best first) across ${universityCards.length} unique record${universityCards.length === 1 ? '' : 's'}. Universities without a usable ranking follow the ranked list.`
                        : catalogueIncomplete
                          ? `Top ranked within the ${universityCards.length} unique record${universityCards.length === 1 ? '' : 's'} loaded for this query because the provider catalogue is incomplete. Remaining records are grouped below.`
                          : 'Top ranked across every supported country by course and specialisation fit, published eligibility, budget, preferred countries, scholarship signals and intake availability. Remaining records are grouped below.'}
                  </p>
                </div>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                  Showing {shownBest.length} of {universitySections.bestMatches.length}
                </span>
              </div>
              {shortlistsPreferredOnly && universitySections.bestMatches.length === 0 ? (
                <p role="status" className="rounded-xl border border-dashed border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  No university in {preferredCountryLabels} matches this level and course in the loaded records.
                  Universities from other countries were not substituted here; worldwide options are listed separately below.
                </p>
              ) : (
                <>
                  {renderUniversityCards(shownBest)}
                  {remainingBest > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-neutral-500">
                        {universitySections.rankingPriority
                          ? 'Load more to continue down the ranking order.'
                          : 'Load more to see the rest of the ranked highlight list.'}
                      </p>
                      <Button
                        variant="secondary"
                        onClick={() => setVisibleBest((current) => Math.min(current + UNIVERSITY_RESULTS_PAGE_SIZE, universitySections.bestMatches.length))}
                      >
                        Load {Math.min(UNIVERSITY_RESULTS_PAGE_SIZE, remainingBest)} more
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>

            {hasPreferredCountries && preferredCards.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-neutral-800">More Universities in Your Preferred Countries</h3>
                    <p className="text-[11px] text-neutral-500">
                      Additional matches in {preferredCountryLabels}, excluding records already in Best Matches.
                    </p>
                  </div>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    {preferredCards.length} match{preferredCards.length === 1 ? '' : 'es'}
                  </span>
                </div>
                {renderUniversityCards(shownPreferred)}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-neutral-500">
                    Showing {shownPreferred.length} of {preferredCards.length} additional preferred-country matches.
                  </p>
                  {remainingPreferred > 0 && (
                    <Button
                      variant="secondary"
                      onClick={() => setVisiblePreferred((current) => Math.min(current + UNIVERSITY_RESULTS_PAGE_SIZE, preferredCards.length))}
                    >
                      Load {Math.min(UNIVERSITY_RESULTS_PAGE_SIZE, remainingPreferred)} more
                    </Button>
                  )}
                </div>
                {bestPreferredCards.length > 0 && (
                  <p className="text-[11px] text-neutral-400">
                    {bestPreferredCards.length} more preferred-country match{bestPreferredCards.length === 1 ? '' : 'es'} in Best Matches above.
                  </p>
                )}
              </div>
            )}

            {(hasPreferredCountries || !universitySections.rankingPriority) && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-neutral-800">
                      {shortlistsPreferredOnly ? 'Worldwide Options Outside Your Preferred Countries' : 'More Global Options'}
                    </h3>
                    <p className="text-[11px] text-neutral-500">
                      {shortlistsPreferredOnly
                        ? 'Universities in other countries, kept separate from your preferred-country shortlist.'
                        : 'Additional universities outside your preferred countries, excluding records already in Best Matches.'}
                    </p>
                  </div>
                  {globalCards.length > 0 && (
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-semibold text-neutral-600">
                      {globalCards.length} option{globalCards.length === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                {globalCards.length === 0 ? (
                  bestGlobalCards.length > 0 ? (
                    renderAlreadyShown(
                      bestGlobalCards,
                      'All loaded global records are already highlighted in Best Matches above.',
                    )
                  ) : (
                    <p className="rounded-xl border border-dashed border-neutral-200 bg-white px-3 py-2 text-xs text-neutral-500">
                      {shortlistsPreferredOnly
                        ? 'All loaded records are in your preferred countries, so there are no additional worldwide options.'
                        : 'No additional global records are available for this profile.'}
                    </p>
                  )
                ) : (
                  <>
                    {renderUniversityCards(shownGlobal)}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-neutral-500">
                        Showing {shownGlobal.length} of {globalCards.length} additional global options.
                      </p>
                      {remainingGlobal > 0 && (
                        <Button
                          variant="secondary"
                          onClick={() => setVisibleGlobal((current) => Math.min(current + UNIVERSITY_RESULTS_PAGE_SIZE, globalCards.length))}
                        >
                          Load {Math.min(UNIVERSITY_RESULTS_PAGE_SIZE, remainingGlobal)} more
                        </Button>
                      )}
                    </div>
                    {bestGlobalCards.length > 0 && (
                      <p className="text-[11px] text-neutral-400">
                        {bestGlobalCards.length} more global option{bestGlobalCards.length === 1 ? '' : 's'} in Best Matches above.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3">
              <p className="text-xs text-neutral-500">
                Loaded {universityCards.length} unique live record{universityCards.length === 1 ? '' : 's'}
                {university.total > universityCards.length && ` of ${university.total} reported`}
                {university.pagesLoaded > 0 && ` · ${university.pagesLoaded} page${university.pagesLoaded === 1 ? '' : 's'} fetched`}
                {university.updatedAt && ` · updated ${new Date(university.updatedAt).toLocaleString()}`}
              </p>
              <div className="flex items-center gap-2">
                {university.loading && <span className="text-xs text-neutral-400">Refreshing catalogue…</span>}
                {compareIds.length > 0 && (
                  <Button
                    onClick={() => {
                      if (onOpenCompare) onOpenCompare();
                      else setShowComparison(true);
                    }}
                    disabled={compareIds.length < 2}
                    className="gap-1.5"
                  >
                    Compare selected ({compareIds.length})
                  </Button>
                )}
              </div>
            </div>
            {compareIds.length > 0 && (
              <p className="flex items-center gap-2 text-[11px] text-neutral-400">
                <span>{compareIds.length} of 3 selected for comparison.</span>
                <button type="button" onClick={onClearCompare} className="font-medium text-neutral-500 underline hover:text-indigo-600">
                  Clear selection
                </button>
              </p>
            )}
            </>
            ) : (
            <>
            {/* Free view: three full live matches, then the promotional fourth card. */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-neutral-800">Your first three matches</h3>
                  <p className="text-[11px] text-neutral-500">
                    Three live {university.source || 'MeetUniversity'} matches for {profile.level || 'your level'} ·{' '}
                    {profile.course || 'your course'}. The rest of the catalogue unlocks with the ₹9 Stage 1 offer.
                  </p>
                </div>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                  Showing {freeMatchCards.length} of {universityCards.length} loaded
                </span>
              </div>
              {renderUniversityCards(
                freeMatchCards,
                <StageOneMoreMatchesCard onUnlock={onRequestUnlock} />,
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3">
                <p className="text-xs text-neutral-500">
                  Loaded {universityCards.length} live record{universityCards.length === 1 ? '' : 's'}
                  {university.total > universityCards.length && ` of ${university.total} reported`}
                  {university.pagesLoaded > 0 && ` · ${university.pagesLoaded} page${university.pagesLoaded === 1 ? '' : 's'} fetched`}
                </p>
                {university.loading && <span className="text-xs text-neutral-400">Refreshing catalogue…</span>}
              </div>
              {compareIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    onClick={() => {
                      if (onOpenCompare) onOpenCompare();
                      else setShowComparison(true);
                    }}
                    disabled={compareIds.length < 2}
                    className="gap-1.5"
                  >
                    Compare selected ({compareIds.length})
                  </Button>
                  <button type="button" onClick={onClearCompare} className="text-[11px] font-medium text-neutral-500 underline hover:text-indigo-600">
                    Clear selection
                  </button>
                </div>
              )}
            </div>
            </>
            )}
          </>
        )}
      </section>

      {afterUniversities}

      {/* Scholarship recommendations — always free, never behind the unlock */}
      <section aria-labelledby="scholarship-recommendations-heading" className="space-y-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="scholarship-recommendations-heading" className="flex items-center gap-2 text-lg font-semibold text-neutral-800">
              <Sparkles className="size-5 text-indigo-600" /> Scholarship recommendations
            </h2>
            <p className="text-xs text-neutral-500">
              Awards are ranked against your destination, level, academic profile, field and deadline. Scholarships are excluded only for a definitive destination or level mismatch, or a passed deadline; preferred countries affect ranking, not inclusion.
              {profile.needsScholarship ? '' : ' You marked that you are self-funded, so these are optional.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowNearMisses(false);
              void performScholarshipLoad(true, setScholarshipView);
            }}
            className="inline-flex items-center gap-1.5 self-start text-xs font-medium text-neutral-500 hover:text-indigo-600"
          >
            <RefreshCw className="size-3.5" /> Refresh
          </button>
        </div>

        {scholarshipView.loading ? (
          <div className="space-y-2">
            <p role="status" className="flex items-center gap-2 text-xs font-medium text-indigo-700">
              <RefreshCw className="size-3.5 animate-spin" /> Loading live scholarship recommendations from the Scholarship Engine…
            </p>
            <div className="grid gap-3 md:grid-cols-2" aria-hidden="true">
            {[0, 1].map((index) => (
              <div key={index} className="animate-pulse rounded-2xl border border-neutral-200 bg-white p-4">
                <div className="h-4 w-1/2 rounded bg-neutral-100" />
                <div className="mt-3 h-3 w-3/4 rounded bg-neutral-100" />
                <div className="mt-3 h-3 w-full rounded bg-neutral-100" />
                <div className="mt-4 h-9 w-40 rounded-full bg-neutral-100" />
              </div>
              ))}
            </div>
          </div>
        ) : scholarshipResult.error ? (
          <div role="alert" className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 sm:flex-row sm:items-center">
            <AlertTriangle className="size-5 shrink-0" />
            <span className="flex-1">{scholarshipResult.error}</span>
            <button
              type="button"
              onClick={() => void performScholarshipLoad(true, setScholarshipView)}
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 sm:self-auto"
            >
              <RefreshCw className="size-3.5" /> Retry
            </button>
          </div>
        ) : (
          <>
            {scholarshipResult.notice && (
              <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>{scholarshipResult.notice}</span>
              </div>
            )}
            {scholarshipList.length === 0 ? (
              <EmptyState
                icon={<Sparkles className="size-8" />}
                title={liveScholarships.length === 0 ? 'No live scholarships returned' : 'No scholarships matched yet'}
                description={
                  liveScholarships.length === 0
                    ? 'The scholarship API returned no live awards in this catalogue. Refresh to fetch the latest records, or check the Scholarship Engine connection on the API host.'
                    : `${liveScholarships.length} live award${liveScholarships.length === 1 ? '' : 's'} were returned, but none match this destination, study level and open deadline. Refresh the catalogue or show the other live awards below.`
                }
                action={(
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={() => void performScholarshipLoad(true, setScholarshipView)}>
                      Retry scholarships
                    </Button>
                    {nearMissCards.length > 0 && (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setShowNearMisses(true);
                          setVisibleScholarships(SCHOLARSHIP_RESULTS_PAGE_SIZE);
                        }}
                      >
                        Show other live awards ({nearMissCards.length})
                      </Button>
                    )}
                  </div>
                )}
              />
            ) : (
              <>
                {showNearMisses && (
                  <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <span className="flex-1">
                      These live awards did not match your stated destination or study level exactly. Check each
                      eligibility entry before applying.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNearMisses(false);
                        setVisibleScholarships(SCHOLARSHIP_RESULTS_PAGE_SIZE);
                      }}
                      className="font-semibold underline"
                    >
                      Show matched awards
                    </button>
                  </div>
                )}
                <div className="grid gap-3 md:grid-cols-2">
                  {shownScholarships.map((model) => (
                    <ScholarshipCard key={`${model.scholarship.id}-${model.scholarship.name}`} model={model} />
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-neutral-500">
                    Showing {shownScholarships.length} of {scholarshipList.length} {showNearMisses ? 'other live' : 'matched'} scholarship
                    {scholarshipList.length === 1 ? '' : 's'}
                  </p>
                  {remainingScholarships > 0 && (
                    <Button
                      variant="secondary"
                      onClick={() => setVisibleScholarships((current) => Math.min(current + SCHOLARSHIP_RESULTS_PAGE_SIZE, scholarshipList.length))}
                    >
                      Load {Math.min(SCHOLARSHIP_RESULTS_PAGE_SIZE, remainingScholarships)} more
                    </Button>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </section>

      {/* Save / next step */}
      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-neutral-800">
            {mode === 'guest' ? 'Keep this plan' : 'Continue your admission journey'}
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500">
            {mode === 'guest'
              ? 'Create a free account to save your universities, compare them later and keep these recommendations.'
              : `${saved.size} saved universit${saved.size === 1 ? 'y' : 'ies'} · ${compareIds.length} selected for comparison.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {mode === 'guest' && onStartSignup && (
            <Button onClick={onStartSignup} className="gap-1.5">
              Create my free account <ArrowRight className="size-4" />
            </Button>
          )}
          {mode === 'account' && onOpenColleges && (
            <Button variant="secondary" onClick={onOpenColleges}>
              My saved colleges
            </Button>
          )}
          {mode === 'account' && onOpenScholarships && (
            <Button variant="secondary" onClick={onOpenScholarships}>
              Scholarship tracker
            </Button>
          )}
        </div>
      </Card>

      <p className="text-[11px] leading-relaxed text-neutral-400">
        {PROVIDER_DATA_NOTE} Awards are not an eligibility decision — always confirm details with{' '}
        {role === 'parent' ? 'your student’s chosen' : 'your chosen'} institution before applying.
      </p>
    </div>
  );
}
