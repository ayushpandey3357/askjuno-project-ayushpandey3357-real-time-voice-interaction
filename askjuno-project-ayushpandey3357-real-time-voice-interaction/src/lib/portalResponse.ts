// ============================================================================
// ASK JUNO — MeetUniversity portal response handling
// ============================================================================
// Keeps a successful empty search separate from a provider failure. The server
// proxy answers HTTP 200 with enabled:false or available:false when the portal
// is not configured or cannot be reached. Empty items on an available portal
// are a normal zero-result search.
// ============================================================================

export const PORTAL_UNAVAILABLE_MESSAGE =
  'The MeetUniversity portal is unavailable right now, so university results cannot be loaded. Please try again.';

export interface PortalCollegesResponse {
  success?: boolean;
  enabled?: boolean;
  available?: boolean;
  items?: unknown[];
}

export class CollegeProviderError extends Error {
  status: number;

  constructor(message = PORTAL_UNAVAILABLE_MESSAGE, status = 503) {
    super(message);
    this.name = 'CollegeProviderError';
    this.status = status;
  }
}

function isGuestLimitError(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === 'object' &&
    'status' in error &&
    (error as { status?: number }).status === 429
  );
}

/** Return the items from an available portal response, or throw on failure. */
export function readPortalItemsResponse<T>(
  data: PortalCollegesResponse | null | undefined,
): T[] {
  if (!data || typeof data !== 'object') {
    throw new CollegeProviderError();
  }
  if (data.success === false || data.enabled === false || data.available === false) {
    throw new CollegeProviderError();
  }
  if (!Array.isArray(data.items)) {
    throw new CollegeProviderError();
  }
  return data.items as T[];
}

/** Backwards-compatible alias for the colleges endpoint. */
export function readPortalCollegesResponse<T>(
  data: PortalCollegesResponse | null | undefined,
): T[] {
  return readPortalItemsResponse<T>(data);
}

/**
 * Run a portal request and normalise provider failures.
 * Guest search-limit (429) errors are passed through so the login/signup gate
 * can open instead of showing an unavailable message.
 */
export async function fetchPortalCollegeItems<T>(
  fetcher: () => Promise<PortalCollegesResponse | null | undefined>,
): Promise<T[]> {
  let data: PortalCollegesResponse | null | undefined;
  try {
    data = await fetcher();
  } catch (error) {
    if (isGuestLimitError(error)) throw error;
    throw new CollegeProviderError();
  }
  return readPortalCollegesResponse<T>(data);
}
