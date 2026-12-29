import test from 'node:test';
import assert from 'node:assert/strict';

process.env.MEETUNIVERSITY_API_URL = 'https://cp.meetuniversity.com';
process.env.MEETUNIVERSITY_CLIENT_ID = 'cli_test';
process.env.MEETUNIVERSITY_CLIENT_SECRET = 'sec_test';
process.env.MEETUNIVERSITY_TIMEOUT_MS = '15000';
process.env.MEETUNIVERSITY_CACHE_TTL_MS = '300000';
// This suite exercises the page-cap behaviour with a deliberately small cap.
// The production default is 40 pages; tests stay fast and deterministic.
process.env.MEETUNIVERSITY_DISCOVERY_MAX_PAGES = '10';

const portal = await import('../server/portal.js');
const { resetPortalStateForTests, fetchPortalUniversityResults, derivePortalProgrammeRequirements } = portal;

const FX_RATES = { INR: 1, USD: 80, EUR: 90, GBP: 100, CAD: 60, AUD: 50 };
const COUNTRIES = ['United States', 'United Kingdom', 'Germany', 'Canada', 'Australia', 'India'];

interface RowSpec {
  id: number;
  uniId?: number;
  university: string;
  country: string;
  programme: string;
  subject: string;
  level?: string;
  fee?: number;
  currency?: string;
  ranking?: string | null;
}

function makeRows(specs: RowSpec[]) {
  return specs.map((spec) => ({
    id: spec.id,
    name: spec.programme,
    level: spec.level ?? 'PG',
    subject: spec.subject,
    duration: { months: 24, text: '24 Months' },
    tuition: spec.fee != null ? { amount: spec.fee, currency: spec.currency || 'USD' } : { amount: 0, currency: 'USD' },
    intakes: ['Sep 2026'],
    ielts: { overall: 6.5 },
    url: `https://example.edu/${spec.id}`,
    university: {
      id: spec.uniId ?? 1000 + spec.id,
      name: spec.university,
      country: spec.country,
      cities: ['Test City'],
      ...(spec.ranking !== undefined ? { ranking: spec.ranking } : {}),
    },
  }));
}

function mockPortal(specs: RowSpec[], options: { reportedTotal?: number; pageLimitOverride?: number } = {}) {
  const rows = makeRows(specs);
  const universities = [...new Map(rows.map((row) => [row.university.id, row.university])).values()];
  const requests: string[] = [];
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    requests.push(`${url.pathname}?${url.searchParams.toString()}`);
    if (url.pathname.endsWith('/auth/token')) {
      return new Response(JSON.stringify({ access_token: 'tok-results', expires_in: 3600 }), { status: 200 });
    }
    if (url.pathname.endsWith('/lookups/countries')) {
      return new Response(JSON.stringify({ items: COUNTRIES.map((name) => ({ name })) }), { status: 200 });
    }
    if (url.pathname.endsWith('/courses')) {
      const limit = Number(url.searchParams.get('limit')) || 200;
      const offset = Number(url.searchParams.get('offset')) || 0;
      const universityId = url.searchParams.get('university_id');
      const scoped = universityId
        ? rows.filter((row) => String(row.university.id) === universityId)
        : rows;
      return new Response(JSON.stringify({
        total: universityId ? scoped.length : (options.reportedTotal ?? scoped.length),
        limit,
        offset,
        items: scoped.slice(offset, offset + limit),
      }), { status: 200 });
    }
    if (url.pathname.endsWith('/universities')) {
      const limit = Number(url.searchParams.get('limit')) || 200;
      const offset = Number(url.searchParams.get('offset')) || 0;
      const country = url.searchParams.get('country');
      const scoped = country
        ? universities.filter((uni) => String(uni.country || '').toLowerCase() === country.toLowerCase())
        : universities;
      return new Response(JSON.stringify({
        total: scoped.length,
        items: scoped.slice(offset, offset + limit),
      }), { status: 200 });
    }
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  }) as any;
  return requests;
}

const BASE_SPECS: RowSpec[] = Array.from({ length: 25 }, (_, index) => {
  const letter = String.fromCharCode(65 + index);
  const countries = ['United States', 'United Kingdom', 'Germany', 'Canada', 'Australia'];
  return {
    id: index + 1,
    university: `University ${letter}`,
    country: countries[index % countries.length],
    programme: index % 2 === 0 ? 'MSc Computer Science' : 'MSc Artificial Intelligence',
    subject: 'Computer Science',
    fee: 10000 + index * 1000,
    currency: index % 5 === 0 ? 'EUR' : index % 3 === 0 ? 'GBP' : 'USD',
    ranking: index % 4 === 0 ? `#${index + 1}` : null,
  };
});

test.beforeEach(() => resetPortalStateForTests());

test('results use server-side pagination and return one page with exact matching total', async () => {
  const requests = mockPortal(BASE_SPECS);
  const first = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' },
    { page: 1, pageSize: 10, sort: 'name' },
  );
  assert.equal(first.total, 25);
  assert.equal(first.page, 1);
  assert.equal(first.pageSize, 10);
  assert.equal(first.totalPages, 3);
  assert.equal(first.items.length, 10);
  assert.deepEqual(first.items.map((college: any) => college.name), [
    'University A', 'University B', 'University C', 'University D', 'University E',
    'University F', 'University G', 'University H', 'University I', 'University J',
  ]);
  assert.equal(first.dataset.complete, true);
  assert.equal(first.dataset.upstreamTotal, 25);
  // Upstream requests still use MeetUniversity's limit/offset pagination.
  assert.ok(requests.some((entry) => entry.includes('/courses') && entry.includes('limit=200') && entry.includes('offset=0')));

  const third = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' },
    { page: 3, pageSize: 10, sort: 'name' },
  );
  assert.equal(third.page, 3);
  assert.equal(third.items.length, 5);
  assert.equal(third.items[0].name, 'University U');
  assert.equal(third.items[4].name, 'University Y');

  const customSize = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' },
    { page: 2, pageSize: 20, sort: 'name' },
  );
  assert.equal(customSize.totalPages, 2);
  assert.equal(customSize.items.length, 5);
  assert.equal(customSize.items[0].name, 'University U');

  const clamped = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' },
    { page: 99, pageSize: 10, sort: 'name' },
  );
  assert.equal(clamped.page, 3);
  assert.equal(clamped.items.length, 5);
});

