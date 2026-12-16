// ============================================================================
// ASK JUNO — Counsellor wrapper
// ============================================================================
// Bridges the self-contained ChatCounsellor chat to the persistent backend.
// Loads saved preferences/profile from the database on mount, shows a
// "Welcome back" resume prompt when prior progress exists, and persists every
// completed step back to the database so the journey survives logout.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, RotateCcw, Sparkles } from 'lucide-react';
import { ChatCounsellor } from './ChatCounsellor';
import { api, type StudentProfileData, type PreferencesData } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Card, Button } from './ui';
import type { StudentProfile } from '../types';
import type { NavKey } from './Sidebar';
import { JOURNEY_PROGRESS_STEPS, getCompletedJourneySteps, getNextJourneyStep } from '../lib/journey';
import type { AccountState } from '../types';
import type { AudienceRole } from '../lib/roles';
import type { SavedReport } from '../lib/reportHistory';

function emptyProfile(): StudentProfile {
  return {
    destination: '', location: '', level: '', course: '', budget: '',
    budgetCurrency: 'INR', totalBudget: '', hostelBudget: '',
    needsScholarship: false, marks: '', marksUploaded: false,
    extractedMarks: '', marksVerified: false, accommodation: '',
    examName: '', passingYear: '', entranceScore: '',
    studentName: '', studentEmail: '', phone: '', services: [],
  };
}

// Map backend records → frontend StudentProfile (the chat's working shape).
function toProfile(
  p: StudentProfileData | null,
  pre: PreferencesData | null,
  userName: string,
  role: AudienceRole,
  savedProfile?: Partial<StudentProfile>,
): StudentProfile {
  const base = emptyProfile();
  if (pre) {
    base.destination = (pre.destination || '') as StudentProfile['destination'];
    base.location = pre.preferredCountry || pre.preferredState || pre.preferredCity || '';
    base.level = (pre.programmeLevel || '') as StudentProfile['level'];
    base.course = (pre.preferredCourse || '') as StudentProfile['course'];
    base.budget = pre.annualTuitionBudget != null ? pre.annualTuitionBudget : '';
    base.totalBudget = pre.totalBudget != null ? pre.totalBudget : '';
    base.hostelBudget = pre.accommodationBudget != null ? pre.accommodationBudget : '';
    base.accommodation = (pre.accommodationType || '') as StudentProfile['accommodation'];
    if (pre.services) base.services = pre.services.split(',').filter(Boolean);
    base.needsScholarship = pre.needsScholarship;
  }
  if (p) {
    base.marks = p.marks != null ? p.marks : '';
    base.examName = p.examinationName || '';
    base.passingYear = p.passingYear || '';
    base.entranceScore = p.entranceScore != null ? p.entranceScore : '';
    base.marksUploaded = true;
  }
  if (role === 'parent') base.parentName = userName;
  else base.studentName = userName;
  return { ...base, ...savedProfile };
}

// Persist the chat profile → backend (profile + preferences).
async function persistProfile(profile: StudentProfile) {
  try {
    // Keep fields the chat does not edit (phone, qualification, city/state).
    // Sending empty values here used to wipe details saved on the profile page.
    await api.profile.update({
      phone: profile.phone || null,
      highestQualification: profile.academicQualification || null,
      examinationName: profile.examName || null,
      marks: profile.marks ? Number(profile.marks) : null,
      passingYear: profile.passingYear || null,
      entranceExam: profile.examName || null,
      entranceScore: profile.entranceScore ? Number(profile.entranceScore) : null,
    });
    await api.profile.updatePreferences({
      destination: profile.destination || null,
      // The chat's location answer is a country/region for Abroad (or Both).
      preferredCountry: profile.destination === 'Abroad' || profile.destination === 'Both'
        ? (profile.location || null)
        : undefined,
      programmeLevel: profile.level || null,
      preferredCourse: profile.course || null,
      annualTuitionBudget: profile.budget ? Number(profile.budget) : null,
      totalBudget: profile.totalBudget ? Number(profile.totalBudget) : null,
      accommodationType: profile.accommodation || null,
      accommodationBudget: profile.hostelBudget ? Number(profile.hostelBudget) : null,
      services: profile.services.length ? profile.services.join(',') : null,
      needsScholarship: profile.needsScholarship,
    });
  } catch {
    /* persist in background; don't block the chat */
  }
}

