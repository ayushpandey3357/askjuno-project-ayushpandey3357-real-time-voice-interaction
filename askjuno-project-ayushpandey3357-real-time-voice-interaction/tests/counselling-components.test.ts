import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import {
  applyCounsellingAnswer,
  buildCounsellingPlan,
  emptyCounsellingProfile,
  getNextCounsellingStep,
  prepareCounsellingProfile,
  saveCounsellingState,
  type CounsellingContext,
  type CounsellingStep,
  type StorageLike,
} from '../src/lib/counsellingFlow.ts';
import { UNKNOWN_REQUIREMENTS } from '../src/lib/onboardingEngine.ts';
import { HOW_MATCHING_WORKS, PROVIDER_DATA_NOTE } from '../src/lib/provenance.ts';
import type { StudentProfile } from '../src/types.ts';

// Node strips TypeScript but does not transform JSX. Use Vite's SSR loader,
// already used by the existing component tests, to render the real components.
const vite = await createServer({
  configFile: false,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true },
});

test.after(async () => {
  await vite.close();
});

function memoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
}

const CONTEXT: CounsellingContext = {
  role: 'student',
  countries: ['United States', 'United Kingdom', 'Canada', 'Germany'],
  requirements: UNKNOWN_REQUIREMENTS,
  fxRates: { INR: 1, USD: 83.5, CAD: 61 },
};

function answer(profile: StudentProfile, stepId: string, input: { value: string; values?: string[]; currency?: string; skipped?: boolean }): StudentProfile {
  const result = applyCounsellingAnswer(profile, stepId, input, CONTEXT);
  assert.equal(result.ok, true, result.ok ? '' : result.error);
  return result.ok ? result.profile : profile;
}

function fillStep(profile: StudentProfile, step: CounsellingStep): StudentProfile {
  if (step.optional) return answer(profile, step.id, { value: '', skipped: true });
  if (step.kind === 'number') return answer(profile, step.id, { value: '500000', currency: 'INR' });
  if (step.kind === 'multi') {
    const values = (step.options ?? []).map((option) => option.value).slice(0, 1);
    return answer(profile, step.id, { values, value: values.join(', ') });
  }
  if (step.kind === 'single') {
    const value = step.id === 'flow:destination' ? 'Abroad' : step.options?.[0]?.value ?? '';
    return answer(profile, step.id, { value });
  }
  return answer(profile, step.id, { value: step.format === 'year' ? '2025' : step.format === 'score' ? '82%' : 'Sample answer' });
}

function profileAt(stepId: string): { profile: StudentProfile; step: CounsellingStep } {
  let profile = emptyCounsellingProfile();
  for (let guard = 0; guard < 100; guard += 1) {
    const step = getNextCounsellingStep(profile, CONTEXT);
    assert.ok(step, `expected to reach ${stepId}`);
    if (step!.id === stepId) return { profile, step: step! };
    profile = fillStep(profile, step!);
  }
  throw new Error(`did not reach ${stepId}`);
}

/** Answers every remaining question so the journey reaches the Plan ready state. */
function completedProfile(): StudentProfile {
  let profile = emptyCounsellingProfile();
  for (let guard = 0; guard < 200; guard += 1) {
    const step = getNextCounsellingStep(profile, CONTEXT);
    if (!step) return profile;
    profile = fillStep(profile, step);
  }
  throw new Error('did not complete the counselling plan');
}

