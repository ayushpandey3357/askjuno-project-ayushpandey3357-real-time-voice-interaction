// ============================================================================
// ASK JUNO — Guest Explore (exploration before signup, no auth required)
// ============================================================================
// Shows recommended colleges with inline detail expansion, a side-by-side
// comparison (up to 3), and relevant scholarships. All data is derived from
// the catalogue + recommender client-side so guests can explore freely.
// ============================================================================
import { useCallback, useEffect, useState } from 'react';
import {
  MapPin,
  Wallet,
  Heart,
  GitCompare,
  GraduationCap,
  ChevronDown,
  X,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';
import { Card, Badge, EmptyState, LoadingState } from './ui';
import { LOANS, displayUniversityName, formatFees } from '../data';
import { isPlaceholderUrl } from '../lib/funding';
import {
  filterScholarshipsForDestination,
  INITIAL_SCHOLARSHIP_VIEW_STATE,
  performScholarshipLoad,
  SCHOLARSHIPS_EMPTY_MESSAGE,
  type ScholarshipViewState,
} from '../lib/scholarshipService';
import type { College, Recommendation, StudentProfile } from '../types';
import type { AudienceRole } from '../lib/roles';

export function GuestExplore({
  recommendations,
  profile,
  focusCollegeId,
  saved,
  onToggleSave,
  compareIds,
  onToggleCompare,
  onClearCompare,
  onStartSignup,
  existingAccount = false,
  role = 'student',
}: {
  recommendations: Recommendation[];
  profile: StudentProfile;
  focusCollegeId?: string | null;
  saved: Set<string>;
  onToggleSave: (id: string) => void;
  compareIds: string[];
  onToggleCompare: (id: string) => void;
  onClearCompare: () => void;
  onStartSignup: () => void;
  existingAccount?: boolean;
  role?: AudienceRole;
}) {
  const [expanded, setExpanded] = useState<string | null>(focusCollegeId ?? null);
  const compareColleges = compareIds
    .map((id) => recommendations.find((r) => r.college.id === id)?.college)
    .filter(Boolean) as College[];

  const [scholarshipView, setScholarshipView] = useState<ScholarshipViewState>(
    INITIAL_SCHOLARSHIP_VIEW_STATE,
  );
  const loadScholarships = useCallback(
    (force = false) => performScholarshipLoad(force, setScholarshipView),
    [],
  );

  useEffect(() => {
    void loadScholarships();
  }, [loadScholarships]);

  const loans = LOANS.filter((loan) => !isPlaceholderUrl(loan.link));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-neutral-800">
            {role === 'parent' ? 'College options for your student' : 'College options we discussed'}
          </h1>
          <p className="text-sm text-neutral-500">
            Explore {recommendations.length} live university recommendation{recommendations.length !== 1 ? 's' : ''} based on {role === 'parent' ? "your student's" : 'your'} preferences.
          </p>
        </div>
        {!existingAccount && <button
          onClick={onStartSignup}
          className="rounded-full bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
        >
          Create my account
        </button>}
      </div>

      <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
        University details come from MeetUniversity and may be incomplete. Scholarships load live from the Scholarship Engine. Confirm details directly with each provider before making decisions.
      </p>

      {/* College cards */}
      <div className="grid gap-4 sm:grid-cols-2">
        {recommendations.map((r) => {
          const c = r.college;
          const isExpanded = expanded === c.id;
          const isSaved = saved.has(c.id);
          const isComparing = compareIds.includes(c.id);
          return (
            <Card key={c.id} className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-neutral-800">{displayUniversityName(c)}</h3>
                  <p className="flex items-center gap-1 text-xs text-neutral-500">
                    <MapPin className="size-3" /> {c.city}, {c.country}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => onToggleSave(c.id)}
                    className={`rounded-full p-1.5 transition ${
                      isSaved ? 'bg-rose-500 text-white' : 'bg-neutral-100 text-neutral-400 hover:bg-rose-100 hover:text-rose-500'
                    }`}
                  >
                    <Heart className="size-3.5" />
                  </button>
                  <button
                    onClick={() => onToggleCompare(c.id)}
                    className={`rounded-full p-1.5 transition ${
                      isComparing ? 'bg-indigo-600 text-white' : 'bg-neutral-100 text-neutral-400 hover:bg-indigo-100 hover:text-indigo-600'
                    }`}
                    title="Add to compare"
                  >
                    <GitCompare className="size-3.5" />
                  </button>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge tone={r.risk === 'Safe' ? 'emerald' : r.risk === 'Target' ? 'indigo' : 'amber'}>
                  {r.score}% match · {r.risk}
                </Badge>
                <Badge tone="neutral">Illustrative</Badge>
                {c.courses.slice(0, 2).map((course) => (
                  <span key={course} className="rounded-md bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600">{course}</span>
                ))}
              </div>

              <div className="mt-2 flex items-center justify-between text-xs text-neutral-500">
                <span className="flex items-center gap-1"><Wallet className="size-3" /> {formatFees(c)}</span>
                <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-medium text-indigo-600 hover:underline">
                  Visit <ExternalLink className="size-3" />
                </a>
              </div>

              {/* Why recommended */}
              {r.reasons.length > 0 && (
                <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">✓ {r.reasons[0]}</p>
              )}

              {/* Expand for details */}
              <button
                onClick={() => setExpanded(isExpanded ? null : c.id)}
                className="mt-3 flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
              >
                {isExpanded ? 'Hide details' : 'View details'} <ChevronDown className={`size-3.5 transition ${isExpanded ? 'rotate-180' : ''}`} />
              </button>

              {isExpanded && (
                <div className="mt-3 space-y-1.5 border-t border-neutral-100 pt-3 text-xs">
                  <DetailRow label="Type" value={c.type} />
                  <DetailRow label="Programme levels" value={c.levels.join(', ')} />
                  {c.programmeDuration && <DetailRow label="Programme duration" value={c.programmeDuration} />}
                  <DetailRow label="Courses" value={c.courses.join(', ')} />
                  <DetailRow label="Admission" value={c.admission} />
                  {c.applicationDeadline && <DetailRow label="Application deadline" value={c.applicationDeadline} />}
                  {c.accommodationEstimate && <DetailRow label="Accommodation est." value={c.accommodationEstimate} />}
                  <DetailRow label="Placements" value={c.placements} />
                  {c.ranking && <DetailRow label="Ranking" value={c.ranking} />}
                  <DetailRow label="Accreditation" value={c.accreditation} />
                  {c.cutoff && profile.level && (c.cutoff[profile.level as keyof typeof c.cutoff] ?? 0) > 0 && (
                    <DetailRow label={`Typical ${profile.level} cutoff`} value={`${c.cutoff[profile.level as keyof typeof c.cutoff]}%`} />
                  )}
                  {r.reasons.slice(1).map((reason, i) => (
                    <p key={i} className="text-neutral-500">✓ {reason}</p>
                  ))}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {/* Compare */}
      {compareColleges.length > 0 && (
        <Card className="overflow-x-auto p-0">
          <div className="flex items-center justify-between border-b border-neutral-200 p-4">
            <h2 className="text-sm font-semibold text-neutral-700">
              Compare ({compareColleges.length}/3)
            </h2>
            <button onClick={onClearCompare} className="text-xs text-neutral-400 hover:text-rose-600">
              <X className="size-4" /> Clear
            </button>
          </div>
          <table className="w-full min-w-[560px] border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50/60">
                <th className="p-3 text-left text-xs font-medium text-neutral-400" style={{ width: 110 }}>College</th>
                {compareColleges.map((c) => (
                  <th key={c.id} className="p-3 text-left text-xs font-semibold text-neutral-800">
                    {displayUniversityName(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <CompareRow label="Tuition fees" colleges={compareColleges} get={(c) => formatFees(c)} />
              <CompareRow label="Programme duration" colleges={compareColleges} get={(c) => c.programmeDuration || (c.country === 'UK' || c.country === 'Ireland' ? '1–2 yrs (PG) · 3–4 yrs (UG)' : '1.5–2 yrs (PG) · 3–4 yrs (UG)')} />
              <CompareRow label="Eligibility" colleges={compareColleges} get={(c) => c.admission} />
              <CompareRow label="Scholarships" colleges={compareColleges} get={() => 'See Scholarships & Loans'} />
              <CompareRow label="Application deadline" colleges={compareColleges} get={(c) => c.applicationDeadline || 'Check university calendar'} />
              <CompareRow label="Location" colleges={compareColleges} get={(c) => `${c.city}, ${c.country}`} />
              <CompareRow label="Accommodation estimates" colleges={compareColleges} get={(c) => c.accommodationEstimate || c.hostel} />
            </tbody>
          </table>
        </Card>
      )}

      {/* Scholarships */}
      <GuestScholarshipsCard
        view={scholarshipView}
        destination={profile.destination}
        existingAccount={existingAccount}
        onStartSignup={onStartSignup}
        onRetry={() => void loadScholarships(true)}
      />

      {loans.length > 0 && (
        <Card>
          <div className="mb-3 flex items-center gap-2">
            <GraduationCap className="size-5 text-emerald-600" />
            <h2 className="text-sm font-semibold text-neutral-700">Education loan examples</h2>
          </div>
          <LoanEstimator />
          <div className="grid gap-3 sm:grid-cols-2">
            {loans.map((loan) => (
              <div key={loan.id} className="rounded-xl border border-neutral-200 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-medium text-neutral-800">{loan.name}</h3>
                    <p className="text-xs text-neutral-500">{loan.bank}</p>
                  </div>
                  <Badge tone="neutral">Illustrative</Badge>
                </div>
                <p className="mt-2 text-sm font-semibold text-emerald-700">{loan.amount}</p>
                <p className="mt-1 text-xs text-neutral-500">Interest: {loan.interest} · Tenure: {loan.tenure}</p>
                <p className="mt-1 text-xs text-neutral-500">{loan.eligibility}</p>
                <a href={loan.link} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline">
                  Official site <ExternalLink className="size-3" />
                </a>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Signup CTA */}
      {!existingAccount && <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-6 text-center">
        <h2 className="text-lg font-semibold text-neutral-800">Your personalised college recommendations are ready!</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-neutral-600">
          Create your free ASK JUNO account to save your admission profile, track your shortlisted colleges and access your personalised student dashboard anytime.
        </p>
        <button
          onClick={onStartSignup}
          className="mt-5 rounded-full bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
        >
          Create My Account
        </button>
      </div>}
    </div>
  );
}

export function GuestScholarshipsCard({
  view,
  destination,
  existingAccount,
  onStartSignup,
  onRetry,
}: {
  view: ScholarshipViewState;
  destination: StudentProfile['destination'];
  existingAccount: boolean;
  onStartSignup: () => void;
  onRetry: () => void;
}) {
  const { loading, result } = view;
  const relevantScholarships = filterScholarshipsForDestination(result.scholarships, destination)
    .filter((s) => !isPlaceholderUrl(s.link));

  return (
    <Card>
      <div className="mb-3 flex items-center gap-2">
        <GraduationCap className="size-5 text-indigo-500" />
        <h2 className="text-sm font-semibold text-neutral-700">Scholarships</h2>
      </div>
      {!existingAccount && (
        <div className="mb-4 flex flex-col gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-900 sm:flex-row sm:items-center sm:justify-between">
          <span>Create a free account to see profile-based scholarship matches and track applications.</span>
          <button
            type="button"
            onClick={onStartSignup}
            className="shrink-0 rounded-full bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Create account to track scholarships
          </button>
        </div>
      )}
      {loading ? (
        <LoadingState label="Loading scholarships from the Scholarship Engine…" />
      ) : result.error ? (
        <div role="alert" className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 sm:flex-row sm:items-center">
          <span className="flex-1">{result.error}</span>
          <button
            type="button"
            onClick={onRetry}
            className="self-start font-semibold underline sm:self-auto"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          {result.notice && (
            <div role="status" className="mb-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>{result.notice}</span>
            </div>
          )}
          {relevantScholarships.length === 0 ? (
            result.status === 'degraded' ? null : (
              <EmptyState
                icon={<GraduationCap className="size-8" />}
                title={SCHOLARSHIPS_EMPTY_MESSAGE}
                description="Try another destination or check again later."
              />
            )
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {relevantScholarships.map((s) => (
                <div key={s.id} className="rounded-xl border border-neutral-200 p-4">
                  <div className="flex items-start justify-between">
                    <h3 className="font-medium text-neutral-800">{s.name}</h3>
                    {s.verified ? (
                      <Badge tone="emerald">Verified</Badge>
                    ) : (
                      <Badge tone="amber">Unverified</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-indigo-600">{s.amount}</p>
                  <p className="mt-1 text-xs leading-relaxed text-neutral-500">{s.eligibility}</p>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-xs text-neutral-400">Due: {s.deadline}</span>
                    {s.link && (
                      <a href={s.link} target="_blank" rel="noreferrer" className="text-xs font-medium text-indigo-600 hover:underline">Apply</a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function LoanEstimator() {
  const [amount, setAmount] = useState('1000000');
  const [annualRate, setAnnualRate] = useState('10');
  const [years, setYears] = useState('10');
  const principal = Number(amount);
  const monthlyRate = Number(annualRate) / 1200;
  const months = Number(years) * 12;
  const factor = Math.pow(1 + monthlyRate, months);
  const validInputs = Number.isFinite(principal) && principal > 0 &&
    Number.isFinite(monthlyRate) && monthlyRate >= 0 &&
    Number.isFinite(months) && months > 0;
  const emi = validInputs
    ? monthlyRate === 0 ? principal / months : principal * monthlyRate * factor / (factor - 1)
    : Number.NaN;
  const formattedEmi = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(emi);

  return (
    <div className="mb-4 rounded-xl border border-emerald-100 bg-emerald-50/60 p-4">
      <h3 className="text-sm font-semibold text-neutral-800">Illustrative monthly repayment</h3>
      <p className="mt-1 text-xs text-neutral-500">A simple EMI estimate only; actual lender terms, fees and repayment schedules vary.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-medium text-neutral-600">
          Loan amount (INR)
          <input type="number" min="1" value={amount} onChange={(event) => setAmount(event.target.value)} className="mt-1 w-full rounded-lg border border-neutral-200 bg-white px-2.5 py-2 text-sm" />
        </label>
        <label className="text-xs font-medium text-neutral-600">
          Annual interest (%)
          <input type="number" min="0" step="0.1" value={annualRate} onChange={(event) => setAnnualRate(event.target.value)} className="mt-1 w-full rounded-lg border border-neutral-200 bg-white px-2.5 py-2 text-sm" />
        </label>
        <label className="text-xs font-medium text-neutral-600">
          Term (years)
          <input type="number" min="1" step="1" value={years} onChange={(event) => setYears(event.target.value)} className="mt-1 w-full rounded-lg border border-neutral-200 bg-white px-2.5 py-2 text-sm" />
        </label>
      </div>
      <p className="mt-3 text-sm font-semibold text-emerald-800" aria-live="polite">
        Estimated EMI: {Number.isFinite(emi) ? formattedEmi : 'Enter valid loan details'}
      </p>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-neutral-400">{label}</span>
      <span className="text-right text-neutral-700">{value}</span>
    </div>
  );
}

function CompareRow({ label, colleges, get }: { label: string; colleges: College[]; get: (c: College) => string }) {
  return (
    <tr className="border-b border-neutral-100">
      <td className="p-3 text-xs font-medium text-neutral-400" style={{ width: 110 }}>{label}</td>
      {colleges.map((c) => (
        <td key={c.id} className="p-3 text-xs text-neutral-700">{get(c)}</td>
      ))}
    </tr>
  );
}
