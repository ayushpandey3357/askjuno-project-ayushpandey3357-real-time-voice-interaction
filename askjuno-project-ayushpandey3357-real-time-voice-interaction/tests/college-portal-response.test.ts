import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CollegeProviderError,
  PORTAL_UNAVAILABLE_MESSAGE,
  fetchPortalCollegeItems,
  readPortalCollegesResponse,
  readPortalItemsResponse,
} from '../src/lib/portalResponse.ts';

test('successful empty portal response returns an empty list', async () => {
  const items = await fetchPortalCollegeItems(async () => ({
    success: true,
    enabled: true,
    items: [],
  }));
  assert.deepEqual(items, []);
});

test('successful empty response with an explicit available flag returns an empty list', () => {
  const items = readPortalCollegesResponse({
    success: true,
    enabled: true,
    available: true,
    items: [],
  });
  assert.deepEqual(items, []);
});

test('successful portal response keeps its university items', async () => {
  const rows = [{ id: 'portal-1', name: 'Portal university' }];
  const items = await fetchPortalCollegeItems(async () => ({
    success: true,
    enabled: true,
    items: rows,
  }));
  assert.deepEqual(items, rows);
});

test('portal unavailable response throws a provider error, not an empty list', async () => {
  await assert.rejects(
    () => fetchPortalCollegeItems(async () => ({
      success: true,
      enabled: true,
      available: false,
      items: [],
    })),
    (error: unknown) => {
      assert.ok(error instanceof CollegeProviderError);
      assert.equal(error.message, PORTAL_UNAVAILABLE_MESSAGE);
      return true;
    },
  );
});

test('disabled portal response throws a provider error', async () => {
  await assert.rejects(
    () => fetchPortalCollegeItems(async () => ({
      success: true,
      enabled: false,
      items: [],
    })),
    CollegeProviderError,
  );
});

test('failed portal request throws a provider error', async () => {
  await assert.rejects(
    () => fetchPortalCollegeItems(async () => {
      throw new Error('connect ECONNREFUSED');
    }),
    CollegeProviderError,
  );
});

test('generic portal list reader distinguishes provider failure from a legitimate empty list', () => {
  assert.throws(
    () => readPortalItemsResponse({ success: true, enabled: true, available: false, items: [] }),
    CollegeProviderError,
  );
  assert.throws(
    () => readPortalItemsResponse({ success: true, enabled: false, items: [] }),
    CollegeProviderError,
  );
  assert.deepEqual(
    readPortalItemsResponse({ success: true, enabled: true, available: true, items: [] }),
    [],
  );
});

test('malformed portal response throws a provider error', () => {
  assert.throws(() => readPortalCollegesResponse({ success: true, enabled: true }), CollegeProviderError);
  assert.throws(() => readPortalCollegesResponse({ success: false, items: [] }), CollegeProviderError);
  assert.throws(() => readPortalCollegesResponse(null), CollegeProviderError);
});

test('guest search limit error is passed through unchanged', async () => {
  const guestLimit = Object.assign(new Error('Search limit reached'), { status: 429 });
  await assert.rejects(
    () => fetchPortalCollegeItems(async () => {
      throw guestLimit;
    }),
    (error: unknown) => {
      assert.equal(error, guestLimit);
      return true;
    },
  );
});
