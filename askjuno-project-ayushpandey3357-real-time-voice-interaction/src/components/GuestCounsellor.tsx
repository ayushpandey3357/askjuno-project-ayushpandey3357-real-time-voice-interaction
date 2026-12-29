// ============================================================================
// ASK JUNO — Guest Counsellor (guest-first onboarding, no auth required)
// ============================================================================
// Keeps the guest exploration in local browser storage until the user chooses
// to create an account.
// ============================================================================
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ChatCounsellor } from './ChatCounsellor';
import { GuestExplore } from './GuestExplore';
import type { ConversationEntry, Recommendation, StudentProfile } from '../types';
import { getNextJourneyStep, type JourneyStep } from '../lib/journey';
import {
  getPendingCounselling,
  markCounsellingGateRequired,
  needsCounsellingAuth,
  readStoredGuestConversation,
  savePendingCounselling,
} from '../lib/counsellingAccess';
import { getColleges } from '../lib/collegeService';
import { recommend } from '../lib/recommender';
import { applyUniversityPriorityOrder } from '../lib/universityRanking';
import type { AudienceRole } from '../lib/roles';
import { ROLE_STORAGE_KEY } from '../lib/roles';
import { EMPTY_PROFILE_FIT_ANSWERS } from '../lib/valueFirst';
import { academicScorePercent } from '../lib/academicLevel';

const SESSION_KEY = 'askjuno_guest_session';
const SESSION_DATA_KEY = 'askjuno_guest_data';

function emptyProfile(): StudentProfile {
  return {
    destination: '', location: '', level: '', course: '', budget: '',
    specialization: '', specializationSkipped: false,
    academicQualification: '', qualificationSkipped: false,
    careerInterest: '', careerInterestSkipped: false,
    budgetCurrency: 'INR', totalBudget: '', hostelBudget: '',
    needsScholarship: false, marks: '', marksUploaded: false,
    extractedMarks: '', marksVerified: false, accommodation: '',
    examName: '', passingYear: '', entranceScore: '',
    studentName: '', parentName: '', parentRelationship: '',
    studentEmail: '', phone: '', services: [],
    servicesCompleted: false,
    profileFitAnswers: { ...EMPTY_PROFILE_FIT_ANSWERS },
  };
}

interface StoredGuestState {
  profile: StudentProfile;
  role?: AudienceRole;
  savedCollegeIds: string[];
  comparedCollegeIds: string[];
  recommendationIds: string[];
}

function createLocalSessionId(): string {
  const existing = localStorage.getItem(SESSION_KEY);
  if (existing?.startsWith('local-')) return existing;
  const id = `local-${window.crypto.randomUUID?.() ?? Date.now().toString(36)}`;
  localStorage.setItem(SESSION_KEY, id);
  return id;
}

function readGuestState(): StoredGuestState | null {
  const raw = localStorage.getItem(SESSION_DATA_KEY);
  if (!raw) return null;
  const stored = JSON.parse(raw) as Partial<StoredGuestState>;
  if (!stored.profile || typeof stored.profile !== 'object') {
    throw new Error('Saved guest preferences could not be read.');
  }
  return {
    profile: { ...emptyProfile(), ...stored.profile, services: Array.isArray(stored.profile.services) ? stored.profile.services : [] },
    savedCollegeIds: Array.isArray(stored.savedCollegeIds) ? stored.savedCollegeIds.filter((id): id is string => typeof id === 'string') : [],
    comparedCollegeIds: Array.isArray(stored.comparedCollegeIds) ? stored.comparedCollegeIds.filter((id): id is string => typeof id === 'string').slice(0, 3) : [],
    recommendationIds: Array.isArray(stored.recommendationIds) ? stored.recommendationIds.filter((id): id is string => typeof id === 'string') : [],
  };
}

function saveGuestState(profile: StudentProfile, saved: Set<string>, compare: string[], recIds: string[], role: AudienceRole): void {
  const serialized = JSON.stringify({
    profile,
    role,
    savedCollegeIds: [...saved],
    comparedCollegeIds: compare.slice(0, 3),
    recommendationIds: recIds,
  } satisfies StoredGuestState);
  localStorage.setItem(SESSION_DATA_KEY, serialized);
  if (localStorage.getItem('askjuno_demo_user')) {
    localStorage.setItem('askjuno_account_data', serialized);
  }
  localStorage.setItem(ROLE_STORAGE_KEY, role);
}