test('the chat renders the active question, its selectable options and progress', async () => {
  const { ConversationalCounsellor } = await vite.ssrLoadModule('/src/components/ConversationalCounsellor.tsx');
  const { AuthProvider } = await vite.ssrLoadModule('/src/lib/auth.tsx');

  const profile: StudentProfile = { ...emptyCounsellingProfile(), studentName: 'Asha Rao' };
  const storage = memoryStorage();
  saveCounsellingState({
    version: 2,
    mode: 'guest',
    role: 'student',
    profile,
    conversation: [
      { id: 1, role: 'juno', text: 'Hi, I am Juno.' },
      { id: 2, role: 'juno', text: 'Where would you like to study?', step: 'flow:destination' },
    ],
    completed: false,
    savedCollegeIds: [],
    comparedCollegeIds: [],
    recommendationIds: [],
    updatedAt: Date.now(),
  }, storage);
  const original = globalThis.localStorage;
  const originalWindow = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  // The voice assistant feature-detects the Web Speech API during render; a
  // bare window object makes that check false in this server-side rendering test.
  Object.defineProperty(globalThis, 'window', {
    value: { SpeechRecognition: undefined, webkitSpeechRecognition: undefined },
    configurable: true,
  });
  try {
    const html = renderToStaticMarkup(
      createElement(
        AuthProvider,
        null,
        createElement(ConversationalCounsellor, {
          mode: 'guest',
          role: 'student',
          onRoleChange: () => {},
          onSignupReady: () => {},
        }),
      ),
    );
    // The intro heading and its description were removed from the counselling
    // panel; the panel is labelled by its eyebrow instead of a visible heading.
    assert.doesNotMatch(html, /Your admission plan, one question at a time/);
    assert.doesNotMatch(html, /Tell Juno about your studies, preferences and budget/);
    assert.match(html, /<section aria-label="Ask Juno counselling" class="min-w-0 space-y-4">/);
    const summaryPosition = html.indexOf('Your plan so far');
    const counsellingPosition = html.indexOf('Ask Juno counselling');
    assert.ok(summaryPosition >= 0 && summaryPosition < counsellingPosition, 'summary panel precedes counselling panel in the document');
    // The plan rail is the narrow column; the conversation keeps the rest.
    assert.match(html, /lg:grid-cols-\[13\.5rem_minmax\(0,1fr\)\] xl:grid-cols-\[14rem_minmax\(0,1fr\)\]/);
    // The panel itself is always open — it is not a disclosure — so the header
    // and all seven section headings are on screen from the first render, even
    // though every individual section starts collapsed.
    assert.doesNotMatch(html, /aria-controls="plan-summary-body"/);
    assert.match(html, /<div id="plan-summary-body"/);
    assert.doesNotMatch(html, /id="plan-summary-body" hidden/);
    assert.doesNotMatch(html, /grid-rows-\[0fr\]/);
    for (const [index, title] of [
      'About you',
      'Study plans',
      'Academics',
      'English proficiency',
      'Budget and funding',
      'Priorities',
      'How matching works',
    ].entries()) {
      assert.match(html, new RegExp(`aria-expanded="false" aria-controls="plan-summary-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}"`));
      assert.ok(
        html.indexOf(title) > html.indexOf('Edit any earlier answer.'),
        `${title} is listed under the card intro`,
      );
      assert.ok(index >= 0);
    }
    assert.equal(html.match(/aria-expanded="false" aria-controls="plan-summary-/g)?.length, 7);
    assert.match(html, /Edit any earlier answer\./);
    assert.match(html, /How matching works/);
    assert.match(html, /\d+ of \d+ answered/);
    assert.match(html, /Where would you like to study\?/);
    assert.match(html, /Both India and abroad/);
    assert.match(html, /Your plan so far/);
    assert.match(html, /% complete/);
    assert.match(html, /Answers save automatically/);
    // The separate "Viewing as" Student/Parent toggle is gone: both the label
    // and its group no longer render, and role switching lives in the "+" menu.
    assert.doesNotMatch(html, /Viewing as<\/span>/);
    assert.doesNotMatch(html, /aria-label="Student or parent perspective"/);
    assert.doesNotMatch(html, /inline-grid w-\[11\.5rem\] shrink-0 grid-cols-2/);
    assert.match(html, /aria-label="More conversation actions"/);
    // The transcript is not folded while the plan is still open.
    assert.doesNotMatch(html, /Your conversation/);
    assert.doesNotMatch(html, /counselling-conversation-body/);
    assert.match(html, /Universities come from MeetUniversity and scholarships from the Scholarship Engine\./);
    assert.match(html, /Ask Juno compares their published fields with your profile and shows missing information as unavailable\./);
    assert.doesNotMatch(html, /University data comes from MeetUniversity/);
  } finally {
    if (original === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { value: original, configurable: true });
    }
    if (originalWindow === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).window;
    } else {
      Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
    }
  }
});

test('a ready plan folds the transcript into a collapsed "Your conversation" accordion', async () => {
  const { ConversationalCounsellor } = await vite.ssrLoadModule('/src/components/ConversationalCounsellor.tsx');
  const { AuthProvider } = await vite.ssrLoadModule('/src/lib/auth.tsx');

  const storage = memoryStorage();
  saveCounsellingState({
    version: 2,
    mode: 'guest',
    role: 'student',
    profile: completedProfile(),
    conversation: [
      { id: 1, role: 'juno', text: 'Hi, I am Juno.' },
      { id: 2, role: 'juno', text: 'Where would you like to study?', step: 'flow:destination' },
      { id: 3, role: 'user', text: 'Abroad', step: 'flow:destination' },
      { id: 4, role: 'juno', text: 'Your plan is ready.', step: 'flow:summary' },
    ],
    completed: true,
    savedCollegeIds: [],
    comparedCollegeIds: [],
    recommendationIds: [],
    updatedAt: Date.now(),
  }, storage);
  const original = globalThis.localStorage;
  const originalWindow = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(globalThis, 'window', {
    value: { SpeechRecognition: undefined, webkitSpeechRecognition: undefined },
    configurable: true,
  });
  try {
    const html = renderToStaticMarkup(
      createElement(
        AuthProvider,
        null,
        createElement(ConversationalCounsellor, {
          mode: 'guest',
          role: 'student',
          onRoleChange: () => {},
          onSignupReady: () => {},
        }),
      ),
    );
    // The finished conversation is folded into a compact, collapsed accordion
    // with the suggested header copy and a wired disclosure button.
    assert.match(html, /Your conversation/);
    assert.match(html, /All questions answered/);
    assert.match(html, /aria-expanded="false" aria-controls="counselling-conversation-body"/);
    assert.match(html, /id="counselling-conversation-body" hidden=""/);
    // Every earlier turn is preserved inside the accordion body.
    assert.match(html, /Hi, I am Juno\./);
    assert.match(html, /Where would you like to study\?/);
    assert.match(html, /Abroad/);
    // Editing an earlier answer stays available from the preserved transcript.
    assert.match(html, /Edit answer: /);
    // The plan summary panel stays open with its seven headings visible; only
    // the conversation above it is folded.
    assert.match(html, /<div id="plan-summary-body"/);
    assert.doesNotMatch(html, /aria-controls="plan-summary-body"/);
    assert.match(html, /id="counselling-results"/);
  } finally {
    if (original === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { value: original, configurable: true });
    }
    if (originalWindow === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).window;
    } else {
      Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
    }
  }
});