test('results filter by country, programme and tuition range in the server', async () => {
  mockPortal(BASE_SPECS);
  const profile = { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' };

  const germany = await fetchPortalUniversityResults(profile, { country: 'Germany', page: 1, pageSize: 10 });
  assert.ok(germany.total > 0);
  assert.ok(germany.items.every((college: any) => college.country === 'Germany'));

  const ai = await fetchPortalUniversityResults(profile, { programme: 'Artificial Intelligence', page: 1, pageSize: 10 });
  assert.equal(ai.total, 12);
  assert.ok(ai.items.every((college: any) => (college.courseDetails || []).some((course: any) => /Artificial Intelligence/.test(course.name))));

  // Tuition filter converts listed tuition to INR with the provided live rates.
  const rows = [
    { id: 1, university: 'Alpha University', country: 'United States', programme: 'MSc CS', subject: 'Computer Science', fee: 10000, currency: 'USD' },
    { id: 2, university: 'Beta University', country: 'Germany', programme: 'MSc CS', subject: 'Computer Science', fee: 10000, currency: 'EUR' },
    { id: 3, university: 'Gamma University', country: 'United Kingdom', programme: 'MSc CS', subject: 'Computer Science', fee: 30000, currency: 'GBP' },
    { id: 4, university: 'Delta University', country: 'Canada', programme: 'MSc CS', subject: 'Computer Science' },
    { id: 5, university: 'Epsilon University', country: 'United States', programme: 'MSc CS', subject: 'Computer Science', fee: 20000, currency: 'USD' },
  ];
  resetPortalStateForTests();
  mockPortal(rows);
  const filtered = await fetchPortalUniversityResults(profile, {
    tuitionMin: 850000,
    tuitionMax: 2000000,
    page: 1,
    pageSize: 10,
    fxRates: FX_RATES,
  });
  // Alpha 8L excluded; Beta 9L, Epsilon 16L included; Gamma 30L excluded; Delta has no fee excluded.
  assert.deepEqual(filtered.items.map((college: any) => college.name).sort(), ['Beta University', 'Epsilon University']);
  assert.equal(filtered.total, 2);

  const sortedAsc = await fetchPortalUniversityResults(profile, { sort: 'tuition_asc', page: 1, pageSize: 10, fxRates: FX_RATES });
  assert.deepEqual(sortedAsc.items.map((college: any) => college.name), [
    'Alpha University', 'Beta University', 'Epsilon University', 'Gamma University', 'Delta University',
  ]);
  const sortedDesc = await fetchPortalUniversityResults(profile, { sort: 'tuition_desc', page: 1, pageSize: 10, fxRates: FX_RATES });
  assert.deepEqual(sortedDesc.items.map((college: any) => college.name), [
    'Gamma University', 'Epsilon University', 'Beta University', 'Alpha University', 'Delta University',
  ]);
});

test('ranking sort orders the complete filtered set before pagination and never needs FX', async () => {
  const rows: RowSpec[] = [
    { id: 1, university: 'Zeta University', country: 'United States', programme: 'MSc CS', subject: 'Computer Science', fee: 10000, ranking: '#40' },
    { id: 2, university: 'Alpha University', country: 'Germany', programme: 'MSc CS', subject: 'Computer Science', fee: 10000, ranking: null },
    { id: 3, university: 'Mu University', country: 'Canada', programme: 'MSc CS', subject: 'Computer Science', fee: 10000, ranking: '851-900' },
    { id: 4, university: 'Beta University', country: 'Australia', programme: 'MSc CS', subject: 'Computer Science', fee: 10000, ranking: 'N/A' },
    { id: 5, university: 'Eta University', country: 'United Kingdom', programme: 'MSc CS', subject: 'Computer Science', fee: 10000, ranking: '#7' },
  ];
  mockPortal(rows);
  const profile = { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' };

  // No fxRates argument: ranking order must not depend on live exchange rates.
  const first = await fetchPortalUniversityResults(profile, { sort: 'ranking_asc', page: 1, pageSize: 2 });
  assert.equal(first.total, 5);
  assert.equal(first.totalPages, 3);
  assert.deepEqual(first.items.map((college: any) => college.name), ['Eta University', 'Zeta University']);

  const second = await fetchPortalUniversityResults(profile, { sort: 'ranking_asc', page: 2, pageSize: 2 });
  assert.deepEqual(second.items.map((college: any) => college.name), ['Mu University', 'Alpha University']);

  const third = await fetchPortalUniversityResults(profile, { sort: 'ranking_asc', page: 3, pageSize: 2 });
  assert.deepEqual(third.items.map((college: any) => college.name), ['Beta University']);

  // An invalid/missing ranking stays in the unranked tail in a stable name order.
  const all = await fetchPortalUniversityResults(profile, { sort: 'ranking_asc', page: 1, pageSize: 200 });
  assert.deepEqual(all.items.map((college: any) => college.name), [
    'Eta University', 'Zeta University', 'Mu University', 'Alpha University', 'Beta University',
  ]);
});

test('tuition sorting uses the displayed programme fee converted to INR, not the raw lowest college fee', async () => {
  const rows = [
    { id: 1, uniId: 5001, university: 'Alpha University', country: 'United States', programme: 'BSc Computer Science A', subject: 'Computer Science', level: 'UG', fee: 30000, currency: 'EUR' },
    { id: 2, uniId: 5001, university: 'Alpha University', country: 'United States', programme: 'BSc Computer Science B', subject: 'Computer Science', level: 'UG', fee: 100, currency: 'USD' },
    { id: 3, university: 'Beta University', country: 'United States', programme: 'BSc Computer Science', subject: 'Computer Science', level: 'UG', fee: 9000, currency: 'USD' },
  ];
  mockPortal(rows);
  const profile = { destination: 'Abroad', location: 'Open to suggestions', level: "Bachelor's", course: 'Computer Science' };
  const sorted = await fetchPortalUniversityResults(profile, { sort: 'tuition_asc', page: 1, pageSize: 10, fxRates: FX_RATES });
  // Alpha shows BSc Computer Science A at EUR 30,000 (27L INR); its cheaper EUR row must not reorder it.
  assert.deepEqual(sorted.items.map((college: any) => college.name), ['Beta University', 'Alpha University']);
  const first = sorted.items[1];
  assert.equal(first.courseDetails[0].name, 'BSc Computer Science A');
  assert.equal(first.courseDetails[0].fee, 30000);
  assert.equal(first.courseDetails[0].currency, 'EUR');
  const capped = await fetchPortalUniversityResults(profile, { tuitionMax: 800000, page: 1, pageSize: 10, fxRates: FX_RATES });
  assert.deepEqual(capped.items.map((college: any) => college.name), ['Beta University']);
});

test('tuition filters and tuition sorting fail honestly when live FX is unavailable', async () => {
  mockPortal(BASE_SPECS);
  const profile = { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' };
  await assert.rejects(
    () => fetchPortalUniversityResults(profile, { tuitionMax: 2000000, page: 1, pageSize: 10 }),
    /Live exchange rates are unavailable/i,
  );
  await assert.rejects(
    () => fetchPortalUniversityResults(profile, { sort: 'tuition_asc', page: 1, pageSize: 10 }),
    /Live exchange rates are unavailable/i,
  );
  // Name sorting and pagination still work without FX.
  const byName = await fetchPortalUniversityResults(profile, { sort: 'name', page: 1, pageSize: 10 });
  assert.equal(byName.items[0].name, 'University A');
});

test('empty results return an honest zero total and no fabricated records', async () => {
  mockPortal(BASE_SPECS);
  const empty = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' },
    { country: 'Germany', programme: 'Medicine', page: 1, pageSize: 10 },
  );
  assert.equal(empty.total, 0);
  assert.equal(empty.items.length, 0);
  assert.equal(empty.totalPages, 0);
});

test('dataset completeness is reported false when the matching page cap is reached', async () => {
  // 1,200 matching rows need six pages; MAX_PAGES is five, so page five is
  // still full and more matching rows remain unread.
  const rows: RowSpec[] = Array.from({ length: 1200 }, (_, index) => ({
    id: index + 1,
    university: `Limited University ${index + 1}`,
    country: 'United States',
    programme: 'MSc Computer Science',
    subject: 'Computer Science',
    fee: 15000,
    currency: 'USD',
  }));
  mockPortal(rows, { reportedTotal: 2500 });
  const result = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' },
    { page: 1, pageSize: 10 },
  );
  assert.equal(result.dataset.complete, false);
  assert.equal(result.dataset.queryComplete, false);
  assert.equal(result.dataset.upstreamTotal, 2500);
  assert.equal(result.dataset.fetchedCourses, 1000);
  assert.ok(result.total > 0);
});

test('a query is complete when its own matching pages are exhausted, even if the provider-wide total is larger', async () => {
  // Live-shaped MeetUniversity response: 11,245 provider-wide records, 999
  // matching rows for the query, and 164 unique universities. The last matching
  // page is short (199 < 200), so the query is fully read.
  const rows: RowSpec[] = Array.from({ length: 999 }, (_, index) => {
    const university = index % 164;
    return {
      id: 10_000 + index,
      uniId: 5000 + university,
      university: `Live University ${university + 1}`,
      country: 'United Kingdom',
      programme: index % 3 === 0 ? 'MSc Computer Science' : 'MSc Advanced Computing',
      subject: 'Computer Science',
      fee: 18000 + index,
      currency: 'GBP',
    };
  });
  mockPortal(rows, { reportedTotal: 11_245 });
  const result = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' },
    { page: 1, pageSize: 50 },
  );
  assert.equal(result.dataset.complete, true);
  assert.equal(result.dataset.queryComplete, true);
  assert.equal(result.dataset.upstreamTotal, 11_245);
  assert.equal(result.dataset.providerTotal, 11_245);
  assert.equal(result.dataset.fetchedCourses, 999);
  assert.equal(result.total, 164);
});

