import test from 'node:test';
import assert from 'node:assert/strict';
import { mapPortalCourses, mapPortalCountryFilter } from '../server/portal.js';
import { displayUniversityName, UNIVERSITY_NAME_UNAVAILABLE } from '../src/data.ts';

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
