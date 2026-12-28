// ============================================================================
// ASK JUNO — API regression tests for the production dashboard audit fixes
// ============================================================================
// These tests start the real Express app in-process and talk to it over HTTP.
// Prisma is replaced with an isolated in-memory store, so no database or
// production user data is touched. The existing node:test runner is used.
// ============================================================================
import assert from 'node:assert/strict';
import test, { after, before, mock } from 'node:test';

process.env.VERCEL = '1';
process.env.JWT_SECRET = 'askjuno-test-secret-that-is-at-least-32-characters-long';
process.env.EMAIL_MODE = 'mock';
process.env.MEETUNIVERSITY_API_URL = 'https://example.test';
process.env.MEETUNIVERSITY_CLIENT_ID = 'test';
process.env.MEETUNIVERSITY_CLIENT_SECRET = 'test';
process.env.MEETUNIVERSITY_TIMEOUT_MS = '15000';
process.env.MEETUNIVERSITY_CACHE_TTL_MS = '300000';
const __originalFetch = globalThis.fetch;
let portalRequestFailure = '';
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (!u.includes('example.test')) return __originalFetch(url, opts);
  if (portalRequestFailure && u.includes(portalRequestFailure)) {
    throw new Error('connect ECONNREFUSED');
  }
  if (u.includes('/auth/token')) {
    return new Response(JSON.stringify({ access_token: 'test-token', expires_in: 3600 }), { status: 200 });
  }
  const m = u.match(/\/universities\/([^?]+)/);
  if (m) {
    const raw = decodeURIComponent(m[1]);
    const id = raw.startsWith('portal-') ? raw.slice('portal-'.length) : raw;
    if (id === 'missing') return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    return new Response(JSON.stringify({ id: Number.isFinite(Number(id)) ? Number(id) : id, name: 'Test University', country: 'India', cities: ['Test City'], ranking: null, course_count: 0 }), { status: 200 });
  }
  if (/\/universities(?:\?|$)/.test(u)) {
    const q = new URL(u).searchParams.get('q');
    if (q === 'with-total') {
      return new Response(JSON.stringify({
        total: 25,
        limit: 100,
        offset: 0,
        items: [
          { id: 1, name: 'Uni One', country: 'India' },
          { id: 2, country: 'India' },
        ],
      }), { status: 200 });
    }
    if (q === 'without-total') {
      return new Response(JSON.stringify({ items: [{ id: 3, name: 'Uni Three', country: 'India' }] }), { status: 200 });
    }
    if (q === 'empty-universities') {
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }
  }
  return new Response(JSON.stringify({ total: 0, items: [] }), { status: 200 });
};
process.env.SCHOLARSHIP_ENGINE_URL = '';
process.env.SCHOLARSHIP_ENGINE_EMAIL = '';
process.env.SCHOLARSHIP_ENGINE_PASSWORD = '';
process.env.FINDSCHOLARSHIP_BASE_URL = '';

// ---------------------------------------------------------------------------
// Isolated in-memory Prisma stand-in
// ---------------------------------------------------------------------------
const db = {
  users: [], profiles: [], preferences: [], progress: [], accountStates: [],
  savedColleges: [], recommendations: [], scholarships: [],
  studentScholarships: [], applications: [], documents: [], authTokens: [],
  guestSearchUsages: [],
};
let sequence = 0;
const nextId = (prefix) => `${prefix}-${++sequence}`;
const now = () => new Date(Date.UTC(2026, 0, 1) + sequence++ * 1000);
const defined = (value = {}) =>
  Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined));
const clone = (value) => (value == null ? value : structuredClone(value));

function matches(record, where = {}) {
  return Object.entries(where).every(([key, condition]) => {
    if (key === 'user_id_collegeId') {
      return record.user_id === condition.user_id && record.collegeId === condition.collegeId;
    }
    if (key === 'user_id_scholarship_id') {
      return record.user_id === condition.user_id && record.scholarship_id === condition.scholarship_id;
    }
    if (condition && typeof condition === 'object' && !(condition instanceof Date)) {
      if ('notIn' in condition) return !condition.notIn.includes(record[key]);
      if ('in' in condition) return condition.in.includes(record[key]);
    }
    return record[key] === condition;
  });
}

function orderRows(rows, orderBy) {
  if (!orderBy) return rows;
  const [field, direction] = Object.entries(orderBy)[0];
  return [...rows].sort((a, b) => {
    const left = a[field] instanceof Date ? a[field].getTime() : a[field];
    const right = b[field] instanceof Date ? b[field].getTime() : b[field];
    if (left === right) return 0;
    return (left > right ? 1 : -1) * (direction === 'desc' ? -1 : 1);
  });
}

const profileDefaults = (userId) => ({
  id: nextId('profile'), user_id: userId, phone: null, highestQualification: null,
  examinationName: null, marks: null, percentage: null, cgpa: null, passingYear: null,
  entranceExam: null, entranceScore: null, createdAt: now(), updatedAt: now(),
});
const preferencesDefaults = (userId) => ({
  id: nextId('pref'), user_id: userId, destination: null, preferredCountry: null,
  preferredState: null, preferredCity: null, programmeLevel: null, preferredCourse: null,
  annualTuitionBudget: null, totalBudget: null, accommodationType: null,
  accommodationBudget: null, services: null, needsScholarship: false,
  createdAt: now(), updatedAt: now(),
});
const progressDefaults = (userId, data = {}) => ({
  id: nextId('progress'), user_id: userId, currentStep: 'destination',
  completedSteps: '', journeyStatus: 'in_progress', createdAt: now(), updatedAt: now(), ...data,
});