test('mapped course rows keep requirement fields when the API returns them', () => {
  const mapped = portal.mapPortalCourses([{
    id: 9,
    name: 'Master of Business Administration',
    level: 'PG',
    subject: 'Management',
    university: { id: 77, name: 'Requirement University', country: 'Germany' },
    tuition: { amount: 12000, currency: 'EUR' },
    admissionRequirements: 'GMAT required; minimum 60% in bachelor degree',
    workExperienceRequirement: 'Minimum 2 years work experience required',
    entranceExams: 'GMAT',
  }]);
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].courseDetails[0].admissionRequirements, 'GMAT required; minimum 60% in bachelor degree');
  assert.equal(mapped[0].courseDetails[0].workExperienceRequirement, 'Minimum 2 years work experience required');
  assert.equal(mapped[0].courseDetails[0].entranceExams, 'GMAT');
});

test('MBA results include only universities with a verified MBA programme', async () => {
  const rows: RowSpec[] = [
    { id: 1, uniId: 7001, university: 'Alpha University', country: 'United States', programme: 'MSc Management', subject: 'Management', level: 'PG' },
    { id: 2, uniId: 7001, university: 'Alpha University', country: 'United States', programme: 'MBA', subject: 'Management', level: 'PG' },
    { id: 3, uniId: 7001, university: 'Alpha University', country: 'United States', programme: 'MA Management', subject: 'Management', level: 'PG' },
    { id: 4, uniId: 7002, university: 'Beta University', country: 'United States', programme: 'MSc Management', subject: 'Management', level: 'PG' },
    { id: 5, uniId: 7003, university: 'Gamma University', country: 'United States', programme: 'BBA Management', subject: 'Management', level: 'UG' },
  ];
  mockPortal(rows);
  const profile = { destination: 'Abroad', location: 'United States', level: 'MBA', course: 'Management' };
  const result = await fetchPortalUniversityResults(profile, { page: 1, pageSize: 10 });
  assert.equal(result.total, 1);
  assert.deepEqual(result.items.map((college: any) => college.name), ['Alpha University']);
  assert.deepEqual(result.items[0].courseDetails.map((course: any) => course.name), ['MBA']);
});

