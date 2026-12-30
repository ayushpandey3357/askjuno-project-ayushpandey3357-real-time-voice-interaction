import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NOT_LISTED,
  bestMatchesHeading,
  buildUniversityCard,
  buildUniversityCards,
  matchCatalogueScholarship,
  rankUniversityRecommendations,
  parseScholarshipDeadline,
  rankCatalogueScholarships,
} from '../src/lib/counsellingResults.ts';
import type { College, Scholarship, StudentProfile } from '../src/types.ts';

const PROFILE: StudentProfile = {
  destination: 'Abroad',
  location: 'Canada',
  preferredCountries: ['Canada'],
  level: "Master's",
  course: 'Computer Science',
  specialization: 'Artificial Intelligence',
  budget: 2000000,
  budgetCurrency: 'INR',
  totalBudget: 4000000,
  hostelBudget: '',
  needsScholarship: true,
  marks: 78,
  marksUploaded: true,
  extractedMarks: 78,
  marksVerified: true,
  accommodation: 'College hostel',
  examName: '',
  passingYear: '2025',
  entranceScore: '',
  studentName: 'Asha Rao',
  studentEmail: '',
  phone: '',
  services: ['scholarship'],
  servicesCompleted: true,
  preferredIntake: 'Next academic year',
  profileFitAnswers: {
    qualification: "Bachelor's",
    academicScore: '78%',
    workExperience: '',
    priorities: 'Affordable education',
    englishProficiency: 'IELTS — 7.0',
  },
};