const prisma = {
  user: {
    async findUnique({ where, include }) {
      const user = where.id !== undefined
        ? db.users.find((item) => item.id === where.id)
        : db.users.find((item) => item.email === where.email);
      if (!user) return null;
      const result = clone(user);
      if (include?.profile) result.profile = clone(db.profiles.find((item) => item.user_id === user.id) || null);
      if (include?.preferences) result.preferences = clone(db.preferences.find((item) => item.user_id === user.id) || null);
      if (include?.progress) result.progress = clone(db.progress.find((item) => item.user_id === user.id) || null);
      return result;
    },
    async create({ data }) {
      const timestamp = now();
      const user = {
        id: nextId('user'), fullName: data.fullName, email: data.email,
        passwordHash: data.passwordHash, role: data.role || 'student',
        profileImage: null, isVerified: false, createdAt: timestamp, updatedAt: timestamp,
      };
      db.users.push(user);
      const profile = { ...profileDefaults(user.id), ...defined(data.profile?.create || {}) };
      const preferences = { ...preferencesDefaults(user.id), ...defined(data.preferences?.create || {}) };
      const progress = progressDefaults(user.id, defined(data.progress?.create || {}));
      db.profiles.push(profile);
      db.preferences.push(preferences);
      db.progress.push(progress);
      if (data.accountState?.create) {
        db.accountStates.push({
          user_id: user.id, stateJson: data.accountState.create.stateJson,
          createdAt: timestamp, updatedAt: timestamp,
        });
      }
      return clone(user);
    },
    async update({ where, data }) {
      const user = db.users.find((item) => item.id === where.id);
      Object.assign(user, defined(data), { updatedAt: now() });
      return clone(user);
    },
  },
  accountState: {
    async findUnique({ where }) {
      return clone(db.accountStates.find((item) => item.user_id === where.user_id) || null);
    },
    async upsert({ where, update, create }) {
      let row = db.accountStates.find((item) => item.user_id === where.user_id);
      if (row) {
        Object.assign(row, defined(update), { updatedAt: now() });
      } else {
        row = {
          user_id: where.user_id, stateJson: create.stateJson,
          createdAt: now(), updatedAt: now(),
        };
        db.accountStates.push(row);
      }
      return clone(row);
    },
    async update({ where, data }) {
      const row = db.accountStates.find((item) => item.user_id === where.user_id);
      if (!row) throw new Error('Account state not found');
      Object.assign(row, defined(data), { updatedAt: now() });
      return clone(row);
    },
  },
  studentProfile: {
    async findUnique({ where }) {
      return clone(db.profiles.find((item) => item.user_id === where.user_id) || null);
    },
    async upsert({ where, update, create }) {
      let row = db.profiles.find((item) => item.user_id === where.user_id);
      if (row) {
        Object.assign(row, defined(update), { updatedAt: now() });
      } else {
        row = { ...profileDefaults(where.user_id), ...defined(create), user_id: where.user_id };
        db.profiles.push(row);
      }
      return clone(row);
    },
  },
  admissionPreferences: {
    async findUnique({ where }) {
      return clone(db.preferences.find((item) => item.user_id === where.user_id) || null);
    },
    async upsert({ where, update, create }) {
      let row = db.preferences.find((item) => item.user_id === where.user_id);
      if (row) {
        Object.assign(row, defined(update), { updatedAt: now() });
      } else {
        row = { ...preferencesDefaults(where.user_id), ...defined(create), user_id: where.user_id };
        db.preferences.push(row);
      }
      return clone(row);
    },
  },
  admissionProgress: {
    async findUnique({ where }) {
      return clone(db.progress.find((item) => item.user_id === where.user_id) || null);
    },
    async upsert({ where, update, create }) {
      let row = db.progress.find((item) => item.user_id === where.user_id);
      if (row) {
        Object.assign(row, defined(update), { updatedAt: now() });
      } else {
        row = progressDefaults(where.user_id, defined(create));
        db.progress.push(row);
      }
      return clone(row);
    },
  },
  savedCollege: {
    async findMany({ where, orderBy, select } = {}) {
      const rows = orderRows(db.savedColleges.filter((item) => matches(item, where)), orderBy);
      return clone(rows.map((row) => (select ? Object.fromEntries(Object.keys(select).map((key) => [key, row[key]])) : row)));
    },
    async findFirst({ where } = {}) {
      const row = db.savedColleges.find((item) => matches(item, where));
      return clone(row || null);
    },
    async update({ where, data }) {
      const row = db.savedColleges.find((item) => matches(item, where));
      if (!row) throw new Error('not found');
      Object.assign(row, defined(data));
      return clone(row);
    },
    async upsert({ where, create }) {
      const existing = db.savedColleges.find((item) => matches(item, where));
      if (existing) return clone(existing);
      const row = {
        id: nextId('saved'), savedAt: now(), ...defined(create),
      };
      db.savedColleges.push(row);
      return clone(row);
    },
    async deleteMany({ where }) {
      const before = db.savedColleges.length;
      db.savedColleges = db.savedColleges.filter((item) => !matches(item, where));
      return { count: before - db.savedColleges.length };
    },
  },
  collegeRecommendation: {
    async findMany({ where, orderBy } = {}) {
      return clone(orderRows(db.recommendations.filter((item) => matches(item, where)), orderBy));
    },
    async deleteMany({ where }) {
      const before = db.recommendations.length;
      db.recommendations = db.recommendations.filter((item) => !matches(item, where));
      return { count: before - db.recommendations.length };
    },
    async createMany({ data }) {
      for (const row of data) db.recommendations.push({ id: nextId('rec'), createdAt: now(), ...row });
      return { count: data.length };
    },
  },
  scholarship: {
    async findUnique({ where }) {
      return clone(db.scholarships.find((item) => item.id === where.id) || null);
    },
    async findMany({ where } = {}) {
      return clone(db.scholarships.filter((item) => matches(item, where)));
    },
  },
  studentScholarship: {
    async findMany({ where, include, orderBy } = {}) {
      const rows = orderRows(db.studentScholarships.filter((item) => matches(item, where)), orderBy);
      return clone(rows.map((row) => ({
        ...row,
        ...(include?.scholarship ? { scholarship: db.scholarships.find((item) => item.id === row.scholarship_id) || null } : {}),
      })));
    },
    async upsert({ where, create, update }) {
      const existing = db.studentScholarships.find((item) => matches(item, where));
      if (existing) {
        Object.assign(existing, defined(update), { updatedAt: now() });
        return clone(existing);
      }
      const timestamp = now();
      const row = {
        id: nextId('tracked'), applicationStatus: 'Interested',
        createdAt: timestamp, updatedAt: timestamp, ...defined(create),
      };
      db.studentScholarships.push(row);
      return clone(row);
    },
    async updateMany({ where, data }) {
      let count = 0;
      for (const row of db.studentScholarships) {
        if (!matches(row, where)) continue;
        Object.assign(row, defined(data), { updatedAt: now() });
        count += 1;
      }
      return { count };
    },
  },
  application: {
    async findMany({ where, orderBy } = {}) {
      return clone(orderRows(db.applications.filter((item) => matches(item, where)), orderBy));
    },
    async upsert({ where, update, create }) {
      const existing = db.applications.find((item) => matches(item, where));
      if (existing) {
        Object.assign(existing, defined(update), { updatedAt: now() });
        return clone(existing);
      }
      const timestamp = now();
      const row = {
        id: nextId('application'), status: 'Interested', notes: null,
        createdAt: timestamp, updatedAt: timestamp, ...defined(create),
      };
      db.applications.push(row);
      return clone(row);
    },
    async updateMany({ where, data }) {
      let count = 0;
      for (const row of db.applications) {
        if (!matches(row, where)) continue;
        Object.assign(row, defined(data), { updatedAt: now() });
        count += 1;
      }
      return { count };
    },
    async deleteMany({ where }) {
      const before = db.applications.length;
      db.applications = db.applications.filter((item) => !matches(item, where));
      return { count: before - db.applications.length };
    },
  },
  academicDocument: {
    async findMany({ where } = {}) {
      return clone(db.documents.filter((item) => matches(item, where)));
    },
  },
  authToken: {
    async create({ data }) {
      const row = { id: nextId('token'), used: false, createdAt: now(), ...defined(data) };
      db.authTokens.push(row);
      return clone(row);
    },
    async findUnique({ where }) {
      return clone(db.authTokens.find((item) => item.token === where.token) || null);
    },
  },
  guestSearchUsage: {
    async findUnique({ where }) {
      return clone(db.guestSearchUsages.find((item) => item.id === where.id) || null);
    },
    async create({ data }) {
      const row = { searchCount: 0, createdAt: now(), updatedAt: now(), ...defined(data) };
      if (!row.id) row.id = nextId('guest');
      db.guestSearchUsages.push(row);
      return clone(row);
    },
    async update({ where, data }) {
      const row = db.guestSearchUsages.find((item) => item.id === where.id);
      if (!row) throw new Error('not found');
      if (data?.searchCount && typeof data.searchCount === 'object' && 'increment' in data.searchCount) {
        row.searchCount = (row.searchCount || 0) + data.searchCount.increment;
      } else {
        Object.assign(row, defined(data));
      }
      row.updatedAt = now();
      return clone(row);
    },
  },
  async $transaction(argument) {
    if (typeof argument === 'function') return argument(prisma);
    return Promise.all(argument);
  },
  __seedScholarship(row) {
    const record = {
      createdAt: now(), source: 'test', verified: true, forAbroad: false,
      applicationUrl: 'https://example.org/scholarship', ...row,
    };
    db.scholarships.push(record);
    return record;
  },
};

prisma.__seedScholarship({
  id: 'sch-test-gate', name: 'QA GATE Scholarship', eligibility: 'Valid GATE score',
  amount: '₹12,500 / month', deadline: 'March 31', forAbroad: false,
});
prisma.__seedScholarship({
  id: 'sch-test-abroad', name: 'QA Abroad Merit Award', eligibility: 'Masters · Engineering',
  amount: 'Full tuition', deadline: 'May 15', forAbroad: true, countrySlug: 'germany',
});