test('MBA results respect multiple selected countries and the Both destination', async () => {
  const rows: RowSpec[] = [
    { id: 1, university: 'US Business School', country: 'United States', programme: 'MBA', subject: 'Management', level: 'PG' },
    { id: 2, university: 'UK Business School', country: 'United Kingdom', programme: 'MBA', subject: 'Management', level: 'PG' },
    { id: 3, university: 'Canada Business School', country: 'Canada', programme: 'MBA', subject: 'Management', level: 'PG' },
    { id: 4, university: 'India Business School', country: 'India', programme: 'MBA', subject: 'Management', level: 'PG' },
  ];
  mockPortal(rows);
  const selected = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'USA, UK', level: 'MBA', course: 'Management' },
    { page: 1, pageSize: 10 },
  );
  assert.deepEqual(selected.items.map((college: any) => college.name).sort(), ['UK Business School', 'US Business School']);
  assert.equal(selected.total, 2);

  const both = await fetchPortalUniversityResults(
    { destination: 'Both', location: 'USA', level: 'MBA', course: 'Management' },
    { page: 1, pageSize: 10 },
  );
  assert.deepEqual(both.items.map((college: any) => college.country).sort(), ['India', 'United States']);
});

test('MBA results exclude rows with missing programme information', async () => {
  const rows = [
    // Missing programme name: cannot verify an MBA.
    { id: 1, name: '', level: 'PG', subject: 'Management', university: { id: 8001, name: 'No Programme University', country: 'United States' } },
    // Missing level: cannot verify postgraduate level.
    { id: 2, name: 'MBA', subject: 'Management', university: { id: 8002, name: 'No Level University', country: 'United States' } },
  ];
  const mapped = new Map(rows.map((item) => [item.university.id, item.university]));
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/auth/token')) return new Response(JSON.stringify({ access_token: 'tok-missing', expires_in: 3600 }), { status: 200 });
    if (url.pathname.endsWith('/lookups/countries')) return new Response(JSON.stringify({ items: COUNTRIES.map((name) => ({ name })) }), { status: 200 });
    if (url.pathname.endsWith('/courses')) return new Response(JSON.stringify({ total: rows.length, items: rows }), { status: 200 });
    if (url.pathname.endsWith('/universities')) return new Response(JSON.stringify({ total: mapped.size, items: [...mapped.values()] }), { status: 200 });
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  }) as any;
  resetPortalStateForTests();
  const result = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'United States', level: 'MBA', course: 'Management' },
    { page: 1, pageSize: 10 },
  );
  assert.equal(result.total, 0);
  assert.deepEqual(result.items, []);
});

