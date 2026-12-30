import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAccountState } from '../server/account-state.js';
import {
  QUESTIONNAIRE_PAGES,
  QUESTIONNAIRE_PRIORITIES,
  allowedPriorities,
  applyPreferredCountries,
  applyPriorities,
  buildQuestionnaireSummary,
  changeQuestionnaireLevel,
  computeBudgetINR,
  emptyQuestionnaireProfile,
  finalizeBudgetProfile,
  getAcademicPageQuestions,
  normalizeCountryLookupItems,
  prepareQuestionnaireProfile,
  seedAnswersFromProfile,
  syncAcademicAnswers,
  validateQuestionnairePage,
} from '../src/lib/questionnaire.ts';
import { applyOnboardingAnswer, getActiveQuestions, UNKNOWN_REQUIREMENTS } from '../src/lib/onboardingEngine.ts';
import type { StudentProfile } from '../src/types.ts';

const RATES = { INR: 1, USD: 83, EUR: 90, GBP: 105, AUD: 55, CAD: 61 };

function profile(overrides: Partial<StudentProfile> = {}): StudentProfile {
  return { ...emptyQuestionnaireProfile(), ...overrides };
}

function answerDraft(p: StudentProfile, answers: Record<string, string>, requirements = UNKNOWN_REQUIREMENTS) {
  const result = syncAcademicAnswers(p, requirements, { ...(p.onboardingAnswers || {}), ...answers });
  return result;
}

test('questionnaire has five ordered pages with headings and descriptions', () => {
  assert.deepEqual(QUESTIONNAIRE_PAGES.map((page) => page.id), ['student', 'studies', 'academic', 'budget', 'preferences']);
  assert.deepEqual(QUESTIONNAIRE_PAGES.map((page) => page.number), [1, 2, 3, 4, 5]);
  for (const page of QUESTIONNAIRE_PAGES) {
    assert.ok(page.title.length > 2);
    assert.ok(page.description.length > 5);
  }
});

test('page 1 validates student and parent details plus destination', () => {
  const empty = profile();
  const studentErrors = validateQuestionnairePage('student', empty, { role: 'student' });
  assert.ok(studentErrors.some((error) => /name/i.test(error)));
  assert.ok(studentErrors.some((error) => /destination/i.test(error)));

  const parentErrors = validateQuestionnairePage('student', empty, { role: 'parent' });
  assert.ok(parentErrors.some((error) => /parent/i.test(error)));
  assert.ok(parentErrors.some((error) => /relationship/i.test(error)));

  const readyStudent = profile({ studentName: 'Asha', destination: 'Abroad' });
  assert.deepEqual(validateQuestionnairePage('student', readyStudent, { role: 'student' }), []);

  const readyParent = profile({ parentName: 'Ravi', parentRelationship: 'Father', destination: 'India' });
  assert.deepEqual(validateQuestionnairePage('student', readyParent, { role: 'parent' }), []);
});

test('changing the questionnaire country keeps the visible answer and saved array in sync', () => {
  const stale = profile({
    destination: 'Abroad',
    location: 'New Zealand, Australia',
    preferredCountries: ['New Zealand', 'Australia'],
  });

  const uae = applyPreferredCountries(stale, ['United Arab Emirates']);
  assert.equal(uae.location, 'United Arab Emirates');
  assert.deepEqual(uae.preferredCountries, ['United Arab Emirates']);

  const multiple = applyPreferredCountries(uae, ['United Arab Emirates', 'Australia']);
  assert.equal(multiple.location, 'United Arab Emirates, Australia');
  assert.deepEqual(multiple.preferredCountries, ['United Arab Emirates', 'Australia']);

  const open = applyPreferredCountries(multiple, []);
  assert.equal(open.location, 'Open to suggestions');
  assert.deepEqual(open.preferredCountries, [], 'Open to suggestions clears the old chips');
});

test('page 2 validates course and education level', () => {
  const errors = validateQuestionnairePage('studies', profile());
  assert.ok(errors.some((error) => /course/i.test(error)));
  assert.ok(errors.some((error) => /education level/i.test(error)));

  assert.deepEqual(validateQuestionnairePage('studies', profile({ course: 'Computer Science', level: "Master's" })), []);
});

