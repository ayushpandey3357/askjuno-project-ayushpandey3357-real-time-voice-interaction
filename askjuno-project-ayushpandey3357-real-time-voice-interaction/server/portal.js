// ============================================================================
// ASK JUNO — MeetUniversity (Commission Search Portal) client
// ============================================================================
//
// Reads universities and courses from the MeetUniversity Commission Search
// Portal API and normalises them into Ask Juno's College shape. Credentials
// stay on the server: the browser only talks to /api/portal/*.
//
// MeetUniversity is the exclusive external source for college/university data.
// When it is unconfigured, unreachable or has no match, callers receive [].
// No IPEDS, College Scorecard or offline catalogue fallback is used.
// ============================================================================
import 'dotenv/config';

let _base = (process.env.MEETUNIVERSITY_API_URL || 'https://cp.meetuniversity.com').replace(/\/+$/, '');
if (!/\/api$/i.test(_base)) _base += '/api';
const BASE_URL = _base;
const CLIENT_ID = process.env.MEETUNIVERSITY_CLIENT_ID || '';
const CLIENT_SECRET = process.env.MEETUNIVERSITY_CLIENT_SECRET || '';
const TIMEOUT_MS = Number(process.env.MEETUNIVERSITY_TIMEOUT_MS) || 15000;
const CACHE_TTL_MS = Number(process.env.MEETUNIVERSITY_CACHE_TTL_MS) || 5 * 60 * 1000;
const PAGE_LIMIT = 200;
const MAX_PAGES = 5;

export const UNIVERSITY_NAME_UNAVAILABLE = 'University name unavailable';

const UNIVERSITY_NAME_KEYS = [
  'name',
  'universityName',
  'university_name',
  'institutionName',
  'institution_name',
  'collegeName',
  'college_name',
];

function cleanUniversityName(value) {
  if (typeof value === 'string') return value.trim();
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of UNIVERSITY_NAME_KEYS) {
      if (typeof value[key] === 'string' && value[key].trim()) return value[key].trim();
    }
  }
  return '';
}

function cleanUniversityId(value) {
  if (value == null) return '';
  return String(value).trim();
}

export function displayUniversityName(value) {
  const name = cleanUniversityName(value);
  return name || UNIVERSITY_NAME_UNAVAILABLE;
}

function courseUniversity(course) {
  const raw = course?.university;
  const fallbackId = cleanUniversityId(course?.university_id);
  const flatName = cleanUniversityName({
    name: course?.university_name ?? course?.universityName ?? course?.institution_name ?? course?.institutionName ?? course?.college_name ?? course?.collegeName,
  });
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const id = cleanUniversityId(raw.id) || fallbackId;
    return {
      ...raw,
      ...(flatName && !cleanUniversityName(raw) ? { name: flatName } : {}),
      ...(id ? { id } : {}),
    };
  }
  if (typeof raw === 'string' && raw.trim()) {
    return { name: raw.trim(), ...(fallbackId ? { id: fallbackId } : {}) };
  }
  const id = cleanUniversityId(raw) || fallbackId;
  return {
    ...(id ? { id } : {}),
    ...(flatName ? { name: flatName } : {}),
  };
}

export function meetUniversityEnabled() {
  return Boolean(BASE_URL && CLIENT_ID && CLIENT_SECRET);
}

// Backwards-compatible alias used by older callers/tests.
export function portalEnabled() {
  return meetUniversityEnabled();
}

// ---------------------------------------------------------------------------
// Country mapping (Ask Juno names -> MeetUniversity names)
// ---------------------------------------------------------------------------
const ASK_TO_MU_COUNTRY = {
  USA: 'United States',
  'UNITED STATES': 'United States',
  UK: 'United Kingdom',
  'UNITED KINGDOM': 'United Kingdom',
  CANADA: 'Canada',
  AUSTRALIA: 'Australia',
  GERMANY: 'Germany',
  IRELAND: 'Ireland',
  'NEW ZEALAND': 'New Zealand',
  SINGAPORE: 'Singapore',
  SWITZERLAND: 'Switzerland',
  INDIA: 'India',
  FRANCE: 'France',
  'UNITED ARAB EMIRATES': 'United Arab Emirates',
  UAE: 'United Arab Emirates',
  MALAYSIA: 'Malaysia',
  SPAIN: 'Spain',
  ITALY: 'Italy',
  NETHERLANDS: 'Netherlands',
  FINLAND: 'Finland',
  MALTA: 'Malta',
  TURKEY: 'Turkey',
  SWEDEN: 'Sweden',
  POLAND: 'Poland',
  GREECE: 'Greece',
  LITHUANIA: 'Lithuania',
  HUNGARY: 'Hungary',
};

