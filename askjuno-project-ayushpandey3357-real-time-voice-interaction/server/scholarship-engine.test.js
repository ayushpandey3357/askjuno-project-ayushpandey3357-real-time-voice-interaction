// ============================================================================
// ASK JUNO — Scholarship Engine integration tests
// ============================================================================
// Starts the real Ask Juno Express app against an in-memory Prisma stand-in
// and a local fake Scholarship Engine HTTP server. No production database or
// external API is touched.
// ============================================================================
import assert from 'node:assert/strict';
import http from 'node:http';
import test, { after, before, mock } from 'node:test';

process.env.VERCEL = '1';
process.env.JWT_SECRET = 'askjuno-test-secret-that-is-at-least-32-characters-long';
process.env.EMAIL_MODE = 'mock';
process.env.MEETUNIVERSITY_API_URL = '';
process.env.MEETUNIVERSITY_CLIENT_ID = '';
process.env.MEETUNIVERSITY_CLIENT_SECRET = '';
process.env.SCHOLARSHIP_ENGINE_URL = '';
process.env.FINDSCHOLARSHIP_BASE_URL = '';
process.env.SCHOLARSHIP_ENGINE_TIMEOUT_MS = '1000';
process.env.SCHOLARSHIP_ENGINE_RETRY_DELAY_MS = '10';
process.env.SCHOLARSHIP_ENGINE_CACHE_TTL_MS = '60000';

const ENGINE_EMAIL = 'engine-test@askjuno-test.invalid';
const ENGINE_PASSWORD = 'engine-test-password-not-real';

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
const now = () => new Date(Date.UTC(2026, 5, 1) + sequence++ * 1000);
const defined = (value = {}) =>
  Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined));
const clone = (value) => (value == null ? value : structuredClone(value));

