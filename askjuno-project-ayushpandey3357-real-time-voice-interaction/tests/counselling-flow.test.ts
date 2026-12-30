import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCounsellingAnswer,
  applyCounsellingEdit,
  buildCounsellingPlan,
  counsellingProgressDisplay,
  counsellingSummary,
  emptyCounsellingProfile,
  getCounsellingProgress,
  getNextCounsellingStep,
  isCounsellingComplete,
  mirrorGuestCounsellingState,
  OPEN_TO_SUGGESTIONS,
  prepareCounsellingProfile,
  readCounsellingState,
  readStoredCounsellingProfile,
  saveCounsellingState,
  type CounsellingAnswerInput,
  type CounsellingContext,
  type CounsellingPersistedState,
  type CounsellingStep,
  type StorageLike,
} from '../src/lib/counsellingFlow.ts';
import { UNKNOWN_REQUIREMENTS } from '../src/lib/onboardingEngine.ts';
import type { StudentProfile } from '../src/types.ts';

const COUNTRIES = ['United States', 'United Kingdom', 'Canada', 'Germany', 'Australia', 'India'];
const FX = { INR: 1, USD: 83.5, EUR: 90, GBP: 100, CAD: 61, AUD: 55 };

function studentContext(overrides: Partial<CounsellingContext> = {}): CounsellingContext {
  return {
    role: 'student',
    countries: COUNTRIES,
    requirements: UNKNOWN_REQUIREMENTS,
    fxRates: FX,
    ...overrides,
  };
}

function answer(
  profile: StudentProfile,
  stepId: string,
  input: CounsellingAnswerInput,
  ctx: CounsellingContext = studentContext(),
): StudentProfile {
  const result = applyCounsellingAnswer(profile, stepId, input, ctx);
  assert.equal(result.ok, true, `expected ${stepId} to accept ${JSON.stringify(input)}: ${result.ok ? '' : result.error}`);
  return result.ok ? result.profile : profile;
}

function nextStep(profile: StudentProfile, ctx: CounsellingContext = studentContext()): CounsellingStep | null {
  return getNextCounsellingStep(profile, ctx);
}

function defaultInput(step: CounsellingStep): CounsellingAnswerInput {
  if (step.optional) return { value: '', skipped: true };
  if (step.kind === 'multi') {
    const values = (step.options ?? []).map((option) => option.value);
    return { values: values.slice(0, 1), value: values.slice(0, 1).join(', ') };
  }
  if (step.kind === 'single') {
    const first = step.options?.[0];
    return { value: first?.value ?? '' };
  }
  if (step.kind === 'number') {
    return { value: '500000', currency: 'INR' };
  }
  if (step.format === 'year') return { value: '2025' };
  if (step.format === 'score') return { value: '82%' };
  return { value: 'Sample answer' };
}

function advanceTo(
  profile: StudentProfile,
  stepId: string,
  ctx: CounsellingContext = studentContext(),
): StudentProfile {
  let current = profile;
  for (let guard = 0; guard < 100; guard += 1) {
    const step = nextStep(current, ctx);
    assert.ok(step, `expected more questions before ${stepId}`);
    if (step!.id === stepId) return current;
    current = answer(current, step!.id, defaultInput(step!), ctx);
  }
  throw new Error(`did not reach ${stepId}`);
}

test('the conversation starts with the student name and only asks what is next', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();

  assert.equal(nextStep(profile, ctx)?.id, 'flow:student-name');
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  assert.equal(nextStep(profile, ctx)?.id, 'flow:destination');

  const plan = buildCounsellingPlan(profile, ctx);
  assert.equal(plan.some((step) => step.id === 'flow:countries'), false, 'countries are not asked before a destination');
  assert.equal(plan.some((step) => step.id === 'flow:onboarding:englishTest'), false, 'academics wait for a programme level');
});

