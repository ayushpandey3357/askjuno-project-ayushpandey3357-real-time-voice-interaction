// ============================================================================
// ASK JUNO — My AskJuno Dashboard slide-over (left side)
// ============================================================================
// Opened from the "J" brand in the header and landing page. It gives guests a
// read-only view of their dashboard — admission journey, shortlist, profile,
// free benefits and next steps — without leaving (or resetting) their active
// chat or voice session.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  X,
  Compass,
  Bookmark,
  UserCircle2,
  Sparkles,
  CheckCircle2,
  Circle,
  ArrowRight,
  GitCompare,
  MessageSquare,
  LogIn,
  MapPin,
} from 'lucide-react';
import { FREE_BENEFITS, displayUniversityName, formatFees } from '../data';
import { JOURNEY_PROGRESS_STEPS, getCompletedJourneySteps, getNextJourneyStep } from '../lib/journey';
import { formatLocationDisplay } from '../lib/valueFirst';
import { parseAudienceRole, ROLE_STORAGE_KEY } from '../lib/roles';
import type { AccountState, StudentProfile } from '../types';
import type { AuthUser } from '../lib/api';
import { api } from '../lib/api';
import { JunoMark } from './JunoMark';

const EMPTY_PROFILE: StudentProfile = {
  destination: '',
  location: '',
  level: '',
  course: '',
  budget: '',
  budgetCurrency: 'INR',
  totalBudget: '',
  hostelBudget: '',
  needsScholarship: false,
  marks: '',
  marksUploaded: false,
  extractedMarks: '',
  marksVerified: false,
  accommodation: '',
  examName: '',
  passingYear: '',
  entranceScore: '',
  studentName: '',
  studentEmail: '',
  phone: '',
  services: [],
};

function readStringIds(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}

const SECTION_TITLE =
  'flex items-center gap-1.5 font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#5C6272]';

