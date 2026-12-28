// ============================================================================
// ASK JUNO — Scholarship Engine client
// ============================================================================
//
// Reads scholarship records from the Scholarship Engine API and normalises
// them into the Scholarship rows served by /api/scholarships. The engine
// sign-in credentials stay on the server: the browser only talks to
// /api/scholarships.
//
// Engine contract (OpenAPI 3.0.3, base URL http://localhost:8787):
//   POST /api/auth/login           { email, password } -> { token }
//   GET  /api/countries            -> [{ slug, name, code, total, summary }]
//   GET  /api/countries/:slug      -> { slug, name, summary, scholarships: [] }
//   Every call after login needs  Authorization: Bearer <token>.
//
// The engine is optional. When it is unconfigured, unreachable or returns
// nothing usable, the route keeps serving the catalogue in the database.
// ============================================================================
import 'dotenv/config';

const BASE_URL = (process.env.SCHOLARSHIP_ENGINE_BASE_URL || process.env.SCHOLARSHIP_ENGINE_URL || 'http://localhost:8787')
  .trim()
  .replace(/\/+$/, '');
const EMAIL = (process.env.SCHOLARSHIP_ENGINE_EMAIL || '').trim();
const PASSWORD = (process.env.SCHOLARSHIP_ENGINE_PASSWORD || '').trim();

const TIMEOUT_MS = Number(process.env.SCHOLARSHIP_ENGINE_TIMEOUT_MS) || 8000;
// Country data changes rarely and every country costs one request, so the
// default refresh is every 6 hours.
export const SCHOLARSHIPS_CACHE_TTL_MS =
  Number(process.env.SCHOLARSHIP_ENGINE_CACHE_TTL_MS) || 6 * 60 * 60 * 1000;
// Cap the walk so a large catalogue cannot hold the first request open.
// The engine lists every destination country. Read all of them (bounded by a
// high safety cap and configurable through the existing env var).
const MAX_COUNTRIES = Math.min(300, Math.max(1, Number(process.env.SCHOLARSHIP_ENGINE_MAX_COUNTRIES) || 250));
const CONCURRENCY = 4;

// ---------------------------------------------------------------------------
// FindScholarship.org provider (default)
// ---------------------------------------------------------------------------
// Docs: https://findscholarship.org/developers . With FINDSCHOLARSHIP_API_KEY
// set it uses the documented /api/v1/scholarships endpoint. Without a key it
// uses the site's own public catalogue endpoint (/api/public/scholarships),
// which needs no key. The catalogue is huge, so we only copy scholarships
// with a deadline in the next year, soonest first, and keep them cached.
const FIND_BASE_URL = (process.env.FINDSCHOLARSHIP_BASE_URL || 'https://findscholarship.org')
  .trim()
  .replace(/\/+$/, '');
const FIND_API_KEY = (process.env.FINDSCHOLARSHIP_API_KEY || '').trim();
const FIND_TIMEOUT_MS = Number(process.env.FINDSCHOLARSHIP_TIMEOUT_MS) || 10000;
export const FIND_SCHOLARSHIP_TTL_MS =
  Number(process.env.FINDSCHOLARSHIP_CACHE_TTL_MS) || 24 * 60 * 60 * 1000;
// FindScholarship returns 50 rows per page. Read the full configured window
// (2,000 awards at the default 40 pages) and report the cap explicitly when the
// provider's total is larger than what was fetched.
const FIND_MAX_PAGES = Math.min(40, Math.max(1, Number(process.env.FINDSCHOLARSHIP_MAX_PAGES) || 40));
const FIND_PAGE_CONCURRENCY = 4;
const FIND_SOURCE = 'FindScholarship.org';

export function findScholarshipEnabled() {
  return /^https?:\/\//.test(FIND_BASE_URL);
}

export function scholarshipsProviderEnabled() {
  return Boolean(BASE_URL && EMAIL && PASSWORD);
}

// ---------------------------------------------------------------------------
// FindScholarship.org mapping
// ---------------------------------------------------------------------------
const LEVEL_LABELS = {
  BACHELOR: 'Bachelor', MASTER: 'Master', PHD: 'PhD', POSTDOC: 'Postdoc', EXCHANGE: 'Exchange',
};
const PERIOD_LABELS = {
  ONE_TIME: 'one-time', PER_YEAR: 'per year', YEARLY: 'per year', ANNUAL: 'per year',
  PER_MONTH: 'per month', MONTHLY: 'per month', PER_SEMESTER: 'per semester',
  SEMESTER: 'per semester', PER_WEEK: 'per week', HOURLY: 'per hour', TOTAL: 'total',
};

