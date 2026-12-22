// ============================================================================
// ASK JUNO — Scholarships & Loans dashboard
// ============================================================================
// Country discovery, profile-based matching, filters and tracking. Scholarship
// Engine data comes through Ask Juno's backend; no engine token reaches here.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Filter,
  Flag,
  Globe2,
  HelpCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import {
  api,
  type EngineScholarship,
  type PreferencesData,
  type ScholarshipCountry,
  type ScholarshipCountryDetail,
  type ScholarshipRecord,
  type ScholarshipTrack,
  type StudentProfileData,
} from '../lib/api';
import { LOANS } from '../data';
import { isPlaceholderUrl } from '../lib/funding';
import {
  EMPTY_MATCH_PROFILE,
  matchScholarships,
  type ScholarshipMatch,
  type ScholarshipMatchCategory,
  type ScholarshipMatchProfile,
} from '../lib/scholarshipMatching';
import {
  DEFAULT_SCHOLARSHIP_FILTERS,
  filterAndSortScholarships,
  getScholarshipFilterOptions,
  type ScholarshipFilterState,
} from '../lib/scholarshipFilters';
import { Badge, Button, Card, EmptyState, LoadingState } from './ui';
import { ScholarshipAdmin } from './ScholarshipAdmin';

const STATUSES = ['Interested', 'Applied', 'Under Review', 'Accepted', 'Rejected'];
const REPORT_REASONS = [
  'Incorrect deadline',
  'Incorrect eligibility',
  'Outdated scholarship information',
  'Broken application URL',
  'Other issue',
];

type BadgeTone = 'neutral' | 'indigo' | 'emerald' | 'amber' | 'rose';

const CATEGORY_TONES: Record<ScholarshipMatchCategory, BadgeTone> = {
  best: 'emerald',
  potential: 'indigo',
  unknown: 'amber',
  not_eligible: 'rose',
};

const CATEGORY_ORDER: ScholarshipMatchCategory[] = ['best', 'potential', 'unknown', 'not_eligible'];

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function countText(value: number | null | undefined): string {
  return value == null ? '—' : value.toLocaleString('en-IN');
}

function cardKey(item: EngineScholarship, index: number): string {
  return item.recordId || `${item.countrySlug}-${item.scholarshipName}-${index}`;
}

function amountText(item: EngineScholarship): string {
  const parts: string[] = [];
  if (item.awardValue) parts.push(item.currency ? `${item.currency} ${item.awardValue}` : item.awardValue);
  else if (item.fundingCoverage) parts.push(item.fundingCoverage);
  else if (item.currency) parts.push(`${item.currency} award`);
  if (item.fundingDuration) parts.push(item.fundingDuration);
  return parts.length > 0 ? parts.join(' · ') : 'Award value not listed by API';
}

function deadlineBadge(match: ScholarshipMatch): { tone: BadgeTone; label: string } {
  if (match.deadlineState === 'closing_soon') return { tone: 'amber', label: 'Closing soon' };
  if (match.deadlineState === 'upcoming') return { tone: 'emerald', label: 'Upcoming deadline' };
  if (match.deadlineState === 'expired') return { tone: 'rose', label: 'Deadline passed' };
  if (match.deadlineState === 'closed') return { tone: 'rose', label: 'Closed' };
  return { tone: 'neutral', label: 'Deadline not listed' };
}

function apiEligibilityBadge(match: ScholarshipMatch, item: EngineScholarship): { tone: BadgeTone; label: string } {
  if (match.apiEligibility === 'verified') return { tone: 'emerald', label: 'API: verified' };
  if (match.apiEligibility === 'not_eligible') return { tone: 'rose', label: 'API: not eligible' };
  return item.indiaEligibility
    ? { tone: 'amber', label: 'API: not verified' }
    : { tone: 'neutral', label: 'API: not provided' };
}

function profileFromApi(
  profile: StudentProfileData | null,
  preferences: PreferencesData | null,
): ScholarshipMatchProfile {
  return {
    nationality: preferences?.nationality ?? null,
    destination: preferences?.destination ?? null,
    preferredCountry: preferences?.preferredCountry ?? null,
    programmeLevel: preferences?.programmeLevel ?? null,
    preferredCourse: preferences?.preferredCourse ?? null,
    highestQualification: profile?.highestQualification ?? null,
    marks: profile?.marks ?? null,
    annualTuitionBudget: preferences?.annualTuitionBudget ?? null,
    budgetCurrency: 'INR',
    needsScholarship: preferences?.needsScholarship ?? false,
  };
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-neutral-400">{label}</dt>
      <dd className="mt-0.5 text-neutral-700">{children}</dd>
    </div>
  );
}

