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
  CountryFitDataResponse,
  PortalUniversityResultsResponse,
  PortalProgrammeRequirementsResponse,
} from '../types';
import { API_BASE } from './apiBase.ts';
import { setPendingSearch, getPendingSearch, clearPendingSearch } from './pendingSearch.ts';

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
  'The Ask Juno server is not answering right now. Wait a moment and try again.';

// A free-hosted API sleeps when idle and can take up to a minute to wake. While
// it wakes, the gateway answers 502/503/504. Retry those (and network errors)
// for about 80 seconds before telling the user the server is unavailable.
const WAKE_RETRY_DELAYS_MS = [2000, 4000, 6000, 10000, 15000, 20000, 25000];
const GATEWAY_DOWN = new Set([502, 503, 504]);
// One attempt cannot hang forever; a stalled request is retried like a
// temporary network failure.
const REQUEST_TIMEOUT_MS = 60000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Called when a request with a saved login token answers 401. The auth
// provider registers a handler to clear the expired session.
let unauthorizedHandler: (() => void) | null = null;
export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

// A JSON application error (for example scholarships_unavailable or an
// unavailable saved university) comes from our running API, not from a
// sleeping host gateway. Do not wait for a wake retry.
function hasApplicationErrorPayload(data: unknown): boolean {
  if (!data || typeof data !== 'object' || (data as { success?: unknown }).success !== false) {
    return false;
  }
  const payload = data as { error?: unknown; code?: unknown };
  return (typeof payload.error === 'string' && payload.error.trim().length > 0)
    || (typeof payload.code === 'string' && payload.code.length > 0);
}

async function isApplicationJsonError(res: Response): Promise<boolean> {
  const type = (res.headers.get('content-type') || '').toLowerCase();
  if (!type.includes('json')) return false;
  try {
    const data = await res.clone().json() as unknown;
    return hasApplicationErrorPayload(data);
  } catch {
    return false;
  }
}

async function fetchWithWakeRetry(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const canRetry = attempt < WAKE_RETRY_DELAYS_MS.length;
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...init, signal });
      if (!GATEWAY_DOWN.has(res.status) || !canRetry || await isApplicationJsonError(res)) return res;
    } catch (error) {
      if (!canRetry) throw error;
    }
    await sleep(WAKE_RETRY_DELAYS_MS[attempt]);
  }
}

export class ApiError extends Error {
  status: number;
  offline: boolean;
  code: string | null;
  constructor(message: string, status: number, offline = false, code: string | null = null) {
    super(message);
    this.status = status;
    this.offline = offline;
    this.code = code;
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
    // Network failure (server not running, stalled request, etc.).
    throw new ApiError(OFFLINE_MESSAGE, 0, true);
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON */
  }

