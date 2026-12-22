import assert from 'node:assert/strict';
import test from 'node:test';
import { isPlaceholderUrl } from '../src/lib/funding.ts';
import { getCompletedJourneySteps, getNextJourneyStep } from '../src/lib/journey.ts';
import { readSavedCompareIds } from '../src/lib/compare.ts';
import type { StudentProfile } from '../src/types.ts';

const profile: StudentProfile = {
  destination: 'India',
  location: 'Delhi',
  specialization: 'Artificial intelligence',
  academicQualification: 'Class 12',
  careerInterest: 'Research',
  level: "Bachelor's",
  course: 'Computer Science',
  budget: '500000',
  budgetCurrency: 'INR',
  totalBudget: '',
  hostelBudget: '',
  needsScholarship: false,
  marks: '',
  marksUploaded: true,
  extractedMarks: '',
  marksVerified: false,
  accommodation: 'College hostel',
  examName: '',
  passingYear: '',
  entranceScore: '',
  studentName: '',
  studentEmail: '',
  phone: '',
  services: ['scholarship'],
  profileFitAnswers: {
    qualification: 'Class 12',
    academicScore: 'Not shared',
    workExperience: 'None / not applicable',
    priorities: 'Affordability',
    englishProficiency: 'Intermediate',
  },
};

test('resumes at the first unanswered journey step and skips a completed scorecard', () => {
  assert.equal(getNextJourneyStep(profile), 'colleges');
  assert.deepEqual(getCompletedJourneySteps(profile), [
    'destination', 'location', 'programme', 'course', 'specialization', 'budget', 'services', 'qualification',
    'scorecard', 'profile-fit-work', 'profile-fit-priorities',
    'profile-fit-english', 'accommodation',
  ]);
  assert.equal(getNextJourneyStep({ ...profile, accommodation: '', services: [], servicesCompleted: true }), 'accommodation');
});

test('does not ask for a scorecard again after the student skips it', () => {
  const skippedProfile = { ...profile, marksUploaded: false, scorecardSkipped: true };
  assert.equal(getNextJourneyStep(skippedProfile), 'colleges');
  assert.ok(getCompletedJourneySteps(skippedProfile).includes('scorecard'));
});

test('Other programme level asks for a programme name before course selection', () => {
  const other = { ...profile, level: 'Other' as const, programmeName: '', course: '', budget: '', budgetSkipped: true };
  assert.equal(getNextJourneyStep(other), 'programme-name');
  assert.equal(getNextJourneyStep({ ...other, programmeName: 'MCA' }), 'course');
});

test('optional academic, financial, and career answers do not block parent intake', () => {
  const optionalAnswersSkipped = {
    ...profile,
    specialization: '',
    specializationSkipped: true,
    academicQualification: '',
    qualificationSkipped: true,
    budget: '',
    budgetSkipped: true,
    careerInterest: '',
    careerInterestSkipped: true,
  };
  assert.equal(getNextJourneyStep(optionalAnswersSkipped), 'colleges');
});

test('ignores malformed saved comparisons and limits valid selections to three unique IDs', () => {
  assert.deepEqual(readSavedCompareIds('not-json'), []);
  assert.deepEqual(readSavedCompareIds('{"college":"a"}'), []);
  assert.deepEqual(readSavedCompareIds('["a", 1, "b", "a", "c", "d"]'), ['a', 'b', 'c']);
  assert.deepEqual(readSavedCompareIds(null), []);
});

test('identifies example.com placeholders but allows real provider URLs', () => {
  assert.equal(isPlaceholderUrl('https://example.com/funding'), true);
  assert.equal(isPlaceholderUrl('https://apply.example.com/funding'), true);
  assert.equal(isPlaceholderUrl('https://sbi.co.in/education-loan'), false);
  assert.equal(isPlaceholderUrl('not a url'), false);
});