function toMuCountry(raw) {
  const key = String(raw || '').trim().toUpperCase();
  return ASK_TO_MU_COUNTRY[key] || String(raw || '').trim();
}

const INDIA_REGIONS = new Set(['north', 'south', 'east', 'west', 'central']);

function isIndiaRegion(value) {
  const cleaned = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^india\s*(?:·|-|–)\s*/i, '');
  return INDIA_REGIONS.has(cleaned);
}

function normalizeSupportedPortalCountries(supportedCountries) {
  if (supportedCountries == null) return new Set();
  const list = Array.isArray(supportedCountries)
    ? supportedCountries
    : String(supportedCountries).split(',');
  const normalized = new Set();
  for (const item of list) {
    const mapped = toMuCountry(item);
    if (mapped && mapped !== 'India') normalized.add(mapped);
  }
  return normalized;
}

export function mapPortalCountryFilter(destination, location, supportedCountries) {
  if (destination === 'India') return 'India';

  const supported = normalizeSupportedPortalCountries(supportedCountries);
  const supportedInternational = [...supported].filter((country) => country !== 'India');
  const countries = new Set();
  let hasIndiaRegion = false;

  for (const part of String(location || '').split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (/^open to suggestions$/i.test(trimmed)) continue;
    if (isIndiaRegion(trimmed)) {
      hasIndiaRegion = true;
      continue;
    }
    const mapped = toMuCountry(trimmed);
    if (!mapped || mapped === 'India') continue;
    // Only countries present in the live supported-country list are allowed.
    // An empty list means no international country is allowed.
    if (!supportedInternational.includes(mapped)) continue;
    countries.add(mapped);
  }

  if (destination === 'Both') {
    if (hasIndiaRegion) countries.add('India');
    if (countries.size > 0) return [...countries].join(',');
    // No specific country or region: use India plus all live supported countries.
    return ['India', ...supportedInternational].join(',');
  }

  // Abroad
  if (countries.size > 0) return [...countries].join(',');
  return supportedInternational.join(',');
}

function normalizeCountryName(value) {
  const trimmed = String(value || '').trim();
  // Minimal spelling normalization for MeetUniversity's country list.
  if (/^netherland$/i.test(trimmed)) return 'Netherlands';
  return trimmed;
}

let supportedCountriesCache = null;
let supportedCountriesPromise = null;

export async function fetchSupportedPortalCountries() {
  if (supportedCountriesCache && Date.now() < supportedCountriesCache.expiresAt) {
    return supportedCountriesCache.countries;
  }
  if (supportedCountriesPromise) return supportedCountriesPromise;

  supportedCountriesPromise = (async () => {
    try {
      const data = await fetchLookup('countries');
      if (!data || !Array.isArray(data.items)) return [];
      const excludedCountryNames = new Set([
        'deadline passed',
        'search and selection (non-tie-up)',
      ]);
      const countries = [];
      const seen = new Set();
      for (const item of data.items) {
        const value = normalizeCountryName(
          (item && typeof item === 'object')
            ? (item.name ?? item.country ?? item.label ?? item.value)
            : item,
        );
        if (!value) continue;
        if (excludedCountryNames.has(value.toLowerCase())) continue;
        const key = value.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        countries.push(value);
      }
      supportedCountriesCache = {
        expiresAt: Date.now() + CACHE_TTL_MS,
        countries,
      };
      return countries;
    } catch {
      return [];
    } finally {
      supportedCountriesPromise = null;
    }
  })();

  return supportedCountriesPromise;
}

// Backwards-compatible aliases for callers/tests that use other names.
export const fetchPortalSupportedCountries = fetchSupportedPortalCountries;
export const fetchPortalCountries = fetchSupportedPortalCountries;
export const getSupportedPortalCountries = fetchSupportedPortalCountries;
export const getPortalCountries = fetchSupportedPortalCountries;