test('an India pathway skips preferred countries and stores an open location', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'India' }, ctx);

  assert.equal(profile.destination, 'India');
  assert.equal(profile.location, 'Open to suggestions');
  assert.equal(nextStep(profile, ctx)?.id, 'flow:level');
  assert.equal(buildCounsellingPlan(profile, ctx).some((step) => step.id === 'flow:countries'), false);

  const blocked = applyCounsellingAnswer(profile, 'flow:countries', { values: ['Canada'] }, ctx);
  assert.equal(blocked.ok, false, 'a hidden question cannot be answered');
});

test('an abroad pathway asks for live countries and stores them as the location', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'Abroad' }, ctx);

  assert.equal(nextStep(profile, ctx)?.id, 'flow:countries');
  const options = buildCounsellingPlan(profile, ctx).find((step) => step.id === 'flow:countries')?.options ?? [];
  assert.ok(options.some((option) => option.value === 'Canada'));
  assert.ok(options.some((option) => option.label === 'Open to suggestions'));

  profile = answer(profile, 'flow:countries', { values: ['Canada', 'Germany'], value: 'Canada, Germany' }, ctx);
  assert.deepEqual(profile.preferredCountries, ['Canada', 'Germany']);
  assert.equal(profile.location, 'Canada, Germany');

  const open = answer(profile, 'flow:countries', { values: ['Open to suggestions'], value: 'Open to suggestions' }, ctx);
  assert.equal(open.location, 'Open to suggestions');
  assert.deepEqual(open.preferredCountries, []);
});

test('switching destination to India clears country choices; switching back asks again', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'Abroad' }, ctx);
  profile = answer(profile, 'flow:countries', { values: ['Canada'], value: 'Canada' }, ctx);

  const india = answer(profile, 'flow:destination', { value: 'India' }, ctx);
  assert.equal(india.location, 'Open to suggestions');
  assert.deepEqual(india.preferredCountries, []);

  const abroadAgain = answer(india, 'flow:destination', { value: 'Abroad' }, ctx);
  assert.equal(abroadAgain.location, '', 'the countries question must be asked again');
  assert.equal(nextStep(abroadAgain, ctx)?.id, 'flow:countries');
});

test('academic questions follow the chosen programme level and qualification', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'India' }, ctx);
  profile = answer(profile, 'flow:level', { value: "Bachelor's" }, ctx);
  profile = answer(profile, 'flow:course', { value: 'Computer Science' }, ctx);
  profile = answer(profile, 'flow:specialization', { value: '', skipped: true }, ctx);

  let plan = buildCounsellingPlan(profile, ctx).map((step) => step.id);
  assert.ok(plan.includes('flow:onboarding:currentQualification'));
  assert.equal(plan.some((id) => id.startsWith('flow:onboarding:class12')), false);

  profile = answer(profile, 'flow:onboarding:currentQualification', { value: 'Class 12' }, ctx);
  plan = buildCounsellingPlan(profile, ctx).map((step) => step.id);
  assert.ok(plan.includes('flow:onboarding:class12Board'));
  assert.ok(plan.includes('flow:onboarding:class12Year'));
  assert.ok(plan.includes('flow:onboarding:class12Percentage'), 'academic score is collected');
  assert.ok(plan.includes('flow:onboarding:entranceExam'), 'entrance examination is relevant for this pathway');

  profile = answer(profile, 'flow:level', { value: "Master's" }, ctx);
  plan = buildCounsellingPlan(profile, ctx).map((step) => step.id);
  assert.ok(plan.includes('flow:onboarding:bachelorDegree'));
  assert.ok(plan.includes('flow:onboarding:bachelorYear'), 'graduation year is collected');
  assert.equal(plan.some((id) => id.startsWith('flow:onboarding:class12B')), false, 'the old pathway questions are gone');
  assert.equal(plan.some((id) => id === 'flow:onboarding:englishTest'), true, 'English proficiency is relevant');
});