export function ScholarshipsScreen() {
  const [countries, setCountries] = useState<ScholarshipCountry[]>([]);
  const [countriesLoading, setCountriesLoading] = useState(true);
  const [countriesError, setCountriesError] = useState('');
  const [countrySearch, setCountrySearch] = useState('');

  const [selectedSlug, setSelectedSlug] = useState('');
  const [detail, setDetail] = useState<ScholarshipCountryDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const detailRequest = useRef(0);

  const [tracked, setTracked] = useState<(ScholarshipTrack & { scholarship: ScholarshipRecord })[]>([]);
  const [trackedLoading, setTrackedLoading] = useState(true);
  const [trackedError, setTrackedError] = useState('');
  const [statusBusyId, setStatusBusyId] = useState('');

  const [matchingProfile, setMatchingProfile] = useState<ScholarshipMatchProfile>(EMPTY_MATCH_PROFILE);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [profileNote, setProfileNote] = useState('');
  const [nationalityInput, setNationalityInput] = useState('');
  const [nationalitySaving, setNationalitySaving] = useState(false);
  const [nationalityError, setNationalityError] = useState('');

  const [filters, setFilters] = useState<ScholarshipFilterState>(DEFAULT_SCHOLARSHIP_FILTERS);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [expandedId, setExpandedId] = useState('');

  const [reportFor, setReportFor] = useState('');
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportSubmittedFor, setReportSubmittedFor] = useState('');

  const [isAdmin, setIsAdmin] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);

  const loadCountries = useCallback(async () => {
    setCountriesLoading(true);
    setCountriesError('');
    try {
      const res = await api.scholarships.countries();
      setCountries(res.countries);
    } catch (err) {
      setCountriesError(errorText(err, 'Could not load countries from the Scholarship Engine. Try again.'));
    } finally {
      setCountriesLoading(false);
    }
  }, []);

  const loadTracked = useCallback(async () => {
    setTrackedLoading(true);
    setTrackedError('');
    try {
      const res = await api.scholarships.tracked();
      setTracked(res.tracked);
    } catch (err) {
      setTrackedError(errorText(err, 'Could not load your tracked scholarships. Try again.'));
    } finally {
      setTrackedLoading(false);
    }
  }, []);

  const loadProfile = useCallback(async () => {
    try {
      const res = await api.profile.get();
      setMatchingProfile(profileFromApi(res.profile, res.preferences));
      setProfileNote('');
    } catch (err) {
      setProfileNote(errorText(err, 'Could not load your profile. Matches will show as unknown until it loads.'));
    } finally {
      setProfileLoaded(true);
    }
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      const res = await api.scholarships.status();
      setIsAdmin(Boolean(res.admin));
    } catch {
      setIsAdmin(false);
    }
  }, []);

  useEffect(() => {
    void loadCountries();
    void loadTracked();
    void loadProfile();
    void loadStatus();
  }, [loadCountries, loadTracked, loadProfile, loadStatus]);

  const openCountry = useCallback(async (slug: string) => {
    const requestId = ++detailRequest.current;
    setSelectedSlug(slug);
    setDetail(null);
    setDetailLoading(true);
    setDetailError('');
    setFilters(DEFAULT_SCHOLARSHIP_FILTERS);
    setExpandedId('');
    setReportFor('');
    setReportSubmittedFor('');
    setError('');
    setMessage('');
    try {
      const res = await api.scholarships.country(slug);
      if (requestId !== detailRequest.current) return;
      setDetail(res.country);
    } catch (err) {
      if (requestId !== detailRequest.current) return;
      setDetailError(errorText(err, 'Could not load scholarships for this country. Try again.'));
    } finally {
      if (requestId === detailRequest.current) setDetailLoading(false);
    }
  }, []);

  const closeCountry = () => {
    detailRequest.current += 1;
    setSelectedSlug('');
    setDetail(null);
    setDetailError('');
    setDetailLoading(false);
    setExpandedId('');
    setReportFor('');
    setReportSubmittedFor('');
    setError('');
    setMessage('');
  };

  const matched = useMemo(
    () => (detail ? matchScholarships(detail.scholarships, matchingProfile) : []),
    [detail, matchingProfile],
  );
  const filterOptions = useMemo(
    () => getScholarshipFilterOptions(detail?.scholarships ?? []),
    [detail],
  );
  const visible = useMemo(
    () => filterAndSortScholarships(matched, filters),
    [matched, filters],
  );
  const categoryCounts = useMemo(() => {
    const counts: Record<ScholarshipMatchCategory, number> = { best: 0, potential: 0, unknown: 0, not_eligible: 0 };
    for (const item of matched) counts[item.match.category] += 1;
    return counts;
  }, [matched]);
  const trackedRecordIds = useMemo(
    () => new Set(tracked.map((row) => row.scholarship.externalRecordId).filter((id): id is string => Boolean(id))),
    [tracked],
  );
  const visibleCountries = useMemo(() => {
    const query = countrySearch.trim().toLowerCase();
    if (!query) return countries;
    return countries.filter((country) =>
      `${country.name} ${country.code || ''} ${country.slug}`.toLowerCase().includes(query),
    );
  }, [countries, countrySearch]);

  const filtersActive = JSON.stringify(filters) !== JSON.stringify(DEFAULT_SCHOLARSHIP_FILTERS);
  const loansQuery = filters.search.trim().toLowerCase();
  const loans = LOANS.filter((loan) =>
    !isPlaceholderUrl(loan.link)
    && `${loan.name} ${loan.bank} ${loan.eligibility}`.toLowerCase().includes(loansQuery),
  );

  const track = async (item: EngineScholarship) => {
    if (!item.recordId || !selectedSlug) {
      setError('This record has no scholarship ID, so it cannot be saved.');
      return;
    }
    setBusyId(item.recordId);
    setError('');
    setMessage('');
    try {
      await api.scholarships.trackEngine({ recordId: item.recordId, countrySlug: selectedSlug });
      await loadTracked();
      setMessage(`Saved "${item.scholarshipName}". You can change its status in Your tracked scholarships.`);
    } catch (err) {
      setError(errorText(err, 'Could not save this scholarship. Try again.'));
    } finally {
      setBusyId('');
    }
  };

  const setApplicationStatus = async (id: string, applicationStatus: string) => {
    setStatusBusyId(id);
    setError('');
    setMessage('');
    try {
      await api.scholarships.updateStatus(id, applicationStatus);
      await loadTracked();
      setMessage('Application status updated.');
    } catch (err) {
      setError(errorText(err, 'Could not update the application status. Try again.'));
    } finally {
      setStatusBusyId('');
    }
  };

  const submitReport = async (item: EngineScholarship, key: string) => {
    if (!item.recordId || !selectedSlug) {
      setError('This record has no scholarship ID, so it cannot be reported.');
      return;
    }
    const details = reportDetails.trim();
    const reason = details ? `${reportReason}: ${details}` : reportReason;
    setReportBusy(true);
    setError('');
    setMessage('');
    try {
      await api.scholarships.report({ recordId: item.recordId, countrySlug: selectedSlug, reason });
      setReportSubmittedFor(key);
      setReportFor('');
      setReportDetails('');
    } catch (err) {
      setError(errorText(err, 'Could not send the report. Try again.'));
    } finally {
      setReportBusy(false);
    }
  };

  const saveNationality = async (event: FormEvent) => {
    event.preventDefault();
    const nationality = nationalityInput.trim();
    if (!nationality) {
      setNationalityError('Enter your nationality.');
      return;
    }
    setNationalitySaving(true);
    setNationalityError('');
    try {
      await api.profile.updatePreferences({ nationality });
      setMatchingProfile((current) => ({ ...current, nationality }));
      setNationalityInput('');
    } catch (err) {
      setNationalityError(errorText(err, 'Could not save nationality. Try again.'));
    } finally {
      setNationalitySaving(false);
    }
  };

  if (showAdmin && isAdmin) {
    return <ScholarshipAdmin onClose={() => setShowAdmin(false)} />;
  }

  const profileSummary = [
    { label: 'Nationality', value: matchingProfile.nationality || 'Not set' },
    {
      label: 'Destination',
      value: matchingProfile.preferredCountry || matchingProfile.destination || 'Not set',
    },
    { label: 'Programme', value: matchingProfile.programmeLevel || 'Not set' },
    { label: 'Course / field', value: matchingProfile.preferredCourse || 'Not set' },
    { label: 'Qualification', value: matchingProfile.highestQualification || 'Not set' },
    {
      label: 'Annual tuition budget',
      value: matchingProfile.annualTuitionBudget != null
        ? `${matchingProfile.budgetCurrency} ${matchingProfile.annualTuitionBudget.toLocaleString('en-IN')}`
        : 'Not set',
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-neutral-800">Scholarships & Loans</h1>
          <p className="text-sm text-neutral-500">
            Find scholarships by country, see why they match your profile, and track your applications.
          </p>
        </div>
        {isAdmin && (
          <Button variant="secondary" onClick={() => setShowAdmin(true)}>
            <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-4" /> Scholarship admin</span>
          </Button>
        )}
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <AlertTriangle className="size-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss error" className="text-amber-700 hover:text-amber-900">
            <X className="size-4" />
          </button>
        </div>
      )}
      {message && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 className="size-4 shrink-0" />
          <span className="flex-1">{message}</span>
          <button type="button" onClick={() => setMessage('')} aria-label="Dismiss message" className="text-emerald-700 hover:text-emerald-900">
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* Tracked scholarships: preserves the existing Prisma/Neon tracking flow. */}
      <Card>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-neutral-700">
            <BookmarkCheck className="size-4 text-indigo-600" /> Your tracked scholarships
          </h2>
          <Badge tone="neutral">{tracked.length} tracked</Badge>
        </div>
        {trackedError && (
          <div role="alert" className="mb-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            <AlertTriangle className="size-4 shrink-0" />
            <span className="flex-1">{trackedError}</span>
            <button type="button" onClick={() => void loadTracked()} className="font-semibold underline">Retry</button>
          </div>
        )}
        {trackedLoading && tracked.length === 0 ? (
          <LoadingState label="Loading tracked scholarships…" />
        ) : tracked.length === 0 ? (
          trackedError ? null : (
            <p className="text-sm text-neutral-500">
              No tracked scholarships yet. Choose a country below and save a scholarship to start tracking it.
            </p>
          )
        ) : (
          <div className="space-y-3">
            {tracked.map((row) => {
              const scholarship = row.scholarship;
              const hasLink = Boolean(scholarship.applicationUrl) && !isPlaceholderUrl(scholarship.applicationUrl);
              return (
                <div
                  key={row.id}
                  className="flex flex-col gap-2 rounded-xl border border-neutral-100 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-neutral-800">{scholarship.name}</div>
                    <div className="text-xs text-neutral-500">
                      {scholarship.amount} · due {scholarship.deadline}
                    </div>
                    {!hasLink && (
                      <div className="mt-1 text-xs text-amber-700">
                        This saved opportunity has no verified application link.
                      </div>
                    )}
                    {hasLink && (
                      <a
                        href={scholarship.applicationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                      >
                        Open application page <ExternalLink className="size-3" />
                      </a>
                    )}
                  </div>
                  <select
                    value={row.applicationStatus}
                    disabled={statusBusyId === row.id}
                    onChange={(e) => void setApplicationStatus(row.id, e.target.value)}
                    aria-label={`Application status for ${scholarship.name}`}
                    className="rounded-lg border border-neutral-200 px-2 py-1 text-xs outline-none focus:border-indigo-400 disabled:opacity-50"
                  >
                    {STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
                  </select>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Country selection or selected-country discovery */}
      {!selectedSlug ? (
        <Card>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-neutral-700">
                <Globe2 className="size-4 text-indigo-600" /> Choose a country
              </h2>
              <p className="mt-1 text-xs text-neutral-500">
                Select a country to see its scholarships and your profile-based matches. “—” means the API did not provide that count.
              </p>
            </div>
            <div className="flex w-full items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-2 sm:w-72">
              <Search className="size-4 shrink-0 text-neutral-400" />
              <input
                value={countrySearch}
                onChange={(e) => setCountrySearch(e.target.value)}
                placeholder="Search countries…"
                aria-label="Search countries"
                className="w-full bg-transparent text-sm outline-none"
              />
              {countrySearch && (
                <button type="button" onClick={() => setCountrySearch('')} aria-label="Clear country search" className="text-neutral-400 hover:text-neutral-600">
                  <X className="size-4" />
                </button>
              )}
            </div>
          </div>

          <div className="mt-4">
            {countriesLoading ? (
              <LoadingState label="Loading countries from the Scholarship Engine…" />
            ) : countriesError ? (
              <div role="alert" className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 sm:flex-row sm:items-center">
                <div className="flex flex-1 items-center gap-2">
                  <AlertTriangle className="size-4 shrink-0" /> {countriesError}
                </div>
                <button type="button" onClick={() => void loadCountries()} className="inline-flex items-center gap-1 self-start font-semibold underline sm:self-auto">
                  <RefreshCw className="size-3.5" /> Retry
                </button>
              </div>
            ) : countries.length === 0 ? (
              <EmptyState
                icon={<Globe2 className="size-8" />}
                title="No scholarship countries available"
                description="The Scholarship Engine returned no countries. Try again later."
              />
            ) : visibleCountries.length === 0 ? (
              <EmptyState
                icon={<Search className="size-8" />}
                title="No countries match your search"
                description="Try a different country name or code."
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {visibleCountries.map((country) => (
                  <button
                    key={country.slug}
                    type="button"
                    onClick={() => void openCountry(country.slug)}
                    aria-label={`View scholarships for ${country.name}`}
                    className="rounded-2xl border border-neutral-200 bg-white p-4 text-left transition hover:border-indigo-400 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-neutral-800">{country.name}</h3>
                        <p className="text-xs text-neutral-400">{country.slug}</p>
                      </div>
                      {country.code && <Badge tone="indigo">{country.code}</Badge>}
                    </div>
                    {country.summary && <p className="mt-2 line-clamp-2 text-xs text-neutral-500">{country.summary}</p>}
                    <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-neutral-100 pt-3 text-[11px] text-neutral-500">
                      <div>
                        <span className="block text-sm font-semibold text-neutral-800">{countText(country.totalScholarships)}</span>
                        Total scholarships
                      </div>
                      <div>
                        <span className="block text-sm font-semibold text-neutral-800">{countText(country.verifiedEligibilityCount)}</span>
                        Verified eligibility
                      </div>
                      <div>
                        <span className="block text-sm font-semibold text-neutral-800">{countText(country.openScholarshipsCount)}</span>
                        Open scholarships
                      </div>
                      <div>
                        <span className="block text-sm font-semibold text-neutral-800">{countText(country.officialSourceCount)}</span>
                        Official sources
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </Card>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={closeCountry}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-600 hover:text-indigo-600"
            >
              <ArrowLeft className="size-4" /> All countries
            </button>
            {detail && (
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-neutral-800">{detail.name}</h2>
                {detail.code && <Badge tone="indigo">{detail.code}</Badge>}
                <span className="text-xs text-neutral-500">{countText(detail.totalScholarships)} scholarships</span>
              </div>
            )}
          </div>

          {detailLoading ? (
            <Card><LoadingState label="Loading scholarships for this country…" /></Card>
          ) : detailError ? (
            <Card>
              <div role="alert" className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 sm:flex-row sm:items-center">
                <div className="flex flex-1 items-center gap-2">
                  <AlertTriangle className="size-4 shrink-0" /> {detailError}
                </div>
                <button
                  type="button"
                  onClick={() => void openCountry(selectedSlug)}
                  className="inline-flex items-center gap-1 self-start font-semibold underline sm:self-auto"
                >
                  <RefreshCw className="size-3.5" /> Retry
                </button>
              </div>
            </Card>
          ) : detail ? (
            <>
              <Card className="border-indigo-100 bg-indigo-50/30">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-neutral-800">
                  <Sparkles className="size-4 text-indigo-600" /> Personalized scholarship matching
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-neutral-600">
                  Ask Juno compares the structured scholarship fields with your profile. This is a profile-based match,
                  not an official eligibility decision. The API eligibility check for India is shown separately on each card.
                  Always confirm details on the official application page.
                </p>
                {!profileLoaded ? (
                  <p className="mt-3 text-xs text-neutral-500">Loading your profile…</p>
                ) : (
                  <>
                    <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
                      {profileSummary.map((row) => (
                        <div key={row.label} className="rounded-xl border border-indigo-100 bg-white px-3 py-2">
                          <span className="block text-[11px] font-medium uppercase tracking-wide text-neutral-400">{row.label}</span>
                          <span className="mt-0.5 block font-medium text-neutral-700">{row.value}</span>
                        </div>
                      ))}
                    </div>
                    {!matchingProfile.nationality && (
                      <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
                        <p className="text-xs text-amber-800">
                          Add your nationality to improve matching. Without it, matches stay in Eligibility Unknown. You can change it later in My Profile.
                        </p>
                        <form onSubmit={saveNationality} className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
                          <label className="min-w-0 flex-1 text-xs font-medium text-amber-900">
                            Nationality
                            <input
                              value={nationalityInput}
                              onChange={(event) => setNationalityInput(event.target.value)}
                              placeholder="For example, India"
                              className="mt-1 w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm text-neutral-800 outline-none focus:border-indigo-400"
                            />
                          </label>
                          <button
                            type="submit"
                            disabled={nationalitySaving}
                            className="rounded-full bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                          >
                            {nationalitySaving ? 'Saving…' : 'Save nationality'}
                          </button>
                        </form>
                        {nationalityError && <p role="alert" className="mt-1 text-xs text-rose-600">{nationalityError}</p>}
                      </div>
                    )}
                  </>
                )}
                {profileNote && <p className="mt-2 text-xs text-amber-700">{profileNote}</p>}
                {detail.summary && <p className="mt-3 text-xs text-neutral-600">{detail.summary}</p>}
              </Card>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {CATEGORY_ORDER.map((category) => {
                  const active = filters.eligibility === category;
                  const tone = CATEGORY_TONES[category];
                  const toneClasses: Record<BadgeTone, string> = {
                    neutral: 'border-neutral-200 bg-white text-neutral-600',
                    indigo: 'border-indigo-200 bg-indigo-50 text-indigo-700',
                    emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
                    amber: 'border-amber-200 bg-amber-50 text-amber-700',
                    rose: 'border-rose-200 bg-rose-50 text-rose-700',
                  };
                  const Icon = category === 'best' ? Sparkles
                    : category === 'potential' ? ShieldCheck
                      : category === 'unknown' ? HelpCircle
                        : ShieldAlert;
                  return (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFilters((current) => ({
                        ...current,
                        eligibility: active ? 'all' : category,
                      }))}
                      className={`rounded-2xl border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${toneClasses[tone]} ${active ? 'ring-2 ring-indigo-500' : 'hover:shadow-sm'}`}
                    >
                      <span className="flex items-center gap-1.5 text-xs font-medium">
                        <Icon className="size-3.5" /> {category === 'best' ? 'Best Matches'
                          : category === 'potential' ? 'Other Potential Matches'
                            : category === 'unknown' ? 'Eligibility Unknown'
                              : 'Not Eligible'}
                      </span>
                      <span className="mt-1 block text-2xl font-semibold">{categoryCounts[category]}</span>
                    </button>
                  );
                })}
              </div>

              <Card>
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex min-w-[220px] flex-1 items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-2">
                      <Search className="size-4 shrink-0 text-neutral-400" />
                      <input
                        value={filters.search}
                        onChange={(e) => setFilters((current) => ({ ...current, search: e.target.value }))}
                        placeholder="Search scholarships by name, provider or field…"
                        aria-label="Search scholarships"
                        className="w-full bg-transparent text-sm outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-1.5 rounded-lg border border-neutral-200 px-2.5 py-2">
                      <Filter className="size-4 shrink-0 text-neutral-400" />
                      <select
                        value={filters.studyLevel}
                        onChange={(e) => setFilters((current) => ({ ...current, studyLevel: e.target.value }))}
                        aria-label="Filter by study level"
                        className="bg-transparent text-sm outline-none"
                      >
                        <option value="">All study levels</option>
                        {filterOptions.studyLevels.map((level) => <option key={level} value={level}>{level}</option>)}
                      </select>
                    </div>
                    <select
                      value={filters.studyField}
                      onChange={(e) => setFilters((current) => ({ ...current, studyField: e.target.value }))}
                      aria-label="Filter by study field"
                      className="rounded-lg border border-neutral-200 px-2.5 py-2 text-sm outline-none focus:border-indigo-400"
                    >
                      <option value="">All study fields</option>
                      {filterOptions.studyFields.map((field) => <option key={field} value={field}>{field}</option>)}
                    </select>
                    <select
                      value={filters.eligibility}
                      onChange={(e) => setFilters((current) => ({
                        ...current,
                        eligibility: e.target.value as ScholarshipFilterState['eligibility'],
                      }))}
                      aria-label="Filter by eligibility match"
                      className="rounded-lg border border-neutral-200 px-2.5 py-2 text-sm outline-none focus:border-indigo-400"
                    >
                      <option value="all">All match categories</option>
                      <option value="best">Best Matches</option>
                      <option value="potential">Other Potential Matches</option>
                      <option value="unknown">Eligibility Unknown</option>
                      <option value="not_eligible">Not Eligible</option>
                      <option value="api_verified">API verified only</option>
                    </select>
                    <select
                      value={filters.status}
                      onChange={(e) => setFilters((current) => ({ ...current, status: e.target.value }))}
                      aria-label="Filter by application status"
                      className="rounded-lg border border-neutral-200 px-2.5 py-2 text-sm outline-none focus:border-indigo-400"
                    >
                      <option value="">All application statuses</option>
                      {filterOptions.statuses.map((status) => <option key={status} value={status}>{status}</option>)}
                    </select>
                    <select
                      value={filters.sort}
                      onChange={(e) => setFilters((current) => ({
                        ...current,
                        sort: e.target.value as ScholarshipFilterState['sort'],
                      }))}
                      aria-label="Sort scholarships"
                      className="rounded-lg border border-neutral-200 px-2.5 py-2 text-sm outline-none focus:border-indigo-400"
                    >
                      <option value="deadline">Sort: upcoming deadlines</option>
                      <option value="amount">Sort: funding amount</option>
                      <option value="verified">Sort: verified eligibility</option>
                    </select>
                    {filtersActive && (
                      <button
                        type="button"
                        onClick={() => setFilters(DEFAULT_SCHOLARSHIP_FILTERS)}
                        className="rounded-full border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600"
                      >
                        Clear filters
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-neutral-500">
                    Showing {visible.length} of {matched.length} scholarships in {detail.name}. Filters use only fields returned by the API.
                  </p>
                </div>
              </Card>

              {matched.length === 0 ? (
                <EmptyState
                  icon={<Globe2 className="size-8" />}
                  title="No scholarships listed for this country"
                  description="The Scholarship Engine returned no scholarship records for this country."
                />
              ) : visible.length === 0 ? (
                <EmptyState
                  icon={<Filter className="size-8" />}
                  title="No scholarships match these filters"
                  description="Clear filters or try a different search word."
                  action={
                    <Button variant="secondary" onClick={() => setFilters(DEFAULT_SCHOLARSHIP_FILTERS)}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                  {visible.map((entry, index) => {
                    const { scholarship: item, match } = entry;
                    const key = cardKey(item, index);
                    const isExpanded = expandedId === key;
                    const isTracked = Boolean(item.recordId && trackedRecordIds.has(item.recordId));
                    const categoryTone = CATEGORY_TONES[match.category];
                    const apiBadge = apiEligibilityBadge(match, item);
                    const deadline = deadlineBadge(match);
                    const saving = Boolean(item.recordId) && busyId === item.recordId;
                    return (
                      <div key={key} className="flex flex-col rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="font-semibold text-neutral-800">{item.scholarshipName}</h3>
                            <p className="mt-0.5 text-xs text-neutral-500">{item.provider || 'Provider not listed by API'}</p>
                          </div>
                          <Badge tone={categoryTone}>{match.categoryLabel}</Badge>
                        </div>

                        <div className="mt-3 flex flex-wrap gap-1.5">
                          <Badge tone={apiBadge.tone}>{apiBadge.label}</Badge>
                          <Badge tone={deadline.tone}>{deadline.label}</Badge>
                          {item.applicationStatus && <Badge tone="neutral">{item.applicationStatus}</Badge>}
                          {isTracked && <Badge tone="emerald">Tracking</Badge>}
                        </div>

                        <div className="mt-3 space-y-1">
                          <p className="text-sm font-semibold text-indigo-600">{amountText(item)}</p>
                          <p className="flex items-center gap-1.5 text-xs text-neutral-500">
                            <CalendarClock className="size-3.5 shrink-0" />
                            Deadline: {item.applicationDeadline || 'Not listed by API'}
                          </p>
                          {item.studyLevels.length > 0 && (
                            <p className="text-xs text-neutral-500">Levels: {item.studyLevels.join(', ')}</p>
                          )}
                          {item.studyFields.length > 0 && (
                            <p className="text-xs text-neutral-500">Fields: {item.studyFields.join(', ')}</p>
                          )}
                        </div>

                        <div className="mt-3 rounded-xl bg-neutral-50 p-3">
                          <p className="mb-1 text-xs font-semibold text-neutral-600">Why this match</p>
                          <ul className="space-y-1 text-xs leading-relaxed text-neutral-600">
                            {match.reasons.slice(0, isExpanded ? match.reasons.length : 4).map((reason, reasonIndex) => (
                              <li key={reasonIndex}>• {reason}</li>
                            ))}
                          </ul>
                          {!isExpanded && match.reasons.length > 4 && (
                            <p className="mt-1 text-[11px] text-neutral-400">
                              Open details to see {match.reasons.length - 4} more notes.
                            </p>
                          )}
                        </div>

                        {isExpanded && (
                          <div className="mt-3 rounded-xl border border-neutral-200 p-3">
                            <dl className="grid gap-3 text-xs sm:grid-cols-2">
                              <Detail label="Award value">{item.awardValue ?? 'Not listed by API'}</Detail>
                              <Detail label="Currency">{item.currency ?? 'Not listed by API'}</Detail>
                              <Detail label="Funding duration">{item.fundingDuration ?? 'Not listed by API'}</Detail>
                              <Detail label="Funding coverage">{item.fundingCoverage ?? 'Not listed by API'}</Detail>
                              <Detail label="Application deadline">{item.applicationDeadline ?? 'Not listed by API'}</Detail>
                              <Detail label="Application status">{item.applicationStatus ?? 'Not listed by API'}</Detail>
                              <Detail label="Study levels">
                                {item.studyLevels.length > 0 ? item.studyLevels.join(', ') : 'Not listed by API'}
                              </Detail>
                              <Detail label="Study fields">
                                {item.studyFields.length > 0 ? item.studyFields.join(', ') : 'Not listed by API'}
                              </Detail>
                              <Detail label="Eligible nationalities">
                                {item.eligibleNationalities.length > 0 ? item.eligibleNationalities.join(', ') : 'Not listed by API'}
                              </Detail>
                              <Detail label="India eligibility (API check)">
                                {item.indiaEligibility ?? 'Not provided'}
                              </Detail>
                              <Detail label="Eligibility basis">{item.eligibilityBasis ?? 'Not listed by API'}</Detail>
                              <Detail label="Official source count">{countText(item.officialSourceCount)}</Detail>
                            </dl>

                            <div className="mt-3">
                              <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-400">Eligibility requirements</p>
                              {item.eligibilityRequirements.length > 0 ? (
                                <ul className="mt-1 space-y-1 text-xs text-neutral-700">
                                  {item.eligibilityRequirements.map((requirement, requirementIndex) => (
                                    <li key={requirementIndex}>• {requirement}</li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="mt-1 text-xs text-neutral-500">Not listed by API.</p>
                              )}
                            </div>

                            <div className="mt-3">
                              <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-400">Supporting sources</p>
                              {item.supportingSources.length > 0 ? (
                                <ul className="mt-1 space-y-1 text-xs">
                                  {item.supportingSources.map((source) => (
                                    <li key={source.url}>
                                      <a
                                        href={source.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
                                      >
                                        {source.label} <ExternalLink className="size-3" />
                                      </a>
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="mt-1 text-xs text-neutral-500">Not listed by API.</p>
                              )}
                            </div>

                            <div className="mt-3 rounded-lg bg-indigo-50/60 p-2.5 text-xs text-neutral-600">
                              <span className="font-semibold text-neutral-700">Ask Juno profile-based match:</span> {match.categoryLabel}.
                              {' '}This is not an official eligibility decision.
                              {match.missingProfileFields.length > 0 && (
                                <> Missing profile fields: {match.missingProfileFields.join(', ')}.</>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-3">
                          <button
                            type="button"
                            onClick={() => void track(item)}
                            disabled={!item.recordId || isTracked || saving}
                            className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isTracked ? (
                              <><BookmarkCheck className="size-3.5" /> Tracking</>
                            ) : saving ? (
                              'Saving…'
                            ) : (
                              <><Bookmark className="size-3.5" /> Save & track</>
                            )}
                          </button>
                          {item.officialApplicationUrl ? (
                            <a
                              href={item.officialApplicationUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                            >
                              Official application <ExternalLink className="size-3.5" />
                            </a>
                          ) : (
                            <span className="text-xs text-neutral-400">No official application URL provided</span>
                          )}
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? '' : key)}
                            className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-neutral-600 hover:text-indigo-600"
                          >
                            {isExpanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                            {isExpanded ? 'Hide details' : 'View details'}
                          </button>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setReportFor(reportFor === key ? '' : key);
                              setReportReason(REPORT_REASONS[0]);
                              setReportDetails('');
                              setReportSubmittedFor('');
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-indigo-600"
                          >
                            <Flag className="size-3.5" /> Report incorrect information
                          </button>
                          {!item.recordId && (
                            <span className="text-[11px] text-neutral-400">
                              This record has no ID, so saving and reporting are disabled.
                            </span>
                          )}
                        </div>

                        {reportSubmittedFor === key && (
                          <div role="status" className="mt-2 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800">
                            <CheckCircle2 className="size-4 shrink-0" /> Thank you. Your report was sent for review.
                          </div>
                        )}

                        {reportFor === key && (
                          <div className="mt-2 space-y-2 rounded-xl border border-neutral-200 bg-neutral-50 p-3">
                            <label className="block text-xs font-medium text-neutral-600">
                              What is wrong?
                              <select
                                value={reportReason}
                                onChange={(e) => setReportReason(e.target.value)}
                                className="mt-1 w-full rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-indigo-400"
                              >
                                {REPORT_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
                              </select>
                            </label>
                            <label className="block text-xs font-medium text-neutral-600">
                              Details (optional)
                              <textarea
                                value={reportDetails}
                                onChange={(e) => setReportDetails(e.target.value)}
                                rows={2}
                                maxLength={800}
                                placeholder="Tell us what is incorrect…"
                                className="mt-1 w-full rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-indigo-400"
                              />
                            </label>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => void submitReport(item, key)}
                                disabled={reportBusy || !item.recordId}
                                className="rounded-full bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {reportBusy ? 'Sending…' : 'Submit report'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setReportFor('')}
                                className="rounded-full border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:border-neutral-400"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* Education loans: preserved from the existing Ask Juno funding section. */}
      <Card>
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-neutral-700">
          <Wallet className="size-4 text-emerald-600" /> Education loans
        </h2>
        <p className="mb-3 text-xs text-neutral-500">
          Loan terms can change; confirm rates and eligibility with the lender before applying.
        </p>
        {loans.length === 0 ? (
          <p className="text-sm text-neutral-500">No loan options match this search.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {loans.map((loan) => (
              <div key={loan.id} className="rounded-xl border border-neutral-200 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-medium text-neutral-800">{loan.name}</h3>
                    <p className="text-xs text-neutral-500">{loan.bank}</p>
                  </div>
                  {loan.verified && <Badge tone="emerald">Verified</Badge>}
                </div>
                <p className="mt-2 text-sm font-semibold text-emerald-700">{loan.amount}</p>
                <dl className="mt-2 space-y-1 text-xs text-neutral-600">
                  <div><dt className="inline text-neutral-400">Interest: </dt><dd className="inline">{loan.interest}</dd></div>
                  <div><dt className="inline text-neutral-400">Tenure: </dt><dd className="inline">{loan.tenure}</dd></div>
                  <div><dt className="inline text-neutral-400">Eligibility: </dt><dd className="inline">{loan.eligibility}</dd></div>
                </dl>
                <a
                  href={loan.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                >
                  Official site <ExternalLink className="size-3" />
                </a>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
