import assert from 'node:assert/strict';
import test from 'node:test';
import { isErrorVisibleForMessage } from '../src/lib/chatValidation.ts';

test('chat validation errors render only beneath the active question', () => {
  const countryError = 'Select at least one country.';
  assert.equal(isErrorVisibleForMessage(countryError, 10, 12), false);
  assert.equal(isErrorVisibleForMessage(countryError, 12, 12), true);
  assert.equal(isErrorVisibleForMessage('', 12, 12), false);
  assert.equal(isErrorVisibleForMessage(countryError, 12, null), false);
});