function matches(record, where = {}) {
  return Object.entries(where).every(([key, condition]) => {
    if (key === 'user_id_scholarship_id') {
      return record.user_id === condition.user_id && record.scholarship_id === condition.scholarship_id;
    }
    if (key === 'user_id_collegeId') {
      return record.user_id === condition.user_id && record.collegeId === condition.collegeId;
    }
    if (condition && typeof condition === 'object' && !(condition instanceof Date)) {
      if ('in' in condition) return condition.in.includes(record[key]);
      if ('notIn' in condition) return !condition.notIn.includes(record[key]);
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
  preferredState: null, preferredCity: null, nationality: null, programmeLevel: null,
  preferredCourse: null, annualTuitionBudget: null, totalBudget: null,
  accommodationType: null, accommodationBudget: null, services: null,
  needsScholarship: false, createdAt: now(), updatedAt: now(),
});
const progressDefaults = (userId, data = {}) => ({
  id: nextId('progress'), user_id: userId, currentStep: 'destination',
  completedSteps: '', journeyStatus: 'in_progress', createdAt: now(), updatedAt: now(), ...data,
});

const prisma = {
  user: {
    async findUnique({ where, include } = {}) {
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
      // The real Prisma nested create adds the default profile/preferences/progress rows.
      if (data.profile?.create) db.profiles.push({ ...profileDefaults(user.id), ...defined(data.profile.create) });
      if (data.preferences?.create) db.preferences.push({ ...preferencesDefaults(user.id), ...defined(data.preferences.create) });
      if (data.progress?.create) db.progress.push(progressDefaults(user.id, defined(data.progress.create)));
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
      if (row) Object.assign(row, defined(update), { updatedAt: now() });
      else {
        row = { user_id: where.user_id, stateJson: create.stateJson, createdAt: now(), updatedAt: now() };
        db.accountStates.push(row);
      }
      return clone(row);
    },
    async update({ where, data }) {
      const row = db.accountStates.find((item) => item.user_id === where.user_id);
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
      if (row) Object.assign(row, defined(update), { updatedAt: now() });
      else {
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
      if (row) Object.assign(row, defined(update), { updatedAt: now() });
      else {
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
      if (row) Object.assign(row, defined(update), { updatedAt: now() });
      else {
        row = progressDefaults(where.user_id, defined(create));
        db.progress.push(row);
      }
      return clone(row);
    },
  },
  savedCollege: {
    async findMany({ where, orderBy } = {}) {
      return clone(orderRows(db.savedColleges.filter((item) => matches(item, where)), orderBy));
    },
    async upsert({ where, create }) {
      const existing = db.savedColleges.find((item) => matches(item, where));
      if (existing) return clone(existing);
      const row = { id: nextId('saved'), savedAt: now(), ...defined(create) };
      db.savedColleges.push(row);
      return clone(row);
    },
    async deleteMany({ where }) {
      const beforeCount = db.savedColleges.length;
      db.savedColleges = db.savedColleges.filter((item) => !matches(item, where));
      return { count: beforeCount - db.savedColleges.length };
    },
  },
  collegeRecommendation: {
    async findMany({ where, orderBy } = {}) {
      return clone(orderRows(db.recommendations.filter((item) => matches(item, where)), orderBy));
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
  },
  scholarship: {
    async findUnique({ where }) {
      return clone(db.scholarships.find((item) => matches(item, where)) || null);
    },
    async findMany({ where } = {}) {
      return clone(db.scholarships.filter((item) => matches(item, where)));
    },
    async update({ where, data }) {
      const row = db.scholarships.find((item) => matches(item, where));
      if (!row) throw new Error('Scholarship not found');
      Object.assign(row, defined(data));
      return clone(row);
    },
    async upsert({ where, update, create }) {
      let row = db.scholarships.find((item) => matches(item, where));
      if (row) Object.assign(row, defined(update));
      else {
        row = { id: nextId('scholarship'), createdAt: now(), ...defined(create) };
        db.scholarships.push(row);
      }
      return clone(row);
    },
  },
  studentScholarship: {
    async findMany({ where, include, orderBy } = {}) {
      const rows = orderRows(db.studentScholarships.filter((item) => matches(item, where)), orderBy);
      return clone(rows.map((row) => ({
        ...row,
        ...(include?.scholarship
          ? { scholarship: db.scholarships.find((item) => item.id === row.scholarship_id) || null }
          : {}),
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
  async $transaction(argument) {
    if (typeof argument === 'function') return argument(prisma);
    return Promise.all(argument);
  },
};

mock.module('./db.js', { namedExports: { prisma } });
mock.module('./scholarships.js', {
  namedExports: {
    fetchLiveScholarships: async () => ({
      rows: [], providerConfigured: false, providerAvailable: false, providerError: null,
    }),
    SCHOLARSHIPS_CACHE_TTL_MS: 1,
    FIND_SCHOLARSHIP_TTL_MS: 1,
    findScholarshipEnabled: () => false,
  },
});

// ---------------------------------------------------------------------------
// Fake Scholarship Engine HTTP server
// ---------------------------------------------------------------------------
const engine = {
  loginCalls: 0,
  admin: true,
  validTokens: new Set(),
  expireNextToken: false,
  unauthorizedCount: 0,
  lastBearerToken: '',
  lastReportBody: null,
  reports: [{
    id: 'rep-1',
    record_id: 'germany-abc123',
    country_slug: 'germany',
    reason: 'Deadline has changed',
    status: 'open',
    created_at: '2026-06-01T00:00:00.000Z',
    scholarship: {
      record_id: 'germany-abc123',
      scholarship_name: 'DAAD Postgraduate Award',
      provider: 'DAAD',
      application_deadline: '2026-10-31',
      application_status: 'open',
    },
    country: { slug: 'germany', name: 'Germany', code: 'DE' },
  }],
  nextReportId: 2,
};

const countryList = [
  {
    slug: 'germany', name: 'Germany', code: 'DE', total: 2,
    verified_eligibility_count: 1, open_scholarships_count: 2, official_source_count: 3,
    summary: 'German funding opportunities',
  },
  {
    slug: 'india', name: 'India', code: 'IN', total: 1,
    summary: { text: 'Indian scholarships', verified_eligibility: 1, open: 1, official_sources_count: 1 },
  },
  { slug: 'empty', name: 'Empty Land', code: 'EL', total: 0 },
];

const germanyDetail = {
  slug: 'germany',
  name: 'Germany',
  code: 'DE',
  summary: 'German funding opportunities',
  total_scholarships: 2,
  verified_eligibility_count: 1,
  open_scholarships_count: 2,
  official_source_count: 3,
  scholarships: [
    {
      record_id: 'germany-abc123',
      country_slug: 'germany',
      scholarship_name: 'DAAD Postgraduate Award',
      provider: 'DAAD',
      award_value: '934',
      currency: 'eur',
      funding_duration: '12 to 24 months',
      funding_coverage: 'Tuition and monthly stipend',
      application_deadline: '2026-10-31',
      application_status: 'open',
      study_levels: ['Masters', 'PhD'],
      study_fields: ['Computer Science', 'Engineering'],
      eligible_nationalities: ['India'],
      india_eligibility: 'verified',
      eligibility_requirements: ['Bachelor degree', 'Two years of work experience'],
      eligibility_basis: 'Official DAAD page',
      official_application_url: 'https://example.org/daad-apply',
      supporting_sources: [
        { title: 'DAAD official page', url: 'https://daad.example.org/scholarships' },
        'https://daad.example.org/faq',
      ],
      source_url: 'https://daad.example.org/source',
    },
    {
      record_id: 'germany-def456',
      country_slug: 'germany',
      scholarship_name: 'Germany Merit Award',
      provider: 'Merit Foundation',
      award_value: 'Full tuition',
      currency: 'EUR',
      application_deadline: '2027-01-15',
      application_status: 'open',
      study_levels: ['Bachelor'],
      study_fields: ['Engineering'],
      eligible_nationalities: ['International students'],
      india_eligibility: 'unverified',
      official_application_url: 'javascript:alert(1)',
      source_url: 'https://merit.example.org/source',
    },
  ],
};

const indiaDetail = {
  slug: 'india',
  name: 'India',
  code: 'IN',
  total: 1,
  verified_eligibility_count: 1,
  open_count: 1,
  official_sources_count: 1,
  scholarships: [
    {
      record_id: 'india-abc789',
      country_slug: 'india',
      scholarship_name: 'National Merit Scholarship',
      provider: 'Government of India',
      award_value: '12000',
      currency: 'INR',
      application_deadline: '2026-09-30',
      application_status: 'open',
      study_levels: ['Undergraduate'],
      study_fields: ['Science'],
      eligible_nationalities: ['India'],
      india_eligibility: 'verified',
      official_application_url: 'https://scholarships.example.gov.in/apply',
    },
  ],
};

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
  res.end(payload);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
}

function fakeToken(isAdmin) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    sub: 'engine-test-user',
    email: ENGINE_EMAIL,
    is_admin: isAdmin,
    exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString('base64url');
  return `${header}.${payload}.fake-signature`;
}

function checkEngineAuth(req, res, { requireAdmin = false } = {}) {
  if (engine.expireNextToken) {
    engine.expireNextToken = false;
    engine.unauthorizedCount += 1;
    sendJson(res, 401, { error: 'Token expired' });
    return false;
  }
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token || !engine.validTokens.has(token)) {
    engine.unauthorizedCount += 1;
    sendJson(res, 401, { error: 'Authentication required' });
    return false;
  }
  engine.lastBearerToken = token;
  if (requireAdmin && !engine.admin) {
    sendJson(res, 403, { error: 'Admin only' });
    return false;
  }
  return true;
}

const engineServer = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const path = url.pathname;

  if (req.method === 'POST' && path === '/api/auth/login') {
    const body = await readJsonBody(req);
    engine.loginCalls += 1;
    if (body.email !== ENGINE_EMAIL || body.password !== ENGINE_PASSWORD) {
      return sendJson(res, 401, { error: 'Invalid credentials' });
    }
    const token = fakeToken(engine.admin);
    engine.validTokens.add(token);
    return sendJson(res, 200, {
      ok: true,
      token,
      user: { email: body.email },
      is_admin: engine.admin,
    });
  }

  if (req.method === 'GET' && path === '/api/countries') {
    if (!checkEngineAuth(req, res)) return;
    return sendJson(res, 200, countryList);
  }

  if (req.method === 'GET' && path.startsWith('/api/countries/')) {
    if (!checkEngineAuth(req, res)) return;
    const slug = decodeURIComponent(path.slice('/api/countries/'.length));
    if (slug === 'germany') return sendJson(res, 200, germanyDetail);
    if (slug === 'india') return sendJson(res, 200, indiaDetail);
    return sendJson(res, 404, { error: 'Country not found' });
  }

  if (req.method === 'POST' && path === '/api/reports') {
    if (!checkEngineAuth(req, res)) return;
    const body = await readJsonBody(req);
    engine.lastReportBody = body;
    const report = {
      id: `rep-${engine.nextReportId++}`,
      ...body,
      status: 'open',
      created_at: '2026-06-02T00:00:00.000Z',
    };
    engine.reports.push(report);
    return sendJson(res, 200, { ok: true, report });
  }

  if (req.method === 'GET' && path === '/api/reports') {
    if (!checkEngineAuth(req, res, { requireAdmin: true })) return;
    return sendJson(res, 200, { reports: engine.reports });
  }

  if (req.method === 'DELETE' && path.startsWith('/api/reports/')) {
    if (!checkEngineAuth(req, res, { requireAdmin: true })) return;
    const id = decodeURIComponent(path.slice('/api/reports/'.length));
    const index = engine.reports.findIndex((report) => report.id === id);
    if (index < 0) return sendJson(res, 404, { error: 'Report not found' });
    engine.reports.splice(index, 1);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && path === '/api/admin/summary') {
    if (!checkEngineAuth(req, res, { requireAdmin: true })) return;
    return sendJson(res, 200, {
      total_countries: countryList.length,
      countries_with_scholarships: countryList.filter((country) => country.total > 0).length,
      total_scholarships: countryList.reduce((sum, country) => sum + country.total, 0),
      total_reports: engine.reports.length,
    });
  }

  return sendJson(res, 404, { error: 'Not found' });
});

await new Promise((resolve) => engineServer.listen(0, '127.0.0.1', resolve));
const engineBaseUrl = `http://127.0.0.1:${engineServer.address().port}`;
process.env.SCHOLARSHIP_ENGINE_BASE_URL = engineBaseUrl;
process.env.SCHOLARSHIP_ENGINE_EMAIL = ENGINE_EMAIL;
process.env.SCHOLARSHIP_ENGINE_PASSWORD = ENGINE_PASSWORD;
process.env.SCHOLARSHIP_ADMIN_EMAILS = '';

const { default: app } = await import('./index.js');
const {
  clearScholarshipEngineCache,
  normalizeAdminSummary,
  normalizeCountry,
  normalizeCountryDetail,
} = await import('./services/scholarshipEngine.js');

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
  return { status: response.status, json, text: JSON.stringify(json) };
}

let userCounter = 0;
async function registerUser(emailOverride) {
  const password = 'TestPass123!';
  const email = emailOverride || `scholar-test-${++userCounter}@askjuno-test.invalid`;
  const response = await api('/api/auth/register', {
    method: 'POST',
    body: { fullName: 'Scholarship Tester', email, password },
  });
  assert.equal(response.status, 201, JSON.stringify(response.json));
  return { token: response.json.token, user: response.json.user, email, password };
}

async function closedPortUrl() {
  const temp = http.createServer();
  await new Promise((resolve) => temp.listen(0, '127.0.0.1', resolve));
  const { port } = temp.address();
  await new Promise((resolve) => temp.close(resolve));
  return `http://127.0.0.1:${port}`;
}

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await new Promise((resolve) => engineServer.close(resolve));
});

// ---------------------------------------------------------------------------
// 1. Engine authentication, country listing and secret handling
// ---------------------------------------------------------------------------
test('Scholarship Engine sign-in stays on the server and country listing is normalized', async () => {
  clearScholarshipEngineCache();
  engine.loginCalls = 0;
  const { token } = await registerUser();
  const response = await api('/api/scholarships/countries', { token });
  assert.equal(response.status, 200, JSON.stringify(response.json));
  assert.equal(engine.loginCalls, 1);
  assert.ok(engine.lastBearerToken);
  assert.notEqual(engine.lastBearerToken, token, 'Ask Juno JWT must never be sent to the engine');
  assert.ok(!response.text.includes(ENGINE_PASSWORD), 'engine password must not reach the browser');
  assert.ok(!response.text.includes(engine.lastBearerToken), 'engine token must not reach the browser');
  assert.ok(!response.text.includes(ENGINE_EMAIL), 'engine account email must not reach the browser');

  const countries = response.json.countries;
  assert.equal(countries.length, 3);
  const germany = countries.find((country) => country.slug === 'germany');
  assert.equal(germany.name, 'Germany');
  assert.equal(germany.code, 'DE');
  assert.equal(germany.totalScholarships, 2);
  assert.equal(germany.verifiedEligibilityCount, 1);
  assert.equal(germany.openScholarshipsCount, 2);
  assert.equal(germany.officialSourceCount, 3);
  const india = countries.find((country) => country.slug === 'india');
  assert.equal(india.verifiedEligibilityCount, 1);
  assert.equal(india.openScholarshipsCount, 1);
  assert.equal(india.officialSourceCount, 1);
  assert.equal(india.summary, 'Indian scholarships');

  // Protected: no Ask Juno login means no access.
  const unauthorized = await api('/api/scholarships/countries');
  assert.equal(unauthorized.status, 401);
});

test('an expired engine token is renewed once and the request still succeeds', async () => {
  clearScholarshipEngineCache();
  engine.loginCalls = 0;
  engine.unauthorizedCount = 0;
  engine.expireNextToken = true;
  const { token } = await registerUser();
  const response = await api('/api/scholarships/countries', { token });
  assert.equal(response.status, 200, JSON.stringify(response.json));
  assert.ok(engine.loginCalls >= 2, 'the service must sign in again after a 401');
  assert.ok(engine.unauthorizedCount >= 1);
});

test('engine sign-in failure returns a clear 503 and never crashes the app', async () => {
  clearScholarshipEngineCache();
  const originalPassword = process.env.SCHOLARSHIP_ENGINE_PASSWORD;
  process.env.SCHOLARSHIP_ENGINE_PASSWORD = 'wrong-engine-password';
  try {
    const { token } = await registerUser();
    const response = await api('/api/scholarships/countries', { token });
    assert.equal(response.status, 503);
    assert.equal(response.json.success, false);
    assert.match(response.json.error, /sign-in failed/i);
    assert.ok(!response.text.includes('wrong-engine-password'));
    const health = await api('/api/health');
    assert.equal(health.status, 200);
  } finally {
    process.env.SCHOLARSHIP_ENGINE_PASSWORD = originalPassword;
    clearScholarshipEngineCache();
  }
});

// ---------------------------------------------------------------------------
// 2. Country detail and invalid country
// ---------------------------------------------------------------------------
test('country detail uses the actual API fields and rejects invalid countries', async () => {
  const { token } = await registerUser();
  const response = await api('/api/scholarships/countries/germany', { token });
  assert.equal(response.status, 200, JSON.stringify(response.json));
  const country = response.json.country;
  assert.equal(country.slug, 'germany');
  assert.equal(country.scholarships.length, 2);

  const [daad, merit] = country.scholarships;
  assert.equal(daad.recordId, 'germany-abc123');
  assert.equal(daad.scholarshipName, 'DAAD Postgraduate Award');
  assert.equal(daad.provider, 'DAAD');
  assert.equal(daad.awardValue, '934');
  assert.equal(daad.awardAmount, 934);
  assert.equal(daad.currency, 'EUR');
  assert.equal(daad.fundingDuration, '12 to 24 months');
  assert.equal(daad.fundingCoverage, 'Tuition and monthly stipend');
  assert.equal(daad.applicationDeadline, '2026-10-31');
  assert.equal(daad.applicationDeadlineIso, '2026-10-31');
  assert.equal(daad.applicationStatus, 'open');
  assert.deepEqual(daad.studyLevels, ['Masters', 'PhD']);
  assert.deepEqual(daad.studyFields, ['Computer Science', 'Engineering']);
  assert.deepEqual(daad.eligibleNationalities, ['India']);
  assert.equal(daad.indiaEligibility, 'verified');
  assert.deepEqual(daad.eligibilityRequirements, ['Bachelor degree', 'Two years of work experience']);
  assert.equal(daad.eligibilityBasis, 'Official DAAD page');
  assert.equal(daad.officialApplicationUrl, 'https://example.org/daad-apply');
  assert.equal(daad.supportingSources.length, 3);
  assert.equal(daad.supportingSources[0].label, 'DAAD official page');
  assert.equal(daad.officialSourceCount, 3);

  // Non-numeric award stays non-numeric; unsafe URL is removed.
  assert.equal(merit.awardValue, 'Full tuition');
  assert.equal(merit.awardAmount, null);
  assert.equal(merit.officialApplicationUrl, null);
  assert.equal(merit.indiaEligibility, 'unverified');

  const invalid = await api('/api/scholarships/countries/atlantis', { token });
  assert.equal(invalid.status, 404);
  assert.equal(invalid.json.success, false);
  assert.match(invalid.json.error, /not found/i);

  const badSlug = await api('/api/scholarships/countries/bad%20slug', { token });
  assert.equal(badSlug.status, 400);
});

// ---------------------------------------------------------------------------
// 3. API unavailable
// ---------------------------------------------------------------------------
test('an unavailable Scholarship Engine returns a clear gateway error without crashing', async () => {
  const originalBase = process.env.SCHOLARSHIP_ENGINE_BASE_URL;
  const originalTimeout = process.env.SCHOLARSHIP_ENGINE_TIMEOUT_MS;
  process.env.SCHOLARSHIP_ENGINE_BASE_URL = await closedPortUrl();
  process.env.SCHOLARSHIP_ENGINE_TIMEOUT_MS = '300';
  clearScholarshipEngineCache();
  try {
    const { token } = await registerUser();
    const response = await api('/api/scholarships/countries', { token });
    assert.ok([502, 504].includes(response.status), `unexpected status ${response.status}`);
    assert.equal(response.json.success, false);
    assert.match(response.json.error, /unavailable|did not answer/i);
    const health = await api('/api/health');
    assert.equal(health.status, 200);
  } finally {
    process.env.SCHOLARSHIP_ENGINE_BASE_URL = originalBase;
    process.env.SCHOLARSHIP_ENGINE_TIMEOUT_MS = originalTimeout;
    clearScholarshipEngineCache();
  }
});

// ---------------------------------------------------------------------------
// 4. Saving and tracking an engine scholarship, duplicate handling
// ---------------------------------------------------------------------------
test('saving an engine scholarship maps record_id to one tracking row and avoids duplicates', async () => {
  const { token, user } = await registerUser();
  const payload = { recordId: 'germany-abc123', countrySlug: 'germany' };

  const first = await api('/api/scholarships/engine/track', { method: 'POST', token, body: payload });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.equal(first.json.tracked.applicationStatus, 'Interested');
  assert.equal(first.json.scholarship.externalRecordId, 'germany-abc123');
  assert.equal(first.json.scholarship.countrySlug, 'germany');
  assert.equal(first.json.scholarship.name, 'DAAD Postgraduate Award');
  assert.equal(first.json.scholarship.source, 'DAAD');
  assert.equal(first.json.scholarship.forAbroad, true);
  assert.equal(first.json.scholarship.verified, true);
  assert.equal(first.json.scholarship.applicationUrl, 'https://example.org/daad-apply');
  assert.match(first.json.scholarship.amount, /EUR 934/);
  assert.equal(first.json.scholarship.deadline, '2026-10-31');

  // Same record again: same local Scholarship id and no second tracking row.
  const second = await api('/api/scholarships/engine/track', { method: 'POST', token, body: payload });
  assert.equal(second.status, 200);
  assert.equal(second.json.scholarship.id, first.json.scholarship.id);
  assert.equal(second.json.tracked.id, first.json.tracked.id);

  assert.equal(db.scholarships.filter((row) => row.externalRecordId === 'germany-abc123').length, 1);
  assert.equal(db.studentScholarships.filter((row) => row.user_id === user.id).length, 1);

  let tracked = await api('/api/scholarships/tracked', { token });
  assert.equal(tracked.status, 200);
  assert.equal(tracked.json.tracked.length, 1);
  assert.equal(tracked.json.tracked[0].scholarship.externalRecordId, 'germany-abc123');

  const updated = await api(`/api/scholarships/${first.json.tracked.id}/status`, {
    method: 'PUT', token, body: { applicationStatus: 'Applied' },
  });
  assert.equal(updated.status, 200);
  tracked = await api('/api/scholarships/tracked', { token });
  assert.equal(tracked.json.tracked[0].applicationStatus, 'Applied');

  const invalidStatus = await api(`/api/scholarships/${first.json.tracked.id}/status`, {
    method: 'PUT', token, body: { applicationStatus: 'Unknown' },
  });
  assert.equal(invalidStatus.status, 400);

  const missing = await api('/api/scholarships/engine/track', {
    method: 'POST', token, body: { recordId: 'missing-record', countrySlug: 'germany' },
  });
  assert.equal(missing.status, 404);

  const invalid = await api('/api/scholarships/engine/track', {
    method: 'POST', token, body: { recordId: '', countrySlug: 'germany' },
  });
  assert.equal(invalid.status, 400);
});

// ---------------------------------------------------------------------------
// 5. Report submission
// ---------------------------------------------------------------------------
test('report submission validates input, forwards record_id/country_slug/reason and returns confirmation', async () => {
  const { token } = await registerUser();
  const response = await api('/api/scholarships/reports', {
    method: 'POST', token,
    body: { recordId: 'germany-abc123', countrySlug: 'germany', reason: 'Incorrect deadline: deadline has changed' },
  });
  assert.equal(response.status, 201, JSON.stringify(response.json));
  assert.equal(response.json.success, true);
  assert.match(response.json.message, /report was sent/i);
  assert.equal(response.json.report.recordId, 'germany-abc123');
  assert.equal(response.json.report.countrySlug, 'germany');
  assert.deepEqual(engine.lastReportBody, {
    record_id: 'germany-abc123',
    country_slug: 'germany',
    reason: 'Incorrect deadline: deadline has changed',
  });

  const missingReason = await api('/api/scholarships/reports', {
    method: 'POST', token, body: { recordId: 'germany-abc123', countrySlug: 'germany', reason: ' ' },
  });
  assert.equal(missingReason.status, 400);

  const invalidCountry = await api('/api/scholarships/reports', {
    method: 'POST', token, body: { recordId: 'germany-abc123', countrySlug: 'bad slug', reason: 'Broken application URL' },
  });
  assert.equal(invalidCountry.status, 400);

  const missingAuth = await api('/api/scholarships/reports', {
    method: 'POST', body: { recordId: 'germany-abc123', countrySlug: 'germany', reason: 'Broken application URL' },
  });
  assert.equal(missingAuth.status, 401);
});

// ---------------------------------------------------------------------------
// 6. Admin authorization and admin APIs
// ---------------------------------------------------------------------------
test('admin APIs require both an Ask Juno admin account and an engine admin account', async () => {
  const originalAllowlist = process.env.SCHOLARSHIP_ADMIN_EMAILS;
  const adminEmail = `scholar-admin-${++userCounter}@askjuno-test.invalid`;
  const admin = await registerUser(adminEmail);
  const regular = await registerUser();
  process.env.SCHOLARSHIP_ADMIN_EMAILS = adminEmail.toUpperCase();
  engine.admin = true;
  clearScholarshipEngineCache();
  try {
    // Regular Ask Juno user is denied even when the engine account is admin.
    const regularStatus = await api('/api/scholarships/status', { token: regular.token });
    assert.equal(regularStatus.status, 200);
    assert.equal(regularStatus.json.admin, false);
    for (const path of ['/api/scholarships/admin/summary', '/api/scholarships/admin/reports']) {
      const denied = await api(path, { token: regular.token });
      assert.equal(denied.status, 403, path);
    }
    const deniedDelete = await api('/api/scholarships/admin/reports/rep-1', { method: 'DELETE', token: regular.token });
    assert.equal(deniedDelete.status, 403);

    const adminStatus = await api('/api/scholarships/status', { token: admin.token });
    assert.equal(adminStatus.status, 200);
    assert.equal(adminStatus.json.admin, true);

    const summary = await api('/api/scholarships/admin/summary', { token: admin.token });
    assert.equal(summary.status, 200, JSON.stringify(summary.json));
    assert.equal(summary.json.summary.totalCountries, 3);
    assert.equal(summary.json.summary.countriesWithScholarships, 2);
    assert.equal(summary.json.summary.totalScholarships, 3);
    assert.ok(summary.json.summary.totalReports >= 1);

    const reports = await api('/api/scholarships/admin/reports', { token: admin.token });
    assert.equal(reports.status, 200);
    const seeded = reports.json.reports.find((report) => report.id === 'rep-1');
    assert.equal(seeded.recordId, 'germany-abc123');
    assert.equal(seeded.countrySlug, 'germany');
    assert.equal(seeded.scholarshipName, 'DAAD Postgraduate Award');
    assert.equal(seeded.countryName, 'Germany');

    const removed = await api('/api/scholarships/admin/reports/rep-1', { method: 'DELETE', token: admin.token });
    assert.equal(removed.status, 200);
    const after = await api('/api/scholarships/admin/reports', { token: admin.token });
    assert.ok(!after.json.reports.some((report) => report.id === 'rep-1'));

    const removeMissing = await api('/api/scholarships/admin/reports/rep-missing', { method: 'DELETE', token: admin.token });
    assert.equal(removeMissing.status, 404);

    // Engine account is not admin: even the allowlisted Ask Juno admin is denied.
    engine.admin = false;
    clearScholarshipEngineCache();
    const engineDenied = await api('/api/scholarships/admin/summary', { token: admin.token });
    assert.equal(engineDenied.status, 403);
    const statusAfter = await api('/api/scholarships/status', { token: admin.token });
    assert.equal(statusAfter.json.admin, false);

    // No Ask Juno login: still 401 before any admin check.
    const noAuth = await api('/api/scholarships/admin/summary');
    assert.equal(noAuth.status, 401);
  } finally {
    engine.admin = true;
    process.env.SCHOLARSHIP_ADMIN_EMAILS = originalAllowlist || '';
    clearScholarshipEngineCache();
  }
});

// ---------------------------------------------------------------------------
// 7. User data isolation
// ---------------------------------------------------------------------------
test('tracking is isolated per account and one user cannot change another user\'s scholarship status', async () => {
  const alice = await registerUser();
  const bob = await registerUser();

  const aliceTrack = await api('/api/scholarships/engine/track', {
    method: 'POST', token: alice.token, body: { recordId: 'germany-abc123', countrySlug: 'germany' },
  });
  assert.equal(aliceTrack.status, 200);
  await api(`/api/scholarships/${aliceTrack.json.tracked.id}/status`, {
    method: 'PUT', token: alice.token, body: { applicationStatus: 'Accepted' },
  });

  const bobTrack = await api('/api/scholarships/engine/track', {
    method: 'POST', token: bob.token, body: { recordId: 'germany-def456', countrySlug: 'germany' },
  });
  assert.equal(bobTrack.status, 200);
  assert.notEqual(bobTrack.json.scholarship.id, aliceTrack.json.scholarship.id);

  const bobList = await api('/api/scholarships/tracked', { token: bob.token });
  assert.equal(bobList.json.tracked.length, 1);
  assert.equal(bobList.json.tracked[0].scholarship.externalRecordId, 'germany-def456');

  const bobAttack = await api(`/api/scholarships/${aliceTrack.json.tracked.id}/status`, {
    method: 'PUT', token: bob.token, body: { applicationStatus: 'Rejected' },
  });
  assert.equal(bobAttack.status, 404);

  const aliceList = await api('/api/scholarships/tracked', { token: alice.token });
  assert.equal(aliceList.json.tracked.length, 1);
  assert.equal(aliceList.json.tracked[0].applicationStatus, 'Accepted');

  // Two users tracking the same record share one mapped catalogue row but keep separate tracking rows.
  const bobSame = await api('/api/scholarships/engine/track', {
    method: 'POST', token: bob.token, body: { recordId: 'germany-abc123', countrySlug: 'germany' },
  });
  assert.equal(bobSame.status, 200);
  assert.equal(bobSame.json.scholarship.id, aliceTrack.json.scholarship.id);
  assert.notEqual(bobSame.json.tracked.id, aliceTrack.json.tracked.id);
  const bobAfter = await api('/api/scholarships/tracked', { token: bob.token });
  assert.equal(bobAfter.json.tracked.length, 2);
  const aliceAfter = await api('/api/scholarships/tracked', { token: alice.token });
  assert.equal(aliceAfter.json.tracked.length, 1);
});

// ---------------------------------------------------------------------------
// 8. Normalisers with the exact response shapes from the API documentation
// ---------------------------------------------------------------------------
const docCountry = {
  slug: 'germany',
  name: 'Germany',
  code: 'DE',
  total: 12,
  summary: {
    total: 12,
    providers: 8,
    official_sources: 10,
    by_eligibility: { verified: 9, unknown: 3 },
    by_status: { open: 7, closed: 5 },
  },
};

const docCountryDetail = {
  slug: 'germany',
  name: 'Germany',
  code: 'DE',
  source_country: 'India',
  generated_at: '2026-12-01T10:00:00Z',
  eligibility_rule: 'Must be an Indian citizen...',
  summary: {
    total: 12,
    providers: 8,
    official_sources: 10,
    by_eligibility: { verified: 9, unknown: 3 },
    by_status: { open: 7, closed: 5 },
  },
  scholarships: [
    {
      record_id: 'germany-abc123',
      country_slug: 'germany',
      scholarship_name: 'DAAD Development-Related Postgraduate Courses',
      provider: 'DAAD',
      source_url: 'https://www.daad.de/scholarship',
      source_type: 'official_primary_source',
      evidence_text: 'Official DAAD listing for the course.',
      eligible_nationalities: ['India'],
      india_eligibility: 'verified',
      eligibility_basis: 'Official DAAD page',
      eligibility_requirements: 'Bachelor degree',
      study_levels: ['Masters', 'PhD'],
      study_fields: ['Engineering', 'Development'],
      award_value: '934',
      currency: 'EUR',
      funding_duration: '12 to 24 months',
      funding_coverage: 'Monthly stipend, travel allowance, insurance',
      application_deadline: '2026-10-31',
      application_status: 'open',
      application_url: 'https://www.daad.de/apply',
      notes: 'Deadline is for the winter intake.',
      supporting_sources: [
        { title: 'DAAD Official Portal', url: 'https://www.daad.de/portal' },
      ],
    },
  ],
};

const docAdminSummary = {
  countries: 50,
  with_data: 42,
  scholarships: 380,
  reports: 3,
  per_country: [
    { slug: 'germany', name: 'Germany', total: 12 },
  ],
};

test('normalizeCountry reads documented summary breakdown and keeps the full summary object', () => {
  const country = normalizeCountry(docCountry);
  assert.equal(country.slug, 'germany');
  assert.equal(country.name, 'Germany');
  assert.equal(country.code, 'DE');
  assert.equal(country.totalScholarships, 12);
  assert.equal(country.verifiedEligibilityCount, 9);
  assert.equal(country.openScholarshipsCount, 7);
  assert.equal(country.officialSourceCount, 10);
  assert.deepEqual(country.summaryData, docCountry.summary);
});

test('normalizeCountryDetail preserves documented detail metadata and scholarship evidence fields', () => {
  const detail = normalizeCountryDetail(docCountryDetail, 'germany');
  assert.equal(detail.sourceCountry, 'India');
  assert.equal(detail.generatedAt, '2026-12-01T10:00:00Z');
  assert.equal(detail.eligibilityRule, 'Must be an Indian citizen...');
  assert.equal(detail.verifiedEligibilityCount, 9);
  assert.equal(detail.openScholarshipsCount, 7);
  assert.equal(detail.officialSourceCount, 10);
  assert.deepEqual(detail.summaryData, docCountryDetail.summary);

  assert.equal(detail.scholarships.length, 1);
  const item = detail.scholarships[0];
  assert.equal(item.recordId, 'germany-abc123');
  assert.equal(item.scholarshipName, 'DAAD Development-Related Postgraduate Courses');
  assert.equal(item.evidenceText, 'Official DAAD listing for the course.');
  assert.equal(item.notes, 'Deadline is for the winter intake.');
  assert.equal(item.sourceType, 'official_primary_source');
  assert.equal(item.indiaEligibility, 'verified');
  assert.equal(item.officialApplicationUrl, 'https://www.daad.de/apply');
});

test('normalizeAdminSummary reads documented aggregate keys and per_country', () => {
  const summary = normalizeAdminSummary(docAdminSummary);
  assert.equal(summary.totalCountries, 50);
  assert.equal(summary.countriesWithScholarships, 42);
  assert.equal(summary.totalScholarships, 380);
  assert.equal(summary.totalReports, 3);
  assert.deepEqual(summary.perCountry, [
    { slug: 'germany', name: 'Germany', total: 12 },
  ]);
});

test('normalisers still read the older flat response keys', () => {
  const country = normalizeCountry({
    slug: 'india', name: 'India', code: 'IN', total: 1,
    summary: { text: 'Indian scholarships', verified_eligibility: 1, open: 1, official_sources_count: 1 },
  });
  assert.equal(country.verifiedEligibilityCount, 1);
  assert.equal(country.openScholarshipsCount, 1);
  assert.equal(country.officialSourceCount, 1);
  assert.equal(country.summary, 'Indian scholarships');

  const summary = normalizeAdminSummary({
    total_countries: 3, countries_with_scholarships: 2, total_scholarships: 3, total_reports: 1,
  });
  assert.equal(summary.totalCountries, 3);
  assert.equal(summary.countriesWithScholarships, 2);
  assert.equal(summary.totalScholarships, 3);
  assert.equal(summary.totalReports, 1);
  assert.equal(summary.perCountry, null);
});
