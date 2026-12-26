import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUDGET_PRESETS,
  abroadCostFloorINR,
  budgetLabelFor,
  budgetPresetsFor,
  livingPerYearFor,
} from '../src/lib/destinationCost.ts';

test('budget bands are generic INR bands with no hardcoded country costs', () => {
  assert.deepEqual(
    BUDGET_PRESETS.map((item) => item.label),
    ['Under ₹10 lakh', '₹10–20 lakh', '₹20–35 lakh', '₹35–50 lakh', '₹50 lakh+'],
  );
  for (const item of BUDGET_PRESETS) {
    assert.ok(item.capINR > item.fromLakh * 100000, `${item.label} cap must exceed its lower edge`);
  }
});

test('all destinations use the same neutral bands and no live cost floor is invented', () => {
  const labels = budgetPresetsFor('Abroad', 'Canada').map((item) => item.label);
  assert.deepEqual(labels, BUDGET_PRESETS.map((item) => item.label));
  assert.deepEqual(budgetPresetsFor('India').map((item) => item.label), labels);
  assert.deepEqual(budgetPresetsFor('Abroad', 'Germany').map((item) => item.label), labels);
  assert.equal(abroadCostFloorINR('UK, Canada'), null);
  assert.equal(abroadCostFloorINR('Canada'), null);
});

test('budget labels resolve for each band and living costs stay unavailable', () => {
  assert.equal(budgetLabelFor(4000000), '₹35–50 lakh');
  assert.equal(budgetLabelFor(1500000), '₹10–20 lakh');
  assert.equal(budgetLabelFor(900000), 'Under ₹10 lakh');
  assert.equal(budgetLabelFor(7500000), '₹50 lakh+');
  assert.equal(budgetLabelFor(9000000), '₹75 lakh+');
  assert.equal(livingPerYearFor('canada', 'CAD'), null);
  assert.equal(livingPerYearFor(null, 'INR'), null);
});
