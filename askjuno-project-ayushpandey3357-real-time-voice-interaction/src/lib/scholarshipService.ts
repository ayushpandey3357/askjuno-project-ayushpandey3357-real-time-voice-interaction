// ============================================================================
// ASK JUNO — Scholarship data loader
// ============================================================================
// Loads live scholarships from Ask Juno's existing /api/scholarships route
// (which syncs live records from the Scholarship Engine). A short module cache
// and in-flight promise keep screens from making duplicate requests.
// ============================================================================
import { api, ApiError, type ScholarshipListResponse, type ScholarshipRecord } from './api.ts';
import { isPlaceholderUrl } from './funding.ts';
import type { Scholarship, StudentProfile } from '../types.ts';

const CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_ERROR = 'Could not load scholarships from the Scholarship Engine. Try again.';

export const SCHOLARSHIPS_UNAVAILABLE_MESSAGE =
  'Scholarship services are temporarily unavailable. Please try again later.';
export const SCHOLARSHIPS_PROVIDER_UNAVAILABLE_MESSAGE =
  'We’re currently unable to retrieve scholarship information. Please try again later.';
export const SCHOLARSHIPS_EMPTY_MESSAGE =
  'No scholarships found matching your preferences.';
export const SCHOLARSHIPS_DEGRADED_NOTICE =
  'Live scholarship information is temporarily unavailable. Showing saved scholarship information.';

export type ScholarshipListStatus =
  | 'ready'
  | 'empty'
  | 'degraded'
  | 'unavailable'
  | 'provider_unavailable';

export interface ScholarshipListResult {
  scholarships: Scholarship[];
  error: string;
  notice: string;
  status: ScholarshipListStatus;
}

export interface ScholarshipViewState {
  loading: boolean;
  result: ScholarshipListResult;
}

export const INITIAL_SCHOLARSHIP_VIEW_STATE: ScholarshipViewState = {
  loading: true,
  result: { scholarships: [], error: '', notice: '', status: 'ready' },
};

export type ScholarshipViewUpdater = (
  next: ScholarshipViewState | ((state: ScholarshipViewState) => ScholarshipViewState),
) => void;

let cache: { at: number; result: ScholarshipListResult } | null = null;
let inFlight: Promise<ScholarshipListResult> | null = null;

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
    countrySlug: record.countrySlug ?? null,
  };
}

export function filterScholarshipsForDestination(
  scholarships: Scholarship[],
  destination: StudentProfile['destination'] | string,
): Scholarship[] {
  // An unanswered or unsure destination must not silently become "India only".
  // Only an explicit Abroad/India choice narrows the catalogue.
  if (destination === 'Abroad') return scholarships.filter((s) => s.forAbroad);
  if (destination === 'India') return scholarships.filter((s) => !s.forAbroad);
  return scholarships;
}

export function isScholarshipPlaceholder(scholarship: Scholarship): boolean {
  return isPlaceholderUrl(scholarship.link)
    || /destination university scholarship/i.test(scholarship.name);
}

export function filterScholarshipsForLevel(
  scholarships: Scholarship[],
  level: string,
): Scholarship[] {
  const normalizedLevel = String(level || '').toLowerCase();
  const postgraduate = /master|postgraduate|mba|m\.?tech|mca|msc|ma|phd/i.test(normalizedLevel);
  const undergraduate = /bachelor|undergraduate|b\.?tech|bba|bca|diploma/i.test(normalizedLevel);
  return scholarships.filter((scholarship) => {
    const eligibility = String(scholarship.eligibility || '').toLowerCase();
    if (postgraduate && /(bachelor|undergraduate|12th|secondary|high school)/i.test(eligibility)
        && !/(postgraduate|master|graduate|mba)/i.test(eligibility)) {
      return false;
    }
    if (undergraduate && /(postgraduate|master|phd|doctoral)/i.test(eligibility)
        && !/(bachelor|undergraduate)/i.test(eligibility)) {
      return false;
    }
    return true;
  });
}

function degradedFromCache(): ScholarshipListResult | null {
  if (!cache || cache.result.scholarships.length === 0) return null;
  const result: ScholarshipListResult = {
    scholarships: cache.result.scholarships,
    error: '',
    notice: SCHOLARSHIPS_DEGRADED_NOTICE,
    status: 'degraded',
  };
  cache = { at: cache.at, result };
  return result;
}

function datasetPageErrors(dataset: ScholarshipListResponse['dataset']): unknown[] {
  const value = dataset?.pageErrors;
  if (Array.isArray(value)) return value;
  // Older API builds sent a count here. Treat it as an opaque failure marker
  // so an incomplete catalogue is still reported as partial.
  return Number(value) > 0 ? [value] : [];
}