test('MBA + Management + India reads Indian universities by id when /courses ignores country', async () => {
  const globalRows = [
    { id: 1, name: 'MBA', level: 'PG', subject: 'Management', university: { id: 1, name: 'US Business School', country: 'United States', cities: ['Boston'] } },
    { id: 2, name: 'MBA', level: 'PG', subject: 'Management', university: { id: 2, name: 'UK Business School', country: 'United Kingdom', cities: ['London'] } },
  ];
  const indiaUniversities = [
    { id: 9001, name: 'Mumbai Business School', country: 'India', cities: ['Mumbai'], course_count: 2 },
    { id: 9002, name: 'Delhi Management Institute', country: 'India', cities: ['Delhi'], course_count: 1 },
  ];
  const indiaCourses: Record<string, any[]> = {
    '9001': [
      { id: 11, name: 'MBA', level: 'PG', subject: 'Management', university: { id: 9001, name: 'Mumbai Business School', country: 'India' } },
      { id: 12, name: 'MSc Management', level: 'PG', subject: 'Management', university: { id: 9001, name: 'Mumbai Business School', country: 'India' } },
    ],
    '9002': [
      { id: 13, name: 'Master of Business Administration', level: 'PG', subject: 'Business Administration', university: { id: 9002, name: 'Delhi Management Institute', country: 'India' } },
    ],
  };
  const requests: string[] = [];
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    requests.push(`${url.pathname}?${url.searchParams.toString()}`);
    if (url.pathname.endsWith('/auth/token')) return new Response(JSON.stringify({ access_token: 'tok-india-mba', expires_in: 3600 }), { status: 200 });
    if (url.pathname.endsWith('/lookups/countries')) return new Response(JSON.stringify({ items: COUNTRIES.map((name) => ({ name })) }), { status: 200 });
    if (url.pathname.endsWith('/universities')) {
      const country = url.searchParams.get('country');
      if (country === 'India') {
        return new Response(JSON.stringify({ total: indiaUniversities.length, items: indiaUniversities }), { status: 200 });
      }
      const limit = Number(url.searchParams.get('limit')) || 200;
      const offset = Number(url.searchParams.get('offset')) || 0;
      const all = [...globalRows.map((row) => row.university), ...indiaUniversities];
      return new Response(JSON.stringify({ total: all.length, items: all.slice(offset, offset + limit) }), { status: 200 });
    }
    if (url.pathname.endsWith('/courses')) {
      const universityId = url.searchParams.get('university_id');
      if (universityId) {
        const scoped = indiaCourses[universityId] || [];
        return new Response(JSON.stringify({ total: scoped.length, items: scoped }), { status: 200 });
      }
      // The upstream list ignores country and reports a much larger global total.
      return new Response(JSON.stringify({ total: 13608, items: globalRows }), { status: 200 });
    }
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  }) as any;
  resetPortalStateForTests();
  const profile = { destination: 'India', location: 'Open to suggestions', level: 'MBA', course: 'Management' };
  const result = await fetchPortalUniversityResults(profile, { page: 1, pageSize: 10 });
  assert.equal(result.total, 2);
  assert.deepEqual(result.items.map((college: any) => college.name).sort(), ['Delhi Management Institute', 'Mumbai Business School']);
  assert.ok(result.items.every((college: any) => college.country === 'India'));
  for (const college of result.items) {
    for (const course of college.courseDetails || []) {
      assert.match(course.name, /\bMBA\b|master of business administration/i);
    }
  }
  assert.equal(result.dataset.complete, true);
  assert.equal(requests.some((entry) => entry.includes('/courses') && !entry.includes('university_id')), false);

  const countryFiltered = await fetchPortalUniversityResults(profile, { country: 'India', page: 1, pageSize: 10 });
  assert.equal(countryFiltered.total, 2);

  const before = requests.length;
  const noCourse = await fetchPortalUniversityResults(
    { destination: 'India', location: 'Open to suggestions', level: 'MBA', course: '' },
    { page: 1, pageSize: 10 },
  );
  assert.equal(noCourse.total, 2);
  const newRequests = requests.slice(before);
  assert.equal(newRequests.some((entry) => entry.includes('/universities') && entry.includes('country=India')), false);
  assert.equal(newRequests.some((entry) => entry.includes('/courses')), false);
});

test('MBA + Management + Both includes Indian and international MBA universities', async () => {
  const globalRows = [
    { id: 1, name: 'MBA', level: 'PG', subject: 'Management', university: { id: 1, name: 'US Business School', country: 'United States', cities: ['Boston'] } },
    { id: 2, name: 'MBA', level: 'PG', subject: 'Management', university: { id: 2, name: 'UK Business School', country: 'United Kingdom', cities: ['London'] } },
  ];
  const indiaUniversities = [
    { id: 9001, name: 'Mumbai Business School', country: 'India', cities: ['Mumbai'], course_count: 2 },
  ];
  const indiaCourses = [
    { id: 11, name: 'MBA', level: 'PG', subject: 'Management', university: { id: 9001, name: 'Mumbai Business School', country: 'India' } },
    { id: 12, name: 'MSc Management', level: 'PG', subject: 'Management', university: { id: 9001, name: 'Mumbai Business School', country: 'India' } },
  ];
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/auth/token')) return new Response(JSON.stringify({ access_token: 'tok-both-mba', expires_in: 3600 }), { status: 200 });
    if (url.pathname.endsWith('/lookups/countries')) return new Response(JSON.stringify({ items: COUNTRIES.map((name) => ({ name })) }), { status: 200 });
    if (url.pathname.endsWith('/universities')) {
      if (url.searchParams.get('country') === 'India') {
        return new Response(JSON.stringify({ total: indiaUniversities.length, items: indiaUniversities }), { status: 200 });
      }
      const all = [...globalRows.map((row) => row.university), ...indiaUniversities];
      return new Response(JSON.stringify({ total: all.length, items: all }), { status: 200 });
    }
    if (url.pathname.endsWith('/courses')) {
      const universityId = url.searchParams.get('university_id');
      if (universityId === '9001') return new Response(JSON.stringify({ total: indiaCourses.length, items: indiaCourses }), { status: 200 });
      if (universityId) return new Response(JSON.stringify({ total: 0, items: [] }), { status: 200 });
      return new Response(JSON.stringify({ total: 13608, items: globalRows }), { status: 200 });
    }
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  }) as any;
  resetPortalStateForTests();
  const profile = { destination: 'Both', location: 'Open to suggestions', level: 'MBA', course: 'Management' };
  const result = await fetchPortalUniversityResults(profile, { page: 1, pageSize: 10 });
  assert.equal(result.total, 3);
  assert.deepEqual(result.items.map((college: any) => college.country).sort(), ['India', 'United Kingdom', 'United States']);
  assert.ok(result.items.every((college: any) => (college.courseDetails || []).every((course: any) => /\bMBA\b|master of business administration/i.test(course.name))));
  // 13,608 is provider-wide. Both query branches read every matching page
  // (2 international rows and 2 Indian rows), so this query is complete.
  assert.equal(result.dataset.complete, true);

  const indiaOnlyFilter = await fetchPortalUniversityResults(profile, { country: 'India', page: 1, pageSize: 10 });
  assert.deepEqual(indiaOnlyFilter.items.map((college: any) => college.name), ['Mumbai Business School']);
});

