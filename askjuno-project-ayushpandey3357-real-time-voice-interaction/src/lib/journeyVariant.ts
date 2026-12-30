// ============================================================================
// ASK JUNO — counselling journey flags
// ============================================================================
// The Stage 1 (Discover) journey is a new, shorter question plan in front of
// the same matching, scholarship and profile machinery as the existing full
// counselling plan. It is shipped behind a build-time flag so either journey
// can be served without touching code:
//
//   VITE_STAGE_ONE_JOURNEY=off   → only the existing full plan, no switch
//   unset (default)              → Stage 1 first, with a switch to the full plan
//
// A second flag gates the three-stage product UI (journey overview, Stage 2
// Evaluate and Stage 3 Plan, the ₹9 / ₹1,999 / ₹2,999 proposals and every
// "pending integration" control):
//
//   VITE_THREE_STAGE_JOURNEY=off → counselling stays exactly as it was
//   unset (default)              → journey overview + Stage 2 + Stage 3 are shown
//
// The choice a student makes with the in-app switch is remembered locally, so
// a guest and a signed-in account both resume in the journey they last used.
// Nothing here is an entitlement: it only decides which questions are asked.
// ============================================================================

import type { CounsellingJourneyVariant } from './stageOneFlow.ts';

export const JOURNEY_PREFERENCE_KEY = 'juno:counselling-journey';

const DISABLED_VALUES = new Set(['0', 'false', 'off', 'no', 'disabled']);

function flagValue(name: string): string {
  try {
    const env = (import.meta as { env?: Record<string, unknown> }).env;
    return String(env?.[name] ?? '').trim().toLowerCase();
  } catch {
    return '';
  }
}

function enabled(name: string): boolean {
  const value = flagValue(name);
  if (!value) return true;
  return !DISABLED_VALUES.has(value);
}

/** True when the Stage 1 journey (and its switch) is available in this build. */
export function stageOneJourneyEnabled(): boolean {
  return enabled('VITE_STAGE_ONE_JOURNEY');
}

/**
 * True when the three-stage product UI is shown: journey overview, Stage 2
 * (Evaluate), Stage 3 (Plan) and the proposed price presentation. Turning it
 * off leaves the counselling experience exactly as it was before this work.
 */
export function threeStageJourneyEnabled(): boolean {
  return enabled('VITE_THREE_STAGE_JOURNEY');
}

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The journey the student last picked, or null when they have not picked one. */
export function readJourneyVariant(): CounsellingJourneyVariant | null {
  try {
    const raw = storage()?.getItem(JOURNEY_PREFERENCE_KEY);
    return raw === 'discover' || raw === 'full' ? raw : null;
  } catch {
    return null;
  }
}

export function writeJourneyVariant(variant: CounsellingJourneyVariant): void {
  try {
    storage()?.setItem(JOURNEY_PREFERENCE_KEY, variant);
  } catch {
    /* A blocked storage write only loses the preference, never an answer. */
  }
}

/**
 * The journey to open with: the flag decides availability, the stored choice
 * decides which plan loads, and Stage 1 is the default when nothing is stored.
 */
export function resolveJourneyVariant(): CounsellingJourneyVariant {
  if (!stageOneJourneyEnabled()) return 'full';
  return readJourneyVariant() ?? 'discover';
}
