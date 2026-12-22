import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_MATCH_PROFILE,
  getDeadlineState,
  getMissingProfileFields,
  matchScholarship,
  matchScholarships,
  normalizeApiEligibility,
  type ScholarshipMatchProfile,
} from '../src/lib/scholarshipMatching.ts';
import {
  DEFAULT_SCHOLARSHIP_FILTERS,
  filterAndSortScholarships,
  getScholarshipFilterOptions,
} from '../src/lib/scholarshipFilters.ts';
import type { EngineScholarship } from '../src/lib/api.ts';

function scholarship(overrides: Partial<EngineScholarship> = {}): EngineScholarship {
  return {
    recordId: 'germany-abc123',
    countrySlug: 'germany',
    countryName: 'Germany',
    scholarshipName: 'DAAD Postgraduate Award',
    provider: 'DAAD',
    awardValue: '934',
    awardAmount: 934,
    currency: 'EUR',
    fundingDuration: '12 to 24 months',
    fundingCoverage: 'Tuition and monthly stipend',
    applicationDeadline: '2026-10-31',
    applicationDeadlineIso: '2026-10-31',
    applicationStatus: 'open',
    studyLevels: ['Masters', 'PhD'],
    studyFields: ['Computer Science', 'Engineering'],
    eligibleNationalities: ['India'],
    indiaEligibility: 'verified',
    eligibilityRequirements: ['Bachelor degree'],
    eligibilityBasis: 'Official DAAD page',
    officialApplicationUrl: 'https://example.org/apply',
    supportingSources: [{ label: 'DAAD', url: 'https://daad.de' }],
    officialSourceCount: 1,
    ...overrides,
  };
}

const completeProfile: ScholarshipMatchProfile = {
  nationality: 'India',
  destination: 'Abroad',
  preferredCountry: 'Germany',
  programmeLevel: "Master's",
  preferredCourse: 'Computer Science',
  highestQualification: "Bachelor's Degree",
  marks: 88,
  annualTuitionBudget: 2_000_000,
  budgetCurrency: 'INR',
  needsScholarship: true,
};

const NOW = new Date('2026-06-01T00:00:00Z');

test('API eligibility text is read without treating unknown values as eligible', () => {
  assert.equal(normalizeApiEligibility('verified'), 'verified');
  assert.equal(normalizeApiEligibility('Eligible'), 'verified');
  assert.equal(normalizeApiEligibility('unverified'), 'unknown');
  assert.equal(normalizeApiEligibility('not verified'), 'unknown');
  assert.equal(normalizeApiEligibility('not eligible'), 'not_eligible');
  assert.equal(normalizeApiEligibility('ineligible'), 'not_eligible');
  assert.equal(normalizeApiEligibility(''), 'unknown');
  assert.equal(normalizeApiEligibility(null), 'unknown');
});

test('a complete profile with verified eligibility becomes a Best Match with reasons', () => {
  const match = matchScholarship(scholarship(), completeProfile, NOW);
  assert.equal(match.category, 'best');
  assert.equal(match.categoryLabel, 'Best Match');
  assert.equal(match.apiEligibility, 'verified');
  assert.equal(match.deadlineState, 'upcoming');
  assert.deepEqual(match.missingProfileFields, []);
  assert.ok(match.reasons.some((reason) => reason.includes('API eligibility verification: verified for India.')));
  assert.ok(match.reasons.some((reason) => reason.includes('Study level fits')));
  assert.ok(match.reasons.some((reason) => reason.includes('Study field fits')));
  assert.ok(match.reasons.some((reason) => reason.includes('does not convert currencies')));
});

test('missing profile data never becomes a Best Match', () => {
  const match = matchScholarship(scholarship(), { ...completeProfile, nationality: null }, NOW);
  assert.equal(match.category, 'unknown');
  assert.ok(match.missingProfileFields.includes('nationality'));
  assert.ok(match.reasons.some((reason) => reason.includes('Complete your profile')));

  const empty = matchScholarship(scholarship(), EMPTY_MATCH_PROFILE, NOW);
  assert.equal(empty.category, 'unknown');
  assert.deepEqual(empty.missingProfileFields, ['nationality', 'programme level', 'course or field', 'highest qualification']);
  assert.ok(empty.reasons.some((reason) => reason.includes('Your profile is missing information')));
});

