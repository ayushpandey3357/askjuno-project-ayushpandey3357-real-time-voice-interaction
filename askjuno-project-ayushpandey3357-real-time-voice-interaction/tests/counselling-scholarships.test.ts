import test from 'node:test';
import assert from 'node:assert/strict';
import { mapEngineRecords } from '../server/scholarships.js';
import { attachCountrySlug } from '../server/scholarships.js';
import { filterScholarshipsForDestination, mapScholarshipRecord } from '../src/lib/scholarshipService.ts';
import {
  canonicalScholarshipCountry,
  parseScholarshipDeadline,
  rankCatalogueScholarships,
  scholarshipCountryLabel,
  scholarshipLevelFit,
  type ScholarshipCardModel,
} from '../src/lib/counsellingResults.ts';
import type { StudentProfile } from '../src/types.ts';

const NOW = new Date('2026-12-28T00:00:00.000Z');

const PROFILE: StudentProfile = {
  destination: 'Abroad',
  location: 'United States, United Kingdom, Canada, Germany',
  preferredCountries: ['United States', 'United Kingdom', 'Canada', 'Germany'],
  level: "Master's",
  course: 'Engineering',
  specialization: 'AI',
  budget: 2000000,
  budgetCurrency: 'INR',
  totalBudget: 4000000,
  hostelBudget: '',
  needsScholarship: true,
  scholarshipAnswered: true,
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
  countryPriorities: ['Affordable education'],
  profileFitAnswers: {
    qualification: "Bachelor's",
    academicScore: '78%',
    workExperience: '',
    priorities: 'Affordable education',
    englishProficiency: 'IELTS — 7.0',
  },
};

const ENGINE_RECORDS = [
  {
    record_id: 'germany-1',
    country_slug: 'germany',
    scholarship_name: 'DAAD Development-Related Postgraduate Courses',
    provider: 'DAAD',
    study_levels: ['Masters', 'PhD'],
    study_fields: ['Engineering', 'Development'],
    award_value: '934',
    currency: 'EUR',
    application_deadline: '2027-10-31',
    application_status: 'open',
    application_url: 'https://www.daad.de/en/daad-scholarships',
  },
  {
    record_id: 'uk-1',
    country_slug: 'uk',
    scholarship_name: 'Chevening Master\'s Scholarship',
    provider: 'UK Government',
    study_levels: ['Masters'],
    study_fields: ['Engineering', 'Artificial Intelligence'],
    award_value: 'Full tuition',
    application_deadline: '2027-11-05',
    application_status: 'open',
    application_url: 'https://www.chevening.org/scholarship/india/',
  },
  {
    record_id: 'canada-1',
    country_slug: 'canada',
    scholarship_name: 'Canada Graduate Scholarship',
    provider: 'Government of Canada',
    study_levels: ['Master'],
    study_fields: ['Engineering'],
    award_value: 'CAD 17,500',
    application_deadline: '2027-02-01',
    application_status: 'open',
    application_url: 'https://www.nserc-crsng.gc.ca/students-etudiants/index_eng.asp',
  },
  {
    // The live FindScholarship.org feed often omits the destination country.
    // These rows must still reach the card list.
    record_id: 'no-country-1',
    scholarship_name: 'Linde / MDSI Master\'s Scholarship',
    provider: 'FindScholarship.org',
    study_levels: ['Master'],
    study_fields: ['AI in Biomedicine', 'Data Engineering and Analytics'],
    award_value: 'EUR 1,000',
    currency: 'EUR',
    application_deadline: '31 Jan 2027',
    application_status: 'open',
    application_url: 'https://www.tum.de/en/studies/fees-and-financial-aid/scholarships/tum-scholarships/linde-master-scholarship',
  },
  {
    // A postgraduate award whose only stated requirement is a bachelor's
    // degree. This must not be discarded as an undergraduate award.
    record_id: 'usa-1',
    country_slug: 'usa',
    scholarship_name: 'Fulbright-Nehru Master\'s Fellowship',
    provider: 'USIEF',
    study_levels: [],
    study_fields: [],
    eligibility_requirements: ['Bachelor\'s degree required with 60% marks'],
    award_value: 'Full tuition',
    application_deadline: '2027-05-15',
    application_status: 'open',
    application_url: 'https://www.usief.org.in/fellowships/',
  },
  {
    record_id: 'usa-2',
    country_slug: 'usa',
    scholarship_name: 'US Undergraduate Merit Award',
    provider: 'Example Foundation',
    study_levels: ['Bachelor'],
    study_fields: ['Engineering'],
    award_value: 'USD 10,000',
    application_deadline: '2027-05-15',
    application_status: 'open',
    application_url: 'https://www.example-foundation.org/award',
  },
  {
    record_id: 'india-1',
    country_slug: 'india',
    scholarship_name: 'National Merit Scholarship',
    provider: 'Government of India',
    study_levels: ['Bachelor'],
    study_fields: ['Engineering'],
    award_value: 'INR 75,000',
    application_deadline: '2027-06-30',
    application_status: 'open',
    application_url: 'https://www.scholarships.gov.in/',
  },
  {
    record_id: 'germany-expired',
    country_slug: 'germany',
    scholarship_name: 'Expired Germany Travel Grant',
    provider: 'Example Trust',
    study_levels: ['Masters'],
    study_fields: ['Engineering'],
    award_value: 'EUR 2,000',
    application_deadline: '2025-01-01',
    application_status: 'open',
    application_url: 'https://www.example-trust.org/grant',
  },
  {
    record_id: 'germany-no-eligibility',
    country_slug: 'germany',
    scholarship_name: 'Open Engineering Grant',
    provider: 'Example Foundation',
    application_deadline: '2027-08-31',
    application_status: 'open',
    application_url: 'https://www.example-foundation.org/open-grant',
  },
];

