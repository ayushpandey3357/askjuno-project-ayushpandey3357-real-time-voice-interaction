// ============================================================================
// ASK JUNO — Stage 1 (Discover) question plan
// ============================================================================
// The three-stage paid journey starts with a short discovery conversation:
// who the student is, where and what they want to study, the academics that
// drive eligibility, and the budget/funding picture. That is enough to produce
// an indicative match report from the live provider APIs.
//
// This module does NOT introduce a second counselling system. Every question is
// the same step object the full counselling plan uses (same validation, same
// StudentProfile mapping, same results components). It only composes a shorter,
// ordered plan from `counsellingStepFactories`, and rewords three prompts.
//
// Deliberately left out of Stage 1 (they stay in the full plan):
//   · work experience         · English/entrance test details
//   · accommodation           · priorities (multi-select)
//   · tuition-budget split    · document uploads
// Those answers are neither asked nor invented: a Stage 1 profile simply has
// them unset, and every downstream surface already treats "unset" as unknown.
// ============================================================================

import {
  buildCounsellingPlan,
  counsellingStepFactories,
  type CounsellingContext,
  type CounsellingPlanBuilder,
  type CounsellingStep,
} from './counsellingFlow.ts';
import {
  getActiveQuestions,
  rebuildOnboardingProfile,
  UNKNOWN_REQUIREMENTS,
  type OnboardingQuestion,
} from './onboardingEngine.ts';
import { changeQuestionnaireLevel } from './questionnaire.ts';
import type { StudentProfile } from '../types.ts';

/** Which counselling journey the student is in. `full` is today's plan. */
export type CounsellingJourneyVariant = 'discover' | 'full';

/**
 * Academic questions the discovery journey is allowed to ask. This is an
 * allow-list on purpose: a new question added to the onboarding engine must be
 * opted in here, so Stage 1 can never silently grow into the full journey.
 */
export const DISCOVERY_ACADEMIC_QUESTION_IDS = [
  // Current / highest qualification
  'currentQualification',
  'currentQualificationOther',
  'highestQualification',
  'qualificationBoardInstitution',
  'qualificationPercentage',
  // Class 12 (UG entry)
  'class12Board',
  'class12Percentage',
  'class12Subjects',
  // Diploma as the current qualification
  'diplomaInstitution',
  'diplomaSpecialisation',
  'diplomaPercentage',
  // Bachelor's details (PG entry)
  'bachelorDegree',
  'bachelorField',
  'bachelorUniversity',
  'bachelorPercentage',
  // Master's details (PhD entry)
  'masterDegree',
  'masterField',
  'masterUniversity',
  'masterPercentage',
  // Subjects studied
  'relevantSubjects',
] as const;

const DISCOVERY_ACADEMIC_IDS = new Set<string>(DISCOVERY_ACADEMIC_QUESTION_IDS);

/**
 * Marks/CGPA questions in the discovery journey. They accept "result awaited"
 * by being skippable — the academic engine has no separate value for a pending
 * result, so the skip sentinel is stored and the transcript shows the label
 * below instead of "Skip for now".
 */
const MARKS_QUESTION_IDS = new Set([
  'class12Percentage',
  'qualificationPercentage',
  'diplomaPercentage',
  'bachelorPercentage',
  'masterPercentage',
]);

const RESULT_AWAITED_LABEL = 'Result awaited';

/**
 * The onboarding engine stores this exact string for a skipped optional answer
 * (its private SKIP constant) and `rebuildOnboardingProfile` treats it as
 * "no value". A pending result is the same fact, so it is stored the same way
 * instead of inventing a score.
 */
const ENGINE_SKIP_VALUE = 'Skip for now';

/** Does this text mean "my result is not declared yet"? */
function isPendingResultText(value: string): boolean {
  if (!value) return false;
  if (/\d/.test(value)) return false;
  return /await|pending|not\s*(yet\s*)?declared|result|to\s*be\s*announced/i.test(value);
}

/**
 * Programme level, with the playbook's "Other" choice. "Other" already exists
 * as a ProgrammeLevel and already resolves to the engine's generic academic
 * track, so this only adds the option to the chip list.
 */
function discoveryLevelStep(ctx: CounsellingContext): CounsellingStep {
  const base = counsellingStepFactories.level(ctx);
  const options = [...(base.options ?? [])];
  if (!options.some((option) => option.value === 'Other')) {
    options.push({ label: 'Other / not sure yet', value: 'Other' });
  }
  return {
    ...base,
    helper:
      'Academic questions change with this choice. Pick Other if none of these fit — you can refine it later.',
    options,
    apply: (profile, input, applyCtx) => {
      if (String(input.value ?? '').trim() === 'Other') {
        const requirements = applyCtx?.requirements ?? ctx.requirements ?? UNKNOWN_REQUIREMENTS;
        return {
          ok: true,
          profile: changeQuestionnaireLevel(profile, 'Other', requirements),
        };
      }
      return base.apply(profile, input, applyCtx ?? ctx);
    },
  };
}

