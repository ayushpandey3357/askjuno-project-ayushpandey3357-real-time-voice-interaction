import assert from 'node:assert/strict';
import test from 'node:test';
import { api, ApiError } from '../src/lib/api.ts';
import {
  clearScholarshipsCache,
  loadScholarshipList,
  SCHOLARSHIPS_DEGRADED_NOTICE,
  SCHOLARSHIPS_EMPTY_MESSAGE,
  SCHOLARSHIPS_PROVIDER_UNAVAILABLE_MESSAGE,
  SCHOLARSHIPS_UNAVAILABLE_MESSAGE,
} from '../src/lib/scholarshipService.ts';

const originalFetch = globalThis.fetch;
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

const record = {
  id: 'sch-1',
  name: 'QA Scholarship',
  eligibility: 'Good academic record',
  amount: 'INR 10,000',
  deadline: '31 Mar 2027',
  applicationUrl: 'https://example.org/apply',
  source: 'Test Source',
  forAbroad: false,
  verified: true,
};

function mockFetch(status: number, body: unknown): () => number {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  return () => calls;
}

test.beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  });
  clearScholarshipsCache();
});

test.afterEach(() => {
  clearScholarshipsCache();
  globalThis.fetch = originalFetch;
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

test('scholarships_unavailable shows the service outage message and is not treated as an empty result', async () => {
  const calls = mockFetch(503, {
    success: false,
    error: 'Scholarships are temporarily unavailable. Please try again later.',
    code: 'scholarships_unavailable',
    available: false,
    scholarships: [],
  });
  const result = await loadScholarshipList();
  assert.equal(result.status, 'unavailable');
  assert.equal(result.error, SCHOLARSHIPS_UNAVAILABLE_MESSAGE);
  assert.equal(result.notice, '');
  assert.deepEqual(result.scholarships, []);
  assert.equal(calls(), 1);
});

test('scholarships_provider_unavailable without cached scholarships shows the provider outage message', async () => {
  const calls = mockFetch(503, {
    success: false,
    error: 'Scholarships are temporarily unavailable. Please try again later.',
    code: 'scholarships_provider_unavailable',
    available: false,
    providerConfigured: true,
    providerAvailable: false,
    scholarships: [],
  });
  const result = await loadScholarshipList();
  assert.equal(result.status, 'provider_unavailable');
  assert.equal(result.error, SCHOLARSHIPS_PROVIDER_UNAVAILABLE_MESSAGE);
  assert.equal(result.notice, '');
  assert.deepEqual(result.scholarships, []);
  assert.equal(calls(), 1);
});

test('an available catalogue with no scholarships shows the empty preference message', async () => {
  mockFetch(200, {
    success: true,
    available: true,
    providerConfigured: true,
    providerAvailable: true,
    degraded: false,
    scholarships: [],
  });
  const result = await loadScholarshipList();
  assert.equal(result.status, 'empty');
  assert.equal(result.error, '');
  assert.equal(result.notice, '');
  assert.deepEqual(result.scholarships, []);
  assert.equal(SCHOLARSHIPS_EMPTY_MESSAGE, 'No scholarships found matching your preferences.');
});

test('an empty catalogue is retried instead of being cached for five minutes', async () => {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    const body = calls === 1
      ? { success: true, available: true, providerConfigured: true, providerAvailable: true, degraded: false, scholarships: [] }
      : { success: true, available: true, providerConfigured: true, providerAvailable: true, degraded: false, scholarships: [record] };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const first = await loadScholarshipList();
  assert.equal(first.status, 'empty');
  const second = await loadScholarshipList();
  assert.equal(second.status, 'ready');
  assert.equal(second.scholarships.length, 1);
  assert.equal(calls, 2);
});

test('a degraded response keeps available cached scholarships and shows the live-data notice', async () => {
  mockFetch(200, {
    success: true,
    available: true,
    providerConfigured: true,
    providerAvailable: false,
    degraded: true,
    scholarships: [record],
  });
  const result = await loadScholarshipList();
  assert.equal(result.status, 'degraded');
  assert.equal(result.error, '');
  assert.equal(result.notice, SCHOLARSHIPS_DEGRADED_NOTICE);
  assert.equal(result.scholarships.length, 1);
  assert.equal(result.scholarships[0].name, 'QA Scholarship');
  assert.equal(result.scholarships[0].provider, 'Test Source');
});

test('coded 503 scholarship errors preserve the API code and are not marked offline', async () => {
  const calls = mockFetch(503, {
    success: false,
    error: 'Scholarships are temporarily unavailable. Please try again later.',
    code: 'scholarships_unavailable',
    available: false,
    scholarships: [],
  });
  await assert.rejects(
    () => api.scholarships.list(),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 503);
      assert.equal(error.code, 'scholarships_unavailable');
      assert.equal(error.offline, false);
      assert.equal(error.message, 'Scholarships are temporarily unavailable. Please try again later.');
      assert.equal(calls(), 1);
      return true;
    },
  );
});

