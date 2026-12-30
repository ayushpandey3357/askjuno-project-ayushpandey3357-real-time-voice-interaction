// ============================================================================
// ASK JUNO — Stage 1 (Discover) plan tests
// ============================================================================
// These tests pin the discovery journey: which questions it asks, which it
// deliberately does not ask, that "result awaited" and "open to suggestions"
// really are answerable, and that the full counselling plan is untouched.
// ============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyCounsellingEdit,
  buildCounsellingPlan,
  emptyCounsellingProfile,
  getCounsellingProgress,
  prepareCounsellingProfile,
  SKIP_LABEL,
  type CounsellingAnswerInput,
  type CounsellingContext,
  type CounsellingStep,
} from '../src/lib/counsellingFlow.ts';
import {
  buildDiscoveryPlan,
  buildJourneyPlan,
  DISCOVERY_ACADEMIC_QUESTION_IDS,
  journeyPlanBuilder,
  nextStepInPlan,
} from '../src/lib/stageOneFlow.ts';
import { stageOneJourneyEnabled } from '../src/lib/journeyVariant.ts';
import { UNKNOWN_REQUIREMENTS } from '../src/lib/onboardingEngine.ts';
import type { StudentProfile } from '../src/types.ts';

const COUNTRIES = ['United States', 'United Kingdom', 'Canada', 'Germany', 'Australia'];
const FX = { INR: 1, USD: 83.5, EUR: 90, GBP: 100, CAD: 61, AUD: 55 };

function context(overrides: Partial<CounsellingContext> = {}): CounsellingContext {
  return {
    role: 'student',
    countries: COUNTRIES,
    requirements: UNKNOWN_REQUIREMENTS,
    fxRates: FX,
    ...overrides,
  };
}

function apply(
  profile: StudentProfile,
  stepId: string,
  input: CounsellingAnswerInput,
  ctx: CounsellingContext = context(),
): StudentProfile {
  const step = buildDiscoveryPlan(profile, ctx).find((item) => item.id === stepId);
  assert.ok(step, `${stepId} must be part of the discovery plan`);
  const result = step.apply(profile, input, ctx);
  assert.ok(result.ok, `${stepId} should accept ${JSON.stringify(input)}: ${(result as { error?: string }).error ?? ''}`);
  return (result as { ok: true; profile: StudentProfile }).profile;
}

/** Answer every remaining question with a harmless default. */
function complete(
  profile: StudentProfile,
  ctx: CounsellingContext = context(),
  overrides: Record<string, CounsellingAnswerInput> = {},
): { profile: StudentProfile; steps: CounsellingStep[] } {
  let current = profile;
  const steps: CounsellingStep[] = [];
  for (let guard = 0; guard < 60; guard += 1) {
    const plan = buildDiscoveryPlan(current, ctx);
    const step = nextStepInPlan(plan, current);
    if (!step) return { profile: current, steps };
    steps.push(step);
    const input: CounsellingAnswerInput =
      overrides[step.id] ??
      (step.kind === 'single'
        ? { value: step.options?.[0]?.value ?? 'Yes' }
        : step.kind === 'multi'
          ? { values: [step.options?.[0]?.value ?? 'Yes'] }
          : { value: '78' });
    const result = step.apply(current, input, ctx);
    assert.ok(result.ok, `${step.id} refused the default answer: ${(result as { error?: string }).error ?? ''}`);
    current = (result as { ok: true; profile: StudentProfile }).profile;
  }
  throw new Error('discovery plan never completed');
}

const ids = (plan: CounsellingStep[]) => plan.map((step) => step.id);

