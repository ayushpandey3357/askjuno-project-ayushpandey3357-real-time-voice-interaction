import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readSearchThreads,
  resolveThreadId,
  upsertSearchThread,
  type SearchThread,
} from '../src/lib/searchHistory.ts';

function thread(id: string, label: string): SearchThread {
  return {
    id,
    label,
    updatedAt: '2026-12-14T10:00:00.000Z',
    profile: {
      destination: 'India',
      location: label.split(' in ')[1] ?? '',
      specialization: '',
      specializationSkipped: false,
      academicQualification: '',
      qualificationSkipped: false,
      careerInterest: '',
      careerInterestSkipped: false,
      budgetSkipped: false,
      level: '',
      course: '',
      budget: '',
      budgetCurrency: 'INR',
      totalBudget: '',
      hostelBudget: '',
      needsScholarship: false,
      marks: '',
      marksUploaded: false,
      scorecardSkipped: false,
      extractedMarks: '',
      marksVerified: false,
      accommodation: '',
      examName: '',
      passingYear: '',
      entranceScore: '',
      studentName: '',
      studentEmail: '',
      phone: '',
      services: [],
      servicesCompleted: false,
      profileFitAnswers: {
        qualification: '',
        academicScore: '',
        workExperience: '',
        priorities: '',
        englishProficiency: '',
      },
      unlockedBenefits: [],
    },
    messages: [],
  };
}

const older = thread('thread-old', 'MBA in India');
const newer = thread('thread-new', 'B.Tech in Canada');
const stored = upsertSearchThread(upsertSearchThread(null, older), newer);

test('continuing a resumed search keeps its own entry', () => {
  assert.equal(resolveThreadId(stored, 'thread-old', 'MBA in India'), 'thread-old');
});

test('taking a saved search elsewhere becomes a new entry, so both stay', () => {
  const id = resolveThreadId(stored, 'thread-old', 'MBA in Canada');
  assert.notEqual(id, 'thread-old');
  const after = readSearchThreads(upsertSearchThread(stored, thread(id, 'MBA in Canada')));
  assert.deepEqual(after.map((item) => item.label).sort(), ['B.Tech in Canada', 'MBA in Canada', 'MBA in India']);
  assert.ok(after.some((item) => item.id === 'thread-new'));
});

test('a name taken by another search never deletes it', () => {
  const id = resolveThreadId(stored, 'thread-old', 'B.Tech in Canada');
  const after = readSearchThreads(upsertSearchThread(stored, thread(id, 'B.Tech in Canada')));
  assert.ok(after.some((item) => item.id === 'thread-new'));
  assert.ok(after.some((item) => item.id === 'thread-old'));
});

test('a page reload picks up the entry with the same name instead of adding a copy', () => {
  assert.equal(resolveThreadId(stored, '', 'MBA in India'), 'thread-old');
  const fresh = resolveThreadId(stored, '', 'MBA in Germany');
  assert.notEqual(fresh, 'thread-old');
  assert.notEqual(fresh, 'thread-new');
});

test('a cleared history keeps the live chat on its open entry', () => {
  assert.equal(resolveThreadId(null, 'thread-old', 'MBA in India'), 'thread-old');
});
