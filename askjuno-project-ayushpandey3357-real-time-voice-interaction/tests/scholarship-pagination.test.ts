import test from 'node:test';
import assert from 'node:assert/strict';

process.env.FINDSCHOLARSHIP_BASE_URL = 'https://findscholarship.example';
process.env.FINDSCHOLARSHIP_MAX_PAGES = '10';
process.env.FINDSCHOLARSHIP_CACHE_TTL_MS = '60000';

const { fetchFindScholarshipScholarships, fetchLiveScholarships, clearScholarshipsCache } = await import('../server/scholarships.js');

function item(id: number, name: string) {
  return {
    name,
    status: 'OPEN',
    organization: { countryCode: 'DE', countryName: 'Germany' },
    studyLevels: ['MASTER'],
    fieldsOfStudy: ['Computer Science'],
    nationalities: ['India'],
    deadlineDate: '2027-01-31',
    applicationUrl: `https://example.org/${id}`,
  };
}

test('FindScholarship discovery follows all reported pages', async () => {
  const requests: URL[] = [];
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    requests.push(url);
    const page = Number(url.searchParams.get('page')) || 0;
    const items = page === 0
      ? [item(1, 'Page One Award A'), item(2, 'Page One Award B')]
      : page === 1
        ? [item(3, 'Page Two Award')]
        : [item(4, 'Page Three Award')];
    return new Response(JSON.stringify({ items, totalPages: 3, total: 4 }), { status: 200 });
  }) as any;

  const rows = await fetchFindScholarshipScholarships();
  assert.equal(rows.length, 4);
  assert.equal(requests.length, 3);
  assert.deepEqual(
    requests.map((url) => url.searchParams.get('page')).sort(),
    ['0', '1', '2'],
  );
  assert.ok(rows.every((row: any) => row.countrySlug === null));
  assert.equal(rows.filter((row: any) => row.verified).length, 4);
});

test('failed scholarship pages are counted separately from pages actually read', async () => {
  clearScholarshipsCache();
  const requestedPages: string[] = [];
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    const page = Number(url.searchParams.get('page')) || 0;
    requestedPages.push(String(page));
    if (page === 1) {
      return new Response(JSON.stringify({ error: 'provider page failed' }), { status: 500 });
    }
    return new Response(JSON.stringify({
      items: [item(page + 10, `Award page ${page + 1}`)],
      totalPages: 3,
      total: 3,
    }), { status: 200 });
  }) as any;

  const result = await fetchLiveScholarships();
  assert.equal(result.rows.length, 2);
  assert.equal(result.dataset.fetchedPages, 2);
  assert.equal(result.dataset.reportedPages, 3);
  assert.equal(result.dataset.complete, false);
  assert.deepEqual(result.dataset.pageErrors, [{ page: 2, message: 'findscholarship /api/public/scholarships returned 500' }]);
  assert.deepEqual(requestedPages.sort(), ['0', '1', '2']);
});

test('a zero-row incomplete crawl keeps its dataset instead of becoming an empty catalogue', async () => {
  clearScholarshipsCache();
  globalThis.fetch = (async () => new Response(JSON.stringify({
    items: [],
    totalPages: 12,
    total: 12,
  }), { status: 200 })) as any;

  const result = await fetchLiveScholarships();
  assert.equal(result.rows.length, 0);
  assert.equal(result.providerConfigured, true);
  assert.equal(result.providerAvailable, false);
  assert.equal(result.dataset.complete, false);
  assert.ok(result.dataset.fetchedPages < result.dataset.reportedPages);
  assert.equal(result.dataset.reportedPages, 12);
  assert.deepEqual(result.dataset.pageErrors, []);
});