function cardsFor(profile: StudentProfile = PROFILE, now: Date = NOW): ScholarshipCardModel[] {
  const rows = mapEngineRecords(ENGINE_RECORDS).map(mapScholarshipRecord);
  return rankCatalogueScholarships(rows, profile, now);
}

function names(cards: ScholarshipCardModel[]): string[] {
  return cards.map((card) => card.scholarship.name);
}

// Rows captured from the live GET /api/scholarships response (December 2026).
// Every row has countrySlug:null, and the catalogue mixes expired cycles,
// undergraduate-only awards and unrelated countries. Ranking must still find
// the open master's engineering awards.
const LIVE_CATALOGUE_SHAPE = [
  {
    id: 'live-linde',
    name: 'Linde / MDSI Master’s Scholarship',
    eligibility: 'Master · AI in Biomedicine, AI in Society, Data Engineering and Analytics, Information Engineering, Mathematics in Data Science',
    amount: 'EUR 1,000 · per month',
    deadline: '31 Jan 2027',
    applicationUrl: 'https://www.tum.de/en/studies/fees-and-financial-aid/scholarships/tum-scholarships/linde-master-scholarship',
    source: 'FindScholarship.org',
    forAbroad: true,
    verified: false,
    countrySlug: null,
  },
  {
    id: 'live-apg',
    name: 'APG Master\'s Scholarship',
    eligibility: 'Master · Electrical and Electronics Engineering',
    amount: 'EUR 17,600 · total',
    deadline: '15 Feb 2027',
    applicationUrl: 'https://www.tugraz.at/en/studying-and-teaching/studying-at-tu-graz/prospective-students/financial-matters/scholarships-for-students/apg-scholarships',
    source: 'FindScholarship.org',
    forAbroad: true,
    verified: false,
    countrySlug: null,
  },
  {
    id: 'live-expired',
    name: 'Borse di studio a studenti fuori sede particolarmente meritevoli',
    eligibility: 'Bachelor, Master · all fields',
    amount: 'EUR 3,080 · unknown',
    deadline: '22 Dec 2026',
    applicationUrl: 'https://www.polimi.it/fileadmin/user_upload/studenti/tasse-borse-agevolazioni-economiche/altre-borse-di-studio-e-premi/Bando_Alloggi_26-27_pt.pdf',
    source: 'FindScholarship.org',
    forAbroad: true,
    verified: false,
    countrySlug: null,
  },
  {
    id: 'live-bachelor',
    name: 'ESEP-G 2027 stipend',
    eligibility: 'Bachelor · ENGINEERING',
    amount: 'JPY 100,000 · unknown',
    deadline: '15 Jan 2027',
    applicationUrl: 'https://dia.t.u-tokyo.ac.jp/esep-g/',
    source: 'FindScholarship.org',
    forAbroad: true,
    verified: false,
    countrySlug: null,
  },
  {
    id: 'live-phd',
    name: 'China Scholarship Council (CSC) doctoral scholarship programme',
    eligibility: 'PhD · Engineering, Architecture, Design',
    amount: 'EUR 5,000 · one-time',
    deadline: '1 Feb 2027',
    applicationUrl: 'https://www.polimi.it/en/phd/prospective-phd-candidates/international-agreements/china-scholarship-council-1',
    source: 'FindScholarship.org',
    forAbroad: true,
    verified: false,
    countrySlug: null,
  },
  {
    id: 'live-placeholder',
    name: 'Destination University Scholarship',
    eligibility: 'International applicants; varies by university',
    amount: '10–50% tuition waiver',
    deadline: 'Varies (Jan–Mar)',
    applicationUrl: 'https://example.com/destination',
    source: 'University specific',
    forAbroad: true,
    verified: false,
    countrySlug: null,
  },
  {
    id: 'live-india',
    name: 'GATE Scholarship',
    eligibility: 'Valid GATE score; admitted to a postgraduate programme in India',
    amount: '₹12,500 / month',
    deadline: 'March 31',
    applicationUrl: 'https://scholarships.gov.in',
    source: 'Ministry of Education (India)',
    forAbroad: false,
    verified: true,
    countrySlug: null,
  },
];

