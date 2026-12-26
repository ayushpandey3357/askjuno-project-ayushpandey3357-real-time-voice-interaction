// ============================================================================
// ASK JUNO — App shell (guest-first onboarding)
// ============================================================================
// Guest-first flow for logged-out visitors:
//   Landing → Guest Journey (chat + explore) → Signup → Dashboard
// Logged-in users get the sidebar + dashboard screens. All screens connect to
// the backend API (database as source of truth).
// ============================================================================
import { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './lib/auth';
import { api, replayPendingSearch } from './lib/api';
import { getPendingSearch } from './lib/pendingSearch';
import {
  clearCounsellingGateFlag,
  clearPendingCounselling,
  getPendingCounselling,
  type PendingCounselling,
} from './lib/counsellingAccess';
import { MobileNav, NAV_ITEMS, Sidebar, type JourneyStep, type NavKey } from './components/Sidebar';
import { getJourneyProgressSummary } from './lib/journeyProgress';
import { EMPTY_PROFILE_FIT_ANSWERS } from './lib/valueFirst';
import { Landing } from './components/Landing';
import { AuthScreen, hasAuthLink } from './components/AuthScreen';
import { GuestCounsellor } from './components/GuestCounsellor';
import { QuestionnaireFlow } from './components/QuestionnaireFlow';
import { SignupScreen } from './components/SignupScreen';
import { Dashboard } from './components/Dashboard';
import { Profile } from './components/Profile';
import { MyColleges } from './components/MyColleges';
import { Compare } from './components/Compare';
import { ScholarshipsScreen } from './components/ScholarshipsScreen';
import { Applications } from './components/Applications';
import { Documents } from './components/Documents';
import { Settings } from './components/Settings';
import { Counsellor } from './components/Counsellor';
import { DashboardDrawer } from './components/DashboardDrawer';
import { JunoMark } from './components/JunoMark';
import type { StudentProfile } from './types';
import { parseAudienceRole, roleFromGuestData, ROLE_STORAGE_KEY, type AudienceRole } from './lib/roles';

// Account state stores a partial student profile; the journey helpers need the
// full shape, so fill the gaps with empty values.
function withProfileDefaults(profile: Partial<StudentProfile> | null | undefined): StudentProfile {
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
    studentEmail: '', phone: '',
    servicesCompleted: false,
    profileFitAnswers: { ...EMPTY_PROFILE_FIT_ANSWERS },
    ...profile,
    services: Array.isArray(profile?.services) ? profile.services : [],
  };
}

// The signup screen needs a profile prop even when the guest reaches auth from
// the search-limit modal instead of the counselling gate.
function readGuestSignupProfile(): StudentProfile {
  try {
    const raw = localStorage.getItem('askjuno_guest_data');
    if (raw) {
      const stored = JSON.parse(raw) as { profile?: Partial<StudentProfile> } | null;
      if (stored?.profile && typeof stored.profile === 'object') {
        return withProfileDefaults(stored.profile);
      }
    }
  } catch {
    /* fall back to the pending counselling profile or an empty profile */
  }
  const pending = getPendingCounselling();
  return withProfileDefaults(pending?.profile);
}

type GuestView = 'landing' | 'guest' | 'signup' | 'auth';
type View = GuestView | NavKey;

