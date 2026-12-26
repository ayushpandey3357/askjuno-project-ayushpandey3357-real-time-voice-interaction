import test from 'node:test';
import assert from 'node:assert/strict';
import { summariseCountryFit } from '../server/portal.js';
import { normalizeAccountState } from '../server/account-state.js';
import {
  COUNTRY_PRIORITY_HELP,
  DEFAULT_COUNTRY_WEIGHTS,
  INFORMATION_UNAVAILABLE,
  buildCountryRecommendations,
  loadCountryFitData,
  normalizePriorities,
  normalizeWeights,
  weightsForPriorities,
} from '../src/lib/countryRecommendation.ts';
import type { CountryFitDataset, StudentProfile } from '../src/types.ts';

function makeDataset(
  country: string,
  opts: {
    minFee?: number;
    currency?: string;
    rank?: number;
    noRanking?: boolean;
    noProgrammes?: boolean;
    scholarshipCount?: number | null;
    error?: string | null;
  } = {},
): CountryFitDataset {
  const fee = opts.minFee ?? 20000;
  const portalName = country === 'USA' ? 'United States' : country === 'UK' ? 'United Kingdom' : country;
  return {
    country,
    portalCountry: portalName,
    supported: true,
    error: opts.error ?? null,
    lookup: { courseCount: 1000, universityCount: 100 },
    universities: opts.noRanking
      ? { total: 100, listedCount: 100, rankedCount: 0, ignoredRankOneCount: 0, topRanked: [] }
      : {
          total: 100,
          listedCount: 100,
          rankedCount: 10,
          ignoredRankOneCount: 2,
          topRanked: [{ name: 'Top University', rank: opts.rank ?? 25, label: `#${opts.rank ?? 25}` }],
        },
    programmes: opts.noProgrammes
      ? {
          offered: false,
          courseCount: 0,
          collegeCount: 0,
          executiveCourseCount: 0,
          standardCourseCount: 0,
          executiveTitles: [],
          examples: [],
          tuitionByCurrency: [],
          ielts: [],
          workExperienceRequirement: null,
        }
      : {
          offered: true,
          courseCount: 12,
          collegeCount: 6,
          executiveCourseCount: 2,
          standardCourseCount: 10,
          executiveTitles: ['Executive Master of Business Administration'],
          examples: [],
          tuitionByCurrency: [
            {
              currency: opts.currency ?? 'USD',
              min: fee,
              max: fee + 10000,
              median: fee,
              count: 5,
            },
          ],
          ielts: ['6.5'],
          workExperienceRequirement: null,
        },
    scholarships: opts.scholarshipCount === undefined || opts.scholarshipCount === null
      ? null
      : { count: opts.scholarshipCount },
  };
}

function makeProfile(overrides: Partial<StudentProfile> = {}): StudentProfile {
  return {
    destination: 'Abroad',
    location: 'Open to suggestions',
    level: 'MBA',
    course: 'Management',
    specialization: 'Finance',
    budget: 5000000,
    budgetCurrency: 'INR',
    totalBudget: '',
    hostelBudget: '',
    needsScholarship: true,
    marks: 75,
    marksUploaded: false,
    extractedMarks: '',
    marksVerified: false,
    accommodation: '',
    examName: '',
    passingYear: '',
    entranceScore: '',
    studentName: '',
    studentEmail: '',
    phone: '',
    services: [],
    academicQualification: "Bachelor's degree",
    profileFitAnswers: {
      qualification: "Bachelor's degree",
      academicScore: '70–80%',
      workExperience: 'No experience / Fresher',
      priorities: 'Affordable education',
      englishProficiency: '',
    },
    ...overrides,
  };
}

