// ============================================================================
// ASK JUNO — conversational counselling flow
// ============================================================================
// One progressive question plan that replaces the separate Study Information,
// Study Preferences and Further Details pages. Every question is derived from
// the student's earlier answers: countries only appear for an abroad pathway,
// academic questions come from the existing conditional onboarding engine, and
// English/entrance questions appear only where they are relevant.
//
// The plan is pure and testable: it validates answers, maps them onto the
// existing StudentProfile (so MeetUniversity, the Scholarship Engine, saved
// colleges and the rest of the app keep working), and reports progress.
// ============================================================================

import { ACCOMMODATION_OPTIONS } from '../data.ts';
import {
  canonicalDegreeName,
  degreeOptionsForLevel,
  targetDegreeForProfile,
  targetFieldHelper,
  targetFieldOptions,
  targetFieldPlaceholder,
  targetFieldQuestion,
  targetFieldSelection,
  sanitiseAcademicTarget,
  targetSpecialisationExamples,
  targetSpecialisationPlaceholder,
  targetSpecialisationQuestion,
} from './academicDisciplines.ts';
import {
  QUESTIONNAIRE_LEVELS,
  QUESTIONNAIRE_PRIORITIES,
  allowedPriorities,
  applyPriorities,
  budgetCurrencySymbol,
  changeQuestionnaireLevel,
  computeBudgetINR,
  formatINR,
  prepareQuestionnaireProfile,
} from './questionnaire.ts';
import {
  applyOnboardingAnswer,
  getActiveQuestions,
  rebuildOnboardingProfile,
  UNKNOWN_REQUIREMENTS,
  type OnboardingQuestion,
  type ProgrammeRequirements,
} from './onboardingEngine.ts';
import type { AudienceRole } from './roles.ts';
import type { Destination, ProgrammeLevel, StudentProfile } from '../types.ts';

export type CounsellingPhase = 'about' | 'destination' | 'study' | 'academic' | 'funding' | 'details';

export interface CounsellingOption {
  label: string;
  value: string;
  hint?: string;
}

export interface CounsellingAnswerInput {
  value: string;
  values?: string[];
  currency?: string;
  skipped?: boolean;
}

export interface CounsellingContext {
  role: AudienceRole;
  countries: string[];
  requirements?: ProgrammeRequirements;
  fxRates?: Record<string, number> | null;
}

export interface CounsellingStep {
  id: string;
  phase: CounsellingPhase;
  question: string;
  helper?: string;
  kind: 'single' | 'multi' | 'text' | 'number' | 'onboarding';
  options?: CounsellingOption[];
  allowCustom?: boolean;
  optional?: boolean;
  /** Wording for the skip control. Defaults to `SKIP_LABEL`. */
  skipLabel?: string;
  placeholder?: string;
  format?: 'year' | 'score' | 'text';
  currencyPicker?: boolean;
  onboardingId?: string;
  isAnswered: (profile: StudentProfile) => boolean;
  answerText: (profile: StudentProfile) => string;
  selectedValues?: (profile: StudentProfile) => string[];
  apply: (
    profile: StudentProfile,
    input: CounsellingAnswerInput,
    ctx: CounsellingContext,
  ) => CounsellingApplyResult;
}

export type CounsellingApplyResult =
  | { ok: true; profile: StudentProfile }
  | { ok: false; error: string };

export interface CounsellingEditResult {
  ok: true;
  profile: StudentProfile;
  /** Downstream answers that the edit made irrelevant and are now asked again. */
  clearedStepIds: string[];
  nextStepId: string | null;
}

/**
 * A plan builder is any pure function that turns a profile into an ordered
 * question plan. The full counselling journey and the Stage 1 discovery
 * journey share the same steps, the same answer handling and the same results
 * components; only the builder differs.
 */
export type CounsellingPlanBuilder = (
  profile: StudentProfile,
  ctx: CounsellingContext,
) => CounsellingStep[];

export interface CounsellingProgress {
  answered: number;
  total: number;
  percent: number;
  nextStepId: string | null;
  phase: CounsellingPhase | 'review';
}

/**
 * One source for every number shown in the progress card. The question number
 * is the question currently being asked; the percentage and answered count
 * describe completed questions, so they must never be calculated separately.
 */
export interface CounsellingProgressDisplay {
  questionNumber: number;
  total: number;
  answered: number;
  percent: number;
  heading: string;
  summary: string;
  ariaValueText: string;
}

export function counsellingProgressDisplay(
  progress: CounsellingProgress,
  options: { complete?: boolean; editing?: boolean } = {},
): CounsellingProgressDisplay {
  const complete = options.complete ?? (progress.total > 0 && progress.answered >= progress.total);
  const questionNumber = progress.total > 0 ? Math.min(progress.answered + 1, progress.total) : 0;
  return {
    questionNumber,
    total: progress.total,
    answered: progress.answered,
    percent: progress.percent,
    heading: options.editing
      ? 'Editing an earlier answer'
      : complete
        ? 'Plan complete'
        : `Question ${questionNumber} of ${progress.total}`,
    summary: `${progress.percent}% complete · ${progress.answered} answered`,
    ariaValueText: `${progress.answered} of ${progress.total} questions answered (${progress.percent}%)`,
  };
}

export interface CounsellingSummaryRow {
  label: string;
  value: string;
  stepId?: string;
}

export interface CounsellingSummarySection {
  title: string;
  rows: CounsellingSummaryRow[];
}

export const SKIP_LABEL = 'Skip for now';
export const OPEN_TO_SUGGESTIONS = 'Open to suggestions';

const INTAKE_OPTIONS = [
  'Next intake (as soon as possible)',
  'Within the next 6 months',
  '6–12 months from now',
  'Next academic year',
  'Not decided yet',
];

const ok = (profile: StudentProfile): CounsellingApplyResult => ({ ok: true, profile });
const fail = (error: string): CounsellingApplyResult => ({ ok: false, error });

function clean(value: unknown, max = 120): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
}

function parseAmount(raw: string): number {
  const cleaned = String(raw || '').replace(/[^0-9.]/g, '');
  return Number(cleaned);
}

