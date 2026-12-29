// ============================================================================
// ASK JUNO — university ranking order
// ============================================================================
// A single, pure ordering helper for every recommendation surface. When the
// student selects "Better university rankings", records are ordered by the
// numeric value in the live MeetUniversity `ranking` field (ascending, so #1
// comes before #2). Records without a usable ranking follow the ranked
// records; within the unranked group the caller's existing relevance order is
// preserved.
//
// The field is the only ranking signal available from the provider. This
// module never invents a rank, uses popularity, or falls back to local data.
// ============================================================================
import type { College, StudentProfile } from '../types.ts';
import { normalizePriorities } from './countryRecommendation.ts';

export const UNIVERSITY_RANKING_PRIORITY = 'Better university rankings';

export interface ParsedUniversityRank {
  /** Positive integer parsed from the published ranking label. */
  rank: number;
  /** The provider's original label, kept for display. */
  label: string;
}

/**
 * Parse the single ranking value the provider returns.
 *
 * Examples: "#18" -> 18, "#94 US NEWS" -> 94, "851-900" -> 851.
 * Null, blank, non-numeric, zero and negative values return null. Rank 1 is a
 * valid published rank and is intentionally kept (the country-fit quality
 * score has a separate placeholder guard and is not used here).
 */
export function parseUniversityRank(raw: unknown): ParsedUniversityRank | null {
  if (raw == null) return null;
  const label = String(raw).trim();
  if (!label) return null;
  const match = label.match(/-?\d+/);
  if (!match) return null;
  const rank = Number(match[0]);
  if (!Number.isFinite(rank) || !Number.isInteger(rank) || rank < 1) return null;
  return { rank, label };
}

/** True when the saved profile selected the university-ranking priority. */
export function hasUniversityRankingPriority(
  profile?: Partial<StudentProfile> | null,
): boolean {
  if (!profile) return false;
  // The multi-select answer is authoritative when it is present. Only fall back
  // to the older single-answer field when the current list is empty, so a stale
  // legacy value cannot override the student's latest choice.
  const current = Array.isArray(profile.countryPriorities)
    ? profile.countryPriorities.filter((value) => String(value ?? '').trim())
    : [];
  const values = current.length > 0
    ? current
    : [profile.profileFitAnswers?.priorities ?? ''];
  return normalizePriorities(values).includes(UNIVERSITY_RANKING_PRIORITY);
}

/**
 * Stable ranking-first sort. Items with a parsed rank come first, in ascending
 * rank order. Missing/invalid ranks stay after them in their original order.
 * The input array is never mutated.
 */
export function sortByUniversityRanking<T>(
  items: readonly T[],
  getCollege: (item: T) => College | null | undefined,
): T[] {
  return items
    .map((item, index) => ({
      item,
      index,
      rank: parseUniversityRank(getCollege(item)?.ranking)?.rank ?? null,
    }))
    .sort((left, right) => {
      if (left.rank != null && right.rank != null && left.rank !== right.rank) {
        return left.rank - right.rank;
      }
      if (left.rank != null && right.rank == null) return -1;
      if (left.rank == null && right.rank != null) return 1;
      // Equal ranks (or both unranked) keep the caller's established order.
      return left.index - right.index;
    })
    .map((entry) => entry.item);
}

/**
 * Apply ranking-first order only when the profile chose the ranking priority.
 * Other priorities keep their existing relevance/affordability order exactly.
 */
export function applyUniversityPriorityOrder<T>(
  items: readonly T[],
  getCollege: (item: T) => College | null | undefined,
  profile?: Partial<StudentProfile> | null,
): T[] {
  if (!hasUniversityRankingPriority(profile)) return [...items];
  return sortByUniversityRanking(items, getCollege);
}
