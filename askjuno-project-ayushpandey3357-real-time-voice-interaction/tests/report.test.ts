import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReportCSV, buildReportPDF } from '../src/lib/report.ts';
import type { StudentProfile } from '../src/types.ts';

const profile: StudentProfile = {
  destination: 'India',
  location: 'West',
  level: "Bachelor's",
  course: 'Computer Science',
  budget: 500000,
  budgetCurrency: 'INR',
  totalBudget: '',
  hostelBudget: '',
  needsScholarship: false,
  marks: 88,
  marksUploaded: false,
  extractedMarks: '',
  marksVerified: false,
  accommodation: '',
  examName: '',
  passingYear: '',
  entranceScore: '',
  studentName: 'Asha, Student',
  studentEmail: '',
  phone: '',
  services: [],
};

test('CSV escapes user fields and labels catalogue cutoffs as illustrative', () => {
  const csv = buildReportCSV(profile, [], []);
  assert.match(csv, /"Asha, Student"/);
  assert.match(csv, /Illustrative cutoff/);
  assert.doesNotMatch(csv, /Official admission link/);
});

test('personalized PDF has a consistent cross-reference and a data caveat', () => {
  const college = {
    id: 'test-college', name: 'IIT Bombay', city: 'Mumbai', country: 'India',
    state: '', region: '', type: 'Multi', levels: ["Bachelor's"], courses: ['Computer Science'],
    courseDetails: [], annualFees: 100000, currency: 'INR', cutoff: {}, admission: 'See official website',
    hostel: 'See official website', attendance: 'See official website', placements: 'See official website',
    campusLife: 'See official website', facilities: [], accreditation: 'See official website',
    verified: false, source: 'MeetUniversity', sourceUrl: '', lastUpdated: '',
  } as any;
  const pdf = buildReportPDF(profile, [{
    college,
    score: 88,
    risk: 'Target',
    matchPercent: 88,
    eligibilityStatus: 'eligible',
    eligibilitySummary: 'Programme eligibility: 1 listed programme checked: 1 eligible (meets published requirements).',
    budgetStatusLabel: 'Insufficient cost information',
    reasons: ['Matches the selected course.'],
    gaps: [],
  }], []);
  const xrefOffset = Number(pdf.match(/startxref\n(\d+)/)?.[1]);
  assert.ok(pdf.startsWith('%PDF-1.4\n'));
  assert.equal(xrefOffset, pdf.lastIndexOf('\nxref\n') + 1);
  assert.match(pdf, /Verified match: 88%/);
  assert.match(pdf, /admission probability/);
  assert.match(pdf, /Insufficient cost information/);
  assert.match(pdf, /Verify current details with official providers/);
  assert.ok(pdf.includes(college.name));
});

test('parent PDF and CSV reports describe the same student profile with parent context', () => {
  const familyProfile: StudentProfile = {
    ...profile,
    studentName: 'Riya Student',
    parentName: 'Asha Parent',
    parentRelationship: 'Mother',
    budget: '',
    budgetSkipped: true,
  };
  const pdf = buildReportPDF(familyProfile, [], [], 'parent');
  const csv = buildReportCSV(familyProfile, [], [], 'parent');
  assert.match(pdf, /FAMILY COLLEGE EXPLORATION/);
  assert.match(pdf, /Parent or guardian: Asha Parent/);
  assert.match(pdf, /Student: Riya Student/);
      // Parentheses are escaped inside the PDF stream.
    assert.match(pdf, /Annual budget .{0,3}tuition \+ living.{0,3}: Not shared/);
  assert.match(csv, /Parent \/ guardian,Asha Parent/);
  assert.match(csv, /Student's name,Riya Student/);
});

test('reports include a transparent profile-clarity snapshot without overstating fit', () => {
  const evaluated: StudentProfile = {
    ...profile,
    academicQualification: 'Class 12',
    profileFitAnswers: {
      qualification: 'Class 12',
      academicScore: '88%',
      workExperience: 'None / not applicable',
      priorities: 'Affordability',
      englishProficiency: 'Not yet tested',
    },
  };
  const csv = buildReportCSV(evaluated, [], []);
  const pdf = buildReportPDF(evaluated, [], []);
  assert.match(csv, /Profile clarity snapshot,4\/5 details/);
  assert.match(csv, /not a psychometric test, ability assessment, or admission \/ visa prediction/);
  assert.match(pdf, /Profile clarity snapshot: 4\/5 specific details/);
  assert.match(pdf, /not a psychometric test/);
});