// ---------------------------------------------------------------------------
// Level mapping
// ---------------------------------------------------------------------------
const LEVEL_TO_PORTAL = { "Bachelor's": 'UG', "Master's": 'PG', MBA: 'PG', 'PG Diploma': 'PG', Diploma: 'UG', PhD: 'PG' };
const PORTAL_LEVEL = {
  UG: "Bachelor's",
  PG: "Master's",
  Other: "Bachelor's",
  PHD: 'PhD',
  'PH.D': 'PhD',
  DOCTORATE: 'PhD',
  'PG DIPLOMA': 'PG Diploma',
  'POSTGRADUATE DIPLOMA': 'PG Diploma',
  PGDM: 'PG Diploma',
  DIPLOMA: 'Diploma',
  CERTIFICATE: 'Diploma',
};

function portalCourseLevel(rawLevel, name, subject) {
  const key = String(rawLevel || '').trim();
  const base = PORTAL_LEVEL[key] || PORTAL_LEVEL[key.toUpperCase()] || '';
  const text = `${name} ${subject}`;
  if ((base === "Master's" || !base) && /\bph\.?\s?d\b|\bdoctorate\b|\bdoctoral\b|\bdoctor\s+of\b|\bdphil\b|\bresearch\s+degree\b/i.test(text)) return 'PhD';
  if ((base === "Master's" || base === "Bachelor's" || !base) && /\bpg\s?diploma\b|\bpost\s?graduate\s?diploma\b|\bpgdm\b/i.test(text)) return 'PG Diploma';
  if ((base === "Bachelor's" || !base) && /\bdiploma\b|\bcertificate\b/i.test(text)) return 'Diploma';
  return base;
}

// ---------------------------------------------------------------------------
// Subject categories
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------
function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function portalRequest(pathname, { method = 'GET', body, token, params, retry = true } = {}, attempt = 0) {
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
    if (retry && attempt < 1) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      return portalRequest(pathname, { method, body, token, params, retry }, attempt + 1);
    }
    throw httpError(503, `MeetUniversity unreachable: ${error.message}`);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // Retry transient upstream failures once. Auth/permission/not-found
    // responses are handled by their specific callers and are not retried.
    if (retry && attempt < 1 && (res.status >= 500 || res.status === 429 || res.status === 408)) {
      await new Promise((resolve) => setTimeout(resolve, res.status === 429 ? 750 : 300));
      return portalRequest(pathname, { method, body, token, params, retry }, attempt + 1);
    }
    const detail = typeof data?.error === 'string' ? data.error : (typeof data?.message === 'string' ? data.message : `returned ${res.status}`);
    throw httpError(res.status, `MeetUniversity ${pathname} ${detail}`);
  }
  return data;
}

let tokenCache = null; // { token, refreshToken, expiresAt }
let tokenPromise = null;

async function fetchClientCredentialsToken() {
  const data = await portalRequest('/auth/token', {
    method: 'POST',
    body: {
      grant_type: 'client_credentials',
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
    },
  });
  if (typeof data?.access_token !== 'string') {
    throw new Error('MeetUniversity did not return an access token');
  }
  return data;
}

async function fetchRefreshToken(refreshToken) {
  const data = await portalRequest('/auth/token', {
    method: 'POST',
    body: {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    },
  });
  if (typeof data?.access_token !== 'string') {
    throw new Error('MeetUniversity did not return an access token');
  }
  return data;
}

function storeToken(data) {
  const ttlSeconds = Math.max(30, Number(data.expires_in) || 3600);
  tokenCache = {
    token: data.access_token,
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : tokenCache?.refreshToken,
    expiresAt: Date.now() + ttlSeconds * 1000 - 30_000,
  };
  return tokenCache.token;
}

async function getAccessToken(forceRefresh = false) {
  if (!forceRefresh && tokenCache && Date.now() < tokenCache.expiresAt) {
    return tokenCache.token;
  }
  if (tokenPromise && !forceRefresh) {
    return tokenPromise;
  }

  const run = async () => {
    if (forceRefresh && tokenCache?.refreshToken) {
      try {
        const data = await fetchRefreshToken(tokenCache.refreshToken);
        return storeToken(data);
      } catch {
        // Fall through to client credentials.
      }
    }
    const data = await fetchClientCredentialsToken();
    return storeToken(data);
  };

  tokenPromise = run();
  try {
    return await tokenPromise;
  } finally {
    tokenPromise = null;
  }
}

