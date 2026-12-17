// ============================================================================
// ASK JUNO — Scholarship Engine integration service
// ============================================================================
//
// Server-only client for the external Scholarship Engine API. The engine uses
// its own Supabase JWT login. Ask Juno signs in with server-side credentials,
// caches the token, and never sends that token or the credentials to a browser.
//
// Configure:
//   SCHOLARSHIP_ENGINE_BASE_URL  (or the older SCHOLARSHIP_ENGINE_URL)
//   SCHOLARSHIP_ENGINE_EMAIL
//   SCHOLARSHIP_ENGINE_PASSWORD
// Optional:
//   SCHOLARSHIP_ENGINE_TIMEOUT_MS
//   SCHOLARSHIP_ENGINE_CACHE_TTL_MS
//   SCHOLARSHIP_ADMIN_EMAILS     comma-separated Ask Juno admin emails
// ============================================================================
import 'dotenv/config';

const DEFAULT_BASE_URL = 'http://localhost:8787';
const AUTH_REFRESH_MARGIN_MS = 60_000;

export class ScholarshipEngineError extends Error {
  constructor(message, { status = 502, code = 'engine_error', cause } = {}) {
    super(message);
    this.name = 'ScholarshipEngineError';
    this.status = status;
    this.code = code;
    this.cause = cause;
  }
}

// ---------------------------------------------------------------------------
// Configuration and state
// ---------------------------------------------------------------------------
function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function readConfig() {
  const rawBase = String(
    process.env.SCHOLARSHIP_ENGINE_BASE_URL ?? process.env.SCHOLARSHIP_ENGINE_URL ?? DEFAULT_BASE_URL,
  ).trim();
  const baseUrl = (rawBase || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const email = String(process.env.SCHOLARSHIP_ENGINE_EMAIL || '').trim();
  const password = String(process.env.SCHOLARSHIP_ENGINE_PASSWORD || '').trim();
  return {
    baseUrl,
    email,
    password,
    configured: /^https?:\/\//i.test(baseUrl) && Boolean(email && password),
    timeoutMs: positiveNumber(process.env.SCHOLARSHIP_ENGINE_TIMEOUT_MS, 8000),
    cacheTtlMs: positiveNumber(process.env.SCHOLARSHIP_ENGINE_CACHE_TTL_MS, 6 * 60 * 60 * 1000),
    retryDelayMs: positiveNumber(process.env.SCHOLARSHIP_ENGINE_RETRY_DELAY_MS, 150),
  };
}

const cache = new Map();
let authState = { key: '', token: '', expiresAt: 0, isAdmin: false };

function authKey(config) {
  return `${config.baseUrl}|${config.email}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function scholarshipEngineEnabled() {
  return readConfig().configured;
}

/** Test/deploy helper: clear cached data and the cached engine token. */
export function clearScholarshipEngineCache() {
  cache.clear();
  authState = { key: '', token: '', expiresAt: 0, isAdmin: false };
}

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------
function decodeTokenExpiry(token) {
  try {
    const part = String(token).split('.')[1];
    if (!part) return 0;
    const payload = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return typeof payload?.exp === 'number' ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

function networkError(error) {
  const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
  if (timedOut) {
    return new ScholarshipEngineError('The Scholarship Engine did not answer in time. Try again.', {
      status: 504,
      code: 'engine_timeout',
      cause: error,
    });
  }
  return new ScholarshipEngineError('The Scholarship Engine is unavailable right now. Try again later.', {
    status: 502,
    code: 'engine_unavailable',
    cause: error,
  });
}

function isTransientStatus(status) {
  return status === 429 || status >= 500;
}

async function login(config) {
  let response = null;
  let lastError = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await fetch(`${config.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email: config.email, password: config.password }),
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      lastError = null;
    } catch (error) {
      lastError = error;
      response = null;
      if (attempt === 0) {
        await sleep(config.retryDelayMs);
        continue;
      }
      throw networkError(error);
    }
    if (isTransientStatus(response.status) && attempt === 0) {
      await sleep(config.retryDelayMs);
      continue;
    }
    break;
  }

  if (!response) throw networkError(lastError);
  const json = await response.json().catch(() => null);
  if (!response.ok || typeof json?.token !== 'string' || !json.token) {
    // Never log the credentials, request body or upstream response body.
    throw new ScholarshipEngineError(
      'The Scholarship Engine sign-in failed. Check the server credentials.',
      { status: 503, code: 'engine_auth_failed' },
    );
  }

  const expiry = decodeTokenExpiry(json.token);
  authState = {
    key: authKey(config),
    token: json.token,
    expiresAt: expiry || Date.now() + 60 * 60 * 1000,
    isAdmin: json.is_admin === true || json.user?.is_admin === true,
  };
  return authState;
}

