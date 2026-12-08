// ============================================================================
// ASK JUNO — MuCommissionSearchPortal client
// ============================================================================
//
// Reads courses from the MuCommissionSearchPortal API and normalises them into
// Ask Juno's College shape (one college per university). Credentials stay on
// the server: the browser only talks to /api/portal/*.
//
// The portal is optional. When it is unconfigured, unreachable or has no match
// for the student, callers fall back to the offline catalogue
// (server/catalog.js, src/data.ts).
// ============================================================================
import 'dotenv/config';
import { getCollegeById } from './catalog.js';

const BASE_URL = (process.env.PORTAL_API_URL || '').replace(/\/+$/, '');
const CLIENT_ID = process.env.PORTAL_CLIENT_ID || '';
const CLIENT_SECRET = process.env.PORTAL_CLIENT_SECRET || '';
const TIMEOUT_MS = Number(process.env.PORTAL_TIMEOUT_MS) || 4000;
const CACHE_TTL_MS = Number(process.env.PORTAL_CACHE_TTL_MS) || 5 * 60 * 1000;
const PAGE_LIMIT = 200; // /courses limit cap
const MAX_PAGES = 5; // upper bound while paging /courses

// The portal usually runs on its own port; Ask Juno defaults to 3001 too, so a
// PORTAL_API_URL pointing at this same server would call back into itself.
function pointsAtSelf() {
  if (!BASE_URL) return false;
  try {
    const target = new URL(BASE_URL);
    const selfPort = String(Number(process.env.PORT) || 3001);
    const loopback = ['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]'];
    return loopback.includes(target.hostname) && (target.port || '80') === selfPort;
  } catch {
    return false;
  }
}

export function portalEnabled() {
  return Boolean(BASE_URL && CLIENT_ID && CLIENT_SECRET) && !pointsAtSelf();
}

// ---------------------------------------------------------------------------
// Mapping tables
// ---------------------------------------------------------------------------
// Portal country (also used by portal course rows) -> Ask Juno region.
const COUNTRIES = {
  USA: { name: 'USA', region: 'North America' },
  'UNITED STATES': { name: 'USA', region: 'North America' },
  UK: { name: 'UK', region: 'Europe' },
  'UNITED KINGDOM': { name: 'UK', region: 'Europe' },
  CANADA: { name: 'Canada', region: 'North America' },
  AUSTRALIA: { name: 'Australia', region: 'Oceania' },
  GERMANY: { name: 'Germany', region: 'Europe' },
  IRELAND: { name: 'Ireland', region: 'Europe' },
  'NEW ZEALAND': { name: 'New Zealand', region: 'Oceania' },
  SINGAPORE: { name: 'Singapore', region: 'Asia' },
  SWITZERLAND: { name: 'Switzerland', region: 'Europe' },
  INDIA: { name: 'India', region: 'South Asia' },
};

function countryEntry(raw) {
  return COUNTRIES[String(raw || '').trim().toUpperCase()] || null;
}

// Portal course/level codes -> Ask Juno course categories and programme levels.
// Portal subjects are free text and the API matches them case-insensitively as
// a substring, so short stems cover the common spellings.
const PORTAL_SUBJECTS = {
  'Computer Science': 'Computer',
  Engineering: 'Engineering',
  Medical: 'Medic',
  Law: 'Law',
  Management: 'Management',
  Commerce: 'Commerce',
  Arts: 'Art',
  Science: 'Science',
};

const LEVEL_TO_PORTAL = { "Bachelor's": 'UG', "Master's": 'PG', MBA: 'PG' };
const PORTAL_LEVEL = { UG: "Bachelor's", PG: "Master's" };

const SUBJECT_CATEGORIES = [
  [/computer|software|data|cyber|information technology|\bai\b/i, 'Computer Science'],
  [/engineering|mechanical|civil|electrical|aerospace|robotic/i, 'Engineering'],
  [/medicine|medical|nursing|health|pharma|biolog/i, 'Medical'],
  [/law|legal/i, 'Law'],
  [/business|management|mba|finance|marketing|econom|account/i, 'Management'],
  [/commerce/i, 'Commerce'],
  [/science|physics|chemistry|math|statistic/i, 'Science'],
  [/art|design|media|humanit|journal|music/i, 'Arts'],
];

