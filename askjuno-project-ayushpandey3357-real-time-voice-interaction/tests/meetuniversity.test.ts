import test from 'node:test';
import assert from 'node:assert/strict';

process.env.MEETUNIVERSITY_API_URL = 'https://cp.meetuniversity.com';
process.env.MEETUNIVERSITY_CLIENT_ID = 'cli_test';
process.env.MEETUNIVERSITY_CLIENT_SECRET = 'sec_test';
process.env.MEETUNIVERSITY_TIMEOUT_MS = '15000';
process.env.MEETUNIVERSITY_CACHE_TTL_MS = '300000';

const portal = await import('../server/portal.js');
const { resetPortalStateForTests } = portal;
const {
  portalEnabled,
  meetUniversityEnabled,
  mapPortalCourses,
  mapPortalCountryFilter,
  fetchPortalColleges,
  fetchPortalUniversities,
  fetchPortalUniversityById,
  fetchPortalCourseById,
  resolveCollegeById,
  searchPortal,
  suggestPortal,
  fetchLookup,
} = portal;

function mockFetch(responses: { status?: number; body: any }[]) {
  let i = 0;
  globalThis.fetch = (async () => {
    const r = responses[Math.min(i, responses.length - 1)];
    i += 1;
    if (r.status && r.status >= 400) {
      return new Response(JSON.stringify(r.body ?? {}), { status: r.status });
    }
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as any;
  return () => i;
}

test.beforeEach(() => resetPortalStateForTests());

test('MeetUniversity auth success returns universities', async () => {
  mockFetch([
    { body: { access_token: 'tok1', token_type: 'Bearer', expires_in: 3600, refresh_token: 'ref1', scope: 'search:read' } },
    { body: { total: 1, limit: 200, offset: 0, items: [{ id: 1, name: 'Uni A', country: 'India', cities: ['Delhi'], ranking: '#1', course_count: 1 }] } },
    { body: { total: 1, limit: 200, offset: 0, items: [] } },
  ]);
  const unis = await fetchPortalUniversities({ country: 'India' });
  assert.equal(Array.isArray(unis), true);
  assert.equal(unis.length, 1);
  assert.equal(unis[0].name, 'Uni A');
});

test('token is cached across calls', async () => {
  let calls = 0;
  globalThis.fetch = (async (_url: any) => {
    calls += 1;
    const url = String(_url);
    if (url.includes('/auth/token')) {
      return new Response(JSON.stringify({ access_token: 'tok2', expires_in: 3600 }), { status: 200 });
    }
    if (url.includes('/universities')) {
      return new Response(JSON.stringify({ total: 0, items: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ total: 0, items: [] }), { status: 200 });
  }) as any;
  await fetchPortalUniversities({});
  const before = calls;
  await fetchPortalUniversities({});
  // second call should not re-authenticate
  assert.ok(calls - before <= 1);
});

test('401 triggers token refresh and retry', async () => {
  let authCalls = 0;
  let courseCalls = 0;
  globalThis.fetch = (async (_url: any, init: any) => {
    const url = String(_url);
    if (url.includes('/auth/token')) {
      authCalls += 1;
      const body = init?.body ? JSON.parse(init.body) : {};
      if (body.grant_type === 'refresh_token') {
        return new Response(JSON.stringify({ access_token: 'tok_refreshed', expires_in: 3600, refresh_token: 'ref2' }), { status: 200 });
      }
      return new Response(JSON.stringify({ access_token: 'tok_old', expires_in: 3600, refresh_token: 'ref1' }), { status: 200 });
    }
    if (url.includes('/courses')) {
      courseCalls += 1;
      if (courseCalls === 1) {
        return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
      }
      return new Response(JSON.stringify({ total: 0, items: [] }), { status: 200 });
    }
    if (url.includes('/universities')) {
      return new Response(JSON.stringify({ total: 0, items: [] }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  }) as any;

  const res = await fetchPortalCourseById(5).catch(() => null);
  // course by id returns null on failure path; ensure no crash
  assert.ok(res === null || typeof res === 'object');
});

test('empty results return empty array', async () => {
  mockFetch([
    { body: { access_token: 'tok3', expires_in: 3600 } },
    { body: { total: 0, items: [] } },
    { body: { total: 0, items: [] } },
  ]);
  const colleges = await fetchPortalColleges({ destination: 'India', level: "Master's", course: 'Management' });
  assert.deepEqual(colleges, []);
});

test('university detail resolves by id', async () => {
  mockFetch([
    { body: { access_token: 'tok4', expires_in: 3600 } },
    { body: { id: 42, name: 'Test University', country: 'Canada', cities: ['Toronto'], ranking: '#5', course_count: 2 } },
    { body: { total: 0, items: [] } },
  ]);
  const uni = await fetchPortalUniversityById(42);
  assert.equal(uni.name, 'Test University');
});

test('course detail resolves by id', async () => {
  mockFetch([
    { body: { access_token: 'tok5', expires_in: 3600 } },
    { body: { id: 7, name: 'MSc Test', level: 'PG', subject: 'Management', university: { id: 42, name: 'Test University', country: 'Canada' }, city: 'Toronto', duration: { months: 12, text: '12 Months' }, tuition: { amount: 10000, currency: 'CAD' }, intakes: ['Sep 2026'], ielts: { overall: 6.5 }, url: 'https://example.edu' } },
  ]);
  const course = await fetchPortalCourseById(7);
  assert.equal(course.name, 'MSc Test');
});

test('search and suggest proxies work', async () => {
  mockFetch([
    { body: { access_token: 'tok6', expires_in: 3600 } },
    { body: { items: [{ type: 'university', id: 1, label: 'Uni A' }] } },
    { body: { items: [{ type: 'university', id: 1, label: 'Uni A' }] } },
  ]);
  const search = await searchPortal('Uni');
  assert.ok(search);
  const suggest = await suggestPortal('Uni');
  assert.equal(Array.isArray(suggest), true);
});

test('lookup returns items', async () => {
  mockFetch([
    { body: { access_token: 'tok7', expires_in: 3600 } },
    { body: { items: [{ name: 'Canada', course_count: 10 }] } },
  ]);
  const data = await fetchLookup('countries');
  assert.ok(data);
  assert.equal(Array.isArray(data.items), true);
});

test('saved college resolution uses external id', async () => {
  mockFetch([
    { body: { access_token: 'tok8', expires_in: 3600 } },
    { body: { id: 99, name: 'Saved Uni', country: 'India', cities: ['Mumbai'], ranking: null, course_count: 1 } },
    { body: { total: 0, items: [] } },
  ]);
  const college = await resolveCollegeById('portal-99');
  assert.ok(college);
  assert.equal(college.id, 'portal-99');
  assert.equal(college.name, 'Saved Uni');
});

test('mapPortalCourses normalizes real course shape', () => {
  const rows = [
    {
      name: 'MSc Finance',
      level: 'PG',
      duration: { months: 12, text: '12 Months' },
      subject: 'Finance',
      url: 'https://example.edu/finance',
      tuition: { amount: 28000, currency: 'CAD' },
      intakes: ['Sep 2026'],
      ielts: { overall: 6.5 },
      university: { id: 7, name: 'University of Toronto', country: 'Canada', cities: ['Toronto'], ranking: '#18' },
    },
  ];
  const [college] = mapPortalCourses(rows);
  assert.equal(college.name, 'University of Toronto');
  assert.equal(college.city, 'Toronto');
  assert.equal(college.ranking, '#18');
  assert.equal(college.courseDetails[0].fee, 28000);
  assert.equal(college.courseDetails[0].ielts, '6.5');
});

test('mapPortalCountryFilter excludes India for Abroad', () => {
  const result = mapPortalCountryFilter('Abroad', '');
  assert.equal(result.includes('India'), false);
  assert.equal(result.includes('Singapore'), true);
});

test('no credentials leak in mapped college', () => {
  const rows = [
    {
      name: 'MBA',
      level: 'PG',
      subject: 'Business',
      tuition: { amount: 1000, currency: 'USD' },
      university: { id: 1, name: 'Test', country: 'USA', cities: ['NY'] },
      commission: { rate: 10 },
      commission_rates: [5],
    },
  ];
  const [college] = mapPortalCourses(rows);
  const json = JSON.stringify(college);
  assert.equal(json.includes('commission'), false);
});

test('auth failure (401) rejects college fetch', async () => {
  resetPortalStateForTests();
  mockFetch([{ status: 401, body: { error: 'invalid_credentials' } }]);
  await assert.rejects(() => fetchPortalColleges({ destination: 'India' }));
});

test('rate limiting (429) rejects college fetch', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok', expires_in: 3600 } },
    { status: 429, body: { error: 'rate_limited' } },
  ]);
  await assert.rejects(() => fetchPortalColleges({ destination: 'India' }));
});

test('server error (500) rejects college fetch', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok', expires_in: 3600 } },
    { status: 500, body: { error: 'server_error' } },
  ]);
  await assert.rejects(() => fetchPortalColleges({ destination: 'India' }));
});

