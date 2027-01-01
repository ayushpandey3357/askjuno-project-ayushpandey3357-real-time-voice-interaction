// ============================================================================
// ASK JUNO — "Your plan so far" section progress
// ============================================================================
// The plan card groups the existing summary into seven sections and reports how
// many of them hold an answer. It reads the same plan, answers and summary the
// counselling flow already produces: no separate tracker, no new questions and
// no stored copy of progress.
// ============================================================================

import type { CounsellingStep } from './counsellingFlow.ts';
import type { StudentProfile } from '../types.ts';

/** The seven sections, in the order the plan card lists them. */
export const PLAN_SECTION_TITLES = [
  'About you',
  'Study plans',
  'Academics',
  'English proficiency',
  'Budget and funding',
  'Priorities',
  'How matching works',
] as const;

export type PlanSectionTitle = (typeof PLAN_SECTION_TITLES)[number];

/** The informational section: it explains matching and asks nothing. */
export const HOW_MATCHING_WORKS_TITLE: PlanSectionTitle = 'How matching works';

export interface PlanSectionState {
  answered: boolean;
  /** Answered questions inside the section, from the live plan. */
  answeredCount: number;
  /** Questions the current plan asks for this section. */
  questionCount: number;
}

export interface PlanSectionProgress {
  answered: number;
  total: number;
  sections: Record<PlanSectionTitle, PlanSectionState>;
}

/** Which steps belong to each answered section, derived from the plan itself. */
function stepsFor(title: PlanSectionTitle, steps: CounsellingStep[]): CounsellingStep[] {
  switch (title) {
    case 'About you':
      return steps.filter((step) => step.phase === 'about');
    case 'Study plans':
      return steps.filter((step) => step.phase === 'destination' || step.phase === 'study');
    case 'Academics':
      return steps.filter((step) => step.phase === 'academic');
    case 'English proficiency':
      // The summary files onboarding "details" questions here (tests, boards).
      return steps.filter((step) => step.phase === 'details' && Boolean(step.onboardingId));
    case 'Budget and funding':
      return steps.filter((step) => step.phase === 'funding');
    case 'Priorities':
      return steps.filter((step) => step.id === 'flow:priorities');
    case 'How matching works':
      return [];
  }
}

/**
 * Counts the seven sections that hold a genuine answer.
 *
 * A section counts when at least one of its questions is answered — opening it
 * never counts, and a section that collects nothing in the current journey
 * (English proficiency and Priorities in the shorter Stage 1 plan, plus the
 * explanatory "How matching works") never counts, however far the plan gets.
 * The denominator stays at the seven sections the card lists, so the header is
 * always an honest count of filled-in sections.
 */
export function planSectionProgress(
  steps: CounsellingStep[],
  profile: StudentProfile,
): PlanSectionProgress {
  const sections = {} as Record<PlanSectionTitle, PlanSectionState>;
  let answered = 0;

  for (const title of PLAN_SECTION_TITLES) {
    const sectionSteps = stepsFor(title, steps);
    const answeredCount = sectionSteps.filter((step) => step.isAnswered(profile)).length;
    const sectionAnswered = answeredCount > 0;
    sections[title] = { answered: sectionAnswered, answeredCount, questionCount: sectionSteps.length };
    if (sectionAnswered) answered += 1;
  }

  return { answered, total: PLAN_SECTION_TITLES.length, sections };
}