function clip(text, max = 240) {
  const value = String(text ?? '').trim().replace(/\s+/g, ' ');
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function titleCase(value) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}

function findAmount(item) {
  const currency = String(item?.currency ?? '').trim().toUpperCase();
  const min = item?.amountMin;
  const max = item?.amountMax;
  if (min != null || max != null) {
    const low = min != null ? Number(min) : null;
    const high = max != null ? Number(max) : null;
    const fmt = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });
    const range = low != null && high != null && low !== high
      ? `${fmt(low)}–${fmt(high)}`
      : fmt(low ?? high);
    const rawPeriod = String(item?.amountPeriod ?? '').trim().toUpperCase();
    const period = PERIOD_LABELS[rawPeriod] || rawPeriod.toLowerCase().replace(/_/g, ' ');
    return `${currency ? `${currency} ` : ''}${range}${period ? ` · ${period}` : ''}`;
  }
  const text = clip(item?.amountText, 120);
  if (text) return `${currency ? `${currency} ` : ''}${text}`;
  const coverage = listOf(item?.coverage).map(titleCase);
  if (coverage.length > 0) return coverage.join(', ');
  return 'Amount on the official page';
}

function findEligibility(item) {
  const levels = listOf(item?.studyLevels).map((l) => LEVEL_LABELS[l.toUpperCase()] || titleCase(l));
  const fields = listOf(item?.fieldsOfStudy).slice(0, 5);
  const nationalities = listOf(item?.nationalities);
  const parts = [levels.join(', '), fields.join(', ')].filter(Boolean);
  if (nationalities.length > 0) parts.push(`For: ${nationalities.join(', ')}`);
  if (parts.length > 0) return parts.join(' · ');
  return clip(item?.eligibility, 220) || 'See official page for eligibility';
}

function openToIndia(item) {
  return listOf(item?.nationalities).some((n) => {
    const text = n.toLowerCase();
    return text === 'india' || text === 'indian' || text === 'in';
  });
}