test('MBA without a course or optional specialisation keeps MBA programmes and drops unrelated Master\'s', async () => {
  mockPortal([
    { id: 1, university: 'Alpha University', country: 'United States', programme: 'MBA', subject: 'Management', level: 'PG' },
    { id: 2, university: 'Alpha University', country: 'United States', programme: 'MSc Management', subject: 'Management', level: 'PG' },
    { id: 3, university: 'Beta University', country: 'United States', programme: 'Master of Business Administration', subject: 'Business', level: 'PG' },
  ]);
  const result = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: 'MBA', course: '' },
    { page: 1, pageSize: 10 },
  );
  assert.equal(result.total, 2);
  assert.deepEqual(result.items.map((college: any) => college.name).sort(), ['Alpha University', 'Beta University']);
  for (const college of result.items) {
    assert.ok((college.courseDetails || []).length > 0);
    assert.ok(college.courseDetails.every((course: any) => /\bMBA\b|master of business administration/i.test(course.name)));
  }
});

test('MBA results return an honest empty page when no MBA exists', async () => {
  mockPortal([
    { id: 1, university: 'Master Only University', country: 'United States', programme: 'MSc Management', subject: 'Management', level: 'PG' },
  ]);
  const result = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'United States', level: 'MBA', course: 'Management' },
    { page: 1, pageSize: 10 },
  );
  assert.equal(result.total, 0);
  assert.equal(result.totalPages, 0);
  assert.deepEqual(result.items, []);
});

test('MBA pagination runs on the filtered MBA result set', async () => {
  const mbaRows: RowSpec[] = Array.from({ length: 13 }, (_, index) => ({
    id: index + 1,
    university: `MBA University ${String.fromCharCode(65 + index)}`,
    country: 'United States',
    programme: 'MBA',
    subject: 'Management',
    level: 'PG',
  }));
  const decoyRows: RowSpec[] = Array.from({ length: 7 }, (_, index) => ({
    id: 100 + index,
    university: `MSc University ${String.fromCharCode(65 + index)}`,
    country: 'United States',
    programme: 'MSc Management',
    subject: 'Management',
    level: 'PG',
  }));
  mockPortal([...mbaRows, ...decoyRows]);
  const profile = { destination: 'Abroad', location: 'United States', level: 'MBA', course: 'Management' };
  const page1 = await fetchPortalUniversityResults(profile, { page: 1, pageSize: 5 });
  assert.equal(page1.total, 13);
  assert.equal(page1.totalPages, 3);
  assert.equal(page1.items.length, 5);
  assert.ok(page1.items.every((college: any) => college.name.startsWith('MBA University')));

  const page3 = await fetchPortalUniversityResults(profile, { page: 3, pageSize: 5 });
  assert.equal(page3.page, 3);
  assert.equal(page3.items.length, 3);
  assert.ok(page3.items.every((college: any) => college.courseDetails[0].name === 'MBA'));
});

test('MBA results reject when the upstream API fails', async () => {
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/auth/token')) return new Response(JSON.stringify({ access_token: 'tok-error', expires_in: 3600 }), { status: 200 });
    if (url.pathname.endsWith('/lookups/countries')) return new Response(JSON.stringify({ items: COUNTRIES.map((name) => ({ name })) }), { status: 200 });
    return new Response(JSON.stringify({ error: 'upstream_down' }), { status: 500 });
  }) as any;
  await assert.rejects(
    () => fetchPortalUniversityResults(
      { destination: 'Abroad', location: 'United States', level: 'MBA', course: 'Management' },
      { page: 1, pageSize: 10 },
    ),
    /MeetUniversity/,
  );
});

test('programme requirements are derived only from API fields and stay null when absent', () => {
  const absent = derivePortalProgrammeRequirements([
    { courseDetails: [{ name: 'MSc CS', ielts: '' }] },
  ]);
  assert.equal(absent.requiresWorkExperienceForMaster, null);
  assert.equal(absent.requiresGmatGre, null);
  assert.equal(absent.requiresEnglishTest, null);

  const present = derivePortalProgrammeRequirements([
    {
      courseDetails: [{
        name: 'MBA',
        ielts: '6.5',
        workExperienceRequirement: 'Minimum 2 years work experience required',
        admissionRequirements: 'GMAT required; minimum 60% in bachelor degree',
      }],
    },
  ]);
  assert.equal(present.requiresWorkExperienceForMaster, true);
  assert.equal(present.requiresGmatGre, true);
  assert.equal(present.requiresEnglishTest, true);

  const notRequired = derivePortalProgrammeRequirements([
    { courseDetails: [{ name: 'MSc CS', entranceExams: 'GRE not required', admissionRequirements: 'No work experience required' }] },
  ]);
  assert.equal(notRequired.requiresGmatGre, false);
  assert.equal(notRequired.requiresWorkExperienceForMaster, false);
});

