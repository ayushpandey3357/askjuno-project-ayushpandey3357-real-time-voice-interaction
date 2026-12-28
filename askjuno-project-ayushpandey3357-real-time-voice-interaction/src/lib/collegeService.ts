// ============================================================================
// ASK JUNO — centralised college data service
// ============================================================================
//
// This is the single source of truth for college data. It:
//   - fetches from real APIs where available (verified & normalised),
//   - normalises different providers into one consistent College shape,
//   - caches results (sessionStorage) to avoid duplicate requests,
//   - handles API failures, rate limits and empty responses,
//   - does NOT fall back to the offline mock catalogue: API failures throw a
//     provider error so callers can show an unavailable message and a retry option,
//   - tracks data source + last-updated timestamps,
//   - NEVER exposes API keys (they live only in env / server-side).
//
// DATA PROVIDERS (verified where possible):
//   - MuCommissionSearchPortal   -> partner courses/universities via the Ask
//                                   Juno server proxy (/api/portal/colleges);
//                                   credentials stay server-side
//   - Urban Institute IPEDS API  -> US colleges (free, no key)
//   - College Scorecard API      -> US colleges (free api.data.gov key)
//   - Offline mock catalogue     -> NOT used as production data (src/data.ts)
//
// NOTE: AISHE / UGC / AICTE / NIRF (India) do not currently expose a clean
// public REST API. For India, the offline catalogue is used until a verified
// provider is integrated. See README "External dependencies".
// ============================================================================

import { annualCostINR, collegeMatchesLocation, countryMatchKey } from '../data.ts';
import { api } from './api.ts';
import { CollegeProviderError, PORTAL_UNAVAILABLE_MESSAGE, fetchPortalCollegeItems } from './portalResponse.ts';
import type { College, Destination, ProgrammeLevel } from '../types';

export { CollegeProviderError, PORTAL_UNAVAILABLE_MESSAGE };

// Union of valid course categories (used to validate live-API course strings).

// ---------------------------------------------------------------------------
// Configuration (env-driven — keys are NOT in frontend code)
// ---------------------------------------------------------------------------
// MeetUniversity is the only college/university source. It is reached through
// the Ask Juno server proxy so credentials stay server-side.

// MuCommissionSearchPortal is used when the Ask Juno server has it configured.
// The server returns no items when it is disabled or unreachable, in which
// case the remaining sources (and finally the catalogue) are used.
// ---------------------------------------------------------------------------
// Normalised College shape builder
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// MuCommissionSearchPortal (via the Ask Juno server proxy)
// ---------------------------------------------------------------------------
async function fetchFromPortal(query: CollegeQuery): Promise<College[]> {
  return fetchPortalCollegeItems<College>(() =>
    api.portal.colleges({
      destination: query.destination,
      location: query.location,
      level: query.level,
      course: query.course,
    }),
  );
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
export interface CollegeQuery {
  destination: Destination | '';
  location: string;
  level: ProgrammeLevel | '';
  course: string;
  budget: number; // INR
  marks?: number;
}

/**
 * Fetch colleges from MeetUniversity. A successful response with no matches
 * returns []. Provider failures throw CollegeProviderError so callers can show
 * an unavailable state and a retry option. Guest limit (429) errors pass through.
 */
export async function getColleges(query?: CollegeQuery): Promise<College[]> {
  if (!query) return [];
  return applyFilters(await fetchFromPortal(query), query);
}

/**
 * Filter + normalise a college list by student preferences.
 */
export function applyFilters(
  colleges: College[],
  query?: CollegeQuery
): College[] {
  if (!query) return colleges;

  const { destination, location, level, course, budget, marks } = query;

  let results = colleges.filter((c) => {
    const collegeCountryKey = countryMatchKey(c.country);
    // destination
    if (destination === 'India' && collegeCountryKey !== 'india') return false;
    if (destination === 'Abroad' && collegeCountryKey === 'india') return false;

    // location — "Open to suggestions" or "Other countries" means no location constraint
    if (
      location &&
      location !== 'Open to suggestions' &&
      location !== 'Other' &&
      location !== 'Other countries'
    ) {
      const locs = location.split(',').map((item) => item.trim()).filter(Boolean);
      const matches = locs.some((loc) => collegeMatchesLocation(c, loc));
      // When comparing India vs Abroad, keep Indian institutions matching course/level alongside selected countries
      const includeIndiaForCompare = destination === 'Both' && collegeCountryKey === 'india';
      if (!matches && !includeIndiaForCompare) return false;
    }

    // level. MBA requires a verified MBA-titled postgraduate programme row.
    if (level === 'MBA') {
      const hasVerifiedMba = (c.courseDetails || []).some((course) =>
        /\bMBA\b|master of business administration/i.test(String(course.name || '')) &&
        (course.level === "Master's" || course.level === 'MBA'),
      );
      if (!hasVerifiedMba) return false;
    } else if (level && level !== 'Other' && !c.levels.includes(level)) {
      return false;
    }

    // course
    if (course && course !== 'Other') {
      const ok = c.courses.some((crs) =>
        crs.toLowerCase().includes(course.toLowerCase())
      );
      if (!ok) return false;
    }

    return true;
  });

  // budget — compared on the ALL-IN annual cost (tuition + living), the basis the
  // student was asked about; tuition alone made foreign years look far cheaper.
  // Prefer in-budget options when available, otherwise keep options so
  // scholarships/loan guidance still shows relevant universities.
  if (budget > 0) {
    const withinBudget = (c: College) => annualCostINR(c) <= budget;
    if (destination === 'Both') {
      // Keep both sides of the comparison: a single affordable Indian option
      // must not wipe out every international option the student asked about.
      const india = results.filter((c) => c.country === 'India');
      const abroad = results.filter((c) => c.country !== 'India');
      const indiaWithin = india.filter(withinBudget);
      const abroadWithin = abroad.filter(withinBudget);
      results = [
        ...(indiaWithin.length > 0 ? indiaWithin : india),
        ...(abroadWithin.length > 0 ? abroadWithin : abroad),
      ];
    } else {
      const affordable = results.filter(withinBudget);
      if (affordable.length > 0) {
        results = affordable;
      }
    }
  }

  // scorecard: re-rank by proximity to cutoff
  if (marks !== undefined && level) {
    results = results
      .map((c) => ({ c, required: c.cutoff[level] ?? 0, diff: marks - (c.cutoff[level] ?? 0) }))
      .sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff))
      .map((x) => x.c);
  }

  return results;
}

/**
 * De-duplicate colleges by id (keeps the most complete record).
 */
export function deduplicate(colleges: College[]): College[] {
  const map = new Map<string, College>();
  for (const c of colleges) {
    const existing = map.get(c.id);
    if (!existing || collegeCompleteness(c) > collegeCompleteness(existing)) {
      map.set(c.id, c);
    }
  }
  return [...map.values()];
}

function collegeCompleteness(c: College): number {
  let n = 0;
  if (c.accreditation) n++;
  if (c.placements) n++;
  if (c.placementRate) n++;
  if (c.ranking) n++;
  if (c.facilities.length) n++;
  if (c.admission) n++;
  return n;
}

/**
 * Clear the cache (useful for refresh after preferences change).
 */
export function clearCollegeCache(): void {
  /* MeetUniversity cache lives on the server */
}
