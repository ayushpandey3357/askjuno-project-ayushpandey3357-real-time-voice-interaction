import test from 'node:test';
import assert from 'node:assert/strict';

// This suite intentionally does not set MEETUNIVERSITY_DISCOVERY_MAX_PAGES, so
// it documents the production default rather than the small cap used by the
// page-limit regression suite.
process.env.MEETUNIVERSITY_API_URL = 'https://cp.meetuniversity.com';
process.env.MEETUNIVERSITY_CLIENT_ID = 'cli_test';
process.env.MEETUNIVERSITY_CLIENT_SECRET = 'sec_test';
process.env.MEETUNIVERSITY_TIMEOUT_MS = '15000';
process.env.MEETUNIVERSITY_CACHE_TTL_MS = '300000';
delete process.env.MEETUNIVERSITY_DISCOVERY_MAX_PAGES;

const { resetPortalStateForTests, fetchPortalUniversityResults } = await import('../server/portal.js');

const COUNTRIES = ['United States', 'United Kingdom', 'Germany', 'Canada', 'Australia'];
const ROWS = Array.from({ length: 2500 }, (_, index) => ({
  id: 10_000 + index,
  name: 'MSc Computer Science',
  level: 'PG',
  subject: 'Computer Science',
  tuition: { amount: 12_000 + (index % 10) * 500, currency: 'USD' },
  intakes: ['Sep 2026'],
  url: `https://example.edu/${10_000 + index}`,
  university: {
    id: 20_000 + index,
    name: `Default Cap University ${String(index + 1).padStart(4, '0')}`,
    country: COUNTRIES[index % COUNTRIES.length],
    cities: ['Test City'],
  },
}));

test('the default global discovery cap reads a 2,500-row catalogue completely', async () => {
  resetPortalStateForTests();
  const courseRequests: string[] = [];
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/auth/token')) {
      return new Response(JSON.stringify({ access_token: 'tok-default-cap', expires_in: 3600 }), { status: 200 });
    }
    if (url.pathname.endsWith('/lookups/countries')) {
      return new Response(JSON.stringify({ items: COUNTRIES.map((name) => ({ name })) }), { status: 200 });
    }
    if (url.pathname.endsWith('/courses')) {
      courseRequests.push(`${url.searchParams.get('offset') || '0'}:${url.searchParams.get('limit') || '200'}`);
      const limit = Number(url.searchParams.get('limit')) || 200;
      const offset = Number(url.searchParams.get('offset')) || 0;
      return new Response(JSON.stringify({
        total: ROWS.length,
        limit,
        offset,
        items: ROWS.slice(offset, offset + limit),
      }), { status: 200 });
    }
    if (url.pathname.endsWith('/universities')) {
      return new Response(JSON.stringify({ total: 0, items: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  }) as any;

  const result = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' },
    { globalDiscovery: true, page: 1, pageSize: 50, sort: 'name' },
  );

  assert.equal(result.dataset.maxPages, 40, 'the production default is 40 provider pages');
  assert.equal(result.dataset.requestedPages, 13, '2,500 rows need 13 pages at 200 rows per page');
  assert.equal(result.dataset.fetchedCourses, 2500);
  assert.equal(result.dataset.upstreamTotal, 2500);
  assert.equal(result.dataset.complete, true);
  assert.equal(result.total, 2500, 'every fetched university is matched');
  assert.equal(result.totalPages, 50, 'the client pages the complete matched set');
  assert.equal(result.items.length, 50, 'one page is displayed at a time');
  assert.ok(courseRequests.includes('0:200'));
  assert.ok(courseRequests.includes('2400:200'));
});
