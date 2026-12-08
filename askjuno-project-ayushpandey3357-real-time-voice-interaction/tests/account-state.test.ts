import assert from 'node:assert/strict';
import test from 'node:test';
import { hasGuestAccountData, readGuestAccountState } from '../src/lib/accountState.ts';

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