async function authorizedGet(pathname, params, options = {}) {
  if (!meetUniversityEnabled()) throw httpError(503, 'MeetUniversity not configured');
  const retry = options.retry !== false;
  const token = await getAccessToken();
  try {
    return await portalRequest(pathname, { token, params, retry });
  } catch (error) {
    if (error.status !== 401) throw error;
    return portalRequest(pathname, { token: await getAccessToken(true), params, retry });
  }
}

// ---------------------------------------------------------------------------
// Normalisation helpers
// ---------------------------------------------------------------------------
function toDuration(raw) {
  if (raw == null) return '';
  if (typeof raw === 'string') return raw.trim().slice(0, 60);
  if (typeof raw === 'number' && Number.isFinite(raw)) return `${raw} months`;
  if (typeof raw === 'object') {
    if (typeof raw.text === 'string' && raw.text.trim()) return raw.text.trim().slice(0, 60);
    if (typeof raw.months === 'number' && Number.isFinite(raw.months)) return `${raw.months} months`;
  }
  return '';
}

function toIntakes(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => String(item || '').trim()).filter(Boolean);
}

function toIelts(raw) {
  if (raw == null) return '';
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
  if (typeof raw === 'object') {
    if (raw.overall != null && raw.overall !== '') return String(raw.overall);
    if (typeof raw.text === 'string' && raw.text.trim()) return raw.text.trim();
  }
  return '';
}

function toTuition(raw) {
  const t = raw && typeof raw === 'object' ? raw : {};
  const amount = Number(t.amount);
  const currency = String(t.currency || 'USD').trim() || 'USD';
  return {
    amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
    currency,
  };
}

