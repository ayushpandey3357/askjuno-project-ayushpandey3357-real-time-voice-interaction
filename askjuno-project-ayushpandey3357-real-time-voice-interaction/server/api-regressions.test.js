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
process.env.PORTAL_API_URL = '';
process.env.PORTAL_CLIENT_ID = '';
process.env.PORTAL_CLIENT_SECRET = '';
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
  id: 'sch-test-abroad', name: 'QA Abroad Merit Award', eligibility: 'Top academic record',
  amount: 'Full tuition', deadline: 'May 15', forAbroad: true,
});

mock.module('./db.js', { namedExports: { prisma } });
mock.module('./scholarships.js', {
  namedExports: {
    fetchLiveScholarships: async () => [],
    SCHOLARSHIPS_CACHE_TTL_MS: 1,
    FIND_SCHOLARSHIP_TTL_MS: 1,
    findScholarshipEnabled: () => false,
  },
});

const { default: app } = await import('./index.js');
const jwt = (await import('jsonwebtoken')).default;
const { COLLEGES } = await import('./catalog.js');
const { getJourneyProgressSummary } = await import('../src/lib/journeyProgress.ts');

let server;
let baseUrl;

async function api(path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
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
  const saveMit = await api('/api/colleges/save', { method: 'POST', token, body: { collegeId: 'ab-mit-usa' } });
  assert.equal(saveMit.status, 200);

  // Stale recommendation rows from an earlier visit listed Stanford as saved.
  db.recommendations.push({
    id: 'stale-rec', user_id: user.id, collegeId: 'ab-stanford-usa',
    collegeName: 'Stanford University', location: 'Stanford, USA',
    recommendationScore: 53, recommendationCategory: 'Ambitious', createdAt: now(),
  });

  const recs = await api('/api/colleges/recommendations', { token });
  assert.equal(recs.status, 200);
  assert.ok(recs.json.count >= 2);
  const byId = new Map(recs.json.recommendations.map((rec) => [rec.college.id, rec]));
  assert.equal(byId.get('ab-mit-usa').saved, true);
  assert.equal(byId.get('ab-stanford-usa').saved, false);
  for (const rec of recs.json.recommendations) {
    const savedRows = db.savedColleges.filter((row) => row.user_id === user.id && row.collegeId === rec.college.id);
    assert.equal(rec.saved, savedRows.length > 0);
  }

  await api('/api/colleges/save', { method: 'POST', token, body: { collegeId: 'ab-stanford-usa' } });
  const afterSave = await api('/api/colleges/recommendations', { token });
  const afterMap = new Map(afterSave.json.recommendations.map((rec) => [rec.college.id, rec]));
  assert.equal(afterMap.get('ab-stanford-usa').saved, true);
  assert.equal(afterMap.get('ab-mit-usa').saved, true);
});

// ---------------------------------------------------------------------------
// 4. Saved college list and count update immediately
// ---------------------------------------------------------------------------
test('saving and removing a college updates the saved list at once', async () => {
  const { token } = await registerUser();
  const initial = await api('/api/colleges/saved', { token });
  assert.equal(initial.json.saved.length, 0);

  const saved = await api('/api/colleges/save', { method: 'POST', token, body: { collegeId: 'ab-mit-usa' } });
  assert.equal(saved.status, 200);
  const afterSave = await api('/api/colleges/saved', { token });
  assert.equal(afterSave.json.saved.length, 1);
  assert.equal(afterSave.json.saved[0].collegeId, 'ab-mit-usa');

  const savedAgain = await api('/api/colleges/save', { method: 'POST', token, body: { collegeId: 'ab-mit-usa' } });
  assert.equal(savedAgain.status, 200);
  const afterDuplicate = await api('/api/colleges/saved', { token });
  assert.equal(afterDuplicate.json.saved.length, 1);

  const removed = await api(`/api/colleges/save/${saved.json.saved.id}`, { method: 'DELETE', token });
  assert.equal(removed.status, 200);
  const afterRemove = await api('/api/colleges/saved', { token });
  assert.equal(afterRemove.json.saved.length, 0);
});