test('the composer carries typed and spoken answers on one conversation', async () => {
  const { ConversationalCounsellor } = await vite.ssrLoadModule('/src/components/ConversationalCounsellor.tsx');
  const { AuthProvider } = await vite.ssrLoadModule('/src/lib/auth.tsx');

  const storage = memoryStorage();
  saveCounsellingState({
    version: 2,
    mode: 'guest',
    role: 'student',
    profile: emptyCounsellingProfile(),
    conversation: [
      { id: 1, role: 'juno', text: 'Hi, I am Juno.' },
      { id: 2, role: 'juno', text: 'Where would you like to study?', step: 'flow:destination' },
    ],
    completed: false,
    savedCollegeIds: [],
    comparedCollegeIds: [],
    recommendationIds: [],
    updatedAt: Date.now(),
  }, storage);
  const original = globalThis.localStorage;
  const originalWindow = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(globalThis, 'window', {
    value: { SpeechRecognition: undefined, webkitSpeechRecognition: undefined },
    configurable: true,
  });
  try {
    const html = renderToStaticMarkup(
      createElement(
        AuthProvider,
        null,
        createElement(ConversationalCounsellor, {
          mode: 'guest',
          role: 'student',
          onRoleChange: () => {},
          onSignupReady: () => {},
        }),
      ),
    );
    // One composer, inside the conversation card and after the transcript.
    assert.match(html, /<form aria-label="Message Juno"/);
    assert.match(html, /id="juno-composer-input"/);
    assert.match(html, /placeholder="Talk with Juno\.\.\."/);
    assert.ok(
      html.indexOf('Message Juno') > html.indexOf('Where would you like to study?'),
      'the composer sits below the transcript',
    );
    // The microphone is the shared voice session, idle on first paint.
    assert.match(html, /aria-label="Start voice input" aria-pressed="false"/);
    // Conversation mode menu (Discovery / Full Plan), closed until opened.
    assert.match(html, /aria-label="Conversation mode: Discovery\. Change mode" aria-haspopup="menu" aria-expanded="false"/);
    assert.match(html, /Discovery mode/);
    assert.match(html, /aria-label="More conversation actions" aria-haspopup="menu" aria-expanded="false"/);
    assert.doesNotMatch(html, /role="menuitemradio"/, 'menus start closed');
    // The send control only appears once there is text to send.
    assert.doesNotMatch(html, /aria-label="Send message"/);
    // The old stand-alone voice card is gone — its behaviour moved into the composer.
    assert.doesNotMatch(html, /Voice and text share your journey/);
    // The conversation viewport is a fixed, self-scrolling region: a growing
    // panel used to lengthen the page and move the composer on every answer.
    assert.match(html, /h-\[21rem\] flex-col gap-5 overflow-y-auto overscroll-y-contain p-5 sm:h-\[24rem\] lg:h-\[26rem\]/);
    assert.doesNotMatch(html, /max-h-\[560px\]/, 'the transcript must not grow with the conversation');
  } finally {
    if (original === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { value: original, configurable: true });
    }
    if (originalWindow === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).window;
    } else {
      Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
    }
  }
});

test('provider provenance copy has one canonical source', () => {
  assert.deepEqual(HOW_MATCHING_WORKS, [
    'Universities come from MeetUniversity and scholarships from the Scholarship Engine.',
    'Ask Juno compares their published fields with your profile and shows missing information as unavailable.',
  ]);
  assert.match(PROVIDER_DATA_NOTE, /^University information comes from MeetUniversity and scholarship information from the Scholarship Engine\./);
  assert.match(PROVIDER_DATA_NOTE, /shown as unavailable/);
  assert.doesNotMatch(PROVIDER_DATA_NOTE, /may be incomplete|Missing fields/);
});

function completeProfile(): StudentProfile {
  let profile = emptyCounsellingProfile();
  for (let guard = 0; guard < 100; guard += 1) {
    const step = getNextCounsellingStep(profile, CONTEXT);
    if (!step) return profile;
    if (step.optional) {
      profile = answer(profile, step.id, { value: '', skipped: true });
      continue;
    }
    if (step.kind === 'number') {
      profile = answer(profile, step.id, { value: '500000', currency: 'INR' });
      continue;
    }
    if (step.kind === 'multi') {
      const values = (step.options ?? []).map((option) => option.value).slice(0, 1);
      profile = answer(profile, step.id, { values, value: values.join(', ') });
      continue;
    }
    if (step.kind === 'single') {
      const value = step.id === 'flow:destination'
        ? 'India'
        : step.id === 'flow:level'
          ? 'MBA'
          : step.options?.[0]?.value ?? '';
      profile = answer(profile, step.id, { value });
      continue;
    }
    profile = answer(profile, step.id, {
      value: step.format === 'year' ? '2025' : step.format === 'score' ? '82%' : 'Sample answer',
    });
  }
  throw new Error('the counselling plan did not complete');
}

