// ============================================================================
// ASK JUNO — authentication screens (login / register / reset)
// ============================================================================
import { useEffect, useState } from 'react';
import { Mail, Lock, User, ArrowLeft, Sparkles } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api, isBackendUnavailable } from '../lib/api';
import { Button } from './ui';
import { clearGuestAccountData, hasGuestAccountData, readGuestAccountState } from '../lib/accountState';
import type { AccountState } from '../types';

type Mode = 'login' | 'register' | 'forgot' | 'reset' | 'verify';
type AuthLink = { mode: 'verify' | 'reset'; token: string };

// Links sent by email open /verify-email?token=... or /reset-password?token=...
// on the site; Vercel serves the app for both, and the app shows the right form.
function readAuthLink(): AuthLink | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.replace(/\/+$/, '');
  const token = new URLSearchParams(window.location.search).get('token');
  if (!token) return null;
  if (path === '/verify-email') return { mode: 'verify', token };
  if (path === '/reset-password') return { mode: 'reset', token };
  return null;
}

export function hasAuthLink(): boolean {
  return readAuthLink() !== null;
}

export function AuthScreen({
  onBack,
  onAuthenticated,
  role,
  onRoleChange,
}: {
  onBack: () => void;
  onAuthenticated: () => void;
  role: 'student' | 'parent';
  onRoleChange: (role: 'student' | 'parent') => void;
}) {
  const [link] = useState<AuthLink | null>(() => readAuthLink());
  const [mode, setMode] = useState<Mode>(link ? link.mode : 'login');
  const { backendOffline, continueInDemoMode } = useAuth();
  useEffect(() => {
    if (!link) return;
    if (link.mode === 'reset') sessionStorage.setItem('askjuno_reset_token', link.token);
    // Drop the token from the address bar so a reload does not reuse it.
    window.history.replaceState({}, '', '/');
  }, [link]);
  return (
    <div className="grid min-h-full lg:grid-cols-2">
      {/* Left brand panel */}
      <div className="relative hidden bg-neutral-900 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-indigo-500 font-serif text-lg text-white">J</div>
          <span className="font-serif text-lg font-semibold text-white">Ask Juno</span>
        </div>
        <div>
          <h2 className="font-serif text-3xl font-semibold leading-tight text-white">
            Your personal AI admission counsellor.
          </h2>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-neutral-300">
            Build a persistent admission profile, get honest college recommendations,
            track applications and scholarships — all in one secure account.
          </p>
          <div className="mt-8 flex flex-wrap gap-2">
            {['Persistent profile', 'Illustrative college examples', 'Secure account', 'Downloadable reports'].map((t) => (
              <span key={t} className="rounded-full border border-neutral-700 bg-neutral-800 px-3 py-1 text-xs text-neutral-300">
                {t}
              </span>
            ))}
          </div>
        </div>
        <p className="text-xs text-neutral-500">By signing up you agree to our Terms. Your data is private to your account.</p>
      </div>

      {/* Right form panel */}
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <button onClick={onBack} className="mb-6 flex items-center gap-1.5 text-sm text-neutral-500 hover:text-indigo-600">
            <ArrowLeft className="size-4" /> Back
          </button>

          {backendOffline && (
            <div role="status" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <p>
                Backend server is offline. You can continue in local demo mode, or start the server with{' '}
                <code className="rounded bg-amber-100 px-1 py-0.5 text-[12px]">npm run server</code>.
              </p>
              <button
                type="button"
                onClick={() => {
                  continueInDemoMode();
                  onAuthenticated();
                }}
                className="mt-2 rounded-full bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Continue in Local Demo Mode
              </button>
            </div>
          )}

          {mode === 'login' && <LoginForm role={role} onSwitch={(m) => setMode(m)} onAuthenticated={onAuthenticated} />}
          {mode === 'register' && <RegisterForm role={role} onRoleChange={onRoleChange} onSwitch={(m) => setMode(m)} onAuthenticated={onAuthenticated} />}
          {mode === 'forgot' && <ForgotForm onSwitch={(m) => setMode(m)} />}
          {mode === 'reset' && <ResetForm initialToken={link?.mode === 'reset' ? link.token : undefined} onSwitch={(m) => setMode(m)} />}
          {mode === 'verify' && link?.mode === 'verify' && <VerifyForm token={link.token} onSwitch={(m) => setMode(m)} />}
        </div>
      </div>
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

function LoginForm({
  role,
  onSwitch,
  onAuthenticated,
}: {
  role: 'student' | 'parent';
  onSwitch: (m: Mode) => void;
  onAuthenticated: () => void;
}) {
  const { login, mergeAccountState, continueInDemoMode } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(false);
  const [guestState, setGuestState] = useState<AccountState | null>(null);
  const [merging, setMerging] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password);
      const localState = readGuestAccountState(role);
      if (hasGuestAccountData(localState)) setGuestState(localState);
      else onAuthenticated();
    } catch (err) {
      setOffline(isBackendUnavailable(err));
      setError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <div className="mb-6 flex items-center gap-2">
        <Sparkles className="size-5 text-indigo-500" />
        <h1 className="text-xl font-semibold text-neutral-800">Welcome back</h1>
      </div>
      {guestState ? (
        <div className="rounded-2xl border border-indigo-100 bg-indigo-50 p-5">
          <h2 className="font-semibold text-neutral-800">Merge this device’s guest exploration?</h2>
          <p className="mt-2 text-sm text-neutral-600">Your saved profile, conversation, comparisons, and reports will be added without replacing information already in your account.</p>
          {error && <p role="alert" className="mt-3 text-sm text-rose-600">{error}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button disabled={merging} onClick={async () => {
              setMerging(true);
              setError('');
              try {
                await mergeAccountState(guestState);
                clearGuestAccountData();
                onAuthenticated();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Could not merge guest data.');
                setMerging(false);
              }
            }}>{merging ? 'Merging…' : 'Merge guest data'}</Button>
            <Button variant="secondary" disabled={merging} onClick={() => {
              clearGuestAccountData();
              onAuthenticated();
            }}>Discard guest data</Button>
          </div>
        </div>
      ) : (
        <>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Email" icon={<Mail className="size-4" />}>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com" className="w-full bg-transparent text-sm outline-none" />
            </Field>
            <Field label="Password" icon={<Lock className="size-4" />}>
              <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••" className="w-full bg-transparent text-sm outline-none" />
            </Field>
            {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
            {offline && (
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => {
                  continueInDemoMode(undefined, email);
                  onAuthenticated();
                }}
              >
                Continue in Local Demo Mode
              </Button>
            )}
            <div className="flex justify-end">
              <button type="button" onClick={() => onSwitch('forgot')} className="text-xs font-medium text-indigo-600 hover:underline">
                Forgot password?
              </button>
            </div>
            <Button type="submit" className="w-full" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'}</Button>
          </form>
          <p className="mt-6 text-center text-sm text-neutral-500">
            No account?{' '}
            <button type="button" onClick={() => onSwitch('register')} className="font-medium text-indigo-600 hover:underline">
              Create one
            </button>
          </p>
        </>
      )}
    </div>
  );
}

function RegisterForm({
  role,
  onRoleChange,
  onSwitch,
  onAuthenticated,
}: {
  role: 'student' | 'parent';
  onRoleChange: (role: 'student' | 'parent') => void;
  onSwitch: (m: Mode) => void;
  onAuthenticated: () => void;
}) {
  const { register, continueInDemoMode } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const state = readGuestAccountState(role);
      await register(fullName, email, password, role, hasGuestAccountData(state) ? state : undefined);
      clearGuestAccountData();
      setDone(true);
    } catch (err) {
      setOffline(isBackendUnavailable(err));
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  if (done) {
    return (
      <div className="text-center">
        <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-emerald-50 text-emerald-600">✓</div>
        <h1 className="text-xl font-semibold text-neutral-800">Account created</h1>
        <p className="mt-2 text-sm text-neutral-500">
          Your account and selected admission perspective have been saved. You can return and sign in with this email and password.
        </p>
        <Button className="mt-6 w-full" onClick={onAuthenticated}>Continue to Ask Juno</Button>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6 flex items-center gap-2">
        <Sparkles className="size-5 text-indigo-500" />
        <h1 className="text-xl font-semibold text-neutral-800">Create your account</h1>
      </div>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Full name" icon={<User className="size-4" />}>
          <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)}
            placeholder="Your full name" className="w-full bg-transparent text-sm outline-none" />
        </Field>
        <Field label="Email" icon={<Mail className="size-4" />}>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com" className="w-full bg-transparent text-sm outline-none" />
        </Field>
        <fieldset>
          <legend className="mb-1.5 block text-xs font-medium text-neutral-500">Account perspective</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['student', 'parent'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={role === value}
                onClick={() => onRoleChange(value)}
                className={`rounded-xl border px-3 py-2 text-sm font-medium capitalize ${
                  role === value ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-neutral-200 text-neutral-600'
                }`}
              >
                {value}
              </button>
            ))}
          </div>
        </fieldset>
        <Field label="Password" icon={<Lock className="size-4" />}>
          <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 6 characters" className="w-full bg-transparent text-sm outline-none" />
        </Field>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        {offline && (
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => {
              continueInDemoMode(fullName, email);
              onAuthenticated();
            }}
          >
            Continue in Local Demo Mode
          </Button>
        )}
        <Button type="submit" className="w-full">{loading ? 'Creating…' : 'Create account'}</Button>
      </form>
      <p className="mt-6 text-center text-sm text-neutral-500">
        Already have an account?{' '}
        <button onClick={() => onSwitch('login')} className="font-medium text-indigo-600 hover:underline">
          Sign in
        </button>
      </p>
    </div>
  );
}