test('a JSON application 503 without a code is not offline and is not wake-retried', { timeout: 1000 }, async () => {
  const calls = mockFetch(503, {
    success: false,
    error: 'University details currently unavailable.',
    saved: { id: 'saved-1' },
  });
  await assert.rejects(
    () => api.colleges.retry('saved-1'),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 503);
      assert.equal(error.code, null);
      assert.equal(error.offline, false);
      assert.equal(error.message, 'University details currently unavailable.');
      assert.equal(calls(), 1);
      return true;
    },
  );
});

test('simultaneous scholarship loads share one API request', async () => {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response(JSON.stringify({
      success: true,
      available: true,
      providerConfigured: true,
      providerAvailable: true,
      degraded: false,
      scholarships: [record],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  const [first, second] = await Promise.all([
    loadScholarshipList(),
    loadScholarshipList(),
  ]);
  assert.equal(calls, 1);
  assert.equal(first.status, 'ready');
  assert.equal(second.status, 'ready');
});

test('provider outage after a successful load falls back to cached scholarships with the notice', async () => {
  mockFetch(200, {
    success: true,
    available: true,
    providerConfigured: true,
    providerAvailable: true,
    degraded: false,
    scholarships: [record],
  });
  const first = await loadScholarshipList();
  assert.equal(first.status, 'ready');
  assert.equal(first.scholarships.length, 1);

  mockFetch(503, {
    success: false,
    error: 'Scholarships are temporarily unavailable. Please try again later.',
    code: 'scholarships_provider_unavailable',
    available: false,
    providerConfigured: true,
    providerAvailable: false,
    scholarships: [],
  });
  const second = await loadScholarshipList({ force: true });
  assert.equal(second.status, 'degraded');
  assert.equal(second.error, '');
  assert.equal(second.notice, SCHOLARSHIPS_DEGRADED_NOTICE);
  assert.equal(second.scholarships.length, 1);
  assert.equal(second.scholarships[0].id, 'sch-1');
});

test('zero rows from an incomplete scholarship crawl are a provider error, not an empty state', async () => {
  mockFetch(200, {
    success: true,
    available: true,
    providerConfigured: true,
    providerAvailable: true,
    degraded: false,
    scholarships: [],
    dataset: {
      source: 'FindScholarship.org',
      complete: false,
      reportedPages: 3,
      fetchedPages: 2,
      maxPages: 10,
      pageSize: 50,
      pageErrors: [{ page: 2, message: 'provider page failed' }],
    },
  });
  const result = await loadScholarshipList();
  assert.equal(result.status, 'provider_unavailable');
  assert.equal(result.error, SCHOLARSHIPS_PROVIDER_UNAVAILABLE_MESSAGE);
  assert.notEqual(result.error, SCHOLARSHIPS_EMPTY_MESSAGE);
  assert.match(result.notice, /partial catalogue/i);
  assert.match(result.notice, /2 of 3 pages/);
  assert.match(result.notice, /1 page failed/);
  assert.deepEqual(result.scholarships, []);
});

test('a legacy numeric pageErrors count still marks an empty crawl as partial', async () => {
  mockFetch(200, {
    success: true,
    available: true,
    providerConfigured: true,
    providerAvailable: true,
    degraded: false,
    scholarships: [],
    dataset: {
      complete: false,
      reportedPages: 5,
      fetchedPages: 4,
      maxPages: 10,
      pageErrors: 1,
    },
  });
  const result = await loadScholarshipList();
  assert.equal(result.status, 'provider_unavailable');
  assert.equal(result.error, SCHOLARSHIPS_PROVIDER_UNAVAILABLE_MESSAGE);
  assert.match(result.notice, /partial catalogue/i);
});

test('rows from an incomplete crawl are shown with a partial-catalogue notice', async () => {
  mockFetch(200, {
    success: true,
    available: true,
    providerConfigured: true,
    providerAvailable: true,
    degraded: false,
    scholarships: [record],
    dataset: {
      complete: false,
      reportedPages: 2,
      fetchedPages: 1,
      maxPages: 10,
      pageErrors: [{ page: 2, message: 'provider page failed' }],
    },
  });
  const result = await loadScholarshipList();
  assert.equal(result.status, 'ready');
  assert.equal(result.error, '');
  assert.equal(result.scholarships.length, 1);
  assert.match(result.notice, /partial catalogue/i);
  assert.match(result.notice, /1 of 2 pages/);
});