test('a complete plan mounts both recommendation sections even when the stored completed flag is stale', async () => {
  const { ConversationalCounsellor } = await vite.ssrLoadModule('/src/components/ConversationalCounsellor.tsx');
  const { AuthProvider } = await vite.ssrLoadModule('/src/lib/auth.tsx');
  const profile = completeProfile();
  const storage = memoryStorage();
  saveCounsellingState({
    version: 2,
    mode: 'guest',
    role: 'student',
    profile,
    conversation: [
      { id: 1, role: 'juno', text: 'Hi, I am Juno.' },
      {
        id: 2,
        role: 'juno',
        text: "That's everything I need. I've summarised your requirements. Check the live university and scholarship sections below for their latest results and load status.",
        step: 'flow:summary',
      },
    ],
    // Older state can say false after an edit; the current plan is complete and
    // must still open the results, not hide them behind the saved flag.
    completed: false,
    savedCollegeIds: [],
    comparedCollegeIds: [],
    recommendationIds: [],
    updatedAt: Date.now(),
  }, storage);
  const original = globalThis.localStorage;
  const originalWindow = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(globalThis, 'window', {
    value: { SpeechRecognition: undefined, webkitSpeechRecognition: undefined },
    configurable: true,
  });
  try {
    const html = renderToStaticMarkup(
      createElement(
        AuthProvider,
        null,
        createElement(ConversationalCounsellor, {
          mode: 'guest',
          role: 'student',
          onRoleChange: () => {},
          onSignupReady: () => {},
        }),
      ),
    );
    assert.match(html, /id="counselling-results"/);
    assert.match(html, /Your university matches/);
    assert.match(html, /Scholarship recommendations/);
    assert.match(html, /Loading live university recommendations from MeetUniversity/);
    assert.match(html, /Loading live scholarship recommendations from the Scholarship Engine/);
    assert.match(html, /Check the live university and scholarship sections below/);
    assert.doesNotMatch(html, /pulled live university/);
    assert.doesNotMatch(html, /fetched live university/);
    assert.doesNotMatch(html, /Ask Juno matches live/);
    assert.match(html, /Plan ready/);
  } finally {
    if (original === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { value: original, configurable: true });
    }
    if (originalWindow === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).window;
    } else {
      Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
    }
  }
});

test('an unfinished plan does not mount recommendations or show Plan ready', async () => {
  const { ConversationalCounsellor } = await vite.ssrLoadModule('/src/components/ConversationalCounsellor.tsx');
  const { AuthProvider } = await vite.ssrLoadModule('/src/lib/auth.tsx');
  const incomplete = profileAt('flow:tuition-budget').profile;
  const storage = memoryStorage();
  saveCounsellingState({
    version: 2,
    mode: 'guest',
    role: 'student',
    profile: incomplete,
    conversation: [
      { id: 1, role: 'juno', text: 'Hi, I am Juno.' },
      {
        id: 2,
        role: 'juno',
        text: "That's everything I need. I've summarised your requirements. Check the live university and scholarship sections below for their latest results and load status.",
        step: 'flow:summary',
      },
    ],
    completed: true,
    savedCollegeIds: [],
    comparedCollegeIds: [],
    recommendationIds: [],
    updatedAt: Date.now(),
  }, storage);
  const original = globalThis.localStorage;
  const originalWindow = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(globalThis, 'window', {
    value: { SpeechRecognition: undefined, webkitSpeechRecognition: undefined },
    configurable: true,
  });
  try {
    const html = renderToStaticMarkup(
      createElement(
        AuthProvider,
        null,
        createElement(ConversationalCounsellor, {
          mode: 'guest',
          role: 'student',
          onRoleChange: () => {},
          onSignupReady: () => {},
        }),
      ),
    );
    assert.doesNotMatch(html, /id="counselling-results"/);
    assert.doesNotMatch(html, /Plan ready/);
    assert.doesNotMatch(html, /Your university matches/);
    assert.doesNotMatch(html, /That's everything I need/);
  } finally {
    if (original === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { value: original, configurable: true });
    }
    if (originalWindow === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).window;
    } else {
      Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
    }
  }
});

test('the answer panel offers the right control for each question type', async () => {
  const { AnswerPanel } = await vite.ssrLoadModule('/src/components/CounsellingAnswerPanel.tsx');

  const baseProps = {
    error: '',
    countryStatus: 'ready' as const,
    currency: 'INR',
    onCurrencyChange: () => {},
    fxStatus: 'ready' as const,
    onRetryFx: () => {},
    onRetryCountries: () => {},
    onAnswer: () => true,
  };

  const countries = profileAt('flow:countries');
  const countriesHtml = renderToStaticMarkup(createElement(AnswerPanel, {
    ...baseProps,
    step: countries.step,
    profile: countries.profile,
  }));
  assert.match(countriesHtml, /Open to suggestions/);
  assert.match(countriesHtml, /Canada/);
  assert.match(countriesHtml, /Continue/);
  assert.match(countriesHtml, /Type another country/);

  const budget = profileAt('flow:tuition-budget');
  const budgetHtml = renderToStaticMarkup(createElement(AnswerPanel, {
    ...baseProps,
    step: budget.step,
    profile: budget.profile,
  }));
  assert.match(budgetHtml, /Currency/);
  assert.match(budgetHtml, /Enter an amount|per year/i);

  const textProfile = prepareCounsellingProfile({ ...budget.profile, studentName: '' });
  const nameStep = buildCounsellingPlan(textProfile, CONTEXT).find((step) => step.id === 'flow:student-name')!;
  const nameHtml = renderToStaticMarkup(createElement(AnswerPanel, {
    ...baseProps,
    step: nameStep,
    profile: textProfile,
  }));
  assert.match(nameHtml, /Your name/);
  assert.match(nameHtml, /Submit answer/);
});