test('a Master’s pathway asks only for the Bachelor’s completion year and keeps the answer', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'India' }, ctx);
  profile = answer(profile, 'flow:level', { value: 'MBA' }, ctx);
  profile = answer(profile, 'flow:course', { value: 'Management' }, ctx);
  profile = answer(profile, 'flow:specialization', { value: '', skipped: true }, ctx);

  let plan = buildCounsellingPlan(profile, ctx);
  let ids = plan.map((step) => step.id);
  assert.ok(ids.includes('flow:onboarding:bachelorDegree'));
  assert.ok(ids.includes('flow:onboarding:bachelorYear'), 'the completion year is collected');
  assert.equal(ids.includes('flow:onboarding:bachelorUniversity'), false, 'the awarding university is not asked');
  assert.equal(ids.includes('flow:onboarding:bachelorStatus'), false, 'completed/pursuing status is not asked');

  const yearStep = plan.find((step) => step.id === 'flow:onboarding:bachelorYear');
  assert.equal(yearStep?.question, "In which year was your Bachelor's degree completed, or when do you expect to complete it?");
  assert.equal(yearStep?.placeholder, 'e.g. 2025');

  profile = advanceTo(profile, 'flow:onboarding:bachelorYear', ctx);
  profile = answer(profile, 'flow:onboarding:bachelorYear', { value: '2025' }, ctx);
  assert.equal(profile.onboardingAnswers?.bachelorYear, '2025');
  assert.equal(profile.academicDetails?.graduationYear, '2025');
  assert.equal(profile.academicDetails?.bachelorGraduationYear, '2025');
  assert.equal(profile.passingYear, '2025');
  assert.equal(profile.academicDetails?.universityBoard, undefined);
  assert.equal(profile.academicDetails?.graduationStatus, undefined);

  const academicRows = counsellingSummary(profile, ctx)
    .find((section) => section.title === 'Academics')?.rows ?? [];
  assert.equal(academicRows.find((row) => row.label === "Bachelor's graduation year")?.value, '2025');
  assert.equal(academicRows.some((row) => row.label === "Bachelor's institution" || row.label === "Bachelor's status"), false);

  const edited = applyCounsellingEdit(profile, 'flow:onboarding:bachelorYear', { value: '2024' }, ctx);
  assert.equal(edited.ok, true);
  if (!edited.ok) return;
  assert.equal(edited.profile.academicDetails?.graduationYear, '2024');
  assert.equal(edited.profile.passingYear, '2024');
  ids = buildCounsellingPlan(edited.profile, ctx).map((step) => step.id);
  assert.equal(ids.includes('flow:onboarding:bachelorUniversity'), false, 'editing the year does not restore it');
  assert.equal(ids.includes('flow:onboarding:bachelorStatus'), false, 'editing the year does not restore it');

  // Refreshing a profile saved before this change must not resurrect the two
  // retired questions, and the saved completion year must survive the rebuild.
  const refreshed = prepareCounsellingProfile({
    ...edited.profile,
    onboardingAnswers: {
      ...edited.profile.onboardingAnswers,
      bachelorUniversity: 'Legacy University',
      bachelorStatus: 'Completed',
    },
  });
  ids = buildCounsellingPlan(refreshed, ctx).map((step) => step.id);
  assert.equal(ids.includes('flow:onboarding:bachelorUniversity'), false);
  assert.equal(ids.includes('flow:onboarding:bachelorStatus'), false);
  assert.equal(refreshed.academicDetails?.graduationYear, '2024');
  assert.equal(refreshed.passingYear, '2024');
  assert.equal(refreshed.academicDetails?.universityBoard, undefined);
  assert.equal(refreshed.academicDetails?.graduationStatus, undefined);
});

