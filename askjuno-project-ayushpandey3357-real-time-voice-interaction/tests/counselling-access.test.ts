import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearCounsellingGateFlag,
  clearPendingCounselling,
  getCompletedCounsellingStepCount,
  getPendingCounselling,
  hasCounsellingGateFlag,
  markCounsellingGateRequired,
  needsCounsellingAuth,
  savePendingCounselling,
} from '../src/lib/counsellingAccess.ts';
import { EMPTY_PROFILE_FIT_ANSWERS } from '../src/lib/valueFirst.ts';
import { getNextJourneyStep } from '../src/lib/journey.ts';
import type { StudentProfile } from '../src/types.ts';

function profile(overrides: Partial<StudentProfile> = {}): StudentProfile {
  return {
    destination: '',
    location: '',
    level: '',
    course: '',
    budget: '',
    specialization: '',
    specializationSkipped: false,
    academicQualification: '',
    qualificationSkipped: false,
    careerInterest: '',
    careerInterestSkipped: false,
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
    studentName: 'Guest',
    studentEmail: '',
    phone: '',
    services: [],
    servicesCompleted: false,
    profileFitAnswers: { ...EMPTY_PROFILE_FIT_ANSWERS },
    ...overrides,
  };
}

test('counts completed counselling steps from profile answers, not messages or searches', () => {
  assert.equal(getCompletedCounsellingStepCount(profile()), 0);
  assert.equal(getCompletedCounsellingStepCount(profile({ destination: 'India' })), 1);
  assert.equal(
    getCompletedCounsellingStepCount(profile({ destination: 'India', location: 'Delhi' })),
    2,
  );
  assert.equal(
    getCompletedCounsellingStepCount(profile({
      destination: 'India',
      location: 'Delhi',
      level: "Master's",
    })),
    3,
  );
  // Route metadata and inner steps do not change the main journey step count.
  assert.equal(
    getCompletedCounsellingStepCount(profile({
      destination: 'Both',
      destinationRoute: 'explore-both',
      location: 'Germany',
    })),
    2,
  );
});

test('a guest can finish the counselling journey without an account; only an explicit gate flag blocks', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });

  try {
    const threeSteps = profile({ destination: 'India', location: 'Delhi', level: 'MBA' });
    const fullJourney = profile({
      destination: 'India',
      location: 'Delhi',
      level: "Bachelor's",
      course: 'Computer Science',
      specializationSkipped: true,
      budgetSkipped: true,
      academicQualification: 'Class 12',
      marks: 82,
      profileFitAnswers: {
        qualification: 'Class 12',
        academicScore: '82%',
        workExperience: 'No experience / Fresher',
        priorities: 'Affordable education',
        englishProficiency: 'IELTS / TOEFL completed',
      },
      accommodationSkipped: true,
    });
    assert.equal(getNextJourneyStep(fullJourney), 'colleges');
    assert.equal(needsCounsellingAuth(threeSteps, false), false);
    assert.equal(needsCounsellingAuth(fullJourney, false), false);

    markCounsellingGateRequired();
    assert.equal(needsCounsellingAuth(fullJourney, false), true);
    assert.equal(needsCounsellingAuth(fullJourney, true), false);
    clearCounsellingGateFlag();
    assert.equal(needsCounsellingAuth(fullJourney, false), false);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('pending counselling progress is saved and restored for continuation at the next step', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });

  try {
    const savedProfile = profile({ destination: 'Abroad', location: 'Germany', level: 'MBA' });
    const conversation = [
      { id: 1, role: 'juno' as const, text: 'Where do you want to study?', step: 'destination' },
      { id: 2, role: 'user' as const, text: 'Study Abroad' },
    ];
    savePendingCounselling({
      profile: savedProfile,
      role: 'student',
      conversation,
      nextStep: 'course',
    });
    markCounsellingGateRequired();

    const pending = getPendingCounselling();
    assert.ok(pending);
    assert.equal(pending?.profile.destination, 'Abroad');
    assert.equal(pending?.profile.location, 'Germany');
    assert.equal(pending?.profile.level, 'MBA');
    assert.equal(pending?.nextStep, 'course');
    assert.deepEqual(pending?.conversation, conversation);
    assert.equal(hasCounsellingGateFlag(), true);

    clearPendingCounselling();
    clearCounsellingGateFlag();
    assert.equal(getPendingCounselling(), null);
    assert.equal(hasCounsellingGateFlag(), false);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('the counselling gate stays separate from the free-search limit', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });

  try {
    markCounsellingGateRequired();
    assert.equal(storage.has('askjuno_counselling_gate_required'), true);
    assert.equal(storage.has('askjuno_pending_search'), false);
    clearCounsellingGateFlag();
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
