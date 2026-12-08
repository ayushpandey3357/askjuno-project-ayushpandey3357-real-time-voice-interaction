import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ABROAD_COST_FALLBACK,
  DESTINATION_COSTS,
  abroadCostFloorINR,
  budgetLabelFor,
  budgetPresetsFor,
  costCeilingForProfile,
  costFloorForProfile,
  countryKeyFromLocation,
  livingPerYearFor,
} from '../src/lib/destinationCost.ts';

test('every destination band starts at that destination cost floor', () => {
  for (const [key, profile] of Object.entries(DESTINATION_COSTS)) {
    if (key === 'india') continue;
    const floorLakh = costFloorForProfile(profile) / 100000;
    assert.equal(
      profile.bands[0].fromLakh,
      floorLakh,
      `${key}: first band must start at the floor`,
    );
    for (const item of profile.bands) {
      assert.ok(
        item.capINR > item.fromLakh * 100000,
        `${key}: ${item.label} cap must exceed its lower edge`,
      );
    }
  }
});

test('Canada never offers a band below its ~₹28 lakh floor', () => {
  const labels = budgetPresetsFor('Abroad', 'Canada').map((item) => item.label);
  assert.deepEqual(labels, ['₹28–40 lakh', '₹40–50 lakh', '₹50–60 lakh', '₹60 lakh+']);
  assert.ok(!labels.some((label) => /Under ₹15/.test(label)));
});

test('Abroad with no country picked starts at the same floor its snapshot shows', () => {
  const floorLakh = costFloorForProfile(ABROAD_COST_FALLBACK) / 100000;
  const ceilingLakh = costCeilingForProfile(ABROAD_COST_FALLBACK) / 100000;
  // The cost snapshot for this case reads ₹28–66 lakh / year.
  assert.equal(floorLakh, 28);
  assert.equal(ceilingLakh, 66);
  assert.equal(ABROAD_COST_FALLBACK.bands[0].fromLakh, floorLakh);

  const noCountry = budgetPresetsFor('Abroad').map((item) => item.label);
  assert.deepEqual(noCountry, ['₹28–40 lakh', '₹40–50 lakh', '₹50–60 lakh', '₹60 lakh+']);
  assert.ok(!noCountry.some((label) => /Under ₹15/.test(label)));
  assert.ok(
    budgetPresetsFor('Abroad').every(
      (item) => item.value >= costFloorForProfile(ABROAD_COST_FALLBACK),
    ),
  );

  // Same answer for the "Other countries" / "Help me choose" sentinels.
  assert.deepEqual(
    budgetPresetsFor('Abroad', 'Other countries').map((item) => item.label),
    noCountry,
  );
  assert.deepEqual(
    budgetPresetsFor('Abroad', 'Help me choose').map((item) => item.label),
    noCountry,
  );
});

test('one country uses its own bands; several use the cheapest selected floor', () => {
  assert.equal(budgetPresetsFor('Abroad', 'Germany')[0].label, 'Under ₹15 lakh');
  assert.equal(abroadCostFloorINR('UK, Canada'), 2500000);
  const multi = budgetPresetsFor('Abroad', 'UK, Canada');
  assert.ok(multi.length >= 3);
  assert.ok(!multi.some((item) => item.value < 2500000));
});

test('India keeps the Indian bands and labels resolve for every list', () => {
  assert.equal(budgetPresetsFor('India')[0].label, 'Under ₹10 lakh');
  assert.equal(budgetPresetsFor('Both', 'Canada')[0].label, 'Under ₹10 lakh');
  assert.equal(budgetLabelFor(4000000), '₹28–40 lakh');
  assert.equal(budgetLabelFor(1500000), 'Under ₹15 lakh');
});

test('per-college all-in cost uses the destination living cost', () => {
  assert.equal(countryKeyFromLocation('Canada'), 'canada');
  assert.equal(countryKeyFromLocation('India'), null);
  assert.equal(livingPerYearFor(countryKeyFromLocation('Canada'), 'CAD'), 1200000);
  assert.equal(livingPerYearFor(null, 'INR'), 200000);
});