test('optional academic questions can be skipped without blocking the journey', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'India' }, ctx);
  profile = answer(profile, 'flow:level', { value: "Bachelor's" }, ctx);
  profile = answer(profile, 'flow:course', { value: 'Computer Science' }, ctx);
  profile = answer(profile, 'flow:specialization', { value: '', skipped: true }, ctx);
  profile = answer(profile, 'flow:onboarding:currentQualification', { value: 'Class 12' }, ctx);

  // A required question rejects an empty answer.
  assert.equal(applyCounsellingAnswer(profile, 'flow:onboarding:class12Board', { value: '' }, ctx).ok, false);

  const optional = buildCounsellingPlan(profile, ctx).find((step) => step.id === 'flow:onboarding:class10Board');
  assert.equal(optional?.optional, true);
  profile = answer(profile, 'flow:onboarding:class10Board', { value: '', skipped: true }, ctx);
  assert.equal(profile.onboardingAnswers?.class10Board, 'Skip for now');
  assert.notEqual(nextStep(profile, ctx)?.id, 'flow:onboarding:class10Board');
});

test('budget questions validate amounts and convert foreign currency with live rates', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'India' }, ctx);
  profile = advanceTo(profile, 'flow:accommodation', ctx);
  profile = answer(profile, 'flow:accommodation', { value: '', skipped: true }, ctx);

  const invalid = applyCounsellingAnswer(profile, 'flow:tuition-budget', { value: 'not a number' }, ctx);
  assert.equal(invalid.ok, false);
  assert.match(invalid.ok === false ? invalid.error : '', /greater than zero/i);

  const missingFx = applyCounsellingAnswer(
    profile,
    'flow:tuition-budget',
    { value: '20000', currency: 'USD' },
    studentContext({ fxRates: null }),
  );
  assert.equal(missingFx.ok, false);
  assert.match(missingFx.ok === false ? missingFx.error : '', /exchange rate/i);

  profile = answer(profile, 'flow:tuition-budget', { value: '20000', currency: 'USD' }, ctx);
  assert.equal(profile.budgetInput, 20000);
  assert.equal(profile.budgetCurrency, 'USD');
  assert.equal(profile.budget, 1670000);
  assert.equal(profile.budgetMode, 'annual');

  const skippedTotal = answer(profile, 'flow:total-budget', { value: '', skipped: true }, ctx);
  assert.equal(skippedTotal.totalBudgetSkipped, true);
  const total = answer(profile, 'flow:total-budget', { value: '4000000', currency: 'INR' }, ctx);
  assert.equal(total.totalBudget, 4000000);
});

test('intake, accommodation, scholarship and priorities are collected as profile fields', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'India' }, ctx);
  profile = advanceTo(profile, 'flow:tuition-budget', ctx);
  profile = answer(profile, 'flow:tuition-budget', { value: '500000', currency: 'INR' }, ctx);
  profile = answer(profile, 'flow:total-budget', { value: '', skipped: true }, ctx);
  profile = answer(profile, 'flow:accommodation', { value: 'College hostel' }, ctx);
  profile = advanceTo(profile, 'flow:intake', ctx);

  profile = answer(profile, 'flow:intake', { value: 'Within the next 6 months' }, ctx);
  assert.equal(profile.preferredIntake, 'Within the next 6 months');
  assert.equal(profile.accommodation, 'College hostel');

  profile = answer(profile, 'flow:scholarship', { value: 'Yes' }, ctx);
  assert.equal(profile.needsScholarship, true);
  assert.ok(profile.services.includes('scholarship'));

  profile = answer(profile, 'flow:priorities', { values: ['Affordable education'], value: 'Affordable education' }, ctx);
  assert.deepEqual(profile.countryPriorities, ['Affordable education']);

  const noPriorities = applyCounsellingAnswer(profile, 'flow:priorities', { values: [] }, ctx);
  assert.equal(noPriorities.ok, false, 'at least one priority is required');
});