function categoryFor(text) {
  for (const [pattern, category] of SUBJECT_CATEGORIES) {
    if (pattern.test(text)) return category;
  }
  return 'Other';
}

/** Map Ask Juno destination/location strings to the portal country filter. */
export function mapPortalCountryFilter(destination, location) {
  if (destination === 'India') return 'India';
  const names = new Set();
  for (const part of String(location || '').split(',')) {
    const entry = countryEntry(part);
    if (entry && entry.name !== 'India') names.add(entry.name);
  }
  if (names.size > 0) return [...names].join(',');
  if (destination === 'Abroad') {
    // No country picked yet: query every non-Indian destination instead of
    // sending no filter at all, which would return Indian universities the
    // student explicitly ruled out (and could exhaust the page budget).
    return [...new Set(Object.values(COUNTRIES).map((entry) => entry.name))]
      .filter((name) => name !== 'India')
      .join(',');
  }
  return '';
}

// ---------------------------------------------------------------------------
// HTTP (client_credentials token cached until shortly before it expires)
// ---------------------------------------------------------------------------
function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function portalRequest(pathname, { method = 'GET', body, token, params } = {}) {
  const url = new URL(BASE_URL + pathname);
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
  }

  const headers = { Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw httpError(503, `MuCommissionSearchPortal unreachable: ${error.message}`);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = typeof data?.error === 'string' ? data.error : `returned ${res.status}`;
    throw httpError(res.status, `MuCommissionSearchPortal ${pathname} ${detail}`);
  }
  return data;
}

let tokenCache = null; // { token, expiresAt }

async function getAccessToken(forceRefresh = false) {
  if (!forceRefresh && tokenCache && Date.now() < tokenCache.expiresAt) {
    return tokenCache.token;
  }
  const data = await portalRequest('/auth/token', {
    method: 'POST',
    body: {
      grant_type: 'client_credentials',
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
    },
  });
  if (typeof data?.access_token !== 'string') {
    throw new Error('MuCommissionSearchPortal did not return an access token');
  }
  const ttlSeconds = Math.max(30, Number(data.expires_in) || 3600);
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + ttlSeconds * 1000 - 30_000,
  };
  return tokenCache.token;
}

async function authorizedGet(pathname, params) {
  const token = await getAccessToken();
  try {
    return await portalRequest(pathname, { token, params });
  } catch (error) {
    if (error.status !== 401) throw error;
    return portalRequest(pathname, { token: await getAccessToken(true), params });
  }
}

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------
/**
 * Group portal /courses rows into one College per university.
 * Commission data is intentionally not mapped: it is internal partner data
 * and must never be exposed to students in the app.
 */