test('the results page renders the university matches and both loading sections before data arrives', async () => {
  const { CounsellingResults } = await vite.ssrLoadModule('/src/components/CounsellingResults.tsx');
  const profile = prepareCounsellingProfile({
    destination: 'Abroad',
    location: 'Canada',
    preferredCountries: ['Canada'],
    studentName: 'Asha Rao',
    level: "Master's",
    course: 'Computer Science',
    budget: 2000000,
    budgetCurrency: 'INR',
    needsScholarship: true,
    scholarshipAnswered: true,
    preferredIntake: 'Next academic year',
    onboardingAnswers: {},
  });
  const html = renderToStaticMarkup(createElement(CounsellingResults, {
    profile,
    role: 'student',
    mode: 'guest',
    saved: new Set<string>(),
    onToggleSave: () => {},
    compareIds: [],
    onToggleCompare: () => {},
    onClearCompare: () => {},
    compareColleges: {},
    onStartSignup: () => {},
    onEditAnswer: () => {},
  }));

  // The requirements summary moved out of the results surface: the dashboard is
  // conversation accordion → university matches → scholarship recommendations.
  assert.doesNotMatch(html, /The plan Juno matched against/);
  assert.match(html, /Your university matches/);
  assert.match(html, /Scholarship recommendations/);
  assert.match(html, /Loading live university recommendations from MeetUniversity/);
  assert.match(html, /Loading live scholarship recommendations from the Scholarship Engine/);
  assert.match(html, /Loading MeetUniversity records/);
  assert.match(html, /Awards are ranked against your destination/i);
  assert.match(html, /Create my free account/);
  // The university matches come before the scholarship recommendations.
  assert.ok(html.indexOf('Your university matches') < html.indexOf('Scholarship recommendations'));
});

test('the ₹9 Stage 1 unlock can never be granted from the browser', async () => {
  const { readVerifiedStageOneUnlock } = await import('../src/lib/stageOneUnlock.ts');
  // No payment provider, order flow or entitlement API is connected, so there is
  // no verified confirmation to read and the paid content stays locked.
  assert.equal(readVerifiedStageOneUnlock(), false);
});

test('the fourth match card is a promotional unlock, not a university', async () => {
  const stageOne = await vite.ssrLoadModule('/src/components/StageOneReport.tsx');
  const card = renderToStaticMarkup(createElement(stageOne.StageOneMoreMatchesCard, { onUnlock: () => {} }));
  assert.match(card, /id="more-university-matches"/);
  assert.match(card, /250\+ More University Matches/);
  assert.match(card, /Additional university and programme matches are available for your profile\./);
  assert.match(card, /Unlock for ₹9/);
  assert.match(card, /Locked/);
  // It is not a fabricated university record: no location, fee, ranking or fit score.
  assert.doesNotMatch(card, /preference fit|Rank |TUITION|\/year|Eligibility/);
  assert.match(card, /Promotional preview\./);
  // The card itself is the button that opens the unlock step.
  assert.match(card, /^<button[^>]*id="more-university-matches"[^>]*type="button"/);
  assert.doesNotMatch(card, /<button[^>]*>[^<]*<button/);
});

test('the ₹9 unlock dialog shows the price, the benefits and no payment claim', async () => {
  const stageOne = await vite.ssrLoadModule('/src/components/StageOneReport.tsx');
  const dialog = renderToStaticMarkup(
    createElement(stageOne.StageOneUnlockDialog, { open: true, onClose: () => {}, onProceed: () => {} }),
  );
  assert.match(dialog, /role="dialog"/);
  assert.match(dialog, /aria-modal="true"/);
  assert.match(dialog, /Unlock 250\+ more university matches/);
  assert.match(dialog, /₹9/);
  assert.match(dialog, /Continue to pay ₹9/);
  assert.match(dialog, /Not now/);
  assert.match(dialog, /complimentary Country Guidance Webinar/);
  // Presentation only: no success, charge or entitlement is claimed.
  assert.match(dialog, /No payment provider is connected/i);
  assert.doesNotMatch(dialog, /payment (successful|complete|received)|already paid|unlocked successfully/i);
  assert.doesNotMatch(dialog, /seat (reserved|confirmed)|booking confirmed/i);

  const closed = renderToStaticMarkup(
    createElement(stageOne.StageOneUnlockDialog, { open: false, onClose: () => {}, onProceed: () => {} }),
  );
  assert.equal(closed, '');
});

test('the complimentary webinar card claims no reservation', async () => {
  const stageOne = await vite.ssrLoadModule('/src/components/StageOneReport.tsx');
  const webinar = renderToStaticMarkup(createElement(stageOne.StageOneWebinar, { onRegister: () => {} }));
  assert.match(webinar, /id="stage-one-webinar"/);
  assert.match(webinar, /Complimentary Country Guidance Webinar/);
  assert.match(webinar, /No cost/);
  assert.match(webinar, /Reserve a webinar seat/);
  assert.match(webinar, /complimentary/i);
  assert.doesNotMatch(webinar, /registration (confirmed|complete)|seat (reserved|confirmed)/i);
});