// ---------------------------------------------------------------------------
// 5. Comparison add/remove and persistence
// ---------------------------------------------------------------------------
test('compared colleges add, remove, cap at three and persist in account state', async () => {
  const { token } = await registerUser();
  let state = await api('/api/account/compared-colleges', {
    method: 'PUT', token, body: { ids: ['ab-mit-usa'] },
  });
  assert.deepEqual(state.json.state.comparedCollegeIds, ['ab-mit-usa']);

  state = await api('/api/account/compared-colleges', {
    method: 'PUT', token, body: { ids: ['ab-mit-usa', 'ab-stanford-usa'] },
  });
  assert.deepEqual(state.json.state.comparedCollegeIds, ['ab-mit-usa', 'ab-stanford-usa']);

  const comparison = await api('/api/colleges/compare?ids=ab-mit-usa,ab-stanford-usa', { token });
  assert.equal(comparison.status, 200);
  assert.deepEqual(comparison.json.colleges.map((college) => college.id), ['ab-mit-usa', 'ab-stanford-usa']);

  state = await api('/api/account/compared-colleges', {
    method: 'PUT', token, body: { ids: ['ab-mit-usa'] },
  });
  assert.deepEqual(state.json.state.comparedCollegeIds, ['ab-mit-usa']);

  const restored = await api('/api/account/state', { token });
  assert.deepEqual(restored.json.state.comparedCollegeIds, ['ab-mit-usa']);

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
    recommendationIds: ['ab-mit-usa'],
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
  assert.ok(recs.json.count >= 1, 'city must not zero out recommendations when country is USA');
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
    method: 'POST', token, body: { collegeId: 'ab-stanford-usa', status: 'Interested' },
  });
  assert.equal(created.status, 200);
  assert.equal(created.json.application.collegeName, 'Stanford University');

  let list = await api('/api/applications', { token });
  assert.equal(list.json.applications.length, 1);

  const updated = await api(`/api/applications/${created.json.application.id}`, {
    method: 'PUT', token, body: { status: 'Applied' },
  });
  assert.equal(updated.status, 200);
  list = await api('/api/applications', { token });
  assert.equal(list.json.applications[0].status, 'Applied');

  const invalidStatus = await api('/api/applications', {
    method: 'POST', token, body: { collegeId: 'ab-mit-usa', status: 'Unknown' },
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
  const aliceSaved = await api('/api/colleges/save', { method: 'POST', token: alice.token, body: { collegeId: 'ab-mit-usa' } });
  const aliceTracked = await api('/api/scholarships/track', { method: 'POST', token: alice.token, body: { scholarshipId: 'sch-test-gate' } });
  await api(`/api/scholarships/${aliceTracked.json.tracked.id}/status`, { method: 'PUT', token: alice.token, body: { applicationStatus: 'Applied' } });
  const aliceApp = await api('/api/applications', { method: 'POST', token: alice.token, body: { collegeId: 'ab-stanford-usa', status: 'Interested' } });
  await api('/api/account/compared-colleges', { method: 'PUT', token: alice.token, body: { ids: ['ab-mit-usa'] } });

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
  await api('/api/account/compared-colleges', { method: 'PUT', token: bob.token, body: { ids: ['ab-stanford-usa'] } });

  // Alice's data is unchanged.
  const aliceSavedAfter = await api('/api/colleges/saved', { token: alice.token });
  assert.deepEqual(aliceSavedAfter.json.saved.map((row) => row.collegeId), ['ab-mit-usa']);
  const aliceAppsAfter = await api('/api/applications', { token: alice.token });
  assert.equal(aliceAppsAfter.json.applications.length, 1);
  assert.equal(aliceAppsAfter.json.applications[0].status, 'Interested');
  const aliceTrackedAfter = await api('/api/scholarships/tracked', { token: alice.token });
  assert.equal(aliceTrackedAfter.json.tracked[0].applicationStatus, 'Applied');
  const aliceProfileAfter = await api('/api/profile', { token: alice.token });
  assert.equal(aliceProfileAfter.json.profile.phone, '+91 9000000001');
  assert.equal(aliceProfileAfter.json.preferences.preferredCountry, 'USA');
  const aliceStateAfter = await api('/api/account/state', { token: alice.token });
  assert.deepEqual(aliceStateAfter.json.state.comparedCollegeIds, ['ab-mit-usa']);

  // Bob's own changes are visible only to Bob.
  const bobStateAfter = await api('/api/account/state', { token: bob.token });
  assert.deepEqual(bobStateAfter.json.state.comparedCollegeIds, ['ab-stanford-usa']);
});

// Guard against fixture drift in the catalogue IDs used above.
test('regression fixture college IDs exist in the catalogue', () => {
  const ids = new Set(COLLEGES.map((college) => college.id));
  for (const id of ['ab-mit-usa', 'ab-stanford-usa']) assert.ok(ids.has(id), `${id} missing from catalogue`);
});
