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
// Discovery reads a wider slice of the same /courses endpoint. The provider
// caps pages per request set; we keep this configurable and report when the
// upstream total is larger than what was fetched.
const DISCOVERY_MAX_PAGES = Math.min(
  40,
  Math.max(1, Number(process.env.MEETUNIVERSITY_DISCOVERY_MAX_PAGES) || 40),
);
const COURSE_FETCH_CONCURRENCY = 4;
// Keep list payloads small. The selected programme is ranked first, so this cap
// never hides the course the student asked about.
const COURSE_DETAILS_PER_CARD = 12;
const INDIA_COUNTRY = 'India';
const UNIVERSITY_COURSE_CONCURRENCY = 4;
const MBA_NAME_PATTERN = /\bMBA\b|master of business administration/i;

export const UNIVERSITY_NAME_UNAVAILABLE = 'University name unavailable';

/** True only for an MBA-titled programme listed at postgraduate level. */
function isVerifiedMbaCourse(course) {
  if (!course || typeof course !== 'object') return false;
  const level = String(course.level || '').trim();
  if (level !== "Master's" && level !== 'MBA') return false;
  return MBA_NAME_PATTERN.test(String(course.name || ''));
}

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
    // Both always keeps India plus every selected international country.
    countries.add('India');
    if (countries.size > 1 || hasIndiaRegion) return [...countries].join(',');
    // No specific international country or region: use India plus all live supported countries.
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
  // The provider sometimes omits `level`. Infer only from an unmistakable
  // programme name; an ambiguous row stays unknown instead of being treated as
  // an undergraduate or postgraduate programme.
  if (!base) {
    if (!/\bmba\b|master of business/i.test(text)
      && /\bmaster|masters|\bmsc\b|\bm\.?tech\b|\bmca\b|post.?graduate/i.test(text)) return "Master's";
    if (/\bbachelor|\bb\.?tech\b|\bbsc\b|\bbca\b|\bbba\b|\bba\b|undergraduate/i.test(text)) return "Bachelor's";
  }
  return base;
}

// ---------------------------------------------------------------------------
// Subject categories
// ---------------------------------------------------------------------------
const SUBJECT_CATEGORIES = [
  [/computer|software|data|cyber|information technology|\bai\b|artificial intelligence|machine learning/i, 'Computer Science'],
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

export function mapPortalCourses(items, { courseLimit = 40 } = {}) {
  if (!Array.isArray(items)) return [];
  const limit = courseLimit === Infinity
    ? Infinity
    : (Number.isFinite(Number(courseLimit)) && Number(courseLimit) >= 0 ? Number(courseLimit) : 40);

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

    const displayName = name.slice(0, 120);
    if (displayName && group.courses.size < limit) {
      // Dedupe on the displayed name so two long API names that look identical
      // in the table never appear as duplicate rows.
      const courseKey = `${displayName.toLowerCase()}|${level || ''}`;
      if (!group.courses.has(courseKey)) {
        const duration = toDuration(course.duration ?? course.duration_months);
        const applicationFee = toTuition(course.application_fee);
        const portalCourseId = course.id != null && String(course.id).trim()
          ? String(course.id).trim().slice(0, 40)
          : '';
        const firstText = (...values) => {
          for (const value of values) {
            if (typeof value === 'string' && value.trim()) return value.trim();
          }
          return '';
        };
        // MeetUniversity does not currently publish these requirement fields on
        // /courses, but keep them when present so admission requirements and
        // conditional programme rules are never dropped if the API adds them.
        const admissionRequirements = firstText(course.admissionRequirements, course.admission_requirements, course.admissionRequirement);
        const workExperienceRequirement = firstText(course.workExperienceRequirement, course.work_experience_requirement, course.workExperience);
        const entranceExams = firstText(course.entranceExams, course.entrance_exams, course.entranceExam);
        group.courses.set(courseKey, {
          name: displayName,
          ...(portalCourseId ? { portalCourseId } : {}),
          ...(subject ? { subject: subject.slice(0, 120) } : {}),
          ...(level ? { level } : {}),
          ...(duration ? { duration } : {}),
          ...(tuition.amount > 0 ? { fee: tuition.amount, currency: tuition.currency } : {}),
          ...(applicationFee.amount > 0 ? { applicationFee } : {}),
          ...(url ? { url: url.slice(0, 400) } : {}),
          ...(toIntakes(course.intakes).length ? { intakes: toIntakes(course.intakes) } : {}),
          ...(ielts ? { ielts } : {}),
          ...(admissionRequirements ? { admissionRequirements: admissionRequirements.slice(0, 2000) } : {}),
          ...(workExperienceRequirement ? { workExperienceRequirement: workExperienceRequirement.slice(0, 400) } : {}),
          ...(entranceExams ? { entranceExams: entranceExams.slice(0, 400) } : {}),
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
      levels,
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
      updatedAt: today,
    });
  }
  return colleges;
}

// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------
const cache = new Map();
// Coalesce concurrent cold loads of the same catalogue. The completed-result
// cache above cannot help while the first provider request is still in flight.
const catalogueInflight = new Map();

// Pagination must not repeat the catalogue-wide filter/sort/cap on every page.
// Keep the prepared (filtered and sorted) row set for a short window; each page
// then only slices and caps its own rows.
const PREPARED_RESULTS_TTL_MS = 60_000;
const PREPARED_RESULTS_MAX_ENTRIES = 8;
const preparedResultsCache = new Map();

function preparedResultsKey(profile = {}, options = {}, fxRates = null) {
  const fx = fxRates && typeof fxRates === 'object'
    ? Object.keys(fxRates).sort().map((key) => `${key}:${fxRates[key]}`).join(',')
    : '';
  return JSON.stringify({
    destination: profile.destination || '',
    location: profile.location || '',
    level: profile.level || '',
    course: profile.course || '',
    specialization: profile.specialization || '',
    globalDiscovery: options.globalDiscovery === true,
    country: String(options.country || '').trim(),
    programme: String(options.programme || '').trim().toLowerCase(),
    tuitionMin: Number(options.tuitionMin) || 0,
    tuitionMax: Number(options.tuitionMax) || 0,
    sort: options.sort || 'name',
    fx,
  });
}

function preparedResultsGet(key) {
  const hit = preparedResultsCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    preparedResultsCache.delete(key);
    return null;
  }
  return hit.rows;
}

function preparedResultsSet(key, rows) {
  if (preparedResultsCache.size >= PREPARED_RESULTS_MAX_ENTRIES) {
    const oldest = preparedResultsCache.keys().next().value;
    if (oldest != null) preparedResultsCache.delete(oldest);
  }
  preparedResultsCache.set(key, { expiresAt: Date.now() + PREPARED_RESULTS_TTL_MS, rows });
}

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

async function fetchCoursesRawWithMeta(params, options = {}) {
  const requestedMax = Number(options.maxPages);
  const maxPages = Math.min(
    40,
    Math.max(1, Math.floor(Number.isFinite(requestedMax) && requestedMax > 0 ? requestedMax : MAX_PAGES)),
  );

  const first = await authorizedGet('/courses', {
    ...params,
    limit: PAGE_LIMIT,
    offset: 0,
    sort: 'name',
  });
  const firstItems = Array.isArray(first?.items) ? first.items : [];
  let upstreamTotal = null;
  const firstTotal = Number(first?.total);
  if (Number.isFinite(firstTotal) && firstTotal >= 0) upstreamTotal = firstTotal;

  const pageResults = new Map([[0, firstItems]]);
  const pageErrors = [];
  let lastPageFull = firstItems.length >= PAGE_LIMIT;
  let requestedPages = 1;

  const targetPages = upstreamTotal != null
    ? Math.min(maxPages, Math.max(1, Math.ceil(upstreamTotal / PAGE_LIMIT)))
    : (lastPageFull ? maxPages : 1);
  const queue = [];
  for (let page = 1; page < targetPages; page += 1) queue.push(page);

  let exhausted = !lastPageFull;
  const worker = async () => {
    while (queue.length > 0 && !exhausted) {
      const page = queue.shift();
      requestedPages += 1;
      try {
        const data = await authorizedGet('/courses', {
          ...params,
          limit: PAGE_LIMIT,
          offset: page * PAGE_LIMIT,
          sort: 'name',
        });
        const items = Array.isArray(data?.items) ? data.items : [];
        pageResults.set(page, items);
        const total = Number(data?.total);
        if (Number.isFinite(total) && total >= 0) upstreamTotal = total;
        if (items.length < PAGE_LIMIT) exhausted = true;
      } catch (error) {
        pageErrors.push({ page: page + 1, message: String(error?.message || 'page failed') });
      }
    }
  };
  if (queue.length > 0) {
    await Promise.all(
      Array.from({ length: Math.min(COURSE_FETCH_CONCURRENCY, queue.length) }, () => worker()),
    );
  }

  // Keep page order stable even though pages are fetched concurrently.
  // Duplicate course ids are removed later by dedupeCourseRows().
  const fetched = [];
  for (let page = 0; page < targetPages; page += 1) {
    const items = pageResults.get(page);
    if (Array.isArray(items)) fetched.push(...items);
  }
  const uniqueIds = new Set(
    fetched
      .map((row) => (row && row.id != null && String(row.id).trim() ? `id:${String(row.id).trim()}` : ''))
      .filter(Boolean),
  );
  // MeetUniversity's `total` is a provider-wide count, not necessarily the
  // number of rows for a subject/level query. It must not decide whether this
  // query is complete. A short/empty page means the provider has no more rows
  // for the query; reaching the reported total is also sufficient when the
  // provider does scope the total to the query.
  const reachedReportedTotal = upstreamTotal != null && uniqueIds.size >= upstreamTotal;
  const queryComplete = pageErrors.length === 0 && (exhausted || reachedReportedTotal);
  return {
    rows: fetched,
    // Kept for existing callers; `providerTotal` below is the explicit name.
    upstreamTotal,
    providerTotal: upstreamTotal,
    fetchedCourses: fetched.length,
    uniqueCourses: uniqueIds.size,
    complete: queryComplete,
    queryComplete,
    exhausted,
    partial: pageErrors.length > 0,
    pageErrors,
    requestedPages,
    maxPages,
  };
}

async function fetchCoursesRaw(params) {
  return (await fetchCoursesRawWithMeta(params)).rows;
}

// MeetUniversity's general /courses read stops after MAX_PAGES, so a small
// country such as India can sit beyond the page cap even when its rows exist.
// Courses read through /courses?university_id=<id> are scoped to that
// university, so India is read by id instead of being lost behind the cap.
async function fetchCoursesForUniversities(universityIds) {
  const queue = [...new Set(universityIds.map((id) => cleanUniversityId(id)).filter(Boolean))];
  const rows = [];
  let expected = 0;
  const worker = async () => {
    while (queue.length > 0) {
      const id = queue.shift();
      let got = 0;
      let uniTotal = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const data = await authorizedGet('/courses', {
          university_id: id,
          limit: PAGE_LIMIT,
          offset: page * PAGE_LIMIT,
          sort: 'name',
        });
        const items = Array.isArray(data?.items) ? data.items : [];
        rows.push(...items);
        got += items.length;
        const total = Number(data?.total);
        if (Number.isFinite(total) && total >= 0) uniTotal = total;
        if (items.length < PAGE_LIMIT) break;
        if (uniTotal != null && got >= uniTotal) break;
      }
      expected += uniTotal != null ? uniTotal : got;
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(UNIVERSITY_COURSE_CONCURRENCY, queue.length) }, () => worker()),
  );
  const complete = rows.length >= expected;
  return {
    rows,
    upstreamTotal: expected,
    providerTotal: expected,
    fetchedCourses: rows.length,
    complete,
    queryComplete: complete,
  };
}

