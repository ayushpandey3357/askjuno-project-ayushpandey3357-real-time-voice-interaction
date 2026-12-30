// ============================================================================
// ASK JUNO — multi-page questionnaire model
// ============================================================================
// Pure page definitions, validation and summary helpers for the five-page
// questionnaire. It reuses the conditional onboarding engine for academic,
// work and English questions, so level/programme rules stay in one place.
// ============================================================================

import type {
  OnboardingAnswers,
  ProgrammeLevel,
  StudentProfile,
} from '../types.ts';
import {
  applyOnboardingAnswer,
  getActiveQuestions,
  rebuildOnboardingProfile,
  resetAcademicsForLevel,
  UNKNOWN_REQUIREMENTS,
  usesConditionalOnboarding,
  validateOnboardingAnswer,
  type OnboardingQuestion,
  type ProgrammeRequirements,
} from './onboardingEngine.ts';
import { EMPTY_PROFILE_FIT_ANSWERS } from './valueFirst.ts';
import type { AudienceRole } from './roles.ts';
import { COURSES } from '../data.ts';
import { sanitiseAcademicTarget } from './academicDisciplines.ts';

export type QuestionnairePageId = 'student' | 'studies' | 'academic' | 'budget' | 'preferences';

export interface QuestionnairePage {
  id: QuestionnairePageId;
  number: number;
  title: string;
  description: string;
}

export const QUESTIONNAIRE_PAGES: QuestionnairePage[] = [
  {
    id: 'student',
    number: 1,
    title: 'Student information',
    description: 'Tell us who is exploring and where you want to study.',
  },
  {
    id: 'studies',
    number: 2,
    title: 'Study preferences',
    description: 'Choose the course, specialisation and education level.',
  },
  {
    id: 'academic',
    number: 3,
    title: 'Academic information',
    description: 'Questions change with your education level and programme requirements.',
  },
  {
    id: 'budget',
    number: 4,
    title: 'Budget and funding',
    description: 'Share your budget and whether you need scholarship or loan information.',
  },
  {
    id: 'preferences',
    number: 5,
    title: 'Preferences',
    description: 'Pick preferred countries and what matters most in your university choice.',
  },
];

export const QUESTIONNAIRE_LEVELS: { value: ProgrammeLevel; label: string }[] = [
  { value: "Bachelor's", label: "Bachelor's" },
  { value: "Master's", label: "Master's" },
  { value: 'MBA', label: 'MBA' },
  { value: 'Diploma', label: 'Diploma / Certificate' },
  { value: 'PhD', label: 'PhD' },
];

export const QUESTIONNAIRE_PRIORITIES: { value: string; label: string }[] = [
  { value: 'Affordable education', label: 'Affordability' },
  { value: 'Employment opportunities', label: 'Employment opportunities' },
  { value: 'Scholarships and financial support', label: 'Scholarships' },
  { value: 'Post-study work opportunities', label: 'Post-study work opportunities' },
  { value: 'Better university rankings', label: 'University quality and rankings' },
];

export const QUESTIONNAIRE_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AUD', 'CAD', 'SGD', 'CHF', 'AED'];

export const QUESTIONNAIRE_BUDGET_MODES: { value: 'annual' | 'total'; label: string }[] = [
  { value: 'annual', label: 'Annual budget' },
  { value: 'total', label: 'Total programme budget' },
];

export function emptyQuestionnaireProfile(): StudentProfile {
  return {
    destination: '',
    location: '',
    level: '',
    course: '',
    budget: '',
    budgetCurrency: 'INR',
    budgetInput: '',
    budgetMode: 'annual',
    totalBudget: '',
    hostelBudget: '',
    needsScholarship: false,
    specialization: '',
    specializationSkipped: false,
    academicQualification: '',
    qualificationSkipped: false,
    careerInterest: '',
    careerInterestSkipped: false,
    marks: '',
    marksUploaded: false,
    extractedMarks: '',
    marksVerified: false,
    accommodation: '',
    accommodationSkipped: true,
    examName: '',
    passingYear: '',
    entranceScore: '',
    studentName: '',
    parentName: '',
    parentRelationship: '',
    studentEmail: '',
    phone: '',
    services: [],
    servicesCompleted: true,
    profileFitAnswers: { ...EMPTY_PROFILE_FIT_ANSWERS },
  };
}