test('conditional academic questions differ by education level and never ask Bachelor’s work experience', () => {
  const bachelor = profile({ level: "Bachelor's", course: 'Computer Science' });
  let q = getAcademicPageQuestions(bachelor);
  assert.equal(q.academic.some((item) => /work/i.test(item.id)), false);
  assert.equal(q.work.length, 0);
  assert.equal(q.english.length > 0, true);
  assert.equal(q.academic.some((item) => item.id === 'currentQualification'), true);

  const diploma = profile({ level: 'Diploma', course: 'Management' });
  q = getAcademicPageQuestions(diploma);
  assert.equal(q.academic.some((item) => /work/i.test(item.id)), false);
  assert.equal(q.work.length, 0);
  assert.ok(q.academic.some((item) => item.id === 'highestQualification'));

  const master = profile({ level: "Master's", course: 'Computer Science' });
  q = getAcademicPageQuestions(master);
  const masterWork = q.academic.find((item) => item.id === 'masterWorkExperience');
  assert.ok(masterWork);
  assert.equal(masterWork?.optional, true);
  assert.equal(q.work.length, 0);
  assert.ok(q.academic.some((item) => item.id === 'bachelorDegree'));
  assert.ok(q.academic.some((item) => item.id === 'bachelorYear'), 'the Bachelor’s completion year is asked');
  assert.equal(q.academic.some((item) => item.id === 'bachelorUniversity'), false, 'the awarding university is no longer asked');
  assert.equal(q.academic.some((item) => item.id === 'bachelorStatus'), false, 'completed/pursuing status is no longer asked');
  assert.ok(q.academic.some((item) => item.id === 'greGmatStatus'));

  const mba = profile({ level: 'MBA', course: 'Management' });
  q = getAcademicPageQuestions(mba);
  assert.ok(q.academic.some((item) => item.id === 'bachelorDegree'));
  assert.ok(q.academic.some((item) => item.id === 'bachelorYear'));
  assert.equal(q.academic.some((item) => item.id === 'bachelorUniversity'), false);
  assert.equal(q.academic.some((item) => item.id === 'bachelorStatus'), false);
  assert.ok(q.work.some((item) => item.id === 'mbaWorkExperience'));
  assert.equal(q.academic.some((item) => item.id === 'mbaWorkExperience'), false);

  const phd = profile({ level: 'PhD', course: 'Computer Science' });
  q = getAcademicPageQuestions(phd);
  assert.equal(q.work.length, 0);
  for (const id of ['masterDegree', 'researchInterests', 'researchExperience', 'proposedResearchArea', 'publications']) {
    assert.ok(q.academic.some((item) => item.id === id), `PhD should ask ${id}`);
  }
  assert.equal(q.academic.some((item) => /mbaWork|bachelorDegree/.test(item.id)), false);
});