  if (!res.ok) {
    const code = data && typeof data === 'object' && 'code' in data && typeof (data as { code?: unknown }).code === 'string'
      ? (data as { code: string }).code
      : null;
    const applicationError = hasApplicationErrorPayload(data);
    const offline = GATEWAY_DOWN.has(res.status) && !applicationError;
    let message = offline ? OFFLINE_MESSAGE : `Request failed (${res.status})`;
    if (data && typeof data === 'object' && 'error' in data) {
      const err = (data as { error?: unknown }).error;
      if (typeof err === 'string' && err && !offline) message = err;
    }
    // A 401 on a request that sent a token means the saved session expired.
    // Login and register also answer 401/400/409, so they are excluded.
    if (res.status === 401 && token && !path.startsWith('/auth/login') && !path.startsWith('/auth/register')) {
      unauthorizedHandler?.();
    }
    if (typeof window !== 'undefined' && data && typeof data === 'object' && 'requiresAuth' in data) {
      const isSearch = /\/portal\/(search|suggest|universities|colleges)|\/scholarships(\?|$)/.test(path);
      if (isSearch) {
        setPendingSearch({ path, method, body });
      }
      window.dispatchEvent(new CustomEvent('askjuno:guest-search-limit', { detail: { ...(data as object), pendingPath: path } }));
    }
    throw new ApiError(message, res.status, offline, code);
  }
  if (typeof window !== 'undefined') {
    const isSearch = /\/portal\/(search|suggest|universities|colleges)|\/scholarships(\?|$)/.test(path);
    if (isSearch && data && typeof data === 'object' && 'searchesUsed' in (data as Record<string, unknown>)) {
      const detail = data as { searchesUsed?: number; searchLimit?: number };
      window.dispatchEvent(new CustomEvent('askjuno:guest-search-updated', { detail }));
    }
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

let pendingReplayInFlight = false;
export async function replayPendingSearch(): Promise<unknown | null> {
  if (pendingReplayInFlight) return null;
  const pending = getPendingSearch();
  if (!pending) return null;
  pendingReplayInFlight = true;
  try {
    const res = await fetch(`${BASE}${pending.path}`, {
      method: pending.method,
      headers: getToken() ? { Authorization: `Bearer ${getToken()}` } : {},
      body: pending.body !== undefined ? JSON.stringify(pending.body) : undefined,
    });
    const data = await res.json().catch(() => null);
    if (res.ok) {
      clearPendingSearch();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('askjuno:pending-search-result', { detail: data }));
      }
      return data;
    }
    return null;
  } catch {
    return null;
  } finally {
    pendingReplayInFlight = false;
  }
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
    recommendations: () =>
      request<{
        success: boolean;
        recommendations: (Recommendation & { saved: boolean })[];
        count: number;
        status?: string;
        message?: string;
        dataset?: PortalUniversityResultsResponse['dataset'] | null;
      }>('GET', '/colleges/recommendations'),
    saved: () =>
      request<{ success: boolean; saved: (SavedCollegeRecord & { college: College | null })[] }>('GET', '/colleges/saved'),
    save: (collegeId: string) =>
      request<{ success: boolean; saved: SavedCollegeRecord }>('POST', '/colleges/save', { collegeId }),
    remove: (id: string) =>
      request<{ success: boolean }>('DELETE', `/colleges/save/${id}`),
    retry: (id: string) =>
      request<{ success: boolean; college: College | null }>('POST', `/colleges/saved/${id}/retry`),
    compare: (ids: string[]) =>
      request<{ success: boolean; colleges: College[] }>('GET', `/colleges/compare?ids=${ids.join(',')}`),
  },
  countryFit: {
    data: (params: { countries?: string[]; level?: string; course?: string }) => {
      const qs = new URLSearchParams();
      if (params.countries && params.countries.length) qs.set('countries', params.countries.join(','));
      if (params.level) qs.set('level', params.level);
      if (params.course) qs.set('course', params.course);
      return request<CountryFitDataResponse>('GET', `/country-fit/data?${qs.toString()}`);
    },
  },
  fx: {
    rates: () => request<import('../types').FxRatesResponse>('GET', '/fx/rates'),
  },
  portal: {
    colleges: (params?: { destination?: string; location?: string; level?: string; course?: string }) => {
      const qs = new URLSearchParams();
      if (params?.destination) qs.set('destination', params.destination);
      if (params?.location) qs.set('location', params.location);
      if (params?.level) qs.set('level', params.level);
      if (params?.course) qs.set('course', params.course);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<{ success: boolean; enabled?: boolean; available?: boolean; items?: any[] }>('GET', `/portal/colleges${suffix}`);
    },
    universities: (q = '') =>
      request<{ success: boolean; enabled?: boolean; available?: boolean; items: any[] }>('GET', `/portal/universities${q ? `?q=${encodeURIComponent(q)}&limit=100` : '?limit=100'}`),
    search: (q: string) =>
      request<{ success: boolean; items: any[] }>('GET', `/portal/search?q=${encodeURIComponent(q)}`),
    lookup: (type: string) =>
      request<{ success: boolean; enabled?: boolean; available?: boolean; items?: any[] }>('GET', `/portal/lookups/${encodeURIComponent(type)}`),
    universityResults: (params: {
      destination?: string;
      location?: string;
      level?: string;
      course?: string;
      specialization?: string;
      country?: string;
      programme?: string;
      tuitionMin?: number;
      tuitionMax?: number;
      sort?: string;
      page?: number;
      pageSize?: number;
      scope?: string;
    }) => {
      const qs = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== '') qs.set(key, String(value));
      }
      return request<PortalUniversityResultsResponse>('GET', `/portal/university-results?${qs.toString()}`);
    },
    programmeRequirements: (params: { destination?: string; location?: string; level?: string; course?: string }) => {
      const qs = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== '') qs.set(key, String(value));
      }
      return request<PortalProgrammeRequirementsResponse>('GET', `/portal/programme-requirements?${qs.toString()}`);
    },
  },

  scholarships: {
    list: (params?: { destination?: string; q?: string }) => {
      const qs = new URLSearchParams();
      if (params?.destination) qs.set('destination', params.destination);
      if (params?.q) qs.set('q', params.q);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<ScholarshipListResponse>('GET', `/scholarships${suffix}`);
    },
    tracked: () =>
      request<{ success: boolean; tracked: (ScholarshipTrack & { scholarship: ScholarshipRecord })[] }>('GET', '/scholarships/tracked'),
    track: (scholarshipId: string) =>
      request<{ success: boolean; tracked: ScholarshipTrack }>('POST', '/scholarships/track', { scholarshipId }),
    updateStatus: (id: string, applicationStatus: string) =>
      request<{ success: boolean }>('PUT', `/scholarships/${id}/status`, { applicationStatus }),
    status: () =>
      request<{ success: boolean; engineConfigured: boolean; admin: boolean }>('GET', '/scholarships/status'),
    countries: () =>
      request<{ success: boolean; countries: ScholarshipCountry[] }>('GET', '/scholarships/countries'),
    country: (slug: string) =>
      request<{ success: boolean; country: ScholarshipCountryDetail }>('GET', `/scholarships/countries/${encodeURIComponent(slug)}`),
    trackEngine: (body: { recordId: string; countrySlug: string }) =>
      request<{ success: boolean; tracked: ScholarshipTrack & { scholarship: ScholarshipRecord }; scholarship: ScholarshipRecord }>(
        'POST',
        '/scholarships/engine/track',
        body,
      ),
    report: (body: { recordId: string; countrySlug: string; reason: string }) =>
      request<{ success: boolean; message: string; report: ScholarshipReport }>('POST', '/scholarships/reports', body),
    adminSummary: () =>
      request<{ success: boolean; summary: ScholarshipAdminSummary }>('GET', '/scholarships/admin/summary'),
    adminReports: () =>
      request<{ success: boolean; reports: ScholarshipReport[] }>('GET', '/scholarships/admin/reports'),
    adminDeleteReport: (id: string) =>
      request<{ success: boolean }>('DELETE', `/scholarships/admin/reports/${encodeURIComponent(id)}`),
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
    upload: async (file: File) => {
      const form = new FormData();
      form.append('file', file);
      const token = getToken();
      let r: Response;
      try {
        r = await fetchWithWakeRetry(`${BASE}/documents/upload`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
        });
      } catch {
        throw new ApiError(OFFLINE_MESSAGE, 0, true);
      }
      const d = await r.json().catch(() => null) as { error?: string; success?: boolean; code?: string; document?: AcademicDocument } | null;
      if (!r.ok) {
        if (r.status === 401 && token) unauthorizedHandler?.();
        const applicationError = hasApplicationErrorPayload(d);
        const offline = GATEWAY_DOWN.has(r.status) && !applicationError;
        const code = typeof d?.code === 'string' ? d.code : null;
        throw new ApiError(offline ? OFFLINE_MESSAGE : d?.error || 'Upload failed', r.status, offline, code);
      }
      return d as { success: boolean; document: AcademicDocument };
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
    searchStatus: () =>
      request<{ success: boolean; searchesUsed: number; searchLimit: number; requiresAuth?: boolean; authenticated?: boolean; unlimited?: boolean }>('GET', '/guest/search-status'),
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
  nationality?: string | null;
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
  externalRecordId?: string | null;
  countrySlug?: string | null;
}

