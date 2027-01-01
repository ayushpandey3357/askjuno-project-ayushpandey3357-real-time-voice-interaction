// ============================================================================
// ASK JUNO — journey timeline (presentation only)
// ============================================================================
// The right-hand progress panel groups the *existing* question plan into the
// sections a student recognises, so it can show which section they are in, what
// is finished and what is still ahead. It reads the plan, the answers and the
// current step that the counselling flow already produces: it adds no questions,
// no ordering and no progress maths of its own.
// ============================================================================

import type { CounsellingPhase, CounsellingStep } from './counsellingFlow.ts';
import type { CounsellingJourneyVariant } from './stageOneFlow.ts';
import type { StudentProfile } from '../types.ts';

export type JourneySectionState = 'complete' | 'current' | 'upcoming';

export interface JourneySection {
  label: string;
  state: JourneySectionState;
  /** Answered questions inside this section, from the live plan. */
  answered: number;
  /** Questions this section holds for the current plan. */
  total: number;
}

interface SectionSpec {
  label: string;
  /** Plan phases that belong to the section. Every phase maps to one section. */
  phases: CounsellingPhase[];
  /** The match report is the results, not a question. */
  report?: boolean;
}

const SECTIONS: Record<CounsellingJourneyVariant, SectionSpec[]> = {
  discover: [
    { label: 'Your details', phases: ['about'] },
    { label: 'Study plans', phases: ['destination', 'study'] },
    { label: 'Academics & marks', phases: ['academic'] },
    // The funding phase plus the wrap-up "details" questions (preferred intake,
    // scholarship need) that the plan asks right after the budget.
    { label: 'Budget & funding', phases: ['funding', 'details'] },
    { label: 'Match report', phases: [], report: true },
  ],
  full: [
    { label: 'Study information', phases: ['about'] },
    { label: 'Study preferences', phases: ['destination', 'study'] },
    { label: 'Further details', phases: ['academic', 'funding', 'details'] },
    { label: 'Recommendations', phases: [], report: true },
  ],
};

export function journeySectionLabels(variant: CounsellingJourneyVariant): string[] {
  return SECTIONS[variant].map((section) => section.label);
}

/**
 * Groups the live plan into timeline sections and marks each one.
 *
 * The question plan is sequential, so the section that holds the current step
 * is "current", everything before it is "complete" and everything after it is
 * "upcoming". Once there is no next question — `activeStepId === null` — every
 * section, including the match report, is complete.
 */
export function journeyTimeline(
  steps: CounsellingStep[],
  profile: StudentProfile,
  options: { variant: CounsellingJourneyVariant; activeStepId: string | null },
): JourneySection[] {
  const specs = SECTIONS[options.variant];
  const activeStep = options.activeStepId
    ? steps.find((step) => step.id === options.activeStepId) ?? null
    : null;
  const activeIndex = activeStep
    ? Math.max(0, specs.findIndex((spec) => spec.phases.includes(activeStep.phase)))
    : null;
  const complete = activeIndex === null;

  return specs.map((spec, index) => {
    const sectionSteps = spec.phases.length
      ? steps.filter((step) => spec.phases.includes(step.phase))
      : [];
    return {
      label: spec.label,
      state: complete || index < activeIndex
        ? 'complete'
        : index === activeIndex
          ? 'current'
          : 'upcoming',
      answered: sectionSteps.filter((step) => step.isAnswered(profile)).length,
      total: sectionSteps.length,
    };
  });
}
