// Three-stage journey model: prices, checklist rules, conditional fields,
// progress, stage status and the demonstration slots.
//
// The tests exist mainly to protect the promises the UI makes: prices are
// proposals, "uploaded" needs a real document record, "locked" is order of
// work (never payment) and nothing invents provider data.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOOKING_FOCUS_AREAS,
  CHECKLIST_DOCUMENTS,
  COUNTRY_WEBINAR,
  DECISION_MAKER_OPTIONS,
  DRAFT_NOTE,
  JOURNEY_STAGES,
  PROPOSED_PRICES,
  PROPOSED_PRICE_NOTE,
  SLOT_NOTE,
  STAGE_STATE_LABELS,
  STAGE_THREE_DRAFT_KEY,
  STAGE_TWO_DRAFT_KEY,
  assessFieldsFor,
  assessValueOf,
  checklistStates,
  demoSlotDays,
  documentRequirementFor,
  emptyStageThreeDraft,
  emptyStageTwoDraft,
  firstName,
  getStage,
  journeyStatuses,
  present,
  readStageThreeDraft,
  readStageTwoDraft,
  stageThreeProgress,
  stageTwoProgress,
  studentGoal,
  writeStageThreeDraft,
  writeStageTwoDraft,
} from '../src/lib/threeStageJourney.ts';
import { emptyCounsellingProfile } from '../src/lib/counsellingFlow.ts';
import type { StudentProfile } from '../src/types.ts';

function profileAt(overrides: {
  level?: string;
  destination?: string;
  course?: string;
  academicDetails?: Record<string, unknown>;
}): StudentProfile {
  const base: StudentProfile = {
    ...emptyCounsellingProfile(),
    studentName: 'Asha Rao',
    level: overrides.level ?? "Master's",
    destination: overrides.destination ?? 'Abroad',
    course: overrides.course ?? 'Engineering',
  };
  return {
    ...base,
    academicDetails: { ...(base.academicDetails ?? {}), ...(overrides.academicDetails ?? {}) },
  } as StudentProfile;
}

function storage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

function withStorage<T>(run: () => T): T {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const store = storage();
  Object.defineProperty(globalThis, 'window', { value: { localStorage: store }, configurable: true });
  try {
    return run();
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
    }
  }
}

// --------------------------------------------------------------------- prices

test('every stage carries a proposed price and says so in words', () => {
  assert.equal(PROPOSED_PRICES.discover.amount, 9);
  assert.equal(PROPOSED_PRICES.evaluate.amount, 1999);
  assert.equal(PROPOSED_PRICES.plan.amount, 2999);
  assert.equal(PROPOSED_PRICES.plan.display, '₹2,999');
  assert.match(PROPOSED_PRICE_NOTE, /proposed/i);
  assert.match(PROPOSED_PRICE_NOTE, /not charged/i);
  for (const stage of JOURNEY_STAGES) {
    assert.equal(stage.price.amount, PROPOSED_PRICES[stage.id].amount);
    assert.match(stage.price.display, /^₹/);
    assert.ok(stage.deliverables.length >= 3, `${stage.id} needs deliverables`);
  }
  // The paid stages list what the assessment covers; Stage 1 is self-serve.
  for (const id of ['evaluate', 'plan'] as const) {
    assert.ok((getStage(id).coverage?.length ?? 0) > 0, `${id} needs coverage`);
  }
});

test('stages are ordered discover → evaluate → plan and lookup is by id', () => {
  assert.deepEqual(
    JOURNEY_STAGES.map((stage) => stage.id),
    ['discover', 'evaluate', 'plan'],
  );
  assert.equal(getStage('evaluate').name, 'Profile Strength Assessment');
  assert.equal(getStage('plan').index, 3);
});

test('both paid stages mention the limited expert session as proposed only', () => {
  assert.match(getStage('evaluate').duration ?? '', /15.minute/i);
  assert.match(getStage('evaluate').duration ?? '', /proposed/i);
  assert.match(getStage('evaluate').duration ?? '', /subject to confirmation/i);
  assert.match(getStage('plan').duration ?? '', /45.60/);
  assert.match(getStage('plan').duration ?? '', /proposed/i);
});

