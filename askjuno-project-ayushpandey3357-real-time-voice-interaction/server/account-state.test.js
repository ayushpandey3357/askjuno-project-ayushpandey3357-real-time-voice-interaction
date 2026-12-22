import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeAccountState, normalizeAccountState } from './account-state.js';

test('normalizes account snapshots without accepting unsupported fields or roles', () => {
  const state = normalizeAccountState({
    role: 'administrator',
    profile: {
      studentName: ' Riya ',
      password: 'should not persist',
      profileFitAnswers: { qualification: 'Class 12', secret: 'ignored' },
    },
    savedCollegeIds: ['college-1', 'college-1', 42],
    comparedCollegeIds: ['a', 'b', 'c', 'd'],
    conversation: [
      { id: 1, role: 'user', text: 'I want to study engineering' },
      { id: 2, role: 'system', text: 'not a conversation entry' },
    ],
  }, 'parent');

  assert.equal(state.role, 'parent');
  assert.deepEqual(state.profile, {
    studentName: 'Riya',
    profileFitAnswers: { qualification: 'Class 12' },
  });
  assert.deepEqual(state.savedCollegeIds, ['college-1']);
  assert.deepEqual(state.comparedCollegeIds, ['b', 'c', 'd']);
  assert.deepEqual(state.conversation.map((entry) => entry.text), ['I want to study engineering']);
});

test('merges guest exploration without overwriting existing profile or duplicating history', () => {
  const existing = normalizeAccountState({
    role: 'parent',
    profile: { studentName: 'Riya', budget: 200000 },
    savedCollegeIds: ['college-1'],
    conversation: [{ id: 1, role: 'juno', text: 'Welcome back' }],
    reportHistory: [{
      id: 'report-1',
      role: 'parent',
      format: 'pdf',
      filename: 'family.pdf',
      content: 'saved report',
      createdAt: '2026-01-01T00:00:00.000Z',
    }],
  });
  const guest = {
    role: 'student',
    profile: { studentName: 'Different name', course: 'Engineering', budget: 500000 },
    savedCollegeIds: ['college-1', 'college-2'],
    comparedCollegeIds: ['college-2', 'college-3'],
    conversation: [
      { id: 1, role: 'juno', text: 'Welcome back' },
      { id: 2, role: 'user', text: 'Engineering' },
    ],
    reportHistory: [{
      id: 'report-2',
      role: 'student',
      format: 'csv',
      filename: 'student.csv',
      content: 'new report',
      createdAt: '2026-02-01T00:00:00.000Z',
    }],
  };

  const merged = mergeAccountState(existing, guest);
  assert.equal(merged.role, 'parent');
  assert.equal(merged.profile.studentName, 'Riya');
  assert.equal(merged.profile.course, 'Engineering');
  assert.equal(merged.profile.budget, 200000);
  assert.deepEqual(merged.savedCollegeIds, ['college-1', 'college-2']);
  assert.deepEqual(merged.conversation.map((entry) => entry.text), ['Welcome back', 'Engineering']);
  assert.deepEqual(merged.reportHistory.map((report) => report.id), ['report-1', 'report-2']);
});

test('keeps optional accommodation skip state and Other programme name in account snapshots', () => {
  const state = normalizeAccountState({
    profile: {
      programmeName: 'MCA',
      accommodationSkipped: true,
    },
  });
  assert.deepEqual(state.profile, {
    programmeName: 'MCA',
    accommodationSkipped: true,
  });
});

test('keeps adaptive academic qualification details in account snapshots', () => {
  const state = normalizeAccountState({
    profile: {
      academicDetails: {
        qualification: "Bachelor's Degree",
        degreeName: 'B.Tech',
        graduationStatus: 'Pursuing',
        graduationYear: '2027',
        universityBoard: 'Delhi Technological University',
        percentageOrCgpa: '8.4 CGPA',
        specialization: 'Computer Science',
        class10Board: 'CBSE',
        class10PassingYear: '2022',
        class10Percentage: '88%',
        bachelorDegreeName: 'B.Tech',
        secret: 'ignored',
      },
    },
  });
  assert.deepEqual(state.profile.academicDetails, {
    qualification: "Bachelor's Degree",
    degreeName: 'B.Tech',
    graduationStatus: 'Pursuing',
    graduationYear: '2027',
    universityBoard: 'Delhi Technological University',
    percentageOrCgpa: '8.4 CGPA',
    specialization: 'Computer Science',
    class10Board: 'CBSE',
    class10PassingYear: '2022',
    class10Percentage: '88%',
    bachelorDegreeName: 'B.Tech',
  });
});
