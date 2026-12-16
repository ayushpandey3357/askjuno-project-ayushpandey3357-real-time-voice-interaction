import type { StudentProfile } from '../types';
import { JOURNEY_PROGRESS_STEPS, getCompletedJourneySteps, getNextJourneyStep } from './journey.ts';

export const JOURNEY_STEP_LIMIT = JOURNEY_PROGRESS_STEPS.length;

/**
 * Dashboard and sidebar progress, derived from the current profile instead of
 * a possibly stale saved progress row. Extra chat-only steps (specialisation,
 * services, accommodation, career interest) never push the count past the 11
 * steps shown in the journey list.
 */
export function getJourneyProgressSummary(profile: StudentProfile, hasRecommendations = false) {
  const completedSet = new Set<string>(getCompletedJourneySteps(profile));
  if (hasRecommendations) completedSet.add('colleges');
  const steps = JOURNEY_PROGRESS_STEPS.map((step) => ({
    ...step,
    done: completedSet.has(step.key),
  }));
  const completedKeys = steps.filter((step) => step.done).map((step) => step.key);
  const totalSteps = steps.length;
  return {
    steps,
    completedKeys,
    completedCount: completedKeys.length,
    totalSteps,
    percent: Math.min(100, Math.round((completedKeys.length / totalSteps) * 100)),
    currentStep: getNextJourneyStep(profile),
  };
}