test('default weights add to 100 and priority choices change them without breaking the total', () => {
  const sum = (weights: Record<string, number>) =>
    Object.values(weights).reduce((total, value) => total + value, 0);

  assert.deepEqual(DEFAULT_COUNTRY_WEIGHTS, {
    affordability: 30,
    employment: 25,
    postStudyWork: 20,
    scholarship: 15,
    universityQuality: 10,
  });
  assert.equal(sum(normalizeWeights(DEFAULT_COUNTRY_WEIGHTS)), 100);
  assert.equal(COUNTRY_PRIORITY_HELP,
    'Your priorities help us compare countries based on affordability, career opportunities, education quality and long-term prospects.');

  const employment = weightsForPriorities(['Employment opportunities']);
  assert.equal(sum(employment), 100);
  assert.ok(employment.employment > DEFAULT_COUNTRY_WEIGHTS.employment);

  const scholarships = weightsForPriorities(['Scholarships and financial support']);
  assert.equal(sum(scholarships), 100);
  assert.ok(scholarships.scholarship > DEFAULT_COUNTRY_WEIGHTS.scholarship);

  const all = weightsForPriorities([
    'Affordable education',
    'Better university rankings',
    'Employment opportunities',
    'Post-study work opportunities',
    'Scholarships and financial support',
    'International exposure',
    'Immigration opportunities (subject to eligibility)',
  ]);
  assert.equal(sum(all), 100);

  assert.deepEqual(
    normalizePriorities('Affordable education, International exposure'),
    ['Affordable education', 'International exposure'],
  );
  assert.deepEqual(
    normalizePriorities(['Immigration opportunities, subject to eligibility']),
    ['Immigration opportunities (subject to eligibility)'],
  );
});

test('a 35–50 lakh budget gives a transparent tuition check and never fills missing costs', () => {
  const datasets = [makeDataset('USA', { minFee: 20000, currency: 'USD', rank: 25, scholarshipCount: null })];
  const fx = { available: true, base: 'INR' as const, rates: { INR: 1, USD: 84, GBP: 105, EUR: 92, CAD: 61 }, source: 'open.er-api.com', provider: null, updatedAt: null, error: null };
  const recs = buildCountryRecommendations(makeProfile({ budget: 5000000 }), ['Affordable education'], datasets, fx);
  const usa = recs.find((r) => r.country === 'USA');
  assert.ok(usa);
  // USD 20,000 × live rate 84 = ₹16.8 lakh, within a ₹50 lakh budget cap.
  assert.equal(usa.withinBudget, true);
  assert.ok(usa.lowestTuitionINR !== null && usa.lowestTuitionINR === 20000 * 84);
  assert.equal(usa.livingExpenses, INFORMATION_UNAVAILABLE);
  assert.equal(usa.totalAnnualCost, INFORMATION_UNAVAILABLE);
  assert.equal(usa.budgetStatus, 'insufficient_cost_information');
  assert.equal(usa.budgetStatusLabel, 'Insufficient cost information');
  assert.match(usa.fundingGap, /No gap on tuition alone/i);
  assert.ok(usa.explanation.some((line) => /matches your affordability priority/i.test(line)));
  assert.equal(usa.scholarships.available, false);
  assert.match(usa.scholarships.summary, /Information currently unavailable/i);
  assert.equal(usa.employment.summary.startsWith(INFORMATION_UNAVAILABLE), true);
  assert.equal(usa.postStudyWork.summary.startsWith(INFORMATION_UNAVAILABLE), true);
  assert.equal(usa.workExperience.requirement, INFORMATION_UNAVAILABLE);
});

test('a 15–20 lakh budget shows the tuition gap instead of calling the country affordable', () => {
  const datasets = [makeDataset('UK', { minFee: 25000, currency: 'GBP', rank: 30 })];
  const fx = { available: true, base: 'INR' as const, rates: { INR: 1, USD: 84, GBP: 105, EUR: 92, CAD: 61 }, source: 'open.er-api.com', provider: null, updatedAt: null, error: null };
  const recs = buildCountryRecommendations(makeProfile({ budget: 2000000 }), ['Affordable education'], datasets, fx);
  const uk = recs.find((r) => r.country === 'UK');
  assert.ok(uk);
  // GBP 25,000 × 105 = ₹26.25 lakh, above a ₹20 lakh budget cap.
  assert.equal(uk.withinBudget, false);
  assert.match(uk.fundingGap, /Tuition-only gap/i);
  assert.ok(uk.warnings.some((warning) => /above your/i.test(warning)));
  assert.ok(uk.explanation.some((line) => /does not match your affordability priority/i.test(line)));
});