function ForgotForm({ onSwitch }: { onSwitch: (m: Mode) => void }) {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api.auth.forgotPassword(email);
      setMessage(res.message || 'If an account exists, a reset link has been sent.');
      if (res.resetToken) {
        onSwitch('reset');
        sessionStorage.setItem('askjuno_reset_token', res.resetToken);
      }
    } catch {
      setMessage('If an account exists, a reset link has been sent.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <h1 className="mb-6 text-xl font-semibold text-neutral-800">Reset password</h1>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email" icon={<Mail className="size-4" />}>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com" className="w-full bg-transparent text-sm outline-none" />
        </Field>
        {message && <p className="text-sm text-emerald-600">{message}</p>}
        <Button type="submit" className="w-full">{loading ? 'Sending…' : 'Send reset link'}</Button>
      </form>
      <p className="mt-6 text-center text-sm text-neutral-500">
        <button onClick={() => onSwitch('login')} className="font-medium text-indigo-600 hover:underline">
          Back to sign in
        </button>
      </p>
    </div>
  );
}

function VerifyForm({ token, onSwitch }: { token: string; onSwitch: (m: Mode) => void }) {
  const [status, setStatus] = useState<'idle' | 'checking' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const verify = async () => {
    setStatus('checking');
    setMessage('');
    try {
      const res = await api.auth.verifyEmail(token);
      if (res.success) setStatus('done');
      else {
        setStatus('error');
        setMessage(res.message || 'Verification failed.');
      }
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'Verification failed.');
    }
  };

  if (status === 'done') {
    return (
      <div className="text-center">
        <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-emerald-50 text-emerald-600">✓</div>
        <h1 className="text-xl font-semibold text-neutral-800">Email verified</h1>
        <p className="mt-2 text-sm text-neutral-500">Your email address is confirmed. You can sign in now.</p>
        <Button className="mt-6 w-full" onClick={() => onSwitch('login')}>Sign in</Button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-2 text-xl font-semibold text-neutral-800">Confirm your email</h1>
      <p className="mb-6 text-sm text-neutral-500">Press the button to confirm this email address for your Ask Juno account.</p>
      {message && <p role="alert" className="mb-3 text-sm text-rose-600">{message}</p>}
      <Button className="w-full" disabled={status === 'checking'} onClick={() => void verify()}>
        {status === 'checking' ? 'Checking…' : 'Verify my email'}
      </Button>
      <p className="mt-6 text-center text-sm text-neutral-500">
        <button type="button" onClick={() => onSwitch('login')} className="font-medium text-indigo-600 hover:underline">
          Back to sign in
        </button>
      </p>
    </div>
  );
}