function seedEnglish(profile: StudentProfile): Partial<OnboardingAnswers> {
  const raw = String(profile.profileFitAnswers?.englishProficiency || profile.academicDetails?.englishTestScore || '').trim();
  if (!raw) return {};
  if (/not yet tested|not taken yet/i.test(raw)) return { englishTest: 'Not taken yet' };
  if (/planning to take/i.test(raw)) return { englishTest: 'Not taken yet', englishPlan: 'Planning to take' };
  const match = raw.match(/\b(IELTS|TOEFL|PTE|Duolingo(?:\s+English\s+Test)?)\b/i);
  if (!match) return {};
  const test = /duolingo/i.test(match[1]) ? 'Duolingo English Test' : match[1].toUpperCase() === 'PTE' ? 'PTE' : match[1].toUpperCase() === 'IELTS' ? 'IELTS' : 'TOEFL';
  const scoreMatch = raw.match(/(\d+(?:\.\d+)?)/);
  const answers: Partial<OnboardingAnswers> = { englishTest: test };
  if (scoreMatch) answers.englishScore = scoreMatch[1];
  return answers;
}

/**
 * Convert answers already saved by the older chat flow into engine answers so
 * the questionnaire does not ask again for facts it already has.
 */
export function seedAnswersFromProfile(profile: StudentProfile): OnboardingAnswers {
  const seeded: OnboardingAnswers = {};
  const details = profile.academicDetails || {};
  const qualification = String(profile.academicQualification || details.qualification || '').trim();
  const track = String(profile.level || '');
  const marksText = profile.marks !== '' && profile.marks != null ? `${profile.marks}%` : '';
  const scoreText = String(profile.profileFitAnswers?.academicScore || details.bachelorPercentage || details.percentageOrCgpa || marksText || '').trim();

  if (track === "Bachelor's") {
    if (/class\s*12|12th|hsc|intermediate/i.test(qualification)) seeded.currentQualification = 'Class 12';
    else if (/diploma/i.test(qualification)) seeded.currentQualification = 'Diploma';
    else if (/bachelor|pursuing/i.test(qualification)) seeded.currentQualification = "Bachelor's (pursuing)";
    if (details.class10Board) seeded.class10Board = details.class10Board;
    if (details.class10Percentage) seeded.class10Percentage = details.class10Percentage;
    if (details.class12Board) seeded.class12Board = details.class12Board;
    if (details.class12Year) seeded.class12Year = details.class12Year;
    if (details.class12Stream) seeded.class12Stream = details.class12Stream;
    if (details.class12Percentage) seeded.class12Percentage = details.class12Percentage;
    if (details.class12Subjects) seeded.class12Subjects = details.class12Subjects;
    if (details.class12SubjectMarks) seeded.class12SubjectMarks = details.class12SubjectMarks;
    if (details.entranceExam) seeded.entranceExam = details.entranceExam;
    if (details.entranceExamScore) seeded.entranceExamScore = details.entranceExamScore;
    if (details.diplomaInstitution) seeded.diplomaInstitution = details.diplomaInstitution;
    if (details.diplomaYear) seeded.diplomaYear = details.diplomaYear;
    if (details.diplomaSpecialisation) seeded.diplomaSpecialisation = details.diplomaSpecialisation;
    if (details.diplomaPercentage) seeded.diplomaPercentage = details.diplomaPercentage;
    if (details.relevantSubjects) seeded.relevantSubjects = details.relevantSubjects;
  } else if (track === "Master's" || track === 'MBA' || track === 'PhD') {
    const prefix = track === 'PhD' ? 'master' : 'bachelor';
    if (qualification) seeded[`${prefix}Degree`] = qualification;
    if (details.specialization) seeded[`${prefix}Field`] = details.specialization;
    if (details.universityBoard) seeded[`${prefix}University`] = details.universityBoard;
    if (details.graduationStatus) seeded[`${prefix}Status`] = details.graduationStatus;
    if (details.graduationYear) seeded[`${prefix}Year`] = details.graduationYear;
    const degreeScore = prefix === 'master' ? details.masterPercentage : details.bachelorPercentage;
    if (degreeScore) seeded[`${prefix}Percentage`] = degreeScore;
    else if (scoreText) seeded[`${prefix}Percentage`] = scoreText;
    if (details.greGmatStatus) seeded.greGmatStatus = details.greGmatStatus;
    if (details.gmatGreScore) seeded.greGmatScore = details.gmatGreScore;
    if (details.relevantSubjects) seeded.relevantSubjects = details.relevantSubjects;
    if (details.projectsInternshipsResearch) seeded.projectsInternshipsResearch = details.projectsInternshipsResearch;
    if (details.experienceDetails) seeded.experienceDetails = details.experienceDetails;
    const work = String(profile.profileFitAnswers?.workExperience || details.mbaWorkExperience || details.workExperience || '').trim();
    if (work) {
      if (track === 'MBA') {
        seeded.mbaWorkExperience = /none\s*\/\s*not applicable/i.test(work) ? 'No experience / Fresher' : work;
        if (details.mbaCurrentRole) seeded.mbaCurrentRole = details.mbaCurrentRole;
        if (details.mbaLeadership) seeded.mbaLeadership = details.mbaLeadership;
        if (details.mbaLeadershipDetails) seeded.mbaLeadershipDetails = details.mbaLeadershipDetails;
      } else if (track === "Master's" && !/none\s*\/\s*not applicable/i.test(work)) {
        seeded.masterWorkExperience = work;
      }
    }
    if (track === 'PhD') {
      for (const id of ['researchInterests', 'researchExperience', 'researchProjects', 'publications', 'proposedResearchArea', 'supervisorPreferences'] as const) {
        const value = details[id];
        if (value) seeded[id] = value;
      }
    }
  } else if (track === 'Diploma' || track === 'PG Diploma') {
    if (qualification) seeded.highestQualification = qualification;
    if (details.universityBoard) seeded.qualificationBoardInstitution = details.universityBoard;
    if (details.graduationYear) seeded.qualificationYear = details.graduationYear;
    if (scoreText) seeded.qualificationPercentage = scoreText;
    if (details.relevantSubjects) seeded.relevantSubjects = details.relevantSubjects;
  } else if (qualification) {
    seeded.currentQualificationOther = qualification;
    if (scoreText) seeded.qualificationPercentage = scoreText;
  }
  Object.assign(seeded, seedEnglish(profile));
  return Object.fromEntries(Object.entries(seeded).filter(([, value]) => typeof value === 'string' && value.trim()));
}

