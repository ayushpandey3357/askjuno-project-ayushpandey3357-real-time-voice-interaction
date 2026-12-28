import test from 'node:test';
import assert from 'node:assert/strict';
import { mapPortalCourses, mapPortalCountryFilter } from '../server/portal.js';
import { displayUniversityName, recommendationColleges, UNIVERSITY_NAME_UNAVAILABLE } from '../src/data.ts';
import { applyFilters } from '../src/lib/collegeService.ts';
import { scoreCollege } from '../src/lib/recommender.ts';

const university = {
  id: 7,
  name: 'University of Toronto',
  country: 'Canada',
  city: 'Toronto',
};

const rows = [
  {
    name: 'MSc Finance',
    level: 'PG',
    duration: '1 year',
    subject: 'Finance',
    url: 'https://example.edu/finance',
    tuition: { amount: 28000, currency: 'CAD' },
    commission: 12,
    university,
  },
  // Same course listed twice must collapse into one row.
  {
    name: 'MSc Finance',
    level: 'PG',
    subject: 'Finance',
    tuition: { amount: 28000, currency: 'CAD' },
    university,
  },
  {
    name: 'MBA',
    level: 'PG',
    duration_months: 18,
    subject: 'Business',
    tuition: { amount: 45000, currency: 'CAD' },
    university,
  },
];

const SUPPORTED_COUNTRIES = [
  'United States', 'United Kingdom', 'Canada', 'Australia', 'Germany', 'Ireland',
  'New Zealand', 'Singapore', 'Switzerland', 'France', 'United Arab Emirates',
  'Malaysia', 'Spain', 'Italy', 'Netherlands', 'Finland', 'Malta', 'Turkey',
  'Sweden', 'Poland', 'Greece', 'Lithuania', 'Hungary',
];

test('an Abroad search never asks the portal for Indian universities', () => {
  const noCountry = mapPortalCountryFilter('Abroad', '', SUPPORTED_COUNTRIES);
  assert.ok(noCountry.split(',').length >= 5);
  assert.equal(noCountry.includes('India'), false);
  assert.equal(noCountry.includes('Singapore'), true);

  assert.equal(mapPortalCountryFilter('Abroad', 'Open to suggestions', SUPPORTED_COUNTRIES).includes('India'), false);
  assert.equal(mapPortalCountryFilter('Abroad', 'Canada', ['Canada']), 'Canada');
  assert.equal(mapPortalCountryFilter('Abroad', 'Canada, India', ['Canada']), 'Canada');
  assert.equal(mapPortalCountryFilter('India', 'Canada'), 'India');
  const bothAll = mapPortalCountryFilter('Both', '', SUPPORTED_COUNTRIES);
  assert.equal(bothAll.includes('India'), true);
  assert.equal(bothAll.includes('United States'), true);
});

test('Both keeps India and international countries while ignoring Indian regions', () => {
  const bothRegion = mapPortalCountryFilter('Both', 'USA, West', ['United States']);
  assert.equal(bothRegion.includes('United States'), true);
  assert.equal(bothRegion.includes('India'), true);
  assert.equal(bothRegion.includes('West'), false);

  assert.equal(mapPortalCountryFilter('Both', 'West', ['United States']), 'India');

  const bothMulti = mapPortalCountryFilter('Both', 'USA, UK, West', ['United States', 'United Kingdom']);
  assert.equal(bothMulti.includes('United States'), true);
  assert.equal(bothMulti.includes('United Kingdom'), true);
  assert.equal(bothMulti.includes('India'), true);
  assert.equal(bothMulti.includes('West'), false);

  assert.equal(mapPortalCountryFilter('Both', 'India · West', ['United States']), 'India');
  const bothUsa = mapPortalCountryFilter('Both', 'USA', ['United States', 'Canada']);
  assert.equal(bothUsa.includes('United States'), true);
  assert.equal(bothUsa.includes('India'), true);
  assert.equal(bothUsa.includes('Canada'), false);
});

test('Abroad and India ignore Indian regions', () => {
  assert.equal(mapPortalCountryFilter('Abroad', 'Canada, West', ['Canada']), 'Canada');
  assert.equal(mapPortalCountryFilter('India', 'Canada, West'), 'India');
  assert.equal(mapPortalCountryFilter('Abroad', 'Open to suggestions', ['Canada']).includes('India'), false);
});

test('portal rows keep the individual courses for presentation', () => {
  const colleges = mapPortalCourses(rows);
  assert.equal(colleges.length, 1);

  const [college] = colleges;
  assert.equal(college.name, 'University of Toronto');
  assert.deepEqual(
    college.courseDetails.map((course) => course.name),
    ['MBA', 'MSc Finance'],
  );

  const finance = college.courseDetails.find((course) => course.name === 'MSc Finance');
  assert.equal(finance.level, "Master's");
  assert.equal(finance.duration, '1 year');
  assert.equal(finance.fee, 28000);
  assert.equal(finance.currency, 'CAD');
  assert.equal(finance.url, 'https://example.edu/finance');

  assert.equal(
    college.courseDetails.find((course) => course.name === 'MBA').duration,
    '18 months',
  );
});