// Compute the journey's completed-steps string from the profile.
function completedStepsFor(profile: StudentProfile): string {
  return getCompletedJourneySteps(profile).join(',');
}

// The chat's internal step labels → backend step keys.
function nextStepKey(profile: StudentProfile): string {
  return getNextJourneyStep(profile);
}

export function Counsellor({
  onNavigate,
  role = 'student',
}: {
  onNavigate: (k: NavKey) => void;
  role?: AudienceRole;
}) {
  const { user, accountState, saveAccountState } = useAuth();
  const [loading, setLoading] = useState(true);
  const [accountSaveError, setAccountSaveError] = useState('');
  const [profile, setProfile] = useState<StudentProfile>(() => ({
    ...emptyProfile(),
    ...accountState?.profile,
  }));
  const [saved, setSaved] = useState<Set<string>>(() => new Set(accountState?.savedCollegeIds ?? []));
  const [compareIds, setCompareIds] = useState<string[]>(accountState?.comparedCollegeIds ?? []);
  const [restoredState, setRestoredState] = useState<AccountState | null>(accountState);
  const [hasPrior, setHasPrior] = useState(false);
  const [resumeMode, setResumeMode] = useState(false);
  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapshotRef = useRef<AccountState>(accountState ?? {
    version: 1,
    role,
    profile: {},
    savedCollegeIds: [],
    comparedCollegeIds: [],
    recommendationIds: [],
    conversation: [],
    reportHistory: [],
    documentMetadata: [],
  });
  const roleRef = useRef(role);
  const persistChainRef = useRef<Promise<unknown>>(Promise.resolve());

  const queueSnapshotSave = useCallback((patch: Partial<AccountState>) => {
    snapshotRef.current = {
      ...snapshotRef.current,
      ...patch,
      profile: patch.profile ?? snapshotRef.current.profile,
    };
    if (persistTimer.current) clearTimeout(persistTimer.current);
    persistTimer.current = setTimeout(() => {
      persistTimer.current = null;
      const stateToSave = snapshotRef.current;
      persistChainRef.current = persistChainRef.current
        .catch(() => undefined)
        .then(() => saveAccountState(stateToSave))
        .then(() => setAccountSaveError(''))
        .catch(() => setAccountSaveError('Your account changes could not be saved. Check your connection and retry.'));
    }, 700);
  }, [saveAccountState]);

  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  // Load saved journey on mount.
  useEffect(() => {
    let cancelled = false;
    Promise.all([api.journey.get(), api.account.state()]).then(([res, stateRes]) => {
      if (cancelled) return;
      const restored = stateRes.state;
      snapshotRef.current = restored;
      setRestoredState(restored);
      const loaded = toProfile(
        res.profile,
        res.preferences,
        user?.fullName || '',
        roleRef.current,
        restored?.profile,
      );
      const hasProgress = !!(
        res.progress &&
        (res.progress.completedSteps || '').split(',').filter(Boolean).length > 0
      );
      if (hasProgress || hasAnyAnswer(loaded)) {
        setHasPrior(true);
        setProfile(loaded);
      }
      if (restored) {
        setSaved(new Set(restored.savedCollegeIds));
        setCompareIds(restored.comparedCollegeIds);
      }
      setLoading(false);
    }).catch(() => { setLoading(false); });
    return () => { cancelled = true; };
  }, [user]);

  useEffect(() => {
    if (!user || loading) return;
    queueSnapshotSave({ role, profile });
  }, [profile, role, user, loading, queueSnapshotSave]);

  useEffect(() => {
    if (!user || loading) return;
    queueSnapshotSave({ savedCollegeIds: [...saved] });
  }, [saved, user, loading, queueSnapshotSave]);

  useEffect(() => () => {
    if (!persistTimer.current) return;
    clearTimeout(persistTimer.current);
    const stateToSave = snapshotRef.current;
    persistChainRef.current = persistChainRef.current
      .catch(() => undefined)
      .then(() => saveAccountState(stateToSave))
      .catch((error: unknown) => {
        console.error('Could not save the latest Ask Juno account state.', error);
      });
  }, [saveAccountState]);

  // Debounced persistence: whenever the profile changes, save to the backend.
  useEffect(() => {
    if (!user) return;
    if (persistTimer.current) clearTimeout(persistTimer.current);
    persistTimer.current = setTimeout(() => {
      persistProfile(profile);
      const steps = completedStepsFor(profile);
      api.journey.save({ currentStep: nextStepKey(profile), completedSteps: steps, journeyStatus: 'in_progress' }).catch(() => {});
    }, 600);
    return () => { if (persistTimer.current) clearTimeout(persistTimer.current); };
  }, [profile, user]);

  if (loading) {
    return <div className="mx-auto max-w-3xl"><div className="py-10 text-center text-sm text-neutral-400">Loading your journey…</div></div>;
  }

  // "Welcome back" resume prompt when prior progress exists.
  if (hasPrior && !resumeMode) {
    const completedKeys = new Set<string>(getCompletedJourneySteps(profile));
    const steps = Math.min(
      JOURNEY_PROGRESS_STEPS.length,
      JOURNEY_PROGRESS_STEPS.filter((step) => completedKeys.has(step.key)).length
        + ((snapshotRef.current.recommendationIds?.length ?? 0) > 0 ? 1 : 0),
    );
    return (
      <div className="mx-auto max-w-xl">
        <Card className="p-8 text-center">
          <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-full bg-indigo-50 text-indigo-600">
            <Sparkles className="size-7" />
          </div>
          <h1 className="text-xl font-semibold text-neutral-800">Welcome back!</h1>
          <p className="mt-2 text-sm text-neutral-500">
            Your admission preferences are saved. We've saved {steps} of your journey steps — pick up where you left off or update your details.
          </p>
          <div className="mt-6 flex flex-col gap-3">
            <Button onClick={() => setResumeMode(true)}>
              Continue my journey <ArrowRight className="size-4" />
            </Button>
            <Button variant="secondary" onClick={() => onNavigate('profile')}>
              <RotateCcw className="size-4" /> Update my preferences
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl">
      {accountSaveError && (
        <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <span>{accountSaveError}</span>
          <button type="button" className="shrink-0 font-semibold underline" onClick={() => queueSnapshotSave({})}>
            Retry
          </button>
        </div>
      )}
      <ChatCounsellor
        profile={profile}
        setProfile={setProfile}
        saved={saved}
        setSaved={setSaved}
        initialMessages={restoredState?.conversation}
        onMessagesChange={(conversation) => {
          const knownDocuments = new Map(
            snapshotRef.current.documentMetadata.map((document) => [`${document.name}:${document.type}`, document]),
          );
          for (const message of conversation) {
            if (!message.attachment) continue;
            const key = `${message.attachment.name}:${message.attachment.type}`;
            if (!knownDocuments.has(key)) {
              knownDocuments.set(key, {
                name: message.attachment.name,
                type: message.attachment.type,
                createdAt: new Date().toISOString(),
              });
            }
          }
          queueSnapshotSave({
            conversation,
            documentMetadata: [...knownDocuments.values()].slice(-100),
          });
        }}
        onReportSaved={(report: SavedReport) => queueSnapshotSave({
          reportHistory: [...snapshotRef.current.reportHistory.filter((item) => item.id !== report.id), report],
        })}
        onRecommendationsReady={(recommendations) => queueSnapshotSave({
          recommendationIds: recommendations.map(({ college }) => college.id),
        })}
        onOpenDetails={() => onNavigate('colleges')}
        onOpenCompare={(colleges) => {
          const next = [...new Set([...compareIds, ...colleges.map(({ id }) => id)])].slice(-3);
          setCompareIds(next);
          queueSnapshotSave({ comparedCollegeIds: next });
          onNavigate('compare');
        }}
        onOpenScholarships={() => onNavigate('scholarships')}
        role={role}
      />
    </div>
  );
}

function hasAnyAnswer(p: StudentProfile): boolean {
  return !!(p.destination || p.location || p.level || p.course || p.budget || p.accommodation || p.marks || p.services.length);
}