/** Create a conditional-onboarding profile from stored or legacy data. */
export function prepareQuestionnaireProfile(
  raw: Partial<StudentProfile> | null | undefined,
  requirements: ProgrammeRequirements = UNKNOWN_REQUIREMENTS,
): StudentProfile {
  const base = emptyQuestionnaireProfile();
  const stored = raw && typeof raw === 'object' ? raw : {};
  const merged: StudentProfile = {
    ...base,
    ...stored,
    services: Array.isArray(stored.services) ? stored.services : [],
    profileFitAnswers: {
      qualification: stored.profileFitAnswers?.qualification ?? base.profileFitAnswers!.qualification,
      academicScore: stored.profileFitAnswers?.academicScore ?? base.profileFitAnswers!.academicScore,
      workExperience: stored.profileFitAnswers?.workExperience ?? base.profileFitAnswers!.workExperience,
      priorities: stored.profileFitAnswers?.priorities ?? base.profileFitAnswers!.priorities,
      englishProficiency: stored.profileFitAnswers?.englishProficiency ?? base.profileFitAnswers!.englishProficiency,
    },
  };
  if (!merged.onboardingAnswers || typeof merged.onboardingAnswers !== 'object') {
    merged.onboardingAnswers = seedAnswersFromProfile(merged);
  } else {
    merged.onboardingAnswers = { ...merged.onboardingAnswers };
  }
  const aligned = sanitiseAcademicTarget(merged);
  if (!usesConditionalOnboarding(aligned)) return aligned;
  return rebuildOnboardingProfile(aligned, requirements);
}