test('partner-only fields never reach the client payload', () => {
  const [college] = mapPortalCourses(rows);
  assert.equal(JSON.stringify(college).includes('commission'), false);
  assert.equal('commission' in college, false);
});

test('rows without a course name still produce a usable college', () => {
  const [college] = mapPortalCourses([
    { level: 'PG', subject: 'Business', tuition: { amount: 0, currency: 'CAD' }, university },
  ]);
  assert.equal(college.courseDetails.length, 0);
  assert.equal(college.name, 'University of Toronto');
  assert.equal(college.courses.includes('Management'), true);
});

test('a missing university name uses the required fallback', () => {
  const [college] = mapPortalCourses([
    {
      name: 'MBA',
      level: 'PG',
      subject: 'Management',
      tuition: { amount: 42000, currency: 'CAD' },
      university: { id: 7, country: 'Canada' },
    },
  ]);
  assert.equal(college.name, UNIVERSITY_NAME_UNAVAILABLE);
  assert.equal(displayUniversityName({ name: '   ' }), UNIVERSITY_NAME_UNAVAILABLE);
  assert.equal(displayUniversityName({ name: 'University of Toronto' }), 'University of Toronto');
});

test('an empty nested university id falls back to university_id without dropping the row', () => {
  const [college] = mapPortalCourses([
    {
      name: 'MBA',
      level: 'PG',
      subject: 'Management',
      university: { id: '   ', country: 'Canada', name: '  ' },
      university_id: 77,
    },
  ]);
  assert.ok(college);
  assert.equal(college.id, 'portal-77');
  assert.equal(college.name, UNIVERSITY_NAME_UNAVAILABLE);
});

test('an empty nested university id keeps a named university', () => {
  const [college] = mapPortalCourses([
    {
      name: 'MBA',
      level: 'PG',
      subject: 'Management',
      university: { id: '', name: 'Named University' },
    },
  ]);
  assert.ok(college);
  assert.equal(college.id, 'portal-Named University');
  assert.equal(college.name, 'Named University');
});

test('a later course row fills a missing university name for the same id', () => {
  const [college] = mapPortalCourses([
    {
      name: 'MBA',
      level: 'PG',
      subject: 'Management',
      university: { id: 7, country: 'Canada' },
    },
    {
      name: 'MSc Finance',
      level: 'PG',
      subject: 'Finance',
      university: { id: 7, name: 'Later Named University', country: 'Canada' },
    },
  ]);
  assert.equal(college.id, 'portal-7');
  assert.equal(college.name, 'Later Named University');
});

test('unsupported countries are excluded from portal country filters', () => {
  const abroad = mapPortalCountryFilter('Abroad', 'Japan', ['Canada']);
  assert.equal(abroad.includes('Japan'), false);
  assert.equal(abroad, 'Canada');

  assert.equal(mapPortalCountryFilter('Abroad', 'Canada, Japan', ['Canada']), 'Canada');
  assert.equal(mapPortalCountryFilter('Both', 'Japan, West', []), 'India');

  const supportedOnly = mapPortalCountryFilter('Abroad', 'Canada, Japan', ['Germany']);
  assert.equal(supportedOnly.includes('Canada'), false);
  assert.equal(supportedOnly.includes('Japan'), false);
  assert.equal(supportedOnly, 'Germany');

  assert.equal(mapPortalCountryFilter('Abroad', '', ['Germany']), 'Germany');
  assert.equal(mapPortalCountryFilter('Abroad', '', []), '');
  assert.equal(mapPortalCountryFilter('Both', '', []), 'India');
});

function portalCollege(country: string, levels: string[] = ["Master's"]) {
  return {
    id: 'portal-1',
    name: 'Test University',
    city: '',
    state: '',
    country,
    region: '',
    type: '',
    levels,
    courses: ['Computer Science'],
    annualFees: 0,
    currency: 'USD',
    cutoff: {},
    admission: '',
    hostel: '',
    attendance: '',
    placements: '',
    campusLife: '',
    facilities: [],
    accreditation: '',
    verified: false,
    source: 'MeetUniversity',
    sourceUrl: '',
    lastUpdated: '2026-12-22',
  } as any;
}