function AppShell() {
  const { user, loading, logout, authError, backendOffline, refresh, accountState, continueInDemoMode } = useAuth();
  // Email links (/verify-email, /reset-password with a token) open the auth screen.
  const [view, setView] = useState<View>(() => (hasAuthLink() ? 'auth' : 'landing'));
  const [dashboardOpen, setDashboardOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [initialPrompt, setInitialPrompt] = useState('');
  const [guestExperience, setGuestExperience] = useState<'questionnaire' | 'chat'>('questionnaire');
  const [audienceRole, setAudienceRole] = useState<AudienceRole>(() =>
    parseAudienceRole(localStorage.getItem(ROLE_STORAGE_KEY)) ??
    roleFromGuestData(localStorage.getItem('askjuno_account_data')) ??
    'student'
  );
  const [roleWasSelected, setRoleWasSelected] = useState(false);
  const activeRole = roleWasSelected
    ? audienceRole
    : accountState?.role ?? user?.role ?? audienceRole;
  const [signupProfile, setSignupProfile] = useState<StudentProfile | null>(null);
  const [guestSearchesUsed, setGuestSearchesUsed] = useState(0);
  const [guestSearchLimitOpen, setGuestSearchLimitOpen] = useState(false);
  const [counsellingGate, setCounsellingGate] = useState<{ profile: StudentProfile; role: AudienceRole } | null>(null);
  const [counsellingResume, setCounsellingResume] = useState<PendingCounselling | null>(null);
  const [pendingSearchLoading, setPendingSearchLoading] = useState(false);
  const [pendingSearchResults, setPendingSearchResults] = useState<any>(null);
  const [pendingSearchError, setPendingSearchError] = useState('');
  const guestSignupPending = !!user && (view === 'signup' || view === 'auth');

  useEffect(() => {
    if (user) {
      setGuestSearchLimitOpen(false);
      setCounsellingGate(null);
      return;
    }
    let cancelled = false;
    const load = () => {
      api.guest.searchStatus()
        .then((status) => {
          if (cancelled) return;
          setGuestSearchesUsed(status.searchesUsed || 0);
          if (!status.authenticated && !status.unlimited && (status.searchesUsed || 0) >= 3) {
            setGuestSearchLimitOpen(true);
          }
        })
        .catch(() => {});
    };
    load();
    const onUpdate = (event: Event) => {
      const detail = (event as CustomEvent).detail as { searchesUsed?: number; searchLimit?: number } | undefined;
      if (typeof detail?.searchesUsed === 'number') {
        setGuestSearchesUsed(detail.searchesUsed);
        const limit = typeof detail.searchLimit === 'number' ? detail.searchLimit : 3;
        if (detail.searchesUsed >= limit) setGuestSearchLimitOpen(true);
      }
    };
    const onLimit = () => setGuestSearchLimitOpen(true);
    window.addEventListener('askjuno:guest-search-updated', onUpdate);
    window.addEventListener('askjuno:guest-search-limit', onLimit);
    return () => {
      cancelled = true;
      window.removeEventListener('askjuno:guest-search-updated', onUpdate);
      window.removeEventListener('askjuno:guest-search-limit', onLimit);
    };
  }, [user]);

  const handleLogout = () => {
    logout();
    setDashboardOpen(false);
    setRoleWasSelected(false);
    setSignupProfile(null);
    setCounsellingGate(null);
    setCounsellingResume(null);
    setView('landing');
  };

  const openGuestConversation = () => {
    setDashboardOpen(false);
    setInitialPrompt('');
    setGuestExperience('chat');
    setView('guest');
  };

  const openGuestAccount = () => {
    setDashboardOpen(false);
    setView('auth');
  };

  const changeAudienceRole = (nextRole: AudienceRole) => {
    setRoleWasSelected(true);
    setAudienceRole(nextRole);
    localStorage.setItem(ROLE_STORAGE_KEY, nextRole);
  };

  if (loading) {
    return (
      <div className="grid min-h-full place-items-center bg-paper">
        <div className="flex items-center gap-3 text-sm text-neutral-400">
          <span className="size-4 animate-pulse rounded-full bg-indigo-400" /> Loading Ask Juno…
        </div>
      </div>
    );
  }

  // Single Ask Juno logo pinned to the top-left of every view. Logged-in users
  // get the sidebar drawer; guests get the dashboard drawer.
  const loggedIn = Boolean(user) && !guestSignupPending;
  const navigationOpen = loggedIn ? sidebarOpen : dashboardOpen;
  const logoButton = (
    <button
      type="button"
      onClick={() => (loggedIn ? setSidebarOpen((o) => !o) : setDashboardOpen((o) => !o))}
      aria-label={navigationOpen ? 'Close navigation' : 'Open Ask Juno navigation'}
      aria-expanded={navigationOpen}
      className="fixed left-3 top-3 z-50 grid size-11 place-items-center rounded-xl border border-neutral-200 bg-white shadow-sm transition hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
    >
      <JunoMark size={26} />
    </button>
  );

  // ---- Logged-in: sidebar + dashboard screens ----
  if (user && !guestSignupPending) {
    const navigate = (k: NavKey) => setView(k);
    const isLocalDemo = user.id.startsWith('local-demo-');
    const visibleKeys: NavKey[] = isLocalDemo ? ['dashboard', 'counsellor'] : NAV_ITEMS.map((item) => item.key);
    const activeView = NAV_ITEMS.some((item) => item.key === view)
      ? view as NavKey
      : 'dashboard';
    const journeyProfile = withProfileDefaults(accountState?.profile);
    const progressSummary = getJourneyProgressSummary(
      journeyProfile,
      (accountState?.recommendationIds?.length ?? 0) > 0,
    );
    const sidebarProgress = {
      completedSteps: progressSummary.completedKeys as JourneyStep[],
      currentStep: progressSummary.currentStep as JourneyStep,
    };
    return (
      <div className="min-h-full bg-paper">
        {logoButton}
        <Sidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          active={activeView}
          onNavigate={navigate}
          onLogout={handleLogout}
          userName={user.fullName}
          visibleKeys={visibleKeys}
          progress={sidebarProgress}
        />
        {(pendingSearchLoading || pendingSearchResults || pendingSearchError) && (
          <div className="fixed right-4 top-16 z-40 w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-4 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-semibold text-neutral-900">Pending search results</h3>
              <button
                type="button"
                onClick={() => {
                  setPendingSearchLoading(false);
                  setPendingSearchResults(null);
                  setPendingSearchError('');
                }}
                className="text-xs text-neutral-500 hover:text-neutral-700"
              >
                Close
              </button>
            </div>
            {pendingSearchLoading && <p className="mt-2 text-sm text-neutral-600">Loading…</p>}
            {pendingSearchError && <p className="mt-2 text-sm text-rose-600">{pendingSearchError}</p>}
            {pendingSearchResults && (
              <div className="mt-2 space-y-1 text-sm text-neutral-700">
                {Array.isArray(pendingSearchResults.items) && pendingSearchResults.items.length > 0 && (
                  <ul className="list-disc pl-5">
                    {pendingSearchResults.items.slice(0, 10).map((item: any, i: number) => (
                      <li key={i}>{item?.name || item?.title || JSON.stringify(item)}</li>
                    ))}
                  </ul>
                )}
                {Array.isArray(pendingSearchResults.scholarships) && pendingSearchResults.scholarships.length > 0 && (
                  <ul className="list-disc pl-5">
                    {pendingSearchResults.scholarships.slice(0, 10).map((item: any, i: number) => (
                      <li key={i}>{item?.name || JSON.stringify(item)}</li>
                    ))}
                  </ul>
                )}
                {((!Array.isArray(pendingSearchResults.items) || pendingSearchResults.items.length === 0) &&
                  (!Array.isArray(pendingSearchResults.scholarships) || pendingSearchResults.scholarships.length === 0)) && (
                  <p className="text-neutral-500">No results found.</p>
                )}
              </div>
            )}
          </div>
        )}
        <main className="min-w-0 pl-16 md:pl-20">
          <MobileNav active={activeView} onNavigate={navigate} visibleKeys={visibleKeys} onLogout={isLocalDemo ? handleLogout : undefined} />
          <div className="min-h-full p-4 sm:p-6 lg:p-8">
            {activeView === 'dashboard' && <Dashboard onNavigate={navigate} />}
            {activeView === 'counsellor' && (isLocalDemo
              ? <GuestCounsellor
                  initialPrompt=""
                  existingAccount
                  role={activeRole}
                  onRoleChange={changeAudienceRole}
                  onSignupReady={() => setView('dashboard')}
                />
              : <Counsellor
                  onNavigate={navigate}
                  role={activeRole}
                  resumeCounselling={counsellingResume ?? undefined}
                  onResumeCounsellingHandled={() => setCounsellingResume(null)}
                />)}
            {!isLocalDemo && activeView === 'profile' && <Profile />}
            {!isLocalDemo && activeView === 'colleges' && <MyColleges onNavigate={navigate} />}
            {!isLocalDemo && activeView === 'compare' && <Compare onNavigate={navigate} />}
            {!isLocalDemo && activeView === 'scholarships' && <ScholarshipsScreen />}
            {!isLocalDemo && activeView === 'applications' && <Applications onNavigate={navigate} />}
            {!isLocalDemo && activeView === 'documents' && <Documents />}
            {!isLocalDemo && activeView === 'settings' && <Settings onLogout={handleLogout} />}
          </div>
        </main>
      </div>
    );
  }

  // ---- Guest-first flow ----
  const startGuest = (role: AudienceRole) => {
    setDashboardOpen(false);
    setRoleWasSelected(true);
    setAudienceRole(role);
    localStorage.setItem(ROLE_STORAGE_KEY, role);
    setInitialPrompt('');
    setGuestExperience('questionnaire');
    setView('guest');
  };

  const onSignupReady = (profile: StudentProfile, _sessionId: string) => {
    setSignupProfile(profile);
    setView('signup');
  };

  const onCounsellingAuthRequired = (state: {
    profile: StudentProfile;
    role: AudienceRole;
  }) => {
    setCounsellingGate({ profile: state.profile, role: state.role });
    setSignupProfile(state.profile);
    setRoleWasSelected(true);
    setAudienceRole(state.role);
  };

  const onLoggedIn = () => {
    const pending = getPendingSearch();
    if (pending) {
      setPendingSearchLoading(true);
      setPendingSearchResults(null);
      setPendingSearchError('');
      void replayPendingSearch().then((data) => {
        setPendingSearchLoading(false);
        if (data) setPendingSearchResults(data);
        else setPendingSearchError('Could not replay the pending search. Please try again.');
      });
    }
    const pendingCounselling = getPendingCounselling();
    if (pendingCounselling) {
      setCounsellingResume(pendingCounselling);
      clearPendingCounselling();
      clearCounsellingGateFlag();
      setCounsellingGate(null);
      setSignupProfile(null);
      setView('counsellor');
      return;
    }
    // The auth user is set; re-render will show the dashboard.
    setView('dashboard');
  };

  const guestDrawer = (
    <DashboardDrawer
      open={dashboardOpen}
      onClose={() => setDashboardOpen(false)}
      user={null}
      accountState={null}
      isGuest
      onContinueChat={openGuestConversation}
      onCompare={openGuestConversation}
      onAccount={openGuestAccount}
    />
  );

  if (view === 'landing') {
    return (
      <>
        {logoButton}
        <Landing
          showBrand={false}
          onStart={startGuest}
          onAccount={() => setView('auth')}
          onOpenDashboard={() => setDashboardOpen(true)}
          authError={authError}
          onRetryAuth={() => void refresh()}
          backendOffline={backendOffline}
          onContinueDemo={() => {
            continueInDemoMode();
            setView('dashboard');
          }}
        />
        {guestDrawer}
      </>
    );
  }

  return (
    <div className="min-h-full bg-paper">
      {logoButton}

      {!user && (
        <div className="fixed right-3 top-3 z-40 rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 shadow-sm">
          {guestSearchesUsed} of 3 free searches used
        </div>
      )}

      {guestSearchLimitOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-neutral-900">You've used all 3 free searches</h2>
            <p className="mt-2 text-sm text-neutral-600">Create an account or log in to continue exploring universities.</p>
            {(() => {
              const pending = getPendingSearch();
              if (!pending) return null;
              return (
                <p className="mt-2 text-xs text-neutral-500">
                  Pending search: {pending.path}
                </p>
              );
            })()}
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => { setGuestSearchLimitOpen(false); setView('auth'); }}
                className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => { setGuestSearchLimitOpen(false); setSignupProfile(readGuestSignupProfile()); setView('signup'); }}
                className="flex-1 rounded-xl border border-neutral-300 px-4 py-2.5 text-sm font-semibold text-neutral-800 hover:bg-neutral-50"
              >
                Create Account
              </button>
            </div>
          </div>
        </div>
      )}

      {view === 'guest' && counsellingGate && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="counselling-auth-title">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 id="counselling-auth-title" className="text-lg font-semibold text-neutral-900">
              Continue your admission journey
            </h2>
            <p className="mt-2 text-sm text-neutral-600">
              Create a free account or log in to continue your personalised admission journey.
            </p>
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => { setView('auth'); }}
                className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => { setSignupProfile(counsellingGate.profile); setView('signup'); }}
                className="flex-1 rounded-xl border border-neutral-300 px-4 py-2.5 text-sm font-semibold text-neutral-800 hover:bg-neutral-50"
              >
                Create Account
              </button>
            </div>
          </div>
        </div>
      )}

      {backendOffline && (
        <div role="status" className="mx-auto mt-4 flex max-w-5xl flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 sm:flex-row sm:items-center sm:justify-between">
          <span>
            The Ask Juno server is not answering right now. Check your connection and try again, or keep exploring as a guest.
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                continueInDemoMode();
                setView('dashboard');
              }}
              className="rounded-full bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Continue in Local Demo Mode
            </button>
            <button type="button" onClick={() => void refresh()} className="text-xs font-semibold underline">
              Retry
            </button>
          </span>
        </div>
      )}

      {authError && (
        <div role="alert" className="mx-auto mt-4 flex max-w-5xl items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span>{authError}</span>
          <button onClick={() => void refresh()} className="shrink-0 font-semibold underline">Retry</button>
        </div>
      )}

      <main className="mx-auto w-full max-w-5xl px-5 py-6 pt-16">
        {view === 'guest' && (guestExperience === 'chat' ? (
          <GuestCounsellor
            initialPrompt={initialPrompt}
            role={activeRole}
            onRoleChange={changeAudienceRole}
            onSignupReady={onSignupReady}
            onCounsellingAuthRequired={onCounsellingAuthRequired}
          />
        ) : (
          <QuestionnaireFlow
            role={activeRole}
            onRoleChange={changeAudienceRole}
            onSignupReady={onSignupReady}
            onBackToStart={() => setView('landing')}
            onOpenChat={() => setGuestExperience('chat')}
          />
        ))}

        {view === 'signup' && signupProfile && (
          <SignupScreen profile={signupProfile} role={activeRole} onLoggedIn={onLoggedIn} />
        )}

        {view === 'auth' && (
          <AuthScreen
            onBack={() => setView('landing')}
            onAuthenticated={onLoggedIn}
            role={activeRole}
            onRoleChange={changeAudienceRole}
          />
        )}
      </main>

      <footer className="px-5 py-4 text-center text-[11px] text-neutral-400">
        University data comes from MeetUniversity and may be incomplete. Missing fields are shown as not available. Confirm current details with each institution.
      </footer>

      {guestDrawer}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