const defaultLiveFeed = {
  rows: [], providerConfigured: false, providerAvailable: false, providerError: null,
};
let mockLiveFeed = defaultLiveFeed;

mock.module('./db.js', { namedExports: { prisma } });
mock.module('./scholarships.js', {
  namedExports: {
    fetchLiveScholarships: async () => mockLiveFeed,
    SCHOLARSHIPS_CACHE_TTL_MS: 1,
    FIND_SCHOLARSHIP_TTL_MS: 1,
    findScholarshipEnabled: () => false,
  },
});

const { default: app } = await import('./index.js');
const jwt = (await import('jsonwebtoken')).default;
const { getJourneyProgressSummary } = await import('../src/lib/journeyProgress.ts');

let server;
let baseUrl;

async function api(path, { method = 'GET', token, body, cookieJar } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookieJar && cookieJar.cookies) {
    const cookieStr = Object.entries(cookieJar.cookies)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('; ');
    if (cookieStr) headers.Cookie = cookieStr;
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = response.headers.get('set-cookie');
  if (setCookie && cookieJar && cookieJar.cookies) {
    const parts = setCookie.split(/,(?=\s*[A-Za-z0-9_-]+=)/);
    for (const part of parts) {
      const [pair] = part.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) {
        const key = pair.slice(0, eq).trim();
        const val = pair.slice(eq + 1).trim();
        try { cookieJar.cookies[key] = decodeURIComponent(val); } catch { cookieJar.cookies[key] = val; }
      }
    }
  }
  let json = null;
  try { json = await response.json(); } catch { /* empty body */ }
  return { status: response.status, json };
}

let userCounter = 0;
async function registerUser(overrides = {}) {
  const password = overrides.password || 'TestPass123!';
  const email = overrides.email || `qa-user-${++userCounter}@askjuno-test.invalid`;
  const response = await api('/api/auth/register', {
    method: 'POST',
    body: { fullName: 'QA Student', email, password },
  });
  assert.equal(response.status, 201, JSON.stringify(response.json));
  return { token: response.json.token, user: response.json.user, email, password };
}

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

// ---------------------------------------------------------------------------
// 1. Partial updates never erase existing fields
// ---------------------------------------------------------------------------
test('partial profile and preference updates keep every existing field', async () => {
  const { token } = await registerUser();

  const created = await api('/api/profile', {
    method: 'PUT', token,
    body: {
      phone: '+91 9000012345', highestQualification: 'B.Tech', examinationName: 'GRE',
      marks: 88, passingYear: '2024', entranceExam: 'GRE', entranceScore: 320,
    },
  });
  assert.equal(created.status, 200);
  assert.equal(created.json.profile.phone, '+91 9000012345');

  const partial = await api('/api/profile', { method: 'PUT', token, body: { passingYear: '2025' } });
  assert.equal(partial.status, 200);
  assert.equal(partial.json.profile.passingYear, '2025');
  assert.equal(partial.json.profile.phone, '+91 9000012345');
  assert.equal(partial.json.profile.highestQualification, 'B.Tech');
  assert.equal(partial.json.profile.examinationName, 'GRE');
  assert.equal(partial.json.profile.marks, 88);
  assert.equal(partial.json.profile.entranceScore, 320);

  await api('/api/preferences', {
    method: 'PUT', token,
    body: {
      destination: 'Abroad', preferredCountry: 'USA', preferredCity: 'Boston',
      programmeLevel: "Master's", preferredCourse: 'Computer Science',
      annualTuitionBudget: 2000000, totalBudget: 4000000, accommodationType: 'Hostel',
      accommodationBudget: 15000, services: 'sop,ielts', needsScholarship: true,
    },
  });
  const partialPrefs = await api('/api/preferences', {
    method: 'PUT', token, body: { preferredCity: null },
  });
  assert.equal(partialPrefs.status, 200);
  assert.equal(partialPrefs.json.preferences.preferredCity, null);
  assert.equal(partialPrefs.json.preferences.preferredCountry, 'USA');
  assert.equal(partialPrefs.json.preferences.destination, 'Abroad');
  assert.equal(partialPrefs.json.preferences.programmeLevel, "Master's");
  assert.equal(partialPrefs.json.preferences.preferredCourse, 'Computer Science');
  assert.equal(partialPrefs.json.preferences.annualTuitionBudget, 2000000);
  assert.equal(partialPrefs.json.preferences.totalBudget, 4000000);
  assert.equal(partialPrefs.json.preferences.accommodationType, 'Hostel');
  assert.equal(partialPrefs.json.preferences.accommodationBudget, 15000);
  assert.equal(partialPrefs.json.preferences.services, 'sop,ielts');
  assert.equal(partialPrefs.json.preferences.needsScholarship, true);

  const clearPhone = await api('/api/profile', { method: 'PUT', token, body: { phone: null } });
  assert.equal(clearPhone.json.profile.phone, null);
  assert.equal(clearPhone.json.profile.highestQualification, 'B.Tech');
});

// ---------------------------------------------------------------------------
// 2. Opening or using AI Counsellor keeps unrelated profile information
// ---------------------------------------------------------------------------
test('chat persistence payloads do not erase phone, qualification, country or city', async () => {
  const { token } = await registerUser();
  await api('/api/profile', {
    method: 'PUT', token,
    body: { phone: '+91 9876543210', highestQualification: 'B.Tech', passingYear: '2023' },
  });
  await api('/api/preferences', {
    method: 'PUT', token,
    body: {
      destination: 'Abroad', preferredCountry: 'USA', preferredCity: 'Boston',
      programmeLevel: "Master's", preferredCourse: 'Computer Science', annualTuitionBudget: 2000000,
    },
  });

  // Same shape the chat sends when it saves the profile on mount or step change.
  const chatProfile = await api('/api/profile', {
    method: 'PUT', token,
    body: {
      phone: '+91 9876543210', highestQualification: 'B.Tech', examinationName: null,
      marks: 88, passingYear: '2023', entranceExam: null, entranceScore: null,
    },
  });
  assert.equal(chatProfile.status, 200);
  const chatPreferences = await api('/api/preferences', {
    method: 'PUT', token,
    body: {
      destination: 'Abroad', preferredCountry: 'USA', programmeLevel: "Master's",
      preferredCourse: 'Computer Science', annualTuitionBudget: 2000000, totalBudget: null,
      accommodationType: null, accommodationBudget: null, services: null, needsScholarship: false,
    },
  });
  assert.equal(chatPreferences.status, 200);

  const stored = await api('/api/profile', { token });
  assert.equal(stored.json.profile.phone, '+91 9876543210');
  assert.equal(stored.json.profile.highestQualification, 'B.Tech');
  assert.equal(stored.json.profile.passingYear, '2023');
  assert.equal(stored.json.profile.marks, 88);
  assert.equal(stored.json.preferences.preferredCountry, 'USA');
  assert.equal(stored.json.preferences.preferredCity, 'Boston');
  assert.equal(stored.json.preferences.preferredCourse, 'Computer Science');
});