test('the full conversation converges at 100% and every answer appears in the summary', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  let guard = 0;
  while (true) {
    const step = nextStep(profile, ctx);
    if (!step) break;
    const input = step.id === 'flow:destination' ? { value: 'Abroad' } : defaultInput(step);
    profile = answer(profile, step.id, input, ctx);
    guard += 1;
    if (guard > 120) assert.fail('the conversation did not converge');
  }

  assert.equal(isCounsellingComplete(profile, ctx), true);
  const progress = getCounsellingProgress(profile, ctx);
  assert.equal(progress.percent, 100);
  assert.equal(progress.nextStepId, null);

  const summary = counsellingSummary(profile, ctx);
  const labels = summary.flatMap((section) => section.rows.map((row) => row.label));
  for (const label of ['Study destination', 'Preferred countries', 'Education level', 'Course', 'Preferred intake', 'Annual tuition budget', 'Scholarship needed', 'What matters most']) {
    assert.ok(labels.includes(label), `summary should include ${label}`);
  }
  const destinationRow = summary.flatMap((section) => section.rows).find((row) => row.label === 'Study destination');
  assert.equal(destinationRow?.stepId, 'flow:destination');
  assert.ok(summary.some((section) => section.title === 'Academics' && section.rows.some((row) => row.stepId?.startsWith('flow:onboarding:'))));
});

test('Preferred countries stays visible in the summary with a fallback when it is not part of the flow', () => {
  const ctx = studentContext();
  const preferredRow = (profile: StudentProfile) => counsellingSummary(profile, ctx)
    .find((section) => section.title === 'Study plans')
    ?.rows.find((row) => row.label === 'Preferred countries');

  const blank = preferredRow(emptyCounsellingProfile());
  assert.equal(blank?.value, OPEN_TO_SUGGESTIONS);
  assert.equal(blank?.stepId, undefined);

  const india = answer(emptyCounsellingProfile(), 'flow:destination', { value: 'India' }, ctx);
  const indiaRow = preferredRow(india);
  assert.equal(indiaRow?.value, OPEN_TO_SUGGESTIONS);
  assert.equal(indiaRow?.stepId, undefined);

  const abroad = answer(emptyCounsellingProfile(), 'flow:destination', { value: 'Abroad' }, ctx);
  assert.equal(preferredRow(abroad)?.value, OPEN_TO_SUGGESTIONS);
  assert.equal(preferredRow(abroad)?.stepId, 'flow:countries');

  const chosen = answer(abroad, 'flow:countries', { values: ['Canada', 'Germany'], value: 'Canada, Germany' }, ctx);
  assert.equal(preferredRow(chosen)?.value, 'Canada, Germany');
  assert.equal(preferredRow(chosen)?.stepId, 'flow:countries');
  const countriesStep = buildCounsellingPlan(chosen, ctx).find((step) => step.id === 'flow:countries');
  assert.deepEqual(countriesStep?.selectedValues?.(chosen), ['Canada', 'Germany']);
  assert.equal(countriesStep?.answerText?.(chosen), 'Canada, Germany');

  const both = answer(emptyCounsellingProfile(), 'flow:destination', { value: 'Both' }, ctx);
  const bothChosen = answer(both, 'flow:countries', { values: ['United Kingdom'], value: 'United Kingdom' }, ctx);
  assert.equal(preferredRow(bothChosen)?.value, 'United Kingdom');
  assert.equal(preferredRow(bothChosen)?.stepId, 'flow:countries');
});

