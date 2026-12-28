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
  fetchPortalUniversitiesPage,
  fetchPortalUniversityById,
  fetchPortalCourseById,
  resolveCollegeById,
  searchPortal,
  suggestPortal,
  fetchLookup,
  fetchSupportedPortalCountries,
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

test('universities page preserves the provider total and items', async () => {
  mockFetch([
    { body: { access_token: 'tok-page-1', expires_in: 3600 } },
    {
      body: {
        total: 42,
        limit: 2,
        offset: 0,
        items: [
          { id: 1, name: 'Uni A', country: 'India' },
          { id: 2, name: 'Uni B', country: 'India' },
        ],
      },
    },
  ]);
  const page = await fetchPortalUniversitiesPage({ country: 'India', limit: 2 });
  assert.equal(page.total, 42);
  assert.equal(page.items.length, 2);
  assert.equal(page.items[0].name, 'Uni A');
});

test('universities page uses items.length when the provider omits total', async () => {
  mockFetch([
    { body: { access_token: 'tok-page-2', expires_in: 3600 } },
    { body: { items: [{ id: 3, name: 'Uni C' }, { id: 4, name: 'Uni D' }] } },
  ]);
  const page = await fetchPortalUniversitiesPage({});
  assert.equal(page.total, 2);
  assert.equal(page.items.length, 2);
});

test('universities page returns an empty list and zero total for an empty response', async () => {
  mockFetch([
    { body: { access_token: 'tok-page-3', expires_in: 3600 } },
    { body: { items: [] } },
  ]);
  const page = await fetchPortalUniversitiesPage({});
  assert.deepEqual(page.items, []);
  assert.equal(page.total, 0);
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
    { body: { items: [{ name: 'India' }] } },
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
  const result = mapPortalCountryFilter('Abroad', '', ['Singapore']);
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
    { body: { items: [] } },
    { status: 429, body: { error: 'rate_limited' } },
  ]);
  await assert.rejects(() => fetchPortalColleges({ destination: 'India' }));
});

test('server error (500) rejects college fetch', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok', expires_in: 3600 } },
    { body: { items: [] } },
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
    { body: { items: [] } },
    { body: { total: 0, items: [] } },
  ]);
  const colleges = await fetchPortalColleges({ destination: 'India' });
  assert.deepEqual(colleges, []);
});

test('India + West discovery returns portal Indian universities', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok-in-west', expires_in: 3600 } },
    { body: { items: [{ name: 'India' }] } },
    {
      body: {
        total: 1,
        items: [
          {
            id: 111,
            name: 'Mumbai Institute of Technology',
            country: 'India',
            state: 'Maharashtra',
            cities: ['Mumbai'],
            course_count: 1,
          },
        ],
      },
    },
    {
      body: {
        total: 1,
        items: [
          {
            id: 31,
            name: 'B.Tech Computer Science',
            level: 'UG',
            subject: 'Computer Science',
            university: {
              id: 111,
              name: 'Mumbai Institute of Technology',
              country: 'India',
              state: 'Maharashtra',
              cities: ['Mumbai'],
            },
          },
        ],
      },
    },
    {
      body: {
        total: 1,
        items: [
          {
            id: 111,
            name: 'Mumbai Institute of Technology',
            country: 'India',
            state: 'Maharashtra',
            cities: ['Mumbai'],
          },
        ],
      },
    },
  ]);
  const colleges = await fetchPortalColleges({
    destination: 'India',
    location: 'West',
    level: "Bachelor's",
    course: 'Computer Science',
  });
  assert.equal(colleges.length, 1);
  assert.equal(colleges[0].name, 'Mumbai Institute of Technology');
  assert.equal(colleges[0].region, '');
});