test("page 3 Bachelor's fresher completes Class 12 questions and skips all work questions", () => {
  const bachelor = profile({ level: "Bachelor's", course: 'Computer Science' });
  const result = answerDraft(bachelor, {
    currentQualification: 'Class 12',
    class10Board: 'CBSE',
    class10Percentage: '88%',
    class12Board: 'CBSE',
    class12Year: '2026',
    class12Stream: 'Science',
    class12Percentage: '91%',
    class12Subjects: 'Physics, Chemistry, Mathematics, English',
    class12SubjectMarks: 'Maths 95',
    entranceExam: 'SAT',
    entranceExamScore: '1450',
    englishTest: 'IELTS',
    englishScore: '7.5',
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.profile.academicQualification, 'Class 12');
  assert.equal(result.profile.marks, 91);
  assert.equal(result.profile.profileFitAnswers?.englishProficiency, 'IELTS — 7.5');
  assert.equal(result.profile.profileFitAnswers?.workExperience, '');
  const activeIds = getActiveQuestions(result.profile, UNKNOWN_REQUIREMENTS).map((item) => item.id);
  assert.equal(activeIds.some((id) => /work/i.test(id)), false);
});

test("page 3 Master's keeps work optional unless API programme requirements demand it", () => {
  const master = profile({ level: "Master's", course: 'Computer Science' });
  const baseAnswers = {
    bachelorDegree: 'B.Tech',
    bachelorField: 'Computer Science',
    bachelorYear: '2025',
    bachelorPercentage: '8.1 CGPA',
    greGmatStatus: 'Not required by my target programme',
    relevantSubjects: 'Skip for now',
    projectsInternshipsResearch: 'Academic project(s)',
    experienceDetails: 'Capstone project',
    englishTest: 'Not taken yet',
    englishPlan: 'Planning to take',
  };
  const fresher = answerDraft(master, baseAnswers);
  assert.deepEqual(fresher.errors, []);
  assert.equal(fresher.profile.profileFitAnswers?.workExperience, '');
  assert.equal(fresher.profile.marks, 77);
  assert.equal(fresher.profile.academicDetails?.graduationYear, '2025');
  assert.equal(fresher.profile.academicDetails?.bachelorGraduationYear, '2025');
  assert.equal(fresher.profile.passingYear, '2025');
  assert.equal(fresher.profile.academicDetails?.universityBoard, undefined);
  assert.equal(fresher.profile.academicDetails?.graduationStatus, undefined);

  const required = {
    ...UNKNOWN_REQUIREMENTS,
    source: 'MeetUniversity programme rows',
    requiresWorkExperienceForMaster: true,
  };
  const requiredQuestions = getAcademicPageQuestions(master, required).academic;
  const workQ = requiredQuestions.find((item) => item.id === 'masterWorkExperience');
  assert.equal(workQ?.optional, false);
  assert.equal(workQ?.options?.some((option) => option.value === 'Skip for now'), false);
  const missingWork = answerDraft(master, baseAnswers, required);
  assert.ok(missingWork.errors.some((error) => /Professional experience/i.test(error)));
  const withWork = answerDraft(master, { ...baseAnswers, masterWorkExperience: '2–5 years' }, required);
  assert.deepEqual(withWork.errors, []);
  assert.equal(withWork.profile.profileFitAnswers?.workExperience, '2–5 years');
});

test('page 3 MBA asks professional experience and accepts freshers without leadership follow-ups', () => {
  const mba = profile({ level: 'MBA', course: 'Management' });
  const base = {
    bachelorDegree: 'BBA',
    bachelorField: 'Management',
    bachelorYear: '2026',
    bachelorPercentage: '80%',
    greGmatStatus: 'Not taken yet',
    englishTest: 'IELTS',
    englishScore: '7.0',
  };
  const fresher = answerDraft(mba, { ...base, mbaWorkExperience: 'No experience / Fresher' });
  assert.deepEqual(fresher.errors, []);
  assert.equal(fresher.profile.profileFitAnswers?.workExperience, 'No experience / Fresher');
  const fresherIds = getActiveQuestions(fresher.profile, UNKNOWN_REQUIREMENTS).map((item) => item.id);
  assert.equal(fresherIds.includes('mbaCurrentRole'), false);
  assert.equal(fresherIds.includes('mbaLeadership'), false);

  const missingWork = answerDraft(mba, base);
  assert.ok(missingWork.errors.some((error) => /professional experience/i.test(error)));

  const experienced = answerDraft(mba, {
    ...base,
    mbaWorkExperience: '2–5 years',
    mbaCurrentRole: 'Software Engineer',
    mbaLeadership: 'Yes',
    mbaLeadershipDetails: 'Led a team of four',
  });
  assert.deepEqual(experienced.errors, []);
  assert.equal(experienced.profile.academicDetails?.mbaCurrentRole, 'Software Engineer');
  assert.equal(experienced.profile.profileFitAnswers?.workExperience, '2–5 years');
});

test('page 3 PhD asks research questions and skips work questions', () => {
  const phd = profile({ level: 'PhD', course: 'Computer Science' });
  const result = answerDraft(phd, {
    masterDegree: 'M.Tech',
    masterField: 'Computer Science',
    masterUniversity: 'Institute of Technology',
    masterStatus: 'Completed',
    masterYear: '2024',
    masterPercentage: '85%',
    researchInterests: 'Machine learning systems',
    researchExperience: '2–5 years',
    researchProjects: 'Distributed training research',
    publications: 'Skip for now',
    proposedResearchArea: 'Efficient model training',
    supervisorPreferences: 'Skip for now',
    englishTest: 'IELTS',
    englishScore: '7.0',
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.profile.academicDetails?.researchInterests, 'Machine learning systems');
  assert.equal(result.profile.academicDetails?.proposedResearchArea, 'Efficient model training');
  assert.equal(result.profile.marks, 85);
  assert.equal(getActiveQuestions(result.profile, UNKNOWN_REQUIREMENTS).some((item) => /work/i.test(item.id)), false);
});

test('page 3 validation blocks missing required answers and shows field errors', () => {
  const mba = profile({ level: 'MBA', course: 'Management' });
  const result = answerDraft(mba, { bachelorDegree: 'BBA' });
  assert.ok(result.errors.length > 0);
  const pageErrors = validateQuestionnairePage('academic', mba, { answers: { currentQualification: 'Class 12' } });
  assert.ok(pageErrors.length > 0);
});

test('changing Bachelor’s to Master’s keeps stored answers, updates questions and clears old mirrors', () => {
  const bachelor = profile({ level: "Bachelor's", course: 'Computer Science' });
  const first = answerDraft(bachelor, {
    currentQualification: 'Class 12',
    class12Board: 'CBSE',
    class12Year: '2026',
    class12Stream: 'Science',
    class12Percentage: '91%',
    class12Subjects: 'Physics, Maths',
    entranceExam: 'Not applicable',
    englishTest: 'IELTS',
    englishScore: '7.5',
  });
  assert.deepEqual(first.errors, []);
  const master = changeQuestionnaireLevel(first.profile, "Master's");
  assert.equal(master.onboardingAnswers?.class12Percentage, '91%');
  assert.equal(master.onboardingAnswers?.englishTest, 'IELTS');
  assert.equal(master.marks, '');
  assert.equal(master.academicQualification, '');
  const ids = getActiveQuestions(master, UNKNOWN_REQUIREMENTS).map((item) => item.id);
  assert.ok(ids.includes('bachelorDegree'));
  assert.equal(ids.some((id) => /^class(10|12)/.test(id)), false);
  assert.equal(master.profileFitAnswers?.englishProficiency, 'IELTS — 7.5');
  assert.equal(master.profileFitAnswers?.workExperience, '');
  const backToBachelor = changeQuestionnaireLevel(master, "Bachelor's");
  assert.equal(backToBachelor.profileFitAnswers?.workExperience, '');
  const bachelorSummary = buildQuestionnaireSummary(backToBachelor, 'student');
  assert.equal(bachelorSummary.some((section) => section.rows.some((row) => row.label === 'Professional experience')), false);
  const englishQuestions = getAcademicPageQuestions(master).english.map((item) => item.id);
  assert.equal(englishQuestions.some((id) => id === 'englishTest'), true);
  // The stored English answer is present, so only unanswered English fields are pending.
  assert.equal(master.onboardingAnswers?.englishTest, 'IELTS');

  const completed = answerDraft(master, {
    bachelorDegree: 'B.Tech',
    bachelorField: 'Computer Science',
    bachelorYear: '2026',
    bachelorPercentage: '88%',
    greGmatStatus: 'Not required by my target programme',
    relevantSubjects: 'Skip for now',
    projectsInternshipsResearch: 'Skip for now',
    masterWorkExperience: 'Skip for now',
  });
  assert.deepEqual(completed.errors, []);
  assert.equal(completed.profile.marks, 88);
  assert.equal(completed.profile.onboardingAnswers?.class12Percentage, '91%');
});

test('page 4 converts budget with live rates and never uses fixed FX', () => {
  assert.deepEqual(computeBudgetINR(20000, 'USD', RATES), { value: 20000 * 83, error: null });
  assert.deepEqual(computeBudgetINR(1500000, 'INR', RATES), { value: 1500000, error: null });
  assert.match(computeBudgetINR(20000, 'USD', null).error ?? '', /Live exchange rate/i);
  assert.match(computeBudgetINR(0, 'INR', RATES).error ?? '', /greater than zero/i);
  assert.match(computeBudgetINR(100, 'ZZZ', RATES).error ?? '', /Live exchange rate/i);

  const base = profile({ needsScholarship: false, services: [] });
  const finalized = finalizeBudgetProfile(base, {
    amount: '20000',
    currency: 'USD',
    mode: 'annual',
    rates: RATES,
    needsScholarship: true,
    needsLoan: true,
  });
  assert.equal(finalized.error, null);
  assert.equal(finalized.profile?.budget, 20000 * 83);
  assert.equal(finalized.profile?.budgetInput, 20000);
  assert.equal(finalized.profile?.budgetCurrency, 'USD');
  assert.equal(finalized.profile?.needsScholarship, true);
  assert.deepEqual(finalized.profile?.services, ['loan']);

  const removed = finalizeBudgetProfile(finalized.profile!, {
    amount: '1500000',
    currency: 'INR',
    mode: 'total',
    rates: RATES,
    needsScholarship: false,
    needsLoan: false,
  });
  assert.equal(removed.profile?.budget, 1500000);
  assert.equal(removed.profile?.budgetMode, 'total');
  assert.deepEqual(removed.profile?.services, []);
  assert.equal(finalizeBudgetProfile(base, { amount: '1000', currency: 'USD', mode: 'annual', rates: null, needsScholarship: false, needsLoan: false }).profile, null);
});

test('page 5 preferences validate at least one priority and drive summary', () => {
  const p = profile({ level: "Master's", course: 'Computer Science', specialization: 'AI', destination: 'Abroad', location: 'Germany, UK' });
  assert.ok(validateQuestionnairePage('preferences', p).some((error) => /at least one preference/i.test(error)));
  const priorities = ['Post-study work opportunities', 'Affordable education'];
  const next = applyPriorities(p, priorities);
  assert.deepEqual(allowedPriorities(next), priorities);
  assert.equal(next.profileFitAnswers?.priorities, 'Post-study work opportunities');
  assert.deepEqual(validateQuestionnairePage('preferences', next), []);

  const ready = finalizeBudgetProfile(next, {
    amount: '2000000',
    currency: 'INR',
    mode: 'annual',
    rates: RATES,
    needsScholarship: true,
    needsLoan: false,
  }).profile!;
  const summary = buildQuestionnaireSummary({ ...ready, studentName: 'Asha' }, 'parent');
  const rows = Object.fromEntries(summary.flatMap((section) => section.rows.map((row) => [row.label, row.value])));
  assert.equal(rows['Education level'], "Master's");
  assert.equal(rows['Course'], 'Computer Science');
  assert.equal(rows['Preferred countries'], 'Germany, UK');
  assert.match(rows['Budget'], /₹20,00,000/);
  assert.equal(rows['Scholarship needed'], 'Yes');
  assert.equal(rows['Loan information needed'], 'No');
  assert.match(rows['Priorities'], /Post-study work opportunities/);
});

test('existing chat answers are seeded into questionnaire answers and not repeated', () => {
  const legacy = profile({
    level: "Master's",
    course: 'Computer Science',
    academicQualification: 'B.Tech',
    marks: 82,
    profileFitAnswers: {
      qualification: 'B.Tech',
      academicScore: '82%',
      workExperience: '2–5 years',
      priorities: 'Affordable education',
      englishProficiency: 'IELTS — 7.0',
    },
    academicDetails: {
      specialization: 'Computer Science',
      universityBoard: 'State University',
      graduationStatus: 'Completed',
      graduationYear: '2024',
    },
    onboardingAnswers: undefined,
  });
  const seeded = seedAnswersFromProfile(legacy);
  assert.equal(seeded.bachelorDegree, 'B.Tech');
  assert.equal(seeded.bachelorField, 'Computer Science');
  assert.equal(seeded.bachelorUniversity, 'State University');
  assert.equal(seeded.bachelorStatus, 'Completed');
  assert.equal(seeded.bachelorYear, '2024');
  assert.equal(seeded.bachelorPercentage, '82%');
  assert.equal(seeded.englishTest, 'IELTS');
  assert.equal(seeded.englishScore, '7.0');
  assert.equal(seeded.masterWorkExperience, '2–5 years');

  const prepared = prepareQuestionnaireProfile(legacy);
  assert.ok(prepared.onboardingAnswers);
  assert.equal(prepared.onboardingAnswers?.bachelorDegree, 'B.Tech');
  assert.equal(prepared.profileFitAnswers?.englishProficiency, 'IELTS — 7.0');

  const mbaLegacy = profile({
    level: 'MBA',
    course: 'Management',
    academicQualification: 'BBA',
    profileFitAnswers: { ...legacy.profileFitAnswers!, workExperience: 'None / not applicable' },
  });
  assert.equal(seedAnswersFromProfile(mbaLegacy).mbaWorkExperience, 'No experience / Fresher');
});

test('country lookup normalisation removes invalid values and duplicates', () => {
  const list = normalizeCountryLookupItems([
    'United States', 'Deadline passed', { name: 'United Kingdom' }, { country: 'United Kingdom' },
    { label: 'Netherland' }, '', null, 'India',
  ]);
  assert.deepEqual(list, ['United States', 'United Kingdom', 'Netherlands', 'India']);
});

test('questionnaire edits keep answers when an earlier response changes', () => {
  let p = profile({ level: "Bachelor's", course: 'Computer Science' });
  p = applyOnboardingAnswer(p, 'currentQualification', 'Class 12', UNKNOWN_REQUIREMENTS).ok
    ? (applyOnboardingAnswer(p, 'currentQualification', 'Class 12', UNKNOWN_REQUIREMENTS) as { ok: true; profile: StudentProfile }).profile
    : p;
  p = (applyOnboardingAnswer(p, 'class12Board', 'CBSE', UNKNOWN_REQUIREMENTS) as { ok: true; profile: StudentProfile }).profile;
  p = (applyOnboardingAnswer(p, 'class12Year', '2026', UNKNOWN_REQUIREMENTS) as { ok: true; profile: StudentProfile }).profile;
  p = (applyOnboardingAnswer(p, 'class12Percentage', '91%', UNKNOWN_REQUIREMENTS) as { ok: true; profile: StudentProfile }).profile;
  assert.equal(p.onboardingAnswers?.class12Board, 'CBSE');
  assert.equal(p.marks, 91);
  const changed = applyOnboardingAnswer(p, 'currentQualification', 'Diploma', UNKNOWN_REQUIREMENTS);
  assert.equal(changed.ok, true);
  if (changed.ok) {
    assert.equal(changed.profile.academicQualification, 'Diploma');
    assert.equal(changed.profile.marks, '');
    assert.equal(changed.profile.onboardingAnswers?.class12Board, 'CBSE');
    const back = applyOnboardingAnswer(changed.profile, 'currentQualification', 'Class 12', UNKNOWN_REQUIREMENTS);
    assert.equal(back.ok && back.profile.onboardingAnswers?.class12Board, 'CBSE');
    assert.equal(back.ok && back.profile.marks, 91); // Class 12 score restored after switching back
  }
});

test('account state keeps questionnaire budget fields', () => {
  const state = normalizeAccountState({
    profile: { ...emptyQuestionnaireProfile(), budgetInput: 20000, budgetMode: 'total', budgetCurrency: 'USD', budget: 1660000 },
  });
  assert.equal(state.profile.budgetInput, 20000);
  assert.equal(state.profile.budgetMode, 'total');
  assert.equal(state.profile.budgetCurrency, 'USD');
  assert.equal(state.profile.budget, 1660000);
});

test('priority labels in summary use questionnaire labels', () => {
  const p = applyPriorities(profile(), [QUESTIONNAIRE_PRIORITIES[0].value, QUESTIONNAIRE_PRIORITIES[4].value]);
  const summary = buildQuestionnaireSummary(p, 'student');
  const pref = summary.find((section) => section.title === 'Preferences');
  assert.match(pref?.rows[0]?.value ?? '', /Affordability/);
  assert.match(pref?.rows[0]?.value ?? '', /University quality and rankings/);
});