test('a live scholarship row renders every required card field', async () => {
  const { ScholarshipCard } = await vite.ssrLoadModule('/src/components/CounsellingResults.tsx');
  const { rankCatalogueScholarships } = await vite.ssrLoadModule('/src/lib/counsellingResults.ts');
  // Captured from GET /api/scholarships: the live feed omits the destination
  // country, and this open master's engineering award must still render.
  const rows = [{
    id: 'live-linde',
    name: 'Linde / MDSI Master’s Scholarship',
    provider: 'FindScholarship.org',
    amount: 'EUR 1,000 · per month',
    eligibility: 'Master · AI in Biomedicine, AI in Society, Data Engineering and Analytics',
    deadline: '31 Jan 2027',
    link: 'https://www.tum.de/en/studies/fees-and-financial-aid/scholarships/tum-scholarships/linde-master-scholarship',
    forAbroad: true,
    verified: false,
    countrySlug: null,
  }];
  const profile: StudentProfile = {
    ...emptyCounsellingProfile(),
    destination: 'Abroad',
    preferredCountries: ['United States', 'United Kingdom', 'Canada', 'Germany'],
    level: "Master's",
    course: 'Engineering',
    specialization: 'AI',
    needsScholarship: true,
  };
  const [card] = rankCatalogueScholarships(rows, profile, new Date('2026-12-28T00:00:00.000Z'));
  assert.ok(card);
  const html = renderToStaticMarkup(createElement(ScholarshipCard, { model: card }));
  assert.match(html, /Linde \/ MDSI Master’s Scholarship/);
  assert.match(html, /FindScholarship\.org/);
  assert.match(html, /EUR 1,000/);
  assert.match(html, /AI in Biomedicine/);
  assert.match(html, /Study abroad \(country not listed\)/);
  assert.match(html, /31 Jan 2027/);
  assert.match(html, /https:\/\/www\.tum\.de\/en\/studies\/fees-and-financial-aid/);
});

test('the answer panel pre-populates the previous answer when a question is reopened', async () => {
  const { AnswerPanel } = await vite.ssrLoadModule('/src/components/CounsellingAnswerPanel.tsx');

  const baseProps = {
    error: '',
    countryStatus: 'ready' as const,
    currency: 'INR',
    onCurrencyChange: () => {},
    fxStatus: 'ready' as const,
    onRetryFx: () => {},
    onRetryCountries: () => {},
    onAnswer: () => true,
  };

  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' });
  profile = answer(profile, 'flow:destination', { value: 'Abroad' });
  profile = answer(profile, 'flow:countries', { values: ['Canada'], value: 'Canada' });
  profile = answer(profile, 'flow:level', { value: "Master's" });
  profile = answer(profile, 'flow:course', { value: 'Computer Science' });
  profile = answer(profile, 'flow:specialization', { value: 'Artificial Intelligence' });

  const plan = buildCounsellingPlan(profile, CONTEXT);
  const levelStep = plan.find((step) => step.id === 'flow:level')!;
  const levelHtml = renderToStaticMarkup(createElement(AnswerPanel, {
    ...baseProps,
    step: levelStep,
    profile,
  }));
  assert.equal((levelHtml.match(/data-selected="true"/g) ?? []).length, 1);
  assert.match(levelHtml, /Master&#x27;s|Master's/);

  const courseStep = plan.find((step) => step.id === 'flow:course')!;
  const courseHtml = renderToStaticMarkup(createElement(AnswerPanel, {
    ...baseProps,
    step: courseStep,
    profile,
  }));
  assert.equal((courseHtml.match(/data-selected="true"/g) ?? []).length, 1);
  assert.match(courseHtml, /Computer Science/);

  const nameStep = plan.find((step) => step.id === 'flow:student-name')!;
  const nameHtml = renderToStaticMarkup(createElement(AnswerPanel, {
    ...baseProps,
    step: nameStep,
    profile,
  }));
  assert.match(nameHtml, /value="Asha Rao"/);

  const specialisationStep = plan.find((step) => step.id === 'flow:specialization')!;
  const specialisationHtml = renderToStaticMarkup(createElement(AnswerPanel, {
    ...baseProps,
    step: specialisationStep,
    profile,
  }));
  assert.equal((specialisationHtml.match(/data-selected="true"/g) ?? []).length, 1);
  assert.match(specialisationHtml, /Artificial Intelligence/);
});

test('a long degree-specific option list still offers an Other custom answer', async () => {
  const { AnswerPanel } = await vite.ssrLoadModule('/src/components/CounsellingAnswerPanel.tsx');
  const baseProps = {
    error: '',
    countryStatus: 'ready' as const,
    currency: 'INR',
    onCurrencyChange: () => {},
    fxStatus: 'ready' as const,
    onRetryFx: () => {},
    onRetryCountries: () => {},
    onAnswer: () => true,
  };
  const profile: StudentProfile = {
    ...emptyCounsellingProfile(),
    studentName: 'Asha Rao',
    destination: 'India',
    level: 'MBA',
  };
  const step = buildCounsellingPlan(profile, CONTEXT).find((item) => item.id === 'flow:course')!;
  const html = renderToStaticMarkup(createElement(AnswerPanel, {
    ...baseProps,
    step,
    profile,
  }));
  assert.match(html, /Finance/);
  assert.match(html, /General Management/);
  assert.match(html, /__custom__/);
  assert.match(html, /Other \(custom answer\)/);
  assert.doesNotMatch(html, /Engineering/);
});

test('the Bachelor\'s degree answer panel does not offer MBBS', async () => {
  const { AnswerPanel } = await vite.ssrLoadModule('/src/components/CounsellingAnswerPanel.tsx');
  const { profile, step } = profileAt('flow:degree');
  assert.equal(step.id, 'flow:degree');
  assert.equal(step.options?.some((option) => option.value === 'MBBS'), false);

  const html = renderToStaticMarkup(createElement(AnswerPanel, {
    error: '',
    countryStatus: 'ready',
    currency: 'INR',
    onCurrencyChange: () => {},
    fxStatus: 'ready',
    onRetryFx: () => {},
    onRetryCountries: () => {},
    onAnswer: () => true,
    step,
    profile,
  }));
  assert.doesNotMatch(html, /MBBS/);
  for (const degree of ['B.Tech', 'B.Com', 'BBA', 'BCA', 'B.Pharm']) {
    assert.ok(html.includes(degree), `${degree} must remain selectable`);
  }
});

test('the chat transcript offers an edit control for every current answer', async () => {
  const { ConversationalCounsellor } = await vite.ssrLoadModule('/src/components/ConversationalCounsellor.tsx');
  const { AuthProvider } = await vite.ssrLoadModule('/src/lib/auth.tsx');

  let profile = emptyCounsellingProfile();
  profile = answer(profile, 'flow:student-name', { value: 'Asha Rao' });
  profile = answer(profile, 'flow:destination', { value: 'Abroad' });
  profile = answer(profile, 'flow:countries', { values: ['Canada'], value: 'Canada' });
  profile = answer(profile, 'flow:level', { value: "Master's" });
  profile = answer(profile, 'flow:course', { value: 'Computer Science' });
  profile = answer(profile, 'flow:specialization', { value: 'Artificial Intelligence' });

  const storage = memoryStorage();
  saveCounsellingState({
    version: 2,
    mode: 'guest',
    role: 'student',
    profile,
    conversation: [
      { id: 1, role: 'juno', text: 'Hi, I am Juno.' },
      { id: 2, role: 'user', text: 'Asha Rao', step: 'flow:student-name' },
      { id: 3, role: 'user', text: 'Abroad', step: 'flow:destination' },
      { id: 4, role: 'user', text: 'Canada', step: 'flow:countries' },
      { id: 5, role: 'user', text: "Master's", step: 'flow:level' },
      { id: 6, role: 'user', text: 'Computer Science', step: 'flow:course' },
      { id: 7, role: 'user', text: 'Artificial Intelligence', step: 'flow:specialization' },
    ],
    completed: false,
    savedCollegeIds: [],
    comparedCollegeIds: [],
    recommendationIds: [],
    updatedAt: Date.now(),
  }, storage);

  const original = globalThis.localStorage;
  const originalWindow = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(globalThis, 'window', {
    value: { SpeechRecognition: undefined, webkitSpeechRecognition: undefined },
    configurable: true,
  });
  try {
    const html = renderToStaticMarkup(
      createElement(
        AuthProvider,
        null,
        createElement(ConversationalCounsellor, {
          mode: 'guest',
          role: 'student',
          onRoleChange: () => {},
          onSignupReady: () => {},
        }),
      ),
    );
    const editButtons = html.match(/aria-label="Edit answer:/g) ?? [];
    assert.equal(editButtons.length, 6, 'each of the six current answers has its own edit control');
    assert.match(html, /Edit answer: Which programme level/);
    assert.match(html, /Edit answer: Which course/);
  } finally {
    if (original === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { value: original, configurable: true });
    }
    if (originalWindow === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).window;
    } else {
      Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
    }
  }
});