test('the live catalogue shape still produces open master\'s cards', () => {
  const cards = rankCatalogueScholarships(LIVE_CATALOGUE_SHAPE.map(mapScholarshipRecord), PROFILE, NOW);
  const cardNames = names(cards);
  assert.ok(cardNames.includes('Linde / MDSI Master’s Scholarship'));
  assert.ok(cardNames.includes('APG Master\'s Scholarship'));
  assert.equal(cardNames.includes('Borse di studio a studenti fuori sede particolarmente meritevoli'), false);
  assert.equal(cardNames.includes('ESEP-G 2027 stipend'), false);
  assert.equal(cardNames.includes('China Scholarship Council (CSC) doctoral scholarship programme'), false);
  assert.equal(cardNames.includes('Destination University Scholarship'), false);
  assert.equal(cardNames.includes('GATE Scholarship'), false);

  const linde = cards.find((card) => card.scholarship.id === 'live-linde');
  assert.equal(linde?.countryLabel, 'Study abroad (country not listed)');
  assert.equal(linde?.countryFit, 'unknown');
  assert.equal(linde?.tier, 'strong');
  assert.equal(linde?.deadlineState, 'closing_soon');
});

test('the example master\'s profile receives live scholarships for its preferred countries', () => {
  const cards = cardsFor();
  const cardNames = names(cards);

  assert.ok(cardNames.includes('DAAD Development-Related Postgraduate Courses'));
  assert.ok(cardNames.includes('Chevening Master\'s Scholarship'));
  assert.ok(cardNames.includes('Canada Graduate Scholarship'));
  assert.ok(cardNames.includes('Fulbright-Nehru Master\'s Fellowship'));
  assert.ok(cardNames.includes('Open Engineering Grant'));
  assert.ok(cardNames.includes('Linde / MDSI Master\'s Scholarship'));

  // Home-country and expired awards stay out of the recommendations.
  assert.equal(cardNames.includes('National Merit Scholarship'), false);
  assert.equal(cardNames.includes('Expired Germany Travel Grant'), false);
  // A confirmed undergraduate-only award is not recommended to a master's student.
  assert.equal(cardNames.includes('US Undergraduate Merit Award'), false);

  const daad = cards.find((card) => card.scholarship.name.startsWith('DAAD'));
  assert.equal(daad?.countryLabel, 'Germany');
  assert.equal(daad?.countryFit, 'match');
  assert.equal(daad?.tier, 'strong');

  const linde = cards.find((card) => card.scholarship.name.startsWith('Linde / MDSI'));
  assert.equal(linde?.countryLabel, 'Study abroad (country not listed)');
  assert.equal(linde?.countryFit, 'unknown');
  assert.equal(linde?.tier, 'strong');
});

