import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NOT_LISTED,
  buildUniversityCard,
  matchCatalogueScholarship,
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
});

test('a missing official link is flagged instead of linked', () => {
  const match = matchCatalogueScholarship(
    scholarship({ link: '' }),
    { ...PROFILE, destination: 'India' },
    new Date('2026-12-28T00:00:00.000Z'),
  );
  assert.ok(match.reasons.some((reason) => /official application link/i.test(reason)));
});
