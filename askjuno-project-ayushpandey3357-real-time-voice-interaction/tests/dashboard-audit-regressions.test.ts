import assert from 'node:assert/strict';
import test from 'node:test';
import type { StudentProfile } from '../src/types.ts';
import {
  buildChatPreferencesUpdate,
  buildChatProfileUpdate,
} from '../src/lib/profilePersistence.ts';
import { addSavedCollegeToList } from '../src/lib/savedColleges.ts';
import {
  MAX_COMPARED_COLLEGES,
  addComparedCollegeId,
  toggleComparedCollegeId,
} from '../src/lib/compare.ts';
import {
  JOURNEY_STEP_LIMIT,
  getJourneyProgressSummary,
} from '../src/lib/journeyProgress.ts';

function makeProfile(overrides: Partial<StudentProfile> = {}): StudentProfile {
  return {
    destination: 'Abroad',
    location: 'USA',
    specialization: '',
    specializationSkipped: true,
    academicQualification: "Bachelor's Degree",
    qualificationSkipped: false,
    careerInterest: 'Product management',
    careerInterestSkipped: false,
    level: "Master's",
    course: 'Computer Science',
    budget: '2000000',
    budgetCurrency: 'INR',
    totalBudget: '',
    hostelBudget: '',
    needsScholarship: true,
    marks: '88',
    marksUploaded: false,
    extractedMarks: '',
    marksVerified: false,
    accommodation: 'Need recommendations',
    examName: 'GRE',
    passingYear: '2025',
    entranceScore: '320',
    studentName: 'QA Student',
    studentEmail: 'qa@askjuno-test.invalid',
    phone: '+91 9000012345',
    services: ['sop', 'ielts'],
    servicesCompleted: true,
    profileFitAnswers: {
      qualification: "Bachelor's Degree",
      academicScore: '88%',
      workExperience: '1–2 years',
      priorities: 'Employment opportunities',
      englishProficiency: 'Planning to take IELTS / TOEFL',
    },
    ...overrides,
  };
}

test('chat profile payload keeps phone, qualification, exam details and marks', () => {
  const update = buildChatProfileUpdate(makeProfile());
  assert.deepEqual(update, {
    phone: '+91 9000012345',
    highestQualification: "Bachelor's Degree",
    examinationName: 'GRE',
    marks: 88,
    passingYear: '2025',
    entranceExam: 'GRE',
    entranceScore: 320,
  });
});

test('chat preference payload never sends city/state and sets country only for Abroad or Both', () => {
  const abroad = buildChatPreferencesUpdate(makeProfile());
  assert.equal(abroad.preferredCountry, 'USA');
  assert.equal(Object.hasOwn(abroad, 'preferredCity'), false);
  assert.equal(Object.hasOwn(abroad, 'preferredState'), false);
  assert.equal(abroad.destination, 'Abroad');
  assert.equal(abroad.programmeLevel, "Master's");
  assert.equal(abroad.annualTuitionBudget, 2000000);
  assert.equal(abroad.services, 'sop,ielts');
  assert.equal(abroad.needsScholarship, true);

  const both = buildChatPreferencesUpdate(makeProfile({ destination: 'Both', location: 'USA, India' }));
  assert.equal(both.preferredCountry, 'USA, India');

  const bothRegion = makeProfile({ destination: 'Both', location: 'USA, West' });
  assert.equal(buildChatPreferencesUpdate(bothRegion).preferredCountry, 'USA, West');
  assert.equal(bothRegion.location, 'USA, West');

  const india = buildChatPreferencesUpdate(makeProfile({ destination: 'India', location: 'Delhi' }));
  assert.equal(Object.hasOwn(india, 'preferredCountry'), false);
  assert.equal(Object.hasOwn(india, 'preferredCity'), false);
});