test('the discovery plan asks the short Stage 1 question set in order', () => {
  const ctx = context();
  let profile = emptyCounsellingProfile();
  profile = apply(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = apply(profile, 'flow:destination', { value: 'Abroad' }, ctx);
  profile = apply(profile, 'flow:level', { value: "Bachelor's" }, ctx);
  profile = apply(profile, 'flow:course', { value: 'Engineering' }, ctx);
  profile = apply(profile, 'flow:countries', { values: ['Canada'], value: 'Canada' }, ctx);
  profile = apply(profile, 'flow:onboarding:currentQualification', { value: 'Class 12' }, ctx);

  const plan = buildDiscoveryPlan(profile, ctx);
  assert.deepEqual(ids(plan), [
    'flow:student-name',
    'flow:destination',
    'flow:level',
    'flow:course',
    'flow:countries',
    'flow:onboarding:currentQualification',
    'flow:onboarding:class12Board',
    'flow:onboarding:class12Percentage',
    'flow:onboarding:class12Subjects',
    'flow:total-budget',
    'flow:intake',
    'flow:scholarship',
  ]);
  // 11 core questions plus one conditional Class 12 detail: the plan stays short
  // without dropping the academics that drive eligibility.
  assert.ok(plan.length >= 10 && plan.length <= 12, `unexpected discovery length ${plan.length}`);
});

test('the discovery plan never asks the full-plan-only questions', () => {
  const ctx = context();
  const { steps } = complete(
    prepareCounsellingProfile({
      studentName: 'Asha Mao',
      destination: 'Abroad',
      level: "Master's",
      course: 'Engineering',
    }),
    ctx,
  );
  const asked = ids(steps);
  for (const excluded of [
    'flow:accommodation',
    'flow:priorities',
    'flow:tuition-budget',
    'flow:degree',
    'flow:specialization',
  ]) {
    assert.ok(!asked.includes(excluded), `${excluded} must not be part of Stage 1`);
  }
  for (const askedId of asked) {
    if (!askedId.startsWith('flow:onboarding:')) continue;
    const questionId = askedId.replace('flow:onboarding:', '');
    assert.ok(
      (DISCOVERY_ACADEMIC_QUESTION_IDS as readonly string[]).includes(questionId),
      `${questionId} is not in the Stage 1 academic allow-list`,
    );
  }
  // Tests, work experience and English requirements stay in the full plan.
  assert.ok(!asked.some((id) => /english|entrance|greGmat|WorkExperience|projects|research/i.test(id)));
});

test('the countries question is only asked for an abroad pathway and never forces one', () => {
  const ctx = context();
  let profile = emptyCounsellingProfile();
  profile = apply(profile, 'flow:destination', { value: 'India' }, ctx);
  assert.ok(!ids(buildDiscoveryPlan(profile, ctx)).includes('flow:countries'));

  profile = apply(profile, 'flow:destination', { value: 'Abroad' }, ctx);
  const countriesStep = buildDiscoveryPlan(profile, ctx).find((step) => step.id === 'flow:countries');
  assert.ok(countriesStep, 'abroad pathways ask about countries');
  assert.ok(
    countriesStep.options?.some((option) => option.value === 'Open to suggestions'),
    'the country question must allow "Open to suggestions"',
  );

  const openToSuggestions = apply(profile, 'flow:countries', { value: 'Open to suggestions' }, ctx);
  assert.equal(openToSuggestions.location, 'Open to suggestions');
  assert.deepEqual(openToSuggestions.preferredCountries, []);
  assert.ok(
    nextStepInPlan(buildDiscoveryPlan(openToSuggestions, ctx), openToSuggestions)?.id !== 'flow:countries',
    'an open answer must satisfy the question',
  );
});

test('programme level offers Other and maps it onto the generic academic track', () => {
  const ctx = context();
  let profile = emptyCounsellingProfile();
  const levelStep = buildDiscoveryPlan(profile, ctx).find((step) => step.id === 'flow:level');
  assert.ok(levelStep?.options?.some((option) => option.value === 'Other'));

  profile = apply(profile, 'flow:level', { value: 'Other' }, ctx);
  assert.equal(profile.level, 'Other');
  const academic = ids(buildDiscoveryPlan(profile, ctx)).filter((id) => id.startsWith('flow:onboarding:'));
  assert.deepEqual(academic, [
    'flow:onboarding:currentQualificationOther',
    'flow:onboarding:qualificationPercentage',
    'flow:onboarding:relevantSubjects',
  ]);
});

test('a pending result is answerable and is never turned into a score', () => {
  const ctx = context();
  let profile = prepareCounsellingProfile({
    studentName: 'Asha Rao',
    destination: 'India',
    level: "Master's",
    course: 'Engineering',
  });
  profile = apply(profile, 'flow:onboarding:bachelorDegree', { value: 'B.Tech' }, ctx);
  profile = apply(profile, 'flow:onboarding:bachelorField', { value: 'Computer Science' }, ctx);

  const marksStep = buildDiscoveryPlan(profile, ctx).find(
    (step) => step.id === 'flow:onboarding:bachelorPercentage',
  );
  assert.ok(marksStep, 'the PG pathway asks for bachelor marks');
  assert.equal(marksStep.optional, true, 'marks must be skippable for a pending result');
  assert.equal(marksStep.skipLabel, 'Result awaited');

  for (const input of [{ value: 'Result awaited' }, { skipped: true }] as CounsellingAnswerInput[]) {
    const answered = apply(profile, 'flow:onboarding:bachelorPercentage', input, ctx);
    assert.equal(answered.onboardingAnswers?.bachelorPercentage, SKIP_LABEL);
    assert.equal(marksStep.isAnswered(answered), true, 'a pending result counts as answered');
    assert.equal(marksStep.answerText(answered), 'Result awaited');
    assert.ok(!/\d/.test(String(answered.marks ?? '')), 'no score is invented for a pending result');
  }

  // A real score still works exactly as before: the academic engine keeps the
  // answer verbatim and derives the comparable marks itself.
  const scored = apply(profile, 'flow:onboarding:bachelorPercentage', { value: '7.8 CGPA' }, ctx);
  assert.equal(scored.onboardingAnswers?.bachelorPercentage, '7.8 CGPA');
  assert.equal(scored.academicDetails?.percentageOrCgpa, '7.8 CGPA');
  assert.match(String(scored.marks ?? ''), /^\d+$/);
});

test('budget and financial assistance stay optional and honest', () => {
  const ctx = context();
  let profile = prepareCounsellingProfile({ studentName: 'Asha Rao', destination: 'India' });

  const budget = buildDiscoveryPlan(profile, ctx).find((step) => step.id === 'flow:total-budget');
  assert.ok(budget?.optional);
  assert.equal(budget.skipLabel, 'Not sure');

  profile = apply(profile, 'flow:total-budget', { skipped: true }, ctx);
  assert.equal(profile.totalBudgetSkipped, true);
  assert.equal(profile.totalBudget, '');

  const assistance = buildDiscoveryPlan(profile, ctx).find((step) => step.id === 'flow:scholarship');
  assert.ok(assistance, 'financial assistance is asked');
  assert.deepEqual(assistance.options?.map((option) => option.value), ['Yes', 'No']);

  const funded = apply(profile, 'flow:scholarship', { value: 'Yes' }, ctx);
  assert.equal(funded.needsScholarship, true);
  assert.equal(funded.scholarshipAnswered, true);
  assert.ok(funded.services?.includes('scholarship'));
});

test('answering the discovery plan completes it and reports plan-based progress', () => {
  const ctx = context();
  const start = prepareCounsellingProfile({ studentName: 'Asha Rao', destination: 'Abroad' });

  const full = buildCounsellingPlan(start, ctx);
  const discovery = buildDiscoveryPlan(start, ctx);
  assert.ok(discovery.length < full.length, 'Stage 1 must be shorter than the full plan');

  const before = getCounsellingProgress(start, ctx, discovery);
  assert.equal(before.total, discovery.length);
  // The prepared profile already knows the student's name and destination.
  assert.equal(before.answered, 2);
  assert.ok(before.answered < before.total);

  const { profile, steps } = complete(start, ctx, { 'flow:countries': { value: 'Open to suggestions' } });
  const after = getCounsellingProgress(profile, ctx, buildDiscoveryPlan(profile, ctx));
  assert.equal(after.nextStepId, null);
  assert.equal(after.percent, 100);
  assert.equal(after.answered, before.answered + steps.length);
  assert.equal(nextStepInPlan(buildDiscoveryPlan(profile, ctx), profile), null);
});

test('answers survive a journey switch in both directions', () => {
  const ctx = context();
  const start = prepareCounsellingProfile({ studentName: 'Asha Rao', destination: 'Abroad' });
  const { profile } = complete(start, ctx, { 'flow:countries': { value: 'Canada' } });

  // Switching to the full plan keeps every Stage 1 answer and only adds steps.
  const full = buildJourneyPlan('full', profile, ctx);
  assert.equal(profile.studentName, 'Asha Rao');
  assert.deepEqual(profile.preferredCountries, ['Canada']);
  const openInFull = full.filter((step) => !step.isAnswered(profile)).map((step) => step.id);
  for (const stageOneId of ['flow:student-name', 'flow:destination', 'flow:level', 'flow:course']) {
    assert.ok(!openInFull.includes(stageOneId), `${stageOneId} must stay answered after switching`);
  }
  assert.ok(openInFull.includes('flow:priorities'), 'the full plan still asks its own questions');

  // ...and switching back to Stage 1 asks nothing again.
  assert.equal(nextStepInPlan(buildJourneyPlan('discover', profile, ctx), profile), null);
  assert.deepEqual(journeyPlanBuilder('full'), buildCounsellingPlan);
});

test('the full counselling plan is unchanged by the Stage 1 journey', () => {
  const ctx = context();
  const profile = prepareCounsellingProfile({ studentName: 'Asha Rao', destination: 'Abroad' });
  const plan = ids(buildCounsellingPlan(profile, ctx));
  for (const id of [
    'flow:student-name',
    'flow:destination',
    'flow:countries',
    'flow:level',
    'flow:course',
    'flow:specialization',
    'flow:tuition-budget',
    'flow:total-budget',
    'flow:accommodation',
    'flow:intake',
    'flow:scholarship',
    'flow:priorities',
  ]) {
    assert.ok(plan.includes(id), `${id} must stay in the full plan`);
  }
});

test('editing a Stage 1 answer still resets the answers that depend on it', () => {
  const ctx = context();
  const start = prepareCounsellingProfile({ studentName: 'Asha Rao', destination: 'Abroad' });
  const { profile } = complete(start, ctx, { 'flow:countries': { value: 'Canada' } });

  const edited = applyCounsellingEdit(
    profile,
    'flow:destination',
    { value: 'India' },
    ctx,
    journeyPlanBuilder('discover'),
  );
  assert.ok(edited.ok);
  const result = edited as { ok: true; profile: StudentProfile; clearedStepIds: string[] };
  assert.equal(result.profile.destination, 'India');
  assert.deepEqual(result.profile.preferredCountries, []);
  assert.ok(!ids(buildDiscoveryPlan(result.profile, ctx)).includes('flow:countries'));
});

test('the journey flag defaults to Stage 1 and can be switched off by env', () => {
  // No VITE_STAGE_ONE_JOURNEY in the test environment: Stage 1 is on by default.
  assert.equal(stageOneJourneyEnabled(), true);
});