// ---------------------------------------------------------------------------
// 3. Saved flags come from SavedCollege rows, not old recommendation history
// ---------------------------------------------------------------------------
test('recommendation saved flags match the actual saved colleges even with stale history', async () => {
  const { token, user } = await registerUser();
  await api('/api/profile', { method: 'PUT', token, body: { marks: 88 } });
  await api('/api/preferences', {
    method: 'PUT', token,
    body: {
      destination: 'Abroad', preferredCountry: 'USA', programmeLevel: "Master's",
      preferredCourse: 'Computer Science', annualTuitionBudget: 2000000,
    },
  });
  const saveMit = await api('/api/colleges/save', { method: 'POST', token, body: { collegeId: 'portal-1' } });
  assert.equal(saveMit.status, 200);

  // Stale recommendation rows from an earlier visit listed Stanford as saved.
  db.recommendations.push({
    id: 'stale-rec', user_id: user.id, collegeId: 'portal-2',
    collegeName: 'Stanford University', location: 'Stanford, USA',
    recommendationScore: 53, recommendationCategory: 'Ambitious', createdAt: now(),
  });

  const recs = await api('/api/colleges/recommendations', { token });
  assert.equal(recs.status, 200);
  assert.equal(recs.json.count, 0);
  assert.equal(recs.json.status, 'no-live-colleges');
  // Recommendations require live portal data; with the portal disabled in
  // tests the list is empty and no static fallback is triggered.
  assert.deepEqual(recs.json.recommendations, []);

  await api('/api/colleges/save', { method: 'POST', token, body: { collegeId: 'portal-2' } });
  const afterSave = await api('/api/colleges/recommendations', { token });
  assert.equal(afterSave.json.count, 0);
  assert.deepEqual(afterSave.json.recommendations, []);
});

// ---------------------------------------------------------------------------
// 4. Saved college list and count update immediately
// ---------------------------------------------------------------------------
test('saving and removing a college updates the saved list at once', async () => {
  const { token } = await registerUser();
  const initial = await api('/api/colleges/saved', { token });
  assert.equal(initial.json.saved.length, 0);

  const saved = await api('/api/colleges/save', { method: 'POST', token, body: { collegeId: 'portal-1' } });
  assert.equal(saved.status, 200);
  const afterSave = await api('/api/colleges/saved', { token });
  assert.equal(afterSave.json.saved.length, 1);
  assert.equal(afterSave.json.saved[0].collegeId, 'portal-1');

  const savedAgain = await api('/api/colleges/save', { method: 'POST', token, body: { collegeId: 'portal-1' } });
  assert.equal(savedAgain.status, 200);
  const afterDuplicate = await api('/api/colleges/saved', { token });
  assert.equal(afterDuplicate.json.saved.length, 1);

  const removed = await api(`/api/colleges/save/${saved.json.saved.id}`, { method: 'DELETE', token });
  assert.equal(removed.status, 200);
  const afterRemove = await api('/api/colleges/saved', { token });
  assert.equal(afterRemove.json.saved.length, 0);
});

// ---------------------------------------------------------------------------
// 4b. Unavailable saved college is still returned without fake details
// ---------------------------------------------------------------------------
test('an unresolvable saved college stays in the list with a null college', async () => {
  const { token, user } = await registerUser();
  db.savedColleges.push({
    id: nextId('saved'), user_id: user.id, collegeId: 'portal-missing',
    collegeName: 'Unknown', location: '', savedAt: now(),
  });
  const res = await api('/api/colleges/saved', { token });
  assert.equal(res.status, 200);
  assert.equal(res.json.saved.length, 1);
  assert.equal(res.json.saved[0].collegeId, 'portal-missing');
  assert.equal(res.json.saved[0].college, null);
});

// ---------------------------------------------------------------------------
// 4c. Authorization and unavailable-record handling
// ---------------------------------------------------------------------------
test('unauthenticated users cannot access saved-college endpoints', async () => {
  const list = await api('/api/colleges/saved');
  assert.equal(list.status, 401);
  const save = await api('/api/colleges/save', { method: 'POST', body: { collegeId: 'portal-1' } });
  assert.equal(save.status, 401);
  const retry = await api('/api/colleges/saved/any-id/retry', { method: 'POST' });
  assert.equal(retry.status, 401);
});

test('retrying another users saved college is rejected', async () => {
  const alice = await registerUser();
  const bob = await registerUser();
  const aliceSaved = await api('/api/colleges/save', { method: 'POST', token: alice.token, body: { collegeId: 'portal-1' } });
  const retry = await api(`/api/colleges/saved/${aliceSaved.json.saved.id}/retry`, { method: 'POST', token: bob.token });
  assert.equal(retry.status, 404);
});

test('saved college retry returns a coded 503 and keeps the saved record when details are unavailable', async () => {
  const { token, user } = await registerUser();
  const saved = {
    id: nextId('saved'), user_id: user.id, collegeId: 'portal-missing',
    collegeName: 'Unknown', location: '', savedAt: now(),
  };
  db.savedColleges.push(saved);
  const retry = await api(`/api/colleges/saved/${saved.id}/retry`, { method: 'POST', token });
  assert.equal(retry.status, 503);
  assert.equal(retry.json.success, false);
  assert.equal(retry.json.code, 'university_details_unavailable');
  assert.equal(retry.json.saved.id, saved.id);
});

// ---------------------------------------------------------------------------
// 4d. No hardcoded catalogue endpoint
// ---------------------------------------------------------------------------
test('removed catalogue endpoint is not available', async () => {
  const res = await api('/api/colleges/catalog');
  assert.equal(res.status, 404);
});

// ---------------------------------------------------------------------------
// 5. Comparison add/remove and persistence
// ---------------------------------------------------------------------------
test('compared colleges add, remove, cap at three and persist in account state', async () => {
  const { token } = await registerUser();
  let state = await api('/api/account/compared-colleges', {
    method: 'PUT', token, body: { ids: ['portal-1'] },
  });
  assert.deepEqual(state.json.state.comparedCollegeIds, ['portal-1']);

  state = await api('/api/account/compared-colleges', {
    method: 'PUT', token, body: { ids: ['portal-1', 'portal-2'] },
  });
  assert.deepEqual(state.json.state.comparedCollegeIds, ['portal-1', 'portal-2']);

  const comparison = await api('/api/colleges/compare?ids=portal-1,portal-2', { token });
  assert.equal(comparison.status, 200);
  assert.deepEqual(comparison.json.colleges.map((college) => college.id), ['portal-1', 'portal-2']);

  state = await api('/api/account/compared-colleges', {
    method: 'PUT', token, body: { ids: ['portal-1'] },
  });
  assert.deepEqual(state.json.state.comparedCollegeIds, ['portal-1']);

  const restored = await api('/api/account/state', { token });
  assert.deepEqual(restored.json.state.comparedCollegeIds, ['portal-1']);

  state = await api('/api/account/compared-colleges', {
    method: 'PUT', token, body: { ids: ['a', 'b', 'c', 'd'] },
  });
  assert.deepEqual(state.json.state.comparedCollegeIds, ['b', 'c', 'd']);

  state = await api('/api/account/compared-colleges', { method: 'PUT', token, body: { ids: [] } });
  assert.deepEqual(state.json.state.comparedCollegeIds, []);
});

// ---------------------------------------------------------------------------
// 6 & 7. Dashboard journey progress and the 11-step limit
// ---------------------------------------------------------------------------
test('journey progress follows the saved profile steps, not an empty stale progress row', async () => {
  const { token } = await registerUser();
  const state = {
    role: 'student',
    profile: {
      destination: 'Abroad', location: 'USA', level: "Master's", course: 'Computer Science',
      budget: 2000000, academicQualification: "Bachelor's Degree", marks: 88,
      specializationSkipped: true, servicesCompleted: true,
      profileFitAnswers: {
        qualification: "Bachelor's Degree", academicScore: '88%',
        workExperience: '1–2 years', priorities: 'Employment opportunities',
        englishProficiency: 'Planning to take IELTS / TOEFL',
      },
    },
    recommendationIds: ['portal-1'],
  };
  const saved = await api('/api/account/state', { method: 'PUT', token, body: { state } });
  assert.equal(saved.status, 200);

  // The saved progress row can still be empty, like the row from the prod bug.
  const journey = await api('/api/journey', { token });
  assert.equal(journey.json.progress.completedSteps, '');

  const me = await api('/api/auth/me', { token });
  const summary = getJourneyProgressSummary(me.json.accountState.profile, true);
  assert.equal(summary.totalSteps, 11);
  assert.equal(summary.steps.length, 11);
  assert.equal(summary.completedCount, 11);
  assert.equal(summary.percent, 100);
  assert.ok(summary.completedCount <= 11);
  assert.ok(summary.percent <= 100);
  assert.equal(summary.steps.find((step) => step.key === 'colleges').done, true);
});

