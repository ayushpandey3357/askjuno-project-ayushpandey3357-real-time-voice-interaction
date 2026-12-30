// Server-rendered markup checks for the three-stage journey screens.
//
// These assert the promises a UI-only build has to keep: the price is proposed,
// nothing claims a completed payment, upload, assessment, booking or report,
// and every reviewer-generated field is labelled as pending.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { emptyCounsellingProfile } from '../src/lib/counsellingFlow.ts';
import type { StudentProfile } from '../src/types.ts';

const vite = await createServer({
  configFile: false,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true },
});

test.after(async () => {
  await vite.close();
});

const FORBIDDEN = [
  /payment (successful|complete|completed|received)/i,
  /already paid/i,
  /booking confirmed/i,
  /session is confirmed/i,
  /uploaded successfully/i,
  /report has been generated/i,
  /your score is/i,
];

function assertHonest(html: string, label: string) {
  const text = html
    .replace(/<[^>]+>/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !/\b(not|no|nothing|never|cannot|isn't|won't)\b/i.test(sentence))
    .join(' ');
  for (const rule of FORBIDDEN) {
    assert.equal(text.match(rule), null, `${label}: forbidden claim ${rule}`);
  }
}

function profile(overrides: Partial<StudentProfile> = {}): StudentProfile {
  return {
    ...emptyCounsellingProfile(),
    studentName: 'Asha Rao',
    destination: 'Abroad',
    level: "Master's",
    course: 'Engineering',
    ...overrides,
  } as StudentProfile;
}

async function load<T = Record<string, unknown>>(path: string): Promise<T> {
  return (await vite.ssrLoadModule(path)) as T;
}

const noop = () => {};

function render(element: Parameters<typeof renderToStaticMarkup>[0]) {
  return renderToStaticMarkup(element);
}

// --------------------------------------------------------------------- nav

test('the journey nav marks the current step and shows locked stages', async () => {
  const { JourneyNav } = await load('/src/components/journey/JourneyNav.tsx');
  const html = render(
    createElement(JourneyNav, {
      tab: 'evaluate',
      onTabChange: noop,
      statuses: { discover: 'complete', evaluate: 'in-progress', plan: 'locked' },
      completedStages: 1,
    }),
  );
  assert.match(html, /Three-stage journey/);
  assert.match(html, /aria-current="step"/);
  assert.match(html, /Journey overview/);
  assert.match(html, /1 of 3 stages complete/);
  assert.match(html, /Discover/);
  assert.match(html, /Evaluate/);
  assert.match(html, /Plan/);
  assert.match(html, /Locked/);
  assert.match(html, /Completed/);
  assertHonest(html, 'nav');
});

// ---------------------------------------------------------------- dashboard

test('the dashboard presents all three stages, their prices and the payment position', async () => {
  const { JourneyDashboard } = await load('/src/components/journey/JourneyDashboard.tsx');
  const html = render(
    createElement(JourneyDashboard, {
      profile: profile(),
      statuses: { discover: 'complete', evaluate: 'in-progress', plan: 'locked' },
      discoverPercent: 100,
      stageTwo: {
        answered: 3,
        required: 10,
        total: 10,
        optional: 4,
        optionalAnswered: 1,
        percent: 30,
        complete: false,
        missingLabels: ['CV readiness'],
      },
      stageThree: {
        answered: 0,
        total: 3,
        percent: 0,
        complete: false,
        missingLabels: ['Session focus areas'],
      },
      onOpenStage: noop,
    }),
  );
  assert.match(html, /₹9/);
  assert.match(html, /₹1,999/);
  assert.match(html, /₹2,999/);
  assert.match(html, /University Match Report/);
  assert.match(html, /Profile Strength Assessment/);
  assert.match(html, /One-to-One Admission Strategy/);
  assert.match(html, /No payment is connected/i);
  assert.match(html, /3 of 10 required answers/);
  assert.match(html, /What each stage costs \(proposed\)/i);
  assert.match(html, /Your answers stay yours/i);
  assertHonest(html, 'dashboard');
});

test('a locked stage on the dashboard does not look finished', async () => {
  const { JourneyDashboard } = await load('/src/components/journey/JourneyDashboard.tsx');
  const html = render(
    createElement(JourneyDashboard, {
      profile: profile(),
      statuses: { discover: 'complete', evaluate: 'in-progress', plan: 'locked' },
      discoverPercent: 100,
      stageTwo: {
        answered: 6,
        required: 10,
        total: 10,
        optional: 4,
        optionalAnswered: 2,
        percent: 60,
        complete: false,
        missingLabels: ['CV readiness'],
      },
      stageThree: {
        answered: 3,
        total: 3,
        percent: 100,
        complete: true,
        missingLabels: [],
      },
      onOpenStage: noop,
    }),
  );
  assert.match(html, /3 of 3 preferences saved on this device/);
  assert.match(html, /bg-neutral-300/, 'a saved draft in a locked stage uses the neutral bar');
});

// ------------------------------------------------------------------ stage 2

