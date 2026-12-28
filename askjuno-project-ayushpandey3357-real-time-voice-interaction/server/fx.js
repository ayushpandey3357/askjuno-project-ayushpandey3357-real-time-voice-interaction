// ============================================================================
// ASK JUNO — live exchange rates (INR base)
// ============================================================================
// Source: open.er-api.com (ExchangeRate-API open endpoint). No hardcoded rates:
// if the upstream API is unavailable the caller shows "Information currently
// unavailable." and never invents a conversion.
// ============================================================================

const FX_URL = process.env.FX_RATES_URL || 'https://open.er-api.com/v6/latest/INR';
const FX_TTL_MS = Number(process.env.FX_CACHE_TTL_MS) > 0 ? Number(process.env.FX_CACHE_TTL_MS) : 6 * 60 * 60 * 1000;
const FX_TIMEOUT_MS = 8000;
const FX_UNAVAILABLE = 'Information currently unavailable.';

let fxCache = null; // { expiresAt, value }
let fxPromise = null;

function unavailable(error) {
  return {
    available: false,
    base: 'INR',
    // INR per one unit of each foreign currency. Empty when unavailable.
    rates: {},
    source: 'open.er-api.com',
    provider: null,
    updatedAt: null,
    error: error || FX_UNAVAILABLE,
  };
}

/**
 * Validate and normalise an open.er-api.com INR response into INR-per-currency
 * rates. Exported for tests.
 */
export function normaliseFxResponse(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('FX response is not an object');
  }
  if (payload.result !== 'success') {
    throw new Error('FX provider reported an unsuccessful result');
  }
  if (String(payload.base_code || '').toUpperCase() !== 'INR') {
    throw new Error('FX provider did not return INR as the base currency');
  }
  if (!payload.rates || typeof payload.rates !== 'object') {
    throw new Error('FX response has no rates');
  }
  const rates = { INR: 1 };
  for (const [rawCode, rawRate] of Object.entries(payload.rates)) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) continue;
    const foreignUnitsPerINR = Number(rawRate);
    if (!Number.isFinite(foreignUnitsPerINR) || foreignUnitsPerINR <= 0) continue;
    // open.er-api.com returns foreign units per 1 INR. Store INR per unit.
    const inrPerUnit = 1 / foreignUnitsPerINR;
    if (Number.isFinite(inrPerUnit) && inrPerUnit > 0) rates[code] = inrPerUnit;
  }
  if (Object.keys(rates).length <= 1) {
    throw new Error('FX response has no valid rates');
  }
  return {
    available: true,
    base: 'INR',
    rates,
    source: 'open.er-api.com',
    provider: typeof payload.provider === 'string' ? payload.provider : null,
    updatedAt: typeof payload.time_last_update_utc === 'string' ? payload.time_last_update_utc : null,
    error: null,
  };
}

async function requestFx() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FX_TIMEOUT_MS);
  try {
    const res = await fetch(FX_URL, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`FX provider returned HTTP ${res.status}`);
    const payload = await res.json();
    return normaliseFxResponse(payload);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchFxRates({ force = false } = {}) {
  if (!force && fxCache && Date.now() < fxCache.expiresAt) return fxCache.value;
  if (!force && fxPromise) return fxPromise;

  fxPromise = (async () => {
    try {
      const value = await requestFx();
      fxCache = { expiresAt: Date.now() + FX_TTL_MS, value };
      return value;
    } catch (error) {
      console.warn('[fx] exchange rates unavailable:', error?.message || error);
      // Keep a short negative cache so a dead upstream does not slow every call.
      const value = unavailable(FX_UNAVAILABLE);
      fxCache = { expiresAt: Date.now() + 60 * 1000, value };
      return value;
    } finally {
      fxPromise = null;
    }
  })();

  return fxPromise;
}

export function resetFxStateForTests() {
  fxCache = null;
  fxPromise = null;
}