export function normalizeCountryLookupItems(items: unknown[] | null | undefined): string[] {
  const excluded = new Set(['deadline passed', 'search and selection (non-tie-up)']);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(items) ? items : []) {
    const raw = item && typeof item === 'object'
      ? ((item as { name?: unknown }).name ?? (item as { country?: unknown }).country ?? (item as { label?: unknown }).label ?? (item as { value?: unknown }).value)
      : item;
    let name = String(raw ?? '').trim();
    if (!name) continue;
    if (/^netherland$/i.test(name)) name = 'Netherlands';
    if (excluded.has(name.toLowerCase())) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export function allowedPriorities(profile: StudentProfile): string[] {
  const allowed = new Set(QUESTIONNAIRE_PRIORITIES.map((item) => item.value));
  const list = Array.isArray(profile.countryPriorities) ? profile.countryPriorities : [];
  const fromProfile = list.filter((value) => allowed.has(value));
  if (fromProfile.length > 0) return fromProfile;
  const single = profile.profileFitAnswers?.priorities || '';
  return allowed.has(single) ? [single] : [];
}

/**
 * Keep the visible country answer (`location`) and the saved
 * `preferredCountries` array in sync on the questionnaire. Saving only
 * `location` used to leave an older preferred-country array in place, so a
 * student who changed their choice to the UAE could still be matched against
 * the countries they had picked before.
 */
export function applyPreferredCountries(
  profile: StudentProfile,
  countries: string[],
): StudentProfile {
  const clean = [...new Set(
    (Array.isArray(countries) ? countries : [])
      .map((country) => String(country ?? '').trim())
      .filter((country) => Boolean(country) && !/^open to suggestions$/i.test(country) && !/^other/i.test(country)),
  )];
  return {
    ...profile,
    preferredCountries: clean,
    location: clean.length > 0 ? clean.join(', ') : 'Open to suggestions',
  };
}

export function applyPriorities(profile: StudentProfile, priorities: string[]): StudentProfile {
  const allowed = new Set(QUESTIONNAIRE_PRIORITIES.map((item) => item.value));
  const clean = priorities.filter((value, index) => allowed.has(value) && priorities.indexOf(value) === index);
  return {
    ...profile,
    countryPriorities: clean,
    profileFitAnswers: {
      ...(profile.profileFitAnswers || { ...EMPTY_PROFILE_FIT_ANSWERS }),
      priorities: clean[0] || '',
    },
  };
}

export function changeQuestionnaireLevel(
  profile: StudentProfile,
  level: ProgrammeLevel,
  requirements: ProgrammeRequirements = UNKNOWN_REQUIREMENTS,
): StudentProfile {
  if (profile.level === level) return profile;
  // Keep the previous level on the profile passed to the reset helper so it
  // can detect a move into or out of the MBA track.
  return resetAcademicsForLevel({
    ...profile,
    onboardingAnswers: { ...(profile.onboardingAnswers || {}) },
  }, level, requirements);
}

export function computeBudgetINR(
  amountRaw: number | string | null | undefined,
  currency: string,
  rates: Record<string, number> | null | undefined,
): { value: number | null; error: string | null } {
  const amount = Number(amountRaw);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { value: null, error: 'Enter a budget greater than zero.' };
  }
  const code = String(currency || 'INR').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return { value: null, error: 'Choose a valid currency.' };
  if (code === 'INR') return { value: Math.round(amount), error: null };
  const rate = Number(rates?.[code]);
  if (!Number.isFinite(rate) || rate <= 0) {
    return { value: null, error: `Live exchange rate for ${code} is unavailable. Retry exchange rates or choose INR.` };
  }
  return { value: Math.round(amount * rate), error: null };
}

export function getAcademicPageQuestions(
  profile: StudentProfile,
  requirements: ProgrammeRequirements = UNKNOWN_REQUIREMENTS,
): { academic: OnboardingQuestion[]; work: OnboardingQuestion[]; english: OnboardingQuestion[] } {
  const all = getActiveQuestions(profile, requirements);
  return {
    academic: all.filter((question) => question.step === 'qualification'),
    work: all.filter((question) => question.step === 'profile-fit-work'),
    english: all.filter((question) => question.step === 'profile-fit-english'),
  };
}

export interface QuestionnaireSummaryRow {
  label: string;
  value: string;
}
export interface QuestionnaireSummarySection {
  title: string;
  rows: QuestionnaireSummaryRow[];
}

