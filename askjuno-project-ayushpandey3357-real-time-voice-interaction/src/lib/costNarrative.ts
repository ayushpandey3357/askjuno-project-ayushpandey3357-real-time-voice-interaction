// ============================================================================
// ASK JUNO — optional AI wording for the budget read
// ============================================================================
//
// The rupee figures always come from src/lib/destinationCost.ts. This helper
// only asks the server to phrase the short "what your budget means" sentence
// for the current destination. It returns null on any problem (no key, server
// offline, slow model), and the card keeps its deterministic wording.
// ============================================================================

import {
  DESTINATION_COSTS,
  ABROAD_COST_FALLBACK,
  countryKeyFromLocation,
  costCeilingForProfile,
  costFloorForProfile,
} from './destinationCost';
import { API_BASE } from './apiBase';
import type { StudentProfile } from '../types';

const TIMEOUT_MS = 2500;

export async function fetchBudgetNarrative(
  profile: StudentProfile,
  budgetINR: number,
): Promise<string | null> {
  if (!budgetINR || budgetINR <= 0) return null;

  const countryKey = countryKeyFromLocation(profile.location);
  const cost = countryKey ? DESTINATION_COSTS[countryKey] : ABROAD_COST_FALLBACK;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}/ai/budget-advice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        destination: profile.destination,
        country: cost.name,
        level: profile.level,
        course: profile.course,
        budgetINR,
        floorINR: costFloorForProfile(cost),
        ceilingINR: costCeilingForProfile(cost),
        tuitionLakh: cost.tuitionLakh,
        livingLakh: cost.livingLakh,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { available?: boolean; text?: string };
    if (!data?.available || typeof data.text !== 'string') return null;
    const text = data.text.trim();
    return text.length > 20 ? text : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