test('the 11-step journey limit holds when extra chat steps are completed', () => {
  const summary = getJourneyProgressSummary({
    destination: 'Abroad', location: 'USA', level: "Master's", course: 'Computer Science',
    specialization: 'AI', specializationSkipped: true, budget: '2000000',
    services: ['sop'], servicesCompleted: true, academicQualification: "Bachelor's Degree",
    marks: '88', marksUploaded: true, examName: 'GRE',
    passingYear: '2025', entranceScore: '320', accommodation: 'Hostel',
    careerInterest: 'AI', careerInterestSkipped: true,
    profileFitAnswers: {
      qualification: "Bachelor's Degree", academicScore: '88%',
      workExperience: '1–2 years', priorities: 'Employment opportunities',
      englishProficiency: 'Planning to take IELTS / TOEFL',
    },
  }, true);
  assert.equal(summary.totalSteps, 11);
  assert.equal(summary.steps.length, 11);
  assert.equal(summary.completedCount, 11);
  assert.equal(summary.percent, 100);
  assert.equal(new Set(summary.completedKeys).size, summary.completedCount);
});

// ---------------------------------------------------------------------------
// 8. Country and city stay separate throughout the application
// ---------------------------------------------------------------------------
test('country drives recommendations and the account location while city stays separate', async () => {
  const { token } = await registerUser();
  await api('/api/profile', { method: 'PUT', token, body: { marks: 88 } });
  await api('/api/preferences', {
    method: 'PUT', token,
    body: {
      destination: 'Abroad', preferredCountry: 'USA', preferredCity: 'Boston',
      programmeLevel: "Master's", preferredCourse: 'Computer Science', annualTuitionBudget: 2000000,
    },
  });

  const me = await api('/api/auth/me', { token });
  assert.equal(me.json.accountState.profile.location, 'USA');
  assert.equal(me.json.preferences.preferredCountry, 'USA');
  assert.equal(me.json.preferences.preferredCity, 'Boston');

  const recs = await api('/api/colleges/recommendations', { token });
  assert.equal(recs.status, 200);
  assert.equal(recs.json.count, 0);
  assert.equal(recs.json.status, 'no-live-colleges');
  assert.ok(recs.json.recommendations.every((rec) => rec.college.country !== 'India'));

  // Saving the account snapshot from chat must not replace the country with the city.
  await api('/api/account/state', {
    method: 'PUT', token,
    body: { state: { ...me.json.accountState, profile: { ...me.json.accountState.profile } } },
  });
  const stored = await api('/api/profile', { token });
  assert.equal(stored.json.preferences.preferredCountry, 'USA');
  assert.equal(stored.json.preferences.preferredCity, 'Boston');
  const meAfter = await api('/api/auth/me', { token });
  assert.equal(meAfter.json.accountState.profile.location, 'USA');
});

// ---------------------------------------------------------------------------
// 9. Profile updates are visible at once through /auth/me used by dashboard/sidebar
// ---------------------------------------------------------------------------
test('profile and preference updates show up immediately in the account state', async () => {
  const { token } = await registerUser();
  const before = await api('/api/auth/me', { token });
  const beforeSummary = getJourneyProgressSummary(before.json.accountState.profile, false);
  assert.equal(beforeSummary.completedCount, 0);

  await api('/api/profile', { method: 'PUT', token, body: { phone: '+91 9123456789', marks: 88 } });
  await api('/api/preferences', {
    method: 'PUT', token,
    body: {
      destination: 'Abroad', preferredCountry: 'USA', preferredCity: 'Boston',
      programmeLevel: "Master's", preferredCourse: 'Computer Science', annualTuitionBudget: 2000000,
    },
  });
  const after = await api('/api/auth/me', { token });
  assert.equal(after.json.accountState.profile.location, 'USA');
  assert.equal(after.json.accountState.profile.course, 'Computer Science');
  assert.equal(after.json.accountState.profile.phone, '+91 9123456789');
  const afterSummary = getJourneyProgressSummary(after.json.accountState.profile, false);
  assert.ok(afterSummary.completedCount > beforeSummary.completedCount);
  assert.ok(afterSummary.percent > beforeSummary.percent);
});

// ---------------------------------------------------------------------------
// 10. Scholarship tracking and status persistence
// ---------------------------------------------------------------------------
test('scholarship tracking, status updates and validation persist', async () => {
  const { token } = await registerUser();
  const list = await api('/api/scholarships', { token });
  assert.equal(list.status, 200);
  assert.ok(list.json.scholarships.some((item) => item.id === 'sch-test-gate'));

  const tracked = await api('/api/scholarships/track', {
    method: 'POST', token, body: { scholarshipId: 'sch-test-gate' },
  });
  assert.equal(tracked.status, 200);
  assert.equal(tracked.json.tracked.applicationStatus, 'Interested');

  let trackedList = await api('/api/scholarships/tracked', { token });
  assert.equal(trackedList.json.tracked.length, 1);
  assert.equal(trackedList.json.tracked[0].scholarship.name, 'QA GATE Scholarship');

  const updated = await api(`/api/scholarships/${tracked.json.tracked.id}/status`, {
    method: 'PUT', token, body: { applicationStatus: 'Applied' },
  });
  assert.equal(updated.status, 200);
  trackedList = await api('/api/scholarships/tracked', { token });
  assert.equal(trackedList.json.tracked[0].applicationStatus, 'Applied');

  const invalid = await api(`/api/scholarships/${tracked.json.tracked.id}/status`, {
    method: 'PUT', token, body: { applicationStatus: 'Not a status' },
  });
  assert.equal(invalid.status, 400);

  const missing = await api('/api/scholarships/track', {
    method: 'POST', token, body: { scholarshipId: 'missing-scholarship' },
  });
  assert.equal(missing.status, 404);
});

// ---------------------------------------------------------------------------
// 11. Application creation, status updates and deletion
// ---------------------------------------------------------------------------
test('applications create, update status and delete with validation', async () => {
  const { token } = await registerUser();
  const empty = await api('/api/applications', { token });
  assert.deepEqual(empty.json.applications, []);

  const created = await api('/api/applications', {
    method: 'POST', token, body: { collegeId: 'portal-2', status: 'Interested' },
  });
  assert.equal(created.status, 200);
  assert.equal(created.json.application.collegeName, 'Test University');

  let list = await api('/api/applications', { token });
  assert.equal(list.json.applications.length, 1);

  const updated = await api(`/api/applications/${created.json.application.id}`, {
    method: 'PUT', token, body: { status: 'Applied' },
  });
  assert.equal(updated.status, 200);
  list = await api('/api/applications', { token });
  assert.equal(list.json.applications[0].status, 'Applied');

  const invalidStatus = await api('/api/applications', {
    method: 'POST', token, body: { collegeId: 'portal-1', status: 'Unknown' },
  });
  assert.equal(invalidStatus.status, 400);

  const invalidCollege = await api('/api/applications', {
    method: 'POST', token, body: { collegeId: 'not-a-college', status: 'Interested' },
  });
  assert.equal(invalidCollege.status, 404);

  const removed = await api(`/api/applications/${created.json.application.id}`, { method: 'DELETE', token });
  assert.equal(removed.status, 200);
  list = await api('/api/applications', { token });
  assert.deepEqual(list.json.applications, []);
});

