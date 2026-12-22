// ============================================================================
// ASK JUNO — Signup Screen (after recommendations, guest-first flow)
// ============================================================================
// Shown when a guest chooses to save their plan, unlock profile evaluation,
// track scholarships, or access another account-required feature. Collects
// account credentials (prefilled from guest details) and migrates the guest
// session into the new account. Also supports existing-user login with a
// guest-data merge prompt.
// ============================================================================
import { useState } from 'react';
import { Mail, Lock, User, Phone, ShieldCheck, Sparkles, AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { isBackendUnavailable } from '../lib/api';
import { Button } from './ui';
import type { StudentProfile } from '../types';
import type { AudienceRole } from '../lib/roles';
import { clearGuestAccountData, hasGuestAccountData, readGuestAccountState } from '../lib/accountState';
import { getPendingCounselling } from '../lib/counsellingAccess';

type Mode = 'signup' | 'login';

export function SignupScreen({
  profile,
  role,
  onLoggedIn,
}: {
  profile: StudentProfile;
  role: AudienceRole;
  onLoggedIn: () => void;
}) {
  const { register, login, mergeAccountState, backendOffline, continueInDemoMode } = useAuth();
  const [mode, setMode] = useState<Mode>('signup');

  // Signup fields (prefilled from guest details).
  const [fullName, setFullName] = useState(role === 'parent' ? profile.parentName || '' : profile.studentName || '');
  const [email, setEmail] = useState(profile.studentEmail || '');
  const [phone, setPhone] = useState(profile.phone || '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(false);

  // Login fields.
  const [loginEmail, setLoginEmail] = useState(profile.studentEmail || '');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  // Merge state after login.
  const [showMerge, setShowMerge] = useState(false);
  const [merging, setMerging] = useState(false);
  const [guestState, setGuestState] = useState<ReturnType<typeof readGuestAccountState> | null>(null);

  const submitSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    setOffline(false);
    if (!fullName.trim()) return setError('Please enter your full name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Please enter a valid email address.');
    if (!password) return setError('Password is required.');
    if (password.length < 6) return setError('Password must be at least 6 characters.');
    if (password !== confirm) return setError('Passwords do not match.');
    if (!agreed) return setError('Please accept the Terms and Privacy Policy.');

    setLoading(true);
    try {
      const state = readGuestAccountState(role, profile);
      await register(fullName.trim(), email.trim(), password, role, state);
      clearGuestAccountData();
      onLoggedIn();
    } catch (err) {
      setOffline(isBackendUnavailable(err));
      setError(err instanceof Error ? err.message : 'Signup failed. Your guest data is preserved.');
    } finally {
      setLoading(false);
    }
  };

  const continueLocally = () => {
    continueInDemoMode(fullName, email);
    onLoggedIn();
  };

  const submitLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loginLoading) return;
    setLoginError('');
    setOffline(false);
    if (!loginEmail.trim()) return setLoginError('Email address is required.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginEmail.trim())) return setLoginError('Please enter a valid email address.');
    if (!loginPassword) return setLoginError('Password is required.');
    setLoginLoading(true);
    try {
      await login(loginEmail.trim(), loginPassword);
      const localState = readGuestAccountState(role, profile);
      if (getPendingCounselling() && hasGuestAccountData(localState)) {
        await mergeAccountState(localState);
        clearGuestAccountData();
        setLoginLoading(false);
        onLoggedIn();
        return;
      }
      setLoginLoading(false);
      if (hasGuestAccountData(localState)) {
        setGuestState(localState);
        setShowMerge(true);
      } else {
        onLoggedIn();
      }
    } catch (err) {
      setLoginLoading(false);
      setOffline(isBackendUnavailable(err));
      setLoginError(err instanceof Error ? err.message : 'Sign in failed. Please try again.');
    }
  };

  const doMerge = async () => {
    setMerging(true);
    try {
      if (!guestState) return;
      await mergeAccountState(guestState);
      clearGuestAccountData();
      setShowMerge(false);
      onLoggedIn();
    } catch (err) {
      setMerging(false);
      setLoginError(err instanceof Error ? err.message : 'Merge failed.');
    }
  };

  const discardGuest = () => {
    clearGuestAccountData();
    setShowMerge(false);
    onLoggedIn();
  };

  return (
    <div className="mx-auto max-w-lg">
      {/* Header */}
      <div className="mb-6 text-center">
        <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-indigo-50 text-indigo-600">
          <Sparkles className="size-6" />
        </div>
        <h1 className="text-xl font-semibold text-neutral-800">Save your Ask Juno plan</h1>
        <p className="mt-2 text-sm leading-relaxed text-neutral-500">
          Create an account to keep your answers, unlock your dashboard, and continue your admission journey anytime.
        </p>
      </div>

      {backendOffline && (
        <div role="status" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <p>
            The Ask Juno server is not answering right now. Your guest profile, shortlist, comparisons, benefits and consultation
            requests are kept on this device. Check your connection and try again, or continue in local demo mode.
          </p>
          <button
            type="button"
            onClick={continueLocally}
            className="mt-2 rounded-full bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Continue in Local Demo Mode
          </button>
        </div>
      )}

      {/* Mode toggle */}
      <div className="mb-5 flex rounded-full bg-neutral-100 p-0.5">
        <button
          onClick={() => setMode('signup')}
          className={`flex-1 rounded-full px-4 py-2 text-sm font-medium transition ${mode === 'signup' ? 'bg-white text-indigo-600 shadow-sm' : 'text-neutral-500'}`}
        >
          Create account
        </button>
        <button
          onClick={() => setMode('login')}
          className={`flex-1 rounded-full px-4 py-2 text-sm font-medium transition ${mode === 'login' ? 'bg-white text-indigo-600 shadow-sm' : 'text-neutral-500'}`}
        >
          Login
        </button>
      </div>

      {mode === 'signup' ? (
                    <form onSubmit={submitSignup} noValidate className="space-y-4">
          <Field label="Full name" icon={<User className="size-4" />}>
            <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your full name" className="w-full bg-transparent text-sm outline-none" />
          </Field>
          <Field label="Email address" icon={<Mail className="size-4" />}>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="w-full bg-transparent text-sm outline-none" />
          </Field>
          <Field label="Phone (optional)" icon={<Phone className="size-4" />}>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91…" className="w-full bg-transparent text-sm outline-none" />
          </Field>
          <>
              <Field label="Password" icon={<Lock className="size-4" />}>
                <div className="flex w-full items-center gap-2">
                  <input type={showPassword ? 'text' : 'password'} autoComplete="new-password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" className="w-full bg-transparent text-sm outline-none" />
                  <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="text-neutral-400 hover:text-indigo-600">
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </Field>
              <Field label="Confirm password" icon={<Lock className="size-4" />}>
                <div className="flex w-full items-center gap-2">
                  <input type={showConfirm ? 'text' : 'password'} autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Re-enter password" className="w-full bg-transparent text-sm outline-none" />
                  <button type="button" onClick={() => setShowConfirm((v) => !v)} aria-label={showConfirm ? 'Hide password' : 'Show password'} className="text-neutral-400 hover:text-indigo-600">
                    {showConfirm ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </Field>
          </>

          {/* Terms */}
          <label className="flex items-start gap-2 text-xs text-neutral-500">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-4 rounded accent-indigo-600" />
            <span>I agree to the Terms of Service and Privacy Policy.</span>
          </label>

          {error && <p className="flex items-center gap-1.5 text-sm text-rose-600"><AlertTriangle className="size-4" /> {error}</p>}
          {offline && (
            <Button variant="secondary" className="w-full" onClick={continueLocally}>
              Continue in Local Demo Mode
            </Button>
          )}

          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? 'Creating account…' : 'Create My Account'}
          </Button>

          <p className="text-center text-sm text-neutral-500">
            Already have an account?{' '}
            <button onClick={() => setMode('login')} className="font-medium text-indigo-600 hover:underline">Login</button>
          </p>
        </form>
      ) : (
        <div className="space-y-4">
          {!showMerge ? (
            <form onSubmit={submitLogin} noValidate className="space-y-4">
              <Field label="Email" icon={<Mail className="size-4" />}>
                <input type="email" required value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} placeholder="you@example.com" className="w-full bg-transparent text-sm outline-none" />
              </Field>
              <Field label="Password" icon={<Lock className="size-4" />}>
                <div className="flex w-full items-center gap-2">
                  <input type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} placeholder="••••••••" className="w-full bg-transparent text-sm outline-none" />
                  <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="text-neutral-400 hover:text-indigo-600">
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </Field>
              {loginError && <p className="flex items-center gap-1.5 text-sm text-rose-600"><AlertTriangle className="size-4" /> {loginError}</p>}
              {offline && (
                <Button variant="secondary" className="w-full" onClick={continueLocally}>
                  Continue in Local Demo Mode
                </Button>
              )}
              <Button type="submit" className="w-full" disabled={loginLoading}>
                {loginLoading ? 'Signing in…' : 'Sign in'}
              </Button>
              <p className="text-center text-sm text-neutral-500">
                New here?{' '}
                <button onClick={() => setMode('signup')} className="font-medium text-indigo-600 hover:underline">Create an account</button>
              </p>
            </form>
          ) : (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 size-5 text-amber-600" />
                <div>
                  <h3 className="font-semibold text-neutral-800">Merge your guest assessment?</h3>
                  <p className="mt-1 text-sm text-neutral-600">
                    We found a guest assessment with your saved preferences, colleges and recommendations. Would you like to merge it into your existing account? Your current data will not be overwritten.
                  </p>
                  <div className="mt-4 flex gap-2">
                    <Button onClick={doMerge} disabled={merging}>
                      {merging ? 'Merging…' : 'Merge guest data'}
                    </Button>
                    <Button variant="secondary" onClick={discardGuest} disabled={merging}>
                      Discard guest data
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Field({ label, icon, children }: { label: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-neutral-500">{label}</span>
      <div className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-100">
        <span className="text-neutral-400">{icon}</span>
        {children}
      </div>
    </label>
  );
}
