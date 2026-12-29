import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyUniversityPriorityOrder,
  hasUniversityRankingPriority,
  parseUniversityRank,
  sortByUniversityRanking,
} from '../src/lib/universityRanking.ts';
import type { College } from '../src/types.ts';

function college(ranking: string | null | undefined): College {
  return { ranking } as College;
}

test('ranking values from the live field are parsed safely', () => {
  assert.deepEqual(parseUniversityRank('#18'), { rank: 18, label: '#18' });
  assert.deepEqual(parseUniversityRank('#94 US NEWS'), { rank: 94, label: '#94 US NEWS' });
  assert.deepEqual(parseUniversityRank('851-900'), { rank: 851, label: '851-900' });
  assert.deepEqual(parseUniversityRank('1'), { rank: 1, label: '1' });
  assert.deepEqual(parseUniversityRank('Rank 12'), { rank: 12, label: 'Rank 12' });
  for (const invalid of [null, undefined, '', '   ', 'N/A', 'Unranked', '#0', '0', '-4']) {
    assert.equal(parseUniversityRank(invalid), null, `expected ${String(invalid)} to be unusable`);
  }
});

test('ranking priority is detected from saved country priorities and the legacy fallback', () => {
  assert.equal(hasUniversityRankingPriority({ countryPriorities: ['Better university rankings'] }), true);
  assert.equal(hasUniversityRankingPriority({ profileFitAnswers: { priorities: 'Better university rankings' } }), true);
  assert.equal(
    hasUniversityRankingPriority({
      countryPriorities: [],
      profileFitAnswers: { priorities: 'university quality and rankings' },
    }),
    true,
    'a priority saved only in the older profile-fit answer still persists',
  );
  assert.equal(hasUniversityRankingPriority({ countryPriorities: ['Affordable education'] }), false);
  assert.equal(
    hasUniversityRankingPriority({
      countryPriorities: ['Affordable education'],
      profileFitAnswers: { priorities: 'Better university rankings' },
    }),
    false,
    'the current multi-select answer wins over a stale legacy fallback',
  );
  assert.equal(hasUniversityRankingPriority(null), false);
});

test('ranking order is ascending and unranked records keep their prior order at the end', () => {
  const items = [
    { id: 'a', ranking: '#42' },
    { id: 'b', ranking: null },
    { id: 'c', ranking: '#7' },
    { id: 'd', ranking: 'N/A' },
    { id: 'e', ranking: '851-900' },
  ];
  const ordered = sortByUniversityRanking(items, (item) => college(item.ranking));
  assert.deepEqual(ordered.map((item) => item.id), ['c', 'a', 'e', 'b', 'd']);
  assert.deepEqual(items.map((item) => item.id), ['a', 'b', 'c', 'd', 'e'], 'input is not mutated');
});

test('equal ranks keep the existing relevance order, and no priority leaves order untouched', () => {
  const items = [
    { id: 'first', ranking: '#12' },
    { id: 'second', ranking: '#12' },
    { id: 'third', ranking: null },
  ];
  assert.deepEqual(
    sortByUniversityRanking(items, (item) => college(item.ranking)).map((item) => item.id),
    ['first', 'second', 'third'],
  );
  assert.deepEqual(
    applyUniversityPriorityOrder(items, (item) => college(item.ranking), { countryPriorities: ['Affordable education'] })
      .map((item) => item.id),
    ['first', 'second', 'third'],
  );
});

test('the ranking priority keeps the complete eligible set and sorts it before any page slice', () => {
  const items = Array.from({ length: 25 }, (_, index) => ({
    id: `item-${index + 1}`,
    ranking: index % 5 === 0 ? null : `#${100 - index}`,
  }));
  const ordered = applyUniversityPriorityOrder(
    items,
    (item) => college(item.ranking),
    { countryPriorities: ['Better university rankings'] },
  );
  const parsed = ordered.map((item) => (item.ranking ? Number(item.ranking.slice(1)) : null));
  assert.equal(ordered.length, items.length, 'no recommendation is dropped or duplicated');
  assert.deepEqual(
    parsed.filter((rank) => rank != null),
    parsed.filter((rank) => rank != null).slice().sort((a, b) => Number(a) - Number(b)),
    'ranked records are strictly ascending',
  );
  const firstUnranked = parsed.indexOf(null);
  assert.ok(firstUnranked > 0);
  assert.ok(parsed.slice(firstUnranked).every((rank) => rank == null), 'unranked records are last');
});
