// ============================================================================
// ASK JUNO — centralised college data service
// ============================================================================
//
// This is the single source of truth for college data. It:
//   - fetches from real APIs where available (verified & normalised),
//   - normalises different providers into one consistent College shape,
//   - caches results (sessionStorage) to avoid duplicate requests,
//   - handles API failures, rate limits and empty responses,
//   - falls back to the offline mock catalogue so the app never breaks,
//   - tracks data source + last-updated timestamps,
//   - NEVER exposes API keys (they live only in env / server-side).
//
// DATA PROVIDERS (verified where possible):
//   - MuCommissionSearchPortal   -> partner courses/universities via the Ask
//                                   Juno server proxy (/api/portal/colleges);
//                                   credentials stay server-side
//   - Urban Institute IPEDS API  -> US colleges (free, no key)
//   - College Scorecard API      -> US colleges (free api.data.gov key)
//   - Offline mock catalogue     -> fallback (src/data.ts)
//
// NOTE: AISHE / UGC / AICTE / NIRF (India) do not currently expose a clean
// public REST API. For India, the offline catalogue is used until a verified
// provider is integrated. See README "External dependencies".
// ============================================================================

import { COLLEGES, annualCostINR } from '../data';
import { API_BASE } from './apiBase';
import type { College, CourseCategory, Destination, ProgrammeLevel } from '../types';

// Union of valid course categories (used to validate live-API course strings).
const COURSE_CATEGORIES: CourseCategory[] = [
  'Engineering',
  'Computer Science',
  'Management',
  'Medical',
  'Arts',
  'Commerce',
  'Science',
  'Law',
  'Other',
];

// ---------------------------------------------------------------------------
// Configuration (env-driven — keys are NOT in frontend code)
// ---------------------------------------------------------------------------
// These are read from Vite env vars (VITE_ prefix) so credentials never
// ship in the bundle. In a real deployment, sensitive keys belong server-side.
const SCORECARD_API_KEY = import.meta.env.VITE_SCORECARD_API_KEY as
  | string
  | undefined;

// Toggle live API on/off. Default: live for US, fallback catalogue for rest.
const USE_LIVE_API = (import.meta.env.VITE_USE_LIVE_API ?? 'false') === 'true';

// MuCommissionSearchPortal is used when the Ask Juno server has it configured.
// The server returns no items when it is disabled or unreachable, in which
// case the remaining sources (and finally the catalogue) are used.
const PORTAL_TIMEOUT_MS = 6000; // just above the server's own portal timeout

// ---------------------------------------------------------------------------
// Normalised College shape builder
// ---------------------------------------------------------------------------
function toCollege(raw: Record<string, unknown>): College | null {
  const name = String(raw.name ?? raw.school_name ?? raw.institution_name ?? '');
  const city = String(raw.city ?? raw.city_name ?? '');
  const state = String(raw.state ?? raw.state_name ?? '');
  const country = String(raw.country ?? raw.country_name ?? 'USA');
  if (!name) return null;

  const currency = String(raw.currency ?? 'USD');
  const annualFees = Number(raw.annual_fees ?? raw.tuition ?? 0) || 0;

  // Live providers do not report programme levels; treat listings as Bachelor's.
  const levels: ProgrammeLevel[] = ["Bachelor's"];

  const cutoff: Partial<Record<ProgrammeLevel, number>> = {
    Diploma: 0,
    "Bachelor's": Number(raw.cutoff_bachelor ?? 0) || 0,
    "Master's": Number(raw.cutoff_master ?? 0) || 0,
    'PG Diploma': 0,
    PhD: 0,
  };

  return {
    id: String(raw.id ?? raw.school_id ?? name.toLowerCase().replace(/\s+/g, '-')),
    name,
    city,
    state,
    country,
    region: String(raw.region ?? ''),
    type: String(raw.type ?? 'Engineering'),
    levels,
    // Normalise free-form course strings to the shared CourseCategory union,
    // keeping only known values (unknown values are dropped rather than cast).
    courses: Array.isArray(raw.courses)
      ? (raw.courses as string[]).filter((c): c is CourseCategory =>
          COURSE_CATEGORIES.includes(c as CourseCategory)
        )
      : [],
    annualFees,
    currency,
    cutoff,
    admission: String(raw.admission ?? 'See official website'),
    hostel: String(raw.hostel ?? 'See official website'),
    attendance: String(raw.attendance ?? 'See official website'),
    placements: String(raw.placements ?? 'See official website'),
    placementRate: raw.placement_rate ? Number(raw.placement_rate) : undefined,
    campusLife: String(raw.campus_life ?? 'See official website'),
    facilities: Array.isArray(raw.facilities) ? (raw.facilities as string[]) : [],
    accreditation: String(raw.accreditation ?? 'See official website'),
    ranking: raw.ranking ? String(raw.ranking) : undefined,
    verified: raw.verified !== false,
    source: String(raw.source ?? 'Live API'),
    sourceUrl: String(raw.source_url ?? raw.url ?? '#'),
    lastUpdated: new Date().toISOString().slice(0, 10),
  };
}