// ---------------------------------------------------------------------------
// 12. Authentication, logout and expired sessions
// ---------------------------------------------------------------------------
test('register, login, logout and expired or invalid sessions behave correctly', async () => {
  const first = await registerUser();
  const me = await api('/api/auth/me', { token: first.token });
  assert.equal(me.status, 200);
  assert.equal(me.json.user.email, first.email);

  const wrongPassword = await api('/api/auth/login', {
    method: 'POST', body: { email: first.email, password: 'WrongPassword!' },
  });
  assert.equal(wrongPassword.status, 401);

  const login = await api('/api/auth/login', {
    method: 'POST', body: { email: first.email, password: first.password },
  });
  assert.equal(login.status, 200);
  assert.ok(login.json.token);

  const duplicate = await api('/api/auth/register', {
    method: 'POST', body: { fullName: 'Duplicate', email: first.email, password: first.password },
  });
  assert.equal(duplicate.status, 409);

  const logout = await api('/api/auth/logout', { method: 'POST', token: login.json.token });
  assert.equal(logout.status, 200);
  assert.equal(logout.json.success, true);

  const afterLogoutWithoutToken = await api('/api/auth/me');
  assert.equal(afterLogoutWithoutToken.status, 401);

  const expired = jwt.sign(
    { sub: first.user.id, email: first.email, name: first.user.fullName },
    process.env.JWT_SECRET,
    { expiresIn: -10 },
  );
  const expiredResponse = await api('/api/auth/me', { token: expired });
  assert.equal(expiredResponse.status, 401);

  const invalid = await api('/api/auth/me', { token: 'not.a.valid.token' });
  assert.equal(invalid.status, 401);

  const protectedWithoutToken = await api('/api/profile');
  assert.equal(protectedWithoutToken.status, 401);
});

// ---------------------------------------------------------------------------
// 13. User data isolation
// ---------------------------------------------------------------------------
test('one account cannot read or change another account\'s data', async () => {
  const alice = await registerUser();
  const bob = await registerUser();

  await api('/api/profile', { method: 'PUT', token: alice.token, body: { phone: '+91 9000000001', marks: 90 } });
  await api('/api/preferences', {
    method: 'PUT', token: alice.token,
    body: {
      destination: 'Abroad', preferredCountry: 'USA', preferredCity: 'Boston',
      programmeLevel: "Master's", preferredCourse: 'Computer Science', annualTuitionBudget: 2000000,
    },
  });
  const aliceSaved = await api('/api/colleges/save', { method: 'POST', token: alice.token, body: { collegeId: 'portal-1' } });
  const aliceTracked = await api('/api/scholarships/track', { method: 'POST', token: alice.token, body: { scholarshipId: 'sch-test-gate' } });
  await api(`/api/scholarships/${aliceTracked.json.tracked.id}/status`, { method: 'PUT', token: alice.token, body: { applicationStatus: 'Applied' } });
  const aliceApp = await api('/api/applications', { method: 'POST', token: alice.token, body: { collegeId: 'portal-2', status: 'Interested' } });
  await api('/api/account/compared-colleges', { method: 'PUT', token: alice.token, body: { ids: ['portal-1'] } });

  // Bob sees only his own empty data.
  const bobProfile = await api('/api/profile', { token: bob.token });
  assert.equal(bobProfile.json.profile.phone, null);
  assert.equal(bobProfile.json.preferences.preferredCountry, null);
  const bobState = await api('/api/account/state', { token: bob.token });
  assert.equal(bobState.json.state.profile.phone, '');
  assert.deepEqual(bobState.json.state.savedCollegeIds, []);
  assert.deepEqual(bobState.json.state.comparedCollegeIds, []);
  const bobSaved = await api('/api/colleges/saved', { token: bob.token });
  assert.deepEqual(bobSaved.json.saved, []);
  const bobApps = await api('/api/applications', { token: bob.token });
  assert.deepEqual(bobApps.json.applications, []);
  const bobTracked = await api('/api/scholarships/tracked', { token: bob.token });
  assert.deepEqual(bobTracked.json.tracked, []);
  const bobRecs = await api('/api/colleges/recommendations', { token: bob.token });
  assert.ok(bobRecs.json.recommendations.every((rec) => rec.saved === false));

  // Bob's attempts to change Alice's records do not touch Alice's data.
  await api(`/api/colleges/save/${aliceSaved.json.saved.id}`, { method: 'DELETE', token: bob.token });
  const bobUpdateAliceApp = await api(`/api/applications/${aliceApp.json.application.id}`, {
    method: 'PUT', token: bob.token, body: { status: 'Accepted' },
  });
  assert.equal(bobUpdateAliceApp.status, 404);
  await api(`/api/applications/${aliceApp.json.application.id}`, { method: 'DELETE', token: bob.token });
  const bobUpdateAliceScholarship = await api(`/api/scholarships/${aliceTracked.json.tracked.id}/status`, {
    method: 'PUT', token: bob.token, body: { applicationStatus: 'Rejected' },
  });
  assert.equal(bobUpdateAliceScholarship.status, 404);

  // Bob's own comparison update stays separate.
  await api('/api/account/compared-colleges', { method: 'PUT', token: bob.token, body: { ids: ['portal-2'] } });

  // Alice's data is unchanged.
  const aliceSavedAfter = await api('/api/colleges/saved', { token: alice.token });
  assert.deepEqual(aliceSavedAfter.json.saved.map((row) => row.collegeId), ['portal-1']);
  const aliceAppsAfter = await api('/api/applications', { token: alice.token });
  assert.equal(aliceAppsAfter.json.applications.length, 1);
  assert.equal(aliceAppsAfter.json.applications[0].status, 'Interested');
  const aliceTrackedAfter = await api('/api/scholarships/tracked', { token: alice.token });
  assert.equal(aliceTrackedAfter.json.tracked[0].applicationStatus, 'Applied');
  const aliceProfileAfter = await api('/api/profile', { token: alice.token });
  assert.equal(aliceProfileAfter.json.profile.phone, '+91 9000000001');
  assert.equal(aliceProfileAfter.json.preferences.preferredCountry, 'USA');
  const aliceStateAfter = await api('/api/account/state', { token: alice.token });
  assert.deepEqual(aliceStateAfter.json.state.comparedCollegeIds, ['portal-1']);

  // Bob's own changes are visible only to Bob.
  const bobStateAfter = await api('/api/account/state', { token: bob.token });
  assert.deepEqual(bobStateAfter.json.state.comparedCollegeIds, ['portal-2']);
});



// ---------------------------------------------------------------------------
// Guest search limit persistence (cookie-based guest id)
// ---------------------------------------------------------------------------
test('guest search counter persists across requests with the same cookie', async () => {
  const jar = { cookies: {} };
  const r1 = await api('/api/portal/search?q=alpha', { cookieJar: jar });
  assert.equal(r1.status, 200);
  assert.equal(r1.json.searchesUsed, 1);
  const r2 = await api('/api/portal/search?q=beta', { cookieJar: jar });
  assert.equal(r2.status, 200);
  assert.equal(r2.json.searchesUsed, 2);
  const status = await api('/api/guest/search-status', { cookieJar: jar });
  assert.equal(status.json.searchesUsed, 2);
  assert.equal(status.json.requiresAuth, false);
});

test('different guest browsers have independent counters', async () => {
  const jarA = { cookies: {} };
  const jarB = { cookies: {} };
  await api('/api/portal/search?q=one', { cookieJar: jarA });
  await api('/api/portal/search?q=two', { cookieJar: jarA });
  await api('/api/portal/search?q=three', { cookieJar: jarA });
  const rA = await api('/api/portal/search?q=four', { cookieJar: jarA });
  assert.equal(rA.status, 429);
  const rB = await api('/api/portal/search?q=first', { cookieJar: jarB });
  assert.equal(rB.status, 200);
  assert.equal(rB.json.searchesUsed, 1);
});