test('progress card derives the question number, total and percentage from one progress value', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'India' }, ctx);
  profile = answer(profile, 'flow:level', { value: "Master's" }, ctx);
  profile = answer(profile, 'flow:course', { value: 'Computer Science' }, ctx);
  const progress = getCounsellingProgress(profile, ctx);
  const display = counsellingProgressDisplay(progress);

  assert.equal(display.total, buildCounsellingPlan(profile, ctx).length);
  assert.equal(display.answered, progress.answered);
  assert.equal(display.questionNumber, Math.min(progress.answered + 1, progress.total));
  assert.equal(display.percent, Math.round((progress.answered / progress.total) * 100));
  assert.match(display.heading, new RegExp(`^Question ${display.questionNumber} of ${display.total}$`));
  assert.equal(display.summary, `${display.percent}% complete · ${display.answered} answered`);
  assert.equal(display.ariaValueText, `${display.answered} of ${display.total} questions answered (${display.percent}%)`);

  const eighteenOfTwentyTwo = counsellingProgressDisplay({ answered: 18, total: 22, percent: 82, nextStepId: 'flow:example', phase: 'review' });
  assert.equal(eighteenOfTwentyTwo.heading, 'Question 19 of 22');
  assert.equal(eighteenOfTwentyTwo.summary, '82% complete · 18 answered');
  assert.equal(eighteenOfTwentyTwo.ariaValueText, '18 of 22 questions answered (82%)');

  const complete = counsellingProgressDisplay({ answered: 20, total: 20, percent: 100, nextStepId: null, phase: 'review' });
  assert.equal(complete.heading, 'Plan complete');
  assert.equal(complete.summary, '100% complete · 20 answered');

  const editing = counsellingProgressDisplay({ answered: 20, total: 20, percent: 100, nextStepId: null, phase: 'review' }, { editing: true, complete: false });
  assert.equal(editing.heading, 'Editing an earlier answer');
  assert.equal(editing.summary, '100% complete · 20 answered');
});

test('a parent perspective asks for parent details before the student name', () => {
  const ctx = studentContext({ role: 'parent' });
  let profile = emptyCounsellingProfile();

  assert.equal(nextStep(profile, ctx)?.id, 'flow:parent-name');
  profile = answer(profile, 'flow:parent-name', { value: 'Meera Rao' }, ctx);
  assert.equal(nextStep(profile, ctx)?.id, 'flow:parent-relationship');
  profile = answer(profile, 'flow:parent-relationship', { value: 'Mother' }, ctx);
  assert.equal(nextStep(profile, ctx)?.id, 'flow:student-name');

  const summary = counsellingSummary(profile, ctx);
  const aboutRows = summary.find((section) => section.title === 'About you')?.rows ?? [];
  assert.ok(aboutRows.some((row) => row.label === 'Parent name' && row.value === 'Meera Rao'));
  assert.ok(aboutRows.some((row) => row.label === 'Relationship' && row.value === 'Mother'));
});

test('stored profiles keep optional questions open and preserve new fields', () => {
  const raw: Partial<StudentProfile> = {
    destination: 'Abroad',
    location: 'Canada, Germany',
    preferredCountries: ['Canada', 'Germany'],
    studentName: 'Asha Rao',
    preferredIntake: 'Next academic year',
    level: "Master's",
    course: 'Computer Science',
    onboardingAnswers: {},
  };
  const profile = prepareCounsellingProfile(raw);
  assert.deepEqual(profile.preferredCountries, ['Canada', 'Germany']);
  assert.equal(profile.preferredIntake, 'Next academic year');
  assert.equal(profile.accommodationSkipped, false);
  assert.equal(profile.specializationSkipped, false);
  assert.equal(profile.totalBudgetSkipped, false);
  assert.equal(profile.scholarshipAnswered, false);
});

function memoryStorage(): StorageLike & { dump: Map<string, string> } {
  const dump = new Map<string, string>();
  return {
    dump,
    getItem: (key) => dump.get(key) ?? null,
    setItem: (key, value) => { dump.set(key, value); },
    removeItem: (key) => { dump.delete(key); },
  };
}

test('guest progress survives a refresh through browser storage', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'Abroad' }, ctx);
  profile = answer(profile, 'flow:countries', { values: ['Canada'], value: 'Canada' }, ctx);

  const storage = memoryStorage();
  const state: CounsellingPersistedState = {
    version: 2,
    mode: 'guest',
    role: 'student',
    profile,
    conversation: [
      { id: 1, role: 'juno', text: 'Hi, I am Juno.' },
      { id: 2, role: 'user', text: 'Canada', step: 'flow:countries' },
    ],
    completed: false,
    savedCollegeIds: ['portal-1'],
    comparedCollegeIds: ['portal-1'],
    recommendationIds: ['portal-1'],
    updatedAt: Date.now(),
  };
  saveCounsellingState(state, storage);
  mirrorGuestCounsellingState(state, storage);

  const restored = readCounsellingState(storage);
  assert.ok(restored);
  assert.equal(restored?.profile.studentName, 'Asha Rao');
  assert.equal(restored?.profile.preferredIntake, '');
  assert.equal(restored?.conversation.length, 2);
  assert.deepEqual(restored?.savedCollegeIds, ['portal-1']);
  assert.equal(nextStep(restored!.profile, ctx)?.id, 'flow:level');

  const guestProfile = readStoredCounsellingProfile(storage);
  assert.equal(guestProfile?.destination, 'Abroad');
  assert.deepEqual(guestProfile?.preferredCountries, ['Canada']);
});