/**
 * Wrap one academic question for the discovery journey: mark questions become
 * skippable as "result awaited", everything else is unchanged.
 */
function discoveryAcademicStep(question: OnboardingQuestion): CounsellingStep {
  const base = counsellingStepFactories.onboarding(question);
  if (!MARKS_QUESTION_IDS.has(question.id)) return base;
  return {
    ...base,
    optional: true,
    skipLabel: RESULT_AWAITED_LABEL,
    helper: [base.helper, 'Choose “Result awaited” if the score is not declared yet.']
      .filter(Boolean)
      .join(' '),
    answerText: (profile) => {
      const stored = String(profile.onboardingAnswers?.[question.id] ?? '').trim();
      // A stored value without a digit is the skip sentinel, i.e. no score yet.
      if (stored && !/\d/.test(stored)) return RESULT_AWAITED_LABEL;
      return base.answerText(profile);
    },
    apply: (profile, input, ctx) => {
      const raw = String(input.value ?? '').trim();
      if (!input.skipped && !isPendingResultText(raw)) return base.apply(profile, input, ctx);
      // A pending result is stored with the engine's own skip value: the score
      // stays unknown (never estimated) and the question counts as answered.
      const answers = { ...(profile.onboardingAnswers || {}), [question.id]: ENGINE_SKIP_VALUE };
      return {
        ok: true,
        profile: rebuildOnboardingProfile(
          { ...profile, onboardingAnswers: answers },
          ctx?.requirements ?? UNKNOWN_REQUIREMENTS,
        ),
      };
    },
  };
}

/** Overall budget: the full plan asks it after a per-year tuition estimate. */
function discoveryBudgetStep(profile: StudentProfile): CounsellingStep {
  const base = counsellingStepFactories.totalBudget(profile);
  return {
    ...base,
    question: 'What is your approximate total budget for the whole programme?',
    helper:
      'Optional — enter the total across all years in the currency you choose, or choose Not sure and we will leave it open.',
    skipLabel: 'Not sure',
  };
}

/** Financial assistance: same Yes/No answer and the same Scholarship Engine flag. */
function discoveryAssistanceStep(): CounsellingStep {
  const base = counsellingStepFactories.scholarship();
  return {
    ...base,
    question: 'Will you need financial assistance for this plan?',
    helper:
      'This decides whether live Scholarship Engine awards are ranked alongside your university matches.',
    options: [
      { label: 'Yes, I need financial assistance', value: 'Yes' },
      { label: 'No, I can fund it myself', value: 'No' },
    ],
  };
}

/**
 * The Stage 1 discovery plan. Conditional questions keep working: countries
 * only appear for an abroad pathway, academic questions only after a level is
 * chosen, and the academic block follows the engine's own conditional rules.
 */
export function buildDiscoveryPlan(
  profile: StudentProfile,
  ctx: CounsellingContext,
): CounsellingStep[] {
  const requirements = ctx.requirements ?? UNKNOWN_REQUIREMENTS;
  const steps: CounsellingStep[] = [
    ...counsellingStepFactories.about(ctx),
    counsellingStepFactories.destination(),
    discoveryLevelStep(ctx),
    counsellingStepFactories.course(profile),
  ];

  // Preferred countries: asked only when the student is looking abroad, and it
  // always offers "Open to suggestions", so no country is ever forced.
  if (profile.destination === 'Abroad' || profile.destination === 'Both') {
    steps.push(counsellingStepFactories.countries(ctx));
  }

  if (profile.level) {
    const active = getActiveQuestions(profile, requirements).filter((question) =>
      DISCOVERY_ACADEMIC_IDS.has(question.id),
    );
    // "Subjects studied" is only a separate Stage 1 question when the pathway
    // has no field-of-study question of its own. A PG student already answers
    // their Bachelor's field, so asking again would be duplication.
    const hasFieldQuestion = active.some(
      (question) =>
        question.id === 'bachelorField' ||
        question.id === 'masterField' ||
        question.id === 'class12Subjects',
    );
    const academicSteps = active
      .filter((question) => question.id !== 'relevantSubjects' || !hasFieldQuestion)
      .map(discoveryAcademicStep);
    steps.push(...academicSteps);
  }

  steps.push(
    discoveryBudgetStep(profile),
    counsellingStepFactories.intake(),
    discoveryAssistanceStep(),
  );
  return steps;
}

/** Plan builder for a journey variant, so callers stay plan-agnostic. */
export function journeyPlanBuilder(variant: CounsellingJourneyVariant): CounsellingPlanBuilder {
  return variant === 'discover' ? buildDiscoveryPlan : buildCounsellingPlan;
}

export function buildJourneyPlan(
  variant: CounsellingJourneyVariant,
  profile: StudentProfile,
  ctx: CounsellingContext,
): CounsellingStep[] {
  return journeyPlanBuilder(variant)(profile, ctx);
}

/** First unanswered question in a plan, or null when the journey is complete. */
export function nextStepInPlan(
  plan: CounsellingStep[],
  profile: StudentProfile,
): CounsellingStep | null {
  return plan.find((step) => !step.isAnswered(profile)) ?? null;
}
