// ============================================================================
// ASK JUNO — "Your plan so far" section progress
// ============================================================================
// The card reports "X of 7 answered". Only genuine answers may count; opening a
// section never moves the number, informational or unasked sections never count,
// and the seven sections must stay in the documented order.
// ============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  emptyCounsellingProfile,
  type CounsellingAnswerInput,
  type CounsellingContext,
} from '../src/lib/counsellingFlow.ts';
import { buildDiscoveryPlan, nextStepInPlan } from '../src/lib/stageOneFlow.ts';
import { UNKNOWN_REQUIREMENTS } from '../src/lib/onboardingEngine.ts';
import {
  HOW_MATCHING_WORKS_TITLE,
  PLAN_SECTION_TITLES,
  planSectionProgress,
} from '../src/lib/planSections.ts';
import type { StudentProfile } from '../src/types.ts';

function context(): CounsellingContext {
  return {
    role: 'student',
    countries: ['United States', 'United Kingdom', 'Canada', 'Germany'],
    requirements: UNKNOWN_REQUIREMENTS,
    fxRates: { INR: 1, USD: 83.5, EUR: 90, GBP: 100, CAD: 61, AUD: 55 },
  };
}

function answer(profile: StudentProfile, stepId: string, input: CounsellingAnswerInput, ctx: CounsellingContext) {
  const step = buildDiscoveryPlan(profile, ctx).find((item) => item.id === stepId);
  assert.ok(step, `${stepId} must be in the discovery plan`);
  const result = step.apply(profile, input, ctx);
  assert.ok(result.ok, `${stepId} refused ${JSON.stringify(input)}`);
  return (result as { ok: true; profile: StudentProfile }).profile;
}

test('the card lists the seven sections in the requested order', () => {
  assert.deepEqual([...PLAN_SECTION_TITLES], [
    'About you',
    'Study plans',
    'Academics',
    'English proficiency',
    'Budget and funding',
    'Priorities',
    'How matching works',
  ]);
});

test('a new plan shows 0 of 7 answered', () => {
  const ctx = context();
  const profile = emptyCounsellingProfile();
  const plan = buildDiscoveryPlan(profile, ctx);
  const progress = planSectionProgress(plan, profile);

  assert.equal(progress.answered, 0);
  assert.equal(progress.total, 7);
  assert.deepEqual(
    PLAN_SECTION_TITLES.filter((title) => progress.sections[title].answered),
    [],
  );
  // Nothing is answered, but the question counts still describe the live plan.
  assert.ok(progress.sections['Study plans'].questionCount > 0);
  assert.equal(progress.sections['Study plans'].answered, false);
});

test('only answered questions move the count', () => {
  const ctx = context();
  let profile = emptyCounsellingProfile();
  const before = planSectionProgress(buildDiscoveryPlan(profile, ctx), profile);
  assert.equal(before.answered, 0);

  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  const afterName = planSectionProgress(buildDiscoveryPlan(profile, ctx), profile);
  assert.equal(afterName.answered, 1, 'the name answer counts its own section only');
  assert.equal(afterName.sections['About you'].answered, true);
  assert.equal(afterName.sections['Study plans'].answered, false);
  assert.equal(afterName.sections[HOW_MATCHING_WORKS_TITLE].answered, false);

  // Reading the same state twice never invents progress (opening a section is not an answer).
  const repeated = planSectionProgress(buildDiscoveryPlan(profile, ctx), profile);
  assert.deepEqual(repeated, afterName);

  profile = answer(profile, 'flow:destination', { value: 'Abroad' }, ctx);
  const afterDestination = planSectionProgress(buildDiscoveryPlan(profile, ctx), profile);
  assert.equal(afterDestination.answered, 2);
  assert.equal(afterDestination.sections['Study plans'].answered, true);
});

test('a finished plan counts only the sections that collected answers', () => {
  const ctx = context();
  let profile = emptyCounsellingProfile();
  for (let guard = 0; guard < 60; guard += 1) {
    const plan = buildDiscoveryPlan(profile, ctx);
    const step = nextStepInPlan(plan, profile);
    if (!step) break;
    const input: CounsellingAnswerInput =
      step.kind === 'single'
        ? { value: step.options?.[0]?.value ?? 'Yes' }
        : step.kind === 'multi'
          ? { values: [step.options?.[0]?.value ?? 'Yes'] }
          : step.format === 'score'
            ? { value: '78' }
            : step.kind === 'text'
              ? { value: 'Asha Rao' }
              : { value: '78' };
    const result = step.apply(profile, input, ctx);
    assert.ok(result.ok, `${step.id} refused the default answer`);
    profile = (result as { ok: true; profile: StudentProfile }).profile;
  }
  const plan = buildDiscoveryPlan(profile, ctx);
  assert.equal(nextStepInPlan(plan, profile), null, 'the plan is complete');

  const progress = planSectionProgress(plan, profile);
  // Stage 1 asks nothing for English proficiency or Priorities, and the
  // explainer is informational, so those three never count — not even at the end.
  assert.equal(progress.answered, 4);
  assert.equal(progress.total, 7, 'the denominator is always the seven sections');
  assert.deepEqual(
    PLAN_SECTION_TITLES.filter((title) => progress.sections[title].answered),
    ['About you', 'Study plans', 'Academics', 'Budget and funding'],
  );
  assert.equal(progress.sections[HOW_MATCHING_WORKS_TITLE].answered, false);
  assert.equal(progress.sections[HOW_MATCHING_WORKS_TITLE].questionCount, 0, 'it asks no questions');
  assert.equal(progress.sections['English proficiency'].questionCount, 0);
  assert.equal(progress.sections.Priorities.questionCount, 0);
});