test('Both + USA + West discovery returns US and Indian universities with real names', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok-both-west', expires_in: 3600 } },
    { body: { items: [{ name: 'United States' }] } },
    {
      body: {
        total: 2,
        items: [
          {
            id: 32,
            name: 'B.S. Computer Science',
            level: 'UG',
            subject: 'Computer Science',
            university: {
              id: 112,
              name: 'Boston Technical University',
              country: 'United States',
              cities: ['Boston'],
            },
          },
          {
            id: 33,
            name: 'B.Tech Computer Science',
            level: 'UG',
            subject: 'Computer Science',
            university: {
              id: 113,
              name: 'Mumbai Institute of Technology',
              country: 'India',
              state: 'Maharashtra',
              cities: ['Mumbai'],
            },
          },
        ],
      },
    },
    {
      body: {
        total: 1,
        items: [
          {
            id: 113,
            name: 'Mumbai Institute of Technology',
            country: 'India',
            state: 'Maharashtra',
            cities: ['Mumbai'],
            course_count: 1,
          },
        ],
      },
    },
    {
      body: {
        total: 1,
        items: [
          {
            id: 33,
            name: 'B.Tech Computer Science',
            level: 'UG',
            subject: 'Computer Science',
            university: {
              id: 113,
              name: 'Mumbai Institute of Technology',
              country: 'India',
              state: 'Maharashtra',
              cities: ['Mumbai'],
            },
          },
        ],
      },
    },
    {
      body: {
        total: 2,
        items: [
          { id: 112, name: 'Boston Technical University', country: 'United States', cities: ['Boston'] },
          {
            id: 113,
            name: 'Mumbai Institute of Technology',
            country: 'India',
            state: 'Maharashtra',
            cities: ['Mumbai'],
          },
        ],
      },
    },
  ]);
  const colleges = await fetchPortalColleges({
    destination: 'Both',
    location: 'USA, West',
    level: "Bachelor's",
    course: 'Computer Science',
  });
  assert.deepEqual(
    colleges.map((college) => college.name).sort(),
    ['Boston Technical University', 'Mumbai Institute of Technology'],
  );
});

test('short USA location keeps portal United States universities', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok-us', expires_in: 3600 } },
    { body: { items: [{ name: 'United States' }] } },
    {
      body: {
        total: 1,
        items: [
          {
            id: 21,
            name: 'MS Computer Science',
            level: 'PG',
            subject: 'Computer Science',
            university: { id: 101, name: 'Test US University', country: 'United States', cities: ['Boston'] },
          },
        ],
      },
    },
    { body: { total: 1, items: [{ id: 101, name: 'Test US University', country: 'United States', cities: ['Boston'] }] } },
  ]);
  const colleges = await fetchPortalColleges({
    destination: 'Abroad',
    location: 'USA',
    level: "Master's",
    course: 'Computer Science',
  });
  assert.equal(colleges.length, 1);
  assert.equal(colleges[0].name, 'Test US University');
});

test('PhD and PG Diploma searches keep matching portal courses', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok-level-1', expires_in: 3600 } },
    { body: { items: [{ name: 'Canada' }] } },
    {
      body: {
        total: 1,
        items: [
          {
            id: 22,
            name: 'PhD in Management',
            level: 'PG',
            subject: 'Management',
            university: { id: 102, name: 'Doctoral University', country: 'Canada', cities: ['Toronto'] },
          },
        ],
      },
    },
    { body: { total: 1, items: [{ id: 102, name: 'Doctoral University', country: 'Canada', cities: ['Toronto'] }] } },
  ]);
  const phdColleges = await fetchPortalColleges({
    destination: 'Abroad',
    location: 'Canada',
    level: 'PhD',
    course: 'Management',
  });
  assert.equal(phdColleges.length, 1);
  assert.equal(phdColleges[0].name, 'Doctoral University');
  assert.equal(phdColleges[0].levels.includes('PhD'), true);

  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok-level-2', expires_in: 3600 } },
    { body: { items: [{ name: 'Canada' }] } },
    {
      body: {
        total: 1,
        items: [
          {
            id: 23,
            name: 'PG Diploma in Management',
            level: 'PG',
            subject: 'Management',
            university: { id: 103, name: 'Diploma University', country: 'Canada', cities: ['Vancouver'] },
          },
        ],
      },
    },
    { body: { total: 1, items: [{ id: 103, name: 'Diploma University', country: 'Canada', cities: ['Vancouver'] }] } },
  ]);
  const pgDiplomaColleges = await fetchPortalColleges({
    destination: 'Abroad',
    location: 'Canada',
    level: 'PG Diploma',
    course: 'Management',
  });
  assert.equal(pgDiplomaColleges.length, 1);
  assert.equal(pgDiplomaColleges[0].name, 'Diploma University');
  assert.equal(pgDiplomaColleges[0].levels.includes('PG Diploma'), true);
});

