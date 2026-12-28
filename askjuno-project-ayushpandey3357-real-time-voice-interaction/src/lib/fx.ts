// ============================================================================
// ASK JUNO — live FX client cache
// ============================================================================
// Exchange rates come from the server route /api/fx/rates (open.er-api.com).
// There is no hardcoded fallback table: if rates are unavailable, conversion
// returns null and the UI shows "Information currently unavailable."
// ============================================================================

import type { FxRatesResponse } from '../types.ts';
import { api } from './api.ts';

export const FX_UNAVAILABLE = 'Information currently unavailable.';

let cached: FxRatesResponse | null = null;
let inflight: Promise<FxRatesResponse | null> | null = null;

export function getLiveFxRates(): Record<string, number> | null {
  if (!cached?.available || !cached.rates) return null;
  return cached.rates;
}

export function getLiveFxMeta(): Pick<FxRatesResponse, 'source' | 'updatedAt' | 'available'> | null {
  if (!cached) return null;
  return { source: cached.source, updatedAt: cached.updatedAt, available: cached.available };
}

export function setLiveFxRates(fx: FxRatesResponse | null | undefined): void {
  if (fx && typeof fx === 'object' && fx.available && fx.rates && Object.keys(fx.rates).length > 0) {
    cached = fx;
  }
}

export function clearLiveFxRates(): void {
  cached = null;
}

/** Convert an amount in `currency` to INR. Returns null when no live rate exists. */
export function convertToINR(
  amount: number,
  currency: string | null | undefined,
  rates?: Record<string, number> | null,
): number | null {
  if (!Number.isFinite(amount) || amount < 0) return null;
  const code = String(currency || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return null;
  if (code === 'INR') return amount;
  const table = rates || getLiveFxRates();
  const rate = table?.[code];
  if (!Number.isFinite(rate) || (rate as number) <= 0) return null;
  return amount * (rate as number);
}

export async function loadLiveFxRates(): Promise<FxRatesResponse | null> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await api.fx.rates();
      if (res && typeof res === 'object' && res.available && res.rates) {
        setLiveFxRates(res);
        return res;
      }
      return null;
    } catch {
      return null;
    }
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}
