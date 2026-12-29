// ============================================================================
// ASK JUNO — My AskJuno Dashboard (Overview)
// ============================================================================
// Shows MY ADMISSION JOURNEY ("Your next education move"), My Shortlist,
// My Profile (academic details & profile-fit evaluation), My Free Benefits,
// My Next Steps, Saved Reports, and Recent Activity.
// ============================================================================
import { useEffect, useState, useCallback } from 'react';
import {
  TrendingUp,
  Bookmark,
  ClipboardList,
  ArrowRight,
  Compass,
  ChevronRight,
  CheckCircle2,
  Circle,
  Clock,
  Download,
  FileText,
  Sparkles,
  Heart,
  MapPin,
  CalendarClock,
} from 'lucide-react';
import { api, type Recommendation, type PreferencesData } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Card, EmptyState, LoadingState, Badge } from './ui';
import type { NavKey } from './Sidebar';
import type { College, StudentProfile } from '../types';
import { getColleges } from '../lib/collegeService';
import { recommend } from '../lib/recommender';
import { applyUniversityPriorityOrder } from '../lib/universityRanking';
import { JOURNEY_PROGRESS_STEPS, getCompletedJourneySteps, getNextJourneyStep } from '../lib/journey';
import { getJourneyProgressSummary } from '../lib/journeyProgress';
import { parseAudienceRole, ROLE_STORAGE_KEY } from '../lib/roles';
import { REPORT_HISTORY_KEY, readSavedReports, type SavedReport } from '../lib/reportHistory';
import { downloadCSV, downloadPDF } from '../lib/report';
import { FREE_BENEFITS, displayUniversityName, formatFees } from '../data';
import { evaluateProfileFit, formatLocationDisplay, resolveProfileFitAnswers } from '../lib/valueFirst';

const DASHBOARD_BENEFITS = [
  { id: 'sop', label: 'Free SOP Assistance' },
  { id: 'ielts', label: 'Free IELTS Classes' },
  { id: 'counsellor', label: 'Free Counsellor Consultation' },
  { id: 'ai-readiness', label: 'Free AI Readiness Assessment' },
  { id: 'profile-evaluation', label: 'Free Profile Evaluation' },
  { id: 'career-guidance', label: 'Free Career Guidance' },
  { id: 'well-being', label: 'Free Emotional Well-being Assessment' },
  { id: 'career-clarity', label: 'Free Career Path Clarity' },
];

