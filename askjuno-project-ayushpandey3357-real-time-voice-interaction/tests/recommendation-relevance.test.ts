import test from 'node:test';
import assert from 'node:assert/strict';

const ORIGINAL_LOCAL_STORAGE = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
});

const {
  buildUniversityCard,
} = await import('../src/lib/counsellingResults.ts');
const {
  courseLevelStatus,
  courseMatchesField,
  courseMatchesLevel,
  courseMatchesSpecialization,
} = await import('../src/lib/recommender.ts');
const {
  clearUniversityDiscoveryCache,
  loadUniversityDiscovery,
  UNIVERSITY_DISCOVERY_PAGE_SIZE,
} = await import('../src/lib/universityDiscovery.ts');

const PROFILE = {
  destination: 'Abroad',
  location: 'Open to suggestions',
  level: "Master's" as const,
  course: 'Computer Science',
  specialization: 'AI',
  preferredCountries: ['Canada'],
};

function college(overrides: Record<string, any> = {}) {
  return {
    id: 'portal-relevance',
    name: 'Relevance University',
    city: 'Toronto',
    state: 'Ontario',
    country: 'Canada',
    region: '',
    type: 'Computer Science',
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
    ...overrides,
  };
}

test.after(() => {
  if (ORIGINAL_LOCAL_STORAGE) Object.defineProperty(globalThis, 'localStorage', ORIGINAL_LOCAL_STORAGE);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

test('a missing level is unknown, not silently treated as a Master\'s programme', () => {
  const btechWithoutLevel = { name: 'B.Tech Computer Science', level: '' };
  const mscWithoutLevel = { name: 'MSc Computer Science', level: '' };
  const ambiguous = { name: 'Computer Science', level: '' };

  assert.equal(courseLevelStatus(btechWithoutLevel as any, "Master's"), 'mismatch');
  assert.equal(courseMatchesLevel(btechWithoutLevel as any, "Master's"), false);
  assert.equal(courseLevelStatus(mscWithoutLevel as any, "Master's"), 'match');
  assert.equal(courseMatchesLevel(mscWithoutLevel as any, "Master's"), true);
  assert.equal(courseLevelStatus(ambiguous as any, "Master's"), 'unknown');
  assert.equal(courseMatchesLevel(ambiguous as any, "Master's"), false);
});

test('AI specialisation is matched by token and alias instead of the old length filter', () => {
  assert.equal(courseMatchesSpecialization({ name: 'MSc AI', subject: 'Computer Science' } as any, PROFILE), true);
  assert.equal(courseMatchesSpecialization({ name: 'MSc Artificial Intelligence', subject: 'Computer Science' } as any, PROFILE), true);
  assert.equal(courseMatchesSpecialization({ name: 'MSc Machine Learning', subject: 'Computer Science' } as any, PROFILE), true);
  assert.equal(courseMatchesSpecialization({ name: 'MSc Retail Management', subject: 'Management' } as any, PROFILE), false);
});

test('field matching rejects unrelated postgraduate programmes', () => {
  assert.equal(courseMatchesField({ name: 'MSc Computer Science', subject: 'Computer Science' } as any, PROFILE), true);
  assert.equal(courseMatchesField({ name: 'MSc Artificial Intelligence', subject: 'Computer Science' } as any, PROFILE), true);
  assert.equal(courseMatchesField({ name: 'MSc Mechanical Engineering', subject: 'Mechanical Engineering' } as any, PROFILE), false);
});

test('a card never presents an unrelated postgraduate programme as the matching one', () => {
  const card = buildUniversityCard(college({
    courseDetails: [
      { name: 'B.Tech Computer Science', level: '', fee: 15000, currency: 'CAD' },
      { name: 'MSc Mechanical Engineering', level: "Master's", fee: 18000, currency: 'CAD' },
    ],
  }), PROFILE as any, { CAD: 61 });

  assert.deepEqual(card.courses, [], 'no unrelated programme is shown');
  assert.equal(card.eligibilityStatus, 'not_eligible');
  assert.ok(!card.match.reasons.some((reason) => /B\.Tech/.test(reason)), 'the previous B.Tech is not cited as a match');
  assert.ok(card.match.reasons.some((reason) => /No Computer Science Master's programme matching/i.test(reason)));
  assert.ok(card.score < 48, 'the unrelated programme does not earn the course-match points');
});

test('the card places the exact AI specialisation first and cites the displayed programme', () => {
  const card = buildUniversityCard(college({
    courseDetails: [
      { name: 'MSc Computer Science', level: "Master's", fee: 22000, currency: 'CAD' },
      { name: 'MSc Artificial Intelligence', level: "Master's", fee: 21000, currency: 'CAD' },
    ],
  }), PROFILE as any, { CAD: 61 });

  assert.equal(card.courses[0].name, 'MSc Artificial Intelligence');
  assert.match(card.match.reasons[0], /Listed specialisation match: MSc Artificial Intelligence/i);
  assert.ok(card.score >= 56);
});

test('discovery sends the specialisation and the 200-row page size', async () => {
  const urls: URL[] = [];
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input), 'https://askjuno.test');
    urls.push(url);
    return new Response(JSON.stringify({
      success: true,
      enabled: true,
      available: true,
      source: 'MeetUniversity',
      items: [{ id: 'portal-1', name: 'University 1', country: 'Canada', courseDetails: [] }],
      total: 1,
      page: 1,
      pageSize: UNIVERSITY_DISCOVERY_PAGE_SIZE,
      totalPages: 1,
      dataset: { source: 'MeetUniversity', complete: true, upstreamTotal: 1, fetchedCourses: 1 },
    }), { status: 200 });
  }) as any;
  clearUniversityDiscoveryCache();

  await loadUniversityDiscovery(PROFILE as any);
  assert.equal(urls.length, 1);
  assert.equal(urls[0].searchParams.get('specialization'), 'AI');
  assert.equal(urls[0].searchParams.get('pageSize'), '200');
  assert.equal(UNIVERSITY_DISCOVERY_PAGE_SIZE, 200);
});

test('the first discovery page is emitted before later pages finish', async () => {
  let releasePageTwo: (() => void) | null = null;
  const pageTwo = new Promise<void>((resolve) => { releasePageTwo = resolve; });
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input), 'https://askjuno.test');
    const page = Number(url.searchParams.get('page')) || 1;
    if (page === 2) await pageTwo;
    return new Response(JSON.stringify({
      success: true,
      enabled: true,
      available: true,
      source: 'MeetUniversity',
      items: [{
        id: `portal-${page}`,
        name: `University ${page}`,
        country: 'Canada',
        courseDetails: [],
      }],
      total: 2,
      page,
      pageSize: UNIVERSITY_DISCOVERY_PAGE_SIZE,
      totalPages: 2,
      dataset: { source: 'MeetUniversity', complete: true, upstreamTotal: 2, fetchedCourses: 2 },
    }), { status: 200 });
  }) as any;
  clearUniversityDiscoveryCache();

  let firstProgressItems = 0;
  const loading = loadUniversityDiscovery(PROFILE as any, {
    onProgress: (result) => {
      assert.equal(result.items.length > 0, true);
      if (firstProgressItems === 0) firstProgressItems = result.items.length;
    },
  });
  // Let page 1 complete; page 2 is deliberately still blocked.
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(firstProgressItems, 1, 'the caller receives page 1 before the full walk finishes');
  releasePageTwo?.();
  const result = await loading;
  assert.equal(result.items.length, 2);
  assert.equal(result.pagesLoaded, 2);
});