export function validateQuestionnairePage(
  pageId: QuestionnairePageId,
  profile: StudentProfile,
  options: {
    role?: AudienceRole;
    requirements?: ProgrammeRequirements;
    answers?: OnboardingAnswers;
    rates?: Record<string, number> | null;
  } = {},
): string[] {
  const errors: string[] = [];
  const requirements = options.requirements || UNKNOWN_REQUIREMENTS;
  const answers = options.answers || profile.onboardingAnswers || {};
  const role = options.role || 'student';

  if (pageId === 'student') {
    if (role === 'parent') {
      if (!String(profile.parentName || '').trim()) errors.push('Enter the parent or guardian name.');
      if (!String(profile.parentRelationship || '').trim()) errors.push('Enter your relationship to the student.');
    } else if (!String(profile.studentName || '').trim()) {
      errors.push('Enter your name.');
    }
    if (!['India', 'Abroad', 'Both'].includes(String(profile.destination || ''))) {
      errors.push('Choose a study destination.');
    }
    return errors;
  }

  if (pageId === 'studies') {
    if (!profile.course || !COURSES.includes(profile.course)) errors.push('Choose a preferred course or programme.');
    if (!QUESTIONNAIRE_LEVELS.some((item) => item.value === profile.level)) {
      errors.push('Choose an education level: Bachelor’s, Master’s, MBA, Diploma or PhD.');
    }
    return errors;
  }

  if (pageId === 'academic') {
    const questions = getActiveQuestions(profile, requirements);
    for (const question of questions) {
      const raw = answers[question.id];
      if (question.optional && (!raw || !String(raw).trim())) continue;
      const result = validateOnboardingAnswer(question, raw ?? '');
      if (!result.ok) errors.push(`${question.label}: ${result.error}`);
    }
    return errors;
  }

  if (pageId === 'budget') {
    const amount = profile.budgetInput !== '' && profile.budgetInput != null ? profile.budgetInput : (profile.budgetCurrency === 'INR' ? profile.budget : '');
    const amountError = computeBudgetINR(amount, profile.budgetCurrency || 'INR', options.rates);
    if (amountError.error) errors.push(amountError.error);
    return errors;
  }

  if (pageId === 'preferences') {
    if (allowedPriorities(profile).length === 0) {
      errors.push('Choose at least one preference.');
    }
    return errors;
  }

  return errors;
}

/**
 * Copy valid draft answers into the profile using the onboarding engine. Draft
 * text that is still invalid stays in the UI draft so the user can finish it.
 */
export function syncAcademicAnswers(
  profile: StudentProfile,
  requirements: ProgrammeRequirements,
  draft: OnboardingAnswers,
): { profile: StudentProfile; errors: string[] } {
  const errors: string[] = [];
  let next = profile;
  // Two passes cover conditional follow-ups opened by an earlier draft value.
  for (let pass = 0; pass < 2; pass += 1) {
    const questions = getActiveQuestions(next, requirements);
    for (const question of questions) {
      const raw = draft[question.id];
      if (question.optional && (!raw || !String(raw).trim())) continue;
      const validation = validateOnboardingAnswer(question, raw ?? '');
      if (!validation.ok) {
        if (pass === 1) errors.push(`${question.label}: ${validation.error}`);
        continue;
      }
      const current = next.onboardingAnswers?.[question.id] || '';
      if (current === validation.value) continue;
      const applied = applyOnboardingAnswer(next, question.id, validation.value, requirements);
      if (applied.ok) next = applied.profile;
      else if (pass === 1) errors.push(`${question.label}: ${applied.error}`);
    }
  }
  // Ensure optional active questions with no draft value are explicitly skipped
  // so progress and journey helpers treat the step as complete.
  for (const question of getActiveQuestions(next, requirements)) {
    if (!question.optional) continue;
    const raw = draft[question.id];
    if (raw && String(raw).trim()) continue;
    const applied = applyOnboardingAnswer(next, question.id, 'Skip for now', requirements);
    if (applied.ok) next = applied.profile;
  }
  const finalValidation = validateQuestionnairePage('academic', next, { requirements, answers: { ...(next.onboardingAnswers || {}), ...draft } });
  return { profile: next, errors: [...new Set(errors.length ? errors : finalValidation)] };
}

export function finalizeBudgetProfile(
  profile: StudentProfile,
  options: { amount: number | string; currency: string; mode: 'annual' | 'total'; rates: Record<string, number> | null; needsScholarship: boolean; needsLoan: boolean },
): { profile: StudentProfile | null; error: string | null } {
  const { value, error } = computeBudgetINR(options.amount, options.currency, options.rates);
  if (error || value == null) return { profile: null, error: error || 'Enter a valid budget.' };
  const services = new Set(Array.isArray(profile.services) ? profile.services : []);
  if (options.needsLoan) services.add('loan');
  else services.delete('loan');
  return {
    profile: {
      ...profile,
      budgetInput: Number(options.amount),
      budgetCurrency: options.currency,
      budgetMode: options.mode,
      budget: value,
      totalBudget: options.mode === 'total' ? value : profile.totalBudget || '',
      needsScholarship: Boolean(options.needsScholarship),
      services: [...services],
      servicesCompleted: true,
    },
    error: null,
  };
}

export function budgetCurrencySymbol(currency: string): string {
  const symbols: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AUD: 'A$', CAD: 'C$', SGD: 'S$', CHF: 'CHF ', AED: 'AED ' };
  return symbols[currency] || `${currency} `;
}

