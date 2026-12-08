import test from 'node:test';
import assert from 'node:assert/strict';
import { mapPortalCourses, mapPortalCountryFilter } from '../server/portal.js';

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

test('an Abroad search never asks the portal for Indian universities', () => {
  const noCountry = mapPortalCountryFilter('Abroad', '');
  assert.ok(noCountry.split(',').length >= 5);
  assert.equal(noCountry.includes('India'), false);
  assert.equal(noCountry.includes('Singapore'), true);

  assert.equal(mapPortalCountryFilter('Abroad', 'Open to suggestions').includes('India'), false);
  assert.equal(mapPortalCountryFilter('Abroad', 'Canada'), 'Canada');
  assert.equal(mapPortalCountryFilter('Abroad', 'Canada, India'), 'Canada');
  assert.equal(mapPortalCountryFilter('India', 'Canada'), 'India');
  // Comparing both must still allow Indian rows.
  assert.equal(mapPortalCountryFilter('Both', ''), '');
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