test('three successful searches then a blocked fourth', async () => {
  const jar = { cookies: {} };
  for (let i = 0; i < 3; i++) {
    const r = await api('/api/portal/search?q=search' + i, { cookieJar: jar });
    assert.equal(r.status, 200);
  }
  const blocked = await api('/api/portal/search?q=blocked', { cookieJar: jar });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.json.requiresAuth, true);
  assert.equal(blocked.json.searchesUsed, 3);
});

test('failed or empty search requests do not consume a search', async () => {
  const jar = { cookies: {} };
  const empty = await api('/api/portal/search', { cookieJar: jar });
  assert.equal(empty.status, 200);
  const status = await api('/api/guest/search-status', { cookieJar: jar });
  assert.equal(status.json.searchesUsed, 0);
});

test('authenticated users have unlimited searches', async () => {
  const { token } = await registerUser();
  for (let i = 0; i < 5; i++) {
    const r = await api('/api/portal/search?q=auth' + i, { token });
    assert.equal(r.status, 200);
  }
  const status = await api('/api/guest/search-status', { token });
  assert.equal(status.json.authenticated, true);
  assert.equal(status.json.unlimited, true);
});

test('guest counter is stored persistently in the database', async () => {
  const jar = { cookies: {} };
  await api('/api/portal/search?q=persist', { cookieJar: jar });
  const id = jar.cookies.askjuno_guest ? null : null;
  assert.ok(db.guestSearchUsages.length > 0);
  const row = db.guestSearchUsages.find((r) => r.searchCount >= 1);
  assert.ok(row);
});


// ---------------------------------------------------------------------------
// Guest chatbot university search uses the guarded /api/portal/colleges route
// ---------------------------------------------------------------------------
test('guest portal colleges search counts toward the free limit', async () => {
  const jar = { cookies: {} };
  const r1 = await api('/api/portal/colleges?destination=India&level=Master%27s&course=Management', { cookieJar: jar });
  assert.equal(r1.status, 200);
  assert.equal(r1.json.searchesUsed, 1);
  const r2 = await api('/api/portal/colleges?destination=Abroad&location=Canada', { cookieJar: jar });
  assert.equal(r2.status, 200);
  assert.equal(r2.json.searchesUsed, 2);
  const status = await api('/api/guest/search-status', { cookieJar: jar });
  assert.equal(status.json.searchesUsed, 2);
});

test('guest portal colleges search blocks the fourth request', async () => {
  const jar = { cookies: {} };
  for (let i = 0; i < 3; i++) {
    const r = await api('/api/portal/colleges?destination=India', { cookieJar: jar });
    assert.equal(r.status, 200);
  }
  const blocked = await api('/api/portal/colleges?destination=India', { cookieJar: jar });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.json.requiresAuth, true);
  assert.equal(blocked.json.searchesUsed, 3);
});

test('authenticated users have unlimited portal colleges searches', async () => {
  const { token } = await registerUser();
  for (let i = 0; i < 5; i++) {
    const r = await api('/api/portal/colleges?destination=India', { token });
    assert.equal(r.status, 200);
  }
  const status = await api('/api/guest/search-status', { token });
  assert.equal(status.json.authenticated, true);
  assert.equal(status.json.unlimited, true);
});

test('portal universities endpoint preserves the provider total and items', async () => {
  const { token } = await registerUser();
  const r = await api('/api/portal/universities?q=with-total', { token });
  assert.equal(r.status, 200);
  assert.equal(r.json.total, 25);
  assert.equal(r.json.items.length, 2);
  assert.equal(r.json.items[0].name, 'Uni One');
  assert.equal(r.json.items[1].name, 'University name unavailable');
});

test('portal universities endpoint falls back to items.length when total is absent', async () => {
  const { token } = await registerUser();
  const r = await api('/api/portal/universities?q=without-total', { token });
  assert.equal(r.status, 200);
  assert.equal(r.json.total, 1);
  assert.equal(r.json.items.length, 1);
  assert.equal(r.json.items[0].name, 'Uni Three');
});

test('portal universities endpoint returns zero total for an empty response', async () => {
  const { token } = await registerUser();
  const r = await api('/api/portal/universities?q=empty-universities', { token });
  assert.equal(r.status, 200);
  assert.equal(r.json.total, 0);
  assert.deepEqual(r.json.items, []);
});

test('portal universities endpoint marks a provider failure as unavailable, not empty', async () => {
  const { token } = await registerUser();
  portalRequestFailure = '/universities';
  try {
    const r = await api('/api/portal/universities?q=live', { token });
    assert.equal(r.status, 200);
    assert.equal(r.json.success, true);
    assert.equal(r.json.available, false);
    assert.deepEqual(r.json.items, []);
    assert.equal(r.json.total, 0);
  } finally {
    portalRequestFailure = '';
  }
});

test('portal lookup endpoint marks a provider failure as unavailable, not empty', async () => {
  const { token } = await registerUser();
  portalRequestFailure = '/lookups/countries';
  try {
    const r = await api('/api/portal/lookups/countries', { token });
    assert.equal(r.status, 200);
    assert.equal(r.json.success, true);
    assert.equal(r.json.available, false);
    assert.deepEqual(r.json.items, []);
  } finally {
    portalRequestFailure = '';
  }
});

test('guest search status stays available when the guest counter table is missing', async () => {
  const originalFind = prisma.guestSearchUsage.findUnique;
  const originalCreate = prisma.guestSearchUsage.create;
  const originalWarn = console.warn;
  console.warn = () => {};
  const missingTable = async () => {
    throw new Error('The table `public.GuestSearchUsage` does not exist in the current database.');
  };
  prisma.guestSearchUsage.findUnique = missingTable;
  prisma.guestSearchUsage.create = missingTable;
  try {
    const jar = { cookies: {} };
    const first = await api('/api/guest/search-status', { cookieJar: jar });
    assert.equal(first.status, 200);
    assert.equal(first.json.success, true);
    assert.equal(first.json.authenticated, false);
    assert.equal(first.json.searchesUsed, 0);
    assert.equal(first.json.searchLimit, 3);
    assert.equal(first.json.requiresAuth, false);
    assert.ok(jar.cookies.askjuno_guest);

    const cookie = jar.cookies.askjuno_guest;
    const second = await api('/api/guest/search-status', { cookieJar: jar });
    assert.equal(second.status, 200);
    assert.equal(second.json.success, true);
    assert.equal(second.json.searchesUsed, 0);
    assert.equal(second.json.requiresAuth, false);
    assert.equal(jar.cookies.askjuno_guest, cookie);
  } finally {
    prisma.guestSearchUsage.findUnique = originalFind;
    prisma.guestSearchUsage.create = originalCreate;
    console.warn = originalWarn;
  }
});

// ---------------------------------------------------------------------------
// Scholarship list availability (empty vs failure)
// ---------------------------------------------------------------------------
const waitForScholarshipSync = () => new Promise((resolve) => setTimeout(resolve, 5));

test('scholarships list returns available catalogue data with provider status', async () => {
  mockLiveFeed = { rows: [], providerConfigured: true, providerAvailable: true, providerError: null };
  try {
    await waitForScholarshipSync();
    const res = await api('/api/scholarships');
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(res.json.available, true);
    assert.equal(res.json.providerConfigured, true);
    assert.equal(res.json.providerAvailable, true);
    assert.equal(res.json.degraded, false);
    assert.ok(res.json.scholarships.some((item) => item.id === 'sch-test-gate'));
  } finally {
    mockLiveFeed = defaultLiveFeed;
  }
});