test('the webinar is complimentary and flagged as not connected', () => {
  assert.equal(COUNTRY_WEBINAR.title, 'Complimentary Country Guidance Webinar');
  assert.match(COUNTRY_WEBINAR.note, /not connected/i);
  assert.match(COUNTRY_WEBINAR.note, /no seat|nothing/i);
});

// ------------------------------------------------------------ stage 2 fields

test('conditional Stage 2 fields follow the pathway and the answers given so far', () => {
  const postgrad = profileAt({ level: "Master's" });
  const undergrad = profileAt({ level: "Bachelor's" });

  const postgradIds = assessFieldsFor(postgrad).map((field) => field.id);
  assert.ok(postgradIds.includes('entranceStatus'), 'postgraduate pathways ask about GRE/GMAT');
  assert.ok(postgradIds.includes('workExperience'));

  const undergradIds = assessFieldsFor(undergrad).map((field) => field.id);
  assert.ok(!undergradIds.includes('entranceStatus'), 'undergraduates are not asked for GRE/GMAT');
  assert.ok(undergradIds.includes('englishStatus'), 'everyone is asked about English tests');

  // Score is only asked once a test has been taken.
  const notTaken = { ...emptyStageTwoDraft(), answers: { englishStatus: 'Not taken yet' } };
  assert.ok(!assessFieldsFor(postgrad, notTaken).some((field) => field.id === 'englishScore'));
  assert.ok(!assessFieldsFor(postgrad, notTaken).some((field) => field.id === 'englishPlan'));

  const planning = { ...emptyStageTwoDraft(), answers: { englishStatus: 'Planning to take' } };
  assert.ok(assessFieldsFor(postgrad, planning).some((field) => field.id === 'englishPlan'));
  assert.ok(!assessFieldsFor(postgrad, planning).some((field) => field.id === 'englishScore'));

  const taken = { ...emptyStageTwoDraft(), answers: { englishStatus: 'IELTS' } };
  assert.ok(assessFieldsFor(postgrad, taken).some((field) => field.id === 'englishScore'));

  // Work detail only when there is experience, project detail only when there are projects.
  const fresher = { ...emptyStageTwoDraft(), answers: { workExperience: 'No experience / Fresher' } };
  assert.ok(!assessFieldsFor(postgrad, fresher).some((field) => field.id === 'workDetail'));
  const experienced = { ...emptyStageTwoDraft(), answers: { workExperience: '1–2 years' } };
  assert.ok(assessFieldsFor(postgrad, experienced).some((field) => field.id === 'workDetail'));

  const noProjects = { ...emptyStageTwoDraft(), multi: { projects: ['None yet'] } };
  assert.ok(!assessFieldsFor(postgrad, noProjects).some((field) => field.id === 'projectsDetail'));
  const withProjects = { ...emptyStageTwoDraft(), multi: { projects: ['Internship(s)'] } };
  assert.ok(assessFieldsFor(postgrad, withProjects).some((field) => field.id === 'projectsDetail'));
});

test('existing profile answers prefill the assessment instead of being asked twice', () => {
  const profile = profileAt({
    academicDetails: {
      englishTest: 'IELTS',
      greGmatStatus: 'Not taken',
      workExperience: '1–2 years',
      projectsInternshipsResearch: 'Internship(s)',
    },
  });
  const draft = emptyStageTwoDraft();
  assert.equal(assessValueOf(profile, draft, 'englishStatus'), 'IELTS');
  assert.equal(assessValueOf(profile, draft, 'workExperience'), '1–2 years');
  // A draft answer wins over the stored profile value.
  const answered = { ...draft, answers: { englishStatus: 'TOEFL' } };
  assert.equal(assessValueOf(profile, answered, 'englishStatus'), 'TOEFL');
  // Empty input is never presented as an answer.
  assert.equal(assessValueOf(profileAt({ level: "Bachelor's" }), draft, 'entranceScore'), '');
});