test('short chat country labels match full portal country names in discovery filters', () => {
  const cases = [
    ['USA', 'United States'],
    ['UK', 'United Kingdom'],
    ['UAE', 'United Arab Emirates'],
  ];
  for (const [shortName, portalName] of cases) {
    const kept = applyFilters([portalCollege(portalName)], {
      destination: 'Abroad',
      location: shortName,
      level: "Master's",
      course: 'Computer Science',
      budget: 0,
    } as any);
    assert.equal(kept.length, 1, `${shortName} should match ${portalName}`);
  }
  const excluded = applyFilters([portalCollege('Canada')], {
    destination: 'Abroad',
    location: 'USA',
    level: "Master's",
    course: 'Computer Science',
    budget: 0,
  } as any);
  assert.equal(excluded.length, 0);
});

test('portal level normalization keeps PhD, PG Diploma and Diploma searches', () => {
  const [college] = mapPortalCourses([
    { name: 'PhD in Economics', level: 'PG', subject: 'Economics', university: { id: 70, name: 'Level University', country: 'Canada' } },
    { name: 'PG Diploma in Management', level: 'PG', subject: 'Management', university: { id: 70, name: 'Level University', country: 'Canada' } },
    { name: 'Diploma in Design', level: 'UG', subject: 'Design', university: { id: 70, name: 'Level University', country: 'Canada' } },
  ]);
  for (const level of ['PhD', 'PG Diploma', 'Diploma']) {
    assert.equal(college.levels.includes(level as any), true, `levels should include ${level}`);
    const kept = applyFilters([portalCollege('Canada', college.levels)], {
      destination: 'Abroad',
      location: 'Canada',
      level,
      budget: 0,
    } as any);
    assert.equal(kept.length, 1, `${level} should not be filtered out`);
  }
});

function providerCollege(
  university: Record<string, any>,
  course: Record<string, any> = {},
) {
  const [college] = mapPortalCourses([
    {
      id: course.id ?? 1,
      name: course.name ?? 'B.E. Computer Engineering',
      level: course.level ?? 'UG',
      subject: course.subject ?? 'Computer Engineering',
      university,
    },
  ]);
  return college as any;
}

const mumbaiCollege = providerCollege({
  id: 201,
  name: 'Mumbai Institute of Technology',
  country: 'India',
  state: 'Maharashtra',
  cities: ['Mumbai'],
});
const bengaluruCollege = providerCollege({
  id: 202,
  name: 'Bengaluru Institute of Science',
  country: 'India',
  state: 'Karnataka',
  cities: ['Bengaluru'],
});
const indiaWestQuery = {
  destination: 'India',
  location: 'West',
  level: '',
  course: '',
  budget: 0,
} as any;
const indiaWestProfile = {
  destination: 'India',
  location: 'West',
  level: '',
  course: '',
  budget: 0,
  marks: 0,
} as any;

test('Indian university in Maharashtra with selected region West is kept', () => {
  assert.equal(mumbaiCollege.region, '');
  const kept = applyFilters([mumbaiCollege], indiaWestQuery);
  assert.deepEqual(kept.map((college) => college.id), [mumbaiCollege.id]);
});

test('Indian university with missing region data is kept for an Indian region choice', () => {
  const college = providerCollege({
    id: 203,
    name: 'National Institute of Technology',
    country: 'India',
    state: 'Tamil Nadu',
    cities: ['Tiruchirappalli'],
  });
  assert.equal(college.region, '');
  const kept = applyFilters([college], { ...indiaWestQuery, location: 'South' });
  assert.equal(kept.length, 1);
  assert.equal(kept[0].region, '');
});

test('Indian state and city selections still filter by state and city', () => {
  const keptByState = applyFilters([mumbaiCollege, bengaluruCollege], {
    ...indiaWestQuery,
    location: 'Maharashtra',
  });
  assert.deepEqual(keptByState.map((college) => college.id), [mumbaiCollege.id]);

  const keptByCity = applyFilters([mumbaiCollege, bengaluruCollege], {
    ...indiaWestQuery,
    location: 'Bengaluru',
  });
  assert.deepEqual(keptByCity.map((college) => college.id), [bengaluruCollege.id]);

  const excludedDifferentState = applyFilters([bengaluruCollege], {
    ...indiaWestQuery,
    location: 'Maharashtra',
  });
  assert.equal(excludedDifferentState.length, 0);
});

test('international university filtering remains unchanged', () => {
  const usCollege = providerCollege({
    id: 301,
    name: 'Boston Technical University',
    country: 'United States',
    state: 'Massachusetts',
    cities: ['Boston'],
  });
  const canadaCollege = providerCollege({
    id: 302,
    name: 'University of Toronto',
    country: 'Canada',
    state: 'Ontario',
    cities: ['Toronto'],
  });
  const kept = applyFilters([usCollege, canadaCollege], {
    destination: 'Abroad',
    location: 'USA',
    level: '',
    course: '',
    budget: 0,
  } as any);
  assert.deepEqual(kept.map((college) => college.id), [usCollege.id]);

  const wrongRegion = applyFilters([usCollege], {
    destination: 'Abroad',
    location: 'West',
    level: '',
    course: '',
    budget: 0,
  } as any);
  assert.equal(wrongRegion.length, 0);

  const wrongDestination = applyFilters([usCollege], {
    destination: 'India',
    location: 'West',
    level: '',
    course: '',
    budget: 0,
  } as any);
  assert.equal(wrongDestination.length, 0);
});