test('profile-based matching without eligibility evidence stays Eligibility Unknown', () => {
  const match = matchScholarship(
    scholarship({ eligibleNationalities: [], indiaEligibility: 'unverified' }),
    completeProfile,
    NOW,
  );
  assert.equal(match.category, 'unknown');
  assert.equal(match.apiEligibility, 'unknown');
  assert.ok(match.reasons.some((reason) => reason.includes('No supporting eligibility evidence')));
  assert.ok(match.reasons.some((reason) => reason.includes('not confirmed')));
});

test('open nationality list or a listed nationality gives eligibility evidence', () => {
  const open = matchScholarship(
    scholarship({ eligibleNationalities: ['All nationalities'], indiaEligibility: 'unverified' }),
    completeProfile,
    NOW,
  );
  assert.equal(open.category, 'best');
  assert.ok(open.reasons.some((reason) => reason.includes('open to all or international')));

  const listed = matchScholarship(
    scholarship({ eligibleNationalities: ['India'], indiaEligibility: null }),
    completeProfile,
    NOW,
  );
  assert.equal(listed.category, 'best');
  assert.ok(listed.reasons.some((reason) => reason.includes('Your nationality (India) is listed')));
});

test('explicit conflicts are Not Eligible and explain the reason', () => {
  const nationality = matchScholarship(
    scholarship({ eligibleNationalities: ['Germany', 'France'] }),
    completeProfile,
    NOW,
  );
  assert.equal(nationality.category, 'not_eligible');
  assert.ok(nationality.reasons.some((reason) => reason.includes('do not include India')));

  const apiRejected = matchScholarship(
    scholarship({ indiaEligibility: 'not eligible' }),
    completeProfile,
    NOW,
  );
  assert.equal(apiRejected.category, 'not_eligible');
  assert.ok(apiRejected.reasons.some((reason) => reason.includes('says India is not eligible')));

  const level = matchScholarship(
    scholarship({ studyLevels: ['Bachelor'] }),
    completeProfile,
    NOW,
  );
  assert.equal(level.category, 'not_eligible');
  assert.ok(level.reasons.some((reason) => reason.includes('do not include your programme level')));

  const field = matchScholarship(
    scholarship({ studyFields: ['Medical'] }),
    completeProfile,
    NOW,
  );
  assert.equal(field.category, 'not_eligible');
  assert.ok(field.reasons.some((reason) => reason.includes('do not include your course or field')));

  const closed = matchScholarship(scholarship({ applicationStatus: 'closed' }), completeProfile, NOW);
  assert.equal(closed.category, 'not_eligible');
  assert.equal(closed.deadlineState, 'closed');
});

test('deadlines are classified from API dates, not invented', () => {
  assert.equal(getDeadlineState(scholarship({ applicationDeadlineIso: '2026-06-15' }), NOW), 'closing_soon');
  assert.equal(getDeadlineState(scholarship({ applicationDeadlineIso: '2026-10-31' }), NOW), 'upcoming');
  assert.equal(getDeadlineState(scholarship({ applicationDeadlineIso: '2026-05-01' }), NOW), 'expired');
  assert.equal(getDeadlineState(scholarship({ applicationDeadlineIso: null }), NOW), 'unknown');
  const expired = matchScholarship(scholarship({ applicationDeadlineIso: '2026-05-01' }), completeProfile, NOW);
  assert.equal(expired.category, 'not_eligible');
  assert.ok(expired.reasons.some((reason) => reason.includes('has passed')));
});

test('a non-preferred country is potential only when eligibility evidence exists', () => {
  const potential = matchScholarship(
    scholarship({ countrySlug: 'japan', countryName: 'Japan' }),
    completeProfile,
    NOW,
  );
  assert.equal(potential.category, 'potential');
  assert.ok(potential.reasons.some((reason) => reason.includes('Country note')));
});

test('eligibility status and profile matching stay separate in the result', () => {
  const match = matchScholarship(scholarship(), completeProfile, NOW);
  assert.equal(match.apiEligibility, 'verified');
  assert.equal(match.category, 'best');
  const mismatch = matchScholarship(scholarship({ studyFields: ['Medical'] }), completeProfile, NOW);
  assert.equal(mismatch.apiEligibility, 'verified');
  assert.equal(mismatch.category, 'not_eligible');
});

