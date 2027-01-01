// ============================================================================
// ASK JUNO — global university discovery
// ============================================================================
// The existing MeetUniversity proxy supports server-side pagination. This
// loader asks for the global scope (no preferred-country restriction), follows
// every page the server reports and deduplicates the records. The server still
// owns the upstream page cap and returns completeness metadata, so a partial
// catalogue is never presented as complete.
// ============================================================================

import { api } from './api.ts';
import type {
  College,
  PortalUniversityResultsResponse,
  StudentProfile,
} from '../types.ts';

export const UNIVERSITY_DISCOVERY_PAGE_SIZE = 200;
export const UNIVERSITY_DISCOVERY_MAX_PAGES = 40;
const CACHE_TTL_MS = 5 * 60 * 1000;
const PAGE_CONCURRENCY = 4;

export interface UniversityDiscoveryResult {
  items: College[];
  total: number;
  totalPages: number;
  pagesLoaded: number;
  pagesRequested: number;
  partial: boolean;
  truncated: boolean;
  error: string;
  pageErrors: { page: number; message: string }[];
  source: string;
  updatedAt: string;
  dataset: NonNullable<PortalUniversityResultsResponse['dataset']>;
}

interface CacheEntry {
  at: number;
  result: UniversityDiscoveryResult;
}

const cache = new Map<string, CacheEntry>();
let inFlight: { key: string; promise: Promise<UniversityDiscoveryResult> } | null = null;

function profileKey(profile: StudentProfile): string {
  return JSON.stringify({
    destination: profile.destination || '',
    level: profile.level || '',
    course: profile.course || '',
    specialization: profile.specialization || '',
  });
}

function responseError(response: PortalUniversityResultsResponse): string {
  if (response?.code === 'portal_not_configured') {
    return 'MeetUniversity is not configured, so live university results are unavailable.';
  }
  if (response?.code === 'portal_auth_failed') {
    return 'MeetUniversity rejected the server credentials. Live university results are unavailable.';
  }
  return response?.error || 'Live university recommendations are unavailable right now. Retry to load MeetUniversity data.';
}

function isUsable(response: PortalUniversityResultsResponse): boolean {
  return Boolean(
    response
    && response.success !== false
    && response.enabled !== false
    && response.available !== false
    && Array.isArray(response.items),
  );
}

function dedupeColleges(colleges: College[]): College[] {
  const seen = new Set<string>();
  const unique: College[] = [];
  for (const college of colleges) {
    if (!college || typeof college !== 'object') continue;
    const id = String(college.id || '').trim();
    const fallback = `${String(college.name || '').trim().toLowerCase()}|${String(college.country || '').trim().toLowerCase()}`;
    const key = id || fallback;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(college);
  }
  return unique;
}

async function requestPage(profile: StudentProfile, page: number): Promise<PortalUniversityResultsResponse> {
  return api.portal.universityResults({
    destination: profile.destination || '',
    location: profile.location || '',
    level: profile.level || '',
    course: profile.course || '',
    specialization: profile.specialization || '',
    page,
    pageSize: UNIVERSITY_DISCOVERY_PAGE_SIZE,
    scope: 'global',
  });
}