test('recommendation scoring treats a missing Indian region as a region match', () => {
  const matched = scoreCollege(mumbaiCollege, indiaWestProfile);
  const unmatched = scoreCollege(mumbaiCollege, { ...indiaWestProfile, location: 'Karnataka' });
  assert.equal(matched.reasons.some((reason) => reason.startsWith('Matches your preferred location')), true);
  assert.equal(unmatched.reasons.some((reason) => reason.startsWith('Matches your preferred location')), false);
  assert.equal(matched.score - unmatched.score, 15);
});

test('discovery filtering and recommendation scoring agree for Indian region choices', () => {
  const kept = applyFilters([mumbaiCollege], indiaWestQuery);
  const rec = scoreCollege(mumbaiCollege, indiaWestProfile);
  assert.equal(kept.length, 1);
  assert.equal(rec.reasons.some((reason) => reason.startsWith('Matches your preferred location')), true);

  const stateQuery = { ...indiaWestQuery, location: 'Maharashtra' };
  const stateProfile = { ...indiaWestProfile, location: 'Maharashtra' };
  assert.equal(applyFilters([bengaluruCollege], stateQuery).length, 0);
  assert.equal(
    scoreCollege(bengaluruCollege, stateProfile).reasons.some((reason) =>
      reason.startsWith('Matches your preferred location'),
    ),
    false,
  );
});

test('Both + USA + West discovery keeps US and Indian universities', () => {
  const usCollege = providerCollege({
    id: 411,
    name: 'Boston Technical University',
    country: 'United States',
    state: 'Massachusetts',
    cities: ['Boston'],
  });
  const kept = applyFilters([usCollege, mumbaiCollege], {
    destination: 'Both',
    location: 'USA, West',
    level: "Bachelor's",
    course: '',
    budget: 0,
  } as any);
  assert.deepEqual(
    kept.map((college) => college.id).sort(),
    [usCollege.id, mumbaiCollege.id].sort(),
  );
});

test('provider university names are kept from nested and alternate name fields', () => {
  const [actual] = mapPortalCourses([
    {
      name: 'B.Tech Computer Science',
      level: 'UG',
      subject: 'Computer Science',
      university: {
        id: 401,
        name: 'Actual Provider University',
        country: 'India',
        state: 'Maharashtra',
        cities: ['Mumbai'],
      },
    },
  ]);
  assert.equal(actual.name, 'Actual Provider University');

  const [alternate] = mapPortalCourses([
    {
      name: 'MBA',
      level: 'PG',
      subject: 'Management',
      university: { id: 402, universityName: 'Alternate Field University', country: 'India' },
    },
  ]);
  assert.equal(alternate.name, 'Alternate Field University');

  const [flat] = mapPortalCourses([
    {
      name: 'MBA',
      level: 'PG',
      subject: 'Management',
      university_id: 403,
      university_name: 'Flat Field University',
    },
  ]);
  assert.equal(flat.name, 'Flat Field University');
  assert.equal(
    displayUniversityName({ institutionName: 'Institution Field University' } as any),
    'Institution Field University',
  );
});

test('MBA discovery filters require a verified MBA programme row', () => {
  const mbaCollege = providerCollege(
    { id: 501, name: 'MBA University', country: 'United States', cities: ['Boston'] },
    { name: 'MBA', level: 'PG', subject: 'Management' },
  );
  const mastersCollege = providerCollege(
    { id: 502, name: 'Masters University', country: 'United States', cities: ['Boston'] },
    { name: 'MSc Management', level: 'PG', subject: 'Management' },
  );
  const query = { destination: 'Abroad', location: 'USA', level: 'MBA', course: 'Management', budget: 0 } as any;
  assert.deepEqual(applyFilters([mbaCollege, mastersCollege], query).map((college) => college.name), ['MBA University']);
  assert.deepEqual(applyFilters([mastersCollege], query), []);
});

test('result cards get actual university records from saved recommendations', () => {
  const rec = scoreCollege(mumbaiCollege, indiaWestProfile);
  const fromRecommendations = recommendationColleges({ recommendations: [rec] });
  assert.equal(fromRecommendations.length, 1);
  assert.equal(displayUniversityName(fromRecommendations[0]), 'Mumbai Institute of Technology');

  const fromResults = recommendationColleges({ results: [mumbaiCollege], recommendations: [rec] });
  assert.deepEqual(fromResults.map((college) => college.id), [mumbaiCollege.id]);
});