test('progress counts only the fields that apply, and never reports complete early', () => {
  const profile = profileAt({ level: "Bachelor's" });
  const empty = stageTwoProgress(profile, emptyStageTwoDraft());
  assert.equal(empty.answered, 0);
  assert.ok(empty.total > 0);
  assert.equal(empty.percent, 0);
  assert.equal(empty.complete, false);
  assert.ok(empty.missingLabels.length > 0);

  const fields = assessFieldsFor(profile);
  const draft = emptyStageTwoDraft();
  for (const field of fields) {
    if (field.kind === 'multi') draft.multi[field.id] = [field.options?.[0] ?? 'Something'];
    else draft.answers[field.id] = field.kind === 'number' ? '7.5' : (field.options?.[0] ?? 'Yes');
  }
  const complete = stageTwoProgress(profile, draft);
  assert.equal(complete.complete, true, 'every required answer present ⇒ complete');
  assert.equal(complete.percent, 100, 'optional extras never hold progress back');
  assert.equal(complete.missingLabels.length, 0);

  // One required answer removed ⇒ no longer complete, and progress drops.
  const without = { ...draft, answers: { ...draft.answers, cvReadiness: '' } };
  const partial = stageTwoProgress(profile, without);
  assert.equal(partial.complete, false);
  assert.ok(partial.percent < 100);
  assert.match(partial.missingLabels.join(' '), /CV/i);
});

// ---------------------------------------------------------------- documents

test('checklist requirements depend on the pathway, not on uploads', () => {
  const masters = profileAt({ level: "Master's" });
  const bachelors = profileAt({ level: "Bachelor's" });
  assert.equal(documentRequirementFor(masters, 'transcripts'), 'required');
  assert.equal(documentRequirementFor(masters, 'cv'), 'required');
  assert.equal(documentRequirementFor(masters, 'english'), 'required');
  assert.equal(documentRequirementFor(masters, 'entrance'), 'required');
  assert.equal(documentRequirementFor(bachelors, 'entrance'), 'not-applicable');
  assert.equal(documentRequirementFor(masters, 'sop'), 'optional');
  assert.equal(CHECKLIST_DOCUMENTS.length, 6);
});

test('a checklist item is only "uploaded" when the document store returned it', () => {
  const profile = profileAt({ level: "Master's" });
  const unknown = checklistStates(profile, {}, null);
  for (const item of unknown) {
    if (item.requirement === 'not-applicable') continue;
    assert.equal(item.state, 'unavailable', 'an unreadable library never becomes "pending"');
  }

  const empty = checklistStates(profile, {}, []);
  const transcripts = empty.find((item) => item.doc.id === 'transcripts');
  assert.equal(transcripts?.state, 'pending');
  assert.equal(empty.find((item) => item.doc.id === 'sop')?.state, 'optional-missing');

  const uploaded = checklistStates(profile, {}, [
    { documentName: 'B.Tech transcript.pdf', documentType: 'transcript' },
    { documentName: 'Asha_resume.pdf', documentType: 'cv' },
  ]);
  assert.equal(uploaded.find((item) => item.doc.id === 'transcripts')?.state, 'uploaded');
  assert.equal(uploaded.find((item) => item.doc.id === 'transcripts')?.uploadedName, 'B.Tech transcript.pdf');
  assert.equal(uploaded.find((item) => item.doc.id === 'cv')?.state, 'uploaded');
  assert.equal(uploaded.find((item) => item.doc.id === 'english')?.state, 'pending');

  const local = checklistStates(
    profile,
    { english: { name: 'IELTS.pdf', size: 1024, addedAt: '2026-12-01T00:00:00.000Z' } },
    [],
  );
  const english = local.find((item) => item.doc.id === 'english');
  assert.equal(english?.state, 'selected', 'a device-local pick is not an upload');
  assert.equal(english?.localFile?.name, 'IELTS.pdf');
});

// ------------------------------------------------------- drafts and statuses

test('stage drafts round-trip through storage and tolerate corrupt data', () => {
  withStorage(() => {
    const written = writeStageTwoDraft({
      ...emptyStageTwoDraft(),
      answers: { englishStatus: 'IELTS' },
      multi: { plannedTests: ['GRE'] },
      files: { cv: { name: 'cv.pdf', size: 12, addedAt: '2026-12-02T00:00:00.000Z' } },
    });
    assert.equal(written.version, 1);
    const read = readStageTwoDraft();
    assert.equal(read.answers.englishStatus, 'IELTS');
    assert.deepEqual(read.multi.plannedTests, ['GRE']);
    assert.equal(read.files.cv.name, 'cv.pdf');

    const three = writeStageThreeDraft({
      ...emptyStageThreeDraft(),
      focusAreas: ['Application strategy'],
      decisionMakers: DECISION_MAKER_OPTIONS[0],
      slot: '2026-12-31T10:00',
    });
    assert.equal(three.version, 1);
    assert.equal(readStageThreeDraft().slot, '2026-12-31T10:00');
    assert.deepEqual(readStageThreeDraft().focusAreas, ['Application strategy']);

    const store = (globalThis as { window: { localStorage: ReturnType<typeof storage> } }).window.localStorage;
    store.setItem(STAGE_TWO_DRAFT_KEY, '{not json');
    store.setItem(STAGE_THREE_DRAFT_KEY, JSON.stringify({ version: 9, focusAreas: 'nope' }));
    const fallbackTwo = readStageTwoDraft();
    assert.deepEqual(fallbackTwo.answers, {});
    assert.deepEqual(readStageThreeDraft().focusAreas, []);
  });
});