function dedupeCourseRows(rows) {
  const seen = new Set();
  const unique = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const id = row.id != null && String(row.id).trim() ? String(row.id).trim() : '';
    const university = courseUniversity(row);
    const key = id
      ? `id:${id}`
      : `${cleanUniversityId(university.id) || cleanUniversityName(university)}|${String(row.name || '').trim().toLowerCase()}|${String(row.level || '').trim()}|${String(row.subject || '').trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(row);
  }
  return unique;
}

let indiaCoursesCache = null; // { expiresAt, value }
let indiaCoursesPromise = null;
async function fetchIndiaCourses() {
  if (indiaCoursesCache && Date.now() < indiaCoursesCache.expiresAt) {
    return indiaCoursesCache.value;
  }
  if (indiaCoursesPromise) return indiaCoursesPromise;
  indiaCoursesPromise = (async () => {
    try {
      const universities = await fetchCountryUniversities(INDIA_COUNTRY);
      const ids = (Array.isArray(universities.items) ? universities.items : []).map((uni) => uni?.id);
      const value = ids.length === 0
        ? { rows: [], upstreamTotal: 0, fetchedCourses: 0, complete: true }
        : await fetchCoursesForUniversities(ids);
      indiaCoursesCache = { expiresAt: Date.now() + CACHE_TTL_MS, value };
      return value;
    } finally {
      indiaCoursesPromise = null;
    }
  })();
  return indiaCoursesPromise;
}

function specializationMatchesText(text, specialization) {
  const spec = String(specialization || '').trim().toLowerCase();
  if (!spec) return false;
  const haystack = String(text || '').toLowerCase();
  // "AI" must match the token AI / Artificial Intelligence / Machine Learning,
  // not an arbitrary substring such as "retail".
  if (/^(ai|a\.i\.|artificial intelligence|machine learning|ml)$/.test(spec)) {
    return /\bai\b|artificial intelligence|machine learning|deep learning/.test(haystack);
  }
  return haystack.includes(spec);
}

function courseSelectionScore(course, profile, preferredProgramme = '') {
  const text = `${course?.name || ''} ${course?.subject || ''}`.toLowerCase();
  const programme = String(preferredProgramme || '').trim().toLowerCase();
  const specialization = String(profile?.specialization || '').trim();
  const selectedCourse = String(profile?.course || '').trim().toLowerCase();
  const selectedLevel = String(profile?.level || '').trim();
  let score = 0;
  if (programme && text.includes(programme)) score += 1000;
  if (specializationMatchesText(text, specialization)) score += 100;
  if (selectedCourse && selectedCourse !== 'other' && text.includes(selectedCourse)) score += 10;
  if (selectedLevel && course?.level === selectedLevel) score += 1;
  return score;
}

function limitCourseDetails(colleges, profile, preferredProgramme = '') {
  return (Array.isArray(colleges) ? colleges : []).map((college) => {
    const details = Array.isArray(college?.courseDetails) ? college.courseDetails : [];
    if (details.length === 0) return college;
    // Put the selected programme/specialisation first even when the card has
    // fewer than the display cap. Otherwise a provider's first row can make the
    // table show a general CS programme for an AI applicant.
    const hasSelection = details.some((course) =>
      courseSelectionScore(course, profile, preferredProgramme) > 0);
    if (!hasSelection && details.length <= COURSE_DETAILS_PER_CARD) return college;
    const ranked = [...details].sort((left, right) => {
      const bySelection = courseSelectionScore(right, profile, preferredProgramme)
        - courseSelectionScore(left, profile, preferredProgramme);
      if (bySelection !== 0) return bySelection;
      return String(left.name || '').localeCompare(String(right.name || ''));
    });
    return { ...college, courseDetails: ranked.slice(0, COURSE_DETAILS_PER_CARD) };
  });
}

function courseMatchesSelection(course, profile) {
  const level = String(profile?.level || '').trim();
  const selectedCourse = String(profile?.course || '').trim();
  const cdLevel = String(course?.level || '').trim();
  let levelOk = true;
  if (level && level !== 'Other') {
    if (level === 'MBA') {
      levelOk = isVerifiedMbaCourse(course);
    } else if (level === "Master's") {
      // MBA rows are their own pathway and must not appear as Master's results.
      levelOk = cdLevel === "Master's" && !MBA_NAME_PATTERN.test(String(course?.name || ''));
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

async function loadPortalColleges(profile = {}, options = {}) {
  const globalDiscovery = options.globalDiscovery === true;
  // This key only needs to identify the catalogue request, not every filter.
  // Preferred-country text is excluded in global mode because ranking happens
  // on the client and must share one catalogue.
  const inflightKey = JSON.stringify({
    globalDiscovery,
    destination: profile.destination || '',
    level: profile.level || '',
    course: profile.course || '',
    specialization: profile.specialization || '',
    location: globalDiscovery ? '' : (profile.location || ''),
  });
  const pending = catalogueInflight.get(inflightKey);
  if (pending) return pending;
  const promise = loadPortalCollegesUncached(profile, options);
  catalogueInflight.set(inflightKey, promise);
  try {
    return await promise;
  } finally {
    if (catalogueInflight.get(inflightKey) === promise) catalogueInflight.delete(inflightKey);
  }
}

async function loadPortalCollegesUncached(profile = {}, options = {}) {
  const globalDiscovery = options.globalDiscovery === true;
  if (!meetUniversityEnabled()) {
    return {
      colleges: [],
      meta: {
        upstreamTotal: null,
        providerTotal: null,
        fetchedCourses: 0,
        complete: false,
        queryComplete: false,
        globalDiscovery,
        partial: false,
        pageErrors: [],
      },
    };
  }

  // Country availability comes from the portal itself. Fetch the live list so
  // unsupported countries are never requested or shown. If the portal cannot
  // provide it, no international country is requested.
  const supportedCountries = await fetchSupportedPortalCountries().catch(() => []);

  // MeetUniversity treats an omitted `country` as an implicit country scope
  // (it does not mean "every country"). Sending no country is therefore not a
  // global query: it can return only one country's rows, which an Abroad
  // profile then removes entirely. Global discovery must still name every
  // supported country explicitly; it only stops honouring the student's
  // preferred-country answer as a restriction (ranking still uses it later).
  const globalCountryFilter = mapPortalCountryFilter(
    profile.destination,
    '',
    supportedCountries,
  );
  if (globalDiscovery && profile.destination !== 'India' && !globalCountryFilter) {
    throw httpError(
      503,
      'MeetUniversity country availability could not be loaded, so global university results cannot be fetched. Retry in a moment.',
    );
  }

  const params = {
    country: globalDiscovery
      ? globalCountryFilter
      : mapPortalCountryFilter(profile.destination, profile.location, supportedCountries),
    level: LEVEL_TO_PORTAL[profile.level] || '',
    subject: (profile.course && profile.course !== 'Other') ? profile.course : '',
  };
  // For India we always query country=India; state-level filtering is not
  // supported by the API and would otherwise return no courses.
  if (profile.destination === 'India') {
    params.country = ['India'];
  }

  // Cache key covers every input that changes the result set. In global mode
  // the full supported-country list is part of the key, while the preferred
  // location text is deliberately excluded so it cannot split the catalogue.
  const key = JSON.stringify({
    globalDiscovery,
    destination: profile.destination || '',
    level: profile.level || '',
    course: profile.course || '',
    specialization: profile.specialization || '',
    country: params.country || '',
    portalLevel: params.level || '',
    subject: params.subject || '',
  });
  const selectedCountries = params.country
    ? (Array.isArray(params.country) ? params.country : String(params.country).split(','))
      .map((s) => toMuCountry(String(s).trim()))
      .filter(Boolean)
    : [];
  const wantsIndia = globalDiscovery
    ? profile.destination === 'Both' || profile.destination === 'India'
    : selectedCountries.includes(INDIA_COUNTRY);
  const indiaOnly = wantsIndia && (
    globalDiscovery
      ? profile.destination === 'India'
      : selectedCountries.every((country) => country === INDIA_COUNTRY)
  );

  const cached = cacheGet(key);
  if (cached && Array.isArray(cached.colleges)) return cached;

  // Query the portal with the selected subject. Do not silently retry with an
  // empty subject: that would mix unrelated programmes into the result. An
  // empty result means no matching courses, which is reported as such.
  // The general /courses read is page-capped, so India's rows can sit beyond
  // the cap. Read India's live universities' courses by id instead; for Both,
  // merge them with the international result set.
  let coursePage;
  let indiaPage = null;
  const courseOptions = { maxPages: globalDiscovery ? DISCOVERY_MAX_PAGES : MAX_PAGES };
  if (indiaOnly) {
    coursePage = await fetchIndiaCourses();
  } else if (wantsIndia) {
    [coursePage, indiaPage] = await Promise.all([
      fetchCoursesRawWithMeta(params, courseOptions),
      fetchIndiaCourses(),
    ]);
  } else {
    coursePage = await fetchCoursesRawWithMeta(params, courseOptions);
  }
  let rows = indiaPage ? dedupeCourseRows(coursePage.rows.concat(indiaPage.rows)) : dedupeCourseRows(coursePage.rows);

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

  // When the student filters by level or programme, keep every matching course
  // detail. The 40-course display cap must not run before the filter, or a
  // large university can lose its MBA/PhD rows behind unrelated courses.
  const hasCourseFilter = Boolean(
    (profile.level && profile.level !== 'Other') || (profile.course && profile.course !== 'Other'),
  );
  let colleges = mapPortalCourses(rows, hasCourseFilter ? { courseLimit: Infinity } : {});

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

  // MBA results must contain a verified MBA-titled postgraduate programme from
  // the live API. Never fall back to unrelated Master's programmes.
  if (profile.level === 'MBA') {
    colleges = colleges
      .map((college) => ({
        ...college,
        courseDetails: (college.courseDetails || []).filter((course) => isVerifiedMbaCourse(course)),
      }))
      .filter((college) => Array.isArray(college.courseDetails) && college.courseDetails.length > 0);
  }

  // Filter by selected countries for the existing filtered results views.
  // Global discovery keeps every supported country and ranks preferences later.
  if (!globalDiscovery && selectedCountries.length > 0) {
    colleges = colleges.filter((college) => selectedCountries.includes(toMuCountry(college.country)));
  }

  // Destination filter.
  if (profile.destination === 'India') {
    colleges = colleges.filter((c) => toMuCountry(c.country) === 'India');
  } else if (profile.destination === 'Abroad') {
    colleges = colleges.filter((c) => toMuCountry(c.country) !== 'India');
  }

  // Level filter. MBA rows were already restricted to verified MBA programmes.
  if (profile.level === 'MBA') {
    colleges = colleges.filter((c) => (c.courseDetails || []).some((course) => isVerifiedMbaCourse(course)));
  } else if (profile.level && profile.level !== 'Other') {
    colleges = colleges.filter((c) => c.levels.includes(profile.level));
  }

  // Course filter. Check the matching programme rows too: a verified MBA such
  // as "Healthcare Management" can be categorised as Medical, and must not be
  // dropped just because its category label does not contain "Management".
  if (profile.course && profile.course !== 'Other') {
    const selected = profile.course.toLowerCase();
    colleges = colleges.filter((c) =>
      (c.courseDetails || []).some((course) => courseMatchesSelection(course, profile))
      || c.courses.some((crs) => crs.toLowerCase().includes(selected)),
    );
  }

  const queryComplete = Boolean(coursePage.queryComplete ?? coursePage.complete)
    && (!indiaPage || Boolean(indiaPage.queryComplete ?? indiaPage.complete));
  const internationalTotal = coursePage.providerTotal ?? coursePage.upstreamTotal ?? null;
  const providerTotal = indiaPage
    ? (internationalTotal ?? 0) + (indiaPage.providerTotal ?? indiaPage.upstreamTotal ?? 0)
    : internationalTotal;
  const meta = {
    upstreamTotal: providerTotal,
    providerTotal,
    fetchedCourses: rows.length,
    complete: queryComplete,
    queryComplete,
    maxPages: coursePage.maxPages ?? (globalDiscovery ? DISCOVERY_MAX_PAGES : MAX_PAGES),
    pageLimit: PAGE_LIMIT,
    globalDiscovery,
    partial: Boolean(coursePage.partial) || Boolean(indiaPage && indiaPage.partial),
    pageErrors: [
      ...(Array.isArray(coursePage.pageErrors) ? coursePage.pageErrors : []),
      ...(indiaPage && Array.isArray(indiaPage.pageErrors) ? indiaPage.pageErrors : []),
    ],
    requestedPages: coursePage.requestedPages ?? 1,
  };
  const result = { colleges, meta };
  cacheSet(key, result);
  return result;
}

export async function fetchPortalCollegesWithMeta(profile = {}, options = {}) {
  const { colleges, meta } = await loadPortalColleges(profile, options);
  // Programme-requirements aggregation needs every course row, not just the
  // cards' display subset.
  return {
    colleges: options.fullCourseDetails === true
      ? colleges
      : limitCourseDetails(colleges, profile),
    meta,
  };
}

export async function fetchPortalColleges(profile = {}, options = {}) {
  const { colleges } = await fetchPortalCollegesWithMeta(profile, options);
  return colleges;
}

function resultCourseMatchesLevel(course, level) {
  const name = String(course?.name || '');
  if (!level) return true;
  if (level === 'MBA') return isVerifiedMbaCourse(course);
  const normalized = portalCourseLevel(course?.level, name, course?.subject);
  if (level === "Master's") {
    return normalized === "Master's" && !/\bMBA\b|master of business administration/i.test(name);
  }
  if (level === 'PhD') return normalized === 'PhD';
  if (level === 'Diploma' || level === 'PG Diploma') {
    return normalized === 'Diploma' || normalized === 'PG Diploma';
  }
  if (level === "Bachelor's") return normalized === "Bachelor's";
  return normalized === level;
}

// Must match pickPrimaryCourse in UniversityResultsPage so the tuition used
// for server-side filtering/sorting is the same tuition shown in each row.
function resultPrimaryCourse(college, profile = {}, programme = '') {
  const details = Array.isArray(college?.courseDetails) ? college.courseDetails : [];
  if (details.length === 0) return null;
  const filter = String(programme || '').trim().toLowerCase();
  const withFilter = filter
    ? details.filter((course) => `${course.name || ''} ${course.subject || ''}`.toLowerCase().includes(filter))
    : details;
  // A programme filter that matches nothing must not fall back to a different
  // programme's fee: that is how an unrelated course's tuition used to leak
  // into filtering and sorting.
  if (filter && withFilter.length === 0) return null;
  const pool = filter ? withFilter : details;
  const level = String(profile?.level || '');
  const levelPool = level ? pool.filter((course) => resultCourseMatchesLevel(course, level)) : pool;
  const fieldPool = levelPool.filter((course) => courseMatchesSelection(course, { ...profile, level: '' }));
  const specialization = String(profile?.specialization || '').trim();
  const specialisationPool = specialization
    ? fieldPool.filter((course) => specializationMatchesText(`${course.name || ''} ${course.subject || ''}`, specialization))
    : [];
  return specialisationPool[0] || fieldPool[0] || null;
}

function resultTuitionINR(college, fxRates, profile = {}, programme = '') {
  const course = resultPrimaryCourse(college, profile, programme);
  // When the row shows a specific programme, use only that programme's listed
  // fee. Fall back to the college fee only when the provider returned no course
  // details at all; never substitute another programme's tuition.
  const hasDetails = Array.isArray(college?.courseDetails) && college.courseDetails.length > 0;
  const fee = Number(course ? course.fee : (hasDetails ? null : college?.annualFees));
  if (!Number.isFinite(fee) || fee <= 0) return null;
  const currency = String((course ? course.currency : college?.currency) || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  if (currency === 'INR') return fee;
  const rate = Number(fxRates?.[currency]);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return fee * rate;
}

/**
 * Server-side paginated university results from the live MeetUniversity
 * college record set. The browser receives one page at a time, never the whole
 * catalogue. Filters and sorts run on the server and report the exact number
 * of matching live records (with completeness metadata when the upstream page
 * cap is reached).
 */
export async function fetchPortalUniversityResults(profile = {}, options = {}) {
  if (!meetUniversityEnabled()) {
    return {
      items: [],
      total: 0,
      page: 1,
      pageSize: 10,
      totalPages: 0,
      dataset: { source: 'MeetUniversity', complete: false, upstreamTotal: null, fetchedCourses: 0 },
    };
  }
  const { colleges, meta } = await loadPortalColleges(profile, {
    globalDiscovery: options.globalDiscovery === true,
  });
  const fxRates = options.fxRates && typeof options.fxRates === 'object' ? options.fxRates : null;
  const country = String(options.country || '').trim();
  const programmeRaw = String(options.programme || '').trim();
  const programme = programmeRaw.toLowerCase();
  const minRaw = Number(options.tuitionMin);
  const maxRaw = Number(options.tuitionMax);
  const tuitionMin = Number.isFinite(minRaw) && minRaw > 0 ? minRaw : null;
  const tuitionMax = Number.isFinite(maxRaw) && maxRaw > 0 ? maxRaw : null;
  const requestedSort = options.sort === 'ranking' ? 'ranking_asc' : options.sort;
  const sort = ['name', 'tuition_asc', 'tuition_desc', 'ranking_asc'].includes(requestedSort)
    ? requestedSort
    : 'name';
  // Only tuition filters/sorts need FX. Ranking order uses the published
  // ranking string and must keep working when exchange rates are unavailable.
  const tuitionSort = sort === 'tuition_asc' || sort === 'tuition_desc';
  const needsFx = Boolean(tuitionMin != null || tuitionMax != null || tuitionSort);
  if (needsFx && !fxRates) {
    throw httpError(503, 'Live exchange rates are unavailable, so tuition filters and tuition sorting cannot run. Retry or remove the tuition filter.');
  }

  const preparedKey = preparedResultsKey(profile, {
    ...options,
    country,
    programme: programmeRaw,
    tuitionMin,
    tuitionMax,
    sort,
  }, fxRates);
  let rows = preparedResultsGet(preparedKey);
  if (!rows) {
    rows = colleges;
    // Defensive MBA check before any user filter or pagination runs.
    if (String(profile.level || '').trim() === 'MBA') {
      rows = rows.filter((college) => (college.courseDetails || []).some((course) => isVerifiedMbaCourse(course)));
    }
    if (country) {
      const target = toMuCountry(country).toLowerCase();
      rows = rows.filter((college) => toMuCountry(college.country).toLowerCase() === target);
    }
    if (programme) {
      rows = rows.filter((college) => {
        const haystack = [
          ...(Array.isArray(college.courseDetails) ? college.courseDetails.map((course) => `${course.name || ''} ${course.subject || ''}`) : []),
          ...(Array.isArray(college.courses) ? college.courses : []),
        ].join(' ').toLowerCase();
        return haystack.includes(programme);
      });
    }
    if (tuitionMin != null || tuitionMax != null) {
      rows = rows.filter((college) => {
        const inr = resultTuitionINR(college, fxRates, profile, programmeRaw);
        if (inr == null) return false;
        if (tuitionMin != null && inr < tuitionMin) return false;
        if (tuitionMax != null && inr > tuitionMax) return false;
        return true;
      });
    }
    if (sort === 'tuition_asc' || sort === 'tuition_desc') {
      const direction = sort === 'tuition_asc' ? 1 : -1;
      rows = [...rows].sort((a, b) => {
        const aInr = resultTuitionINR(a, fxRates, profile, programmeRaw);
        const bInr = resultTuitionINR(b, fxRates, profile, programmeRaw);
        if (aInr == null && bInr == null) return String(a.name).localeCompare(String(b.name));
        if (aInr == null) return 1;
        if (bInr == null) return -1;
        return (aInr - bInr) * direction || String(a.name).localeCompare(String(b.name));
      });
    } else if (sort === 'ranking_asc') {
      // Sort the complete filtered set before pagination. Ranked records come
      // first in ascending published order; missing/invalid rankings follow and
      // are ordered by name so pagination stays deterministic across pages.
      rows = [...rows].sort((a, b) => {
        const aRank = parseUniversityRanking(a.ranking)?.rank ?? null;
        const bRank = parseUniversityRanking(b.ranking)?.rank ?? null;
        if (aRank != null && bRank != null) {
          return aRank - bRank || String(a.name).localeCompare(String(b.name));
        }
        if (aRank != null) return -1;
        if (bRank != null) return 1;
        return String(a.name).localeCompare(String(b.name));
      });
    } else {
      rows = [...rows].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    }
    preparedResultsSet(preparedKey, rows);
  }

  const requestedPage = Math.max(1, Math.floor(Number(options.page) || 1));
  const requestedSize = Math.floor(Number(options.pageSize) || 10);
  const pageSize = Math.min(200, Math.max(1, requestedSize));
  const total = rows.length;
  const totalPages = total > 0 ? Math.ceil(total / pageSize) : 0;
  const page = totalPages > 0 ? Math.min(requestedPage, totalPages) : 1;
  const start = (page - 1) * pageSize;
  // Cap the detail list only for the rows actually returned. Filtering and
  // sorting still use every programme row, so a programme filter cannot lose
  // a match behind the per-card display cap.
  const pageRows = limitCourseDetails(rows.slice(start, start + pageSize), profile, programmeRaw);
  return {
    items: pageRows,
    total,
    page,
    pageSize,
    totalPages,
    sort,
    filters: { country, programme, tuitionMin, tuitionMax },
    dataset: {
      source: 'MeetUniversity',
      complete: Boolean(meta.complete),
      queryComplete: Boolean(meta.queryComplete ?? meta.complete),
      upstreamTotal: meta.upstreamTotal,
      providerTotal: meta.providerTotal ?? meta.upstreamTotal,
      fetchedCourses: meta.fetchedCourses,
      maxPages: meta.maxPages,
      pageLimit: meta.pageLimit,
      globalDiscovery: Boolean(meta.globalDiscovery),
      partial: Boolean(meta.partial),
      pageErrors: Array.isArray(meta.pageErrors) ? meta.pageErrors : [],
      requestedPages: meta.requestedPages ?? 1,
    },
  };
}

/** Derive requirement flags only from fields actually present in API rows. */
export function derivePortalProgrammeRequirements(colleges = []) {
  const rows = [];
  for (const college of Array.isArray(colleges) ? colleges : []) {
    for (const course of Array.isArray(college?.courseDetails) ? college.courseDetails : []) {
      rows.push(course);
    }
  }
  const flags = { gmat: [], work: [], entrance: [], english: [] };
  for (const row of rows) {
    const admission = String(row.admissionRequirements || '').toLowerCase();
    const explicitWork = String(row.workExperienceRequirement || '').toLowerCase();
    const work = explicitWork || (/work\s+experience/.test(admission) ? admission : '');
    const entrance = String(row.entranceExams || row.admissionRequirements || '').toLowerCase();
    const english = String(row.ielts || '').trim();
    if (work) {
      const required = /required|minimum|must have|[1-9]\s*(\+|-)?\s*year/.test(work) && !/\bnot required\b|\bno\s+work\b/.test(work);
      flags.work.push(required);
    }
    if (admission) {
      if (/gmat/.test(admission)) flags.gmat.push(!/\bnot required\b|\bwaived\b/.test(admission));
      if (/gre\b/.test(admission) && !/gmat/.test(admission)) flags.gmat.push(!/\bnot required\b|\bwaived\b/.test(admission));
      if (/entrance|sat\b|act\b|exam/.test(admission) && !/gmat|gre\b/.test(admission)) {
        flags.entrance.push(!/\bnot required\b|\bwaived\b/.test(admission));
      }
    }
    if (entrance && /sat\b|act\b|entrance exam|gmat|gre\b/.test(entrance)) {
      const entranceRequired = !/\bnot required\b|\bwaived\b/.test(entrance);
      flags.entrance.push(entranceRequired);
      if (/gmat/.test(entrance)) flags.gmat.push(entranceRequired);
      else if (/\bgre\b/.test(entrance)) flags.gmat.push(entranceRequired);
    }
    if (english) flags.english.push(true);
  }
  const any = (values) => (values.length ? values.some(Boolean) : null);
  const all = (values) => (values.length ? values.every(Boolean) : null);
  return {
    source: rows.length ? 'MeetUniversity programme rows' : 'No programme rows returned by MeetUniversity.',
    sampleRows: rows.length,
    requiresGmatGre: flags.gmat.length ? any(flags.gmat) : null,
    requiresWorkExperience: flags.work.length ? any(flags.work) : null,
    requiresWorkExperienceForMaster: flags.work.length ? any(flags.work) : null,
    requiresEntranceExam: flags.entrance.length ? any(flags.entrance) : null,
    requiresEnglishTest: flags.english.length ? all(flags.english) : null,
  };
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
  if (!meetUniversityEnabled() || id == null || id === '') return null;
  try {
    return await authorizedGet(`/universities/${encodeURIComponent(String(id))}`);
  } catch {
    return null;
  }
}

export async function fetchPortalCourseById(id) {
  if (!meetUniversityEnabled() || id == null || id === '') return null;
  try {
    return await authorizedGet(`/courses/${encodeURIComponent(String(id))}`);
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
  if (!universityId || !/^[A-Za-z0-9_.:-]+$/.test(universityId)) return null;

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

// ---------------------------------------------------------------------------
// Country-fit dataset
// ---------------------------------------------------------------------------
// Aggregates only the facts MeetUniversity returns: supported countries,
// listed course counts, MBA-titled programmes, listed tuition and university
// rankings. Fields the portal does not return (living costs, employment,
// post-study visa rules, work-experience rules) stay null so the client shows
// "Information unavailable" instead of a guess.
// ---------------------------------------------------------------------------
// Kept only as a backwards-compatible export. Country lists now come from the
// MeetUniversity /lookups/countries response, never from a fixed list.
export const COUNTRY_FIT_TARGETS = [];

// Display labels differ from the portal's official names for two countries.
// Every other country uses its MeetUniversity lookup name directly.
const COUNTRY_LABEL_ALIASES = {
  'united states': 'USA',
  'united states of america': 'USA',
  'united kingdom': 'UK',
  'great britain': 'UK',
};

export function countryFitLabelForPortalName(name) {
  const clean = String(name || '').trim();
  if (!clean) return '';
  return COUNTRY_LABEL_ALIASES[clean.toLowerCase()] || clean;
}

/** Resolve API lookup rows into the country list used by country-fit. */
export function resolveCountryFitCountriesFromLookup(lookup, { limit = 12 } = {}) {
  const items = Array.isArray(lookup?.items) ? lookup.items : [];
  const excluded = new Set(['india', 'deadline passed', 'search and selection (non-tie-up)']);
  const rows = [];
  const seen = new Set();
  for (const item of items) {
    const portalCountry = normalizeCountryName(
      (item && typeof item === 'object')
        ? (item.name ?? item.country ?? item.label ?? item.value)
        : item,
    );
    if (!portalCountry) continue;
    if (excluded.has(portalCountry.toLowerCase())) continue;
    if (seen.has(portalCountry.toLowerCase())) continue;
    seen.add(portalCountry.toLowerCase());
    rows.push({
      country: countryFitLabelForPortalName(portalCountry),
      portalCountry,
      courseCount: Number.isFinite(Number(item?.course_count)) ? Number(item.course_count) : 0,
      lookup: item,
    });
  }
  rows.sort((a, b) => b.courseCount - a.courseCount || a.portalCountry.localeCompare(b.portalCountry));
  return rows.slice(0, Math.max(1, limit));
}

const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;
// The live feed sometimes puts a degree name ("MBA") in the currency field.
// A three-letter degree abbreviation is not a currency.
const DEGREE_ABBREVIATIONS = new Set(['MBA', 'MSC', 'BSC', 'BBA', 'BCA', 'MCA', 'MCOM', 'PHD', 'LLM', 'PGD']);

function validCurrency(raw) {
  const code = String(raw || '').trim().toUpperCase();
  return CURRENCY_CODE_PATTERN.test(code) && !DEGREE_ABBREVIATIONS.has(code) ? code : null;
}

function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/** Parse a ranking string such as "#94 US NEWS" or "851-900" to a number. */
export function parseUniversityRanking(raw) {
  if (raw == null) return null;
  const text = String(raw).trim();
  if (!text) return null;
  const match = text.match(/-?\d+/);
  if (!match) return null;
  const rank = Number(match[0]);
  return Number.isFinite(rank) && rank > 0 ? { rank, label: text } : null;
}

/**
 * Pure summariser for one destination. Exported for tests.
 */
export function summariseCountryFit({
  country,
  portalCountry,
  supported = null,
  lookup = null,
  colleges = [],
  universities = [],
  universityTotal = null,
  scholarshipCount = null,
  level = 'MBA',
  course = 'Management',
  dataUpdatedAt = null,
}) {
  const mappedColleges = (Array.isArray(colleges) ? colleges : []).filter(
    (college) => college && toMuCountry(college.country) === portalCountry,
  );
  const courseRows = [];
  const wantedLevel = level === 'MBA' ? "Master's" : String(level || '').trim();
  const wantedCourse = String(course || '').trim().toLowerCase();
  const seenCourses = new Set();

  for (const college of mappedColleges) {
    for (const courseRow of Array.isArray(college.courseDetails) ? college.courseDetails : []) {
      const name = String(courseRow.name || '').trim();
      if (!name) continue;
      if (wantedLevel && courseRow.level && courseRow.level !== wantedLevel) continue;
      if (wantedCourse && wantedCourse !== 'other') {
        const haystack = `${courseRow.subject || ''} ${name} ${college.courses?.join(' ') || ''}`.toLowerCase();
        if (!haystack.includes(wantedCourse)) continue;
      }
      if (level === 'MBA' && !MBA_NAME_PATTERN.test(name)) continue;
      const key = `${name.toLowerCase()}|${String(college.name || '').toLowerCase()}`;
      if (seenCourses.has(key)) continue;
      seenCourses.add(key);
      const currency = validCurrency(courseRow.currency);
      const fee = positiveNumber(courseRow.fee);
      courseRows.push({
        id: String(courseRow.portalCourseId || '').trim().slice(0, 60),
        name: name.slice(0, 140),
        university: displayUniversityName(college.name),
        universityId: String(college.id || '').replace(/^portal-/, '').slice(0, 40),
        city: String(college.city || '').trim().slice(0, 80),
        fee: fee,
        currency,
        applicationFee: courseRow.applicationFee && Number(courseRow.applicationFee.amount) > 0
          ? {
            amount: Number(courseRow.applicationFee.amount),
            currency: validCurrency(courseRow.applicationFee.currency) || currency || 'USD',
          }
          : null,
        duration: String(courseRow.duration || '').trim().slice(0, 60),
        ielts: String(courseRow.ielts || '').trim().slice(0, 160),
        intakes: Array.isArray(courseRow.intakes) ? courseRow.intakes.slice(0, 6) : [],
        url: String(courseRow.url || '').trim().slice(0, 400),
        executive: /executive/i.test(name),
        // Fields the portal does not return stay null; clients treat null as
        // "Information currently unavailable."
        admissionRequirements: null,
        subjectPrerequisites: null,
        workExperienceRequirement: null,
        entranceExams: null,
        applicationDeadline: null,
        livingCost: null,
        scholarships: null,
      });
    }
  }

  const tuitionGroups = new Map();
  for (const row of courseRows) {
    if (!row.currency || !row.fee) continue;
    const group = tuitionGroups.get(row.currency) || { currency: row.currency, fees: [] };
    group.fees.push(row.fee);
    tuitionGroups.set(row.currency, group);
  }
  const tuitionByCurrency = [...tuitionGroups.values()]
    .map((group) => ({
      currency: group.currency,
      min: Math.min(...group.fees),
      max: Math.max(...group.fees),
      median: median(group.fees),
      count: group.fees.length,
    }))
    .sort((a, b) => b.count - a.count);

  const ieltsValues = [...new Set(courseRows.map((row) => row.ielts).filter(Boolean))].slice(0, 10);
  const executiveCount = courseRows.filter((row) => row.executive).length;
  const mbaColleges = new Set(courseRows.map((row) => row.university.toLowerCase()));

  const parsedRankings = (Array.isArray(universities) ? universities : [])
    .map((uni) => ({ name: displayUniversityName(uni?.name), ranking: parseUniversityRanking(uni?.ranking) }))
    .filter((item) => item.ranking);
  // Many institutions in the live feed carry a repeated "1" as a placeholder.
  // Ignore rank 1 so a placeholder cannot lift a country's quality score.
  const ignoredRankOneCount = parsedRankings.filter((item) => item.ranking.rank === 1).length;
  const ranked = parsedRankings
    .filter((item) => item.ranking.rank >= 2)
    .sort((a, b) => a.ranking.rank - b.ranking.rank);

  const totalUniversities = Number.isFinite(Number(universityTotal))
    ? Number(universityTotal)
    : (Array.isArray(universities) ? universities.length : 0);
  const lookupCourseCount = Number.isFinite(Number(lookup?.course_count)) ? Number(lookup.course_count) : null;
  const lookupUniversityCount = Number.isFinite(Number(lookup?.university_count)) ? Number(lookup.university_count) : null;

  return {
    country,
    portalCountry,
    supported: supported === null ? null : Boolean(supported),
    error: null,
    lookup: {
      courseCount: lookupCourseCount,
      universityCount: lookupUniversityCount,
    },
    universities: {
      total: totalUniversities,
      listedCount: Array.isArray(universities) ? universities.length : 0,
      rankedCount: ranked.length,
      ignoredRankOneCount,
      topRanked: ranked.slice(0, 5).map((item) => ({ name: item.name, rank: item.ranking.rank, label: item.ranking.label })),
    },
    programmes: {
      offered: courseRows.length > 0,
      courseCount: courseRows.length,
      collegeCount: mbaColleges.size,
      executiveCourseCount: executiveCount,
      standardCourseCount: courseRows.length - executiveCount,
      executiveTitles: courseRows.filter((row) => row.executive).slice(0, 4).map((row) => row.name),
      examples: courseRows.slice(0, 6),
      // Validated programme rows used for eligibility checks and discovery.
      programmes: courseRows.slice(0, 300),
      tuitionByCurrency,
      ielts: ieltsValues,
      // MeetUniversity does not return these requirement fields.
      workExperienceRequirement: null,
      admissionRequirements: null,
      subjectPrerequisites: null,
      entranceExams: null,
      livingCosts: null,
      scholarships: null,
    },
    scholarships: Number.isFinite(Number(scholarshipCount)) && scholarshipCount !== null
      ? { count: Number(scholarshipCount) }
      : null,
    updatedAt: dataUpdatedAt || new Date().toISOString().slice(0, 10),
  };
}

const countryFitCache = new Map();

async function fetchCountryCourseRows(portalCountry, level, course) {
  const params = {
    country: portalCountry,
    level: level === 'MBA' ? 'PG' : (LEVEL_TO_PORTAL[level] || ''),
    subject: course && course !== 'Other' ? course : '',
  };
  const rows = [];
  let total = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await authorizedGet('/courses', {
      ...params,
      limit: PAGE_LIMIT,
      offset: page * PAGE_LIMIT,
      sort: 'name',
    });
    const items = Array.isArray(data?.items) ? data.items : [];
    rows.push(...items);
    const rawTotal = Number(data?.total);
    if (Number.isFinite(rawTotal)) total = rawTotal;
    if (items.length < PAGE_LIMIT) break;
    if (total !== null && rows.length >= total) break;
  }
  return { rows, total };
}

async function fetchCountryUniversities(portalCountry) {
  const items = [];
  let total = null;
  for (let page = 0; page < 4; page += 1) {
    const data = await authorizedGet('/universities', {
      country: portalCountry,
      limit: PAGE_LIMIT,
      offset: page * PAGE_LIMIT,
    });
    const pageItems = Array.isArray(data?.items) ? data.items : [];
    items.push(...pageItems);
    const rawTotal = Number(data?.total);
    if (Number.isFinite(rawTotal)) total = rawTotal;
    if (pageItems.length < PAGE_LIMIT) break;
    if (total !== null && items.length >= total) break;
  }
  return { items, total: total === null ? items.length : total };
}

export async function fetchCountryFitData({
  countries = null,
  level = 'MBA',
  course = 'Management',
  scholarshipCounts = null,
} = {}) {
  const lookup = await fetchLookup('countries').catch(() => null);
  const lookupByName = new Map();
  for (const item of Array.isArray(lookup?.items) ? lookup.items : []) {
    const name = normalizeCountryName(item?.name ?? item?.country ?? item?.label ?? item?.value);
    if (name) lookupByName.set(name.toLowerCase(), item);
  }
  let requestedRows = [];
  const explicit = Array.isArray(countries) && countries.length > 0;
  if (explicit) {
    for (const raw of countries) {
      const requestedName = String(raw || '').trim();
      if (!requestedName) continue;
      const portalCountry = Object.values(COUNTRY_LABEL_ALIASES).includes(requestedName)
        ? Object.keys(COUNTRY_LABEL_ALIASES).find((key) => COUNTRY_LABEL_ALIASES[key] === requestedName)
        : requestedName;
      const item = lookupByName.get(String(requestedName).toLowerCase())
        || lookupByName.get(String(portalCountry || '').toLowerCase())
        || null;
      if (!item) {
        requestedRows.push({ country: requestedName, portalCountry: portalCountry || requestedName, lookup: null, missing: true });
        continue;
      }
      const officialName = normalizeCountryName(item?.name ?? item?.country ?? item?.label ?? requestedName);
      requestedRows.push({
        country: countryFitLabelForPortalName(officialName) || requestedName,
        portalCountry: officialName,
        lookup: item,
        missing: false,
      });
    }
  } else {
    const resolved = resolveCountryFitCountriesFromLookup(lookup, { limit: 12 });
    requestedRows = resolved.map((row) => ({ ...row, missing: false }));
  }
  const uniqueRows = [];
  const seenRows = new Set();
  for (const row of requestedRows) {
    const key = `${row.country.toLowerCase()}|${row.portalCountry.toLowerCase()}`;
    if (seenRows.has(key)) continue;
    seenRows.add(key);
    uniqueRows.push(row);
  }
  if (uniqueRows.length === 0) return [];

  const key = JSON.stringify({ requested: uniqueRows.map((r) => r.portalCountry), level, course });
  const cached = countryFitCache.get(key);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value.map((entry) => ({
      ...entry,
      scholarships: entry.scholarships || (scholarshipCounts && Number.isFinite(Number(scholarshipCounts[entry.country]))
        ? { count: Number(scholarshipCounts[entry.country]) }
        : null),
    }));
  }

  const supportedCountries = await fetchSupportedPortalCountries().catch(() => []);
  const supportedSet = new Set(supportedCountries);
  const stats = await fetchLookup('stats').catch(() => null);
  const dataUpdatedAt = typeof stats?.data_updated_at === 'string' && stats.data_updated_at
    ? stats.data_updated_at
    : null;

  const results = new Array(uniqueRows.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < uniqueRows.length) {
      const index = cursor;
      cursor += 1;
      const row = uniqueRows[index];
      const country = row.country;
      const portalCountry = row.portalCountry;
      const supported = supportedCountries.length > 0 ? supportedSet.has(portalCountry) : null;
      if (row.missing) {
        results[index] = {
          country,
          portalCountry,
          supported: false,
          error: 'Information currently unavailable.',
          lookup: null,
          universities: null,
          programmes: null,
          scholarships: null,
          updatedAt: dataUpdatedAt || new Date().toISOString().slice(0, 10),
        };
        continue;
      }
      try {
        const [courses, unis] = await Promise.all([
          fetchCountryCourseRows(portalCountry, level, course),
          fetchCountryUniversities(portalCountry),
        ]);
        const mapped = mapPortalCourses(courses.rows);
        const scholarshipCount = scholarshipCounts && Number.isFinite(Number(scholarshipCounts[country]))
          ? Number(scholarshipCounts[country])
          : null;
        results[index] = summariseCountryFit({
          country,
          portalCountry,
          supported,
          lookup: row.lookup || lookupByName.get(portalCountry.toLowerCase()) || null,
          colleges: mapped,
          universities: unis.items,
          universityTotal: unis.total,
          scholarshipCount,
          level,
          course,
          dataUpdatedAt,
        });
      } catch (error) {
        console.warn(`[portal] country data unavailable for ${country}: ${error.message}`);
        results[index] = {
          country,
          portalCountry,
          supported,
          error: 'Information currently unavailable.',
          lookup: null,
          universities: null,
          programmes: null,
          scholarships: null,
          updatedAt: dataUpdatedAt || new Date().toISOString().slice(0, 10),
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, uniqueRows.length) }, () => worker()));

  const now = Date.now();
  for (const [cacheKey, hit] of countryFitCache) {
    if (now > hit.expiresAt) countryFitCache.delete(cacheKey);
  }
  countryFitCache.set(key, { expiresAt: now + CACHE_TTL_MS, value: results });
  return results;
}

// ---------------------------------------------------------------------------
// Portal health diagnostics (safe for unauthenticated health pages)
// ---------------------------------------------------------------------------
// Reports only configuration presence and a status code. Credential values,
// tokens and upstream error bodies are never returned.
const PORTAL_HEALTH_TTL_MS = 60 * 1000;
let portalHealthCache = null;
let portalHealthPromise = null;

export function portalConfigStatus() {
  const missing = [];
  if (!BASE_URL) missing.push('api_url');
  if (!CLIENT_ID) missing.push('client_id');
  if (!CLIENT_SECRET) missing.push('client_secret');
  return { configured: missing.length === 0, missing };
}

export async function portalHealth({ force = false } = {}) {
  const config = portalConfigStatus();
  if (!config.configured) {
    return {
      state: 'missing_configuration',
      configured: false,
      missing: config.missing,
      checkedAt: new Date().toISOString(),
    };
  }
  if (!force && portalHealthCache && Date.now() < portalHealthCache.expiresAt) {
    return { ...portalHealthCache.value, cached: true };
  }
  if (portalHealthPromise) return portalHealthPromise;

  portalHealthPromise = (async () => {
    const checkedAt = new Date().toISOString();
    let value;
    try {
      await getAccessToken();
      await authorizedGet('/lookups/stats', {}, { retry: false });
      value = { state: 'connected', configured: true, upstreamStatus: 200, checkedAt };
    } catch (error) {
      const status = Number.isFinite(Number(error?.status)) ? Number(error.status) : null;
      const authFailure = status === 401 || status === 403;
      value = {
        state: authFailure ? 'auth_failed' : 'api_unavailable',
        configured: true,
        upstreamStatus: status,
        checkedAt,
      };
    }
    portalHealthCache = { expiresAt: Date.now() + PORTAL_HEALTH_TTL_MS, value };
    return value;
  })();

  try {
    return await portalHealthPromise;
  } finally {
    portalHealthPromise = null;
  }
}

export function resetPortalStateForTests() {
  catalogueInflight.clear();
  tokenCache = null;
  tokenPromise = null;
  universitiesCache = null;
  universitiesPromise = null;
  indiaCoursesCache = null;
  indiaCoursesPromise = null;
  supportedCountriesCache = null;
  supportedCountriesPromise = null;
  portalHealthCache = null;
  portalHealthPromise = null;
  cache.clear();
  preparedResultsCache.clear();
  countryFitCache.clear();
}

// Backwards-compatible alias name expected by some callers.
export async function resolveMeetUniversityCollegeById(id) {
  return resolveCollegeById(id);
}