function partialCatalogueNotice(res: ScholarshipListResponse): string {
  const fetched = Number(res.dataset?.fetchedPages) || 0;
  const reported = Number(res.dataset?.reportedPages) || 0;
  const limit = Number(res.dataset?.maxPages) || 0;
  const failures = datasetPageErrors(res.dataset).length;
  const pageCount = reported || fetched;
  const pagesRead = `${fetched}${reported ? ` of ${reported}` : ''} page${pageCount === 1 ? '' : 's'}`;
  const verb = pageCount === 1 ? 'was' : 'were';
  const failureNote = failures
    ? ` ${failures} page${failures === 1 ? '' : 's'} failed to load.`
    : limit
      ? ` The provider limit was ${limit} pages.`
      : '';
  return `The scholarship provider returned a partial catalogue: ${pagesRead} ${verb} read.${failureNote} Some awards may be missing; refresh later or check the provider directly.`;
}

function resultFromResponse(res: ScholarshipListResponse): ScholarshipListResult {
  const rows = Array.isArray(res.scholarships)
    ? res.scholarships.map(mapScholarshipRecord)
    : [];
  if (res.degraded === true) {
    return {
      scholarships: rows,
      error: '',
      notice: SCHOLARSHIPS_DEGRADED_NOTICE,
      status: 'degraded',
    };
  }
  const incomplete = res.dataset?.complete === false
    || datasetPageErrors(res.dataset).length > 0
    || (Number(res.dataset?.reportedPages) > 0
      && Number(res.dataset?.fetchedPages) < Number(res.dataset?.reportedPages));
  if (rows.length === 0 && incomplete) {
    // Zero rows from an incomplete crawl are a provider failure, not proof
    // that no scholarship matches. Never render the empty-state copy here.
    return {
      scholarships: [],
      error: SCHOLARSHIPS_PROVIDER_UNAVAILABLE_MESSAGE,
      notice: partialCatalogueNotice(res),
      status: 'provider_unavailable',
    };
  }
  if (rows.length === 0) {
    return { scholarships: [], error: '', notice: '', status: 'empty' };
  }
  if (incomplete) {
    return {
      scholarships: rows,
      error: '',
      notice: partialCatalogueNotice(res),
      status: 'ready',
    };
  }
  return { scholarships: rows, error: '', notice: '', status: 'ready' };
}

function resultFromError(error: unknown): ScholarshipListResult {
  if (error instanceof ApiError) {
    if (error.code === 'scholarships_provider_unavailable') {
      return degradedFromCache() ?? {
        scholarships: [],
        error: SCHOLARSHIPS_PROVIDER_UNAVAILABLE_MESSAGE,
        notice: '',
        status: 'provider_unavailable',
      };
    }
    if (error.code === 'scholarships_unavailable' || error.status === 503) {
      return {
        scholarships: [],
        error: SCHOLARSHIPS_UNAVAILABLE_MESSAGE,
        notice: '',
        status: 'unavailable',
      };
    }
    return {
      scholarships: [],
      error: error.message || DEFAULT_ERROR,
      notice: '',
      status: 'unavailable',
    };
  }
  return {
    scholarships: [],
    error: error instanceof Error && error.message ? error.message : DEFAULT_ERROR,
    notice: '',
    status: 'unavailable',
  };
}

export async function loadScholarshipList(
  options?: { force?: boolean },
): Promise<ScholarshipListResult> {
  if (!options?.force && cache && Date.now() - cache.at < CACHE_TTL_MS) {
    return cache.result;
  }
  if (inFlight) return inFlight;

  inFlight = api.scholarships
    .list()
    .then((res) => {
      const result = resultFromResponse(res);
      // An empty catalogue is a transient provider state, not a five-minute
      // truth. Keep it so outage fallbacks can inspect it, but let the next
      // load ask the API again immediately.
      cache = { at: result.scholarships.length > 0 ? Date.now() : 0, result };
      return result;
    })
    .catch((error) => resultFromError(error))
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

export async function performScholarshipLoad(
  force: boolean,
  setView: ScholarshipViewUpdater,
  loader: (options?: { force?: boolean }) => Promise<ScholarshipListResult> = loadScholarshipList,
): Promise<void> {
  setView((previous) => ({ ...previous, loading: true }));
  try {
    const result = await loader({ force });
    setView({ loading: false, result });
  } catch (error) {
    setView({ loading: false, result: resultFromError(error) });
  }
}

export async function fetchScholarships(options?: { force?: boolean }): Promise<Scholarship[]> {
  const result = await loadScholarshipList(options);
  if (result.error) throw new Error(result.error);
  return result.scholarships;
}

/** Test-only: clear the in-memory cache. */
export function clearScholarshipsCache() {
  cache = null;
  inFlight = null;
}
