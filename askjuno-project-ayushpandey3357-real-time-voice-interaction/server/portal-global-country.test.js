// ============================================================================
// ASK JUNO — global discovery must name the provider's countries
// ============================================================================
// MeetUniversity treats an omitted `country` as an implicit scope, not as
// "every country". A global Abroad query that sent no country therefore came
// back with India-scoped rows, and the Abroad destination filter correctly
// removed all of them, producing a false "No universities matched" state.
//
// This test provider models that behaviour: a request without `country`
// returns India rows only. Global discovery must still request the explicit
// supported-country list, so Abroad rows survive the destination filter.
// ============================================================================
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.MEETUNIVERSITY_API_URL = 'https://global-country.test';
process.env.MEETUNIVERSITY_CLIENT_ID = 'test';
process.env.MEETUNIVERSITY_CLIENT_SECRET = 'test';
process.env.MEETUNIVERSITY_CACHE_TTL_MS = '300000';

const { fetchPortalUniversityResults, resetPortalStateForTests } = await import('../server/portal.js');

const COUNTRIES = ['Canada', 'Germany', 'India'];

function courseRow(id, universityId, name, country, programme, subject, level = 'PG') {
  return {
    id,
    name: programme,
    level,
    subject,
    tuition: { amount: 20000, currency: 'USD' },
    university: { id: universityId, name, country, cities: ['Test City'] },
  };
}

const ROWS = [
  courseRow(1, 601, 'Maple Engineering University', 'Canada', 'MSc Civil Engineering', 'Engineering'),
  courseRow(2, 602, 'Rhein Engineering University', 'Germany', 'MSc Civil Engineering', 'Engineering'),
  courseRow(3, 603, 'Deccan Engineering University', 'India', 'MSc Civil Engineering', 'Engineering'),
  courseRow(4, 604, 'Maple Computing University', 'Canada', 'MSc Computer Science', 'Computer Science'),
  courseRow(5, 605, 'Maple Undergraduate University', 'Canada', 'BSc Civil Engineering', 'Engineering', 'UG'),
  courseRow(6, 606, 'Maple Doctoral University', 'Canada', 'PhD Civil Engineering', 'Engineering', 'PHD'),
  courseRow(7, 607, 'Maple Business School', 'Canada', 'MBA', 'Management'),
];

function mockProvider({ countriesAvailable = true } = {}) {
  const courseRequests = [];
  globalThis.fetch = (async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/auth/token')) {
      return new Response(JSON.stringify({ access_token: 'token', expires_in: 3600 }), { status: 200 });
    }
    if (url.pathname.endsWith('/lookups/countries')) {
      if (!countriesAvailable) return new Response(JSON.stringify({ error: 'lookup down' }), { status: 503 });
      return new Response(
        JSON.stringify({ items: COUNTRIES.map((name) => ({ name })) }),
        { status: 200 },
      );
    }
    if (url.pathname.endsWith('/courses')) {
      const country = url.searchParams.get('country') || '';
      courseRequests.push(country);
      // The real provider does not treat an omitted country as "worldwide".
      const scoped = country
        ? ROWS.filter((row) => country.split(',').map((value) => value.trim()).includes(row.university.country))
        : ROWS.filter((row) => row.university.country === 'India');
      return new Response(JSON.stringify({ total: scoped.length, items: scoped }), { status: 200 });
    }
    if (url.pathname.endsWith('/universities')) {
      return new Response(JSON.stringify({ total: 0, items: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  });
  return courseRequests;
}

test.beforeEach(() => {
  resetPortalStateForTests();
});

test('global Abroad discovery requests every supported country and keeps international rows', async () => {
  const courseRequests = mockProvider();
  const result = await fetchPortalUniversityResults(
    { destination: 'Abroad', level: "Master's", course: 'Engineering' },
    { globalDiscovery: true, page: 1, pageSize: 10 },
  );

  assert.ok(courseRequests.length > 0, 'the provider was queried');
  assert.ok(
    courseRequests.every((country) => country.trim().length > 0),
    'global discovery never relies on the provider default country',
  );
  assert.ok(courseRequests.some((country) => country.includes('Canada')));
  assert.ok(courseRequests.some((country) => country.includes('Germany')));

  assert.equal(result.total, 2, 'both non-India Engineering universities are recommended');
  assert.deepEqual(
    result.items.map((college) => college.name).sort(),
    ['Maple Engineering University', 'Rhein Engineering University'],
  );
});

test('global discovery ignores the preferred country as a restriction but keeps one shared catalogue', async () => {
  const courseRequests = mockProvider();
  const canada = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Canada', level: "Master's", course: 'Engineering' },
    { globalDiscovery: true, page: 1, pageSize: 10 },
  );
  const firstCalls = courseRequests.length;
  const usa = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'United States', level: "Master's", course: 'Engineering' },
    { globalDiscovery: true, page: 1, pageSize: 10 },
  );

  assert.deepEqual(
    usa.items.map((college) => college.name).sort(),
    canada.items.map((college) => college.name).sort(),
  );
  assert.equal(courseRequests.length, firstCalls, 'the preferred location did not split the catalogue');
  assert.equal(firstCalls, 1, 'the shared catalogue was read once');
});

const PAIRS = [
  { level: "Master's", course: 'Engineering', expected: ['Maple Engineering University', 'Rhein Engineering University'] },
  { level: "Master's", course: 'Computer Science', expected: ['Maple Computing University'] },
  { level: "Bachelor's", course: 'Engineering', expected: ['Maple Undergraduate University'] },
  { level: 'PhD', course: 'Engineering', expected: ['Maple Doctoral University'] },
  { level: 'MBA', course: 'Management', expected: ['Maple Business School'] },
];

for (const pair of PAIRS) {
  test(`global discovery keeps valid ${pair.level} + ${pair.course} universities`, async () => {
    mockProvider();
    const result = await fetchPortalUniversityResults(
      { destination: 'Abroad', level: pair.level, course: pair.course },
      { globalDiscovery: true, page: 1, pageSize: 10 },
    );
    assert.deepEqual(
      result.items.map((college) => college.name).sort(),
      pair.expected,
    );
  });
}

test('global discovery reports a country-lookup failure as an error, not an empty result', async () => {
  mockProvider({ countriesAvailable: false });
  await assert.rejects(
    fetchPortalUniversityResults(
      { destination: 'Abroad', level: "Master's", course: 'Engineering' },
      { globalDiscovery: true, page: 1, pageSize: 10 },
    ),
    (error) => error.status === 503 && /country availability/i.test(error.message),
  );
});