async function discover(
  profile: StudentProfile,
  onProgress?: (result: UniversityDiscoveryResult) => void,
  maxPages: number = UNIVERSITY_DISCOVERY_MAX_PAGES,
): Promise<UniversityDiscoveryResult> {
  const first = await requestPage(profile, 1);
  if (!isUsable(first)) throw new Error(responseError(first));

  const totalPages = Math.max(0, Number(first.totalPages) || 0);
  const total = Math.max(0, Number(first.total) || 0);
  const items: College[] = [...(first.items || [])];
  const pageErrors: { page: number; message: string }[] = [];
  let pagesLoaded = 1;
  let pagesAttempted = 1;

  // The free dashboard shows three matches, so it asks for the first page only.
  // A verified unlock can raise the cap back to the full catalogue crawl.
  const pageCap = Math.max(1, Math.min(maxPages, UNIVERSITY_DISCOVERY_MAX_PAGES));
  const lastPage = Math.min(totalPages, pageCap);
  const queue: number[] = [];
  for (let page = 2; page <= lastPage; page += 1) queue.push(page);

  const snapshot = (): UniversityDiscoveryResult => {
    const deduped = dedupeColleges(items);
    const serverPageErrors = Array.isArray(first.dataset?.pageErrors) ? first.dataset.pageErrors : [];
    const allPageErrors = [...serverPageErrors];
    for (const failure of pageErrors) {
      if (!allPageErrors.some((item) => item.page === failure.page && item.message === failure.message)) {
        allPageErrors.push(failure);
      }
    }
    const truncated = totalPages > pageCap;
    const partial = allPageErrors.length > 0 || truncated;
    const dataset = first.dataset || {
      source: 'MeetUniversity',
      complete: false,
      upstreamTotal: null,
      fetchedCourses: 0,
    };
    return {
      items: deduped,
      total: Math.max(total, deduped.length),
      totalPages,
      pagesLoaded,
      pagesRequested: pagesAttempted,
      partial,
      truncated,
      error: allPageErrors.length > 0 ? 'Some university pages could not be loaded. The records below are a partial result.' : '',
      pageErrors: allPageErrors,
      source: first.source || 'MeetUniversity',
      updatedAt: first.updatedAt || '',
      dataset: {
        ...dataset,
        globalDiscovery: true,
        partial,
        pageErrors: allPageErrors,
      },
    };
  };

  let lastProgressAt = 0;
  const emitProgress = (force = false) => {
    if (!onProgress) return;
    const now = Date.now();
    // Repainting thousands of ranked cards after every one of 40 pages is more
    // expensive than the network. Paint the first page immediately, then
    // coalesce later updates to a human-visible cadence.
    if (!force && now - lastProgressAt < 150) return;
    lastProgressAt = now;
    try {
      onProgress(snapshot());
    } catch {
      // Progress painting must never break the catalogue load.
    }
  };

  // Render the first page immediately. The remaining pages continue loading in
  // the background and each completion refreshes the same view.
  emitProgress(true);

  const worker = async () => {
    while (queue.length > 0) {
      const page = queue.shift();
      if (page == null) return;
      try {
        pagesAttempted += 1;
        const response = await requestPage(profile, page);
        if (!isUsable(response)) {
          pageErrors.push({ page, message: responseError(response) });
          emitProgress();
          continue;
        }
        items.push(...(response.items || []));
        pagesLoaded += 1;
        emitProgress();
      } catch (error) {
        pageErrors.push({
          page,
          message: error instanceof Error && error.message ? error.message : 'Page failed to load.',
        });
        emitProgress();
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(PAGE_CONCURRENCY, queue.length) }, () => worker()),
  );

  const result = snapshot();

  // An empty catalogue is usually a cold or failing upstream, not a stable
  // five-minute truth. Let the next call try again.
  cache.set(`${profileKey(profile)}|pages:${pageCap}`, {
    at: result.items.length > 0 ? Date.now() : 0,
    result,
  });
  return result;
}

export async function loadUniversityDiscovery(
  profile: StudentProfile,
  options: {
    force?: boolean;
    onProgress?: (result: UniversityDiscoveryResult) => void;
    /** Hard cap on the number of provider pages fetched (default: the full crawl). */
    maxPages?: number;
  } = {},
): Promise<UniversityDiscoveryResult> {
  const pageCap = Math.max(1, Math.min(options.maxPages ?? UNIVERSITY_DISCOVERY_MAX_PAGES, UNIVERSITY_DISCOVERY_MAX_PAGES));
  // A capped (locked) load and a full crawl are different results, so they must
  // never share a cache entry or an in-flight request.
  const key = `${profileKey(profile)}|pages:${pageCap}`;
  const hit = cache.get(key);
  if (!options.force && hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return hit.result;
  }
  if (inFlight && inFlight.key === key) return inFlight.promise;

  const promise = discover(profile, options.onProgress, pageCap).finally(() => {
    if (inFlight?.promise === promise) inFlight = null;
  });
  inFlight = { key, promise };
  return promise;
}

/** Test-only: clear the module cache and in-flight request. */
export function clearUniversityDiscoveryCache(): void {
  cache.clear();
  inFlight = null;
}