test('a signed-in account opens the Stage 1 discovery journey with the mode switch in the composer', async () => {
  const { ConversationalCounsellor } = await vite.ssrLoadModule('/src/components/ConversationalCounsellor.tsx');
  const { AuthProvider } = await vite.ssrLoadModule('/src/lib/auth.tsx');
  const { buildDiscoveryPlan, nextStepInPlan } = await vite.ssrLoadModule('/src/lib/stageOneFlow.ts');

  const storage = memoryStorage();
  saveCounsellingState({
    version: 2,
    mode: 'account',
    role: 'student',
    profile: emptyCounsellingProfile(),
    conversation: [
      { id: 1, role: 'juno', text: 'Hi, I am Juno.' },
      { id: 2, role: 'juno', text: 'To start, what should I call you?', step: 'flow:student-name' },
    ],
    completed: false,
    savedCollegeIds: [],
    comparedCollegeIds: [],
    recommendationIds: [],
    updatedAt: Date.now(),
  }, storage);

  const original = globalThis.localStorage;
  const originalWindow = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(globalThis, 'window', {
    value: { SpeechRecognition: undefined, webkitSpeechRecognition: undefined },
    configurable: true,
  });
  try {
    const html = renderToStaticMarkup(
      createElement(
        AuthProvider,
        null,
        createElement(ConversationalCounsellor, {
          mode: 'account',
          role: 'student',
          onRoleChange: () => {},
        }),
      ),
    );
    // The Journey header block is gone: no heading, no switch, no description.
    assert.doesNotMatch(html, /aria-label="Counselling journey"/);
    assert.doesNotMatch(html, /Stage 1 · Discovery</);
    assert.doesNotMatch(html, /A short discovery pass that ends in an indicative match report/);
    assert.doesNotMatch(html, />Journey</);
    // The journey is still switchable, from the composer's conversation-mode menu.
    assert.match(html, /aria-label="Conversation mode: Discovery\. Change mode"/);
    assert.match(html, /Stage 1 of 3 · Discovery/);
    // The first Stage 1 question is the same first question of the plan builder.
    const first = nextStepInPlan(
      buildDiscoveryPlan(emptyCounsellingProfile(), CONTEXT),
      emptyCounsellingProfile(),
    );
    assert.equal(first?.id, 'flow:student-name');
    assert.match(html, /what should I call you/i);
    assert.match(html, /data-step="flow:student-name"/, 'the Stage 1 answer panel must be active');
  } finally {
    if (original === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { value: original, configurable: true });
    }
    if (originalWindow === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).window;
    } else {
      Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
    }
  }
});