test('saved college list adds the new row immediately without duplicates', () => {
  const first = { id: 'saved-1', collegeId: 'ab-mit-usa', collegeName: 'MIT' };
  const second = { id: 'saved-2', collegeId: 'ab-stanford-usa', collegeName: 'Stanford' };
  const empty: typeof first[] = [];
  const afterFirst = addSavedCollegeToList(empty, first);
  assert.equal(afterFirst.length, 1);
  const afterSecond = addSavedCollegeToList(afterFirst, second);
  assert.equal(afterSecond.length, 2);
  assert.deepEqual(afterSecond.map((item) => item.collegeId), ['ab-stanford-usa', 'ab-mit-usa']);
  const duplicate = addSavedCollegeToList(afterSecond, first);
  assert.equal(duplicate, afterSecond);
  assert.equal(duplicate.length, 2);
});

test('comparison selection adds, removes, dedupes and never exceeds three colleges', () => {
  assert.equal(MAX_COMPARED_COLLEGES, 3);
  assert.deepEqual(toggleComparedCollegeId([], 'a'), ['a']);
  assert.deepEqual(toggleComparedCollegeId(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(toggleComparedCollegeId(['a', 'b'], 'c'), ['a', 'b', 'c']);
  assert.deepEqual(toggleComparedCollegeId(['a', 'b', 'c'], 'd'), ['a', 'b', 'c']);
  assert.deepEqual(toggleComparedCollegeId(['a', 'b', 'c'], 'b'), ['a', 'c']);
  assert.deepEqual(toggleComparedCollegeId(['a', 'c'], 'b'), ['a', 'c', 'b']);

  assert.deepEqual(addComparedCollegeId(['a', 'b'], 'a'), ['a', 'b']);
  assert.deepEqual(addComparedCollegeId(['a', 'b'], 'c'), ['a', 'b', 'c']);
  assert.deepEqual(addComparedCollegeId(['a', 'b', 'c'], 'd'), ['b', 'c', 'd']);
});

test('journey progress uses the completed profile steps and never exceeds the 11-step limit', () => {
  assert.equal(JOURNEY_STEP_LIMIT, 11);

  const complete = makeProfile();
  const withColleges = getJourneyProgressSummary(complete, true);
  assert.equal(withColleges.totalSteps, 11);
  assert.equal(withColleges.completedCount, 11);
  assert.equal(withColleges.percent, 100);
  assert.equal(withColleges.steps.length, 11);
  assert.ok(withColleges.completedKeys.includes('colleges'));
  assert.ok(withColleges.completedKeys.includes('profile-fit-english'));

  const withoutColleges = getJourneyProgressSummary(complete, false);
  assert.equal(withoutColleges.completedCount, 10);
  assert.equal(withoutColleges.percent, 91);
  assert.equal(withoutColleges.completedKeys.includes('colleges'), false);

  const partial = getJourneyProgressSummary(makeProfile({
    destination: 'Abroad',
    location: 'USA',
    level: "Master's",
    course: '',
    specialization: '',
    specializationSkipped: false,
    budget: '',
    budgetSkipped: false,
    services: [],
    servicesCompleted: false,
    academicQualification: '',
    qualificationSkipped: false,
    marks: '',
    examName: '',
    marksUploaded: false,
    profileFitAnswers: {},
    accommodation: '',
    careerInterest: '',
    careerInterestSkipped: false,
  }));
  assert.deepEqual(partial.completedKeys, ['destination', 'location', 'programme']);
  assert.equal(partial.completedCount, 3);
  assert.equal(partial.totalSteps, 11);
  assert.equal(partial.percent, 27);
});

test('journey progress updates at once when profile fields change', () => {
  const before = makeProfile({ academicQualification: '', marks: '', profileFitAnswers: {} });
  const after = makeProfile();
  const a = getJourneyProgressSummary(before, true);
  const b = getJourneyProgressSummary(after, true);
  assert.ok(b.completedCount > a.completedCount);
  assert.ok(b.percent > a.percent);
  assert.ok(b.totalSteps <= JOURNEY_STEP_LIMIT);
  assert.ok(b.percent <= 100);
});