function splitList(raw: string): string[] {
  return String(raw || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Empty profile for the counselling flow, keeping the shared StudentProfile shape. */
export function emptyCounsellingProfile(): StudentProfile {
  const base = prepareQuestionnaireProfile({});
  return {
    ...base,
    preferredCountries: [],
    preferredIntake: '',
    accommodationSkipped: false,
    specializationSkipped: false,
    totalBudgetSkipped: false,
    scholarshipAnswered: false,
  };
}

/**
 * Normalise stored/legacy profiles without re-marking optional counselling
 * steps as skipped. A student who reached the accommodation question but did
 * not answer it must see it again after a refresh.
 */
export function prepareCounsellingProfile(
  raw: Partial<StudentProfile> | null | undefined,
  requirements: ProgrammeRequirements = UNKNOWN_REQUIREMENTS,
): StudentProfile {
  const profile = prepareQuestionnaireProfile(raw, requirements);
  const stored = raw && typeof raw === 'object' ? raw : {};
  const normalised: StudentProfile = {
    ...profile,
    preferredCountries: Array.isArray(stored.preferredCountries)
      ? stored.preferredCountries.filter((country): country is string => typeof country === 'string' && Boolean(country.trim()))
      : [],
    preferredIntake: typeof stored.preferredIntake === 'string' ? stored.preferredIntake : '',
    accommodationSkipped: stored.accommodationSkipped === true,
    specializationSkipped: stored.specializationSkipped === true,
    totalBudgetSkipped: stored.totalBudgetSkipped === true,
    scholarshipAnswered: stored.scholarshipAnswered === true,
  };
  return sanitiseAcademicTarget(normalised);
}

function optionsFrom(values: string[]): CounsellingOption[] {
  return values.map((value) => ({ label: value, value }));
}

// ---------------------------------------------------------------------------
// About the student
// ---------------------------------------------------------------------------

function studentNameStep(ctx: CounsellingContext): CounsellingStep {
  const forParent = ctx.role === 'parent';
  return {
    id: 'flow:student-name',
    phase: 'about',
    question: forParent
      ? "What is your child's name? We'll keep one shared admissions profile for their exploration."
      : 'To start, what should I call you?',
    helper: forParent
      ? 'The student profile stays the same when you switch between the student and parent perspectives.'
      : 'Your name keeps this plan personal and pre-fills your account later.',
    kind: 'text',
    placeholder: forParent ? "Student's name" : 'Your name',
    isAnswered: (profile) => Boolean(String(profile.studentName || '').trim()),
    answerText: (profile) => String(profile.studentName || '').trim(),
    apply: (profile, input) => {
      const value = clean(input.value, 80);
      if (value.length < 2) return fail('Enter a name with at least two characters.');
      if (!/^[\p{L}\p{M} .'-]+$/u.test(value)) return fail('Use letters, spaces, hyphens or apostrophes only.');
      return ok({ ...profile, studentName: value });
    },
  };
}

function parentNameStep(): CounsellingStep {
  return {
    id: 'flow:parent-name',
    phase: 'about',
    question: 'What should I call you as the parent or guardian?',
    helper: 'We only ask for parent details when you are exploring on the student’s behalf.',
    kind: 'text',
    placeholder: 'Parent or guardian name',
    isAnswered: (profile) => Boolean(String(profile.parentName || '').trim()),
    answerText: (profile) => String(profile.parentName || '').trim(),
    apply: (profile, input) => {
      const value = clean(input.value, 80);
      if (value.length < 2) return fail('Enter a name with at least two characters.');
      return ok({ ...profile, parentName: value });
    },
  };
}

function parentRelationshipStep(): CounsellingStep {
  return {
    id: 'flow:parent-relationship',
    phase: 'about',
    question: 'How are you related to the student?',
    kind: 'text',
    placeholder: 'For example, mother, father, or guardian',
    isAnswered: (profile) => Boolean(String(profile.parentRelationship || '').trim()),
    answerText: (profile) => String(profile.parentRelationship || '').trim(),
    apply: (profile, input) => {
      const value = clean(input.value, 60);
      if (value.length < 2) return fail('Tell me the relationship in a word or two.');
      return ok({ ...profile, parentRelationship: value });
    },
  };
}

// ---------------------------------------------------------------------------
// Destination and preferred countries
// ---------------------------------------------------------------------------

function destinationStep(): CounsellingStep {
  return {
    id: 'flow:destination',
    phase: 'destination',
    question: 'Where would you like to study?',
    helper:
      'This decides the university data Ask Juno fetches. You can change it at any time and your later answers stay.',
    kind: 'single',
    options: [
      { label: 'India', value: 'India' },
      { label: 'Abroad', value: 'Abroad' },
      { label: 'Both India and abroad', value: 'Both' },
    ],
    isAnswered: (profile) => ['India', 'Abroad', 'Both'].includes(String(profile.destination || '')),
    answerText: (profile) => String(profile.destination || ''),
    selectedValues: (profile) => (profile.destination ? [String(profile.destination)] : []),
    apply: (profile, input) => {
      const destination = input.value as Destination;
      if (!['India', 'Abroad', 'Both'].includes(destination)) {
        return fail('Choose India, Abroad or both.');
      }
      let location = String(profile.location || '');
      let preferredCountries = Array.isArray(profile.preferredCountries) ? [...profile.preferredCountries] : [];
      if (destination === 'India') {
        location = OPEN_TO_SUGGESTIONS;
        preferredCountries = [];
      } else if (profile.destination !== destination) {
        // Moving from India (or a blank plan) to abroad: ask which countries.
        if (profile.destination !== 'Abroad' && profile.destination !== 'Both') {
          location = '';
          preferredCountries = [];
        }
      }
      return ok({ ...profile, destination, location, preferredCountries });
    },
  };
}

function countriesStep(ctx: CounsellingContext): CounsellingStep {
  const countryOptions = ctx.countries
    .filter((name) => name.toLowerCase() !== 'india')
    .map((name) => ({ label: name, value: name }));
  const options: CounsellingOption[] = [
    { label: 'Open to suggestions', value: OPEN_TO_SUGGESTIONS, hint: 'No country filter' },
    ...countryOptions,
  ];
  const picked = (profile: StudentProfile): string[] => {
    if (Array.isArray(profile.preferredCountries) && profile.preferredCountries.length > 0) {
      return profile.preferredCountries;
    }
    const location = String(profile.location || '').trim();
    return location ? [location] : [];
  };
  return {
    id: 'flow:countries',
    phase: 'destination',
    question: 'Which countries would you like to keep in mind?',
    helper: countryOptions.length
      ? 'Choose as many as you like. These are the countries MeetUniversity can search for you.'
      : 'The live country list is unavailable right now. Type one or more countries separated by commas, or choose open to suggestions.',
    kind: 'multi',
    options,
    allowCustom: true,
    placeholder: countryOptions.length ? 'Or type a country' : 'Type countries, separated by commas',
    isAnswered: (profile) => picked(profile).length > 0,
    answerText: (profile) => picked(profile).join(', '),
    selectedValues: picked,
    apply: (profile, input) => {
      const values = (input.values ?? splitList(input.value))
        .map((value) => clean(value, 100))
        .filter(Boolean);
      if (values.length === 0) {
        return fail('Choose at least one country, or choose open to suggestions.');
      }
      if (values.some((value) => value.toLowerCase() === OPEN_TO_SUGGESTIONS.toLowerCase())) {
        return ok({ ...profile, location: OPEN_TO_SUGGESTIONS, preferredCountries: [] });
      }
      const unique = [...new Set(values)];
      return ok({ ...profile, preferredCountries: unique, location: unique.join(', ') });
    },
  };
}

// ---------------------------------------------------------------------------
// Study plans
// ---------------------------------------------------------------------------

function levelStep(ctx: CounsellingContext): CounsellingStep {
  return {
    id: 'flow:level',
    phase: 'study',
    question: 'Which programme level are you planning for?',
    helper: 'Academic questions change with this choice, so we never ask for the wrong documents.',
    kind: 'single',
    options: QUESTIONNAIRE_LEVELS.map((item) => ({ label: item.label, value: item.value })),
    isAnswered: (profile) => Boolean(profile.level),
    answerText: (profile) => String(profile.level || ''),
    selectedValues: (profile) => (profile.level ? [String(profile.level)] : []),
    apply: (profile, input) => {
      const level = input.value as ProgrammeLevel;
      if (!QUESTIONNAIRE_LEVELS.some((item) => item.value === level)) {
        return fail('Choose one of the programme levels shown.');
      }
      return ok(
        changeQuestionnaireLevel(profile, level, ctx.requirements ?? UNKNOWN_REQUIREMENTS),
      );
    },
  };
}

/**
 * Degree/programme question for Bachelor's and Master's pathways. The level
 * alone cannot tell us whether the student means B.Tech, B.Com or BA, and
 * guessing would show the wrong field list. Legacy profiles that already have
 * a broad course keep their existing flow; a degree choice replaces that broad
 * answer with the degree's fields.
 */
function degreeStep(profile: StudentProfile): CounsellingStep | null {
  if (profile.level !== "Bachelor's" && profile.level !== "Master's") return null;
  // Legacy profiles already have a broad course but no degree. Keep their
  // existing flow instead of interrupting it; new pathways ask the degree
  // before the field, and an answered degree remains editable afterwards.
  if (!String(profile.programmeName || '').trim() && profile.course) return null;
  const options = degreeOptionsForLevel(profile.level).filter((degree) => degree !== 'Other');
  if (options.length === 0) return null;
  return {
    id: 'flow:degree',
    phase: 'study',
    question: 'Which degree or programme are you pursuing?',
    helper: 'The field options in the next question follow this degree.',
    kind: 'single',
    options: optionsFrom(options),
    allowCustom: true,
    placeholder: 'Type your degree or programme name',
    isAnswered: (current) => Boolean(String(current.programmeName || '').trim()),
    answerText: (current) => String(current.programmeName || '').trim(),
    selectedValues: (current) => {
      const value = String(current.programmeName || '').trim();
      return value ? [value] : [];
    },
    apply: (current, input, ctx) => {
      const value = clean(input.value, 100);
      if (!value) return fail('Choose a degree or type your programme name.');
      const canonical = canonicalDegreeName(value);
      let next: StudentProfile = {
        ...current,
        programmeName: canonical ?? value,
        course: '',
        specialization: '',
        specializationSkipped: false,
      };
      if (canonical === 'MBA' && current.level !== 'MBA') {
        next = changeQuestionnaireLevel(
          { ...next, programmeName: 'MBA' },
          'MBA',
          ctx?.requirements ?? UNKNOWN_REQUIREMENTS,
        );
        next = { ...next, programmeName: 'MBA', course: '', specialization: '', specializationSkipped: false };
      }
      return ok(next);
    },
  };
}

function courseStep(profile: StudentProfile): CounsellingStep {
  const degree = targetDegreeForProfile(profile.level, profile.programmeName);
  const fieldOptions = targetFieldOptions(profile.level, profile.programmeName);
  return {
    id: 'flow:course',
    phase: 'study',
    question: targetFieldQuestion(profile.level, profile.programmeName),
    helper: targetFieldHelper(profile.level, profile.programmeName),
    kind: 'single',
    options: fieldOptions.map((option) => ({ label: option.label, value: option.value })),
    allowCustom: true,
    placeholder: targetFieldPlaceholder(profile.level, profile.programmeName),
    isAnswered: (current) =>
      degree ? Boolean(String(current.specialization || '').trim()) : Boolean(current.course),
    answerText: (current) => {
      const specialization = String(current.specialization || '').trim();
      return degree ? specialization || String(current.course || '') : String(current.course || '');
    },
    selectedValues: (current) => {
      const specialization = String(current.specialization || '').trim();
      if (degree) return specialization ? [specialization] : [];
      return current.course ? [String(current.course)] : [];
    },
    apply: (current, input) => {
      const value = clean(input.value, 100);
      if (!value) return fail('Choose one of the fields shown or type your own.');
      const selection = targetFieldSelection(
        current.level,
        current.programmeName,
        value,
        current.course,
      );
      if (!selection) return fail('Choose one of the fields shown or type your own.');
      return ok({
        ...current,
        course: selection.course,
        specialization: selection.specialization,
        specializationSkipped: false,
      });
    },
  };
}

function specializationStep(profile: StudentProfile): CounsellingStep {
  const examples = targetSpecialisationExamples(profile.level, profile.course);
  return {
    id: 'flow:specialization',
    phase: 'study',
    question: targetSpecialisationQuestion(profile.level, profile.course),
    helper: 'Optional — a broad course area is enough to start. You can skip and refine later.',
    kind: 'single',
    options: optionsFrom(examples),
    allowCustom: true,
    optional: true,
    placeholder: targetSpecialisationPlaceholder(profile.level, profile.course),
    isAnswered: (profile) => Boolean(String(profile.specialization || '').trim()) || profile.specializationSkipped === true,
    answerText: (profile) =>
      String(profile.specialization || '').trim() || (profile.specializationSkipped ? 'Open to all' : ''),
    selectedValues: (profile) => {
      const value = String(profile.specialization || '').trim();
      return value ? [value] : [];
    },
    apply: (profile, input) => {
      const value = input.skipped ? '' : clean(input.value, 100);
      if (!value) {
        return ok({ ...profile, specialization: '', specializationSkipped: true });
      }
      return ok({ ...profile, specialization: value, specializationSkipped: false });
    },
  };
}

// ---------------------------------------------------------------------------
// Budget, accommodation, intake and funding
// ---------------------------------------------------------------------------

function tuitionBudgetStep(profile: StudentProfile): CounsellingStep {
  return {
    id: 'flow:tuition-budget',
    phase: 'funding',
    question: 'What annual tuition budget should I plan for?',
    helper: 'Enter the tuition amount per year. You can pick the currency; living costs stay separate.',
    kind: 'number',
    currencyPicker: true,
    placeholder: profile.budgetCurrency && profile.budgetCurrency !== 'INR' ? 'e.g. 20000' : 'e.g. 500000',
    isAnswered: (profile) => Number(profile.budget) > 0,
    answerText: (profile) => {
      const amount = Number(profile.budgetInput);
      const currency = profile.budgetCurrency || 'INR';
      if (!Number.isFinite(amount) || amount <= 0) {
        return Number(profile.budget) > 0 ? formatINR(Number(profile.budget)) : '';
      }
      const entered = `${budgetCurrencySymbol(currency)}${amount.toLocaleString('en-IN')}`;
      const converted = currency !== 'INR' && Number(profile.budget) > 0 ? ` (${formatINR(Number(profile.budget))})` : '';
      return `${entered} per year${converted}`;
    },
    apply: (profile, input, ctx) => {
      const amount = parseAmount(input.value);
      if (!Number.isFinite(amount) || amount <= 0) return fail('Enter a budget greater than zero.');
      const currency = clean(input.currency || profile.budgetCurrency || 'INR', 3).toUpperCase();
      const { value, error } = computeBudgetINR(amount, currency, ctx.fxRates ?? null);
      if (error || value == null) return fail(error || 'Enter a valid budget.');
      return ok({
        ...profile,
        budgetInput: Math.round(amount),
        budgetCurrency: currency,
        budgetMode: 'annual',
        budget: value,
        budgetSkipped: false,
      });
    },
  };
}

function totalBudgetStep(profile: StudentProfile): CounsellingStep {
  return {
    id: 'flow:total-budget',
    phase: 'funding',
    question: 'And what is your overall budget for the whole programme?',
    helper: 'Optional — this covers every year of tuition. Skip if you are still deciding.',
    kind: 'number',
    currencyPicker: true,
    optional: true,
    placeholder: profile.budgetCurrency && profile.budgetCurrency !== 'INR' ? 'e.g. 40000' : 'e.g. 2000000',
    isAnswered: (p) =>
      p.totalBudgetSkipped === true || (p.totalBudget !== '' && Number(p.totalBudget) > 0),
    answerText: (p) => {
      if (p.totalBudgetSkipped === true) return 'Not decided yet';
      if (p.totalBudget !== '' && Number(p.totalBudget) > 0) return formatINR(Number(p.totalBudget));
      return '';
    },
    apply: (p, input, ctx) => {
      if (input.skipped || !clean(input.value).trim()) {
        return ok({ ...p, totalBudget: '', totalBudgetSkipped: true });
      }
      const amount = parseAmount(input.value);
      if (!Number.isFinite(amount) || amount <= 0) return fail('Enter an amount greater than zero, or skip this question.');
      const currency = clean(input.currency || p.budgetCurrency || 'INR', 3).toUpperCase();
      const { value, error } = computeBudgetINR(amount, currency, ctx.fxRates ?? null);
      if (error || value == null) return fail(error || 'Enter a valid budget.');
      return ok({ ...p, totalBudget: value, totalBudgetSkipped: false });
    },
  };
}

function accommodationStep(): CounsellingStep {
  return {
    id: 'flow:accommodation',
    phase: 'funding',
    question: 'What kind of accommodation would you prefer?',
    helper: 'Optional — this helps us explain what each university lists for housing.',
    kind: 'single',
    options: optionsFrom([...ACCOMMODATION_OPTIONS]),
    optional: true,
    isAnswered: (profile) => Boolean(profile.accommodation) || profile.accommodationSkipped === true,
    answerText: (profile) => String(profile.accommodation || '') || (profile.accommodationSkipped ? 'Not decided yet' : ''),
    selectedValues: (profile) => (profile.accommodation ? [String(profile.accommodation)] : []),
    apply: (profile, input) => {
      const value = clean(input.value, 60);
      if (input.skipped || !value) {
        return ok({ ...profile, accommodation: '', accommodationSkipped: true });
      }
      if (!ACCOMMODATION_OPTIONS.includes(value as (typeof ACCOMMODATION_OPTIONS)[number])) {
        return fail('Choose one of the accommodation options shown, or skip.');
      }
      return ok({
        ...profile,
        accommodation: value as StudentProfile['accommodation'],
        accommodationSkipped: false,
      });
    },
  };
}

function intakeStep(): CounsellingStep {
  return {
    id: 'flow:intake',
    phase: 'details',
    question: 'Which admission intake are you aiming for?',
    helper: 'Intake dates vary by university, so this is a preference rather than a deadline.',
    kind: 'single',
    options: optionsFrom(INTAKE_OPTIONS),
    isAnswered: (profile) => Boolean(String(profile.preferredIntake || '').trim()),
    answerText: (profile) => String(profile.preferredIntake || ''),
    selectedValues: (profile) => (profile.preferredIntake ? [String(profile.preferredIntake)] : []),
    apply: (profile, input) => {
      if (!INTAKE_OPTIONS.includes(input.value)) return fail('Choose one of the intake options shown.');
      return ok({ ...profile, preferredIntake: input.value });
    },
  };
}

function scholarshipStep(): CounsellingStep {
  return {
    id: 'flow:scholarship',
    phase: 'details',
    question: 'Do you need scholarship support for this plan?',
    helper: 'We use this to rank live scholarships from the Scholarship Engine alongside your academic profile.',
    kind: 'single',
    options: [
      { label: 'Yes, I need scholarships', value: 'Yes' },
      { label: 'No, I am self-funded', value: 'No' },
    ],
    isAnswered: (profile) => profile.scholarshipAnswered === true,
    answerText: (profile) => (profile.needsScholarship ? 'Scholarship support needed' : 'Self-funded'),
    selectedValues: (profile) => (profile.scholarshipAnswered ? [profile.needsScholarship ? 'Yes' : 'No'] : []),
    apply: (profile, input) => {
      if (!['Yes', 'No'].includes(input.value)) return fail('Choose yes or no.');
      const needs = input.value === 'Yes';
      const services = new Set(Array.isArray(profile.services) ? profile.services : []);
      if (needs) services.add('scholarship');
      else services.delete('scholarship');
      return ok({
        ...profile,
        needsScholarship: needs,
        scholarshipAnswered: true,
        services: [...services],
        servicesCompleted: true,
      });
    },
  };
}

function prioritiesStep(): CounsellingStep {
  return {
    id: 'flow:priorities',
    phase: 'details',
    question: 'What matters most when you compare your options?',
    helper: 'Choose every priority that applies. These feed the match information on each recommendation.',
    kind: 'multi',
    options: QUESTIONNAIRE_PRIORITIES.map((item) => ({ label: item.label, value: item.value })),
    isAnswered: (profile) => allowedPriorities(profile).length > 0,
    answerText: (profile) =>
      QUESTIONNAIRE_PRIORITIES.filter((item) => allowedPriorities(profile).includes(item.value))
        .map((item) => item.label)
        .join(', '),
    selectedValues: (profile) => allowedPriorities(profile),
    apply: (profile, input) => {
      const values = input.values ?? splitList(input.value);
      const allowed = QUESTIONNAIRE_PRIORITIES.map((item) => item.value);
      const cleanValues = values.filter((value) => allowed.includes(value));
      if (cleanValues.length === 0) return fail('Choose at least one priority.');
      return ok(applyPriorities(profile, cleanValues));
    },
  };
}

// ---------------------------------------------------------------------------
// Academic questions from the existing conditional onboarding engine
// ---------------------------------------------------------------------------

function onboardingStep(question: OnboardingQuestion): CounsellingStep {
  const stepId = `flow:onboarding:${question.id}`;
  return {
    id: stepId,
    phase: question.step === 'profile-fit-english' ? 'details' : 'academic',
    question: question.prompt,
    helper: question.help,
    kind: question.type === 'single' ? 'single' : question.type === 'multi' ? 'multi' : question.type === 'number' ? 'number' : 'text',
    options: question.options?.map((option) => ({ label: option.label, value: option.value })),
    allowCustom: question.allowCustom,
    optional: question.optional,
    placeholder: question.input?.placeholder,
    format: question.format,
    onboardingId: question.id,
    isAnswered: (profile) => Boolean(String(profile.onboardingAnswers?.[question.id] || '').trim()),
    answerText: (profile) => String(profile.onboardingAnswers?.[question.id] || ''),
    selectedValues: (profile) => {
      const value = String(profile.onboardingAnswers?.[question.id] || '');
      return question.type === 'multi' ? splitList(value) : value ? [value] : [];
    },
    apply: (profile, input, ctx) => {
      const value = input.values && input.values.length > 0 ? input.values.join(', ') : input.value;
      const result = applyOnboardingAnswer(
        profile,
        question.id,
        value,
        ctx.requirements ?? UNKNOWN_REQUIREMENTS,
      );
      if (!result.ok) return fail(result.error);
      return ok(result.profile);
    },
  };
}

// ---------------------------------------------------------------------------
// Plan construction
// ---------------------------------------------------------------------------

function aboutSteps(ctx: CounsellingContext): CounsellingStep[] {
  const steps: CounsellingStep[] = [];
  if (ctx.role === 'parent') {
    steps.push(parentNameStep(), parentRelationshipStep());
  }
  steps.push(studentNameStep(ctx));
  return steps;
}

/**
 * Build the full visible plan for the current profile. Conditional questions
 * only appear once their parent answer exists, and academic questions only
 * after a programme level has been chosen.
 */
export function buildCounsellingPlan(
  profile: StudentProfile,
  ctx: CounsellingContext,
): CounsellingStep[] {
  const requirements = ctx.requirements ?? UNKNOWN_REQUIREMENTS;
  const steps: CounsellingStep[] = [...aboutSteps(ctx), destinationStep()];

  if (profile.destination === 'Abroad' || profile.destination === 'Both') {
    steps.push(countriesStep(ctx));
  }

  steps.push(levelStep(ctx));
  const degree = degreeStep(profile);
  if (degree) steps.push(degree);
  steps.push(courseStep(profile), specializationStep(profile));

  const academicQuestions = profile.level
    ? getActiveQuestions(profile, requirements).filter(
        (question) => question.step === 'qualification' || question.step === 'profile-fit-work',
      )
    : [];
  steps.push(...academicQuestions.map(onboardingStep));

  steps.push(tuitionBudgetStep(profile), totalBudgetStep(profile), accommodationStep());

  const englishQuestions = profile.level
    ? getActiveQuestions(profile, requirements).filter(
        (question) => question.step === 'profile-fit-english',
      )
    : [];
  steps.push(...englishQuestions.map(onboardingStep));

  steps.push(intakeStep(), scholarshipStep(), prioritiesStep());
  return steps;
}

/**
 * The individual step factories behind `buildCounsellingPlan`, exposed so the
 * Stage 1 discovery journey (`src/lib/stageOneFlow.ts`) can compose a shorter
 * plan from exactly the same questions, validation and profile mapping. This
 * is not a second counselling system: every factory here is the one used by
 * the full plan above.
 *
 * Deliberately narrow: only the steps the discovery journey reuses. Work
 * experience, English/entrance tests, accommodation and priorities stay in the
 * full plan and are not part of this surface.
 */
export const counsellingStepFactories = {
  about: aboutSteps,
  destination: destinationStep,
  countries: countriesStep,
  level: levelStep,
  degree: degreeStep,
  course: courseStep,
  intake: intakeStep,
  totalBudget: totalBudgetStep,
  scholarship: scholarshipStep,
  onboarding: onboardingStep,
} as const;

/** The next unanswered question, or null when the journey is complete. */
export function getNextCounsellingStep(
  profile: StudentProfile,
  ctx: CounsellingContext,
): CounsellingStep | null {
  return buildCounsellingPlan(profile, ctx).find((step) => !step.isAnswered(profile)) ?? null;
}

export function findCounsellingStep(
  profile: StudentProfile,
  stepId: string,
  ctx: CounsellingContext,
): CounsellingStep | null {
  return buildCounsellingPlan(profile, ctx).find((step) => step.id === stepId) ?? null;
}

export function applyCounsellingAnswer(
  profile: StudentProfile,
  stepId: string,
  input: CounsellingAnswerInput,
  ctx: CounsellingContext,
): CounsellingApplyResult {
  const step = findCounsellingStep(profile, stepId, ctx);
  if (!step) return fail('That question is not part of your current journey.');
  return step.apply(profile, input, ctx);
}

/**
 * Re-answer a question that already appears in the plan. The answer itself uses
 * the same step handler as the first time, then answers that depended on it are
 * reset so the student is asked again instead of the journey restarting.
 */
export function applyCounsellingEdit(
  profile: StudentProfile,
  stepId: string,
  input: CounsellingAnswerInput,
  ctx: CounsellingContext,
  buildPlan: CounsellingPlanBuilder = buildCounsellingPlan,
): CounsellingEditResult | { ok: false; error: string } {
  const previousPlan = buildPlan(profile, ctx);
  const step = previousPlan.find((item) => item.id === stepId);
  if (!step) return { ok: false, error: 'That question is not part of your current journey.' };

  const applied = step.apply(profile, input, ctx);
  if (!applied.ok) return { ok: false, error: applied.error };

  let nextProfile = resetDependentAnswers(profile, applied.profile, stepId);
  nextProfile = pruneInactiveOnboardingAnswers(nextProfile, ctx);

  const nextPlan = buildPlan(nextProfile, ctx);
  const nextById = new Map(nextPlan.map((item) => [item.id, item]));
  const editedIndex = previousPlan.findIndex((item) => item.id === stepId);
  const clearedStepIds: string[] = [];

  // An answer is stale when it used to be part of the plan but is now either
  // gone (conditional question no longer applies) or unanswered (reset above).
  previousPlan.slice(editedIndex + 1).forEach((previousStep) => {
    if (!previousStep.isAnswered(profile)) return;
    const nextStep = nextById.get(previousStep.id);
    if (!nextStep || !nextStep.isAnswered(nextProfile)) clearedStepIds.push(previousStep.id);
  });

  return {
    ok: true,
    profile: nextProfile,
    clearedStepIds,
    nextStepId: nextPlan.find((item) => !item.isAnswered(nextProfile))?.id ?? null,
  };
}

function resetDependentAnswers(
  previous: StudentProfile,
  next: StudentProfile,
  stepId: string,
): StudentProfile {
  let result = next;

  // A degree belongs to one programme level. Changing the level drops the
  // named degree, and crossing an MBA boundary also drops the broad course and
  // its specialisation so the new pathway starts clean.
  if (stepId === 'flow:level' && previous.level !== next.level) {
    result = {
      ...result,
      programmeName: undefined,
      ...(previous.level === 'MBA' || next.level === 'MBA'
        ? { course: '' as StudentProfile['course'], specialization: '', specializationSkipped: false }
        : {}),
    };
  }

  // A new degree has a different field vocabulary, so an old course or
  // specialisation cannot silently become a B.Com or MBA answer.
  if (stepId === 'flow:degree' && previous.programmeName !== next.programmeName) {
    result = {
      ...result,
      course: '',
      specialization: '',
      specializationSkipped: false,
    };
  }

  // A specialisation belongs to the field of study, so changing the course
  // invalidates the old choice and asks the specialisation question again.
  if (stepId === 'flow:course' && previous.course !== next.course) {
    result = {
      ...result,
      specialization: '',
      specializationSkipped: false,
    };
  }

  return result;
}

/**
 * Keep only onboarding answers that still belong to the active pathway. The
 * stored answer for another level can be misleading in summaries and reports
 * even though its question is no longer rendered, so an edit removes it.
 */
function pruneInactiveOnboardingAnswers(profile: StudentProfile, ctx: CounsellingContext): StudentProfile {
  if (!profile.onboardingAnswers) return profile;
  const questionIds = new Set(
    getActiveQuestions(profile, ctx.requirements ?? UNKNOWN_REQUIREMENTS).map((question) => question.id),
  );
  const answers = Object.entries(profile.onboardingAnswers).filter(([id]) => questionIds.has(id));
  if (answers.length === Object.keys(profile.onboardingAnswers).length) return profile;
  return rebuildOnboardingProfile(
    { ...profile, onboardingAnswers: Object.fromEntries(answers) },
    ctx.requirements ?? UNKNOWN_REQUIREMENTS,
  );
}

export function getCounsellingProgress(
  profile: StudentProfile,
  ctx: CounsellingContext,
  plan: CounsellingStep[] = buildCounsellingPlan(profile, ctx),
): CounsellingProgress {
  const answered = plan.filter((step) => step.isAnswered(profile)).length;
  const total = plan.length;
  const next = plan.find((step) => !step.isAnswered(profile)) ?? null;
  return {
    answered,
    total,
    percent: total > 0 ? Math.min(100, Math.round((answered / total) * 100)) : 0,
    nextStepId: next?.id ?? null,
    phase: next?.phase ?? 'review',
  };
}

export function isCounsellingComplete(
  profile: StudentProfile,
  ctx: CounsellingContext,
): boolean {
  return getNextCounsellingStep(profile, ctx) === null;
}

// ---------------------------------------------------------------------------
// Requirements summary
// ---------------------------------------------------------------------------

function budgetText(profile: StudentProfile): string {
  const currency = profile.budgetCurrency || 'INR';
  const entered = Number(profile.budgetInput);
  if (Number.isFinite(entered) && entered > 0) {
    const display = `${budgetCurrencySymbol(currency)}${entered.toLocaleString('en-IN')}`;
    return currency === 'INR' ? `${display} per year` : `${display} per year (${formatINR(Number(profile.budget))})`;
  }
  return Number(profile.budget) > 0 ? `${formatINR(Number(profile.budget))} per year` : 'Not provided';
}

/**
 * The collected requirements, grouped for the review panel and the results
 * page. Every row carries the step id that edits it, so changing an earlier
 * answer is always one click away.
 */
export function counsellingSummary(
  profile: StudentProfile,
  ctx: CounsellingContext,
  plan: CounsellingStep[] = buildCounsellingPlan(profile, ctx),
): CounsellingSummarySection[] {
  const activeAnsweredOnboarding = plan.filter(
    (step) => step.onboardingId && step.isAnswered(profile),
  );
  const countryRow = profile.preferredCountries?.length
    ? profile.preferredCountries.join(', ')
    : String(profile.location || '').trim() || OPEN_TO_SUGGESTIONS;
  const canEditPreferredCountries = profile.destination === 'Abroad' || profile.destination === 'Both';

  const sections: CounsellingSummarySection[] = [
    {
      title: 'About you',
      rows: [
        { label: 'Exploring as', value: ctx.role === 'parent' ? 'Parent or guardian' : 'Student' },
        ...(ctx.role === 'parent' ? [
          { label: 'Parent name', value: profile.parentName || 'Not provided', stepId: 'flow:parent-name' },
          { label: 'Relationship', value: profile.parentRelationship || 'Not provided', stepId: 'flow:parent-relationship' },
        ] : []),
        { label: 'Student name', value: profile.studentName || 'Not provided', stepId: 'flow:student-name' },
      ],
    },
    {
      title: 'Study plans',
      rows: [
        { label: 'Study destination', value: profile.destination || 'Not provided', stepId: 'flow:destination' },
        {
          label: 'Preferred countries',
          value: countryRow,
          ...(canEditPreferredCountries ? { stepId: 'flow:countries' } : {}),
        },
        { label: 'Education level', value: profile.level || 'Not provided', stepId: 'flow:level' },
        ...(degreeStep(profile)
          ? [{ label: 'Degree / programme', value: String(profile.programmeName || '') || 'Not provided', stepId: 'flow:degree' }]
          : []),
        { label: 'Course', value: profile.course || 'Not provided', stepId: 'flow:course' },
        {
          label: 'Specialisation',
          value: String(profile.specialization || '').trim() || (profile.specializationSkipped ? 'Open to all' : 'Not provided'),
          stepId: 'flow:specialization',
        },
        { label: 'Preferred intake', value: profile.preferredIntake || 'Not provided', stepId: 'flow:intake' },
      ],
    },
    {
      title: 'Academics',
      rows: activeAnsweredOnboarding
        .filter((step) => step.phase === 'academic')
        .map((step) => ({
          label: onboardingLabel(step),
          value: step.answerText(profile),
          stepId: step.id,
        })),
    },
    {
      title: 'English proficiency',
      rows: activeAnsweredOnboarding
        .filter((step) => step.phase === 'details' && step.onboardingId)
        .map((step) => ({
          label: onboardingLabel(step),
          value: step.answerText(profile),
          stepId: step.id,
        })),
    },
    {
      title: 'Budget and funding',
      rows: [
        { label: 'Annual tuition budget', value: budgetText(profile), stepId: 'flow:tuition-budget' },
        {
          label: 'Overall budget',
          value: profile.totalBudget !== '' && Number(profile.totalBudget) > 0
            ? formatINR(Number(profile.totalBudget))
            : 'Not decided yet',
          stepId: 'flow:total-budget',
        },
        {
          label: 'Accommodation',
          value: String(profile.accommodation || '') || (profile.accommodationSkipped ? 'Not decided yet' : 'Not provided'),
          stepId: 'flow:accommodation',
        },
        {
          label: 'Scholarship needed',
          value: profile.needsScholarship ? 'Yes' : 'No',
          stepId: 'flow:scholarship',
        },
      ],
    },
    {
      title: 'Priorities',
      rows: [
        {
          label: 'What matters most',
          value: QUESTIONNAIRE_PRIORITIES.filter((item) => allowedPriorities(profile).includes(item.value))
            .map((item) => item.label)
            .join(', ') || 'Not provided',
          stepId: 'flow:priorities',
        },
      ],
    },
  ];
  return sections;
}

function onboardingLabel(step: CounsellingStep): string {
  const id = step.onboardingId || '';
  const labels: Record<string, string> = {
    currentQualification: 'Current qualification',
    highestQualification: 'Highest qualification',
    currentQualificationOther: 'Current qualification',
    class12Board: 'Class 12 board',
    class12Year: 'Class 12 graduation year',
    class12Stream: 'Class 12 stream',
    class12Percentage: 'Class 12 score',
    class12Subjects: 'Class 12 subjects',
    class12SubjectMarks: 'Subject-wise marks',
    class10Board: 'Class 10 board',
    class10Percentage: 'Class 10 score',
    bachelorDegree: "Bachelor's degree",
    bachelorField: "Bachelor's field",
    bachelorUniversity: "Bachelor's institution",
    bachelorStatus: "Bachelor's status",
    bachelorYear: "Bachelor's graduation year",
    bachelorPercentage: "Bachelor's score",
    masterDegree: "Master's degree",
    masterField: "Master's field",
    masterUniversity: "Master's institution",
    masterStatus: "Master's status",
    masterYear: "Master's graduation year",
    masterPercentage: "Master's score",
    diplomaInstitution: 'Diploma institution',
    diplomaYear: 'Diploma year',
    diplomaSpecialisation: 'Diploma specialisation',
    diplomaPercentage: 'Diploma score',
    qualificationBoardInstitution: 'Institution or board',
    qualificationYear: 'Qualification year',
    qualificationPercentage: 'Academic score',
    relevantSubjects: 'Relevant subjects',
    entranceExam: 'Entrance examination',
    entranceExamName: 'Entrance exam name',
    entranceExamScore: 'Entrance exam score',
    greGmatStatus: 'Entrance test status',
    greGmatScore: 'Entrance test score',
    englishTest: 'English proficiency test',
    englishScore: 'English test score',
    englishPlan: 'English test plan',
    masterWorkExperience: 'Professional experience',
    mbaWorkExperience: 'Professional experience',
    mbaCurrentRole: 'Current role',
    mbaLeadership: 'Leadership experience',
  };
  return labels[id] || step.question.slice(0, 60);
}

// ---------------------------------------------------------------------------
// Persistence (browser storage only — no database schema changes)
// ---------------------------------------------------------------------------

export const COUNSELLING_STATE_KEY = 'askjuno_counselling_state';
export const GUEST_DATA_KEY = 'askjuno_guest_data';
export const GUEST_CONVERSATION_KEY = 'askjuno_guest_conversation';
export const ACCOUNT_DATA_KEY = 'askjuno_account_data';
export const SESSION_KEY = 'askjuno_guest_session';

export interface CounsellingPersistedMessage {
  id: number;
  role: 'juno' | 'user';
  text: string;
  step?: string;
}

export interface CounsellingPersistedState {
  version: 2;
  mode: 'guest' | 'account';
  role: AudienceRole;
  profile: StudentProfile;
  conversation: CounsellingPersistedMessage[];
  completed: boolean;
  savedCollegeIds: string[];
  comparedCollegeIds: string[];
  recommendationIds: string[];
  updatedAt: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function browserStorage(): StorageLike | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function readJson(storage: StorageLike, key: string): Record<string, unknown> | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function readCounsellingState(
  storage: StorageLike | null = browserStorage(),
): CounsellingPersistedState | null {
  if (!storage) return null;
  const parsed = readJson(storage, COUNSELLING_STATE_KEY);
  if (!parsed || parsed.version !== 2) return null;
  if (!parsed.profile || typeof parsed.profile !== 'object') return null;
  const conversation = Array.isArray(parsed.conversation)
    ? parsed.conversation.filter(
        (message): message is CounsellingPersistedMessage =>
          Boolean(message) &&
          typeof message === 'object' &&
          (((message as { role?: unknown }).role === 'juno') || ((message as { role?: unknown }).role === 'user')) &&
          typeof (message as { text?: unknown }).text === 'string' &&
          typeof (message as { id?: unknown }).id === 'number',
      )
    : [];
  const ids = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  return {
    version: 2,
    mode: parsed.mode === 'account' ? 'account' : 'guest',
    role: parsed.role === 'parent' ? 'parent' : 'student',
    profile: prepareCounsellingProfile(parsed.profile as Partial<StudentProfile>),
    conversation,
    completed: parsed.completed === true,
    savedCollegeIds: ids(parsed.savedCollegeIds),
    comparedCollegeIds: ids(parsed.comparedCollegeIds).slice(0, 3),
    recommendationIds: ids(parsed.recommendationIds),
    updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
  };
}

export function saveCounsellingState(
  state: CounsellingPersistedState,
  storage: StorageLike | null = browserStorage(),
): void {
  if (!storage) return;
  storage.setItem(COUNSELLING_STATE_KEY, JSON.stringify(state));
}

export function clearCounsellingState(storage: StorageLike | null = browserStorage()): void {
  if (!storage) return;
  storage.removeItem(COUNSELLING_STATE_KEY);
}

/** Profile saved by an earlier questionnaire/chat session on this device. */
export function readStoredCounsellingProfile(
  storage: StorageLike | null = browserStorage(),
): Partial<StudentProfile> | null {
  if (!storage) return null;
  const guest = readJson(storage, GUEST_DATA_KEY) ?? readJson(storage, ACCOUNT_DATA_KEY);
  if (!guest || !guest.profile || typeof guest.profile !== 'object') return null;
  return guest.profile as Partial<StudentProfile>;
}

/**
 * Mirror the counselling state into the guest snapshot used by signup, merge
 * and the dashboard. Existing saved/recommendation ids are preserved.
 */
export function mirrorGuestCounsellingState(
  state: CounsellingPersistedState,
  storage: StorageLike | null = browserStorage(),
): void {
  if (!storage) return;
  const existing = readJson(storage, GUEST_DATA_KEY) ?? {};
  storage.setItem(
    GUEST_DATA_KEY,
    JSON.stringify({
      ...existing,
      role: state.role,
      profile: state.profile,
      savedCollegeIds: state.savedCollegeIds,
      comparedCollegeIds: state.comparedCollegeIds.slice(0, 3),
      recommendationIds: state.recommendationIds,
    }),
  );
  storage.setItem(GUEST_CONVERSATION_KEY, JSON.stringify(state.conversation));
}

export function readStoredGuestConversation(
  storage: StorageLike | null = browserStorage(),
): CounsellingPersistedMessage[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(GUEST_CONVERSATION_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (message): message is CounsellingPersistedMessage =>
        Boolean(message) &&
        typeof message === 'object' &&
        (((message as { role?: unknown }).role === 'juno') || ((message as { role?: unknown }).role === 'user')) &&
        typeof (message as { text?: unknown }).text === 'string' &&
        typeof (message as { id?: unknown }).id === 'number',
    );
  } catch {
    return [];
  }
}

/** Local-demo (offline) account snapshot, same shape the guest mirror uses. */
export function writeLocalDemoCounsellingState(
  state: CounsellingPersistedState,
  storage: StorageLike | null = browserStorage(),
): void {
  if (!storage) return;
  const existing = readJson(storage, ACCOUNT_DATA_KEY) ?? {};
  storage.setItem(
    ACCOUNT_DATA_KEY,
    JSON.stringify({
      ...existing,
      role: state.role,
      profile: state.profile,
      savedCollegeIds: state.savedCollegeIds,
      comparedCollegeIds: state.comparedCollegeIds.slice(0, 3),
      recommendationIds: state.recommendationIds,
    }),
  );
}

export function createCounsellingSessionId(
  storage: StorageLike | null = browserStorage(),
): string {
  if (!storage) return `local-${Date.now().toString(36)}`;
  const existing = storage.getItem(SESSION_KEY);
  if (existing?.startsWith('local-')) return existing;
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Date.now().toString(36);
  const id = `local-${random}`;
  storage.setItem(SESSION_KEY, id);
  return id;
}