test('changing priorities changes the ranking dynamically', () => {
  const datasets = [
    makeDataset('Germany', { minFee: 5000, currency: 'EUR', rank: 300 }),
    makeDataset('USA', { minFee: 30000, currency: 'USD', rank: 5 }),
  ];
  const profile = makeProfile({ budget: 3000000 });

  const fx = { available: true, base: 'INR' as const, rates: { INR: 1, USD: 84, GBP: 105, EUR: 92, CAD: 61 }, source: 'open.er-api.com', provider: null, updatedAt: null, error: null };
  const affordable = buildCountryRecommendations(profile, ['Affordable education'], datasets, fx);
  assert.equal(affordable[0].country, 'Germany');

  const ranked = buildCountryRecommendations(profile, ['Better university rankings'], datasets, fx);
  assert.equal(ranked[0].country, 'USA');
  assert.ok(ranked[0].fitScore !== null && affordable[0].fitScore !== null);
  assert.notDeepEqual(
    affordable.slice(0, 2).map((r) => r.country),
    ranked.slice(0, 2).map((r) => r.country),
  );
});

test('fresher and experienced MBA profiles get different work-experience guidance', () => {
  const datasets = [makeDataset('Canada', { minFee: 40000, currency: 'CAD', rank: 20 })];
  const fresher = buildCountryRecommendations(makeProfile(), ['Affordable education'], datasets)[0];
  assert.ok(fresher.warnings.some((warning) => /no work experience/i.test(warning)));
  assert.match(fresher.workExperience.note, /fresh graduates/i);

  const experiencedProfile = makeProfile({
    profileFitAnswers: {
      qualification: "Bachelor's degree",
      academicScore: '70–80%',
      workExperience: '3–5 years',
      priorities: 'Affordable education',
      englishProficiency: '',
    },
  });
  const experienced = buildCountryRecommendations(experiencedProfile, ['Affordable education'], datasets)[0];
  assert.equal(experienced.warnings.some((warning) => /no work experience/i.test(warning)), false);
  assert.match(experienced.workExperience.note, /3–5 years/);
});

test('missing country information is labelled unavailable and weights re-normalise over scored factors', () => {
  const fx = { available: true, base: 'INR' as const, rates: { INR: 1, USD: 84, GBP: 105, EUR: 92, CAD: 61 }, source: 'open.er-api.com', provider: null, updatedAt: null, error: null };
  const missing = makeDataset('Germany', { error: 'Information currently unavailable.' });
  const partial = makeDataset('Ireland', { minFee: 10000, currency: 'EUR', noRanking: true, scholarshipCount: 4 });
  const recs = buildCountryRecommendations(makeProfile(), ['Affordable education'], [missing, partial], fx);

  const germany = recs.find((r) => r.country === 'Germany');
  assert.ok(germany);
  assert.equal(germany.fitScore, null);
  assert.equal(germany.fitLabel, INFORMATION_UNAVAILABLE);
  assert.equal(germany.tuitionSummary, INFORMATION_UNAVAILABLE);
  assert.equal(germany.livingExpenses, INFORMATION_UNAVAILABLE);
  assert.ok(germany.factors.every((factor) => factor.available === false));

  const ireland = recs.find((r) => r.country === 'Ireland');
  assert.ok(ireland);
  assert.ok(ireland.fitScore !== null);
  const used = ireland.factors.filter((factor) => factor.effectiveWeight != null);
  assert.deepEqual(used.map((factor) => factor.key).sort(), ['affordability', 'scholarship']);
  const effectiveTotal = used.reduce((sum, factor) => sum + (factor.effectiveWeight ?? 0), 0);
  assert.ok(Math.abs(effectiveTotal - 100) <= 0.2);
  assert.match(ireland.scholarships.summary, /not guaranteed/i);
});

test('a country with no MBA-titled programme is not scored and says so', () => {
  const datasets = [makeDataset('New Zealand', { noProgrammes: true, rank: 40 })];
  const rec = buildCountryRecommendations(makeProfile(), ['Affordable education'], datasets)
    .find((r) => r.country === 'New Zealand');
  assert.ok(rec);
  assert.equal(rec.fitScore, null);
  assert.equal(rec.mba.offered, false);
  assert.match(rec.mba.summary, /No MBA-titled programme/i);
  assert.ok(rec.warnings.some((warning) => /No MBA-titled programme/i.test(warning)));
});

