// ============================================================================
// ASK JUNO — journey timeline (right-hand progress panel)
// ============================================================================
// The panel must reflect the live plan: the section holding the current
// question is "current", earlier sections are "complete", later ones are
// "upcoming", and the match report only completes with the whole plan.
// ============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  emptyCounsellingProfile,
  type CounsellingAnswerInput,
  type CounsellingContext,
} from '../src/lib/counsellingFlow.ts';
import { buildDiscoveryPlan, buildJourneyPlan, nextStepInPlan } from '../src/lib/stageOneFlow.ts';
import { UNKNOWN_REQUIREMENTS } from '../src/lib/onboardingEngine.ts';
import { journeySectionLabels, journeyTimeline } from '../src/lib/journeyTimeline.ts';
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

const states = (sections: ReturnType<typeof journeyTimeline>) => sections.map((section) => section.state);

test('the discovery timeline lists the five Stage 1 sections', () => {
  assert.deepEqual(journeySectionLabels('discover'), [
    'Your details',
    'Study plans',
    'Academics & marks',
    'Budget & funding',
    'Match report',
  ]);
  assert.deepEqual(journeySectionLabels('full'), [
    'Study information',
    'Study preferences',
    'Further details',
    'Recommendations',
  ]);
});

test('a fresh plan marks the first section current and the rest upcoming', () => {
  const ctx = context();
  const profile = emptyCounsellingProfile();
  const plan = buildDiscoveryPlan(profile, ctx);
  const first = nextStepInPlan(plan, profile);
  const sections = journeyTimeline(plan, profile, { variant: 'discover', activeStepId: first?.id ?? null });

  assert.deepEqual(states(sections), ['current', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
  assert.equal(sections[0].answered, 0);
  assert.ok(sections[0].total > 0, 'the current section counts real questions');
  assert.ok(sections[4].total === 0, 'the match report is not a question');
});

test('the marker advances as questions are answered', () => {
  const ctx = context();
  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' }, ctx);
  profile = answer(profile, 'flow:destination', { value: 'Abroad' }, ctx);
  profile = answer(profile, 'flow:level', { value: "Bachelor's" }, ctx);
  profile = answer(profile, 'flow:course', { value: 'Engineering' }, ctx);

  const plan = buildDiscoveryPlan(profile, ctx);
  const next = nextStepInPlan(plan, profile);
  const sections = journeyTimeline(plan, profile, { variant: 'discover', activeStepId: next?.id ?? null });

  // The answered "about you" questions are behind us, the study-plan questions are live.
  assert.equal(sections[0].state, 'complete');
  assert.equal(sections[0].answered, sections[0].total);
  assert.equal(sections[1].state, 'current');
  assert.equal(sections[2].state, 'upcoming');
  assert.equal(sections[4].state, 'upcoming', 'the match report is not complete yet');
});

test('a finished plan marks every section complete, including the match report', () => {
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
  assert.equal(nextStepInPlan(plan, profile), null, 'the plan really is complete');

  const sections = journeyTimeline(plan, profile, { variant: 'discover', activeStepId: null });
  assert.deepEqual(states(sections), ['complete', 'complete', 'complete', 'complete', 'complete']);
  assert.equal(sections[0].answered, sections[0].total);
});

test('the full-plan timeline groups the longer plan into four sections', () => {
  const ctx = context();
  const profile = emptyCounsellingProfile();
  const plan = buildJourneyPlan('full', profile, ctx);
  const first = nextStepInPlan(plan, profile);
  const sections = journeyTimeline(plan, profile, { variant: 'full', activeStepId: first?.id ?? null });

  assert.deepEqual(sections.map((section) => section.label), [
    'Study information',
    'Study preferences',
    'Further details',
    'Recommendations',
  ]);
  assert.equal(sections[0].state, 'current');
  assert.ok(sections.slice(1).every((section) => section.state === 'upcoming'));
});