test('Stage 2 presents ₹1,999, the questionnaire, the checklist and a labelled report', async () => {
  const { StageTwoEvaluate } = await load('/src/components/journey/StageTwoEvaluate.tsx');
  const html = render(
    createElement(StageTwoEvaluate, {
      profile: profile(),
      draft: { version: 1, answers: {}, multi: {}, files: {}, updatedAt: '2026-12-02T00:00:00.000Z' },
      onChange: noop,
      documents: [],
      libraryState: 'ready',
      isGuest: false,
      statuses: { discover: 'complete', evaluate: 'in-progress', plan: 'locked' },
      discoverComplete: true,
      onOpenStage: noop,
      onPendingAction: noop,
    }),
  );
  assert.match(html, /₹1,999/);
  assert.match(html, /proposed/i);
  assert.match(html, /15.minute/i);
  assert.match(html, /Assessment purchase is not connected|How purchase will work/);
  // questionnaire
  assert.match(html, /English proficiency test status/);
  assert.match(html, /Internships, projects and research/);
  assert.match(html, /CV \/ resume readiness/);
  assert.match(html, /SOP \/ personal statement readiness/);
  assert.match(html, /How confident do you feel/);
  // checklist: real state, no upload claim
  assert.match(html, /Academic transcripts/);
  assert.match(html, /Uploads are not connected in this build/);
  assert.match(html, /Choose file/);
  // report
  assert.match(html, /Awaiting expert review/i);
  assert.match(html, /Next steps/);
  assertHonest(html, 'stage two');
});

test('Stage 2 tells a guest that the document library could not be checked', async () => {
  const { StageTwoEvaluate } = await load('/src/components/journey/StageTwoEvaluate.tsx');
  const html = render(
    createElement(StageTwoEvaluate, {
      profile: profile(),
      draft: { version: 1, answers: {}, multi: {}, files: {}, updatedAt: '2026-12-02T00:00:00.000Z' },
      onChange: noop,
      documents: null,
      libraryState: 'unavailable',
      isGuest: true,
      statuses: { discover: 'complete', evaluate: 'in-progress', plan: 'locked' },
      discoverComplete: true,
      onOpenStage: noop,
      onPendingAction: noop,
    }),
  );
  assert.match(html, /Sign in|not connected/i);
  assert.doesNotMatch(html, /uploaded successfully/i);
  assertHonest(html, 'stage two guest');
});

test('Stage 2 stays closed until discovery is finished', async () => {
  const { StageTwoEvaluate } = await load('/src/components/journey/StageTwoEvaluate.tsx');
  const html = render(
    createElement(StageTwoEvaluate, {
      profile: profile(),
      draft: { version: 1, answers: {}, multi: {}, files: {}, updatedAt: '2026-12-02T00:00:00.000Z' },
      onChange: noop,
      documents: [],
      libraryState: 'ready',
      isGuest: false,
      statuses: { discover: 'in-progress', evaluate: 'locked', plan: 'locked' },
      discoverComplete: false,
      onOpenStage: noop,
      onPendingAction: noop,
    }),
  );
  assert.match(html, /Finish Stage 1 to open the assessment/);
  assert.match(html, /Finish discovery first/);
  assertHonest(html, 'stage two locked');
});

// ------------------------------------------------------------------ stage 3

test('Stage 3 presents ₹2,999, the preferences, demonstration slots and the strategy layout', async () => {
  const { StageThreePlan } = await load('/src/components/journey/StageThreePlan.tsx');
  const html = render(
    createElement(StageThreePlan, {
      profile: profile(),
      draft: {
        version: 1,
        focusAreas: [],
        decisionMakers: '',
        slot: '',
        notes: '',
        updatedAt: '2026-12-02T00:00:00.000Z',
      },
      onChange: noop,
      statuses: { discover: 'complete', evaluate: 'complete', plan: 'available' },
      onOpenStage: noop,
      onPendingAction: noop,
    }),
  );
  assert.match(html, /₹2,999/);
  assert.match(html, /45.60.minute|45–60/);
  assert.match(html, /What should the session focus on/);
  assert.match(html, /Session focus areas/);
  assert.match(html, /parents or decision-makers/i);
  assert.match(html, /These times are examples|Demonstration/i);
  assert.match(html, /Awaiting counsellor/i);
  assert.match(html, /Priority universities/);
  assert.match(html, /Application timeline/);
  assert.match(html, /Funding and scholarship actions/);
  assert.match(html, /Required documents/);
  assert.match(html, /Action items/);
  assert.match(html, /Responsible person/);
  assert.match(html, /Target dates/);
  assert.match(html, /Admission Strategy Summary/);
  assertHonest(html, 'stage three');
});

test('Stage 3 asks for Stage 2 before opening the booking form', async () => {
  const { StageThreePlan } = await load('/src/components/journey/StageThreePlan.tsx');
  const html = render(
    createElement(StageThreePlan, {
      profile: profile(),
      draft: {
        version: 1,
        focusAreas: [],
        decisionMakers: '',
        slot: '',
        notes: '',
        updatedAt: '2026-12-02T00:00:00.000Z',
      },
      onChange: noop,
      statuses: { discover: 'complete', evaluate: 'in-progress', plan: 'locked' },
      onOpenStage: noop,
      onPendingAction: noop,
    }),
  );
  assert.match(html, /Finish Stage 2 to open the strategy session/);
  assert.match(html, /Go to the assessment/);
  assertHonest(html, 'stage three locked');
});

test('the pending-action dialog states that nothing was charged or booked', async () => {
  const { PendingActionDialog } = await load('/src/components/journey/primitives.tsx');
  const html = render(
    createElement(PendingActionDialog, {
      open: true,
      title: 'Booking and payment are not connected',
      description: 'No session has been requested, held or confirmed.',
      points: ['No card is charged and no expert has been assigned.'],
      footnote: 'When scheduling and payments are connected this becomes the request step.',
      onClose: noop,
    }),
  );
  assert.match(html, /role="dialog"/);
  assert.match(html, /Pending integration/);
  assert.match(html, /No session has been requested, held or confirmed/i);
  assertHonest(html, 'pending dialog');
});
