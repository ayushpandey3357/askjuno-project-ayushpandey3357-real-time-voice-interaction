// ============================================================================
// ASK JUNO — scholarship search, filters and sorting
// ============================================================================
// Uses only fields returned by the Scholarship Engine. Missing deadlines or
// non-numeric award values sort last instead of being invented.
// ============================================================================
import type { EngineScholarship } from './api.ts';
import type { ScholarshipMatchCategory, ScholarshipWithMatch } from './scholarshipMatching.ts';

export type ScholarshipEligibilityFilter = 'all' | ScholarshipMatchCategory | 'api_verified';
export type ScholarshipSort = 'deadline' | 'amount' | 'verified';

export interface ScholarshipFilterState {
  search: string;
  studyLevel: string;
  studyField: string;
  eligibility: ScholarshipEligibilityFilter;
  status: string;
  sort: ScholarshipSort;
}

export const DEFAULT_SCHOLARSHIP_FILTERS: ScholarshipFilterState = {
  search: '',
  studyLevel: '',
  studyField: '',
  eligibility: 'all',
  status: '',
  sort: 'deadline',
};

export interface ScholarshipFilterOptions {
  studyLevels: string[];
  studyFields: string[];
  statuses: string[];
}

function norm(value: string | null | undefined): string {
  return String(value ?? '').trim().toLowerCase();
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function getScholarshipFilterOptions(items: EngineScholarship[]): ScholarshipFilterOptions {
  return {
    studyLevels: uniqueSorted(items.flatMap((item) => item.studyLevels)),
    studyFields: uniqueSorted(items.flatMap((item) => item.studyFields)),
    statuses: uniqueSorted(items.map((item) => item.applicationStatus || '').filter(Boolean)),
  };
}

function matchesSearch(item: EngineScholarship, search: string): boolean {
  const q = norm(search);
  if (!q) return true;
  const haystack = [
    item.scholarshipName,
    item.provider,
    item.countryName,
    item.eligibilityBasis,
    ...item.studyLevels,
    ...item.studyFields,
    ...item.eligibleNationalities,
    ...item.eligibilityRequirements,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return q.split(/\s+/).every((word) => haystack.includes(word));
}

function deadlineSortValue(item: EngineScholarship, deadlineState: string): number {
  if (deadlineState !== 'upcoming' && deadlineState !== 'closing_soon') return Number.POSITIVE_INFINITY;
  if (!item.applicationDeadlineIso) return Number.POSITIVE_INFINITY;
  const time = Date.parse(`${item.applicationDeadlineIso}T23:59:59.999Z`);
  return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
}

function eligibilityRank(status: string): number {
  if (status === 'verified') return 0;
  if (status === 'unknown') return 1;
  return 2;
}

export function filterAndSortScholarships(
  items: ScholarshipWithMatch[],
  filters: ScholarshipFilterState,
): ScholarshipWithMatch[] {
  const level = norm(filters.studyLevel);
  const field = norm(filters.studyField);
  const status = norm(filters.status);

  const filtered = items.filter(({ scholarship, match }) => {
    if (!matchesSearch(scholarship, filters.search)) return false;
    if (level && !scholarship.studyLevels.some((value) => norm(value) === level)) return false;
    if (field && !scholarship.studyFields.some((value) => norm(value) === field)) return false;
    if (status && norm(scholarship.applicationStatus) !== status) return false;
    if (filters.eligibility === 'api_verified') {
      if (match.apiEligibility !== 'verified') return false;
    } else if (filters.eligibility !== 'all' && match.category !== filters.eligibility) {
      return false;
    }
    return true;
  });

  return filtered
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const a = left.item;
      const b = right.item;
      let result = 0;

      if (filters.sort === 'amount') {
        const aAmount = a.scholarship.awardAmount;
        const bAmount = b.scholarship.awardAmount;
        if (aAmount == null && bAmount == null) result = 0;
        else if (aAmount == null) result = 1;
        else if (bAmount == null) result = -1;
        else result = bAmount - aAmount;
      } else if (filters.sort === 'verified') {
        result = eligibilityRank(a.match.apiEligibility) - eligibilityRank(b.match.apiEligibility);
      } else {
        const aDeadline = deadlineSortValue(a.scholarship, a.match.deadlineState);
        const bDeadline = deadlineSortValue(b.scholarship, b.match.deadlineState);
        if (aDeadline === bDeadline) result = 0;
        else result = aDeadline - bDeadline;
      }

      if (result === 0) {
        result = a.scholarship.scholarshipName.localeCompare(b.scholarship.scholarshipName);
      }
      if (result === 0) result = left.index - right.index;
      return result;
    })
    .map(({ item }) => item);
}