test('a completed Stage 1 plan renders the matches and scholarships inside the conversation dashboard', async () => {
  const { ConversationalCounsellor } = await vite.ssrLoadModule('/src/components/ConversationalCounsellor.tsx');
  const { AuthProvider } = await vite.ssrLoadModule('/src/lib/auth.tsx');
  const { buildDiscoveryPlan, nextStepInPlan } = await vite.ssrLoadModule('/src/lib/stageOneFlow.ts');

  let profile = prepareCounsellingProfile({ studentName: 'Asha Rao', destination: 'India' });
  const answers: Record<string, { value?: string; values?: string[]; skipped?: boolean }> = {
    'flow:level': { value: "Master's" },
    'flow:course': { value: 'Engineering' },
    'flow:onboarding:bachelorDegree': { value: 'B.Tech' },
    'flow:onboarding:bachelorField': { value: 'Computer Science' },
    'flow:onboarding:bachelorPercentage': { skipped: true },
    'flow:total-budget': { skipped: true },
  };
  for (let guard = 0; guard < 40; guard += 1) {
    const step = nextStepInPlan(buildDiscoveryPlan(profile, CONTEXT), profile);
    if (!step) break;
    const input = answers[step.id]
      ?? (step.kind === 'single'
        ? { value: step.options?.[0]?.value ?? 'Yes' }
        : step.kind === 'multi'
          ? { values: [step.options?.[0]?.value ?? 'Yes'] }
          : { value: '78' });
    const result = step.apply(profile, input, CONTEXT);
    assert.ok(result.ok, `${step.id}: ${(result as { error?: string }).error ?? ''}`);
    profile = (result as { ok: true; profile: StudentProfile }).profile;
  }

  const storage = memoryStorage();
  saveCounsellingState({
    version: 2,
    mode: 'guest',
    role: 'student',
    profile,
    conversation: [],
    completed: false,
    savedCollegeIds: [],
    comparedCollegeIds: [],
    recommendationIds: [],
    updatedAt: Date.now(),
  }, storage);

  const original = globalThis.localStorage;
  const originalWindow = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(globalThis, 'window', {
    value: { SpeechRecognition: undefined, webkitSpeechRecognition: undefined },
    configurable: true,
  });
  try {
    const html = renderToStaticMarkup(
      createElement(
        AuthProvider,
        null,
        createElement(ConversationalCounsellor, {
          mode: 'guest',
          role: 'student',
          onRoleChange: () => {},
          onSignupReady: () => {},
        }),
      ),
    );
    // One dashboard: the completed conversation accordion, the three live
    // university matches and the always-free scholarships inside that same
    // conversation area, then the Stage 2 hand-off. No paid unlock anywhere.
    assert.match(html, /Your conversation/);
    assert.match(html, /All questions answered/);
    assert.match(html, /Your university matches/);
    assert.match(html, /Loading live university recommendations from MeetUniversity/);
    assert.match(html, /Scholarship recommendations/);
    // No payment is connected, so nothing paid renders: no webinar, no dialog
    // and no payment claim. (The fourth unlock card renders with live match data.)
    assert.doesNotMatch(html, /Country Guidance Webinar/);
    assert.doesNotMatch(html, /Reserve a webinar seat/);
    assert.doesNotMatch(html, /id="stage-one-webinar"/);
    assert.doesNotMatch(html, /role="dialog"/);
    assert.doesNotMatch(html, /payment (successful|complete|received)|already paid|unlocked successfully/i);
    assert.match(html, /Stage 2 — Evaluate/);
    assert.match(html, /₹1,999/);
    assert.match(html, /Open Stage 2 · Evaluate/);
    assert.match(html, /Payments and bookings are not connected/i);
    const conversationIndex = html.indexOf('Your conversation');
    const resultsIndex = html.indexOf('id="counselling-results"');
    const universitiesIndex = html.indexOf('Your university matches');
    const scholarshipsIndex = html.indexOf('Scholarship recommendations');
    const stageTwoIndex = html.indexOf('Stage 2 — Evaluate');
    assert.ok(conversationIndex >= 0, 'the completed conversation accordion renders');
    assert.ok(resultsIndex > conversationIndex, 'the results sit under the conversation header');
    assert.ok(universitiesIndex > resultsIndex, 'the university matches are inside the results block');
    assert.ok(universitiesIndex < scholarshipsIndex, 'scholarships follow the university matches');
    assert.ok(scholarshipsIndex < stageTwoIndex, 'the Stage 2 hand-off comes last');
    // The results are inside the "Ask Juno counselling" section — the conversation
    // card — not a dashboard section outside it.
    const counsellingStart = html.indexOf('aria-label="Ask Juno counselling"');
    assert.ok(counsellingStart >= 0 && counsellingStart < resultsIndex);
    assert.equal(
      html.slice(counsellingStart, resultsIndex).includes('</section>'),
      false,
      'the conversation dashboard does not close before the results render',
    );
    // The separate Stage 1 report framing and the requirements summary stay gone.
    assert.doesNotMatch(html, /indicative university match report/i);
    assert.doesNotMatch(html, /The plan Juno matched against/);
    // Nothing is presented as paid, unlocked or purchased.
    assert.doesNotMatch(html, /payment (successful|complete)|already paid|unlocked by your payment|payment received/i);
    assert.doesNotMatch(html, /registration (confirmed|complete)|seat (reserved|confirmed)/i);
  } finally {
    if (original === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { value: original, configurable: true });
    }
    if (originalWindow === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).window;
    } else {
      Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
    }
  }
});
