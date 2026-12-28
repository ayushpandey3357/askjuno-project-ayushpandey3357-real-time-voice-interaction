import test from 'node:test';
import assert from 'node:assert/strict';

// This suite intentionally leaves FINDSCHOLARSHIP_MAX_PAGES unset so it
// documents the production default (40 pages) rather than the small caps used
// by the paging regressions.
process.env.FINDSCHOLARSHIP_BASE_URL = 'https://findscholarship.example';
process.env.FINDSCHOLARSHIP_CACHE_TTL_MS = '60000';
delete process.env.FINDSCHOLARSHIP_MAX_PAGES;

const { fetchLiveScholarships, clearScholarshipsCache } = await import('../server/scholarships.js');
const { rankCatalogueScholarships } = await import('../src/lib/counsellingResults.ts');

function item(index: number) {
  return {
    name: `Default Cap Award ${index}`,
    status: 'OPEN',
    organization: { countryCode: 'DE', countryName: 'Germany' },
    studyLevels: ['MASTER'],
    fieldsOfStudy: ['Computer Science'],
    nationalities: ['India'],
    deadlineDate: '2027-01-31',
    applicationUrl: `https://example.org/${index}`,
  };
}

test('the default scholarship cap reads 40 pages and reports the remaining page', async () => {
  clearScholarshipsCache();
  const requestedPages: number[] = [];
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    const page = Number(url.searchParams.get('page')) || 0;
    requestedPages.push(page);
    const start = page * 50;
    return new Response(JSON.stringify({
      items: Array.from({ length: 50 }, (_, offset) => item(start + offset + 1)),
      totalPages: 41,
      total: 2050,
    }), { status: 200 });
  }) as any;

  const result = await fetchLiveScholarships();
  assert.equal(result.dataset.maxPages, 40);
  assert.equal(result.dataset.reportedPages, 41);
  assert.equal(result.dataset.fetchedPages, 40);
  assert.equal(result.rows.length, 2000, '40 pages × 50 awards are retained');
  assert.equal(result.dataset.complete, false, 'the unfetched 41st page is reported');
  assert.deepEqual([...requestedPages].sort((a, b) => a - b).slice(0, 2), [0, 1]);
  assert.equal(requestedPages.length, 40);

  const scholarships = result.rows.map((row: any, index: number) => ({
    id: `default-cap-${index + 1}`,
    name: row.name,
    provider: row.source,
    amount: row.amount,
    eligibility: row.eligibility,
    deadline: row.deadline,
    link: row.applicationUrl,
    forAbroad: row.forAbroad,
    verified: row.verified,
    countrySlug: row.countrySlug,
  }));
  const profile = {
    destination: 'Abroad',
    preferredCountries: [],
    level: "Master's",
    course: 'Computer Science',
    marks: 0,
    needsScholarship: true,
  } as any;
  const matched = rankCatalogueScholarships(scholarships, profile, new Date('2026-12-28T00:00:00.000Z'));
  assert.equal(matched.length, 2000, 'the fetched Abroad awards survive profile matching');
});