async function getAuth(config, force = false) {
  const key = authKey(config);
  const fresh = authState.key === key
    && authState.token
    && Date.now() < authState.expiresAt - AUTH_REFRESH_MARGIN_MS;
  if (!force && fresh) return authState;
  return login(config);
}

// ---------------------------------------------------------------------------
// HTTP with timeout, one auth refresh and one transient retry
// ---------------------------------------------------------------------------
async function engineRequest(path, { method = 'GET', body, config = readConfig(), auth = true } = {}) {
  if (!config.configured) {
    throw new ScholarshipEngineError(
      'Scholarship Engine is not configured on the Ask Juno server.',
      { status: 503, code: 'engine_not_configured' },
    );
  }

  let currentAuth = auth ? await getAuth(config) : null;
  let authRetried = false;
  let transientAttempt = 0;

  for (;;) {
    let response;
    try {
      const headers = { Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (auth) headers.Authorization = `Bearer ${currentAuth.token}`;
      response = await fetch(`${config.baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(config.timeoutMs),
      });
    } catch (error) {
      if (transientAttempt < 1) {
        transientAttempt += 1;
        await sleep(config.retryDelayMs);
        continue;
      }
      throw networkError(error);
    }

    // The engine token can expire between requests. Sign in once more and
    // repeat the same call. Never expose the token to the browser.
    if (response.status === 401 && auth && !authRetried) {
      authRetried = true;
      currentAuth = await getAuth(config, true);
      continue;
    }

    if (isTransientStatus(response.status) && transientAttempt < 1) {
      transientAttempt += 1;
      await sleep(config.retryDelayMs);
      continue;
    }

    if (!response.ok) {
      const details = await response.json().catch(() => null);
      const upstreamMessage = typeof details?.error === 'string' ? details.error.trim() : '';
      if (response.status === 404) {
        throw new ScholarshipEngineError(upstreamMessage || 'The requested Scholarship Engine item was not found.', {
          status: 404,
          code: 'engine_not_found',
        });
      }
      if (response.status === 403) {
        throw new ScholarshipEngineError('Scholarship admin access is required for this action.', {
          status: 403,
          code: 'engine_admin_required',
        });
      }
      if (response.status === 400 || response.status === 422) {
        throw new ScholarshipEngineError(upstreamMessage || 'The Scholarship Engine rejected the request.', {
          status: 400,
          code: 'engine_bad_request',
        });
      }
      if (response.status === 401) {
        throw new ScholarshipEngineError('The Scholarship Engine rejected the server sign-in.', {
          status: 503,
          code: 'engine_auth_failed',
        });
      }
      throw new ScholarshipEngineError('The Scholarship Engine is unavailable right now. Try again later.', {
        status: 502,
        code: 'engine_upstream_error',
      });
    }

    const text = await response.text();
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch {
      throw new ScholarshipEngineError('The Scholarship Engine returned an invalid response.', {
        status: 502,
        code: 'engine_invalid_response',
      });
    }
  }
}

async function cachedEngineGet(path, config = readConfig()) {
  const key = `${config.baseUrl}|${path}`;
  const entry = cache.get(key);
  if (entry && entry.expiresAt > Date.now()) return entry.value;
  const value = await engineRequest(path, { config });
  cache.set(key, { value, expiresAt: Date.now() + config.cacheTtlMs });
  return value;
}

// ---------------------------------------------------------------------------
// Normalisation helpers (use only fields returned by the API)
// ---------------------------------------------------------------------------
function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asText(value) {
  if (value == null) return null;
  if (typeof value === 'string') {
    const text = value.trim();
    return text || null;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return null;
}

function asJoinedText(value) {
  if (Array.isArray(value)) {
    const parts = value
      .map((item) => (isObject(item) ? asText(item.name ?? item.label ?? item.title ?? item.value) : asText(item)))
      .filter(Boolean);
    return parts.length ? parts.join(', ') : null;
  }
  if (isObject(value)) {
    return asText(value.label ?? value.name ?? value.title ?? value.text ?? value.description);
  }
  return asText(value);
}

function asStringList(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) => (isObject(item) ? asJoinedText(item) : asText(item)))
      .filter(Boolean);
  }
  const text = asText(value);
  if (!text) return [];
  return text.split(/\r?\n|;/).map((part) => part.trim()).filter(Boolean);
}

function asTokenList(value) {
  const list = Array.isArray(value) ? value : (typeof value === 'string' ? value.split(/[,;]/) : []);
  return list
    .map((item) => {
      if (isObject(item)) return asText(item.name ?? item.label ?? item.value ?? item.title ?? item.level);
      return asText(item);
    })
    .filter(Boolean);
}

function numberOrNull(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const clean = value.trim().replace(/,/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(clean)) return null;
    const parsed = Number(clean);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function pickValue(sources, keys) {
  for (const source of sources) {
    if (!isObject(source)) continue;
    for (const key of keys) {
      const value = source[key];
      if (value === undefined || value === null) continue;
      if (typeof value === 'string' && !value.trim()) continue;
      return value;
    }
  }
  return null;
}

function countSources(raw) {
  const sources = [raw];
  for (const key of ['summary', 'stats', 'counts', 'statistics']) {
    if (isObject(raw?.[key])) sources.push(raw[key]);
  }
  return sources;
}

function safeHttpUrl(raw) {
  const text = asText(raw);
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Source';
  }
}

function isoDateOnly(raw) {
  const text = asText(raw);
  if (!text) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function normalizeSupportingSources(raw) {
  const out = [];
  const seen = new Set();
  const add = (label, rawUrl) => {
    const url = safeHttpUrl(rawUrl);
    if (!url || seen.has(url)) return;
    seen.add(url);
    out.push({ label: asText(label) || hostnameOf(url), url });
  };

  const primary = pickValue([raw], [
    'supporting_sources', 'official_sources', 'sources', 'source_links', 'source_urls',
  ]);
  const candidates = Array.isArray(primary) ? primary : (primary ? [primary] : []);
  for (const item of candidates) {
    if (typeof item === 'string') {
      add(hostnameOf(safeHttpUrl(item) || item), item);
    } else if (isObject(item)) {
      const url = item.url ?? item.link ?? item.href ?? item.source_url;
      const label = item.label ?? item.title ?? item.name ?? item.publisher ?? item.source;
      add(label, url);
    }
  }

  const sourceUrl = pickValue([raw], ['source_url', 'official_source_url', 'sourceUrl']);
  if (sourceUrl) add('Official source', sourceUrl);

  return out;
}

export function normalizeCountry(raw) {
  if (!isObject(raw)) return null;
  const slug = asText(pickValue([raw], ['slug', 'country_slug', 'countrySlug']));
  if (!slug) return null;
  const summaryObject = isObject(raw.summary) ? raw.summary : null;
  const byEligibility = isObject(summaryObject?.by_eligibility) ? summaryObject.by_eligibility : null;
  const byStatus = isObject(summaryObject?.by_status) ? summaryObject.by_status : null;
  const sources = countSources(raw);
  const totalFallback = Array.isArray(raw.scholarships) ? raw.scholarships.length : null;
  const summaryText = asText(raw.summary) || (isObject(raw.summary) ? asText(raw.summary.text ?? raw.summary.note) : null);

  return {
    slug: slug.toLowerCase(),
    name: asText(pickValue([raw], ['name', 'country_name', 'countryName', 'title'])) || slug,
    code: asText(pickValue([raw], ['code', 'country_code', 'countryCode', 'iso_code', 'iso2'])),
    totalScholarships: numberOrNull(pickValue(sources, [
      'total', 'total_scholarships', 'totalScholarships', 'scholarship_count', 'scholarships_count', 'count',
    ])) ?? totalFallback,
    verifiedEligibilityCount: numberOrNull(pickValue(sources, [
      'verified_eligibility_count', 'verified_eligibility', 'verified_count', 'verified_scholarships',
      'verified_eligible_count', 'verified',
    ])) ?? numberOrNull(pickValue([byEligibility], ['verified', 'verified_count'])),
    openScholarshipsCount: numberOrNull(pickValue(sources, [
      'open_scholarships_count', 'open_scholarships', 'open_count', 'open_scholarship_count', 'open',
    ])) ?? numberOrNull(pickValue([byStatus], ['open', 'open_count'])),
    officialSourceCount: numberOrNull(pickValue(sources, [
      'official_source_count', 'official_sources_count', 'official_sources', 'sources_count', 'verified_sources_count',
    ])) ?? numberOrNull(pickValue([summaryObject], ['official_sources'])),
    summary: summaryText,
    // Complete summary object from the API, kept as returned (including
    // total, providers, official_sources, by_eligibility and by_status).
    summaryData: summaryObject ? { ...summaryObject } : null,
  };
}

export function normalizeScholarship(raw, context = {}) {
  if (!isObject(raw)) return null;
  const name = asText(pickValue([raw], ['scholarship_name', 'name', 'title', 'scholarshipName']));
  if (!name) return null;

  const countryObject = isObject(raw.country) ? raw.country : null;
  const recordId = asText(pickValue([raw], ['record_id', 'recordId', 'id'])) || null;
  const countrySlug = (
    asText(pickValue([raw], ['country_slug', 'countrySlug']))
    || asText(countryObject?.slug)
    || context.countrySlug
    || ''
  ).toLowerCase();
  const countryName = asText(pickValue([raw], ['country_name', 'countryName']))
    || asText(countryObject?.name)
    || asText(raw.country)
    || context.countryName
    || '';

  const deadlineRaw = asText(pickValue([raw], ['application_deadline', 'applicationDeadline', 'deadline', 'deadline_date']));
  const awardRaw = pickValue([raw], ['award_value', 'awardValue', 'award_amount', 'awardAmount', 'amount']);
  const currency = asText(pickValue([raw], ['currency', 'award_currency']))?.toUpperCase() || null;
  const awardValue = asJoinedText(awardRaw);
  const awardAmount = numberOrNull(awardRaw);
  const supportingSources = normalizeSupportingSources(raw);
  const officialSourceCount = numberOrNull(pickValue(countSources(raw), [
    'official_source_count', 'official_sources_count', 'sources_count', 'source_count',
  ]));

  return {
    recordId,
    countrySlug,
    countryName,
    scholarshipName: name,
    provider: asText(pickValue([raw], ['provider', 'organization', 'provider_name', 'organization_name'])),
    awardValue,
    awardAmount,
    currency,
    fundingDuration: asJoinedText(pickValue([raw], ['funding_duration', 'fundingDuration', 'duration'])),
    fundingCoverage: asJoinedText(pickValue([raw], ['funding_coverage', 'fundingCoverage', 'coverage', 'funding_details'])),
    applicationDeadline: deadlineRaw,
    applicationDeadlineIso: isoDateOnly(deadlineRaw),
    applicationStatus: asText(pickValue([raw], ['application_status', 'applicationStatus', 'status'])),
    studyLevels: asTokenList(pickValue([raw], ['study_levels', 'studyLevels', 'study_level', 'levels'])),
    studyFields: asTokenList(pickValue([raw], ['study_fields', 'studyFields', 'study_field', 'fields_of_study', 'fields'])),
    eligibleNationalities: asTokenList(pickValue([raw], [
      'eligible_nationalities', 'eligibleNationalities', 'nationalities', 'eligibility_nationalities',
    ])),
    indiaEligibility: asText(pickValue([raw], [
      'india_eligibility', 'indiaEligibility', 'indian_eligibility', 'eligibility_for_india',
    ])),
    eligibilityRequirements: asStringList(pickValue([raw], [
      'eligibility_requirements', 'eligibilityRequirements', 'requirements', 'eligibility_criteria', 'eligibility',
    ])),
    eligibilityBasis: asText(pickValue([raw], ['eligibility_basis', 'eligibilityBasis', 'basis'])),
    officialApplicationUrl: safeHttpUrl(pickValue([raw], [
      'official_application_url', 'officialApplicationUrl', 'application_url', 'applicationUrl', 'apply_url', 'url',
    ])),
    supportingSources,
    officialSourceCount: officialSourceCount ?? (supportingSources.length > 0 ? supportingSources.length : null),
    evidenceText: asText(pickValue([raw], ['evidence_text', 'evidenceText'])),
    notes: asText(pickValue([raw], ['notes', 'note'])),
    sourceType: asText(pickValue([raw], ['source_type', 'sourceType'])),
  };
}

export function normalizeCountryDetail(raw, slug) {
  const safeSlug = String(slug || '').trim().toLowerCase();
  if (!isObject(raw)) {
    throw new ScholarshipEngineError('The Scholarship Engine returned an invalid country response.', {
      status: 502,
      code: 'engine_invalid_response',
    });
  }

  const payload = isObject(raw.data) && (Array.isArray(raw.data.scholarships) || isObject(raw.data.country))
    ? raw.data
    : raw;
  const countryObject = isObject(payload.country) ? payload.country : {};
  const merged = { ...payload, ...countryObject };
  if (!asText(merged.slug)) merged.slug = safeSlug;
  if (!asText(merged.name) && asText(payload.name)) merged.name = payload.name;

  const country = normalizeCountry(merged);
  if (!country) {
    throw new ScholarshipEngineError('The Scholarship Engine returned an invalid country response.', {
      status: 502,
      code: 'engine_invalid_response',
    });
  }

  const rawList = Array.isArray(payload.scholarships)
    ? payload.scholarships
    : Array.isArray(payload.records)
      ? payload.records
      : Array.isArray(payload.data)
        ? payload.data
        : [];
  const scholarships = rawList
    .map((item) => normalizeScholarship(item, { countrySlug: country.slug, countryName: country.name }))
    .filter(Boolean);

  const verifiedCount = country.verifiedEligibilityCount
    ?? scholarships.filter((item) => String(item.indiaEligibility || '').trim().toLowerCase() === 'verified').length;
  const openCount = country.openScholarshipsCount
    ?? scholarships.filter((item) => String(item.applicationStatus || '').trim().toLowerCase() === 'open').length;

  return {
    ...country,
    totalScholarships: country.totalScholarships ?? scholarships.length,
    verifiedEligibilityCount: verifiedCount,
    openScholarshipsCount: openCount,
    sourceCountry: asText(pickValue([merged, payload], ['source_country', 'sourceCountry'])),
    eligibilityRule: asText(pickValue([merged, payload], ['eligibility_rule', 'eligibilityRule'])),
    generatedAt: asText(pickValue([merged, payload], ['generated_at', 'generatedAt'])),
    scholarships,
  };
}

export function normalizeAdminSummary(raw) {
  const payload = isObject(raw) ? raw : {};
  const sources = [payload, payload.data, payload.summary, payload.stats, payload.counts].filter(isObject);
  const countries = Array.isArray(payload.countries)
    ? payload.countries
    : Array.isArray(payload.data?.countries)
      ? payload.data.countries
      : null;
  const reports = Array.isArray(payload.reports)
    ? payload.reports
    : Array.isArray(payload.data?.reports)
      ? payload.data.reports
      : null;
  const rawPerCountry = Array.isArray(payload.per_country)
    ? payload.per_country
    : Array.isArray(payload.data?.per_country)
      ? payload.data.per_country
      : Array.isArray(payload.perCountry)
        ? payload.perCountry
        : Array.isArray(payload.data?.perCountry)
          ? payload.data.perCountry
          : null;
  const perCountry = rawPerCountry
    ? rawPerCountry
      .filter(isObject)
      .map((item) => {
        const slug = asText(pickValue([item], ['slug', 'country_slug', 'countrySlug']));
        return {
          slug: slug ? slug.toLowerCase() : null,
          name: asText(pickValue([item], ['name', 'country_name', 'countryName'])) || slug,
          total: numberOrNull(pickValue([item], ['total', 'total_scholarships', 'totalScholarships'])),
        };
      })
      .filter((item) => item.slug)
    : null;

  const totalCountries = numberOrNull(pickValue(sources, [
    'total_countries', 'totalCountries', 'countries_total', 'countries_count', 'countries',
  ])) ?? (countries ? countries.length : perCountry ? perCountry.length : null);
  const countriesWithScholarships = numberOrNull(pickValue(sources, [
    'countries_with_scholarships', 'countriesWithScholarships', 'countries_with_data',
    'countries_with_scholarship_data', 'active_countries', 'with_data', 'withData',
  ])) ?? (countries
    ? countries.filter((country) => {
      const total = normalizeCountry(country)?.totalScholarships;
      return typeof total === 'number' && total > 0;
    }).length
    : null);
  const totalScholarships = numberOrNull(pickValue(sources, [
    'total_scholarships', 'totalScholarships', 'scholarships_total', 'scholarships_count', 'scholarships',
  ])) ?? (countries
    ? countries.reduce((sum, country) => sum + (normalizeCountry(country)?.totalScholarships || 0), 0)
    : perCountry
      ? perCountry.reduce((sum, country) => sum + (country.total || 0), 0)
      : null);
  const totalReports = numberOrNull(pickValue(sources, [
    'total_reports', 'totalReports', 'reports_total', 'reports_count', 'reports',
  ])) ?? (reports ? reports.length : null);

  return { totalCountries, countriesWithScholarships, totalScholarships, totalReports, perCountry };
}

export function normalizeReport(raw) {
  const report = isObject(raw) ? raw : {};
  const scholarshipObject = isObject(report.scholarship) ? report.scholarship : null;
  const countryObject = isObject(report.country) ? report.country : null;
  const recordId = asText(report.record_id ?? report.recordId) || null;
  const countrySlugRaw = asText(report.country_slug ?? report.countrySlug ?? countryObject?.slug);

  const scholarship = scholarshipObject
    ? {
      recordId: asText(scholarshipObject.record_id ?? scholarshipObject.recordId ?? scholarshipObject.id) || recordId,
      name: asText(scholarshipObject.scholarship_name ?? scholarshipObject.name ?? scholarshipObject.title),
      provider: asText(scholarshipObject.provider),
      applicationDeadline: asText(scholarshipObject.application_deadline ?? scholarshipObject.deadline),
      applicationStatus: asText(scholarshipObject.application_status ?? scholarshipObject.status),
    }
    : null;
  const country = countryObject
    ? {
      slug: asText(countryObject.slug) || countrySlugRaw,
      name: asText(countryObject.name),
      code: asText(countryObject.code),
    }
    : null;

  return {
    id: asText(report.id ?? report.report_id ?? report._id) || null,
    recordId,
    countrySlug: countrySlugRaw ? countrySlugRaw.toLowerCase() : null,
    reason: asText(report.reason ?? report.message) || '',
    status: asText(report.status) || null,
    createdAt: asText(report.created_at ?? report.createdAt) || null,
    countryName: asText(report.country_name ?? report.countryName ?? country?.name)
      || asText(typeof report.country === 'string' ? report.country : null),
    scholarshipName: asText(report.scholarship_name ?? report.scholarshipName ?? scholarship?.name),
    provider: asText(report.provider ?? scholarship?.provider),
    scholarship,
    country,
  };
}

function normalizeReportsList(raw) {
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.reports)
      ? raw.reports
      : Array.isArray(raw?.data)
        ? raw.data
        : Array.isArray(raw?.data?.reports)
          ? raw.data.reports
          : [];
  return list.map(normalizeReport);
}

// ---------------------------------------------------------------------------
// Public service functions
// ---------------------------------------------------------------------------
export async function getScholarshipCountries() {
  const raw = await cachedEngineGet('/api/countries');
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.countries)
      ? raw.countries
      : Array.isArray(raw?.data?.countries)
        ? raw.data.countries
        : Array.isArray(raw?.data)
          ? raw.data
          : [];
  return list
    .map((item) => normalizeCountry(item))
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getScholarshipCountry(slug) {
  const clean = String(slug || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,80}$/.test(clean)) {
    throw new ScholarshipEngineError('Enter a valid country code.', { status: 400, code: 'invalid_country' });
  }
  const raw = await cachedEngineGet(`/api/countries/${encodeURIComponent(clean)}`);
  const detail = normalizeCountryDetail(raw, clean);
  if (!detail.slug) detail.slug = clean;
  return detail;
}

export async function submitScholarshipReport({ recordId, countrySlug, reason }) {
  const raw = await engineRequest('/api/reports', {
    method: 'POST',
    body: {
      record_id: recordId,
      country_slug: countrySlug,
      reason,
    },
  });
  const source = isObject(raw?.report) ? raw.report : raw;
  return normalizeReport({
    record_id: recordId,
    country_slug: countrySlug,
    reason,
    ...(isObject(source) ? source : {}),
  });
}

/** True only when the configured engine account is an admin account. */
export async function verifyEngineAdmin() {
  const config = readConfig();
  if (!config.configured) {
    throw new ScholarshipEngineError('Scholarship Engine is not configured on the Ask Juno server.', {
      status: 503,
      code: 'engine_not_configured',
    });
  }
  const state = await getAuth(config);
  return state.isAdmin === true;
}

/** Ask Juno gate: allowlisted email, or role "admin" when no allowlist is set. */
export function isAskJunoScholarshipAdmin(user) {
  if (!user) return false;
  const allowlist = String(process.env.SCHOLARSHIP_ADMIN_EMAILS || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  if (allowlist.length > 0) {
    return allowlist.includes(String(user.email || '').trim().toLowerCase());
  }
  return user.role === 'admin';
}

export async function getScholarshipAdminSummary() {
  const raw = await engineRequest('/api/admin/summary');
  return normalizeAdminSummary(raw);
}

export async function getScholarshipReports() {
  const raw = await engineRequest('/api/reports');
  return normalizeReportsList(raw);
}

export async function deleteScholarshipReport(id) {
  const clean = String(id || '').trim();
  if (!clean) {
    throw new ScholarshipEngineError('Report id is required.', { status: 400, code: 'invalid_report' });
  }
  const raw = await engineRequest(`/api/reports/${encodeURIComponent(clean)}`, { method: 'DELETE' });
  return raw;
}
