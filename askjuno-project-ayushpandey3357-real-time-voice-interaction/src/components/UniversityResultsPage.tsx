// ============================================================================
// ASK JUNO — questionnaire conclusion: university results page
// ============================================================================
// The final page of the multi-page questionnaire. It shows a read-only summary
// of the student's answers and a paginated table of live MeetUniversity
// records. All filters, sorting and pagination run through the existing
// server-side MeetUniversity proxy; the browser never receives a full
// university catalogue and never falls back to sample records.
// ============================================================================
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  GitCompare,
  GraduationCap,
  Heart,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import { Badge, Button, Card, EmptyState, LoadingState } from './ui';
import { CollegeDetails } from './CollegeDetails';
import { api } from '../lib/api';
import { displayUniversityName } from '../data';
import { convertToINR, loadLiveFxRates } from '../lib/fx';
import { courseMatchesField, courseMatchesLevel, courseMatchesSpecialization, scoreCollege } from '../lib/recommender';
import { INFORMATION_UNAVAILABLE } from '../lib/countryRecommendation';
import { hasUniversityRankingPriority } from '../lib/universityRanking';
import {
  buildQuestionnaireSummary,
  normalizeCountryLookupItems,
  type QuestionnairePageId,
} from '../lib/questionnaire';
import type {
  College,
  CollegeCourse,
  PortalUniversityResultsResponse,
  Recommendation,
  StudentProfile,
} from '../types';
import type { AudienceRole } from '../lib/roles';

const NOT_AVAILABLE = 'Not available';

const SUMMARY_EDIT_PAGE: Record<string, QuestionnairePageId> = {
  Student: 'student',
  'Study plans': 'studies',
  Academics: 'academic',
  'Budget and funding': 'budget',
  Preferences: 'preferences',
};

// Only claim eligibility when published API criteria were actually checked.
// Incomplete criteria stay in an explicit unavailable state.
function eligibilityLabel(rec: Recommendation): string {
  switch (rec.eligibilityStatus) {
    case 'eligible':
      return 'Meets published API criteria';
    case 'potentially_eligible':
      return 'Insufficient published criteria';
    case 'does_not_meet_published_requirements':
      return 'Does not meet published criteria';
    case 'not_eligible':
      return 'Does not match this pathway';
    default:
      return 'Not available';
  }
}

function eligibilityTone(rec: Recommendation): 'neutral' | 'emerald' | 'amber' {
  if (rec.eligibilityStatus === 'eligible') return 'emerald';
  if (rec.eligibilityStatus === 'does_not_meet_published_requirements' || rec.eligibilityStatus === 'not_eligible') return 'amber';
  return 'neutral';
}

function pickPrimaryCourse(college: College, profile: StudentProfile, programmeFilter: string): CollegeCourse | null {
  const details = Array.isArray(college.courseDetails) ? college.courseDetails : [];
  if (details.length === 0) return null;
  const filter = programmeFilter.trim().toLowerCase();
  const withFilter = filter
    ? details.filter((course) => `${course.name || ''} ${course.subject || ''}`.toLowerCase().includes(filter))
    : details;
  if (filter && withFilter.length === 0) return null;
  const pool = filter ? withFilter : details;
  const levelPool = profile.level
    ? pool.filter((course) => courseMatchesLevel(course, profile.level))
    : pool;
  const fieldPool = profile.course && profile.course !== 'Other'
    ? levelPool.filter((course) => courseMatchesField(course, profile))
    : levelPool;
  if (fieldPool.length === 0) return null;
  return fieldPool.find((course) => courseMatchesSpecialization(course, profile)) || fieldPool[0] || null;
}

function formatListedTuition(college: College, course: CollegeCourse | null, fxRates: Record<string, number> | null): { listed: string; inr: string } {
  const hasDetails = Array.isArray(college.courseDetails) && college.courseDetails.length > 0;
  const fee = Number(course ? course.fee : (hasDetails ? null : college.annualFees));
  const currency = String((course ? course.currency : (hasDetails ? '' : college.currency)) || '').trim().toUpperCase();
  if (!Number.isFinite(fee) || fee <= 0 || !/^[A-Z]{3}$/.test(currency)) {
    return { listed: NOT_AVAILABLE, inr: '' };
  }
  const listed = `${currency} ${fee.toLocaleString('en-IN')}`;
  const inrValue = convertToINR(fee, currency, fxRates);
  const inr = inrValue != null && currency !== 'INR'
    ? `≈ ₹${Math.round(inrValue).toLocaleString('en-IN')}`
    : '';
  return { listed, inr };
}

