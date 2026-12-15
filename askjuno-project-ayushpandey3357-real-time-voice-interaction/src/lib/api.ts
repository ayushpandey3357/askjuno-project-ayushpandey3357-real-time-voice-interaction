// ============================================================================
// ASK JUNO — API client
// ============================================================================
// Thin fetch wrapper that injects the auth token, unwraps JSON, and throws on
// non-2xx responses with the server error message. Used by all screens.
// ============================================================================

import type {
  AccountState,
  College,
  Recommendation,
  ApplicationStatus,
  AcademicDocument,
} from '../types';
import { API_BASE } from './apiBase';

const BASE = API_BASE;

function getToken() {
  return localStorage.getItem('askjuno_token');
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem('askjuno_token', token);
  else localStorage.removeItem('askjuno_token');
}

export function getTokenValue(): string | null {
  return getToken();
}

export const OFFLINE_MESSAGE =
  'The server is not answering right now. Wait a moment and try again, or continue in local demo mode.';

// A free-hosted API sleeps when idle and can take up to a minute to wake. While
// it wakes, the gateway answers 502/503/504. Retry those (and network errors)
// for about 80 seconds before telling the user the server is offline.
const WAKE_RETRY_DELAYS_MS = [2000, 4000, 6000, 10000, 15000, 20000, 25000];
const GATEWAY_DOWN = new Set([502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithWakeRetry(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const canRetry = attempt < WAKE_RETRY_DELAYS_MS.length;
    try {
      const res = await fetch(url, init);
      if (!GATEWAY_DOWN.has(res.status) || !canRetry) return res;
    } catch (error) {
      if (!canRetry) throw error;
    }
    await sleep(WAKE_RETRY_DELAYS_MS[attempt]);
  }
}

export class ApiError extends Error {
  status: number;
  offline: boolean;
  constructor(message: string, status: number, offline = false) {
    super(message);
    this.status = status;
    this.offline = offline;
  }
}

/** True when a request failed because the backend could not be reached. */
export function isBackendUnavailable(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.offline || error.status === 0 || error.status === 502 || error.status === 503 || error.status === 504)
  );
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetchWithWakeRetry(`${BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    // Network failure (server not running, dev proxy target down, etc.).
    throw new ApiError(OFFLINE_MESSAGE, 0, true);
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON */
  }

  if (!res.ok) {
    const offline = GATEWAY_DOWN.has(res.status);
    let message = offline ? OFFLINE_MESSAGE : `Request failed (${res.status})`;
    if (data && typeof data === 'object' && 'error' in data) {
      const err = (data as { error?: unknown }).error;
      if (typeof err === 'string' && err && !offline) message = err;
    }
    throw new ApiError(message, res.status, offline);
  }
  return data as T;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  profileImage: string | null;
  isVerified: boolean;
  createdAt: string;
  role?: 'student' | 'parent';
}

export interface AuthResult {
  success: boolean;
  token?: string;
  user?: AuthUser;
  verificationToken?: string;
  message?: string;
  error?: string;
  accountState?: AccountState;
}

export const api = {
  auth: {
    register: (body: {
      fullName: string;
      email: string;
      password: string;
      role?: 'student' | 'parent';
      accountState?: AccountState;
    }) =>
      request<AuthResult>('POST', '/auth/register', body),
    login: (body: { email: string; password: string }) =>
      request<AuthResult>('POST', '/auth/login', body),
    logout: () => request<{ success: boolean }>('POST', '/auth/logout'),
    me: () => request<{ success: boolean; user: AuthUser; accountState?: AccountState }>('GET', '/auth/me'),
    verifyEmail: (token: string) =>
      request<{ success: boolean; message?: string }>('POST', '/auth/verify-email', { token }),
    forgotPassword: (email: string) =>
      request<{ success: boolean; message?: string; resetToken?: string }>('POST', '/auth/forgot-password', { email }),
    resetPassword: (token: string, newPassword: string) =>
      request<{ success: boolean; message?: string }>('POST', '/auth/reset-password', { token, newPassword }),
  },

  account: {
    state: () =>
      request<{ success: boolean; state: AccountState }>('GET', '/account/state'),
    saveState: (state: AccountState) =>
      request<{ success: boolean; state: AccountState }>('PUT', '/account/state', { state }),
    mergeState: (state: AccountState) =>
      request<{ success: boolean; state: AccountState }>('POST', '/account/state/merge', { state }),
    saveComparedCollegeIds: (ids: string[]) =>
      request<{ success: boolean; state: AccountState }>('PUT', '/account/compared-colleges', { ids }),
  },

  profile: {
    get: () =>
      request<{
        success: boolean;
        profile: StudentProfileData | null;
        preferences: PreferencesData | null;
        progress: JourneyProgress | null;
      }>('GET', '/profile'),
    update: (body: Record<string, unknown>) =>
      request<{ success: boolean; profile: StudentProfileData }>('PUT', '/profile', body),
    updatePreferences: (body: Record<string, unknown>) =>
      request<{ success: boolean; preferences: PreferencesData }>('PUT', '/preferences', body),
  },

  journey: {
    get: () =>
      request<{
        success: boolean;
        progress: JourneyProgress;
        preferences: PreferencesData | null;
        profile: StudentProfileData | null;
        steps: string[];
      }>('GET', '/journey'),
    save: (body: { currentStep: string; completedSteps: string; journeyStatus: string }) =>
      request<{ success: boolean; progress: JourneyProgress }>('POST', '/journey/save', body),
  },

  colleges: {
    catalog: () => request<{ success: boolean; colleges: College[] }>('GET', '/colleges/catalog'),
    recommendations: () =>
      request<{
        success: boolean;
        recommendations: (Recommendation & { saved: boolean })[];
        count: number;
      }>('GET', '/colleges/recommendations'),
    saved: () =>
      request<{ success: boolean; saved: (SavedCollegeRecord & { college: College })[] }>('GET', '/colleges/saved'),
    save: (collegeId: string) =>
      request<{ success: boolean; saved: SavedCollegeRecord }>('POST', '/colleges/save', { collegeId }),
    remove: (id: string) =>
      request<{ success: boolean }>('DELETE', `/colleges/save/${id}`),
    compare: (ids: string[]) =>
      request<{ success: boolean; colleges: College[] }>('GET', `/colleges/compare?ids=${ids.join(',')}`),
  },

  scholarships: {
    list: (params?: { destination?: string; q?: string }) => {
      const qs = new URLSearchParams();
      if (params?.destination) qs.set('destination', params.destination);
      if (params?.q) qs.set('q', params.q);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<{ success: boolean; scholarships: ScholarshipRecord[] }>('GET', `/scholarships${suffix}`);
    },
    tracked: () =>
      request<{ success: boolean; tracked: (ScholarshipTrack & { scholarship: ScholarshipRecord })[] }>('GET', '/scholarships/tracked'),
    track: (scholarshipId: string) =>
      request<{ success: boolean; tracked: ScholarshipTrack }>('POST', '/scholarships/track', { scholarshipId }),
    updateStatus: (id: string, applicationStatus: string) =>
      request<{ success: boolean }>('PUT', `/scholarships/${id}/status`, { applicationStatus }),
  },

  applications: {
    list: () => request<{ success: boolean; applications: ApplicationStatus[] }>('GET', '/applications'),
    create: (body: { collegeId: string; status: string; notes?: string }) =>
      request<{ success: boolean; application: ApplicationStatus }>('POST', '/applications', body),
    update: (id: string, body: { status?: string; notes?: string }) =>
      request<{ success: boolean }>('PUT', `/applications/${id}`, body),
    remove: (id: string) => request<{ success: boolean }>('DELETE', `/applications/${id}`),
  },

  documents: {
    list: () => request<{ success: boolean; documents: AcademicDocument[] }>('GET', '/documents'),
    upload: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return fetch(`${BASE}/documents/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken()}` },
        body: form,
      }).then((r) => r.json().then((d) => {
        if (!r.ok) throw new ApiError(d.error || 'Upload failed', r.status);
        return d as { success: boolean; document: AcademicDocument };
      }));
    },
    remove: (id: string) => request<{ success: boolean }>('DELETE', `/documents/${id}`),
  },

  guest: {
    createSession: () =>
      request<{ success: boolean; sessionId: string; expiresAt: string }>('POST', '/guest/session'),
    getSession: (id: string) =>
      request<{ success: boolean; session: GuestSessionData }>('GET', `/guest/session?id=${encodeURIComponent(id)}`),
    updateSession: (body: {
      sessionId: string;
      profile: Record<string, unknown>;
      savedCollegeIds?: string;
      comparedCollegeIds?: string;
      scholarshipIds?: string;
      recommendationIds?: string;
      progress?: { currentStep: string; completedSteps: string };
    }) =>
      request<{ success: boolean; session: GuestSessionData }>('PUT', '/guest/session', body),
    signup: (body: { sessionId: string; fullName: string; email: string; password: string }) =>
      request<AuthResult>('POST', '/guest/signup', body),
    merge: (sessionId: string) =>
      request<{ success: boolean; message?: string }>('POST', '/guest/merge', { sessionId }),
    deleteSession: (id: string) =>
      request<{ success: boolean }>('DELETE', `/guest/session?id=${encodeURIComponent(id)}`),
  },

  reports: {
    generate: (email?: string) =>
      request<{
        success: boolean;
        messageId?: string;
        provider?: string;
        note?: string;
        csv?: string;
        filename?: string;
        error?: string;
      }>('POST', '/reports/generate', email ? { email } : undefined),
    history: () =>
      request<{ success: boolean; reports: { filename: string; to: string; createdAt: string }[] }>('GET', '/reports/history'),
    sendConversationPdf: (body: { email: string; filename: string; pdf: string; name?: string }) =>
      request<{ success: boolean; provider?: string; note?: string }>('POST', '/conversation/pdf', body),
  },
};

// ---------------------------------------------------------------------------
// Backend data shapes (local mirrors)
// ---------------------------------------------------------------------------
export interface StudentProfileData {
  id: string;
  user_id: string;
  phone: string | null;
  highestQualification: string | null;
  examinationName: string | null;
  marks: number | null;
  percentage: number | null;
  cgpa: number | null;
  passingYear: string | null;
  entranceExam: string | null;
  entranceScore: number | null;
}

export interface PreferencesData {
  id: string;
  user_id: string;
  destination: string | null;
  preferredCountry: string | null;
  preferredState: string | null;
  preferredCity: string | null;
  programmeLevel: string | null;
  preferredCourse: string | null;
  annualTuitionBudget: number | null;
  totalBudget: number | null;
  accommodationType: string | null;
  accommodationBudget: number | null;
  services: string | null;
  needsScholarship: boolean;
}

export interface JourneyProgress {
  currentStep: string;
  completedSteps: string;
  journeyStatus: string;
}

export interface SavedCollegeRecord {
  id: string;
  user_id: string;
  collegeId: string;
  collegeName: string;
  location: string;
  savedAt: string;
}

export interface ScholarshipRecord {
  id: string;
  name: string;
  eligibility: string;
  amount: string;
  deadline: string;
  applicationUrl: string;
  source: string | null;
  forAbroad: boolean;
  verified: boolean;
}

export interface ScholarshipTrack {
  id: string;
  user_id: string;
  scholarship_id: string;
  applicationStatus: string;
  createdAt: string;
  updatedAt: string;
}

// Guest session data shape (backend mirror).
export interface GuestSessionData {
  id: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  programmeLevel: string | null;
  preferredCourse: string | null;
  examinationName: string | null;
  marks: number | null;
  passingYear: string | null;
  entranceExam: string | null;
  entranceScore: number | null;
  destination: string | null;
  preferredCountry: string | null;
  preferredState: string | null;
  preferredCity: string | null;
  annualTuitionBudget: number | null;
  totalBudget: number | null;
  accommodationType: string | null;
  accommodationBudget: number | null;
  services: string | null;
  needsScholarship: boolean;
  currentStep: string;
  completedSteps: string;
  savedCollegeIds: string;
  comparedCollegeIds: string;
  scholarshipIds: string;
  recommendationIds: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

// Re-export domain types used across the app.
export type { College, Recommendation, ApplicationStatus, AcademicDocument };