function university(overrides: Partial<College> = {}): College {
  return {
    id: 'portal-1',
    name: 'Maple Institute of Technology',
    city: 'Toronto',
    state: 'Ontario',
    country: 'Canada',
    region: 'North America',
    type: 'Engineering',
    levels: ["Master's"],
    courses: ['Computer Science'],
    annualFees: 30000,
    currency: 'CAD',
    cutoff: {},
    admission: 'See official website',
    hostel: 'See official website',
    attendance: 'See official website',
    placements: 'See official website',
    campusLife: 'See official website',
    facilities: [],
    accreditation: 'See official website',
    courseDetails: [
      {
        name: 'MSc Computer Science',
        level: "Master's",
        duration: '2 years',
        fee: 30000,
        currency: 'CAD',
      },
      {
        name: 'MBA',
        level: 'MBA',
        duration: '2 years',
        fee: 45000,
        currency: 'CAD',
      },
    ],
    verified: true,
    source: 'MeetUniversity',
    sourceUrl: '',
    lastUpdated: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function scholarship(overrides: Partial<Scholarship> = {}): Scholarship {
  return {
    id: 'sch-1',
    name: 'Merit Scholarship for Postgraduate Study',
    provider: 'Scholarship Engine',
    amount: 'INR 75,000',
    eligibility: 'Open to meritorious students pursuing a master’s degree in computer science in India.',
    deadline: '31 Jan 2027',
    link: 'https://scholarships.example.org/merit',
    forAbroad: false,
    verified: true,
    ...overrides,
  };
}

test('university cards expose the required live fields without inventing missing data', () => {
  const card = buildUniversityCard(university(), PROFILE, { CAD: 61, INR: 1 });

  assert.equal(card.name, 'Maple Institute of Technology');
  assert.equal(card.location, 'Toronto, Ontario, Canada');
  assert.equal(card.courses.length, 1, 'only relevant courses for the level and field are listed');
  assert.equal(card.courses[0].name, 'MSc Computer Science');
  assert.equal(card.tuition.listed, 'CAD 30,000 / year');
  assert.equal(card.tuition.inr, '≈ ₹18,30,000 / year');
  assert.ok(card.match.label.includes('%') || card.match.label.includes('/100'));
  assert.ok(card.match.eligibility.length > 0);
  assert.ok(card.match.budget.length > 0);
  assert.ok(Array.isArray(card.match.reasons));
});

test('university cards mark missing tuition as not available', () => {
  const card = buildUniversityCard(
    university({ annualFees: 0, currency: '', courseDetails: [] }),
    PROFILE,
    null,
  );
  assert.equal(card.tuition.listed, NOT_LISTED);
  assert.equal(card.tuition.inr, '');
  assert.deepEqual(card.courses, []);
});

test('scholarship matching prefers destination, level, field and deadline evidence', () => {
  const now = new Date('2026-12-28T00:00:00.000Z');
  const indiaProfile: StudentProfile = { ...PROFILE, destination: 'India', location: 'Open to suggestions' };
  const strong = matchCatalogueScholarship(scholarship(), indiaProfile, now);
  assert.equal(strong.tier, 'strong');
  assert.equal(strong.tierLabel, 'Strong fit');
  assert.equal(strong.deadlineState, 'closing_soon');
  assert.ok(strong.reasons.some((reason) => /master/i.test(reason)));
  assert.ok(strong.reasons.some((reason) => /computer science/i.test(reason)));
  assert.ok(strong.reasons.some((reason) => /deadline/i.test(reason)));
});

test('expired deadlines and vague eligibility stay explicit', () => {
  const now = new Date('2026-12-28T00:00:00.000Z');
  const expired = matchCatalogueScholarship(
    scholarship({ deadline: '01 Jan 2020', eligibility: 'Merit based award for students.' }),
    { ...PROFILE, destination: 'India' },
    now,
  );
  assert.equal(expired.deadlineState, 'expired');
  assert.ok(expired.reasons.some((reason) => /passed/i.test(reason)));
  assert.equal(expired.tier, 'unclear');
});

test('the catalogue ranking filters destination, level and placeholder records', () => {
  const now = new Date('2026-12-28T00:00:00.000Z');
  const list: Scholarship[] = [
    scholarship({ id: 'in-1', name: 'India Merit Award' }),
    scholarship({
      id: 'abroad-1',
      name: 'Abroad Award',
      eligibility: 'Open to international students pursuing a master’s degree.',
      forAbroad: true,
    }),
    scholarship({
      id: 'undergrad',
      name: 'Undergraduate Only',
      eligibility: 'Only bachelor’s degree students are eligible.',
    }),
    scholarship({
      id: 'placeholder',
      name: 'Destination university scholarship',
      link: 'https://example.com/apply',
    }),
  ];

  const ranked = rankCatalogueScholarships(list, { ...PROFILE, destination: 'India' }, now);
  assert.deepEqual(ranked.map((item) => item.scholarship.id), ['in-1']);

  const abroad = rankCatalogueScholarships(list, PROFILE, now);
  assert.deepEqual(abroad.map((item) => item.scholarship.id), ['abroad-1']);
});

test('deadlines are parsed conservatively', () => {
  const now = new Date('2026-12-28T00:00:00.000Z');
  assert.equal(parseScholarshipDeadline('31 Jan 2027', now).state, 'closing_soon');
  assert.equal(parseScholarshipDeadline('31 Mar 2027', now).state, 'upcoming');
  assert.equal(parseScholarshipDeadline('01 Jan 2020', now).state, 'expired');
  assert.equal(parseScholarshipDeadline('Rolling admissions', now).state, 'unknown');
  assert.equal(parseScholarshipDeadline('', now).state, 'unknown');
  assert.equal(parseScholarshipDeadline('See official page', now).state, 'unknown');
  assert.equal(parseScholarshipDeadline('Applications are closed', now).state, 'closed');
  assert.equal(parseScholarshipDeadline('No longer accepting applications', now).state, 'closed');
});

test('a missing official link is flagged instead of linked', () => {
  const match = matchCatalogueScholarship(
    scholarship({ link: '' }),
    { ...PROFILE, destination: 'India' },
    new Date('2026-12-28T00:00:00.000Z'),
  );
  assert.ok(match.reasons.some((reason) => /official application link/i.test(reason)));
});

test('global university ranking returns three disjoint best, preferred and global sections', () => {
  const countries = ['Canada', 'Germany', 'Australia', 'United Kingdom'];
  const colleges = Array.from({ length: 16 }, (_, index) => university({
    id: `portal-${index + 1}`,
    name: `University ${String(index + 1).padStart(2, '0')}`,
    country: countries[index % countries.length],
    annualFees: 20000 + index * 500,
    courseDetails: [{
      name: 'MSc Computer Science',
      level: "Master's" as const,
      duration: '2 years',
      fee: 20000 + index * 500,
      currency: 'CAD',
    }],
  }));
  const profile: StudentProfile = {
    ...PROFILE,
    location: '',
    preferredCountries: ['Canada', 'Germany', 'Australia', 'United Kingdom'],
  };
  const cards = buildUniversityCards(colleges, profile, { CAD: 61, INR: 1 }, []);
  const sections = rankUniversityRecommendations(cards, profile);

  assert.equal(sections.ranked.length, 16);
  assert.equal(sections.preferredCountries.length, 4);
  assert.equal(sections.countries.length, 4);
  assert.ok(sections.bestMatches.length <= 8);
  const ids = [
    ...sections.bestMatches.map((card) => card.college.id),
    ...sections.preferred.map((card) => card.college.id),
    ...sections.global.map((card) => card.college.id),
  ];
  assert.equal(new Set(ids).size, ids.length, 'no university is duplicated across sections');
  assert.equal(ids.length, 16, 'every loaded university appears in exactly one section');
  assert.ok(sections.preferred.every((card) => card.countryPreferred));
  assert.ok(sections.global.every((card) => !card.countryPreferred));
});

test('university-ranking priority keeps preferred countries separate and preserves rank order', () => {
  const colleges = [
    university({ id: 'portal-1', name: 'Rank Forty Canada', country: 'Canada', ranking: '#40', annualFees: 10000 }),
    university({ id: 'portal-2', name: 'Unranked Canada', country: 'Canada', ranking: undefined, annualFees: 9000 }),
    university({ id: 'portal-3', name: 'Rank Three Canada', country: 'Canada', ranking: '#3', annualFees: 60000 }),
    university({ id: 'portal-4', name: 'Rank One Australia', country: 'Australia', ranking: '#1', annualFees: 30000 }),
    university({ id: 'portal-5', name: 'Rank Two New Zealand', country: 'New Zealand', ranking: '#2', annualFees: 5000 }),
  ];
  const profile: StudentProfile = {
    ...PROFILE,
    location: 'Canada',
    preferredCountries: ['Canada'],
    countryPriorities: ['Better university rankings'],
    profileFitAnswers: { ...PROFILE.profileFitAnswers!, priorities: 'Better university rankings' },
  };
  const cards = buildUniversityCards(colleges, profile, { CAD: 61, INR: 1 }, []);
  const sections = rankUniversityRecommendations(cards, profile);

  assert.equal(sections.rankingPriority, true);
  assert.deepEqual(
    sections.ranked.map((card) => card.college.id),
    ['portal-4', 'portal-5', 'portal-3', 'portal-1', 'portal-2'],
    'ranked records come first in ascending rank; unranked records keep relevance order at the end',
  );
  assert.deepEqual(
    [...sections.bestMatches, ...sections.preferred].map((card) => card.college.id),
    ['portal-3', 'portal-1', 'portal-2'],
    'preferred-country results keep the ranking order across the shortlist sections',
  );
  assert.ok(
    [...sections.bestMatches, ...sections.preferred].every((card) => card.college.country === 'Canada'),
    'the preferred-country shortlist contains only the selected country',
  );
  assert.deepEqual(
    sections.global.map((card) => card.college.id),
    ['portal-4', 'portal-5'],
    'worldwide records stay in the global list in ranking order',
  );
});

test('a UAE preference shows only UAE universities in the shortlist', () => {
  const colleges = [
    university({ id: 'portal-uae-1', name: 'Abu Dhabi University', country: 'United Arab Emirates' }),
    university({ id: 'portal-nz-1', name: 'Auckland University of Technology', country: 'New Zealand' }),
    university({ id: 'portal-au-1', name: 'University of Melbourne', country: 'Australia' }),
    university({ id: 'portal-uae-2', name: 'BITS Pilani, Dubai', country: 'United Arab Emirates' }),
  ];
  const profile: StudentProfile = {
    ...PROFILE,
    location: 'United Arab Emirates',
    preferredCountries: ['United Arab Emirates'],
  };
  const cards = buildUniversityCards(colleges, profile, { CAD: 61, INR: 1 }, []);
  const sections = rankUniversityRecommendations(cards, profile);
  const shortlist = [...sections.bestMatches, ...sections.preferred];

  assert.deepEqual(sections.preferredCountries, ['uae']);
  assert.ok(shortlist.length > 0);
  assert.ok(shortlist.every((card) => card.college.country === 'United Arab Emirates'));
  assert.deepEqual(
    sections.global.map((card) => card.college.country).sort(),
    ['Australia', 'New Zealand'],
    'New Zealand and Australia are kept in the separately labelled global list',
  );
  assert.equal(
    new Set([...shortlist, ...sections.global].map((card) => card.college.id)).size,
    colleges.length,
    'every loaded university still appears exactly once',
  );
});

test('the country filter is dynamic for Australia and New Zealand', () => {
  const colleges = [
    university({ id: 'portal-uae-1', name: 'Abu Dhabi University', country: 'United Arab Emirates' }),
    university({ id: 'portal-nz-1', name: 'Auckland University of Technology', country: 'New Zealand' }),
    university({ id: 'portal-au-1', name: 'University of Melbourne', country: 'Australia' }),
  ];
  for (const country of ['Australia', 'New Zealand']) {
    const profile: StudentProfile = { ...PROFILE, location: country, preferredCountries: [country] };
    const sections = rankUniversityRecommendations(
      buildUniversityCards(colleges, profile, { CAD: 61, INR: 1 }, []),
      profile,
    );
    const shortlist = [...sections.bestMatches, ...sections.preferred];
    assert.ok(shortlist.length > 0, `${country} should have a shortlist card`);
    assert.ok(shortlist.every((card) => card.college.country === country));
    assert.ok(sections.global.every((card) => card.college.country !== country));
  }
});

test('multiple selected countries are all included and no other country leaks in', () => {
  const colleges = [
    university({ id: 'portal-uae-1', name: 'Abu Dhabi University', country: 'United Arab Emirates' }),
    university({ id: 'portal-nz-1', name: 'Auckland University of Technology', country: 'New Zealand' }),
    university({ id: 'portal-au-1', name: 'University of Melbourne', country: 'Australia' }),
  ];
  const profile: StudentProfile = {
    ...PROFILE,
    location: 'United Arab Emirates, Australia',
    preferredCountries: ['United Arab Emirates', 'Australia'],
  };
  const sections = rankUniversityRecommendations(
    buildUniversityCards(colleges, profile, { CAD: 61, INR: 1 }, []),
    profile,
  );
  const shortlistCountries = [...new Set(
    [...sections.bestMatches, ...sections.preferred].map((card) => card.college.country),
  )].sort();
  assert.deepEqual(shortlistCountries, ['Australia', 'United Arab Emirates']);
  assert.deepEqual(sections.global.map((card) => card.college.country), ['New Zealand']);
});

test('a selected country with no match shows an empty shortlist, not unrelated countries', () => {
  const colleges = [
    university({ id: 'portal-nz-1', name: 'Auckland University of Technology', country: 'New Zealand' }),
    university({ id: 'portal-au-1', name: 'University of Melbourne', country: 'Australia' }),
  ];
  const profile: StudentProfile = {
    ...PROFILE,
    location: 'United Arab Emirates',
    preferredCountries: ['United Arab Emirates'],
  };
  const sections = rankUniversityRecommendations(
    buildUniversityCards(colleges, profile, { CAD: 61, INR: 1 }, []),
    profile,
  );

  assert.equal(sections.bestMatches.length, 0, 'no unrelated university may fill the shortlist');
  assert.equal(sections.preferred.length, 0);
  assert.deepEqual(
    sections.global.map((card) => card.college.country).sort(),
    ['Australia', 'New Zealand'],
    'the worldwide options stay in their own section',
  );
});

test('changing the selected country discards the previous shortlist', () => {
  const colleges = [
    university({ id: 'portal-uae-1', name: 'Abu Dhabi University', country: 'United Arab Emirates' }),
    university({ id: 'portal-nz-1', name: 'Auckland University of Technology', country: 'New Zealand' }),
    university({ id: 'portal-au-1', name: 'University of Melbourne', country: 'Australia' }),
  ];
  const oldProfile: StudentProfile = {
    ...PROFILE,
    location: 'New Zealand, Australia',
    preferredCountries: ['New Zealand', 'Australia'],
  };
  const oldSections = rankUniversityRecommendations(
    buildUniversityCards(colleges, oldProfile, { CAD: 61, INR: 1 }, []),
    oldProfile,
  );
  assert.ok(oldSections.bestMatches.every((card) => card.college.country !== 'United Arab Emirates'));

  const newProfile: StudentProfile = {
    ...PROFILE,
    location: 'United Arab Emirates',
    // A stale array from an earlier plan must not override the visible answer.
    preferredCountries: ['New Zealand', 'Australia'],
  };
  const cards = buildUniversityCards(colleges, newProfile, { CAD: 61, INR: 1 }, []);
  const sections = rankUniversityRecommendations(cards, newProfile);
  const shortlist = [...sections.bestMatches, ...sections.preferred];

  assert.deepEqual(sections.preferredCountries, ['uae']);
  assert.ok(shortlist.length > 0);
  assert.ok(shortlist.every((card) => card.college.country === 'United Arab Emirates'));
  assert.ok(sections.global.every((card) => card.college.country !== 'United Arab Emirates'));
});

test('UAE aliases resolve to the same country before filtering', () => {
  const college = university({ id: 'portal-uae-1', name: 'Abu Dhabi University', country: 'United Arab Emirates' });
  const other = university({ id: 'portal-nz-1', name: 'Auckland University of Technology', country: 'New Zealand' });
  for (const alias of ['UAE', 'uae', 'United Arab Emirates', 'united-arab-emirates']) {
    const profile: StudentProfile = { ...PROFILE, location: alias, preferredCountries: [alias] };
    const sections = rankUniversityRecommendations(
      buildUniversityCards([college, other], profile, { CAD: 61, INR: 1 }, []),
      profile,
    );
    assert.deepEqual(sections.preferredCountries, ['uae'], alias);
    assert.deepEqual(
      [...sections.bestMatches, ...sections.preferred].map((card) => card.college.id),
      ['portal-uae-1'],
      alias,
    );
    assert.deepEqual(sections.global.map((card) => card.college.id), ['portal-nz-1'], alias);
  }
});

test('India and Both plans are not narrowed to an Abroad preferred-country list', () => {
  const colleges = [
    university({ id: 'portal-in-1', name: 'Delhi Management Institute', country: 'India' }),
    university({ id: 'portal-uae-1', name: 'Abu Dhabi University', country: 'United Arab Emirates' }),
    university({ id: 'portal-nz-1', name: 'Auckland University of Technology', country: 'New Zealand' }),
  ];
  const indiaProfile: StudentProfile = {
    ...PROFILE,
    destination: 'India',
    location: 'West',
    preferredCountries: [],
  };
  const india = rankUniversityRecommendations(
    buildUniversityCards(colleges, indiaProfile, { CAD: 61, INR: 1 }, []),
    indiaProfile,
  );
  assert.equal(india.preferredShortlist, false);
  assert.deepEqual(india.preferredCountries, [], 'an India region is not a preferred country');
  assert.ok(
    [...india.bestMatches, ...india.preferred, ...india.global]
      .some((card) => card.college.country === 'India'),
  );

  const bothProfile: StudentProfile = {
    ...PROFILE,
    destination: 'Both',
    location: 'United Arab Emirates',
    preferredCountries: ['United Arab Emirates'],
  };
  const both = rankUniversityRecommendations(
    buildUniversityCards(colleges, bothProfile, { CAD: 61, INR: 1 }, []),
    bothProfile,
  );
  assert.equal(both.preferredShortlist, false, 'Both still includes India');
  assert.ok(
    [...both.bestMatches, ...both.global].some((card) => card.college.country === 'India'),
    'India must not disappear from a Both plan',
  );
});

test('one preferred country and no preferred-country restriction stay distinct', () => {
  const colleges = Array.from({ length: 12 }, (_, index) => university({
    id: `portal-${index + 1}`,
    name: `University ${String(index + 1).padStart(2, '0')}`,
    country: ['Canada', 'Germany', 'Australia'][index % 3],
  }));
  const cards = buildUniversityCards(colleges, PROFILE, { CAD: 61, INR: 1 }, []);

  const one = rankUniversityRecommendations(cards, { ...PROFILE, preferredCountries: ['Canada'], location: '' });
  assert.deepEqual(one.preferredCountries, ['canada']);
  assert.ok(one.bestMatches.some((card) => card.countryPreferred));
  assert.ok(one.preferred.every((card) => card.college.country === 'Canada'));

  const noPreferenceProfile: StudentProfile = {
    ...PROFILE,
    preferredCountries: [],
    location: '',
  };
  const none = rankUniversityRecommendations(
    buildUniversityCards(colleges, noPreferenceProfile, { CAD: 61, INR: 1 }, []),
    noPreferenceProfile,
  );
  assert.deepEqual(none.preferredCountries, []);
  assert.equal(none.preferred.length, 0);
  assert.ok(none.global.every((card) => !card.countryPreferred));
  assert.equal(
    none.bestMatches.length + none.global.length,
    12,
    'with no preference every university is either a best match or a global option',
  );
});

test('preferred-country evidence raises the preference-fit score', () => {
  const college = university({ country: 'Canada', courseDetails: [] });
  const base = {
    ...PROFILE,
    location: '',
    preferredCountries: [] as string[],
    preferredIntake: '',
  };
  const noPreference = buildUniversityCard(college, base, null, []);
  const preferred = buildUniversityCard(college, { ...base, preferredCountries: ['Canada'] }, null, []);
  assert.ok(preferred.score > noPreference.score);
  assert.equal(preferred.countryPreferred, true);
});

test('scholarship ranking considers published academic-score minimums', () => {
  const now = new Date('2026-12-28T00:00:00.000Z');
  const meets = matchCatalogueScholarship(
    scholarship({
      id: 'marks-meets',
      name: 'Merit Award',
      eligibility: 'Master’s in computer science; minimum 60% marks; open to Indian nationals.',
    }),
    { ...PROFILE, destination: 'India', marks: 78 },
    now,
  );
  assert.ok(meets.reasons.some((reason) => /78% academic score meets the 60%/i.test(reason)));

  const below = matchCatalogueScholarship(
    scholarship({
      id: 'marks-below',
      name: 'High Merit Award',
      eligibility: 'Master’s in computer science; minimum 85% marks; open to Indian nationals.',
    }),
    { ...PROFILE, destination: 'India', marks: 78 },
    now,
  );
  assert.equal(below.confirmedIneligible, true);
  assert.ok(below.reasons.some((reason) => /requires 85% marks.*78%.*not an active match/i.test(reason)));

  const ranked = rankCatalogueScholarships(
    [
      scholarship({
        id: 'marks-meets',
        name: 'Merit Award',
        eligibility: 'Master’s in computer science; minimum 60% marks; open to Indian nationals.',
        forAbroad: false,
      }),
      scholarship({
        id: 'marks-below',
        name: 'High Merit Award',
        eligibility: 'Master’s in computer science; minimum 85% marks; open to Indian nationals.',
        forAbroad: false,
      }),
      scholarship({
        id: 'closed-award',
        name: 'Closed Award',
        eligibility: 'Open to master’s students in computer science.',
        deadline: 'Applications are closed',
        forAbroad: false,
      }),
    ],
    { ...PROFILE, destination: 'India' },
    now,
  );
  assert.deepEqual(ranked.map((card) => card.scholarship.id), ['marks-meets']);
});

test('the scholarship catalogue is deduplicated before ranking', () => {
  const now = new Date('2026-12-28T00:00:00.000Z');
  const duplicate = scholarship({
    id: 'dupe-1',
    name: 'Same Award',
    eligibility: 'Open to international master’s students in computer science.',
    forAbroad: true,
  });
  const ranked = rankCatalogueScholarships(
    [duplicate, { ...duplicate }, { ...duplicate, id: 'dupe-2', name: 'Same Award' }],
    PROFILE,
    now,
  );
  assert.equal(ranked.length, 1);
});

test('the best-matches heading is qualified when the catalogue is incomplete', () => {
  assert.equal(bestMatchesHeading(false), 'Best Matches Worldwide');
  assert.equal(bestMatchesHeading(true), 'Best Matches from Loaded Records');
  assert.doesNotMatch(bestMatchesHeading(true), /Worldwide/);
});
