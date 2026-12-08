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
import { MobileNav, NAV_ITEMS, Sidebar, type NavKey } from './components/Sidebar';
import { Landing } from './components/Landing';
import { AuthScreen } from './components/AuthScreen';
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

type GuestView = 'landing' | 'guest' | 'signup' | 'auth';
type View = GuestView | NavKey;

function AppShell() {
  const { user, loading, logout, authError, backendOffline, refresh, accountState, continueInDemoMode } = useAuth();
  const [view, setView] = useState<View>('landing');
  const [dashboardOpen, setDashboardOpen] = useState(false);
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

  // ---- Logged-in: sidebar + dashboard screens ----
  if (user && !guestSignupPending) {
    const navigate = (k: NavKey) => setView(k);
    const isLocalDemo = user.id.startsWith('local-demo-');
    const visibleKeys: NavKey[] = isLocalDemo ? ['dashboard', 'counsellor'] : NAV_ITEMS.map((item) => item.key);
    const activeView = NAV_ITEMS.some((item) => item.key === view)
      ? view as NavKey
      : 'dashboard';
    return (
      <div className="flex min-h-full bg-paper md:h-full">
        <Sidebar
          active={activeView}
          onNavigate={navigate}
          onLogout={handleLogout}
          userName={user.fullName}
          visibleKeys={visibleKeys}
          onBrandClick={() => setView('dashboard')}
        />
        <main className="min-w-0 flex-1 overflow-y-auto">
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
        <Landing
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
      <header className="border-b border-neutral-200 bg-white/80 backdrop-blur sticky top-0 z-10">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-3.5">
          <button
            type="button"
            onClick={() => setDashboardOpen(true)}
            aria-label="Open Ask Juno Dashboard"
            className="group flex items-center gap-2.5 rounded-full py-1 pr-3 text-left transition hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
          >
            <span className="transition group-hover:brightness-110">
              <JunoMark size={32} />
            </span>
            <span className="text-left">
              <span className="block font-serif text-base leading-none group-hover:text-indigo-700">Ask Juno</span>
              <span className="block text-[11px] text-neutral-500">AI admission guidance</span>
            </span>
          </button>
        </div>
      </header>

      {backendOffline && (
        <div role="status" className="mx-auto mt-4 flex max-w-5xl flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 sm:flex-row sm:items-center sm:justify-between">
          <span>
            Backend server is offline. You can keep exploring as a guest, or start it with{' '}
            <code className="rounded bg-amber-100 px-1 py-0.5 text-[12px]">npm run server</code>.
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

      <main className="mx-auto w-full max-w-5xl px-5 py-6">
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
