import test from 'node:test';
import assert from 'node:assert/strict';

process.env.MEETUNIVERSITY_API_URL = 'https://cp.meetuniversity.com';
process.env.MEETUNIVERSITY_CLIENT_ID = 'cli_test';
process.env.MEETUNIVERSITY_CLIENT_SECRET = 'sec_test';
process.env.MEETUNIVERSITY_TIMEOUT_MS = '15000';
process.env.MEETUNIVERSITY_CACHE_TTL_MS = '300000';

const portal = await import('../server/portal.js');
const { resetPortalStateForTests, fetchPortalColleges, fetchPortalUniversityResults } = portal;

const COUNTRIES = ['United States', 'United Kingdom', 'Canada', 'India'];

function row(id: number, universityId: number, university: string, country: string, name: string, level = 'PG') {
  return {
    id,
    name,
    level,
    subject: 'Management',
    tuition: { amount: 20000 + id * 100, currency: 'USD' },
    university: { id: universityId, name: university, country, cities: ['Test City'] },
  };
}

function mockPortal(rows: any[]) {
  const requests: string[] = [];
  const universities = [...new Map(rows.map((item) => [item.university.id, item.university])).values()];
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    requests.push(`${url.pathname}?${url.searchParams.toString()}`);
    if (url.pathname.endsWith('/auth/token')) {
      return new Response(JSON.stringify({ access_token: 'tok-cache', expires_in: 3600 }), { status: 200 });
    }
    if (url.pathname.endsWith('/lookups/countries')) {
      return new Response(JSON.stringify({ items: COUNTRIES.map((name) => ({ name })) }), { status: 200 });
    }
    if (url.pathname.endsWith('/courses')) {
      return new Response(JSON.stringify({ total: rows.length, items: rows }), { status: 200 });
    }
    if (url.pathname.endsWith('/universities')) {
      return new Response(JSON.stringify({ total: universities.length, items: universities }), { status: 200 });
    }
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  }) as any;
  return requests;
}

const ROWS = [
  row(1, 501, 'Global Business School', 'Canada', 'MSc Management'),
  row(2, 501, 'Global Business School', 'Canada', 'MBA'),
  row(3, 502, 'Other University', 'Canada', 'MSc Management'),
  row(4, 503, 'Northern College', 'Canada', 'MA Management'),
];

test.beforeEach(() => resetPortalStateForTests());

test('MBA and Master\'s searches with the same portal query do not share cached results', async () => {
  const requests = mockPortal(ROWS);
  const masterProfile = { destination: 'Abroad', location: 'Canada', level: "Master's", course: 'Management' };
  const mbaProfile = { destination: 'Abroad', location: 'Canada', level: 'MBA', course: 'Management' };

  const masters = await fetchPortalUniversityResults(masterProfile, { page: 1, pageSize: 10 });
  assert.equal(masters.total, 3);
  assert.ok(masters.items.some((college: any) => college.name === 'Other University'));

  const mba = await fetchPortalUniversityResults(mbaProfile, { page: 1, pageSize: 10 });
  assert.equal(mba.total, 1);
  assert.deepEqual(mba.items.map((college: any) => college.name), ['Global Business School']);
  assert.deepEqual(mba.items[0].courseDetails.map((course: any) => course.name), ['MBA']);

  // The MBA answer was fetched with its own key, not served from the Master's entry.
  const courseRequestsAfterMba = requests.filter((entry) => entry.includes('/courses')).length;
  assert.ok(courseRequestsAfterMba >= 2);

  // A repeated MBA request reuses the MBA cache entry.
  const mbaAgain = await fetchPortalUniversityResults(mbaProfile, { page: 1, pageSize: 10 });
  assert.equal(mbaAgain.total, 1);
  assert.deepEqual(mbaAgain.items.map((college: any) => college.name), ['Global Business School']);
  assert.equal(requests.filter((entry) => entry.includes('/courses')).length, courseRequestsAfterMba);
});

test('college discovery cache is also isolated by level', async () => {
  mockPortal(ROWS);
  const masters = await fetchPortalColleges({ destination: 'Abroad', location: 'Canada', level: "Master's", course: 'Management' });
  assert.equal(masters.length, 3);

  const mba = await fetchPortalColleges({ destination: 'Abroad', location: 'Canada', level: 'MBA', course: 'Management' });
  assert.equal(mba.length, 1);
  assert.equal(mba[0].name, 'Global Business School');
  assert.deepEqual(mba[0].courseDetails.map((course: any) => course.name), ['MBA']);
});

test('identical inputs reuse one public cache entry and different countries stay separate', async () => {
  const rows = [
    ...ROWS,
    row(5, 504, 'American Business University', 'United States', 'MBA'),
  ];
  const requests = mockPortal(rows);
  const canadaProfile = { destination: 'Abroad', location: 'Canada', level: 'MBA', course: 'Management' };
  const usaProfile = { destination: 'Abroad', location: 'United States', level: 'MBA', course: 'Management' };

  const first = await fetchPortalUniversityResults(canadaProfile, { page: 1, pageSize: 10 });
  const courseCalls = requests.filter((entry) => entry.includes('/courses')).length;
  const second = await fetchPortalUniversityResults(canadaProfile, { page: 1, pageSize: 10 });
  assert.deepEqual(first.items.map((college: any) => college.name), second.items.map((college: any) => college.name));
  assert.equal(requests.filter((entry) => entry.includes('/courses')).length, courseCalls);

  const usa = await fetchPortalUniversityResults(usaProfile, { page: 1, pageSize: 10 });
  assert.deepEqual(usa.items.map((college: any) => college.name), ['American Business University']);
  assert.ok(requests.filter((entry) => entry.includes('/courses')).length > courseCalls);

  // The cached result holds only public catalogue data, not the raw location text.
  assert.equal(JSON.stringify(first).includes('Open to suggestions'), false);
  assert.equal(JSON.stringify(first).includes('location'), false);
});

test('guest and authenticated requests with equal inputs share only public catalogue data', async () => {
  mockPortal(ROWS);
  const profile = { destination: 'Abroad', location: 'Canada', level: 'MBA', course: 'Management' };
  const guestResult = await fetchPortalUniversityResults(profile, { page: 1, pageSize: 10 });
  resetPortalStateForTests();
  mockPortal(ROWS);
  const accountResult = await fetchPortalUniversityResults(profile, { page: 1, pageSize: 10 });
  assert.deepEqual(
    guestResult.items.map((college: any) => college.id),
    accountResult.items.map((college: any) => college.id),
  );
});

test('global discovery caches one catalogue across preferred locations and keeps every country', async () => {
  const rows = [...ROWS, row(5, 504, 'American Business University', 'United States', 'MSc Management')];
  const requests = mockPortal(rows);
  const canada = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Canada', level: "Master's", course: 'Management' },
    { globalDiscovery: true, page: 1, pageSize: 10 },
  );
  assert.ok(canada.items.some((college: any) => college.country === 'United States'));
  const courseCalls = requests.filter((entry) => entry.includes('/courses')).length;

  const usa = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'United States', level: "Master's", course: 'Management' },
    { globalDiscovery: true, page: 1, pageSize: 10 },
  );
  assert.deepEqual(
    usa.items.map((college: any) => college.id).sort(),
    canada.items.map((college: any) => college.id).sort(),
  );
  assert.equal(
    requests.filter((entry) => entry.includes('/courses')).length,
    courseCalls,
    'the preferred-country text does not create a second global catalogue',
  );
});