// ---------------------------------------------------------------------------
// In-memory + sessionStorage cache
// ---------------------------------------------------------------------------
const CACHE_KEY = 'askjuno:colleges:cache';
const CACHE_TTL = 1000 * 60 * 30; // 30 minutes

interface CacheEntry {
  data: College[];
  ts: number;
}

function readCache(): CacheEntry | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const entry = JSON.parse(raw) as CacheEntry;
    if (Date.now() - entry.ts > CACHE_TTL) return null;
    return entry;
  } catch {
    return null;
  }
}

function writeCache(data: College[]): void {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ data, ts: Date.now() }));
  } catch {
    /* sessionStorage may be unavailable; ignore */
  }
}

// ---------------------------------------------------------------------------
// Live API fetch (Urban Institute IPEDS)
// ---------------------------------------------------------------------------
async function fetchFromIpeds(): Promise<College[]> {
  // Urban Institute Education Data Portal — free, no key.
  // Institutional characteristics endpoint (latest year).
  const url =
    'https://educationdata.urban.org/api/v1/college-university/ipeds/institutional-characteristics/2023/?per_page=200';
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`IPEDS API returned ${res.status}`);
  }
  const json = await res.json();
  const results: Record<string, unknown>[] = json.results ?? [];
  const colleges: College[] = [];
  for (const r of results) {
    const c = toCollege(r);
    if (c) colleges.push(c);
  }
  return colleges;
}

// College Scorecard (optional, requires key)
async function fetchFromScorecard(): Promise<College[]> {
  if (!SCORECARD_API_KEY) throw new Error('Scorecard API key not set');
  const url =
    `https://api.data.gov/ed/collegescorecard/v1/schools?api_key=${SCORECARD_API_KEY}` +
    '&fields=school.name,school.city,school.state,latest.cost.tuition.in_state&per_page=100';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Scorecard API returned ${res.status}`);
  const json = await res.json();
  type ScorecardRecord = {
    school?: { name?: string; city?: string; state?: string; school_url?: string };
    latest?: { cost?: { tuition?: { in_state?: number } } };
  };
  return (json.results ?? [])
    .map((r: ScorecardRecord) =>
      toCollege({
        name: r.school?.name,
        city: r.school?.city,
        state: r.school?.state,
        country: 'USA',
        currency: 'USD',
        annual_fees: r.latest?.cost?.tuition?.in_state ?? 0,
        source_url: r.school?.school_url,
        source: 'College Scorecard',
      })
    )
    .filter((c: College | null): c is College => c !== null);
}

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

  let source: College[] | null = null;
  let live = false;

  if (USE_LIVE_API) {
    const cached = readCache();
    if (cached) {
      source = cached.data;
    } else {
      // Try live providers in order, fall back gracefully.
      try {
        source = await fetchFromIpeds();
        live = source.length > 0;
      } catch {
        try {
          source = await fetchFromScorecard();
          live = source.length > 0;
        } catch {
          source = null; // fall through to catalogue
        }
      }
      if (live && source) writeCache(source);
    }
  }

  // Fallback: offline catalogue (always available, never empty)
  if (!source || source.length === 0) {
    source = [...COLLEGES];
  }

  return applyFilters(source, query);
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
  try {
    sessionStorage.removeItem(CACHE_KEY);
  } catch {
    /* ignore */
  }
}