export interface ScholarshipListResponse {
  success: boolean;
  scholarships: ScholarshipRecord[];
  available?: boolean;
  providerConfigured?: boolean;
  providerAvailable?: boolean;
  degraded?: boolean;
  code?: string;
  dataset?: {
    source?: string;
    complete?: boolean;
    reportedPages?: number;
    fetchedPages?: number;
    maxPages?: number;
    pageSize?: number;
    pageErrors?: { page: number; message: string }[];
  } | null;
}

export interface ScholarshipTrack {
  id: string;
  user_id: string;
  scholarship_id: string;
  applicationStatus: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScholarshipSupportingSource {
  label: string;
  url: string;
}

export interface ScholarshipCountry {
  slug: string;
  name: string;
  code: string | null;
  totalScholarships: number | null;
  verifiedEligibilityCount: number | null;
  openScholarshipsCount: number | null;
  officialSourceCount: number | null;
  summary: string | null;
  summaryData?: Record<string, unknown> | null;
}

export interface EngineScholarship {
  recordId: string | null;
  countrySlug: string;
  countryName: string;
  scholarshipName: string;
  provider: string | null;
  awardValue: string | null;
  awardAmount: number | null;
  currency: string | null;
  fundingDuration: string | null;
  fundingCoverage: string | null;
  applicationDeadline: string | null;
  applicationDeadlineIso: string | null;
  applicationStatus: string | null;
  studyLevels: string[];
  studyFields: string[];
  eligibleNationalities: string[];
  indiaEligibility: string | null;
  eligibilityRequirements: string[];
  eligibilityBasis: string | null;
  officialApplicationUrl: string | null;
  supportingSources: ScholarshipSupportingSource[];
  officialSourceCount: number | null;
  evidenceText?: string | null;
  notes?: string | null;
  sourceType?: string | null;
}

export interface ScholarshipCountryDetail extends ScholarshipCountry {
  sourceCountry?: string | null;
  eligibilityRule?: string | null;
  generatedAt?: string | null;
  scholarships: EngineScholarship[];
}

export interface ScholarshipReport {
  id: string | null;
  recordId: string | null;
  countrySlug: string | null;
  reason: string;
  status: string | null;
  createdAt: string | null;
  countryName: string | null;
  scholarshipName: string | null;
  provider: string | null;
  scholarship: {
    recordId: string | null;
    name: string | null;
    provider: string | null;
    applicationDeadline: string | null;
    applicationStatus: string | null;
  } | null;
  country: { slug: string | null; name: string | null; code: string | null } | null;
}

export interface ScholarshipAdminSummary {
  totalCountries: number | null;
  countriesWithScholarships: number | null;
  totalScholarships: number | null;
  totalReports: number | null;
  perCountry?: { slug: string | null; name: string | null; total: number | null }[] | null;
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