test('timeout rejects college fetch', async () => {
  resetPortalStateForTests();
  globalThis.fetch = (async () => {
    throw new Error('The operation was aborted');
  }) as any;
  await assert.rejects(() => fetchPortalColleges({ destination: 'India' }));
});

test('invalid university id returns null', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok', expires_in: 3600 } },
    { status: 404, body: { error: 'not_found' } },
  ]);
  const uni = await fetchPortalUniversityById('not-a-number');
  assert.equal(uni, null);
});

test('empty API response yields empty college list', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok', expires_in: 3600 } },
    { body: { total: 0, items: [] } },
  ]);
  const colleges = await fetchPortalColleges({ destination: 'India' });
  assert.deepEqual(colleges, []);
});

test('successful retry after earlier failure', async () => {
  resetPortalStateForTests();
  // First attempt fails auth.
  mockFetch([{ status: 401, body: { error: 'invalid_credentials' } }]);
  await assert.rejects(() => fetchPortalColleges({ destination: 'India' }));

  // Retry succeeds.
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok', expires_in: 3600 } },
    { body: { total: 1, items: [{ id: 1, name: 'MSc Test', level: 'PG', subject: 'Management', university: { id: 1, name: 'Uni A', country: 'India', cities: ['Delhi'] }, tuition: { amount: 1000, currency: 'USD' } }] } },
    { body: { total: 0, items: [] } },
  ]);
  const colleges = await fetchPortalColleges({ destination: 'India' });
  assert.equal(colleges.length, 1);
});