export function Dashboard({ onNavigate }: { onNavigate: (k: NavKey) => void }) {
  const { user, accountState } = useAuth();
  const audienceRole = accountState?.role ?? parseAudienceRole(localStorage.getItem(ROLE_STORAGE_KEY)) ?? 'student';
  const isParent = audienceRole === 'parent';
  const isLocalDemo = Boolean(user?.id.startsWith('local-demo-'));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<{ currentStep: string; completedSteps: string } | null>(null);
  const [prefs, setPrefs] = useState<PreferencesData | null>(null);
  const [recs, setRecs] = useState<(Recommendation & { saved: boolean })[]>([]);
  const [savedRecords, setSavedRecords] = useState<{ id: string; college: College | null }[]>([]);
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set());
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
  const [savedCount, setSavedCount] = useState(0);
  const [appCount, setAppCount] = useState(0);
  const [schCount, setSchCount] = useState(0);
  const [parentRelationship, setParentRelationship] = useState('');
  const [sharedProfile, setSharedProfile] = useState<StudentProfile | null>(null);
  const [reports, setReports] = useState<SavedReport[]>([]);
  const [recsNotice, setRecsNotice] = useState('');


  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setRecsNotice('');
    try {
      setReports(isLocalDemo
        ? readSavedReports(localStorage.getItem(REPORT_HISTORY_KEY)).reverse()
        : [...(accountState?.reportHistory ?? [])].reverse());
    } catch {
      setReports([]);
    }

    try {
      if (isLocalDemo) {
        const raw = localStorage.getItem('askjuno_account_data');
        if (raw) {
          const stored = JSON.parse(raw) as {
            profile?: StudentProfile;
            savedCollegeIds?: string[];
            recommendationIds?: string[];
          };
          if (!stored.profile || typeof stored.profile !== 'object') {
            throw new Error('Your saved demo profile could not be read.');
          }
          const profile = stored.profile;
          setSharedProfile(profile);
          setParentRelationship(profile.parentRelationship || '');
          const completedSteps = getCompletedJourneySteps(profile).join(',');
          const savedIds = Array.isArray(stored.savedCollegeIds) ? stored.savedCollegeIds : [];
          const collegeIds = new Set([
            ...(Array.isArray(stored.recommendationIds) ? stored.recommendationIds : []),
            ...savedIds,
          ]);
          const candidates = await getColleges({
            destination: profile.destination || 'Both',
            location: profile.location,
            level: profile.level,
            course: profile.course,
            budget: Number(profile.budget) || 0,
            marks: profile.marks !== '' ? Number(profile.marks) : undefined,
          });
          const recommendations = recommend(candidates, profile)
            .filter((recommendation) => collegeIds.size === 0 || collegeIds.has(recommendation.college.id))
            .map((recommendation) => ({
              ...recommendation,
              saved: savedIds.includes(recommendation.college.id),
            }));
          setProgress({ currentStep: getNextJourneyStep(profile), completedSteps });
          setPrefs({
            id: 'local-demo-preferences',
            user_id: user?.id || 'local-demo',
            destination: profile.destination || null,
            preferredCountry: null,
            preferredState: null,
            preferredCity: profile.location || null,
            programmeLevel: profile.level || null,
            preferredCourse: profile.course || null,
            annualTuitionBudget: Number(profile.budget) || null,
            totalBudget: Number(profile.totalBudget) || null,
            accommodationType: profile.accommodation || null,
            accommodationBudget: Number(profile.hostelBudget) || null,
            services: profile.services?.join(',') || null,
            needsScholarship: Boolean(profile.needsScholarship),
          });
          setRecs(recommendations);
          setSavedRecords(candidates.filter((c) => savedIds.includes(c.id)).map((c) => ({ id: c.id, college: c })));
          setSavedCount(savedIds.length);
          setAppCount(0);
          setSchCount(0);
          return;
        }
        setProgress({ currentStep: 'destination', completedSteps: '' });
        setPrefs(null);
        setRecs([]);
        setSavedRecords([]);
        setSavedCount(0);
        setAppCount(0);
        setSchCount(0);
        return;
      }

      const [journey, savedRes, appsRes, schRes, recRes] = await Promise.all([
        api.journey.get(),
        api.colleges.saved(),
        api.applications.list(),
        api.scholarships.tracked(),
        api.colleges.recommendations(),
      ]);
      setProgress(journey.progress);
      setPrefs(journey.preferences);
      if (recRes.status && recRes.status !== 'ok') {
        setRecsNotice(recRes.message || 'No live college records are available right now. Please try again later.');
      } else {
        setRecs(recRes.recommendations);
      }
      setSavedRecords(savedRes.saved.map((item) => ({ id: item.id, college: item.college })));

      setSavedCount(savedRes.saved.length);
      setAppCount(appsRes.applications.filter((a) => !['Accepted', 'Rejected'].includes(a.status)).length);
      setSchCount(schRes.tracked.length);
      if (accountState?.profile) {
        setSharedProfile(accountState.profile as StudentProfile);
        setParentRelationship(accountState.profile.parentRelationship || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your dashboard. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [user, accountState, isLocalDemo]);

  useEffect(() => {
    load();
  }, [load]);

  const unlockedBenefits = new Set([
    ...(sharedProfile?.unlockedBenefits ?? []),
    ...(sharedProfile?.services ?? []),
    ...(sharedProfile?.consultationBooking ? ['counsellor'] : []),
    ...(sharedProfile?.profileEvaluationRequested ? ['profile-evaluation'] : []),
  ]);

  // Recommendations from the server arrive in relevance order. Apply the saved
  // ranking priority before taking the four-card dashboard preview.
  const orderedRecs = applyUniversityPriorityOrder(recs, (rec) => rec.college, sharedProfile);

  // Derive progress from the current profile (same as the sidebar) so a stale
  // or empty saved progress row never shows 0% while the profile is filled in.
  const journeyProfile = sharedProfile
    ? ({
        ...sharedProfile,
        services: Array.isArray(sharedProfile.services) ? sharedProfile.services : [],
        profileFitAnswers: sharedProfile.profileFitAnswers ?? {},
      } as StudentProfile)
    : null;
  const progressSummary = journeyProfile ? getJourneyProgressSummary(journeyProfile, recs.length > 0) : null;
  const completed = new Set<string>(
    progressSummary ? progressSummary.completedKeys : (progress?.completedSteps || '').split(',').filter(Boolean),
  );
  if (!progressSummary && recs.length > 0) completed.add('colleges');
  const nextJourneyStep = progressSummary ? progressSummary.currentStep : progress?.currentStep;
  const totalSteps = JOURNEY_PROGRESS_STEPS.length;
  const completion = progressSummary
    ? progressSummary.percent
    : Math.min(100, Math.round((JOURNEY_PROGRESS_STEPS.filter((step) => completed.has(step.key)).length / totalSteps) * 100));

  const fitAnswers = sharedProfile ? resolveProfileFitAnswers(sharedProfile) : null;
  const fitResult = fitAnswers ? evaluateProfileFit(fitAnswers) : null;

  const stats = [
    { label: 'Recommended universities', value: recs.length, icon: TrendingUp },
    { label: 'Shortlisted universities', value: savedCount, icon: Bookmark },
    { label: 'Free benefits unlocked', value: unlockedBenefits.size, icon: Sparkles },
    { label: 'Applications in progress', value: appCount, icon: ClipboardList },
  ];

  const nextStepsChecklist = [
    {
      label: 'Complete academic profile',
      done: Boolean(sharedProfile?.marks || sharedProfile?.academicDetails?.percentageOrCgpa || sharedProfile?.academicQualification),
      actionLabel: isLocalDemo ? 'Update in chat' : 'Complete profile',
      target: (isLocalDemo ? 'counsellor' : 'profile') as NavKey,
    },
    {
      label: 'Compare shortlisted universities',
      done: (accountState?.comparedCollegeIds?.length ?? 0) >= 2,
      actionLabel: 'Compare now',
      target: (isLocalDemo ? 'counsellor' : 'compare') as NavKey,
    },
    {
      label: 'Explore scholarships',
      done: schCount > 0 || unlockedBenefits.has('scholarship'),
      actionLabel: 'View scholarships',
      target: (isLocalDemo ? 'counsellor' : 'scholarships') as NavKey,
    },
    ...(unlockedBenefits.has('counsellor') || sharedProfile?.consultationBooking
      ? [
          {
            label: 'Book a counsellor consultation',
            done: Boolean(sharedProfile?.consultationBooking),
            actionLabel: sharedProfile?.consultationBooking ? 'Requested' : 'Book free call',
            target: 'counsellor' as NavKey,
          },
        ]
      : []),
  ];

  const firstName = user?.fullName?.split(' ')[0] || 'there';

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl">
        <LoadingState label="Loading your AskJuno Dashboard…" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span>{error}</span>
          <button type="button" onClick={() => void load()} className="shrink-0 font-semibold underline">Retry</button>
        </div>
      )}
      {recsNotice && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span>{recsNotice}</span>
          <button type="button" onClick={() => void load()} className="shrink-0 font-semibold underline">Retry</button>
        </div>
      )}
      {/* Header: My AskJuno Dashboard */}
      <div className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-white via-white to-indigo-50/50 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
              My AskJuno Dashboard
            </p>
            <h1 className="mt-1 text-xl font-semibold text-neutral-800">
              Welcome back, {firstName}
            </h1>
            <p className="mt-1 text-sm text-neutral-500">
              {isLocalDemo
                ? isParent
                  ? 'Your student’s shared demo profile, shortlist, and free benefits are saved in this browser.'
                  : 'Your demo profile, university shortlist, and free benefits are saved in this browser.'
                : 'Your admission journey, saved universities, profile-fit evaluation, and free benefits in one place.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onNavigate('counsellor')}
              className="rounded-full bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              Continue with Juno
            </button>
            {!isLocalDemo && (
              <button
                onClick={() => onNavigate('profile')}
                className="rounded-full border border-neutral-300 bg-white px-5 py-2.5 text-sm font-semibold text-neutral-700 hover:border-indigo-400 hover:text-indigo-600"
              >
                Update my profile
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label} className="p-4">
            <div className="flex items-center justify-between">
              <s.icon className="size-5 text-indigo-500" />
            </div>
            <div className="mt-3 text-2xl font-semibold text-neutral-800">{s.value}</div>
            <div className="text-xs text-neutral-500">{s.label}</div>
          </Card>
        ))}
      </div>

      {/* MY ADMISSION JOURNEY + My Next Steps */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
            MY ADMISSION JOURNEY
          </div>
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-neutral-800">
                {isParent ? "Your student's next education move" : 'Your next education move'}
              </h2>
              <p className="text-xs text-neutral-500">Your progress and recommended next steps</p>
            </div>
            <Badge tone={completion >= 100 ? 'emerald' : 'indigo'}>{completion}% complete</Badge>
          </div>
          <div className="mb-4 h-2 w-full overflow-hidden rounded-full bg-neutral-100">
            <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${completion}%` }} />
          </div>
          <div className="space-y-1.5">
            {JOURNEY_PROGRESS_STEPS.map((step) => {
              const done = completed.has(step.key);
              const isCurrent = !done && nextJourneyStep === step.key;
              return (
                <div key={step.key} className="flex items-center gap-2.5 text-sm">
                  {done ? (
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                  ) : (
                    <Circle className="size-4 shrink-0 text-neutral-300" />
                  )}
                  <span className={done ? 'text-neutral-700' : 'text-neutral-400'}>{step.label}</span>
                  {isCurrent && <Badge tone="indigo">Current</Badge>}
                </div>
              );
            })}
          </div>
          <button
            onClick={() => onNavigate('counsellor')}
            className="mt-4 flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline"
          >
            Continue conversation <ArrowRight className="size-3.5" />
          </button>
        </Card>

        {/* My Next Steps + My Profile */}
        <div className="space-y-6">
          <Card>
            <h2 className="mb-3 font-semibold text-neutral-800">My Next Steps</h2>
            <div className="space-y-2">
              {nextStepsChecklist.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-3 rounded-xl border border-neutral-100 bg-neutral-50/70 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    {item.done ? (
                      <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                    ) : (
                      <Circle className="size-4 shrink-0 text-neutral-300" />
                    )}
                    <span className={`text-sm ${item.done ? 'text-neutral-700 line-through decoration-neutral-300' : 'font-medium text-neutral-800'}`}>
                      {item.label}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.target)}
                    className="shrink-0 text-xs font-semibold text-indigo-600 hover:underline"
                  >
                    {item.actionLabel}
                  </button>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold text-neutral-800">
                {isParent ? 'My Student Profile' : 'My Profile'}
              </h2>
              {!isLocalDemo && (
                <button onClick={() => onNavigate('profile')} className="text-xs font-medium text-indigo-600 hover:underline">
                  Edit
                </button>
              )}
            </div>
            {prefs ? (
              <div className="space-y-1 text-sm">
                {sharedProfile?.studentName && (
                  <PrefRow label={isParent ? "Student's name" : 'Name'} value={sharedProfile.studentName} />
                )}
                {isParent && (sharedProfile?.parentName || user?.fullName) && (
                  <PrefRow label="Parent / guardian" value={sharedProfile?.parentName || user?.fullName || 'Not set'} />
                )}
                {isParent && parentRelationship && <PrefRow label="Relationship" value={parentRelationship} />}
                <PrefRow label="Destination" value={prefs.destination || 'Not set'} />
                <PrefRow label="Country / region" value={formatLocationDisplay(prefs.preferredCountry || prefs.preferredState || prefs.preferredCity || '') || prefs.preferredCountry || prefs.preferredState || prefs.preferredCity || 'Not set'} />
                <PrefRow label="Programme" value={prefs.programmeLevel || 'Not set'} />
                <PrefRow
                  label="Course"
                  value={[prefs.preferredCourse, sharedProfile?.specialization].filter(Boolean).join(' · ') || 'Not set'}
                />
                <PrefRow
                  label="Budget"
                  value={prefs.annualTuitionBudget ? `₹${Number(prefs.annualTuitionBudget).toLocaleString('en-IN')}` : sharedProfile?.needsScholarship ? 'Scholarship / loan focused' : 'Not set'}
                />
                {fitResult && (
                  <PrefRow
                    label="Profile-fit evaluation"
                    value={`${fitResult.specific}/5 details · ${fitResult.label}`}
                  />
                )}
                {sharedProfile?.consultationBooking && (
                  <PrefRow
                    label="Counsellor consultation"
                    value={`Requested (${sharedProfile.consultationBooking.preferredTime})`}
                  />
                )}
              </div>
            ) : (
              <p className="text-sm text-neutral-500">Complete the Juno conversation to populate your academic details and profile-fit evaluation.</p>
            )}
          </Card>
        </div>
      </div>

      {/* My Free Benefits */}
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-indigo-600" />
            <h2 className="font-semibold text-neutral-800">My Free Benefits</h2>
          </div>
          <span className="text-xs text-neutral-500">
            {unlockedBenefits.size === 0 ? 'None unlocked yet' : `${unlockedBenefits.size} unlocked`}
          </span>
        </div>
        {unlockedBenefits.size === 0 ? (
          <p className="text-sm text-neutral-500">
            Free benefits appear here as you unlock them in the conversation.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {DASHBOARD_BENEFITS.filter((benefit) => unlockedBenefits.has(benefit.id)).map((benefit) => {
              const meta = FREE_BENEFITS.find((item) => item.id === benefit.id);
              return (
                <div
                  key={benefit.id}
                  className="flex flex-col justify-between rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-semibold text-neutral-800">{benefit.label}</h3>
                      <Badge tone="emerald">Unlocked</Badge>
                    </div>
                    {meta && (
                      <p className="mt-1.5 text-[11px] leading-relaxed text-neutral-500">
                        {meta.description}
                      </p>
                    )}
                  </div>
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() => onNavigate('counsellor')}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      <CalendarClock className="size-3.5" /> Open in Juno
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* My Shortlist (Saved universities) + Recommended Universities */}
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Heart className="size-4 text-rose-500" />
            <h2 className="font-semibold text-neutral-800">My Shortlist</h2>
          </div>
          {!isLocalDemo && (
            <button onClick={() => onNavigate('colleges')} className="flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline">
              Manage shortlist <ChevronRight className="size-4" />
            </button>
          )}
        </div>
        {savedRecords.length === 0 && recs.length === 0 ? (
          <EmptyState
            icon={<Compass className="size-8" />}
            title="No shortlisted universities yet"
            description="Complete your conversation with Juno to save and compare matching universities."
            action={<button onClick={() => onNavigate('counsellor')} className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Start with Juno</button>}
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {savedRecords.map(({ id: recordId, college: c }) =>
              c ? (
                <div key={c.id} className="rounded-xl border border-rose-100 bg-rose-50/20 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-medium text-neutral-800">{displayUniversityName(c)}</h3>
                    <p className="flex items-center gap-1 text-xs text-neutral-500">
                      <MapPin className="size-3" /> {c.city}, {c.country}
                    </p>
                  </div>
                  <Badge tone="emerald">Shortlisted</Badge>
                </div>
                <p className="mt-2 text-xs text-neutral-600">
                  {prefs?.programmeLevel || c.levels[0]} · {prefs?.preferredCourse || c.courses[0]} · {formatFees(c)}
                </p>
              </div>
              ) : (
                <div key={`unavailable-${recordId}`} className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
                  <h3 className="font-medium text-neutral-800">University details unavailable</h3>
                  <p className="mt-1 text-xs text-neutral-500">Please retry later.</p>
                  <button
                    onClick={() => void retrySaved(recordId)}
                    disabled={retryingIds.has(recordId)}
                    className="mt-2 text-xs font-medium text-indigo-600 hover:underline disabled:opacity-50"
                  >
                    {retryingIds.has(recordId) ? 'Retrying…' : 'Retry'}
                  </button>
                </div>
              )
            )}
            {savedRecords.length === 0 && orderedRecs.slice(0, 4).map((r) => (
              <RecCard key={r.college.id} rec={r} />
            ))}
          </div>
        )}
      </Card>

      {reports.length > 0 && (
        <Card>
          <div className="mb-3 flex items-center gap-2">
            <FileText className="size-4 text-indigo-500" />
            <h2 className="font-semibold text-neutral-800">{isParent ? 'Family and student reports' : 'Your saved reports'}</h2>
          </div>
          <div className="space-y-2">
            {reports.slice(0, 5).map((report) => (
              <div key={report.id} className="flex items-center justify-between gap-3 rounded-lg bg-neutral-50 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-neutral-700">
                    {report.role === 'parent' ? 'Parent view' : 'Student view'} · {report.format.toUpperCase()} report
                  </p>
                  <p className="text-xs text-neutral-500">{new Date(report.createdAt).toLocaleDateString()}</p>
                </div>
                <button
                  type="button"
                  aria-label={`Download saved ${report.format.toUpperCase()} report`}
                  onClick={() => report.format === 'pdf'
                    ? downloadPDF(report.filename, report.content)
                    : downloadCSV(report.filename, report.content)}
                  className="grid size-9 shrink-0 place-items-center rounded-lg border border-neutral-200 bg-white text-neutral-600 hover:border-indigo-300 hover:text-indigo-600"
                >
                  <Download className="size-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Recent activity */}
      <Card>
        <h2 className="mb-4 font-semibold text-neutral-800">Recent Activity</h2>
        <div className="space-y-2">
          {recentActivity(savedCount, recs.length, schCount, appCount, unlockedBenefits.size).map((a, i) => (
            <div key={i} className="flex items-center gap-3 rounded-lg bg-neutral-50 px-3 py-2 text-sm">
              <Clock className="size-4 text-neutral-400" />
              <span className="text-neutral-600">{a}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function PrefRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 border-b border-neutral-100 py-2 last:border-b-0">
      <span className="text-neutral-500">{label}</span>
      <span className="text-right font-medium text-neutral-800">{value}</span>
    </div>
  );
}

function RecCard({ rec }: { rec: Recommendation & { saved: boolean } }) {
  const c = rec.college;
  return (
    <div className="rounded-xl border border-neutral-200 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-medium text-neutral-800">{displayUniversityName(c)}</h3>
          <p className="text-xs text-neutral-500">{c.city}, {c.country}</p>
        </div>
        <Badge tone={rec.eligibilityStatus === 'eligible' ? 'emerald' : rec.eligibilityStatus === 'does_not_meet_published_requirements' ? 'amber' : 'neutral'}>
          {rec.eligibilityStatus === 'eligible'
            ? 'Eligible (published criteria)'
            : rec.eligibilityStatus === 'potentially_eligible'
              ? 'Potentially eligible'
              : rec.eligibilityStatus === 'does_not_meet_published_requirements'
                ? 'Does not meet published requirements'
                : 'Missing eligibility information'}
        </Badge>
      </div>
      <div className="mt-2 flex flex-wrap gap-1 text-xs">
        {c.courses.slice(0, 2).map((course) => (
          <span key={course} className="rounded-md bg-neutral-100 px-2 py-0.5 text-neutral-600">{course}</span>
        ))}
      </div>
      <p className="mt-2 text-xs text-neutral-400">{c.type} · {formatFees(c)}</p>
    </div>
  );
}

function recentActivity(saved: number, recs: number, sch: number, apps: number, benefits: number): string[] {
  const out: string[] = [];
  if (recs > 0) out.push(`Matched ${recs} universities based on your preferences.`);
  if (saved > 0) out.push(`Saved ${saved} ${saved === 1 ? 'university' : 'universities'} to My Shortlist.`);
  if (benefits > 0) out.push(`Unlocked ${benefits} free AskJuno student benefits.`);
  if (sch > 0) out.push(`Tracking ${sch} ${sch === 1 ? 'scholarship' : 'scholarships'} in your dashboard.`);
  if (apps > 0) out.push(`${apps} ${apps === 1 ? 'application' : 'applications'} currently in progress.`);
  if (out.length === 0) out.push('Start your conversation with Juno to unlock personalised insights and free benefits.');
  return out;
}
