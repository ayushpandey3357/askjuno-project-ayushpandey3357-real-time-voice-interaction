import assert from 'node:assert/strict';
import test from 'node:test';
import {
  audienceRoleFromTranscript,
  getRoleIntroStep,
  migrateGuestDataWithRole,
  parseAudienceRole,
  roleFromGuestData,
} from '../src/lib/roles.ts';
import { appendSavedReport, readSavedReports } from '../src/lib/reportHistory.ts';
import type { StudentProfile } from '../src/types.ts';

const profile: StudentProfile = {
  destination: '',
  location: '',
  level: '',
  course: '',
  budget: '',
  budgetCurrency: 'INR',
  totalBudget: '',
  hostelBudget: '',
  needsScholarship: false,
  marks: '',
  marksUploaded: false,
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
};

test('role selection recognizes explicit student and parent voice answers', () => {
  assert.equal(audienceRoleFromTranscript("I'm a student"), 'student');
  assert.equal(audienceRoleFromTranscript("I'm asking for my daughter"), 'parent');
  assert.equal(audienceRoleFromTranscript('I am exploring colleges'), null);
});

test('role-specific introductions gather parent context and a shared student name', () => {
  assert.equal(getRoleIntroStep('student', profile), 'student-name');
  assert.equal(getRoleIntroStep('parent', profile), 'parent-name');
  assert.equal(getRoleIntroStep('parent', { ...profile, parentName: 'Asha' }), 'parent-relationship');
  assert.equal(getRoleIntroStep('parent', {
    ...profile,
    parentName: 'Asha',
    parentRelationship: 'Mother',
  }), 'student-name');
  assert.equal(getRoleIntroStep('parent', {
    ...profile,
    parentName: 'Asha',
    parentRelationship: 'Mother',
    studentName: 'Riya',
  }), null);
});

test('role choice and the shared five-answer profile survive guest-data migration', () => {
  const profileWithEvaluation = {
    ...profile,
    profileFitAnswers: {
      qualification: 'Class 12',
      academicScore: '82%',
      workExperience: 'None / not applicable',
      priorities: 'Affordability',
      englishProficiency: 'Intermediate',
    },
  };
  const legacyGuestData = JSON.stringify({ profile: profileWithEvaluation, savedCollegeIds: ['college-1'] });
  const migrated = migrateGuestDataWithRole(legacyGuestData, 'parent');
  assert.equal(roleFromGuestData(migrated), 'parent');
  assert.deepEqual(JSON.parse(migrated).savedCollegeIds, ['college-1']);
  assert.deepEqual(JSON.parse(migrated).profile.profileFitAnswers, profileWithEvaluation.profileFitAnswers);
  assert.equal(roleFromGuestData(legacyGuestData), null);
  assert.equal(parseAudienceRole('invalid'), null);
  assert.throws(() => migrateGuestDataWithRole('[]', 'student'), /must be an object/);
});

test('downloaded reports remain available across the shared role context with a bounded history', () => {
  let raw: string | null = null;
  for (let index = 0; index < 7; index += 1) {
    raw = appendSavedReport(raw, {
      id: `report-${index}`,
      role: index % 2 ? 'parent' : 'student',
      format: 'pdf',
      filename: `report-${index}.pdf`,
      content: `report content ${index}`,
      createdAt: new Date(index).toISOString(),
    });
  }
  const saved = readSavedReports(raw);
  assert.equal(saved.length, 5);
  assert.equal(saved[0].id, 'report-2');
  assert.equal(saved[4].role, 'student');
  assert.equal(readSavedReports(null).length, 0);
});