function pageNumbers(current: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const keep = new Set<number>([1, total, current - 1, current, current + 1]);
  const sorted = [...keep].filter((page) => page >= 1 && page <= total).sort((a, b) => a - b);
  const result: (number | '…')[] = [];
  for (const page of sorted) {
    const previous = result[result.length - 1];
    if (typeof previous === 'number' && page - previous > 1) result.push('…');
    result.push(page);
  }
  return result;
}

export function UniversityResultsPage({
  profile,
  role,
  onEditAnswers,
  onStartSignup,
  existingAccount = false,
  saved,
  onToggleSave,
  compareIds,
  compareColleges,
  onToggleCompare,
  onClearCompare,
}: {
  profile: StudentProfile;
  role: AudienceRole;
  onEditAnswers: (page: QuestionnairePageId) => void;
  onStartSignup: () => void;
  existingAccount?: boolean;
  saved: Set<string>;
  onToggleSave: (id: string) => void;
  compareIds: string[];
  compareColleges: Record<string, College>;
  onToggleCompare: (college: College) => void;
  onClearCompare: () => void;
}) {
  // A saved "Better university rankings" priority is the default order. The
  // student can still choose name or tuition explicitly; clearing filters
  // returns to the saved priority's order.
  const rankingPriority = hasUniversityRankingPriority(profile);
  const defaultSort = rankingPriority ? 'ranking_asc' : 'name';
  const [filters, setFilters] = useState({
    country: '',
    programme: '',
    tuitionMin: '',
    tuitionMax: '',
    sort: defaultSort,
  });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [reloadTick, setReloadTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<PortalUniversityResultsResponse | null>(null);
  const [fxRates, setFxRates] = useState<Record<string, number> | null>(null);
  const [fxNote, setFxNote] = useState('');
  const [countries, setCountries] = useState<string[]>([]);
  const [countryStatus, setCountryStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [countryReload, setCountryReload] = useState(0);
  const [detailsCollege, setDetailsCollege] = useState<College | null>(null);
  const [expandedCollegeId, setExpandedCollegeId] = useState<string | null>(null);

  const summary = useMemo(() => buildQuestionnaireSummary(profile, role), [profile, role]);

  // Live FX for INR estimates, tuition filtering and tuition sorting.
  useEffect(() => {
    let active = true;
    void loadLiveFxRates().then((fx) => {
      if (!active) return;
      if (fx?.available) {
        setFxRates(fx.rates);
        setFxNote('');
      } else {
        setFxRates(null);
        setFxNote('Live exchange rates are unavailable. Tuition filters and tuition sorting are disabled until rates load.');
      }
    });
    return () => { active = false; };
  }, []);

  const refreshFx = async () => {
    setFxNote('');
    const fx = await loadLiveFxRates();
    if (fx?.available) setFxRates(fx.rates);
    else {
      setFxRates(null);
      setFxNote('Live exchange rates are unavailable. Tuition filters and tuition sorting are disabled until rates load.');
    }
  };

  // Country filter options come from the MeetUniversity country lookup.
  useEffect(() => {
    let cancelled = false;
    setCountryStatus('loading');
    api.portal.lookup('countries')
      .then((res) => {
        if (cancelled) return;
        const list = normalizeCountryLookupItems(Array.isArray(res?.items) ? res.items : []);
        if (res?.enabled === false || res?.available === false || list.length === 0) {
          setCountries([]);
          setCountryStatus('unavailable');
          return;
        }
        setCountries(list);
        setCountryStatus('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setCountries([]);
        setCountryStatus('unavailable');
      });
    return () => { cancelled = true; };
  }, [countryReload]);

  const countryOptions = useMemo(() => {
    if (profile.destination === 'India') return ['India'];
    if (profile.destination === 'Abroad') return countries.filter((name) => name.toLowerCase() !== 'india');
    return countries;
  }, [countries, profile.destination]);

  const setFilter = (key: keyof typeof filters, value: string) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  };

  // Fetch one server-side page. Filters and page state are preserved while a
  // new page loads; a failed request shows an error + Retry and no fake rows.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const timer = setTimeout(async () => {
      const rawMin = Number(filters.tuitionMin);
      const rawMax = Number(filters.tuitionMax);
      let tuitionMin = Number.isFinite(rawMin) && rawMin > 0 ? rawMin : undefined;
      let tuitionMax = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : undefined;
      if (tuitionMin != null && tuitionMax != null && tuitionMin > tuitionMax) {
        [tuitionMin, tuitionMax] = [tuitionMax, tuitionMin];
      }
      try {
        const res = await api.portal.universityResults({
          destination: profile.destination || '',
          location: profile.location || 'Open to suggestions',
          level: profile.level || '',
          course: profile.course || '',
          specialization: profile.specialization || '',
          country: filters.country,
          programme: filters.programme,
          tuitionMin,
          tuitionMax,
          sort: filters.sort,
          page,
          pageSize,
          // Discovery is always global. The preferred-country selection ranks
          // and labels results elsewhere; it must not hide another country from
          // this table. An explicit country filter narrows the global set after
          // the proxy has read it.
          scope: 'global',
        });
        if (cancelled) return;
        if (!res || res.success === false || res.enabled === false || res.available === false || !Array.isArray(res.items)) {
          setData(null);
          setError(res?.error || 'Live university results are unavailable right now. Retry to load MeetUniversity data.');
          return;
        }
        setData(res);
      } catch (err) {
        if (cancelled) return;
        setData(null);
        setError(err instanceof Error && err.message ? err.message : 'Live university results are unavailable right now. Retry to load MeetUniversity data.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    profile.destination,
    profile.location,
    profile.level,
    profile.course,
    profile.specialization,
    filters.country,
    filters.programme,
    filters.tuitionMin,
    filters.tuitionMax,
    filters.sort,
    page,
    pageSize,
    reloadTick,
  ]);

  const rows = useMemo(() => {
    const items = Array.isArray(data?.items) ? data!.items : [];
    return items.map((college) => {
      const rec = scoreCollege(college, profile, fxRates);
      const course = pickPrimaryCourse(college, profile, filters.programme);
      return { college, rec, course };
    });
  }, [data, profile, fxRates, filters.programme]);

  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 0;
  const currentPage = data?.page ?? page;
  const startRecord = total > 0 ? (currentPage - 1) * (data?.pageSize ?? pageSize) + 1 : 0;
  const endRecord = total > 0 ? Math.min(total, currentPage * (data?.pageSize ?? pageSize)) : 0;
  const dataset = data?.dataset;
  const compared = compareIds
    .map((id) => compareColleges[id])
    .filter((college): college is College => Boolean(college));

  const clearFilters = () => {
    setFilters({ country: '', programme: '', tuitionMin: '', tuitionMax: '', sort: defaultSort });
    setPage(1);
  };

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

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Conclusion header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">Your admission plan</p>
          <h1 className="mt-1 font-serif text-3xl leading-tight text-neutral-900 sm:text-4xl">
            Your university results
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-neutral-600">
            This is the end of your questionnaire. Review your answers and explore live MeetUniversity records. Use
            the filters to look at countries, programmes and tuition. Missing API fields are marked {NOT_AVAILABLE}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => onEditAnswers('preferences')} className="gap-1.5">
            <ArrowLeft className="size-4" /> Change answers
          </Button>
          {!existingAccount && (
            <Button onClick={onStartSignup} className="gap-1.5">
              Create my account <ArrowRight className="size-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Preferences summary */}
      <section aria-labelledby="summary-heading" className="space-y-3">
        <h2 id="summary-heading" className="text-sm font-semibold text-neutral-700">Your preferences</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {summary.map((section) => (
            <Card key={section.title} className="p-4">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-neutral-800">{section.title}</h3>
                <button
                  type="button"
                  onClick={() => onEditAnswers(SUMMARY_EDIT_PAGE[section.title] || 'student')}
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  Edit
                </button>
              </div>
              <dl className="mt-2 space-y-1.5 text-xs">
                {section.rows.map((row) => (
                  <div key={row.label} className="flex gap-2">
                    <dt className="w-28 shrink-0 text-neutral-400">{row.label}</dt>
                    <dd className="min-w-0 flex-1 font-medium text-neutral-700">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          ))}
        </div>
      </section>

      {/* Discovery table + controls */}
      <section aria-labelledby="discovery-heading" className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="discovery-heading" className="text-lg font-semibold text-neutral-800">University discovery</h2>
            <p className="text-xs text-neutral-500">
              Live records from MeetUniversity for {profile.level || 'your selected level'} · {profile.course || 'your selected course'}
              {' '}· {filters.country ? `filtered to ${filters.country}` : 'all supported countries'}
            </p>
          </div>
          {data && !loading && !error && (
            <p className="text-xs text-neutral-500" aria-live="polite">
              {total > 0
                ? `Showing ${startRecord}–${endRecord} of ${total} matched live record${total === 1 ? '' : 's'}`
                : 'No matching records'}
            </p>
          )}
        </div>

        <Card className="p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="text-xs font-medium text-neutral-600">
              Country
              <select
                value={filters.country}
                onChange={(event) => setFilter('country', event.target.value)}
                className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-normal text-neutral-800"
                disabled={countryStatus === 'loading'}
              >
                <option value="">All countries</option>
                {countryOptions.map((country) => (
                  <option key={country} value={country}>{country}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-neutral-600">
              Programme
              <input
                type="search"
                value={filters.programme}
                onChange={(event) => setFilter('programme', event.target.value)}
                placeholder="e.g. Computer Science"
                className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-normal text-neutral-800"
              />
            </label>
            <label className="text-xs font-medium text-neutral-600">
              Tuition min (INR)
              <input
                type="number"
                min="0"
                inputMode="numeric"
                value={filters.tuitionMin}
                onChange={(event) => setFilter('tuitionMin', event.target.value)}
                disabled={!fxRates}
                placeholder="No minimum"
                className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-normal text-neutral-800 disabled:bg-neutral-100"
              />
            </label>
            <label className="text-xs font-medium text-neutral-600">
              Tuition max (INR)
              <input
                type="number"
                min="0"
                inputMode="numeric"
                value={filters.tuitionMax}
                onChange={(event) => setFilter('tuitionMax', event.target.value)}
                disabled={!fxRates}
                placeholder="No maximum"
                className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-normal text-neutral-800 disabled:bg-neutral-100"
              />
            </label>
            <label className="text-xs font-medium text-neutral-600">
              Sort by
              <select
                value={filters.sort}
                onChange={(event) => setFilter('sort', event.target.value)}
                className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-normal text-neutral-800"
              >
                <option value="ranking_asc">University ranking (best first)</option>
                <option value="name">University name (A–Z)</option>
                <option value="tuition_asc" disabled={!fxRates}>Tuition: low to high</option>
                <option value="tuition_desc" disabled={!fxRates}>Tuition: high to low</option>
              </select>
            </label>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
            <div className="flex flex-wrap items-center gap-2">
              {fxNote && (
                <span className="flex items-center gap-1 text-amber-700">
                  <AlertTriangle className="size-3.5" /> {fxNote}
                  <button type="button" onClick={() => void refreshFx()} className="font-semibold underline">Retry rates</button>
                </span>
              )}
              {countryStatus === 'unavailable' && (
                <span className="flex items-center gap-1 text-amber-700">
                  <AlertTriangle className="size-3.5" /> Country filter list is unavailable.
                  <button type="button" onClick={() => setCountryReload((n) => n + 1)} className="font-semibold underline">Retry</button>
                </span>
              )}
              {!fxNote && fxRates && <span>Tuition filters use live INR exchange rates.</span>}
              {filters.sort === 'ranking_asc' && (
                <span>Ordered by the live published university ranking; universities without a usable ranking appear last.</span>
              )}
              {!loading && !error && countryStatus === 'ready' && !fxNote && (
                <span>Country, programme and tuition filters apply to live MeetUniversity records.</span>
              )}
            </div>
            {(filters.country || filters.programme || filters.tuitionMin || filters.tuitionMax || filters.sort !== defaultSort) && (
              <button type="button" onClick={clearFilters} className="font-medium text-indigo-600 hover:underline">
                Clear filters
              </button>
            )}
          </div>
        </Card>

        {/* Loading, error, empty states */}
        {loading && !data && <LoadingState label="Loading live university records from MeetUniversity…" />}

        {error && !loading && (
          <Card className="border-rose-200 bg-rose-50/40">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                <div>
                  <h3 className="text-sm font-semibold text-rose-800">University results could not load</h3>
                  <p className="mt-1 text-sm text-rose-700">{error}</p>
                  <p className="mt-1 text-xs text-rose-600">No sample or cached fallback records are shown.</p>
                </div>
              </div>
              <Button variant="secondary" onClick={() => setReloadTick((n) => n + 1)} className="gap-1.5">
                <RefreshCw className="size-3.5" /> Retry
              </Button>
            </div>
          </Card>
        )}

        {!loading && !error && data && total === 0 && (
          <EmptyState
            icon={<GraduationCap className="size-10" />}
            title="No universities match these filters"
            description="MeetUniversity returned no matching live records for your answers and filters. Change a filter or edit your answers. No fallback university list is used."
            action={(
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>
                <Button variant="secondary" onClick={() => onEditAnswers('studies')}>Change study preferences</Button>
                <Button onClick={() => setReloadTick((n) => n + 1)} className="gap-1.5">
                  <RefreshCw className="size-3.5" /> Retry
                </Button>
              </div>
            )}
          />
        )}

        {data && !error && total > 0 && (
          <>
            {loading && (
              <div role="status" className="flex items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs text-indigo-700">
                <span className="size-3.5 animate-spin rounded-full border-2 border-indigo-300 border-t-indigo-600" />
                Loading page {page}…
              </div>
            )}

            {dataset && (
              <div className="rounded-xl border border-neutral-200 bg-white px-4 py-2 text-[11px] leading-relaxed text-neutral-500">
                Source: {dataset.source || 'MeetUniversity'} · Data updated {data.updatedAt ? new Date(data.updatedAt).toLocaleString() : NOT_AVAILABLE}
                {' '}· Live unique course records read: {dataset.fetchedCourses}.
                {(dataset.providerTotal ?? dataset.upstreamTotal) != null
                  ? ` MeetUniversity reports ${dataset.providerTotal ?? dataset.upstreamTotal} course records across its catalogue.`
                  : ' MeetUniversity did not report a catalogue total.'}
                {dataset.complete === false
                  ? ' This query was not fully read (page cap or provider page failures), so matched totals may be incomplete.'
                  : ' The complete matching result set from the API pages was used for this table.'}
              </div>
            )}

            <div className="overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-sm" aria-busy={loading}>
              <table className="w-full min-w-[980px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-neutral-200 bg-neutral-50/70 text-xs uppercase tracking-wide text-neutral-500">
                    <th scope="col" className="p-3 font-medium">University</th>
                    <th scope="col" className="p-3 font-medium">Country</th>
                    <th scope="col" className="p-3 font-medium">Programme</th>
                    <th scope="col" className="p-3 font-medium">Tuition (listed)</th>
                    <th scope="col" className="p-3 font-medium">Duration</th>
                    <th scope="col" className="p-3 font-medium">Ranking</th>
                    <th scope="col" className="p-3 font-medium">Admission requirements</th>
                    <th scope="col" className="p-3 font-medium">Eligibility</th>
                    <th scope="col" className="p-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className={loading ? 'opacity-60' : ''}>
                  {rows.map(({ college, rec, course }) => {
                    const isSaved = saved.has(college.id);
                    const isComparing = compareIds.includes(college.id);
                    const isExpanded = expandedCollegeId === college.id;
                    const tuition = formatListedTuition(college, course, fxRates);
                    const duration = course?.duration || college.programmeDuration || NOT_AVAILABLE;
                    const admission = course?.admissionRequirements || NOT_AVAILABLE;
                    return (
                      <FragmentRow
                        key={college.id}
                        college={college}
                        rec={rec}
                        course={course}
                        tuition={tuition}
                        duration={duration}
                        admission={admission}
                        isSaved={isSaved}
                        isComparing={isComparing}
                        isExpanded={isExpanded}
                        onToggleSave={() => onToggleSave(college.id)}
                        onToggleCompare={() => onToggleCompare(college)}
                        onViewDetails={() => setDetailsCollege(college)}
                        onToggleProgrammes={() => setExpandedCollegeId(isExpanded ? null : college.id)}
                      />
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-600">
                <label className="flex items-center gap-2">
                  Rows per page
                  <select
                    value={pageSize}
                    onChange={(event) => {
                      setPageSize([20, 50].includes(Number(event.target.value)) ? Number(event.target.value) : 10);
                      setPage(1);
                    }}
                    className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm"
                    disabled={loading}
                  >
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                  </select>
                </label>
                <span aria-live="polite">
                  Page {currentPage} of {Math.max(1, totalPages)} · {total} total record{total === 1 ? '' : 's'}
                </span>
              </div>
              <nav aria-label="University results pages" className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPage(Math.max(1, currentPage - 1))}
                  disabled={loading || currentPage <= 1}
                  className="inline-flex items-center gap-1 rounded-full border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:border-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft className="size-3.5" /> Previous
                </button>
                {pageNumbers(currentPage, Math.max(1, totalPages)).map((item, index) =>
                  item === '…' ? (
                    <span key={`gap-${index}`} className="px-1 text-xs text-neutral-400">…</span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setPage(item)}
                      disabled={loading}
                      aria-current={item === currentPage ? 'page' : undefined}
                      className={`min-w-8 rounded-full border px-2.5 py-1.5 text-xs font-medium ${
                        item === currentPage
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-neutral-300 text-neutral-700 hover:border-indigo-400'
                      } disabled:opacity-50`}
                    >
                      {item}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  onClick={() => setPage(Math.min(Math.max(1, totalPages), currentPage + 1))}
                  disabled={loading || currentPage >= totalPages}
                  className="inline-flex items-center gap-1 rounded-full border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:border-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next <ChevronRight className="size-3.5" />
                </button>
              </nav>
            </div>
          </>
        )}

        {/* Compare panel */}
        {compared.length > 0 && (
          <Card className="overflow-x-auto p-0">
            <div className="flex items-center justify-between border-b border-neutral-200 p-4">
              <h3 className="text-sm font-semibold text-neutral-700">Compare universities ({compared.length}/3)</h3>
              <button type="button" onClick={onClearCompare} className="text-xs font-medium text-neutral-500 hover:text-rose-600">
                Clear
              </button>
            </div>
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50/70">
                  <th className="p-3 font-medium text-neutral-500">Field</th>
                  {compared.map((college) => (
                    <th key={college.id} className="p-3 font-semibold text-neutral-800">{displayUniversityName(college)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[
                  ['Country', (college: College) => college.country || NOT_AVAILABLE],
                  ['Programme', (college: College) => pickPrimaryCourse(college, profile, '')?.name || college.courses.join(', ') || NOT_AVAILABLE],
                  ['Tuition (listed)', (college: College) => {
                    const course = pickPrimaryCourse(college, profile, '');
                    const value = formatListedTuition(college, course, fxRates);
                    return value.inr ? `${value.listed} (${value.inr})` : value.listed;
                  }],
                  ['Duration', (college: College) => pickPrimaryCourse(college, profile, '')?.duration || college.programmeDuration || NOT_AVAILABLE],
                  ['Ranking', (college: College) => college.ranking || NOT_AVAILABLE],
                  ['Admission requirements', (college: College) => pickPrimaryCourse(college, profile, '')?.admissionRequirements || NOT_AVAILABLE],
                  ['Eligibility', (college: College) => eligibilityLabel(scoreCollege(college, profile, fxRates))],
                ].map(([label, getter]) => (
                  <tr key={label as string} className="border-b border-neutral-100 last:border-0">
                    <td className="p-3 font-medium text-neutral-500">{label as string}</td>
                    {compared.map((college) => (
                      <td key={college.id} className="p-3 align-top text-neutral-700">
                        {(getter as (college: College) => string)(college)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </section>
    </div>
  );
}

function FragmentRow({
  college,
  rec,
  course,
  tuition,
  duration,
  admission,
  isSaved,
  isComparing,
  isExpanded,
  onToggleSave,
  onToggleCompare,
  onViewDetails,
  onToggleProgrammes,
}: {
  college: College;
  rec: Recommendation;
  course: CollegeCourse | null;
  tuition: { listed: string; inr: string };
  duration: string;
  admission: string;
  isSaved: boolean;
  isComparing: boolean;
  isExpanded: boolean;
  onToggleSave: () => void;
  onToggleCompare: () => void;
  onViewDetails: () => void;
  onToggleProgrammes: () => void;
}) {
  const details = Array.isArray(college.courseDetails) ? college.courseDetails : [];
  return (
    <>
      <tr className="border-b border-neutral-100 align-top last:border-0">
        <td className="p-3">
          <p className="font-semibold text-neutral-800">{displayUniversityName(college)}</p>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-neutral-500">
            <MapPin className="size-3" /> {college.city || NOT_AVAILABLE}
          </p>
          {college.sourceUrl && college.sourceUrl !== '#' && (
            <a
              href={college.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
            >
              Official page <ExternalLink className="size-3" />
            </a>
          )}
        </td>
        <td className="p-3 text-neutral-700">{college.country || NOT_AVAILABLE}</td>
        <td className="p-3">
          <p className="font-medium text-neutral-800">{course?.name || college.courses.join(', ') || NOT_AVAILABLE}</p>
          <p className="mt-0.5 text-xs text-neutral-500">{course?.level || college.levels.join(', ') || NOT_AVAILABLE}</p>
        </td>
        <td className="p-3">
          <p className="font-medium text-neutral-800">{tuition.listed}</p>
          {tuition.inr && <p className="mt-0.5 text-xs text-neutral-500">{tuition.inr}</p>}
        </td>
        <td className="p-3 text-neutral-700">{duration}</td>
        <td className="p-3 text-neutral-700">{college.ranking || NOT_AVAILABLE}</td>
        <td className="p-3 text-xs text-neutral-600">
          {admission === NOT_AVAILABLE ? NOT_AVAILABLE : admission}
          {admission === NOT_AVAILABLE && (
            <span className="mt-0.5 block text-[11px] text-neutral-400">{INFORMATION_UNAVAILABLE}</span>
          )}
        </td>
        <td className="p-3">
          <Badge tone={eligibilityTone(rec)}>{eligibilityLabel(rec)}</Badge>
          {rec.eligibilitySummary && (
            <p className="mt-1 text-[11px] leading-relaxed text-neutral-400">{rec.eligibilitySummary}</p>
          )}
        </td>
        <td className="p-3">
          <div className="flex flex-wrap gap-1.5">
            <ActionButton onClick={onViewDetails}>View details</ActionButton>
            <ActionButton onClick={onToggleProgrammes}>{isExpanded ? 'Hide programmes' : 'Programmes'}</ActionButton>
            <ActionButton onClick={onToggleCompare} active={isComparing}>
              <GitCompare className="size-3" /> {isComparing ? 'Comparing' : 'Compare'}
            </ActionButton>
            <ActionButton onClick={onToggleSave} active={isSaved}>
              <Heart className="size-3" /> {isSaved ? 'Saved' : 'Save'}
            </ActionButton>
          </div>
        </td>
      </tr>
      {isExpanded && (
        <tr className="border-b border-neutral-100 bg-neutral-50/50">
          <td colSpan={9} className="p-4">
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Programmes listed by {college.source || 'MeetUniversity'}
            </h4>
            {details.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 text-neutral-500">
                      <th className="py-2 pr-3 font-medium">Programme</th>
                      <th className="py-2 pr-3 font-medium">Level</th>
                      <th className="py-2 pr-3 font-medium">Duration</th>
                      <th className="py-2 pr-3 font-medium">Tuition</th>
                      <th className="py-2 pr-3 font-medium">Intakes</th>
                      <th className="py-2 pr-3 font-medium">IELTS</th>
                      <th className="py-2 font-medium">Link</th>
                    </tr>
                  </thead>
                  <tbody>
                    {details.map((item, index) => (
                      <tr key={`${item.portalCourseId || item.name}-${index}`} className="border-b border-neutral-100 last:border-0">
                        <td className="py-2 pr-3 font-medium text-neutral-800">{item.name}</td>
                        <td className="py-2 pr-3 text-neutral-600">{item.level || NOT_AVAILABLE}</td>
                        <td className="py-2 pr-3 text-neutral-600">{item.duration || NOT_AVAILABLE}</td>
                        <td className="py-2 pr-3 text-neutral-600">
                          {Number(item.fee) > 0 && item.currency ? `${item.currency} ${Number(item.fee).toLocaleString('en-IN')}` : NOT_AVAILABLE}
                        </td>
                        <td className="py-2 pr-3 text-neutral-600">{item.intakes?.length ? item.intakes.join(', ') : NOT_AVAILABLE}</td>
                        <td className="py-2 pr-3 text-neutral-600">{item.ielts || NOT_AVAILABLE}</td>
                        <td className="py-2">
                          {item.url ? (
                            <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline">
                              Course page <ExternalLink className="size-3" />
                            </a>
                          ) : (
                            <span className="text-neutral-400">{NOT_AVAILABLE}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-neutral-500">
                No individual programme rows were returned for this university. Course categories listed: {college.courses.join(', ') || NOT_AVAILABLE}.
              </p>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function ActionButton({
  children,
  onClick,
  active = false,
}: {
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
        active
          ? 'border-indigo-600 bg-indigo-600 text-white'
          : 'border-neutral-300 bg-white text-neutral-600 hover:border-indigo-400 hover:text-indigo-600'
      }`}
    >
      {children}
    </button>
  );
}