test('concurrent cold requests for the same catalogue share one provider fetch', async () => {
  const requests = mockPortal(BASE_SPECS);
  const profile = { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' };
  const [first, second] = await Promise.all([
    fetchPortalUniversityResults(profile, { page: 1, pageSize: 10 }),
    fetchPortalUniversityResults(profile, { page: 2, pageSize: 10 }),
  ]);
  assert.equal(first.total, 25);
  assert.equal(second.total, 25);
  assert.equal(second.page, 2);
  assert.equal(
    requests.filter((entry) => entry.includes('/courses') && entry.includes('offset=0')).length,
    1,
  );
});

test('course details are capped after filtering and keep the selected programme first', async () => {
  const specs: RowSpec[] = [
    ...Array.from({ length: 25 }, (_, index) => ({
      id: 3000 + index,
      uniId: 9100,
      university: 'Large Computing University',
      country: 'United Kingdom',
      programme: index === 24 ? 'MSc Data Science' : `MSc Computing Specialism ${String(index + 1).padStart(2, '0')}`,
      subject: 'Computer Science',
      level: 'PG',
    })),
  ];
  mockPortal(specs);
  const result = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' },
    { programme: 'Data Science', page: 1, pageSize: 10 },
  );
  assert.equal(result.total, 1);
  const details = result.items[0].courseDetails;
  assert.equal(details.length, 12);
  assert.match(details[0].name, /Data Science/);
  assert.ok(details.every((course: any) => /Computing|Data Science/.test(course.name)));
});

test('a missing programme level cannot smuggle a B.Tech or unrelated MSc into Master\'s results', async () => {
  mockPortal([
    { id: 1, uniId: 9101, university: 'Mixed Programme University', country: 'Canada', programme: 'B.Tech Computer Science', subject: 'Computer Science', level: '' },
    { id: 2, uniId: 9101, university: 'Mixed Programme University', country: 'Canada', programme: 'MSc Mechanical Engineering', subject: 'Mechanical Engineering', level: 'PG' },
    { id: 3, uniId: 9101, university: 'Mixed Programme University', country: 'Canada', programme: 'MSc Artificial Intelligence', subject: 'Computer Science', level: 'PG' },
  ]);
  const result = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science', specialization: 'AI' },
    { page: 1, pageSize: 10 },
  );
  assert.equal(result.total, 1);
  assert.deepEqual(result.items[0].courseDetails.map((course: any) => course.name), ['MSc Artificial Intelligence']);
  assert.ok(result.items[0].courseDetails.every((course: any) => course.level === "Master's"));
});

test('specialisation ranks the matching programme first before the 12-detail display cap', async () => {
  const specs: RowSpec[] = Array.from({ length: 13 }, (_, index) => ({
    id: 4000 + index,
    uniId: 9200,
    university: 'Large AI University',
    country: 'United Kingdom',
    programme: `MSc Computer Science Specialism ${String(index + 1).padStart(2, '0')}`,
    subject: 'Computer Science',
    level: 'PG',
  }));
  specs.push({
    id: 5000,
    uniId: 9200,
    university: 'Large AI University',
    country: 'United Kingdom',
    programme: 'MSc Artificial Intelligence',
    subject: 'Computer Science',
    level: 'PG',
  });
  mockPortal(specs);
  const result = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science', specialization: 'AI' },
    { page: 1, pageSize: 10 },
  );
  assert.equal(result.total, 1);
  const details = result.items[0].courseDetails;
  assert.equal(details.length, 12);
  assert.equal(details[0].name, 'MSc Artificial Intelligence');
});

test('India MBA keeps MBA courses listed after the first 40 courses of a university', async () => {
  const specs: RowSpec[] = [
    ...Array.from({ length: 60 }, (_, index) => ({
      id: 1000 + index,
      uniId: 9001,
      university: 'Large Indian University',
      country: 'India',
      programme: `MSc Computer Science ${String(index + 1).padStart(2, '0')}`,
      subject: 'Computer Science',
      level: 'PG',
    })),
    { id: 2001, uniId: 9001, university: 'Large Indian University', country: 'India', programme: 'MBA', subject: 'Management', level: 'PG' },
    { id: 2002, uniId: 9001, university: 'Large Indian University', country: 'India', programme: 'Executive MBA', subject: 'Management', level: 'PG' },
  ];
  const requests = mockPortal(specs);
  const result = await fetchPortalUniversityResults(
    { destination: 'India', location: 'Open to suggestions', level: 'MBA', course: 'Management' },
    { page: 1, pageSize: 10 },
  );
  assert.equal(result.total, 1);
  assert.equal(result.items[0].name, 'Large Indian University');
  assert.deepEqual(
    result.items[0].courseDetails.map((course: any) => course.name).sort(),
    ['Executive MBA', 'MBA'],
  );
  assert.ok(requests.some((entry) => entry.includes('university_id=9001')));
});

test('Both results merge India and global rows without duplicates or double counting', async () => {
  mockPortal([
    { id: 1, uniId: 1, university: 'US Business School', country: 'United States', programme: 'MBA', subject: 'Management', level: 'PG' },
    { id: 11, uniId: 9001, university: 'Mumbai Business School', country: 'India', programme: 'MBA', subject: 'Management', level: 'PG' },
  ]);
  const result = await fetchPortalUniversityResults(
    { destination: 'Both', location: 'Open to suggestions', level: 'MBA', course: 'Management' },
    { page: 1, pageSize: 10 },
  );
  assert.equal(result.total, 2);
  assert.equal(new Set(result.items.map((college: any) => college.id)).size, 2);
  assert.equal(result.dataset.fetchedCourses, 2);
});