test('editing an earlier answer never duplicates the question list', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'India' }, ctx);
  profile = answer(profile, 'flow:level', { value: "Bachelor's" }, ctx);
  profile = answer(profile, 'flow:course', { value: 'Engineering' }, ctx);

  const before = buildCounsellingPlan(profile, ctx).map((step) => step.id);
  assert.equal(new Set(before).size, before.length, 'step ids are unique');

  const edited = answer(profile, 'flow:destination', { value: 'Abroad' }, ctx);
  const after = buildCounsellingPlan(edited, ctx).map((step) => step.id);
  assert.equal(new Set(after).size, after.length);
  assert.ok(after.includes('flow:countries'));
  assert.equal(edited.course, 'Engineering', 'later answers survive an edit');
});

test('editing the programme level resets the old course and specialisation branch', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'Abroad' }, ctx);
  profile = answer(profile, 'flow:countries', { values: ['Canada'], value: 'Canada' }, ctx);
  profile = answer(profile, 'flow:level', { value: "Master's" }, ctx);
  profile = answer(profile, 'flow:course', { value: 'Computer Science' }, ctx);
  profile = answer(profile, 'flow:specialization', { value: 'Artificial Intelligence' }, ctx);

  const edited = applyCounsellingEdit(profile, 'flow:level', { value: 'MBA' }, ctx);
  assert.equal(edited.ok, true);
  if (!edited.ok) return;

  assert.equal(edited.profile.level, 'MBA');
  assert.equal(edited.profile.course, '', 'the Master\'s course does not silently carry into an MBA');
  assert.equal(edited.profile.specialization, '');
  assert.equal(edited.profile.destination, 'Abroad', 'unrelated answers are preserved');
  assert.deepEqual(edited.profile.preferredCountries, ['Canada']);
  assert.ok(edited.clearedStepIds.includes('flow:course'));
  assert.ok(edited.clearedStepIds.includes('flow:specialization'));
  assert.equal(edited.nextStepId, 'flow:course');
  assert.ok(buildCounsellingPlan(edited.profile, ctx).some((step) => step.id === 'flow:course' && !step.isAnswered(edited.profile)));
});

test('editing the course resets only its dependent specialisation', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'India' }, ctx);
  profile = answer(profile, 'flow:level', { value: "Master's" }, ctx);
  profile = answer(profile, 'flow:course', { value: 'Computer Science' }, ctx);
  profile = answer(profile, 'flow:specialization', { value: 'Artificial Intelligence' }, ctx);
  profile = answer(profile, 'flow:tuition-budget', { value: '500000', currency: 'INR' }, ctx);

  const edited = applyCounsellingEdit(profile, 'flow:course', { value: 'Management' }, ctx);
  assert.equal(edited.ok, true);
  if (!edited.ok) return;

  assert.equal(edited.profile.course, 'Management');
  assert.equal(edited.profile.specialization, '');
  assert.equal(edited.profile.level, "Master's", 'the level is upstream and stays');
  assert.equal(edited.profile.budget, 500000, 'the budget is unrelated and stays');
  assert.deepEqual(edited.clearedStepIds.filter((id) => id !== 'flow:specialization'), []);
  assert.equal(edited.nextStepId, 'flow:specialization');
});

