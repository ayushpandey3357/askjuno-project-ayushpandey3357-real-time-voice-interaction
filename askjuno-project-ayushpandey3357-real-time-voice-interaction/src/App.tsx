// ============================================================================
// ASK JUNO — App shell (guest-first onboarding)
// ============================================================================
// Guest-first flow for logged-out visitors:
//   Landing → Guest Journey (chat + explore) → Signup → Dashboard
// Logged-in users get the sidebar + dashboard screens. All screens connect to
// the backend API (database as source of truth).
// ============================================================================
import { useState } from 'react';
import { AuthProvider, useAuth } from './lib/auth';
import { MobileNav, NAV_ITEMS, Sidebar, type JourneyStep, type NavKey } from './components/Sidebar';
import { JOURNEY_PROGRESS_STEPS, getCompletedJourneySteps, getNextJourneyStep } from './lib/journey';
import { EMPTY_PROFILE_FIT_ANSWERS } from './lib/valueFirst';
import { Landing } from './components/Landing';
import { AuthScreen, hasAuthLink } from './components/AuthScreen';
import { GuestCounsellor } from './components/GuestCounsellor';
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

type GuestView = 'landing' | 'guest' | 'signup' | 'auth';
type View = GuestView | NavKey;

function AppShell() {
  const { user, loading, logout, authError, backendOffline, refresh, accountState, continueInDemoMode } = useAuth();
  // Email links (/verify-email, /reset-password with a token) open the auth screen.
  const [view, setView] = useState<View>(() => (hasAuthLink() ? 'auth' : 'landing'));
  const [dashboardOpen, setDashboardOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [initialPrompt, setInitialPrompt] = useState('');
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
  const guestSignupPending = !!user && (view === 'signup' || view === 'auth');

  const handleLogout = () => {
    logout();
    setDashboardOpen(false);
    setRoleWasSelected(false);
    setSignupProfile(null);
    setView('landing');
  };

  const openGuestConversation = () => {
    setDashboardOpen(false);
    setInitialPrompt('');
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
    const completedKeys = new Set<string>(getCompletedJourneySteps(journeyProfile));
    if ((accountState?.recommendationIds?.length ?? 0) > 0) completedKeys.add('colleges');
    const sidebarProgress = {
      completedSteps: JOURNEY_PROGRESS_STEPS
        .map((step) => step.key)
        .filter((key) => completedKeys.has(key)) as JourneyStep[],
      currentStep: getNextJourneyStep(journeyProfile) as JourneyStep,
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
              : <Counsellor onNavigate={navigate} role={activeRole} />)}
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
    setView('guest');
  };

  const onSignupReady = (profile: StudentProfile, _sessionId: string) => {
    setSignupProfile(profile);
    setView('signup');
  };

  const onLoggedIn = () => {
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
        {view === 'guest' && (
          <GuestCounsellor
            initialPrompt={initialPrompt}
            role={activeRole}
            onRoleChange={changeAudienceRole}
            onSignupReady={onSignupReady}
          />
        )}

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
        Ask Juno’s sample college information is illustrative. Confirm current details with each college.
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