test('a bachelor\'s degree requirement is treated as a prerequisite, not an undergraduate award', () => {
  assert.equal(scholarshipLevelFit(PROFILE, 'Bachelor\'s degree required with 60% marks'), 'unknown');
  assert.equal(scholarshipLevelFit(PROFILE, 'Only bachelor\'s degree students are eligible'), 'no_match');
  assert.equal(scholarshipLevelFit(PROFILE, 'Masters, PhD · Engineering, Development'), 'match');
  assert.equal(scholarshipLevelFit({ ...PROFILE, level: "Bachelor's" }, 'Master · Engineering'), 'no_match');
  assert.equal(scholarshipLevelFit(PROFILE, 'See official page for eligibility'), 'unknown');
});

test('a yearless deadline rolls forward instead of looking expired in December', () => {
  const march = parseScholarshipDeadline('March 31', new Date('2026-12-28T00:00:00.000Z'));
  assert.equal(march.state, 'upcoming');
  assert.equal(march.date?.getFullYear(), 2027);

  const earlyYear = parseScholarshipDeadline('March 31', new Date('2026-01-15T00:00:00.000Z'));
  assert.equal(earlyYear.state, 'upcoming');
  assert.equal(earlyYear.date?.getFullYear(), 2026);

  const explicitPast = parseScholarshipDeadline('15 Dec 2026', new Date('2026-12-28T00:00:00.000Z'));
  assert.equal(explicitPast.state, 'expired');

  const explicitFuture = parseScholarshipDeadline('31 Jan 2027', new Date('2026-12-28T00:00:00.000Z'));
  assert.equal(explicitFuture.state, 'closing_soon');
});

test('an unanswered or unsure destination never collapses to India-only', () => {
  const rows = LIVE_CATALOGUE_SHAPE.map(mapScholarshipRecord);
  const namesFor = (destination: StudentProfile['destination']) => names(
    rankCatalogueScholarships(rows, { ...PROFILE, destination }, NOW),
  );

  for (const destination of ['Both', 'Not Sure', ''] as const) {
    const matched = namesFor(destination);
    assert.ok(matched.includes('Linde / MDSI Master’s Scholarship'), `abroad award for ${destination || 'empty'}`);
    assert.ok(matched.includes('GATE Scholarship'), `home award for ${destination || 'empty'}`);
  }

  const abroad = namesFor('Abroad');
  assert.ok(abroad.includes('Linde / MDSI Master’s Scholarship'));
  assert.equal(abroad.includes('GATE Scholarship'), false);

  const home = namesFor('India');
  assert.ok(home.includes('GATE Scholarship'));
  assert.equal(home.includes('Linde / MDSI Master’s Scholarship'), false);

  assert.equal(filterScholarshipsForDestination(rows, 'Not Sure').length, rows.length);
  assert.equal(filterScholarshipsForDestination(rows, '').length, rows.length);
});

