import assert from 'node:assert/strict';
import test from 'node:test';
import { clearGuestAccountData, hasGuestAccountData, readGuestAccountState } from '../src/lib/accountState.ts';

test('legacy guest comparison IDs are included when migrating into an account', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map<string, string>([
    ['askjuno_guest_data', JSON.stringify({})],
    ['askjuno_compare', JSON.stringify(['college-1', 'college-2', 'college-1'])],
  ]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      removeItem: (key: string) => storage.delete(key),
    },
  });

  try {
    const state = readGuestAccountState('student');
    assert.deepEqual(state.comparedCollegeIds, ['college-1', 'college-2']);
    assert.equal(hasGuestAccountData(state), true);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('questionnaire profile overrides do not erase saved guest details with empty fields', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map<string, string>([
    ['askjuno_guest_data', JSON.stringify({ profile: { phone: '9999999999', destination: 'Abroad', marks: '80' } })],
  ]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      removeItem: (key: string) => storage.delete(key),
    },
  });

  try {
    const state = readGuestAccountState('student', {
      phone: '',
      destination: 'Both',
      marks: '',
      course: 'Management',
    } as any);
    assert.equal(state.profile.phone, '9999999999');
    assert.equal(state.profile.marks, '80');
    assert.equal(state.profile.destination, 'Both');
    assert.equal(state.profile.course, 'Management');

    storage.set('askjuno_questionnaire_state', '{}');
    clearGuestAccountData();
    assert.equal(storage.has('askjuno_questionnaire_state'), false);
    assert.equal(storage.has('askjuno_guest_data'), false);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