function ResetForm({ initialToken, onSwitch }: { initialToken?: string; onSwitch: (m: Mode) => void }) {
  const [token, setToken] = useState(initialToken || sessionStorage.getItem('askjuno_reset_token') || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.auth.resetPassword(token, password);
      if (res.success) {
        sessionStorage.removeItem('askjuno_reset_token');
        setDone(true);
      }
      else setError(res.message || 'Reset failed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed.');
    }
  };

  if (done) {
    return (
      <div className="text-center">
        <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-emerald-50 text-emerald-600">✓</div>
        <h1 className="text-xl font-semibold text-neutral-800">Password reset</h1>
        <p className="mt-2 text-sm text-neutral-500">Your password has been updated.</p>
        <Button className="mt-6 w-full" onClick={() => onSwitch('login')}>Sign in</Button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-6 text-xl font-semibold text-neutral-800">New password</h1>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Reset token" icon={<Lock className="size-4" />}>
          <input required value={token} onChange={(e) => setToken(e.target.value)}
            placeholder="Paste your reset token" className="w-full bg-transparent text-sm outline-none" />
        </Field>
        <Field label="New password" icon={<Lock className="size-4" />}>
          <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 6 characters" className="w-full bg-transparent text-sm outline-none" />
        </Field>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <Button type="submit" className="w-full">Reset password</Button>
      </form>
      <p className="mt-6 text-center text-sm text-neutral-500">
        <button onClick={() => onSwitch('login')} className="font-medium text-indigo-600 hover:underline">
          Back to sign in
        </button>
      </p>
    </div>
  );
}