test('country slugs map to the display names used by the journey', () => {
  assert.equal(canonicalScholarshipCountry('United States'), 'usa');
  assert.equal(canonicalScholarshipCountry('UK'), 'uk');
  assert.equal(canonicalScholarshipCountry('Great Britain'), 'uk');
  assert.equal(canonicalScholarshipCountry('germany'), 'germany');
  assert.equal(canonicalScholarshipCountry('Canada'), 'canada');

  const rows = mapEngineRecords(ENGINE_RECORDS).map(mapScholarshipRecord);
  const labels = new Map(rows.map((row) => [row.name, scholarshipCountryLabel(row)]));
  assert.equal(labels.get('DAAD Development-Related Postgraduate Courses'), 'Germany');
  assert.equal(labels.get('Chevening Master\'s Scholarship'), 'United Kingdom');
  assert.equal(labels.get('Fulbright-Nehru Master\'s Fellowship'), 'United States');
  assert.equal(labels.get('National Merit Scholarship'), 'India');
});

test('preferred countries rank first but awards outside the list are not discarded', () => {
  const rows = mapEngineRecords(ENGINE_RECORDS).map(mapScholarshipRecord);
  const cards = rankCatalogueScholarships(rows, { ...PROFILE, preferredCountries: ['Canada'] }, NOW);
  assert.equal(cards[0]?.countryLabel, 'Canada');
  assert.ok(cards.some((card) => card.countryLabel === 'Germany'));
});

test('the relaxed view surfaces excluded live awards without expired records', () => {
  const rows = mapEngineRecords(ENGINE_RECORDS).map(mapScholarshipRecord);
  const relaxed = rankCatalogueScholarships(rows, PROFILE, NOW, {
    relaxDestination: true,
    relaxLevel: true,
  });
  assert.ok(names(relaxed).includes('National Merit Scholarship'));
  assert.ok(names(relaxed).includes('US Undergraduate Merit Award'));
  assert.equal(names(relaxed).includes('Expired Germany Travel Grant'), false);
});

test('engine rows keep the destination country from their endpoint or payload', () => {
  const [row] = mapEngineRecords([
    {
      scholarship_name: 'Country Object Award',
      country: { slug: 'United States' },
      study_levels: ['Master'],
      application_url: 'https://example.org/award',
    },
  ]);
  assert.equal(row.countrySlug, 'united states');
  assert.equal(row.forAbroad, true);

  const [home] = mapEngineRecords([
    { scholarship_name: 'Home Award', country: 'India', study_levels: ['Bachelor'] },
  ]);
  assert.equal(home.countrySlug, 'india');
  assert.equal(home.forAbroad, false);

  const attached = attachCountrySlug([
    { scholarship_name: 'No Country In Payload', study_levels: ['Master'] },
    { scholarship_name: 'Provider Country Only', country: 'India', study_levels: ['Master'] },
    { scholarship_name: 'Already Tagged', country_slug: 'canada' },
  ], 'germany');
  assert.equal(attached[0].country_slug, 'germany');
  // A row-level country can mean nationality, so it never overrides the
  // destination endpoint the record came from.
  assert.equal(attached[1].country_slug, 'germany');
  assert.equal(attached[2].country_slug, 'canada');
});

test('an award without eligibility is shown for review, never as a strong match', () => {
  const rows = mapEngineRecords(ENGINE_RECORDS).map(mapScholarshipRecord);
  const card = rankCatalogueScholarships(rows, PROFILE, NOW)
    .find((item) => item.scholarship.name === 'Open Engineering Grant');
  assert.ok(card);
  assert.equal(card?.deadlineState, 'upcoming');
  assert.notEqual(card?.tier, 'strong');
  assert.ok(card?.reasons.some((reason) => /does not clearly list the study level/i.test(reason)));
});

test('a scholarship without a country keeps a clear unknown-country explanation', () => {
  const rows = mapEngineRecords([
    {
      scholarship_name: 'Global Travel Award',
      study_levels: ['Master'],
      application_deadline: '2027-07-01',
      application_url: 'https://example.org/global',
    },
  ]).map(mapScholarshipRecord);
  const [card] = rankCatalogueScholarships(rows, PROFILE, NOW);
  assert.ok(card);
  assert.equal(card?.countryFit, 'unknown');
  assert.match(card?.countryNote || '', /does not name a destination country/i);
});
