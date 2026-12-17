// ============================================================================
// ASK JUNO — centralised college data service
// ============================================================================
//
// This is the single source of truth for college data. It:
//   - fetches from real APIs where available (verified & normalised),
//   - normalises different providers into one consistent College shape,
//   - caches results (sessionStorage) to avoid duplicate requests,
//   - handles API failures, rate limits and empty responses,
//   - does NOT fall back to the offline mock catalogue: API failures return empty results,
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

import { annualCostINR } from '../data';
import { API_BASE } from './apiBase';
import type { College, Destination, ProgrammeLevel } from '../types';

// Union of valid course categories (used to validate live-API course strings).

// ---------------------------------------------------------------------------
// Configuration (env-driven — keys are NOT in frontend code)
// ---------------------------------------------------------------------------
// MeetUniversity is the only college/university source. It is reached through
// the Ask Juno server proxy so credentials stay server-side.

// MuCommissionSearchPortal is used when the Ask Juno server has it configured.
// The server returns no items when it is disabled or unreachable, in which
// case the remaining sources (and finally the catalogue) are used.
const PORTAL_TIMEOUT_MS = 6000; // just above the server's own portal timeout

// ---------------------------------------------------------------------------
// Normalised College shape builder
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// MuCommissionSearchPortal (via the Ask Juno server proxy)
// ---------------------------------------------------------------------------
async function fetchFromPortal(query: CollegeQuery): Promise<College[]> {
  const params = new URLSearchParams();
  if (query.destination) params.set('destination', query.destination);
  if (query.location) params.set('location', query.location);
  if (query.level) params.set('level', query.level);
  if (query.course) params.set('course', query.course);

  try {
    const res = await fetch(`${API_BASE}/portal/colleges?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(PORTAL_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { items?: College[] };
    return Array.isArray(json.items) ? json.items : [];
  } catch {
    return [];
  }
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
 * Fetch colleges. Uses live APIs when enabled and reachable, otherwise
 * falls back to the verified offline catalogue. Results are cached.
 */
export async function getColleges(query?: CollegeQuery): Promise<College[]> {
  // Prefer the configured partner catalogue. If it has no matching college
  // for this student (or is unavailable), continue with the other sources.
  if (query) {
    const matched = applyFilters(await fetchFromPortal(query), query);
    if (matched.length > 0) return matched;
  }

  // MeetUniversity is the only source; no IPEDS/Scorecard/catalogue fallback.
  return applyFilters([], query);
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
    // destination
    if (destination === 'India' && c.country !== 'India') return false;
    if (destination === 'Abroad' && c.country === 'India') return false;

    // location — "Open to suggestions" or "Other countries" means no location constraint
    if (
      location &&
      location !== 'Open to suggestions' &&
      location !== 'Other' &&
      location !== 'Other countries'
    ) {
      const locs = location.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
      const matches = locs.some((loc) =>
        c.city.toLowerCase().includes(loc) ||
        c.state.toLowerCase().includes(loc) ||
        c.country.toLowerCase().includes(loc) ||
        c.region.toLowerCase().includes(loc)
      );
      // When comparing India vs Abroad, keep Indian institutions matching course/level alongside selected countries
      const includeIndiaForCompare = destination === 'Both' && c.country === 'India';
      if (!matches && !includeIndiaForCompare) return false;
    }

    // level
    if (level && level !== 'Other' && !c.levels.includes(level)) {
      if (!(level === 'MBA' && c.levels.includes("Master's") && c.courses.includes('Management'))) {
        return false;
      }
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