export function mapPortalCourses(items) {
  if (!Array.isArray(items)) return [];

  const groups = new Map();
  for (const course of items) {
    if (!course || typeof course !== 'object') continue;
    const university = courseUniversity(course);
    const key = cleanUniversityId(university.id) || cleanUniversityName(university);
    if (!key) continue;

    let group = groups.get(key);
    if (!group) {
      group = {
        university,
        categories: new Set(),
        levels: new Set(),
        fee: null,
        currency: 'USD',
        url: '',
        intakes: new Set(),
        ielts: '',
        courses: new Map(),
      };
      groups.set(key, group);
    } else {
      const name = cleanUniversityName(university);
      if (name && !cleanUniversityName(group.university)) {
        group.university = { ...group.university, name };
      }
    }

    const subject = String(course.subject || '').trim();
    const name = String(course.name || '').trim();
    group.categories.add(categoryFor(`${subject} ${name}`));

    const level = portalCourseLevel(course.level, name, subject);
    if (level) group.levels.add(level);

    const tuition = toTuition(course.tuition);
    if (tuition.amount > 0 && (!group.fee || tuition.amount < group.fee.amount)) {
      group.fee = tuition;
      group.currency = tuition.currency;
    }

    const url = typeof course.url === 'string' ? course.url.trim() : '';
    if (!group.url && url) group.url = url;

    for (const intake of toIntakes(course.intakes)) group.intakes.add(intake);
    const ielts = toIelts(course.ielts);
    if (!group.ielts && ielts) group.ielts = ielts;

    if (name && group.courses.size < 40) {
      const courseKey = `${name.toLowerCase()}|${level || ''}`;
      if (!group.courses.has(courseKey)) {
        const duration = toDuration(course.duration ?? course.duration_months);
        group.courses.set(courseKey, {
          name: name.slice(0, 120),
          ...(subject ? { subject: subject.slice(0, 120) } : {}),
          ...(level ? { level } : {}),
          ...(duration ? { duration } : {}),
          ...(tuition.amount > 0 ? { fee: tuition.amount, currency: tuition.currency } : {}),
          ...(url ? { url: url.slice(0, 400) } : {}),
          ...(toIntakes(course.intakes).length ? { intakes: toIntakes(course.intakes) } : {}),
          ...(ielts ? { ielts } : {}),
        });
      }
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const unknown = 'See official website';
  const colleges = [];

  for (const [key, group] of groups) {
    const u = group.university;
    const name = displayUniversityName(u);

    const country = String(u.country || '').trim();
    const cities = Array.isArray(u.cities) ? u.cities.map((c) => String(c || '').trim()).filter(Boolean) : [];
    const city = cities.length ? cities.join(', ') : String(u.city || '').trim();
    const categories = [...group.categories];
    const levels = [...group.levels];
    const courseDetails = [...group.courses.values()].sort((a, b) => a.name.localeCompare(b.name));
    const ranking = u.ranking != null && u.ranking !== '' ? String(u.ranking) : undefined;

    colleges.push({
      id: `portal-${key}`,
      name,
      city,
      state: String(u.state || '').trim(),
      country,
      region: '',
      type: categories.find((category) => category !== 'Other') || 'Multidisciplinary',
      levels: levels.length ? levels : ["Bachelor's"],
      courses: categories,
      courseDetails,
      annualFees: group.fee?.amount ?? 0,
      currency: group.fee?.currency ?? group.currency ?? 'USD',
      cutoff: { Diploma: 0, "Bachelor's": 0, "Master's": 0, 'PG Diploma': 0, PhD: 0 },
      admission: unknown,
      hostel: unknown,
      attendance: unknown,
      placements: unknown,
      campusLife: unknown,
      facilities: [],
      accreditation: unknown,
      ...(ranking ? { ranking } : {}),
      verified: false,
      source: 'MeetUniversity',
      sourceUrl: group.url || (typeof u.url === 'string' ? u.url : '') || '#',
      lastUpdated: today,
      ...(group.intakes.size ? { intakes: [...group.intakes] } : {}),
      ...(group.ielts ? { ielts: group.ielts } : {}),
    });
  }
  return colleges;
}

// ---------------------------------------------------------------------------
// Fetching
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

let universitiesCache = null; // { expiresAt, byId }
let universitiesPromise = null;
async function fetchAllUniversities() {
  if (universitiesCache && Date.now() < universitiesCache.expiresAt) {
    return universitiesCache.byId;
  }
  if (universitiesPromise) return universitiesPromise;

  universitiesPromise = (async () => {
    const byId = new Map();
    let offset = 0;
    for (let page = 0; page < 12; page += 1) {
      const data = await authorizedGet('/universities', { limit: PAGE_LIMIT, offset });
      const items = Array.isArray(data?.items) ? data.items : [];
      for (const u of items) byId.set(String(u.id), u);
      if (items.length < PAGE_LIMIT) break;
      offset += PAGE_LIMIT;
      const total = Number(data?.total);
      if (Number.isFinite(total) && byId.size >= total) break;
    }
    universitiesCache = { expiresAt: Date.now() + CACHE_TTL_MS, byId };
    return byId;
  })();

  try {
    return await universitiesPromise;
  } finally {
    universitiesPromise = null;
  }
}

async function fetchCoursesRaw(params) {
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
  return rows;
}

function courseMatchesSelection(course, profile) {
  const level = String(profile?.level || '').trim();
  const selectedCourse = String(profile?.course || '').trim();
  const cdLevel = String(course?.level || '').trim();
  let levelOk = true;
  if (level && level !== 'Other') {
    if (level === 'MBA') {
      levelOk = cdLevel === "Master's" || cdLevel === 'MBA';
    } else if (level === 'PhD') {
      levelOk = cdLevel === 'PhD';
    } else {
      levelOk = cdLevel === level;
    }
  }
  let courseOk = true;
  if (selectedCourse && selectedCourse !== 'Other') {
    const text = `${course?.subject || ''} ${course?.name || ''}`;
    const category = categoryFor(text);
    const selected = selectedCourse.toLowerCase();
    courseOk =
      category.toLowerCase() === selected ||
      String(course?.subject || '').toLowerCase().includes(selected) ||
      String(course?.name || '').toLowerCase().includes(selected);
  }
  return levelOk && courseOk;
}

export async function fetchPortalColleges(profile = {}) {
  if (!meetUniversityEnabled()) return [];

  // Country availability comes from the portal itself. Fetch the live list so
  // unsupported countries are never requested or shown. If the portal cannot
  // provide it, no international country is requested.
  const supportedCountries = await fetchSupportedPortalCountries().catch(() => []);

  const params = {
    country: mapPortalCountryFilter(profile.destination, profile.location, supportedCountries),
    level: LEVEL_TO_PORTAL[profile.level] || '',
    subject: (profile.course && profile.course !== 'Other') ? profile.course : '',
  };
  // For India we always query country=India; state-level filtering is not
  // supported by the API and would otherwise return no courses.
  if (profile.destination === 'India') {
    params.country = ['India'];
  }

  const key = JSON.stringify(params);
  const cached = cacheGet(key);
  if (cached) return cached;

  // Query the portal with the selected subject. Do not silently retry with an
  // empty subject: that would mix unrelated programmes into the result. An
  // empty result means no matching courses, which is reported as such.
  let rows = await fetchCoursesRaw(params);

  // Enrich course rows with university cities/ranking from /universities.
  if (rows.length > 0) {
    try {
      const byId = await fetchAllUniversities();
      rows = rows.map((course) => {
        const u = courseUniversity(course);
        const id = u.id;
        if (id == null || id === '') return course;
        const detail = byId.get(String(id));
        if (!detail) return { ...course, university: u };
        return {
          ...course,
          university: {
            ...u,
            id,
            cities: detail.cities ?? u.cities,
            ranking: detail.ranking ?? u.ranking,
            country: detail.country || u.country,
            name: cleanUniversityName(detail) || cleanUniversityName(u),
            state: detail.state ?? u.state,
            url: detail.url ?? u.url,
          },
        };
      });
    } catch {
      // Keep going without enrichment.
    }
  }

  let colleges = mapPortalCourses(rows);

  // Keep only the course details that actually match the selected level and
  // programme. Do not present unrelated programmes as exact matches.
  if (profile.level || profile.course) {
    colleges = colleges
      .map((college) => ({
        ...college,
        courseDetails: (college.courseDetails || []).filter((course) =>
          courseMatchesSelection(course, profile),
        ),
      }))
      .filter((college) => {
        if (profile.course && profile.course !== 'Other') {
          return Array.isArray(college.courseDetails) && college.courseDetails.length > 0;
        }
        return true;
      });
  }

  // Filter by selected countries (course endpoint does not reliably filter).
  const selected = params.country
    ? (Array.isArray(params.country) ? params.country : String(params.country).split(','))
      .map((s) => toMuCountry(String(s).trim()))
      .filter(Boolean)
    : [];
  if (selected.length > 0) {
    colleges = colleges.filter((college) => selected.includes(toMuCountry(college.country)));
  }

  // Destination filter.
  if (profile.destination === 'India') {
    colleges = colleges.filter((c) => toMuCountry(c.country) === 'India');
  } else if (profile.destination === 'Abroad') {
    colleges = colleges.filter((c) => toMuCountry(c.country) !== 'India');
  }

  // Level filter.
  if (profile.level && profile.level !== 'Other') {
    colleges = colleges.filter((c) => c.levels.includes(profile.level) ||
      (profile.level === 'MBA' && c.levels.includes("Master's") && c.courses.includes('Management')));
  }

  // Course filter.
  if (profile.course && profile.course !== 'Other') {
    colleges = colleges.filter((c) => c.courses.some((crs) => crs.toLowerCase().includes(profile.course.toLowerCase())));
  }

  cacheSet(key, colleges);
  return colleges;
}

// ---------------------------------------------------------------------------
// University helpers
// ---------------------------------------------------------------------------
function portalTotal(data, fallback) {
  const raw = data?.total;
  if (raw == null || raw === '') return fallback;
  const total = Number(raw);
  return Number.isFinite(total) ? total : fallback;
}

export async function fetchPortalUniversitiesPage(params = {}) {
  if (!meetUniversityEnabled()) return { items: [], total: 0 };
  const data = await authorizedGet('/universities', params);
  const items = Array.isArray(data?.items) ? data.items : [];
  return { items, total: portalTotal(data, items.length) };
}

// Keep the existing array return shape for tests and older callers.
export async function fetchPortalUniversities(params = {}) {
  const { items } = await fetchPortalUniversitiesPage(params);
  return items;
}

export async function fetchPortalUniversityById(id) {
  if (!meetUniversityEnabled()) return null;
  try {
    return await authorizedGet(`/universities/${id}`);
  } catch {
    return null;
  }
}

export async function fetchPortalCourseById(id) {
  if (!meetUniversityEnabled()) return null;
  try {
    return await authorizedGet(`/courses/${id}`);
  } catch {
    return null;
  }
}

export async function searchPortal(q, { types, limit } = {}) {
  if (!meetUniversityEnabled() || !q) return null;
  try {
    return await authorizedGet('/search', { q, types, limit });
  } catch {
    return null;
  }
}

const ALLOWED_LOOKUPS = new Set(['countries', 'levels', 'subjects', 'intakes', 'currencies', 'partners', 'stats']);
export async function fetchLookup(type, { throwOnError = false } = {}) {
  if (!meetUniversityEnabled() || !type) return null;
  const clean = String(type).trim().toLowerCase();
  if (!ALLOWED_LOOKUPS.has(clean)) return null;
  try {
    return await authorizedGet(`/lookups/${clean}`, {}, { retry: false });
  } catch (error) {
    if (throwOnError) throw error;
    return null;
  }
}

export async function suggestPortal(q, { type, limit } = {}) {
  if (!meetUniversityEnabled() || !q) return [];
  try {
    const data = await authorizedGet('/suggest', { q, type, limit });
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Resolve
// ---------------------------------------------------------------------------
async function getPortalCollegeById(id) {
  const universityId = id.slice('portal-'.length);
  if (!universityId) return null;

  const key = `university:${universityId}`;
  const cached = cacheGet(key);
  if (cached) return cached;

  const [uni, coursesData] = await Promise.all([
    fetchPortalUniversityById(universityId).catch(() => null),
    authorizedGet('/courses', { university_id: universityId, limit: PAGE_LIMIT }).catch(() => ({ items: [] })),
  ]);
  const items = Array.isArray(coursesData?.items) ? coursesData.items : [];
  const colleges = mapPortalCourses(items);

  let college = colleges[0] || null;
  if (!college && uni) {
    const cities = Array.isArray(uni.cities) ? uni.cities.map((c) => String(c || '').trim()).filter(Boolean) : [];
    college = {
      id: `portal-${uni.id}`,
      name: displayUniversityName(uni),
      city: cities.join(', '),
      state: '',
      country: String(uni.country || '').trim(),
      region: '',
      type: 'Multidisciplinary',
      levels: ["Bachelor's"],
      courses: [],
      courseDetails: [],
      annualFees: 0,
      currency: 'USD',
      cutoff: { Diploma: 0, "Bachelor's": 0, "Master's": 0, 'PG Diploma': 0, PhD: 0 },
      admission: 'See official website',
      hostel: 'See official website',
      attendance: 'See official website',
      placements: 'See official website',
      campusLife: 'See official website',
      facilities: [],
      accreditation: 'See official website',
      ...(uni.ranking != null && uni.ranking !== '' ? { ranking: String(uni.ranking) } : {}),
      verified: false,
      source: 'MeetUniversity',
      sourceUrl: '#',
      lastUpdated: new Date().toISOString().slice(0, 10),
    };
  }

  if (college && uni) {
    if (!college.city) {
      const cities = Array.isArray(uni.cities) ? uni.cities.map((c) => String(c || '').trim()).filter(Boolean) : [];
      if (cities.length) college.city = cities.join(', ');
    }
    if (!college.ranking && uni.ranking != null && uni.ranking !== '') {
      college.ranking = String(uni.ranking);
    }
    if (!college.country && uni.country) college.country = String(uni.country).trim();
    const uniName = cleanUniversityName(uni);
    if (uniName && (!cleanUniversityName(college.name) || college.name === UNIVERSITY_NAME_UNAVAILABLE)) {
      college.name = uniName;
    }
  }

  if (college) cacheSet(key, college);
  return college;
}

export async function resolveCollegeById(id) {
  if (typeof id !== 'string' || !id) return null;
  if (!id.startsWith('portal-')) {
    // Legacy hardcoded catalogue IDs are no longer supported. Only
    // MeetUniversity IDs (portal-*) can be resolved.
    return null;
  }
  if (!meetUniversityEnabled()) return null;
  try {
    return await getPortalCollegeById(id);
  } catch {
    return null;
  }
}

export function resetPortalStateForTests() {
  tokenCache = null;
  tokenPromise = null;
  universitiesCache = null;
  universitiesPromise = null;
  supportedCountriesCache = null;
  supportedCountriesPromise = null;
  cache.clear();
}

// Backwards-compatible alias name expected by some callers.
export async function resolveMeetUniversityCollegeById(id) {
  return resolveCollegeById(id);
}