test('editing the destination resets country answers and keeps the rest of the plan', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'Abroad' }, ctx);
  profile = answer(profile, 'flow:countries', { values: ['Canada', 'Germany'], value: 'Canada, Germany' }, ctx);
  profile = answer(profile, 'flow:level', { value: "Master's" }, ctx);

  const edited = applyCounsellingEdit(profile, 'flow:destination', { value: 'India' }, ctx);
  assert.equal(edited.ok, true);
  if (!edited.ok) return;

  assert.equal(edited.profile.location, 'Open to suggestions');
  assert.deepEqual(edited.profile.preferredCountries, []);
  assert.equal(edited.profile.level, "Master's", 'downstream answers that still apply are preserved');
  assert.ok(edited.clearedStepIds.includes('flow:countries'));
  // A Bachelor's/Master's level now asks for the degree before the field, so
  // the old broad course list cannot silently decide the pathway.
  assert.equal(edited.nextStepId, 'flow:degree', 'the plan continues from the current unanswered question');
});

test('editing a later answer keeps the completed plan and refreshes its summary', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  let guard = 0;
  while (true) {
    const step = nextStep(profile, ctx);
    if (!step) break;
    const input = step.id === 'flow:destination' ? { value: 'Abroad' } : defaultInput(step);
    profile = answer(profile, step.id, input, ctx);
    guard += 1;
    if (guard > 120) assert.fail('the conversation did not converge');
  }
  assert.equal(isCounsellingComplete(profile, ctx), true);

  const edited = applyCounsellingEdit(profile, 'flow:tuition-budget', { value: '750000', currency: 'INR' }, ctx);
  assert.equal(edited.ok, true);
  if (!edited.ok) return;

  assert.equal(isCounsellingComplete(edited.profile, ctx), true);
  assert.equal(edited.clearedStepIds.length, 0, 'a budget edit does not invalidate later answers');
  assert.equal(edited.nextStepId, null);
  assert.equal(edited.profile.studentName, profile.studentName);
  assert.equal(edited.profile.level, profile.level);
  assert.equal(edited.profile.specialization, profile.specialization);
  const budgetRow = counsellingSummary(edited.profile, ctx)
    .flatMap((section) => section.rows)
    .find((row) => row.label === 'Annual tuition budget');
  assert.match(budgetRow?.value ?? '', /7,50,000/);
});

test('editing the level removes academic answers from the old pathway', () => {
  const ctx = studentContext();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'India' }, ctx);
  profile = answer(profile, 'flow:level', { value: "Bachelor's" }, ctx);
  profile = answer(profile, 'flow:course', { value: 'Computer Science' }, ctx);
  profile = answer(profile, 'flow:specialization', { value: '', skipped: true }, ctx);
  profile = advanceTo(profile, 'flow:onboarding:currentQualification', ctx);
  profile = answer(profile, 'flow:onboarding:currentQualification', { value: 'Class 12' }, ctx);
  profile = advanceTo(profile, 'flow:onboarding:class12Percentage', ctx);
  profile = answer(profile, 'flow:onboarding:class12Percentage', { value: '88%' }, ctx);
  assert.equal(profile.onboardingAnswers?.class12Percentage, '88%');

  const edited = applyCounsellingEdit(profile, 'flow:level', { value: "Master's" }, ctx);
  assert.equal(edited.ok, true);
  if (!edited.ok) return;

  assert.equal(edited.profile.onboardingAnswers?.class12Percentage, undefined);
  assert.equal(edited.profile.onboardingAnswers?.class12Board, undefined);
  assert.ok(edited.clearedStepIds.includes('flow:onboarding:class12Percentage'));
  const nextPlan = buildCounsellingPlan(edited.profile, ctx);
  assert.ok(nextPlan.some((step) => step.id === 'flow:onboarding:bachelorDegree'));
  assert.equal(nextPlan.some((step) => step.id.startsWith('flow:onboarding:class12')), false);
  assert.equal(edited.profile.course, 'Computer Science', 'the course field still applies to a Master\'s');
});