test('fees in a currency without an INR rate are excluded from the budget check', () => {
  const fx = { available: true, base: 'INR' as const, rates: { INR: 1, USD: 84, GBP: 105, EUR: 92, CAD: 61 }, source: 'open.er-api.com', provider: null, updatedAt: null, error: null };
  const datasets = [makeDataset('New Zealand', { minFee: 30000, currency: 'NZD', rank: 40 })];
  const rec = buildCountryRecommendations(makeProfile(), ['Affordable education'], datasets, fx)
    .find((r) => r.country === 'New Zealand');
  assert.ok(rec);
  assert.equal(rec.withinBudget, null);
  assert.equal(rec.factors.find((f) => f.key === 'affordability')?.available, false);
  assert.match(rec.factors.find((f) => f.key === 'affordability')?.detail ?? '', /INR conversion rate/i);
});

test('the country data loader keeps valid rows and reports provider failure', async () => {
  const originalFetch = globalThis.fetch;
  const originalStorage = (globalThis as { localStorage?: unknown }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
  try {
    globalThis.fetch = (async () => new Response(JSON.stringify({
      success: true,
      available: true,
      countries: [makeDataset('USA'), { country: 'Not a target' }, null],
    }), { status: 200 })) as typeof fetch;
    const ok = await loadCountryFitData(makeProfile());
    assert.equal(ok.available, true);
    assert.deepEqual(ok.countries.map((row) => row.country), ['USA']);

    globalThis.fetch = (async () => new Response(JSON.stringify({
      success: true,
      available: false,
      countries: [],
      error: 'Information currently unavailable.',
    }), { status: 200 })) as typeof fetch;
    const failed = await loadCountryFitData(makeProfile());
    assert.equal(failed.available, false);
    assert.match(failed.error, /Information currently unavailable/i);
    assert.deepEqual(failed.countries, []);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = originalStorage;
  }
});

test('server summariser keeps only same-country rows, valid currencies and usable rankings', () => {
  const summary = summariseCountryFit({
    country: 'UK',
    portalCountry: 'United Kingdom',
    supported: true,
    lookup: { course_count: 500, university_count: 20 },
    scholarshipCount: 3,
    level: 'MBA',
    course: 'Management',
    colleges: [
      {
        name: 'UK Business School',
        country: 'United Kingdom',
        courses: ['Management'],
        courseDetails: [
          { name: 'MBA', level: "Master's", subject: 'Management', fee: 30000, currency: 'GBP', duration: '12 Months', ielts: '6.5' },
          { name: 'Executive Master of Business Administration', level: "Master's", subject: 'Management', fee: 40000, currency: 'MBA', duration: '18 Months' },
          { name: 'MSc Finance', level: "Master's", subject: 'Finance', fee: 25000, currency: 'GBP' },
        ],
      },
      {
        name: 'Other Country School',
        country: 'Canada',
        courses: ['Management'],
        courseDetails: [{ name: 'MBA', level: "Master's", subject: 'Management', fee: 10000, currency: 'CAD' }],
      },
    ],
    universities: [
      { name: 'Placeholder University', ranking: '1' },
      { name: 'Real Ranked University', ranking: '#12 QS' },
      { name: 'No Rank University', ranking: null },
    ],
    universityTotal: 3,
  });

  assert.equal(summary.programmes.courseCount, 2);
  assert.equal(summary.programmes.executiveCourseCount, 1);
  assert.equal(summary.programmes.workExperienceRequirement, null);
  assert.deepEqual(summary.programmes.tuitionByCurrency, [
    { currency: 'GBP', min: 30000, max: 30000, median: 30000, count: 1 },
  ]);
  assert.equal(summary.universities.rankedCount, 1);
  assert.equal(summary.universities.ignoredRankOneCount, 1);
  assert.deepEqual(summary.universities.topRanked.map((item) => item.rank), [12]);
  assert.deepEqual(summary.scholarships, { count: 3 });
  assert.equal(summary.error, null);
});

test('account snapshots keep sanitized country priorities', () => {
  const state = normalizeAccountState({
    profile: {
      countryPriorities: ['Affordable education', 7, 'Employment opportunities'],
    },
  });
  assert.deepEqual(state.profile.countryPriorities, ['Affordable education', 'Employment opportunities']);
});