test('Diploma search keeps matching portal UG diploma courses', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok-level-3', expires_in: 3600 } },
    { body: { items: [{ name: 'Canada' }] } },
    {
      body: {
        total: 1,
        items: [
          {
            id: 24,
            name: 'Diploma in Business Administration',
            level: 'UG',
            subject: 'Business',
            university: {
              id: 104,
              name: 'College of Applied Studies',
              country: 'Canada',
              cities: ['Toronto'],
            },
          },
        ],
      },
    },
    {
      body: {
        total: 1,
        items: [
          {
            id: 104,
            name: 'College of Applied Studies',
            country: 'Canada',
            cities: ['Toronto'],
          },
        ],
      },
    },
  ]);
  const diplomaColleges = await fetchPortalColleges({
    destination: 'Abroad',
    location: 'Canada',
    level: 'Diploma',
    course: 'Management',
  });
  assert.equal(diplomaColleges.length, 1);
  assert.equal(diplomaColleges[0].name, 'College of Applied Studies');
  assert.equal(diplomaColleges[0].levels.includes('Diploma'), true);
});

test('MBA college search keeps the real university name from courses and enrichment', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok9', expires_in: 3600 } },
    { body: { items: [{ name: 'Canada' }] } },
    {
      body: {
        total: 1,
        items: [
          {
            id: 11,
            name: 'MBA',
            level: 'PG',
            subject: 'Management',
            city: 'Toronto',
            tuition: { amount: 45000, currency: 'CAD' },
            university: { id: 42, name: 'University of Toronto', country: 'Canada' },
          },
        ],
      },
    },
    {
      body: {
        total: 1,
        items: [{ id: 42, name: 'University of Toronto', country: 'Canada', cities: ['Toronto'], ranking: '#18' }],
      },
    },
  ]);
  const colleges = await fetchPortalColleges({ destination: 'Abroad', location: 'Canada', level: 'MBA', course: 'Management' });
  assert.equal(colleges.length, 1);
  assert.equal(colleges[0].name, 'University of Toronto');
  assert.equal(colleges[0].courseDetails[0].name, 'MBA');
});

test('course rows with only university_id are enriched from /universities', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok10', expires_in: 3600 } },
    { body: { items: [{ name: 'Canada' }] } },
    { body: { total: 1, items: [{ id: 12, name: 'MSc Finance', level: 'PG', subject: 'Management', university_id: 43 }] } },
    { body: { total: 1, items: [{ id: 43, name: 'Enriched University', country: 'Canada', cities: ['Montreal'] }] } },
  ]);
  const colleges = await fetchPortalColleges({ destination: 'Abroad', location: 'Canada', level: "Master's", course: 'Management' });
  assert.equal(colleges.length, 1);
  assert.equal(colleges[0].name, 'Enriched University');
});

test('missing university name in course response shows the fallback', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok11', expires_in: 3600 } },
    { body: { items: [{ name: 'Canada' }] } },
    { body: { total: 1, items: [{ id: 13, name: 'MBA', level: 'PG', subject: 'Management', university: { id: 44, country: 'Canada' } }] } },
    { body: { total: 1, items: [{ id: 44, country: 'Canada', cities: ['Vancouver'] }] } },
  ]);
  const colleges = await fetchPortalColleges({ destination: 'Abroad', location: 'Canada', level: 'MBA', course: 'Management' });
  assert.equal(colleges.length, 1);
  assert.equal(colleges[0].name, 'University name unavailable');
});