/** Normalise FindScholarship.org records into Scholarship rows. */
export function mapFindScholarshipRecords(records, source = FIND_SOURCE) {
  const seen = new Set();
  const out = [];

  for (const raw of Array.isArray(records) ? records : []) {
    if (!raw || typeof raw !== 'object') continue;
    const name = clip(raw.name, 200);
    if (!name || PLACEHOLDER_TITLES.has(name.toLowerCase())) continue;
    const status = String(raw.status ?? '').trim().toUpperCase();
    if (status === 'CLOSED' || status === 'WITHDRAWN' || status === 'EXPIRED') continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const deadline = raw.deadlineDate
      ? formatDeadline(raw.deadlineDate)
      : clip(raw.deadlineText, 80) || 'Rolling / no fixed deadline';
    const org = raw.organization || {};
    const countryCode = String(org.countryCode ?? '').trim().toUpperCase();
    const countryName = String(org.countryName ?? '').trim();
    const inIndia = countryCode === 'IN' || countryName.toLowerCase() === 'india';

    out.push({
      name,
      eligibility: findEligibility(raw),
      amount: findAmount(raw),
      deadline,
      applicationUrl: httpUrl(raw.applicationUrl || raw.sourceUrl),
      source,
      forAbroad: !inIndia,
      verified: openToIndia(raw),
      // The provider's own country is not the study destination, so the
      // destination country stays unknown rather than being guessed.
      countrySlug: null,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------
const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/** "2026-08-15" or "2026-08-15T00:00:00Z" -> "15 Aug 2026". Else as given. */
export function formatDeadline(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return 'See official page';
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!iso) return text;
  const [, year, month, day] = iso;
  const monthName = MONTHS[Number(month) - 1];
  if (!monthName) return text;
  return `${Number(day)} ${monthName} ${year}`;
}

function httpUrl(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function listOf(value) {
  return (Array.isArray(value) ? value : [])
    .map((item) => String(item ?? '').trim())
    .filter(Boolean);
}

/** "EUR 934 · 12 to 24 months" — or the plain value, or a pointer. */
export function amountOf(record) {
  const value = String(record?.award_value ?? '').trim();
  if (!value) return 'Amount on the official page';
  const currency = String(record?.currency ?? '').trim().toUpperCase();
  const duration = String(record?.funding_duration ?? '').trim();
  const money = currency ? `${currency} ${value}` : value;
  return duration ? `${money} · ${duration}` : money;
}

/** Study levels, fields and any stated requirement, so the card says who the award is for. */
function eligibilityOf(record) {
  const levels = listOf(record?.study_levels);
  const fields = listOf(record?.study_fields);
  const rawRequirement = record?.eligibility_requirements ?? record?.eligibility;
  const requirements = Array.isArray(rawRequirement)
    ? listOf(rawRequirement)
    : typeof rawRequirement === 'string' && rawRequirement.trim()
      ? [rawRequirement.trim()]
      : [];
  const parts = [levels.join(', '), fields.join(', '), requirements.slice(0, 2).join(' · ')].filter(Boolean);
  const text = parts.join(' · ');
  return text ? clip(text, 300) : 'See official page for eligibility';
}

/** Country is India for home scholarships; anything else counts as abroad. */
export function countrySlugOf(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const nested = value.slug ?? value.country_slug ?? value.code ?? value.name;
    return typeof nested === 'string' ? nested.trim().toLowerCase() : '';
  }
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function isAbroad(country) {
  const text = countrySlugOf(country);
  if (!text) return true;
  return text !== 'india' && text !== 'in';
}

const PLACEHOLDER_TITLES = new Set([
  'unknown',
  'unknown scholarship',
  'n/a',
  'na',
  'none',
  'no title',
]);

/**
 * Normalise engine records into Scholarship rows. Records with no name, a
 * placeholder name, or a closed application are dropped, and repeated names
 * collapse into the first one seen.
 */
export function mapEngineRecords(records, source = 'Scholarship Engine') {
  const seen = new Set();
  const out = [];

  for (const raw of Array.isArray(records) ? records : []) {
    if (!raw || typeof raw !== 'object') continue;

    const name = String(raw.scholarship_name ?? raw.name ?? '').trim();
    if (!name) continue;
    if (PLACEHOLDER_TITLES.has(name.toLowerCase())) continue;
    if (String(raw.application_status ?? '').trim().toLowerCase() === 'closed') continue;

    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    // Records from /api/countries/:slug do not always repeat the country, so
    // requestRecords attaches the endpoint slug. Without it the destination
    // lookups classified every award as "abroad" by default and lost the
    // country before it reached the database.
    const countrySlug = countrySlugOf(
      raw.country_slug
        ?? raw.countrySlug
        ?? raw.country?.slug
        ?? raw.country,
    ) || countrySlugOf(raw.country_name);
    out.push({
      name,
      eligibility: eligibilityOf(raw),
      amount: amountOf(raw),
      deadline: formatDeadline(raw.application_deadline),
      // The application page first; the publisher's source page as a fallback.
      applicationUrl: httpUrl(raw.application_url || raw.source_url),
      source: String(raw.provider ?? '').trim() || source,
      forAbroad: isAbroad(countrySlug || raw.country),
      countrySlug: countrySlug || null,
      // "verified" means the engine checked Indian eligibility against the
      // official source, which is stronger than an aggregated listing.
      verified: String(raw.india_eligibility ?? '').trim().toLowerCase() === 'verified',
    });
  }

  return out;
}

// ---------------------------------------------------------------------------
// Fetch (cached)
// ---------------------------------------------------------------------------
let cache = { at: 0, rows: [] };
let findCache = { at: 0, rows: [], dataset: null };
let auth = { token: '' };

async function requestFindScholarshipRecords() {
  const endpoint = FIND_API_KEY ? '/api/v1/scholarships' : '/api/public/scholarships';
  const headers = { Accept: 'application/json' };
  if (FIND_API_KEY) headers.Authorization = `Bearer ${FIND_API_KEY}`;

  const fetchPage = async (page) => {
    const qs = new URLSearchParams({
      status: 'open',
      closingWithinDays: '365',
      sort: 'deadline',
      size: '50',
      page: String(page),
    });
    const res = await fetch(`${FIND_BASE_URL}${endpoint}?${qs}`, {
      headers,
      signal: AbortSignal.timeout(FIND_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`findscholarship ${endpoint} returned ${res.status}`);
    return (await res.json().catch(() => null)) || {};
  };

  const first = await fetchPage(0);
  const firstItems = Array.isArray(first.items) ? first.items : [];
  const pages = new Map([[0, firstItems]]);
  const reportedPages = Math.max(0, Number(first.totalPages) || 0);
  const targetPages = Math.min(
    FIND_MAX_PAGES,
    reportedPages > 0 ? Math.max(1, reportedPages) : (firstItems.length >= 50 ? FIND_MAX_PAGES : 1),
  );
  const queue = [];
  for (let page = 1; page < targetPages; page += 1) queue.push(page);
  const pageErrors = [];
  const worker = async () => {
    while (queue.length > 0) {
      const page = queue.shift();
      if (page == null) return;
      try {
        const data = await fetchPage(page);
        const items = Array.isArray(data.items) ? data.items : [];
        pages.set(page, items);
        if (items.length === 0) return;
      } catch (error) {
        pageErrors.push({ page: page + 1, message: error.message });
        console.warn(`[scholarships] findscholarship page ${page + 1} failed: ${error.message}`);
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(FIND_PAGE_CONCURRENCY, queue.length) }, () => worker()),
  );
  if (pageErrors.length > 0) {
    console.warn(`[scholarships] findscholarship returned a partial catalogue (${pageErrors.length} page(s) failed).`);
  }
  const records = [];
  for (let page = 0; page < targetPages; page += 1) {
    const items = pages.get(page);
    if (Array.isArray(items)) records.push(...items);
  }
  if (reportedPages > FIND_MAX_PAGES) {
    console.warn(`[scholarships] findscholarship reported ${reportedPages} pages; capped at ${FIND_MAX_PAGES}.`);
  }
  const knownComplete = reportedPages > 0
    ? targetPages >= reportedPages
    : firstItems.length < 50;
  return {
    records,
    dataset: {
      source: FIND_SOURCE,
      complete: pageErrors.length === 0 && knownComplete,
      reportedPages,
      // Pages that actually returned data, never the target we hoped to read.
      fetchedPages: pages.size,
      maxPages: FIND_MAX_PAGES,
      pageSize: 50,
      pageErrors: [...pageErrors].sort((left, right) => left.page - right.page),
    },
  };
}

/**
 * Live rows and availability from FindScholarship.org. It never throws. The
 * `available` flag separates a provider failure from a legitimate empty result.
 */
async function fetchFindScholarshipResult() {
  if (!findScholarshipEnabled()) {
    return { rows: [], configured: false, available: false, error: null };
  }

  if (findCache.rows.length > 0 && Date.now() - findCache.at < FIND_SCHOLARSHIP_TTL_MS) {
    return { rows: findCache.rows, configured: true, available: true, error: null, dataset: findCache.dataset };
  }

  try {
    const page = await requestFindScholarshipRecords();
    const rows = mapFindScholarshipRecords(page.records);
    if (rows.length > 0) findCache = { at: Date.now(), rows, dataset: page.dataset };
    return { rows, configured: true, available: true, error: null, dataset: page.dataset };
  } catch (error) {
    console.warn(`[scholarships] findscholarship feed unavailable: ${error.message}`);
    return { rows: findCache.rows, configured: true, available: false, error, dataset: findCache.dataset };
  }
}

/**
 * Live rows from FindScholarship.org. Never throws: on failure the last good
 * list (or an empty list) is returned so the API stays up.
 */
export async function fetchFindScholarshipScholarships() {
  return (await fetchFindScholarshipResult()).rows;
}

async function login() {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || typeof json?.token !== 'string' || !json.token) {
    throw new Error(`engine login failed (${res.status})`);
  }
  auth = { token: json.token };
  return auth.token;
}

async function getJson(path, retry = true) {
  const token = auth.token || (await login());
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  // The token may expire mid-run: sign in once more and repeat the call.
  if (res.status === 401 && retry) {
    auth = { token: '' };
    await login();
    return getJson(path, false);
  }
  if (!res.ok) throw new Error(`engine ${path} returned ${res.status}`);
  return res.json();
}

/** Attach the country endpoint's slug to rows that omit it. */
export function attachCountrySlug(records, slug) {
  const countrySlug = String(slug ?? '').trim().toLowerCase();
  return (Array.isArray(records) ? records : []).map((row) => (
    row && typeof row === 'object' && !Array.isArray(row)
      ? {
        ...row,
        // The endpoint's country is the study destination. A row-level
        // `country` field can mean the applicant's nationality, so it must not
        // override the destination slug.
        country_slug: countrySlugOf(row.country_slug ?? row.countrySlug ?? row.country?.slug)
          || countrySlug,
      }
      : row
  ));
}

async function requestRecords() {
  const countries = await getJson('/api/countries');
  const wanted = (Array.isArray(countries) ? countries : [])
    .filter((item) => item && typeof item.slug === 'string' && item.slug.trim())
    .filter((item) => Number(item.total) > 0)
    .slice(0, MAX_COUNTRIES);

  const records = [];
  for (let i = 0; i < wanted.length; i += CONCURRENCY) {
    const batch = wanted.slice(i, i + CONCURRENCY);
    const details = await Promise.all(
      batch.map(async (country) => {
        try {
          const detail = await getJson(`/api/countries/${encodeURIComponent(country.slug)}`);
          // Each detail endpoint scopes its rows to one study destination. The
          // row payload does not always repeat it, so carry the slug across.
          return attachCountrySlug(detail?.scholarships, country.slug);
        } catch (error) {
          console.warn(`[scholarships] engine country "${country.slug}" failed: ${error.message}`);
          return [];
        }
      }),
    );
    for (const detail of details) records.push(...detail);
  }
  return records;
}

/**
 * Live scholarship rows and provider status for the catalogue. It never
 * throws. `providerAvailable` is false when a configured provider failed, so
 * callers can tell that apart from a legitimate empty result.
 */
export async function fetchLiveScholarships() {
  let providerConfigured = false;
  let findError = null;
  let findPartialDataset = null;

  // FindScholarship.org first; the Scholarship Engine is the fallback.
  if (findScholarshipEnabled()) {
    providerConfigured = true;
    const result = await fetchFindScholarshipResult();
    if (result.rows.length > 0) {
      return {
        rows: result.rows,
        providerConfigured: true,
        providerAvailable: result.available,
        providerError: result.error ? result.error.message : null,
        dataset: result.dataset || null,
      };
    }
    if (!result.available) findError = result.error;
    // A zero-row crawl that did not read every reported page is an incomplete
    // provider result, not a legitimate empty catalogue. Keep its dataset so
    // the API and UI can say so.
    if (result.dataset && result.dataset.complete === false) {
      findPartialDataset = result.dataset;
    }
  }

  if (!scholarshipsProviderEnabled()) {
    return {
      rows: [],
      providerConfigured,
      providerAvailable: providerConfigured ? (!findError && !findPartialDataset) : false,
      providerError: findError
        ? findError.message
        : (findPartialDataset ? 'FindScholarship returned a partial catalogue.' : null),
      dataset: findPartialDataset,
    };
  }
  providerConfigured = true;

  if (cache.rows.length > 0 && Date.now() - cache.at < SCHOLARSHIPS_CACHE_TTL_MS) {
    return {
      rows: cache.rows,
      providerConfigured: true,
      providerAvailable: true,
      providerError: null,
      dataset: findPartialDataset,
    };
  }

  try {
    const rows = mapEngineRecords(await requestRecords());
    if (rows.length > 0) cache = { at: Date.now(), rows };
    const providerAvailable = !(findPartialDataset && rows.length === 0);
    return {
      rows,
      providerConfigured: true,
      providerAvailable,
      providerError: providerAvailable ? null : 'FindScholarship returned a partial catalogue.',
      dataset: findPartialDataset,
    };
  } catch (error) {
    console.warn(`[scholarships] live feed unavailable: ${error.message}`);
    return {
      rows: cache.rows,
      providerConfigured: true,
      providerAvailable: false,
      providerError: findError ? `${findError.message}; ${error.message}` : error.message,
      dataset: findPartialDataset,
    };
  }
}

/** Test-only: clear the in-memory cache and token. */
export function clearScholarshipsCache() {
  cache = { at: 0, rows: [] };
  findCache = { at: 0, rows: [], dataset: null };
  auth = { token: '' };
}
