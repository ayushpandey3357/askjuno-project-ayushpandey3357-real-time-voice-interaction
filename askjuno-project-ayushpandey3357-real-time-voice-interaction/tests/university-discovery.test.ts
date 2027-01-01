import test from 'node:test';
import assert from 'node:assert/strict';

// api.ts reads the token from localStorage at request time. Node's test runner
// has no DOM, so provide the tiny surface the client needs.
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  },
});

const {
  loadUniversityDiscovery,
  clearUniversityDiscoveryCache,
  UNIVERSITY_DISCOVERY_PAGE_SIZE,
} = await import('../src/lib/universityDiscovery.ts');

const PROFILE = {
  destination: 'Abroad',
  location: 'Canada',
  level: "Master's",
  course: 'Computer Science',
};

function college(id: number) {
  return {
    id: `portal-${id}`,
    name: `University ${id}`,
    city: 'Toronto',
    state: 'Ontario',
    country: id % 2 === 0 ? 'Canada' : 'Germany',
    region: '',
    type: 'Engineering',
    levels: ["Master's"],
    courses: ['Computer Science'],
    annualFees: 20000,
    currency: 'CAD',
    cutoff: {},
    admission: '',
    hostel: '',
    attendance: '',
    placements: '',
    campusLife: '',
    facilities: [],
    accreditation: '',
    courseDetails: [],
    verified: true,
    source: 'MeetUniversity',
    sourceUrl: '',
    lastUpdated: '2026-12-01',
  };
}

function installFetch(handler: (url: URL) => Response | Promise<Response>) {
  const requests: URL[] = [];
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input), 'https://askjuno.test');
    requests.push(url);
    return handler(url);
  }) as any;
  return requests;
}

test.beforeEach(() => clearUniversityDiscoveryCache());

test.after(() => {
  if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

test('discovery follows every proxy page, deduplicates and caches the catalogue', async () => {
  const pages: Record<number, any[]> = {
    1: [college(1), college(2)],
    2: [college(3), college(4)],
    3: [college(5), college(4)],
  };
  const requests = installFetch((url) => {
    const page = Number(url.searchParams.get('page')) || 1;
    return new Response(JSON.stringify({
      success: true,
      enabled: true,
      available: true,
      source: 'MeetUniversity',
      items: pages[page] || [],
      total: 5,
      page,
      pageSize: UNIVERSITY_DISCOVERY_PAGE_SIZE,
      totalPages: 3,
      updatedAt: '2026-12-28T00:00:00.000Z',
      dataset: {
        source: 'MeetUniversity',
        complete: true,
        upstreamTotal: 5,
        fetchedCourses: 5,
        globalDiscovery: true,
      },
    }), { status: 200 });
  });

  const first = await loadUniversityDiscovery(PROFILE as any);
  assert.equal(first.items.length, 5, 'duplicate record across pages is removed');
  assert.equal(first.total, 5);
  assert.equal(first.totalPages, 3);
  assert.equal(first.pagesLoaded, 3);
  assert.equal(first.partial, false);
  assert.ok(requests.every((url) => url.pathname === '/api/portal/university-results'));
  assert.ok(requests.every((url) => url.searchParams.get('scope') === 'global'));
  assert.ok(requests.every((url) => url.searchParams.get('pageSize') === String(UNIVERSITY_DISCOVERY_PAGE_SIZE)));

  const requestsBeforeCache = requests.length;
  const cached = await loadUniversityDiscovery(PROFILE as any);
  assert.equal(cached, first);
  assert.equal(requests.length, requestsBeforeCache, 'cached results make no extra API calls');

  await loadUniversityDiscovery(PROFILE as any, { force: true });
  assert.ok(requests.length > requestsBeforeCache, 'force bypasses the module cache');
});

test('maxPages caps the first load to one provider page while the matches are locked', async () => {
  const requests = installFetch((url) => {
    const page = Number(url.searchParams.get('page')) || 1;
    return new Response(JSON.stringify({
      success: true,
      enabled: true,
      available: true,
      source: 'MeetUniversity',
      items: [college(page)],
      total: 250,
      page,
      pageSize: UNIVERSITY_DISCOVERY_PAGE_SIZE,
      totalPages: 5,
      updatedAt: '2026-12-28T00:00:00.000Z',
      dataset: {
        source: 'MeetUniversity',
        complete: true,
        upstreamTotal: 250,
        fetchedCourses: 250,
        globalDiscovery: true,
      },
    }), { status: 200 });
  });

  const locked = await loadUniversityDiscovery(PROFILE as any, { maxPages: 1 });
  assert.equal(requests.length, 1, 'the locked dashboard fetches the first page only');
  assert.equal(requests[0].searchParams.get('page'), '1');
  assert.equal(locked.pagesLoaded, 1);
  assert.equal(locked.totalPages, 5, 'the provider page count is still reported');
  assert.equal(locked.total, 250, 'the reported match total is preserved');
  assert.equal(locked.truncated, true, 'the remaining pages are reported as not loaded yet');

  // A capped result never satisfies an uncapped (unlocked) request.
  await loadUniversityDiscovery(PROFILE as any);
  assert.ok(requests.length > 1, 'the uncapped load runs its own crawl');
});

test('a failed later page keeps earlier records and reports a partial result', async () => {
  installFetch((url) => {
    const page = Number(url.searchParams.get('page')) || 1;
    if (page === 2) {
      return new Response(JSON.stringify({ success: false, error: 'upstream page failed' }), { status: 500 });
    }
    return new Response(JSON.stringify({
      success: true,
      enabled: true,
      available: true,
      source: 'MeetUniversity',
      items: page === 1 ? [college(1), college(2)] : [college(3)],
      total: 3,
      page,
      pageSize: UNIVERSITY_DISCOVERY_PAGE_SIZE,
      totalPages: 3,
      dataset: { source: 'MeetUniversity', complete: true, upstreamTotal: 3, fetchedCourses: 3 },
    }), { status: 200 });
  });

  const result = await loadUniversityDiscovery(PROFILE as any);
  assert.equal(result.items.length, 3);
  assert.equal(result.partial, true);
  assert.equal(result.pageErrors.length, 1);
  assert.match(result.error, /partial result/i);
  assert.equal(result.dataset.partial, true);
});

test('preserves provider-reported page failures alongside client page failures', async () => {
  installFetch((url) => {
    const page = Number(url.searchParams.get('page')) || 1;
    return new Response(JSON.stringify({
      success: true,
      enabled: true,
      available: true,
      source: 'MeetUniversity',
      items: page === 1 ? [college(1), college(2)] : [college(3)],
      total: 3,
      page,
      pageSize: UNIVERSITY_DISCOVERY_PAGE_SIZE,
      totalPages: 2,
      dataset: {
        source: 'MeetUniversity',
        complete: false,
        upstreamTotal: 900,
        fetchedCourses: 430,
        maxPages: 10,
        pageLimit: 200,
        partial: true,
        pageErrors: [{ page: 3, message: 'provider page failed' }],
      },
    }), { status: 200 });
  });

  const result = await loadUniversityDiscovery(PROFILE as any);
  assert.equal(result.partial, true, 'a provider page failure marks the result partial');
  assert.deepEqual(result.pageErrors, [{ page: 3, message: 'provider page failed' }]);
  assert.match(result.error, /partial result/i, 'the UI receives an explicit partial-result error');
  assert.deepEqual(result.dataset.pageErrors, [{ page: 3, message: 'provider page failed' }]);
  assert.equal(result.dataset.complete, false);
});