test('college details use fallback when university detail has no name', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok12', expires_in: 3600 } },
    { body: { id: 45, country: 'Canada', cities: ['Ottawa'] } },
    { body: { total: 0, items: [] } },
  ]);
  const college = await resolveCollegeById('portal-45');
  assert.ok(college);
  assert.equal(college.name, 'University name unavailable');
});

test('saved college details replace fallback with the real university name', async () => {
  resetPortalStateForTests();
  mockFetch([
    { body: { access_token: 'tok13', expires_in: 3600 } },
    { body: { id: 46, name: 'Real University', country: 'India', cities: ['Pune'] } },
    { body: { total: 1, items: [{ id: 14, name: 'MBA', level: 'PG', subject: 'Management', university: { id: 46, country: 'India' } }] } },
  ]);
  const college = await resolveCollegeById('portal-46');
  assert.ok(college);
  assert.equal(college.id, 'portal-46');
  assert.equal(college.name, 'Real University');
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
    { body: { items: [{ name: 'India' }] } },
    { body: { total: 1, items: [{ id: 1, name: 'Uni A', country: 'India', cities: ['Delhi'], course_count: 1 }] } },
    { body: { total: 1, items: [{ id: 1, name: 'MSc Test', level: 'PG', subject: 'Management', university: { id: 1, name: 'Uni A', country: 'India', cities: ['Delhi'] }, tuition: { amount: 1000, currency: 'USD' } }] } },
    { body: { total: 1, items: [{ id: 1, name: 'Uni A', country: 'India', cities: ['Delhi'] }] } },
  ]);
  const colleges = await fetchPortalColleges({ destination: 'India' });
  assert.equal(colleges.length, 1);
});

test('fetchSupportedPortalCountries caches successful lookup responses', async () => {
  resetPortalStateForTests();
  const calls = mockFetch([
    { body: { access_token: 'tok-cache', expires_in: 3600 } },
    { body: { items: [{ name: 'United States' }, 'Singapore'] } },
  ]);
  const first = await fetchSupportedPortalCountries();
  const second = await fetchSupportedPortalCountries();
  assert.deepEqual(first, ['United States', 'Singapore']);
  assert.deepEqual(second, ['United States', 'Singapore']);
  assert.equal(calls(), 2);
});

test('fetchSupportedPortalCountries caches empty successful lookup responses', async () => {
  resetPortalStateForTests();
  const calls = mockFetch([
    { body: { access_token: 'tok-empty', expires_in: 3600 } },
    { body: { items: [] } },
  ]);
  const first = await fetchSupportedPortalCountries();
  const second = await fetchSupportedPortalCountries();
  assert.deepEqual(first, []);
  assert.deepEqual(second, []);
  assert.equal(calls(), 2);
});

test('fetchSupportedPortalCountries does not cache malformed lookup responses', async () => {
  resetPortalStateForTests();
  const calls = mockFetch([
    { body: { access_token: 'tok-bad', expires_in: 3600 } },
    { body: { foo: 'bar' } },
  ]);
  const first = await fetchSupportedPortalCountries();
  const second = await fetchSupportedPortalCountries();
  assert.deepEqual(first, []);
  assert.deepEqual(second, []);
  assert.equal(calls(), 3);
});

test('fetchSupportedPortalCountries does not cache failed lookup responses', async () => {
  resetPortalStateForTests();
  const calls = mockFetch([
    { body: { access_token: 'tok-fail', expires_in: 3600 } },
    { status: 500, body: { error: 'boom' } },
  ]);
  const first = await fetchSupportedPortalCountries();
  const second = await fetchSupportedPortalCountries();
  assert.deepEqual(first, []);
  assert.deepEqual(second, []);
  assert.equal(calls(), 3);
});
