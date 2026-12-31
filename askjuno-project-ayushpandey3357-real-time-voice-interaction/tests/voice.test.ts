import assert from 'node:assert/strict';
import test from 'node:test';
import { matchExactChoice, matchSpokenChoice, matchSpokenChoices } from '../src/lib/voice.ts';

const destinations = [
  { label: 'India', value: 'India' },
  { label: 'Abroad', value: 'Abroad' },
  { label: 'Both', value: 'Both' },
];

test('matches a spoken choice inside a natural sentence', () => {
  assert.deepEqual(matchSpokenChoice('I would like to study abroad', destinations), destinations[1]);
});

test('matches punctuation and casing without matching partial words', () => {
  assert.deepEqual(matchSpokenChoice('INDIA, please!', destinations), destinations[0]);
  assert.equal(matchSpokenChoice('chair', [{ label: 'India', value: 'India' }]), null);
});

test('returns all distinct choices for a multi-select answer', () => {
  const services = [
    { label: 'Visa Support', value: 'visa' },
    { label: 'Scholarship Guidance', value: 'scholarship' },
    { label: 'Test Preparation', value: 'test-prep' },
  ];
  assert.deepEqual(
    matchSpokenChoices('I need visa support and scholarship guidance', services),
    services.slice(0, 2),
  );
});

test('does not guess when a transcript names multiple equally relevant choices', () => {
  assert.equal(matchSpokenChoice('India or abroad', destinations), null);
});

test('an option said or typed verbatim wins over the phrase matcher', () => {
  const countries = [
    { label: 'India', value: 'India' },
    { label: 'Abroad', value: 'Abroad' },
    { label: 'Both India and abroad', value: 'Both India and abroad' },
  ];
  // The phrase matcher reads this as ambiguous (it also contains "India" and
  // "abroad"); the exact match is the answer the student means.
  assert.equal(matchSpokenChoice('both india and abroad', countries), null);
  assert.deepEqual(matchExactChoice('both india and abroad', countries), countries[2]);
  assert.equal(matchExactChoice('both india and abroad in 2027', countries), null);
});