test('India Management keeps an MBA whose subject category is Medical', async () => {
  mockPortal([
    {
      id: 1,
      uniId: 1402,
      university: 'The Apollo University, Chittoor',
      country: 'India',
      programme: 'Master of Business Administration (MBA) in Hospital and Healthcare Management',
      subject: 'Commerce, Business and Administration',
      level: 'PG',
    },
  ]);
  const result = await fetchPortalUniversityResults(
    { destination: 'India', location: 'Open to suggestions', level: 'MBA', course: 'Management' },
    { page: 1, pageSize: 10 },
  );
  assert.equal(result.total, 1);
  assert.equal(result.items[0].name, 'The Apollo University, Chittoor');
  assert.equal(result.items[0].courseDetails.length, 1);
});

test('long course names that look identical after truncation collapse into one row', async () => {
  const longBase = 'Graduate Certificate in Business and Management, Leading to International Master of Business Administration specialising';
  mockPortal([
    { id: 1, uniId: 7, university: 'Eynesbury College', country: 'Australia', programme: `${longBase} in Finance`, subject: 'Business & Management', level: 'PG' },
    { id: 2, uniId: 7, university: 'Eynesbury College', country: 'Australia', programme: `${longBase} in Marketing`, subject: 'Business & Management', level: 'PG' },
  ]);
  const result = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Australia', level: 'MBA', course: 'Management' },
    { page: 1, pageSize: 10 },
  );
  assert.equal(result.total, 1);
  const names = result.items[0].courseDetails.map((course: any) => course.name);
  assert.equal(names.length, 1);
  assert.equal(names[0].length, 120);
});

test('global discovery ignores preferred countries and reads every provider page', async () => {
  const specs: RowSpec[] = Array.from({ length: 30 }, (_, index) => ({
    id: 5000 + index,
    university: `Global University ${String(index + 1).padStart(2, '0')}`,
    country: ['Canada', 'Germany', 'Australia', 'United Kingdom', 'United States'][index % 5],
    programme: 'MSc Computer Science',
    subject: 'Computer Science',
    fee: 12000,
    currency: 'USD',
  }));
  const requests = mockPortal(specs);
  const profile = {
    destination: 'Abroad',
    location: 'Canada',
    level: "Master's",
    course: 'Computer Science',
  };

  const first = await fetchPortalUniversityResults(profile, {
    globalDiscovery: true,
    page: 1,
    pageSize: 50,
  });

  assert.equal(first.total, 30);
  assert.equal(first.totalPages, 1);
  assert.equal(first.items.length, 30);
  assert.equal(first.dataset.globalDiscovery, true);
  assert.equal(first.dataset.complete, true);
  assert.deepEqual(
    [...new Set(first.items.map((college: any) => college.country))].sort(),
    ['Australia', 'Canada', 'Germany', 'United Kingdom', 'United States'],
  );
  // The preferred country is not the /courses country restriction, but the
  // provider still needs an explicit, complete country list: an omitted
  // country is provider-scoped, not global.
  const courseCountries = requests
    .filter((entry) => entry.includes('/courses') && !entry.includes('university_id'))
    .map((entry) => new URL(`https://provider.test${entry}`).searchParams.get('country') || '');
  assert.ok(courseCountries.length > 0);
  for (const country of courseCountries) {
    const requested = country.split(',').map((value) => value.trim()).filter(Boolean);
    assert.ok(requested.includes('Canada'), 'the preferred country is included');
    for (const supported of ['United States', 'United Kingdom', 'Germany', 'Australia']) {
      assert.ok(requested.includes(supported), `${supported} is included in the global query`);
    }
    assert.ok(!requested.includes('India'), 'Abroad does not request India in the global course query');
  }
});

test('global discovery follows provider pagination instead of stopping at the first page', async () => {
  const specs: RowSpec[] = Array.from({ length: 230 }, (_, index) => ({
    id: 7000 + index,
    university: `Paged University ${String(index + 1).padStart(3, '0')}`,
    country: index % 2 === 0 ? 'Germany' : 'Canada',
    programme: 'MSc Data Science',
    subject: 'Computer Science',
    fee: 12000,
    currency: 'EUR',
  }));
  const requests = mockPortal(specs);
  const result = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' },
    { globalDiscovery: true, page: 1, pageSize: 50 },
  );

  assert.equal(result.total, 230);
  assert.equal(result.totalPages, 5);
  assert.equal(result.items.length, 50);
  assert.equal(result.dataset.fetchedCourses, 230);
  assert.equal(result.dataset.complete, true);
  assert.ok(requests.some((entry) => entry.includes('offset=0')));
  assert.ok(requests.some((entry) => entry.includes('offset=200')));

  const last = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' },
    { globalDiscovery: true, page: 5, pageSize: 50 },
  );
  assert.equal(last.items.length, 30);
});

test('global discovery reports a partial dataset when the provider total exceeds its page cap', async () => {
  // 2,500 matching rows need 13 pages; the discovery cap is ten full pages.
  const specs: RowSpec[] = Array.from({ length: 2500 }, (_, index) => ({
    id: 9000 + index,
    university: `Capped University ${String(index + 1).padStart(4, '0')}`,
    country: index % 2 === 0 ? 'Canada' : 'Germany',
    programme: 'MSc Computer Science',
    subject: 'Computer Science',
    fee: 10000,
    currency: 'USD',
  }));
  mockPortal(specs, { reportedTotal: 2500 });
  const result = await fetchPortalUniversityResults(
    { destination: 'Abroad', location: 'Open to suggestions', level: "Master's", course: 'Computer Science' },
    { globalDiscovery: true, page: 1, pageSize: 50 },
  );

  assert.equal(result.dataset.globalDiscovery, true);
  assert.equal(result.dataset.complete, false);
  assert.equal(result.dataset.upstreamTotal, 2500);
  assert.equal(result.dataset.maxPages, 10);
  assert.equal(result.dataset.fetchedCourses, 2000);
});