test('filters use only real API fields and sorting keeps missing values last', () => {
  const items = [
    scholarship({ recordId: 'a', scholarshipName: 'Alpha', studyLevels: ['Masters'], studyFields: ['Engineering'], applicationStatus: 'open', awardAmount: 500, applicationDeadlineIso: '2026-09-01' }),
    scholarship({ recordId: 'b', scholarshipName: 'Beta', studyLevels: ['Masters'], studyFields: ['Computer Science'], applicationStatus: 'closing_soon', awardAmount: 2000, applicationDeadlineIso: '2026-06-20', indiaEligibility: 'unverified', eligibleNationalities: [] }),
    scholarship({ recordId: 'c', scholarshipName: 'Gamma', studyLevels: ['PhD'], studyFields: ['Medical'], applicationStatus: 'closed', awardAmount: null, applicationDeadlineIso: null, indiaEligibility: 'not eligible' }),
  ];
  const matched = matchScholarships(items, completeProfile, NOW);
  const options = getScholarshipFilterOptions(items);
  assert.deepEqual(options.studyLevels, ['Masters', 'PhD']);
  assert.deepEqual(options.studyFields, ['Computer Science', 'Engineering', 'Medical']);
  assert.deepEqual(options.statuses, ['closed', 'closing_soon', 'open']);

  const byLevel = filterAndSortScholarships(matched, { ...DEFAULT_SCHOLARSHIP_FILTERS, studyLevel: 'Masters' });
  assert.deepEqual(byLevel.map((entry) => entry.scholarship.recordId).sort(), ['a', 'b']);

  const byField = filterAndSortScholarships(matched, { ...DEFAULT_SCHOLARSHIP_FILTERS, studyField: 'Computer Science' });
  assert.deepEqual(byField.map((entry) => entry.scholarship.recordId), ['b']);

  const byStatus = filterAndSortScholarships(matched, { ...DEFAULT_SCHOLARSHIP_FILTERS, status: 'closed' });
  assert.deepEqual(byStatus.map((entry) => entry.scholarship.recordId), ['c']);

  const bySearch = filterAndSortScholarships(matched, { ...DEFAULT_SCHOLARSHIP_FILTERS, search: 'gamma' });
  assert.deepEqual(bySearch.map((entry) => entry.scholarship.recordId), ['c']);

  const byCategory = filterAndSortScholarships(matched, { ...DEFAULT_SCHOLARSHIP_FILTERS, eligibility: 'unknown' });
  assert.deepEqual(byCategory.map((entry) => entry.scholarship.recordId), ['b']);

  const apiVerified = filterAndSortScholarships(matched, { ...DEFAULT_SCHOLARSHIP_FILTERS, eligibility: 'api_verified' });
  assert.deepEqual(apiVerified.map((entry) => entry.scholarship.recordId), ['a']);

  const byDeadline = filterAndSortScholarships(matched, { ...DEFAULT_SCHOLARSHIP_FILTERS, sort: 'deadline' });
  assert.deepEqual(byDeadline.map((entry) => entry.scholarship.recordId), ['b', 'a', 'c']);

  const byAmount = filterAndSortScholarships(matched, { ...DEFAULT_SCHOLARSHIP_FILTERS, sort: 'amount' });
  assert.deepEqual(byAmount.map((entry) => entry.scholarship.recordId), ['b', 'a', 'c']);

  const byVerified = filterAndSortScholarships(matched, { ...DEFAULT_SCHOLARSHIP_FILTERS, sort: 'verified' });
  assert.equal(byVerified.at(-1)?.scholarship.recordId, 'c');
  assert.notEqual(byVerified[0].match.apiEligibility, 'not_eligible');
});

test('MBA is treated as a postgraduate programme for scholarship matching', () => {
  const match = matchScholarship(
    scholarship({ studyLevels: ['Masters'] }),
    { ...completeProfile, programmeLevel: 'MBA' },
    NOW,
  );
  assert.ok(match.reasons.some((reason) => reason.includes('Study level fits')));
});

test('M.Tech is treated as a postgraduate programme for scholarship matching', () => {
  const match = matchScholarship(
    scholarship({ studyLevels: ['Masters'] }),
    { ...completeProfile, programmeLevel: 'M.Tech' },
    NOW,
  );
  assert.ok(match.reasons.some((reason) => reason.includes('Study level fits')));
});

test('B.Tech is treated as an undergraduate programme for scholarship matching', () => {
  const match = matchScholarship(
    scholarship({ studyLevels: ['Bachelor'] }),
    { ...completeProfile, programmeLevel: 'B.Tech' },
    NOW,
  );
  assert.ok(match.reasons.some((reason) => reason.includes('Study level fits')));
});

test('an ambiguous programme level is reported as missing profile data', () => {
  const fields = getMissingProfileFields({ ...completeProfile, programmeLevel: 'Unknown programme' });
  assert.ok(fields.includes('programme level'));
});
