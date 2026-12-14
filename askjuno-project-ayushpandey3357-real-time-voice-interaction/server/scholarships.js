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

const BASE_URL = (process.env.SCHOLARSHIP_ENGINE_URL || 'http://localhost:8787')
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
const MAX_COUNTRIES = Number(process.env.SCHOLARSHIP_ENGINE_MAX_COUNTRIES) || 60;
const CONCURRENCY = 4;

export function scholarshipsProviderEnabled() {
  return Boolean(BASE_URL && EMAIL && PASSWORD);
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

/** Study levels and fields, so the card says who the award is for. */
function eligibilityOf(record) {
  const levels = listOf(record?.study_levels);
  const fields = listOf(record?.study_fields);
  const parts = [levels.join(', '), fields.join(', ')].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'See official page for eligibility';
}

/** Country is India for home scholarships; anything else counts as abroad. */
export function isAbroad(country) {
  const text = String(country ?? '').trim().toLowerCase();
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

    out.push({
      name,
      eligibility: eligibilityOf(raw),
      amount: amountOf(raw),
      deadline: formatDeadline(raw.application_deadline),
      // The application page first; the publisher's source page as a fallback.
      applicationUrl: httpUrl(raw.application_url || raw.source_url),
      source: String(raw.provider ?? '').trim() || source,
      forAbroad: isAbroad(raw.country_slug ?? raw.country),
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
let auth = { token: '' };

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
          return Array.isArray(detail?.scholarships) ? detail.scholarships : [];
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
 * Live scholarship rows for the catalogue. Never throws: on any failure the
 * last good list (or an empty list) is returned so the API stays up.
 */
export async function fetchLiveScholarships() {
  if (!scholarshipsProviderEnabled()) return [];

  if (cache.rows.length > 0 && Date.now() - cache.at < SCHOLARSHIPS_CACHE_TTL_MS) {
    return cache.rows;
  }

  try {
    const rows = mapEngineRecords(await requestRecords());
    if (rows.length > 0) cache = { at: Date.now(), rows };
    return rows;
  } catch (error) {
    console.warn(`[scholarships] live feed unavailable: ${error.message}`);
    return cache.rows;
  }
}

/** Test-only: clear the in-memory cache and token. */
export function clearScholarshipsCache() {
  cache = { at: 0, rows: [] };
  auth = { token: '' };
}