async function restoreStoredRecommendations(stored: StoredGuestState): Promise<Recommendation[]> {
  if (stored.recommendationIds.length === 0) return [];
  const colleges = await getColleges({
    destination: stored.profile.destination || 'Both',
    location: stored.profile.location,
    level: stored.profile.level,
    course: stored.profile.course,
    budget: Number(stored.profile.budget) || 0,
    marks: academicScorePercent(stored.profile) ?? undefined,
  });
  const ranked = recommend(colleges, stored.profile);
  const byId = new Map(ranked.map((recommendation) => [recommendation.college.id, recommendation]));
  const restored = stored.recommendationIds
    .map((id) => byId.get(id))
    .filter((recommendation): recommendation is Recommendation => recommendation !== undefined);
  // Persisted ids are stored in their old order. Re-apply the saved priority so
  // a refresh cannot undo ranking order in the guest exploration view.
  return applyUniversityPriorityOrder(restored, (recommendation) => recommendation.college, stored.profile);
}

export function GuestCounsellor({
  initialPrompt,
  onSignupReady,
  existingAccount = false,
  role,
  onRoleChange,
  onCounsellingAuthRequired,
}: {
  initialPrompt: string;
  onSignupReady: (profile: StudentProfile, sessionId: string) => void;
  existingAccount?: boolean;
  role: AudienceRole;
  onRoleChange: (role: AudienceRole) => void;
  onCounsellingAuthRequired?: (state: {
    profile: StudentProfile;
    role: AudienceRole;
    conversation: ConversationEntry[];
    nextStep: JourneyStep;
  }) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<StudentProfile>(emptyProfile());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [recs, setRecs] = useState<Recommendation[]>([]);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showExplore, setShowExplore] = useState(false);
  const [detailsCollegeId, setDetailsCollegeId] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState('');
  const [pendingRole, setPendingRole] = useState<AudienceRole | null>(null);
  const profileRef = useRef(profile);
  const roleRef = useRef(role);
  const onCounsellingAuthRequiredRef = useRef(onCounsellingAuthRequired);
  const gateNotifiedRef = useRef(false);
  const sessionIdRef = useRef<string>('');
  const storedStateRef = useRef<StoredGuestState | null>(null);
  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  roleRef.current = role;
  onCounsellingAuthRequiredRef.current = onCounsellingAuthRequired;

  const recommendationIdsForSave = () =>
    recs.length > 0
      ? recs.map((recommendation) => recommendation.college.id)
      : storedStateRef.current?.recommendationIds ?? [];

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      try {
        sessionIdRef.current = createLocalSessionId();
        const stored = readGuestState();
        if (stored) {
          storedStateRef.current = stored;
          profileRef.current = stored.profile;
          setProfile(stored.profile);
          setSaved(new Set(stored.savedCollegeIds));
          setCompareIds(stored.comparedCollegeIds);
          if (stored.recommendationIds.length) {
            const restored = await restoreStoredRecommendations(stored);
            if (!cancelled) setRecs(restored);
          }
        }
      } catch (error) {
        if (!cancelled && !(error && typeof error === 'object' && 'status' in error && (error as { status?: number }).status === 429)) {
          setSessionError(error instanceof Error ? error.message : 'Could not load your saved guest session.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void init();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!sessionIdRef.current) return;
    if (persistTimer.current) clearTimeout(persistTimer.current);
    persistTimer.current = setTimeout(() => {
      try {
        saveGuestState(profile, saved, compareIds, recommendationIdsForSave(), role);
        setSessionError('');
      } catch {
        setSessionError('Your browser could not save the latest changes. Check local storage availability and retry.');
      }
    }, 600);
    return () => { if (persistTimer.current) clearTimeout(persistTimer.current); };
  }, [profile, saved, compareIds, recs, role]);

  const handleRecommendations = (newRecs: Recommendation[]) => {
    setRecs(newRecs);
  };

  const notifyCounsellingGate = (
    gateProfile: StudentProfile,
    conversation: ConversationEntry[],
    nextStep: JourneyStep,
  ) => {
    if (existingAccount || gateNotifiedRef.current) return;
    gateNotifiedRef.current = true;
    try {
      saveGuestState(
        gateProfile,
        saved,
        compareIds,
        recommendationIdsForSave(),
        roleRef.current,
      );
      localStorage.setItem('askjuno_guest_conversation', JSON.stringify(conversation));
      setSessionError('');
    } catch {
      setSessionError('Your browser could not save the latest changes. Check local storage availability and retry.');
    }
    savePendingCounselling({
      profile: gateProfile,
      role: roleRef.current,
      conversation,
      nextStep,
    });
    markCounsellingGateRequired();
    onCounsellingAuthRequiredRef.current?.({
      profile: gateProfile,
      role: roleRef.current,
      conversation,
      nextStep,
    });
  };

  useEffect(() => {
    if (loading || existingAccount) return;
    if (gateNotifiedRef.current) return;
    if (!needsCounsellingAuth(profile, false)) return;
    const pending = getPendingCounselling();
    const conversation = pending && pending.conversation.length > 0
      ? pending.conversation
      : readStoredGuestConversation();
    notifyCounsellingGate(profile, conversation, getNextJourneyStep(profile));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, existingAccount, profile]);

  const handleComplete = (finalProfile: StudentProfile) => {
    try {
      saveGuestState(finalProfile, saved, compareIds, recommendationIdsForSave(), role);
      setSessionError('');
    } catch {
      setSessionError('Your browser could not save the latest changes. Check local storage availability and retry.');
      return;
    }
    onSignupReady(finalProfile, sessionIdRef.current);
  };

  const retry = async () => {
    try {
      sessionIdRef.current = sessionIdRef.current || createLocalSessionId();
      const stored = storedStateRef.current;
      saveGuestState(profileRef.current, saved, compareIds, recommendationIdsForSave(), role);
      setSessionError('');
      if (stored && stored.recommendationIds.length > 0 && recs.length === 0) {
        const restored = await restoreStoredRecommendations(stored);
        setRecs(restored);
      }
    } catch (error) {
      setSessionError(
        error instanceof Error && error.message
          ? error.message
          : 'Your browser could not save the latest changes. Check local storage availability and retry.',
      );
    }
  };

  if (loading) {
    return <div className="mx-auto max-w-3xl py-16 text-center text-sm text-neutral-400">Loading your session…</div>;
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={() => setPendingRole(role === 'student' ? 'parent' : 'student')}
          className="rounded-full border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600"
        >
          Switch to {role === 'student' ? 'Parent' : 'Student'} perspective
        </button>
        {showExplore ? (
          <button
            onClick={() => setShowExplore(false)}
            className="flex items-center gap-1.5 rounded-full border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600"
          >
            <ArrowLeft className="size-3.5" /> Back to chat
          </button>
        ) : recs.length > 0 ? (
          <button
            onClick={() => setShowExplore(true)}
            className="flex items-center gap-1.5 rounded-full border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600"
          >
            See college options
          </button>
        ) : null}
      </div>

      {sessionError && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span>{sessionError}</span>
          <button
            onClick={() => void retry()}
            className="shrink-0 font-medium underline"
          >
            Retry
          </button>
        </div>
      )}

      {pendingRole && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-neutral-900/40 p-4" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="role-switch-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="role-switch-title" className="text-lg font-semibold text-neutral-800">Switch to the {pendingRole} perspective?</h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">
              Your student's admissions profile, saved colleges, and conversation stay in place. Juno will adjust how it speaks with you and ask only for parent details that are still missing.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setPendingRole(null)} className="rounded-full border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700">
                Keep current role
              </button>
              <button
                type="button"
                onClick={() => {
                  onRoleChange(pendingRole);
                  setPendingRole(null);
                }}
                className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Continue as {pendingRole === 'parent' ? 'Parent' : 'Student'}
              </button>
            </div>
          </section>
        </div>
      )}

      <div className={showExplore ? 'hidden' : ''}>
        <ChatCounsellor
          initialPrompt={initialPrompt}
          profile={profile}
          setProfile={(nextProfile) => {
            profileRef.current = nextProfile;
            setProfile(nextProfile);
          }}
          saved={saved}
          setSaved={setSaved}
          onOpenDetails={(college) => {
            setDetailsCollegeId(college.id);
            setShowExplore(true);
          }}
          onOpenCompare={(cs) => {
            const ids = cs.map((c) => c.id);
            setCompareIds((prev) => Array.from(new Set([...prev, ...ids])).slice(-3));
            setShowExplore(true);
          }}
          onOpenScholarships={() => setShowExplore(true)}
          mode="guest"
          role={role}
          existingAccount={existingAccount}
          onComplete={handleComplete}
          onRecommendationsReady={handleRecommendations}
          onReset={() => {
            setRecs([]);
            setShowExplore(false);
          }}
          deferInitialRecommendations={showExplore}
          counsellingLocked={!existingAccount && needsCounsellingAuth(profile, false)}
          onCounsellingAuthRequired={({ profile: gateProfile, conversation, nextStep }) =>
            notifyCounsellingGate(gateProfile, conversation, nextStep)
          }
        />
      </div>
      <div className={showExplore ? '' : 'hidden'}>
        <GuestExplore
          key={detailsCollegeId ?? 'all-colleges'}
          recommendations={recs}
          profile={profile}
          focusCollegeId={detailsCollegeId}
          saved={saved}
          onToggleSave={(id) =>
            setSaved((s) => {
              const n = new Set(s);
              if (n.has(id)) n.delete(id);
              else n.add(id);
              return n;
            })
          }
          compareIds={compareIds}
          onToggleCompare={(id) => setCompareIds((previous) =>
            previous.includes(id)
              ? previous.filter((compareId) => compareId !== id)
              : previous.length < 3 ? [...previous, id] : previous
          )}
          onClearCompare={() => setCompareIds([])}
          onStartSignup={() => handleComplete(profile)}
          existingAccount={existingAccount}
          role={role}
        />
      </div>

    </div>
  );
}
