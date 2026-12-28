import test from 'node:test';
import assert from 'node:assert/strict';
import { amountOf, formatDeadline, isAbroad, mapEngineRecords } from '../server/scholarships.js';

const records = [
  {
    record_id: 'germany-abc123',
    country_slug: 'germany',
    scholarship_name: 'DAAD Development-Related Postgraduate Courses',
    provider: 'DAAD',
    source_url: 'https://www.daad.de/en/',
    eligible_nationalities: ['India'],
    india_eligibility: 'verified',
    study_levels: ['Masters', 'PhD'],
    study_fields: ['Engineering', 'Development'],
    award_value: '934',
    currency: 'EUR',
    funding_duration: '12 to 24 months',
    application_deadline: '2026-10-31',
    application_status: 'open',
    application_url: 'https://www.daad.de/en/daad-scholarships',
  },
  // The same name twice must collapse into one card.
  {
    record_id: 'germany-def456',
    country_slug: 'germany',
    scholarship_name: 'DAAD Development-Related Postgraduate Courses',
    provider: 'DAAD',
    application_status: 'open',
  },
  // A home scholarship, no link, and an eligibility the engine could not check.
  {
    record_id: 'india-abc789',
    country_slug: 'india',
    scholarship_name: 'National Merit Scholarship',
    provider: 'Government of India',
    study_levels: ['Undergraduate'],
    application_deadline: '31 October',
    application_status: 'open',
    application_url: 'javascript:alert(1)',
  },
  // A closed award and a placeholder title: both dropped.
  {
    record_id: 'japan-x1',
    country_slug: 'japan',
    scholarship_name: 'Closed Award',
    application_status: 'closed',
  },
  { record_id: 'japan-x2', country_slug: 'japan', scholarship_name: 'Unknown Scholarship' },
  // No name: unusable.
  { record_id: 'japan-x3', scholarship_name: '   ' },
  null,
];

test('engine records map to the Ask Juno scholarship shape', () => {
  const mapped = mapEngineRecords(records);
  assert.equal(mapped.length, 2);

  const [abroad, home] = mapped;
  assert.equal(abroad.name, 'DAAD Development-Related Postgraduate Courses');
  assert.equal(abroad.source, 'DAAD');
  assert.equal(abroad.deadline, '31 Oct 2026');
  assert.equal(abroad.applicationUrl, 'https://www.daad.de/en/daad-scholarships');
  assert.equal(abroad.forAbroad, true);
  assert.equal(abroad.countrySlug, 'germany');
  assert.equal(abroad.verified, true);
  assert.equal(abroad.amount, 'EUR 934 · 12 to 24 months');
  assert.equal(abroad.eligibility, 'Masters, PhD · Engineering, Development');

  assert.equal(home.name, 'National Merit Scholarship');
  assert.equal(home.deadline, '31 October');
  assert.equal(home.applicationUrl, '');
  assert.equal(home.forAbroad, false);
  assert.equal(home.countrySlug, 'india');
  assert.equal(home.verified, false);
});

test('the source page is used when there is no application page', () => {
  const [row] = mapEngineRecords([
    {
      scholarship_name: 'Source Only Award',
      provider: 'Example Trust',
      source_url: 'https://example.org/award',
      application_status: 'open',
    },
  ]);
  assert.equal(row.applicationUrl, 'https://example.org/award');
});

test('award values read as money, or point at the official page', () => {
  assert.equal(amountOf({ award_value: '934', currency: 'eur' }), 'EUR 934');
  assert.equal(amountOf({ award_value: 'Full tuition' }), 'Full tuition');
  assert.equal(amountOf({}), 'Amount on the official page');
  assert.equal(amountOf(null), 'Amount on the official page');
});

test('deadlines keep a readable form and never come back empty', () => {
  assert.equal(formatDeadline('2026-01-31T00:00:00.000Z'), '31 Jan 2026');
  assert.equal(formatDeadline('Varies (Jan–Mar)'), 'Varies (Jan–Mar)');
  assert.equal(formatDeadline(''), 'See official page');
  assert.equal(formatDeadline(undefined), 'See official page');
});

test('only India counts as a home scholarship', () => {
  assert.equal(isAbroad('India'), false);
  assert.equal(isAbroad(' india '), false);
  assert.equal(isAbroad('in'), false);
  assert.equal(isAbroad('Germany'), true);
  assert.equal(isAbroad(''), true);
  assert.equal(isAbroad({ slug: 'germany' }), true);
  assert.equal(isAbroad({ country_slug: 'india' }), false);
  assert.equal(isAbroad(null), true);
});

test('a missing or malformed payload maps to an empty list', () => {
  assert.deepEqual(mapEngineRecords(null), []);
  assert.deepEqual(mapEngineRecords([]), []);
  assert.deepEqual(mapEngineRecords([{}, 'text', 7]), []);
});