export function formatINR(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'Information currently unavailable.';
  return `₹${Math.round(value).toLocaleString('en-IN')}`;
}

export function buildQuestionnaireSummary(
  profile: StudentProfile,
  role: AudienceRole,
): QuestionnaireSummarySection[] {
  const answers = profile.onboardingAnswers || {};
  const details = profile.academicDetails || {};
  const academicRows: QuestionnaireSummaryRow[] = [];
  const qualification = profile.academicQualification || details.qualification || details.degreeName || answers.highestQualification || answers.currentQualificationOther || '';
  academicRows.push({ label: 'Previous qualification', value: qualification || 'Not provided' });
  const score = profile.profileFitAnswers?.academicScore || details.percentageOrCgpa || (profile.marks !== '' && profile.marks != null ? `${profile.marks}%` : '');
  academicRows.push({ label: 'Academic score', value: score || 'Not provided' });
  const year = details.graduationYear || profile.passingYear || '';
  if (year) academicRows.push({ label: 'Graduation year', value: String(year) });
  const subjects = details.relevantSubjects || details.class12Subjects || details.specialization || '';
  if (subjects) academicRows.push({ label: 'Relevant subjects', value: subjects });
  const english = profile.profileFitAnswers?.englishProficiency;
  if (english) academicRows.push({ label: 'English proficiency', value: english });
  const work = profile.level === 'MBA'
    ? (profile.profileFitAnswers?.workExperience || details.mbaWorkExperience || '')
    : profile.level === "Master's"
      ? (profile.profileFitAnswers?.workExperience || details.workExperience || '')
      : '';
  if (work) academicRows.push({ label: 'Professional experience', value: work });
  if (profile.level === 'PhD') {
    const research = [answers.researchInterests, answers.proposedResearchArea].filter(Boolean).join(' · ');
    if (research) academicRows.push({ label: 'Research focus', value: research });
  }

  const budgetCurrency = profile.budgetCurrency || 'INR';
  const entered = profile.budgetInput !== '' && profile.budgetInput != null
    ? budgetCurrency === 'INR'
      ? formatINR(Number(profile.budgetInput))
      : `${budgetCurrency} ${Number(profile.budgetInput).toLocaleString('en-IN')}`
    : formatINR(typeof profile.budget === 'number' ? profile.budget : null);
  const converted = budgetCurrency !== 'INR' && typeof profile.budget === 'number'
    ? ` (${formatINR(profile.budget)})`
    : '';
  const priorities = allowedPriorities(profile);
  const priorityLabels = QUESTIONNAIRE_PRIORITIES
    .filter((item) => priorities.includes(item.value))
    .map((item) => item.label);

  const preferred = profile.location && profile.location !== 'Open to suggestions'
    ? profile.location
    : profile.destination === 'India'
      ? 'India (all regions)'
      : 'Open to suggestions';

  return [
    {
      title: 'Student',
      rows: [
        { label: 'Exploring as', value: role === 'parent' ? 'Parent or guardian' : 'Student' },
        ...(role === 'parent' && profile.parentName ? [{ label: 'Parent name', value: profile.parentName }] : []),
        ...(profile.studentName ? [{ label: 'Student name', value: profile.studentName }] : []),
        { label: 'Study destination', value: profile.destination || 'Not provided' },
        { label: 'Preferred countries', value: preferred },
      ],
    },
    {
      title: 'Study plans',
      rows: [
        { label: 'Education level', value: profile.level || 'Not provided' },
        { label: 'Course', value: profile.course || 'Not provided' },
        { label: 'Specialisation', value: profile.specialization || 'Not specified' },
      ],
    },
    {
      title: 'Academics',
      rows: academicRows,
    },
    {
      title: 'Budget and funding',
      rows: [
        { label: 'Budget', value: `${entered}${converted}` },
        { label: 'Budget type', value: profile.budgetMode === 'total' ? 'Total programme budget' : 'Annual budget' },
        { label: 'Scholarship needed', value: profile.needsScholarship ? 'Yes' : 'No' },
        { label: 'Loan information needed', value: Array.isArray(profile.services) && profile.services.includes('loan') ? 'Yes' : 'No' },
      ],
    },
    {
      title: 'Preferences',
      rows: [
        { label: 'Priorities', value: priorityLabels.length ? priorityLabels.join(', ') : 'Not provided' },
      ],
    },
  ];
}