export function mapPortalCourses(items) {
  if (!Array.isArray(items)) return [];

  const groups = new Map();
  for (const course of items) {
    if (!course || typeof course !== 'object') continue;
    const university = course.university || {};
    const key = String(university.id ?? university.name ?? '');
    if (!key) continue;

    let group = groups.get(key);
    if (!group) {
      group = { university, categories: new Set(), levels: new Set(), fee: null, url: '', courses: new Map() };
      groups.set(key, group);
    }

    group.categories.add(categoryFor(`${course.subject || ''} ${course.name || ''}`));
    const level = PORTAL_LEVEL[course.level];
    if (level) group.levels.add(level);

    const tuition = course.tuition || {};
    const amount = Number(tuition.amount);
    if (Number.isFinite(amount) && amount > 0 && (!group.fee || amount < group.fee.amount)) {
      group.fee = { amount, currency: String(tuition.currency || 'USD') };
    }
    if (!group.url && typeof course.url === 'string' && course.url) group.url = course.url;

    // Keep the individual course rows: the app presents programme names,
    // levels, durations and fees, not just "this university teaches Management".
    const courseName = String(course.name || '').trim();
    if (courseName && group.courses.size < 40) {
      const courseKey = `${courseName.toLowerCase()}|${level || ''}`;
      if (!group.courses.has(courseKey)) {
        const rawDuration = course.duration ?? course.duration_months;
        const duration =
          typeof rawDuration === 'number' && Number.isFinite(rawDuration)
            ? `${rawDuration} months`
            : typeof rawDuration === 'string' && rawDuration.trim()
              ? rawDuration.trim()
              : '';
        group.courses.set(courseKey, {
          name: courseName.slice(0, 120),
          ...(level ? { level } : {}),
          ...(duration ? { duration: duration.slice(0, 40) } : {}),
          ...(Number.isFinite(amount) && amount > 0
            ? { fee: amount, currency: String(tuition.currency || 'USD') }
            : {}),
          ...(typeof course.url === 'string' && course.url ? { url: course.url.slice(0, 400) } : {}),
        });
      }
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const unknown = 'See official website';
  const colleges = [];

  for (const [key, group] of groups) {
    const u = group.university;
    const name = String(u.name || '').trim();
    if (!name) continue;

    const country = String(u.country || '').trim();
    const categories = [...group.categories];
    const levels = [...group.levels];
    const courseDetails = [...group.courses.values()].sort((a, b) => a.name.localeCompare(b.name));

    colleges.push({
      id: `portal-${key}`,
      name,
      city: String(u.city || '').trim(),
      state: '',
      country,
      region: countryEntry(country)?.region || '',
      type: categories.find((category) => category !== 'Other') || 'Multidisciplinary',
      levels: levels.length ? levels : ["Bachelor's"],
      courses: categories,
      courseDetails,
      annualFees: group.fee?.amount ?? 0,
      currency: group.fee?.currency ?? 'USD',
      cutoff: { Diploma: 0, "Bachelor's": 0, "Master's": 0, 'PG Diploma': 0, PhD: 0 },
      admission: unknown,
      hostel: unknown,
      attendance: unknown,
      placements: unknown,
      campusLife: unknown,
      facilities: [],
      accreditation: unknown,
      verified: false,
      source: 'MuCommissionSearchPortal',
      sourceUrl: group.url || '#',
      lastUpdated: today,
    });
  }
  return colleges;
}

// ---------------------------------------------------------------------------
// Fetching + cache
// ---------------------------------------------------------------------------
const cache = new Map();

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  const now = Date.now();
  for (const [cachedKey, hit] of cache) {
    if (now > hit.expiresAt) cache.delete(cachedKey);
  }
  cache.set(key, { expiresAt: now + CACHE_TTL_MS, value });
}

async function fetchPortalCourses(params) {
  const rows = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await authorizedGet('/courses', {
      ...params,
      limit: PAGE_LIMIT,
      offset: page * PAGE_LIMIT,
      sort: 'name',
    });
    const items = Array.isArray(data?.items) ? data.items : [];
    rows.push(...items);
    const total = Number(data?.total);
    if (items.length < PAGE_LIMIT) break;
    if (Number.isFinite(total) && rows.length >= total) break;
  }
  return mapPortalCourses(rows);
}

/**
 * Fetch portal colleges for Ask Juno preferences and normalise them.
 * Returns [] when the portal is disabled (no configuration).
 */
export async function fetchPortalColleges(profile = {}) {
  if (!portalEnabled()) return [];

  const params = {
    country: mapPortalCountryFilter(profile.destination, profile.location),
    level: LEVEL_TO_PORTAL[profile.level] || '',
    subject: PORTAL_SUBJECTS[profile.course] || '',
  };
  const key = JSON.stringify(params);
  const cached = cacheGet(key);
  if (cached) return cached;

  let colleges = await fetchPortalCourses(params);
  // Subject strings differ between catalogues; if the mapped subject finds
  // nothing, retry once without it so country/level matches still surface.
  if (colleges.length === 0 && params.subject) {
    colleges = await fetchPortalCourses({ ...params, subject: '' });
  }
  cacheSet(key, colleges);
  return colleges;
}

/** Resolve one portal college by its Ask Juno id (`portal-<universityId>`). */
async function getPortalCollegeById(id) {
  const universityId = id.slice('portal-'.length);
  if (!universityId) return null;

  const key = `university:${universityId}`;
  const cached = cacheGet(key);
  if (cached) return cached;

  const college = (await fetchPortalCourses({ university_id: universityId }))[0] || null;
  if (college) cacheSet(key, college);
  return college;
}

/** Resolve an id from either the portal or the offline catalogue. */
export async function resolveCollegeById(id) {
  if (typeof id !== 'string' || !id) return null;
  if (!id.startsWith('portal-')) return getCollegeById(id) || null;
  if (!portalEnabled()) return null;
  try {
    return await getPortalCollegeById(id);
  } catch {
    return null;
  }
}
