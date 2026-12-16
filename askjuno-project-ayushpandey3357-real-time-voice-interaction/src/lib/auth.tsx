// ============================================================================
// ASK JUNO — authentication context
// ============================================================================
// Provides the logged-in user + auth actions across the app. Persists the JWT
// in localStorage (the database remains the source of truth for student
// data; the token only carries the session identity).
// ============================================================================
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiError, isBackendUnavailable, setToken, getTokenValue, setUnauthorizedHandler, type AuthUser } from './api';
import { emptyAccountState } from './accountState';
import type { AccountState, StudentProfile } from '../types';

const DEMO_USER_KEY = 'askjuno_demo_user';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  authError: string;
  backendOffline: boolean;
  accountState: AccountState | null;
  login: (email: string, password: string) => Promise<void>;
  register: (
    fullName: string,
    email: string,
    password: string,
    role?: 'student' | 'parent',
    state?: AccountState,
  ) => Promise<AuthUser>;
  saveAccountState: (state: AccountState) => Promise<AccountState>;
  mergeAccountState: (state: AccountState) => Promise<AccountState>;
  logout: () => void;
  refresh: () => Promise<void>;
  continueInDemoMode: (fullName?: string, email?: string) => AuthUser;
  setUser: (u: AuthUser | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const [backendOffline, setBackendOffline] = useState(false);
  const [accountState, setAccountState] = useState<AccountState | null>(null);

  const refresh = useCallback(async () => {
    const storedDemoUser = localStorage.getItem(DEMO_USER_KEY);
    if (storedDemoUser) {
      try {
        const demoUser = JSON.parse(storedDemoUser) as AuthUser;
        if (!demoUser.id.startsWith('local-demo-') || !demoUser.email || !demoUser.fullName) {
          throw new Error('Invalid local profile');
        }
        setUser(demoUser);
        const rawData = localStorage.getItem('askjuno_account_data');
        const saved = rawData ? JSON.parse(rawData) as Partial<AccountState> : {};
        setAccountState({
          ...emptyAccountState(saved.role === 'parent' ? 'parent' : 'student'),
          ...saved,
          role: saved.role === 'parent' ? 'parent' : 'student',
        });
        setAuthError('');
        setBackendOffline(false);
      } catch {
        setAuthError('Your local demo profile could not be read. You can continue as a guest.');
      }
      setLoading(false);
      return;
    }
    if (!getTokenValue()) {
      setUser(null);
      setAccountState(null);
      setAuthError('');
      setBackendOffline(false);
      setLoading(false);
      return;
    }
    try {
      const res = await api.auth.me();
      if (res.success && res.user) {
        setUser(res.user);
        setAccountState(res.accountState ?? emptyAccountState(res.user.role));
        setAuthError('');
        setBackendOffline(false);
      } else {
        setUser(null);
        setAccountState(null);
        setToken(null);
        setAuthError('');
      }
    } catch (error) {
      setUser(null);
      setAccountState(null);
      if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)) {
        // Stale or invalid saved token: drop it and tell the user plainly.
        setToken(null);
        setAuthError('Your session has expired. Please sign in again.');
        setBackendOffline(false);
      } else if (isBackendUnavailable(error)) {
        // Backend is offline. Keep the token for a later retry, but do not
        // show an alarming error to guests who are just exploring.
        setAuthError('');
        setBackendOffline(true);
      } else {
        setAuthError('Could not verify your saved session. Check your connection and retry.');
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Any authenticated request that answers 401 means the token expired or was
  // replaced. Clear the session so the app returns to the signed-out state.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setToken(null);
      localStorage.removeItem(DEMO_USER_KEY);
      setUser(null);
      setAccountState(null);
      setBackendOffline(false);
      setAuthError('Your session has expired. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.auth.login({ email, password });
    if (!res.success || !res.token || !res.user) throw new Error(res.error || 'Login failed.');
    setToken(res.token);
    setUser(res.user);
    setAccountState(res.accountState ?? emptyAccountState(res.user.role));
    setAuthError('');
    setBackendOffline(false);
  }, []);

  const register = useCallback(async (
    fullName: string,
    email: string,
    password: string,
    role: 'student' | 'parent' = 'student',
    state?: AccountState,
  ) => {
    const res = await api.auth.register({ fullName, email, password, role, accountState: state });
    if (!res.success || !res.token || !res.user) throw new Error(res.error || 'Registration failed.');
    setToken(res.token);
    setUser(res.user);
    setAccountState(res.accountState ?? state ?? emptyAccountState(role));
    setAuthError('');
    setBackendOffline(false);
    return res.user;
  }, []);

  const saveAccountState = useCallback(async (state: AccountState) => {
    const result = await api.account.saveState(state);
    setAccountState(result.state);
    return result.state;
  }, []);

  const mergeAccountState = useCallback(async (state: AccountState) => {
    const result = await api.account.mergeState(state);
    setAccountState(result.state);
    return result.state;
  }, []);

  const logout = useCallback(() => {
    if (getTokenValue()) api.auth.logout().catch(() => {});
    localStorage.removeItem(DEMO_USER_KEY);
    localStorage.removeItem('askjuno_compare');
    setToken(null);
    setUser(null);
    setAccountState(null);
    setAuthError('');
    setBackendOffline(false);
  }, []);

  // Fallback when the backend is unreachable: keep the guest's profile,
  // shortlist, comparison IDs and conversation on this device and let them
  // continue as a local demo user.
  const continueInDemoMode = useCallback((fullName?: string, email?: string): AuthUser => {
    let guestData: Record<string, unknown> = {};
    try {
      const raw = localStorage.getItem('askjuno_guest_data') ?? localStorage.getItem('askjuno_account_data');
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          guestData = parsed as Record<string, unknown>;
        }
      }
    } catch {
      /* keep whatever can be recovered */
    }

    const profile = (guestData.profile && typeof guestData.profile === 'object'
      ? guestData.profile
      : {}) as Partial<StudentProfile>;
    const role: 'student' | 'parent' = guestData.role === 'parent' ? 'parent' : 'student';
    const stringIds = (value: unknown) =>
      Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

    let conversation: AccountState['conversation'] = [];
    try {
      const rawConversation = localStorage.getItem('askjuno_guest_conversation');
      if (rawConversation) {
        const parsed: unknown = JSON.parse(rawConversation);
        if (Array.isArray(parsed)) conversation = parsed as AccountState['conversation'];
      }
    } catch {
      /* conversation is optional */
    }

    const demoUser: AuthUser = {
      id: `local-demo-${window.crypto?.randomUUID?.() ?? Date.now().toString(36)}`,
      fullName:
        fullName?.trim() ||
        profile.studentName?.trim() ||
        profile.parentName?.trim() ||
        'Guest Explorer',
      email: email?.trim() || profile.studentEmail?.trim() || 'demo@askjuno.local',
      profileImage: null,
      isVerified: false,
      createdAt: new Date().toISOString(),
      role,
    };

    const savedState: AccountState = {
      ...emptyAccountState(role),
      profile,
      savedCollegeIds: stringIds(guestData.savedCollegeIds),
      comparedCollegeIds: stringIds(guestData.comparedCollegeIds).slice(-3),
      recommendationIds: stringIds(guestData.recommendationIds),
      conversation,
    };

    localStorage.setItem(DEMO_USER_KEY, JSON.stringify(demoUser));
    localStorage.setItem(
      'askjuno_account_data',
      JSON.stringify({
        ...guestData,
        profile: savedState.profile,
        role,
        savedCollegeIds: savedState.savedCollegeIds,
        comparedCollegeIds: savedState.comparedCollegeIds,
        recommendationIds: savedState.recommendationIds,
      }),
    );
    setToken(null);
    setUser(demoUser);
    setAccountState(savedState);
    setAuthError('');
    setBackendOffline(false);
    return demoUser;
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, authError, backendOffline, accountState, login, register, saveAccountState, mergeAccountState, logout, refresh, continueInDemoMode, setUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