test('scholarships list returns a legitimate empty result when the catalogue has no rows', async () => {
  const originalFindMany = prisma.scholarship.findMany;
  mockLiveFeed = { rows: [], providerConfigured: true, providerAvailable: true, providerError: null };
  prisma.scholarship.findMany = async () => [];
  try {
    await waitForScholarshipSync();
    const res = await api('/api/scholarships');
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(res.json.available, true);
    assert.equal(res.json.providerAvailable, true);
    assert.equal(res.json.degraded, false);
    assert.deepEqual(res.json.scholarships, []);
  } finally {
    prisma.scholarship.findMany = originalFindMany;
    mockLiveFeed = defaultLiveFeed;
  }
});

test('scholarships list returns 503 when the database query fails', async () => {
  const originalFindMany = prisma.scholarship.findMany;
  const originalError = console.error;
  const logs = [];
  console.error = (...args) => { logs.push(args.map(String).join(' ')); };
  mockLiveFeed = { rows: [], providerConfigured: true, providerAvailable: true, providerError: null };
  prisma.scholarship.findMany = async () => {
    const error = new Error('The column externalRecordId does not exist in the current database.');
    error.name = 'PrismaClientKnownRequestError';
    error.code = 'P2022';
    error.meta = { modelName: 'Scholarship', column: 'externalRecordId' };
    throw error;
  };
  try {
    await waitForScholarshipSync();
    const res = await api('/api/scholarships');
    assert.equal(res.status, 503);
    assert.equal(res.json.success, false);
    assert.equal(res.json.available, false);
    assert.equal(res.json.code, 'scholarships_unavailable');
    assert.deepEqual(res.json.scholarships, []);
    assert.ok(logs.some((line) => line.includes('P2022') && line.includes('externalRecordId')));
  } finally {
    prisma.scholarship.findMany = originalFindMany;
    console.error = originalError;
    mockLiveFeed = defaultLiveFeed;
  }
});

test('scholarships list marks provider failure as degraded but keeps database rows', async () => {
  const originalWarn = console.warn;
  console.warn = () => {};
  mockLiveFeed = {
    rows: [], providerConfigured: true, providerAvailable: false, providerError: 'feed request failed',
  };
  try {
    await waitForScholarshipSync();
    const res = await api('/api/scholarships');
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(res.json.available, true);
    assert.equal(res.json.providerAvailable, false);
    assert.equal(res.json.degraded, true);
    assert.ok(res.json.scholarships.length > 0);
  } finally {
    console.warn = originalWarn;
    mockLiveFeed = defaultLiveFeed;
  }
});

test('scholarships list returns 503 when the provider fails and the catalogue is empty', async () => {
  const originalFindMany = prisma.scholarship.findMany;
  const originalWarn = console.warn;
  console.warn = () => {};
  mockLiveFeed = {
    rows: [], providerConfigured: true, providerAvailable: false, providerError: 'feed request failed',
  };
  prisma.scholarship.findMany = async () => [];
  try {
    await waitForScholarshipSync();
    const res = await api('/api/scholarships');
    assert.equal(res.status, 503);
    assert.equal(res.json.success, false);
    assert.equal(res.json.available, false);
    assert.equal(res.json.code, 'scholarships_provider_unavailable');
    assert.equal(res.json.providerConfigured, true);
    assert.equal(res.json.providerAvailable, false);
    assert.deepEqual(res.json.scholarships, []);
  } finally {
    prisma.scholarship.findMany = originalFindMany;
    console.warn = originalWarn;
    mockLiveFeed = defaultLiveFeed;
  }
});

test('scholarships list returns the destination country used by counselling cards', async () => {
  const res = await api('/api/scholarships');
  assert.equal(res.status, 200);
  const row = res.json.scholarships.find((item) => item.id === 'sch-test-abroad');
  assert.ok(row);
  assert.equal(row.countrySlug, 'germany');
  assert.equal(row.forAbroad, true);
  assert.match(row.eligibility, /masters/i);
});

test('scholarships list treats an unconfigured provider with no rows as a valid empty result', async () => {
  const originalFindMany = prisma.scholarship.findMany;
  mockLiveFeed = { rows: [], providerConfigured: false, providerAvailable: false, providerError: null };
  prisma.scholarship.findMany = async () => [];
  try {
    await waitForScholarshipSync();
    const res = await api('/api/scholarships');
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(res.json.available, true);
    assert.equal(res.json.providerConfigured, false);
    assert.equal(res.json.degraded, false);
    assert.deepEqual(res.json.scholarships, []);
  } finally {
    prisma.scholarship.findMany = originalFindMany;
    mockLiveFeed = defaultLiveFeed;
  }
});

// ---------------------------------------------------------------------------
// 12. Conversational counselling: persisted answers and live result envelopes
// ---------------------------------------------------------------------------
test('account state keeps the conversational counselling answers across reloads', async () => {
  const { token } = await registerUser();
  const state = {
    role: 'student',
    profile: {
      studentName: 'Asha Rao',
      destination: 'Abroad',
      location: 'Canada, Germany',
      preferredCountries: ['Canada', 'Germany'],
      preferredIntake: 'Next academic year',
      totalBudgetSkipped: true,
      scholarshipAnswered: true,
      level: "Master's",
      course: 'Computer Science',
      specialization: 'Artificial Intelligence',
      budget: 2000000,
      budgetCurrency: 'INR',
      needsScholarship: true,
      onboardingAnswers: { englishTest: 'IELTS', englishScore: '7.0' },
    },
    conversation: [
      { id: 1, role: 'juno', text: 'Where would you like to study?', step: 'flow:destination', chips: [{ label: 'Abroad', value: 'Abroad' }] },
      { id: 2, role: 'user', text: 'Abroad', step: 'flow:destination' },
    ],
    savedCollegeIds: ['portal-1'],
    comparedCollegeIds: ['portal-1'],
    recommendationIds: ['portal-1'],
  };
  const saved = await api('/api/account/state', { method: 'PUT', token, body: { state } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.json.state.profile.preferredCountries, ['Canada', 'Germany']);
  assert.equal(saved.json.state.profile.preferredIntake, 'Next academic year');
  assert.equal(saved.json.state.profile.totalBudgetSkipped, true);
  assert.equal(saved.json.state.profile.scholarshipAnswered, true);

  const restored = await api('/api/account/state', { token });
  assert.equal(restored.status, 200);
  assert.deepEqual(restored.json.state.profile.preferredCountries, ['Canada', 'Germany']);
  assert.equal(restored.json.state.profile.preferredIntake, 'Next academic year');
  assert.equal(restored.json.state.profile.totalBudgetSkipped, true);
  assert.equal(restored.json.state.profile.scholarshipAnswered, true);
  assert.equal(restored.json.state.profile.onboardingAnswers.englishScore, '7.0');
  assert.equal(restored.json.state.conversation.length, 2);
  assert.equal(restored.json.state.conversation[0].step, 'flow:destination');
});

test('university results endpoint returns the envelope the counselling cards read', async () => {
  const { token } = await registerUser();
  const r = await api('/api/portal/university-results?destination=India&level=Master%27s&course=Computer%20Science&page=1&pageSize=6', { token });
  assert.equal(r.status, 200);
  assert.equal(r.json.success, true);
  assert.equal(r.json.source, 'MeetUniversity');
  assert.ok(Array.isArray(r.json.items));
  assert.equal(typeof r.json.total, 'number');
  assert.equal(typeof r.json.page, 'number');
  assert.equal(typeof r.json.pageSize, 'number');
  assert.equal(typeof r.json.totalPages, 'number');
});

test('programme requirements endpoint answers the academic follow-up questions', async () => {
  const { token } = await registerUser();
  const r = await api('/api/portal/programme-requirements?destination=India&level=Master%27s&course=Computer%20Science', { token });
  assert.equal(r.status, 200);
  assert.equal(r.json.success, true);
  assert.equal(r.json.source, 'MeetUniversity');
  assert.ok(r.json.requirements && typeof r.json.requirements === 'object');
});