export function DashboardDrawer({
  open,
  onClose,
  user,
  accountState,
  isGuest,
  onContinueChat,
  onCompare,
  onAccount,
  onOpenDashboard,
}: {
  open: boolean;
  onClose: () => void;
  user: AuthUser | null;
  accountState: AccountState | null;
  isGuest: boolean;
  onContinueChat: () => void;
  onCompare: () => void;
  onAccount?: () => void;
  onOpenDashboard?: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const closeHandler = useRef(onClose);
  closeHandler.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeHandler.current();
    };
    window.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  // Derived on each render/open so the drawer always reflects the latest
  // guest exploration (chat answers, shortlist, comparisons, benefits).
  const data = (() => {
    let profile: Partial<StudentProfile> = {};
    let savedIds: string[] = [];
    let comparedIds: string[] = [];
    let recommendationIds: string[] = [];
    let role: 'student' | 'parent' = accountState?.role ?? 'student';
    let name = user?.fullName ?? '';

    if (accountState) {
      profile = accountState.profile;
      savedIds = accountState.savedCollegeIds;
      comparedIds = accountState.comparedCollegeIds;
      recommendationIds = accountState.recommendationIds;
    } else {
      try {
        const raw = localStorage.getItem('askjuno_guest_data') ?? localStorage.getItem('askjuno_account_data');
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object') {
            if (parsed.profile && typeof parsed.profile === 'object') {
              profile = parsed.profile as Partial<StudentProfile>;
            }
            savedIds = readStringIds(parsed.savedCollegeIds);
            comparedIds = readStringIds(parsed.comparedCollegeIds);
            recommendationIds = readStringIds(parsed.recommendationIds);
            if (parsed.role === 'student' || parsed.role === 'parent') role = parsed.role;
          }
        }
      } catch {
        /* show an empty dashboard rather than fail */
      }
      const storedRole = parseAudienceRole(localStorage.getItem(ROLE_STORAGE_KEY));
      if (storedRole) role = storedRole;
      name = profile.studentName || profile.parentName || '';
    }

    const merged: StudentProfile = {
      ...EMPTY_PROFILE,
      ...profile,
      services: Array.isArray(profile.services) ? profile.services : [],
    };
    const completed = new Set<string>(getCompletedJourneySteps(merged));
    const completion = Math.min(
      100,
      Math.round((completed.size / JOURNEY_PROGRESS_STEPS.length) * 100),
    );

    return {
      role,
      name,
      profile: merged,
      savedIds,
      comparedIds,
      recommendationIds,
      completed,
      completion,
      nextStepKey: getNextJourneyStep(merged),
    };
  })();

  const { profile } = data;
  const isParent = data.role === 'parent';

  // University details come from MeetUniversity via the server; no hardcoded
  // catalogue is used for production display.
  const [savedRecords, setSavedRecords] = useState<{ id: string; college: any }[]>([]);
  const [savedError, setSavedError] = useState('');
  const [savedLoading, setSavedLoading] = useState(false);
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set());
  const loadSaved = useCallback(async () => {
    if (!user) return;
    setSavedLoading(true);
    setSavedError('');
    try {
      const res = await api.colleges.saved();
      setSavedRecords(res.saved.map((item) => ({ id: item.id, college: item.college })));
    } catch (error) {
      setSavedError(error instanceof Error ? error.message : 'Could not load saved universities. Please try again.');
    } finally {
      setSavedLoading(false);
    }
  }, [user]);
  useEffect(() => {
    if (!open || !user) return;
    void loadSaved();
  }, [open, user, loadSaved]);
  const retrySaved = async (id: string) => {
    if (retryingIds.has(id)) return;
    setRetryingIds((prev) => new Set(prev).add(id));
    try {
      const res = await api.colleges.retry(id);
      if (res.college) {
        setSavedRecords((prev) => prev.map((row) => (row.id === id ? { ...row, college: res.college } : row)));
      }
    } catch {
      // Keep the record; show it as still unavailable.
    } finally {
      setRetryingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };
  const shortlist = savedRecords.map((r) => r.college);
  const recommended = shortlist;
  const shortlistPreview = savedRecords.slice(0, 4);

  const unlockedBenefits = new Set([
    ...(profile.unlockedBenefits ?? []),
    ...(profile.services ?? []),
    ...(profile.consultationBooking ? ['counsellor'] : []),
    ...(profile.profileEvaluationRequested ? ['profile-evaluation'] : []),
  ]);

  const nextSteps = [
    {
      label: 'Complete academic profile',
      done: Boolean(profile.marks || profile.academicDetails?.percentageOrCgpa || profile.academicQualification),
    },
    { label: 'Compare shortlisted universities', done: data.comparedIds.length >= 2 },
    { label: 'Explore scholarships', done: unlockedBenefits.has('scholarship') },
    ...(unlockedBenefits.has('counsellor') || profile.consultationBooking
      ? [{ label: 'Book a counsellor consultation', done: Boolean(profile.consultationBooking) }]
      : []),
  ];

  const profileRows = [
    { label: isParent ? "Student's name" : 'Name', value: data.name || profile.studentName || 'Not set' },
    ...(isParent ? [{ label: 'Relationship', value: profile.parentRelationship || 'Not set' }] : []),
    { label: 'Destination', value: profile.destination || 'Not set' },
    { label: 'Country / region', value: formatLocationDisplay(profile.location) || profile.location || 'Not set' },
    { label: 'Programme', value: profile.level || 'Not set' },
    { label: 'Course', value: profile.course || 'Not set' },
    {
      label: 'Budget',
      value: profile.budget ? `₹${Number(profile.budget).toLocaleString('en-IN')}` : 'Not set',
    },
  ];

  const nextStepLabel = JOURNEY_PROGRESS_STEPS.find((step) => step.key === data.nextStepKey)?.label;

  return (
    <div className={`fixed inset-0 z-50 ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open}>
      {/* Backdrop */}
      <div
        role="presentation"
        onClick={onClose}
        className={`absolute inset-0 bg-[#0E1015]/35 backdrop-blur-[2px] transition-opacity duration-300 ${
          open ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Slide-over panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="My AskJuno Dashboard"
        className={`absolute inset-y-0 left-0 flex w-full max-w-[400px] flex-col border-r border-mist bg-paper text-ink shadow-[24px_0_48px_-12px_rgba(14,16,21,0.24)] transition-transform duration-300 ease-out ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-mist bg-white px-5 py-4">
          <div className="flex items-center gap-3">
            <JunoMark size={36} />
            <div className="leading-tight">
              <p className="font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#3047F0]">
                My AskJuno Dashboard
              </p>
              <p className="mt-1 text-[13px] text-[#5C6272]">
                {isGuest
                  ? 'Guest exploration · saved on this device'
                  : `${data.name || user?.fullName || 'Student'}${isParent ? ' · Parent view' : ''}`}
              </p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close dashboard drawer"
            className="grid size-8 shrink-0 place-items-center rounded-md text-[#5C6272] transition hover:bg-paper hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3047F0]"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {/* My Admission Journey */}
          <section aria-labelledby="drawer-journey" className="rounded-[10px] border border-mist bg-white p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 id="drawer-journey" className={SECTION_TITLE}>
                <Compass className="size-3.5" aria-hidden="true" /> My Admission Journey
              </h2>
              <span className="font-mono text-[11px] font-medium text-ink">{data.completion}%</span>
            </div>
            <div className="mb-2 h-1 w-full overflow-hidden rounded-full bg-mist">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#4F62FF] to-[#3047F0] transition-all"
                style={{ width: `${data.completion}%` }}
              />
            </div>
            <p className="mb-3 text-xs text-[#5C6272]">
              {nextStepLabel ? <>Next: <span className="font-medium text-ink">{nextStepLabel}</span></> : 'Journey complete'}
            </p>
            <ul className="space-y-1.5">
              {JOURNEY_PROGRESS_STEPS.map((step) => {
                const done = data.completed.has(step.key) || (step.key === 'colleges' && recommended.length > 0);
                const current = data.nextStepKey === step.key;
                return (
                  <li key={step.key} className="flex items-center gap-2 text-[12.5px]">
                    {done ? (
                      <CheckCircle2 className="size-3.5 shrink-0 text-[#16A06A]" aria-hidden="true" />
                    ) : (
                      <Circle className="size-3.5 shrink-0 text-[#C3C7D1]" aria-hidden="true" />
                    )}
                    <span className={done ? 'text-ink' : 'text-[#8A90A0]'}>{step.label}</span>
                    {current && !done && (
                      <span className="ml-auto rounded border border-[#D5DAF9] bg-[#EEEFFF] px-1.5 py-0.5 font-mono text-[9.5px] font-medium uppercase tracking-[0.06em] text-[#3047F0]">
                        Current
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {/* My Next Steps */}
          <section aria-labelledby="drawer-next-steps" className="rounded-[10px] border border-mist bg-white p-4">
            <h2 id="drawer-next-steps" className={`${SECTION_TITLE} mb-2.5`}>
              <ArrowRight className="size-3.5" aria-hidden="true" /> My Next Steps
            </h2>
            <ul className="space-y-1.5">
              {nextSteps.map((item) => (
                <li key={item.label} className="flex items-center gap-2 text-[12.5px]">
                  {item.done ? (
                    <CheckCircle2 className="size-3.5 shrink-0 text-[#16A06A]" aria-hidden="true" />
                  ) : (
                    <Circle className="size-3.5 shrink-0 text-[#C3C7D1]" aria-hidden="true" />
                  )}
                  <span className={item.done ? 'text-[#8A90A0] line-through' : 'text-ink'}>{item.label}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* My Shortlist */}
          <section aria-labelledby="drawer-shortlist" className="rounded-[10px] border border-mist bg-white p-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h2 id="drawer-shortlist" className={SECTION_TITLE}>
                <Bookmark className="size-3.5" aria-hidden="true" /> My Shortlist
              </h2>
              <span className="font-mono text-[11px] text-[#5C6272]">{shortlist.length} saved</span>
            </div>
            {savedError && (
              <div role="alert" className="mb-2 flex items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800">
                <span className="flex items-center gap-1"><AlertTriangle className="size-3 shrink-0" /> {savedError}</span>
                <button
                  type="button"
                  onClick={() => void loadSaved()}
                  disabled={savedLoading}
                  className="shrink-0 font-semibold underline disabled:opacity-50"
                >
                  Retry
                </button>
              </div>
            )}
            {savedLoading && shortlistPreview.length === 0 ? (
              <p className="rounded-md bg-paper px-3 py-2.5 text-xs leading-relaxed text-[#5C6272]">
                Loading saved universities…
              </p>
            ) : shortlistPreview.length === 0 ? (
              savedError ? null : (
                <p className="rounded-md bg-paper px-3 py-2.5 text-xs leading-relaxed text-[#5C6272]">
                  No shortlisted universities yet. Continue the conversation with Juno to save matches.
                </p>
              )
            ) : (
              <ul className="space-y-1.5">
                {shortlistPreview.map((record) =>
                  record.college ? (
                    <li key={record.id} className="rounded-md border border-mist bg-paper/70 px-3 py-2">
                      <p className="text-[12.5px] font-semibold text-ink">{displayUniversityName(record.college)}</p>
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#5C6272]">
                        <MapPin className="size-3" aria-hidden="true" />
                        {record.college.city}, {record.college.country} · {formatFees(record.college)}
                      </p>
                    </li>
                  ) : (
                    <li key={record.id} className="rounded-md border border-mist bg-paper/70 px-3 py-2">
                      <p className="text-[12.5px] font-semibold text-ink">University details unavailable</p>
                      <button
                        onClick={() => void retrySaved(record.id)}
                        disabled={retryingIds.has(record.id)}
                        className="mt-1 text-[11px] font-medium text-indigo-600 hover:underline disabled:opacity-50"
                      >
                        {retryingIds.has(record.id) ? 'Retrying…' : 'Retry'}
                      </button>
                    </li>
                  )
                )}
              </ul>
            )}
            {data.comparedIds.length > 0 && (
              <p className="mt-2 text-[11px] text-[#5C6272]">
                {data.comparedIds.length} universit{data.comparedIds.length === 1 ? 'y' : 'ies'} ready to compare.
              </p>
            )}
          </section>

          {/* My Profile */}
          <section aria-labelledby="drawer-profile" className="rounded-[10px] border border-mist bg-white p-4">
            <h2 id="drawer-profile" className={`${SECTION_TITLE} mb-2.5`}>
              <UserCircle2 className="size-3.5" aria-hidden="true" /> My Profile
            </h2>
            <dl className="space-y-1.5">
              {profileRows.map((row) => (
                <div key={row.label} className="flex justify-between gap-3 border-b border-mist/70 pb-1.5 text-xs last:border-0 last:pb-0">
                  <dt className="text-[#5C6272]">{row.label}</dt>
                  <dd className="text-right font-medium text-ink">{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* My Free Benefits */}
          <section aria-labelledby="drawer-benefits" className="rounded-[10px] border border-mist bg-white p-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h2 id="drawer-benefits" className={SECTION_TITLE}>
                <Sparkles className="size-3.5" aria-hidden="true" /> My Free Benefits
              </h2>
              <span className="font-mono text-[11px] text-[#5C6272]">
                {unlockedBenefits.size === 0 ? 'None yet' : `${unlockedBenefits.size} unlocked`}
              </span>
            </div>
            {unlockedBenefits.size === 0 ? (
              <p className="text-[12.5px] leading-relaxed text-[#8A90A0]">
                Free benefits appear here as you unlock them in the conversation.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {FREE_BENEFITS.filter((benefit) => unlockedBenefits.has(benefit.id)).map((benefit) => (
                  <li key={benefit.id} className="flex items-start gap-2 text-[12.5px]">
                    <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[#16A06A]" aria-hidden="true" />
                    <span className="text-ink">{benefit.label}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Quick links */}
          <section aria-label="Dashboard quick links" className="space-y-2 pt-1">
            <button
              type="button"
              onClick={onContinueChat}
              className="flex w-full items-center justify-between gap-2 rounded-md bg-[#3047F0] px-4 py-2.5 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(14,16,21,0.2),inset_0_1px_0_rgba(255,255,255,0.18)] transition hover:bg-[#2739D6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3047F0] focus-visible:ring-offset-2"
            >
              <span className="flex items-center gap-2">
                <MessageSquare className="size-4" aria-hidden="true" /> Continue conversation
              </span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onCompare}
              className="flex w-full items-center justify-between gap-2 rounded-md border border-mist bg-white px-4 py-2.5 text-[13px] font-semibold text-ink transition hover:border-[#B9C0F5] hover:text-[#3047F0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3047F0]"
            >
              <span className="flex items-center gap-2">
                <GitCompare className="size-4" aria-hidden="true" /> Compare universities
              </span>
              <Compass className="size-4 text-[#8A90A0]" aria-hidden="true" />
            </button>
            {isGuest && onAccount && (
              <button
                type="button"
                onClick={onAccount}
                className="flex w-full items-center justify-between gap-2 rounded-md border border-mist bg-white px-4 py-2.5 text-[13px] font-semibold text-ink transition hover:border-[#B9C0F5] hover:text-[#3047F0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3047F0]"
              >
                <span className="flex items-center gap-2">
                  <LogIn className="size-4" aria-hidden="true" /> Create account or sign in
                </span>
                <ArrowRight className="size-4 text-[#8A90A0]" aria-hidden="true" />
              </button>
            )}
            {!isGuest && onOpenDashboard && (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="flex w-full items-center justify-between gap-2 rounded-md border border-mist bg-white px-4 py-2.5 text-[13px] font-semibold text-ink transition hover:border-[#B9C0F5] hover:text-[#3047F0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3047F0]"
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="size-4" aria-hidden="true" /> Open full dashboard
                </span>
                <ArrowRight className="size-4 text-[#8A90A0]" aria-hidden="true" />
              </button>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