test('Stage 3 progress is three preferences and the draft note promises nothing', () => {
  const empty = stageThreeProgress(emptyStageThreeDraft());
  assert.equal(empty.total, 3);
  assert.equal(empty.complete, false);

  const done = stageThreeProgress({
    version: 1,
    focusAreas: [BOOKING_FOCUS_AREAS[0]],
    decisionMakers: DECISION_MAKER_OPTIONS[0],
    slot: '2026-12-31T10:00',
    notes: '',
    updatedAt: '2026-12-02T00:00:00.000Z',
  });
  assert.equal(done.complete, true);
  assert.equal(done.percent, 100);

  assert.match(DRAFT_NOTE, /device/i);
  assert.match(DRAFT_NOTE, /not submitted|nothing is submitted/i);
});

test('stage statuses lock forward, never by payment', () => {
  const profile = profileAt({ level: "Bachelor's" });
  const fresh = journeyStatuses(profile, emptyStageTwoDraft(), emptyStageThreeDraft(), false);
  assert.equal(fresh.discover, 'in-progress');
  assert.equal(fresh.evaluate, 'locked');
  assert.equal(fresh.plan, 'locked');

  const discoveryDone = journeyStatuses(profile, emptyStageTwoDraft(), emptyStageThreeDraft(), true);
  assert.equal(discoveryDone.discover, 'complete');
  assert.equal(discoveryDone.evaluate, 'available');
  assert.equal(discoveryDone.plan, 'locked');

  const partial = journeyStatuses(
    profile,
    { ...emptyStageTwoDraft(), answers: { englishStatus: 'IELTS' } },
    emptyStageThreeDraft(),
    true,
  );
  assert.equal(partial.evaluate, 'in-progress');
  assert.equal(partial.plan, 'locked');

  for (const label of Object.values(STAGE_STATE_LABELS)) {
    assert.ok(label.length > 0);
  }
  assert.equal(STAGE_STATE_LABELS.locked, 'Locked');
});

// ------------------------------------------------------------------- slots

test('demonstration slots skip weekends and never claim real availability', () => {
  const from = new Date(2026, 11, 28); // Monday 28 December 2026
  const days = demoSlotDays(from, 5);
  assert.equal(days.length, 5);
  for (const day of days) {
    const parsed = new Date(`${day.dateKey}T00:00:00`);
    const weekday = parsed.getDay();
    assert.ok(weekday !== 0 && weekday !== 6, `${day.dateKey} must be a weekday`);
    assert.equal(day.slots.length, 3);
    for (const slot of day.slots) {
      assert.ok(slot.id.startsWith(day.dateKey), 'slot ids carry their date');
      assert.match(slot.timeLabel, / IST$/);
    }
  }
  const ids = days.flatMap((day) => day.slots.map((slot) => slot.id));
  assert.equal(new Set(ids).size, ids.length, 'slot ids must be unique');
  assert.match(SLOT_NOTE, /demonstration/i);
  assert.match(SLOT_NOTE, /no slot is held or confirmed/i);
});

// ------------------------------------------------------------------ helpers

test('placeholder helpers never invent a value', () => {
  assert.equal(present(undefined), 'Not provided yet');
  assert.equal(present('  '), 'Not provided yet');
  assert.equal(present('IELTS'), 'IELTS');
  assert.equal(firstName('Asha Rao'), 'Asha');
  assert.equal(firstName(undefined), 'there');
  assert.match(studentGoal(profileAt({ level: "Master's", destination: 'Abroad', course: 'Engineering' })), /Master/);
});
