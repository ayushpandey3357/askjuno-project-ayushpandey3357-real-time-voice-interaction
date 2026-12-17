// ============================================================================
// ASK JUNO — Scholarship data loader
// ============================================================================
// Loads live scholarships from Ask Juno's existing /api/scholarships route
// (which syncs live records from the Scholarship Engine). A short module cache
// and in-flight promise keep screens from making duplicate requests.
// ============================================================================
import { api, type ScholarshipRecord } from './api.ts';
import type { Scholarship, StudentProfile } from '../types.ts';

const CACHE_TTL_MS = 5 * 60 * 1000;

let cache: { at: number; rows: Scholarship[] } | null = null;
let inFlight: Promise<Scholarship[]> | null = null;

export function mapScholarshipRecord(record: ScholarshipRecord): Scholarship {
  return {
    id: record.id,
    name: record.name,
    provider: record.source || 'Provider not listed',
    amount: record.amount || '',
    eligibility: record.eligibility || '',
    deadline: record.deadline || 'See official page',
    link: record.applicationUrl || '',
    forAbroad: Boolean(record.forAbroad),
    verified: Boolean(record.verified),
  };
}

export function filterScholarshipsForDestination(
  scholarships: Scholarship[],
  destination: StudentProfile['destination'] | string,
): Scholarship[] {
  return scholarships.filter((s) =>
    destination === 'Abroad' ? s.forAbroad : !s.forAbroad || destination === 'Both',
  );
}

export async function fetchScholarships(options?: { force?: boolean }): Promise<Scholarship[]> {
  if (!options?.force && cache && Date.now() - cache.at < CACHE_TTL_MS) {
    return cache.rows;
  }
  if (inFlight) return inFlight;

  inFlight = api.scholarships
    .list()
    .then((res) => {
      const rows = Array.isArray(res.scholarships) ? res.scholarships.map(mapScholarshipRecord) : [];
      cache = { at: Date.now(), rows };
      return rows;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

export async function loadScholarshipList(): Promise<{ scholarships: Scholarship[]; error: string }> {
  try {
    return { scholarships: await fetchScholarships(), error: '' };
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'Could not load scholarships from the Scholarship Engine.';
    return { scholarships: [], error: message };
  }
}

/** Test-only: clear the in-memory cache. */
export function clearScholarshipsCache() {
  cache = null;
  inFlight = null;
}
