// ============================================================================
// Academic qualification flow that follows the selected programme level.
// ============================================================================
// The desired programme is identified first (the programme step). These
// helpers then decide which previous qualification and details to ask for:
//   - undergraduate: Class 12 (plus Class 10 where relevant), or the Diploma /
//     Bachelor's-pursuing entry route
//   - postgraduate: Bachelor's degree details (never Class 12 or diploma as
//     the primary entry qualification)
//   - doctoral: Master's degree details; Bachelor's details only when a
//     university's eligibility criteria explicitly ask for them.
// Only the existing profile and academicDetails fields are used, so no
// database schema change is required.

import {
  BACHELOR_DEGREE_OPTIONS,
  MASTER_DEGREE_OPTIONS,
  degreeFieldExamples,
} from './academicDisciplines.ts';
import type { AcademicDetails, ProgrammeLevel, StudentProfile } from '../types';

export type AcademicStage = 'undergraduate' | 'postgraduate' | 'doctoral' | 'unknown';
export type AcademicRoute = 'class12' | 'diploma' | 'bachelor' | 'master' | 'generic';

export type AcademicField =
  | 'qualification'
  | 'degreeName'
  | 'institution'
  | 'graduationStatus'
  | 'graduationYear'
  | 'percentageOrCgpa'
  | 'specialization'
  | 'class10Board'
  | 'class10PassingYear'
  | 'class10Percentage'
  | 'bachelorDegreeName'
  | 'bachelorInstitution'
  | 'bachelorGraduationYear'
  | 'bachelorPercentage';

export interface AcademicFlowOptions {
  /** Ask Class 10 details for the undergraduate Class 12 route (default: true). */
  includeClass10?: boolean;
  /** Ask Bachelor's details for doctoral applicants only when criteria require them. */
  includeBachelorDetails?: boolean;
  /** Optional specific programme name (MBA, MCA, M.Tech, MA, MSc, PhD, ...). */
  programme?: string;
}

export interface AcademicChip {
  label: string;
  value: string;
}

export interface AcademicPrompt {
  field: AcademicField;
  question: string;
  label: string;
  chips: AcademicChip[];
  input?: { type: 'text' | 'number'; placeholder: string; label?: string; submitLabel: string };
  optional?: boolean;
}

export interface AcademicValidationResult {
  valid: boolean;
  value?: string;
  error?: string;
}

export interface AcademicAnswerResult {
  ok: boolean;
  error?: string;
  profile?: StudentProfile;
  complete?: boolean;
  nextField?: AcademicField | null;
}

const POSTGRADUATE_PATTERN = /(^|\b)(mtech|me|mba|mca|msc|ma|mcom|med|mpharm|march|mdes|msw|ms|meng|llm|pgdm|pgdba|pgd|pg diploma|post graduate|postgraduate|master'?s?|master of)\b/i;
const UNDERGRADUATE_PATTERN = /(^|\b)(btech|be|bba|bca|bsc|ba|bcom|bed|bpharm|barch|bdes|bsw|bpt|bms|bfa|bhm|mbbs|llb|bachelor'?s?|bachelor of|undergraduate|diploma|polytechnic)\b/i;
const DOCTORAL_PATTERN = /\b(phd|doctorate|doctoral|doctor of philosophy|dphil|dba|edd|dsc)\b/i;

const CLASS12_BOARD_CHIPS: AcademicChip[] = [
  { label: 'CBSE', value: 'CBSE' },
  { label: 'ICSE / ISC', value: 'ICSE / ISC' },
  { label: 'State Board', value: 'State Board' },
  { label: 'IB', value: 'IB' },
  { label: 'IGCSE', value: 'IGCSE' },
];

const CLASS12_STREAM_CHIPS: AcademicChip[] = [
  { label: 'Science', value: 'Science' },
  { label: 'Commerce', value: 'Commerce' },
  { label: 'Arts / Humanities', value: 'Arts / Humanities' },
  { label: 'Vocational', value: 'Vocational' },
];

const BACHELOR_DEGREE_CHIPS: AcademicChip[] = BACHELOR_DEGREE_OPTIONS.map((value) => ({ label: value, value }));

const MASTER_DEGREE_CHIPS: AcademicChip[] = MASTER_DEGREE_OPTIONS.map((value) => ({ label: value, value }));

const COMPLETION_CHIPS: AcademicChip[] = [
  { label: 'Completed', value: 'Completed' },
  { label: 'Pursuing', value: 'Pursuing' },
];

const OPTIONAL_CHIP: AcademicChip = { label: 'Skip for now', value: 'skip' };

function normalizeProgramme(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\./g, '')
    .replace(/\s+/g, ' ');
}

function inferStageFromProgramme(programme?: string): AcademicStage | null {
  if (!programme || !programme.trim()) return null;
  const text = normalizeProgramme(programme);
  if (DOCTORAL_PATTERN.test(text)) return 'doctoral';
  if (POSTGRADUATE_PATTERN.test(text)) return 'postgraduate';
  if (UNDERGRADUATE_PATTERN.test(text)) return 'undergraduate';
  return null;
}

/** Resolve a specific programme name (MBA, MCA, M.Tech, MA, MSc, PhD, ...) to an education level. */
export function programmeEducationLevel(programme?: string): string | null {
  const stage = inferStageFromProgramme(programme);
  if (stage === 'undergraduate') return "Bachelor's";
  if (stage === 'postgraduate') return "Master's";
  if (stage === 'doctoral') return 'PhD';
  return null;
}

export function programmeStage(programme?: string): AcademicStage | null {
  return inferStageFromProgramme(programme);
}

/** Map a named programme (typed under "Other") to an existing programme level. */
export function levelForProgrammeName(programme: string): ProgrammeLevel {
  const raw = programme.trim();
  if (!raw) return 'Other';
  const text = normalizeProgramme(raw);
  if (/\bmba\b/.test(text)) return 'MBA';
  if (/\bpg\s?diploma\b|\bpgdm\b|\bpgdba\b|\bpgd\b/.test(text)) return 'PG Diploma';
  if (/\bdiploma\b/.test(text) && !/\bpost\s?graduate\b|\bpg\b/.test(text)) return 'Diploma';
  const level = programmeEducationLevel(raw);
  if (level === "Master's" || level === "Bachelor's" || level === 'PhD') return level;
  return 'Other';
}

/** Resolve the selected programme level (and optional programme name) to a stage. */
export function academicStage(level?: string, programme?: string): AcademicStage {
  const raw = (level || '').trim();
  const normalized = normalizeProgramme(raw);
  if (normalized) {
    if (['phd', 'doctorate', 'doctoral'].includes(normalized)) return 'doctoral';
    if (["master's", 'masters', 'master', 'mba', 'pg diploma', 'postgraduate', 'post graduate'].includes(normalized)) {
      return 'postgraduate';
    }
    if (["bachelor's", 'bachelors', 'bachelor', 'diploma', 'undergraduate'].includes(normalized)) {
      return 'undergraduate';
    }
  }
  return inferStageFromProgramme(programme) ?? inferStageFromProgramme(raw) ?? 'unknown';
}

export function isPostgraduateLevel(level?: string, programme?: string): boolean {
  const stage = academicStage(level, programme);
  return stage === 'postgraduate' || stage === 'doctoral';
}

export function isDoctoralLevel(level?: string, programme?: string): boolean {
  return academicStage(level, programme) === 'doctoral';
}

export function isUndergraduateLevel(level?: string, programme?: string): boolean {
  return academicStage(level, programme) === 'undergraduate';
}

export function qualificationOptions(level?: string, programme?: string): AcademicChip[] {
  const stage = academicStage(level, programme);
  if (stage === 'postgraduate') return BACHELOR_DEGREE_CHIPS;
  if (stage === 'doctoral') return MASTER_DEGREE_CHIPS;
  if (stage === 'undergraduate') {
    return [
      { label: 'Class 12', value: 'Class 12' },
      { label: 'Diploma', value: 'Diploma' },
      { label: "Bachelor's (pursuing)", value: "Bachelor's (pursuing)" },
      { label: 'Other', value: 'Other' },
    ];
  }
  return [
    { label: 'Class 12', value: 'Class 12' },
    { label: "Bachelor's Degree", value: "Bachelor's Degree" },
    { label: "Master's Degree", value: "Master's Degree" },
    { label: 'Other', value: 'Other' },
  ];
}

export function qualificationPlaceholder(level?: string, programme?: string): string {
  const stage = academicStage(level, programme);
  if (stage === 'postgraduate') return 'e.g. B.Tech / BBA / B.Com';
  if (stage === 'doctoral') return 'e.g. M.Tech / MSc / MA / MBA';
  if (stage === 'undergraduate') return 'e.g. Class 12 / Diploma / B.Tech (pursuing)';
  return 'e.g. B.Tech / B.Com / Class 12';
}

export function examPlaceholder(level?: string, programme?: string): string {
  const stage = academicStage(level, programme);
  const text = `${level || ''} ${programme || ''}`.toLowerCase();
  const course = text.includes('computer') || text.includes('engineering')
    ? 'engineering'
    : text.includes('medical') || text.includes('medicine') || text.includes('pharm')
      ? 'medical'
      : text.includes('law') || text.includes('llb') || text.includes('legal')
        ? 'law'
        : text.includes('manage') || text.includes('business') || text.includes('mba')
          ? 'management'
          : text.includes('commerce') || text.includes('account')
            ? 'commerce'
            : text.includes('arts') || text.includes('humanities') || text.includes('design')
              ? 'arts'
              : 'general';
  if (stage === 'postgraduate') {
    if (/\bmba\b/.test(text) || course === 'management') return 'e.g. CAT / GMAT / XAT';
    if (course === 'engineering') return 'e.g. GATE / GRE / CUET-PG';
    if (course === 'medical') return 'e.g. NEET-PG / GRE';
    if (course === 'law') return 'e.g. CLAT-PG / LSAT / GRE';
    if (course === 'commerce' || course === 'arts') return 'e.g. CUET-PG / GRE';
    return 'e.g. GATE / GRE / CUET-PG';
  }
  if (stage === 'doctoral') return 'e.g. GATE / GRE / Research test';
  if (stage === 'undergraduate') {
    if (course === 'medical') return 'e.g. NEET / CUET';
    if (course === 'engineering') return 'e.g. JEE / CUET / SAT';
    if (course === 'law') return 'e.g. CLAT / CUET / SAT';
    if (course === 'management') return 'e.g. CUET / IPMAT / SAT';
    if (course === 'arts' || course === 'commerce') return 'e.g. CUET / SAT';
    return 'e.g. CUET / SAT';
  }
  return 'e.g. Class 12 / JEE';
}

export function universityPlaceholder(level?: string, programme?: string): string {
  const stage = academicStage(level, programme);
  if (stage === 'postgraduate' || stage === 'doctoral') return 'e.g. University of Delhi / IIT Bombay';
  if (stage === 'undergraduate') return 'e.g. CBSE / State Board / University of Delhi';
  return 'e.g. Mumbai University / CBSE';
}

export function primaryQualificationLabel(level?: string, programme?: string): string {
  const stage = academicStage(level, programme);
  if (stage === 'postgraduate') return "Bachelor's degree";
  if (stage === 'doctoral') return "Master's degree";
  return 'Current or highest qualification';
}

export function defaultAcademicRoute(stage: AcademicStage): AcademicRoute {
  if (stage === 'postgraduate') return 'bachelor';
  if (stage === 'doctoral') return 'master';
  if (stage === 'undergraduate') return 'class12';
  return 'generic';
}

function looksLikeSchoolOrDiploma(value: string): boolean {
  return /class\s?10|class\s?12|10th|12th|high\s?school|higher\s?secondary|senior\s?secondary|diploma|polytechnic/i.test(value);
}

function looksLikeBachelorDegree(value: string): boolean {
  const text = normalizeProgramme(value);
  return /^(b\.?tech|btech|bba|bca|b\.?sc|bsc|b\.?a|ba|b\.?com|bcom|b\.?ed|bed|b\.?pharm|bpharm|b\.?arch|barch|b\.?des|bdes|bsw|llb|bachelor)/.test(text) || /\bbachelor/.test(text);
}

function looksLikePlaceholderDegree(value: string): boolean {
  return /^(other|not sure|none|n\/?a)$/i.test(value.trim());
}

export function academicRoute(stage: AcademicStage, qualification?: string): AcademicRoute {
  const value = (qualification || '').trim();
  const lower = value.toLowerCase();
  if (stage === 'postgraduate') return 'bachelor';
  if (stage === 'doctoral') return 'master';
  if (stage === 'undergraduate') {
    if (!value) return 'class12';
    if (/^other$/i.test(value)) return 'generic';
    if (/diploma|polytechnic/i.test(lower)) return 'diploma';
    if (looksLikeBachelorDegree(value)) return 'bachelor';
    return 'class12';
  }
  if (/diploma|polytechnic/i.test(lower)) return 'diploma';
  if (/\bmaster|master'?s?|post\s?graduate|\bpg\b|^(mtech|mba|mca|msc|ma|mcom|med|mpharm|march|mdes|msw|ms|meng|llm|pgdm|pgdba|pgd)$/i.test(lower)) {
    return 'master';
  }
  if (looksLikeBachelorDegree(value)) return 'bachelor';
  if (/class\s?12|12th|higher\s?secondary|senior\s?secondary|class\s?10|10th/.test(lower)) return 'class12';
  return 'generic';
}

export function isOptionalAcademicField(field: AcademicField, route: AcademicRoute): boolean {
  if (field === 'class10Board' || field === 'class10PassingYear' || field === 'class10Percentage') return true;
  if (field === 'specialization') return route === 'bachelor' || route === 'master' || route === 'generic';
  return false;
}

/** Build the list of detail fields for a route. The primary qualification is asked first. */
export function getAcademicFieldPlan(
  stage: AcademicStage,
  route: AcademicRoute,
  options: AcademicFlowOptions = {},
): AcademicField[] {
  if (route === 'class12') {
    const fields: AcademicField[] = ['specialization', 'institution', 'graduationYear', 'percentageOrCgpa'];
    if (options.includeClass10 !== false) fields.push('class10Board', 'class10PassingYear', 'class10Percentage');
    return fields;
  }
  if (route === 'diploma') return ['specialization', 'institution', 'graduationYear', 'percentageOrCgpa'];
  if (route === 'bachelor') {
    // A postgraduate applicant only needs the completion year for their
    // previous Bachelor's degree. Institution and completed/pursuing status
    // are only relevant when the Bachelor's degree itself is the qualification
    // being collected (an undergraduate applicant).
    if (stage === 'postgraduate') {
      return ['graduationYear', 'percentageOrCgpa', 'specialization'];
    }
    return ['institution', 'graduationStatus', 'graduationYear', 'percentageOrCgpa', 'specialization'];
  }
  if (route === 'master') {
    const fields: AcademicField[] = ['institution', 'graduationStatus', 'graduationYear', 'percentageOrCgpa', 'specialization'];
    if (options.includeBachelorDetails) {
      fields.push('bachelorDegreeName', 'bachelorInstitution', 'bachelorGraduationYear', 'bachelorPercentage');
    }
    return fields;
  }
  // Unknown stage/route: ask the generic higher-education qualification details.
  return ['institution', 'graduationStatus', 'graduationYear', 'percentageOrCgpa', 'specialization'];
}

export function getAcademicQuestionPlan(
  profile: StudentProfile,
  options: AcademicFlowOptions = {},
): AcademicField[] {
  if (profile.qualificationSkipped) return [];
  const stage = academicStage(profile.level, options.programme);
  const primary = (profile.academicQualification || profile.academicDetails?.qualification || '').trim();
  if (!primary) return ['qualification'];
  const route = academicRoute(stage, primary);
  const fields = getAcademicFieldPlan(stage, route, options);
  if ((route === 'bachelor' || route === 'master') && !profile.academicDetails?.degreeName) {
    fields.unshift('degreeName');
  }
  return fields;
}

export function getAcademicFieldValue(profile: StudentProfile, field: AcademicField): string {
  const details = profile.academicDetails ?? {};
  switch (field) {
    case 'qualification':
      return (profile.academicQualification || details.qualification || '').trim();
    case 'degreeName':
      return (details.degreeName || '').trim();
    case 'institution':
      return (details.universityBoard || '').trim();
    case 'graduationStatus':
      return (details.graduationStatus || '').trim();
    case 'graduationYear':
      return (details.graduationYear || '').trim();
    case 'percentageOrCgpa':
      return (details.percentageOrCgpa || '').trim();
    case 'specialization':
      return (details.specialization || '').trim();
    case 'class10Board':
      return (details.class10Board || '').trim();
    case 'class10PassingYear':
      return (details.class10PassingYear || '').trim();
    case 'class10Percentage':
      return (details.class10Percentage || '').trim();
    case 'bachelorDegreeName':
      return (details.bachelorDegreeName || '').trim();
    case 'bachelorInstitution':
      return (details.bachelorInstitution || '').trim();
    case 'bachelorGraduationYear':
      return (details.bachelorGraduationYear || '').trim();
    case 'bachelorPercentage':
      return (details.bachelorPercentage || '').trim();
  }
}

export function getNextAcademicQuestion(
  profile: StudentProfile,
  options: AcademicFlowOptions = {},
): AcademicField | null {
  return getAcademicQuestionPlan(profile, options).find((field) => !getAcademicFieldValue(profile, field)) ?? null;
}

export function isAcademicQualificationComplete(
  profile: StudentProfile,
  options: AcademicFlowOptions = {},
): boolean {
  if (profile.qualificationSkipped) return true;
  if (!profile.academicQualification && !profile.academicDetails?.qualification) return false;
  // Profiles saved before this adaptive flow only have a qualification label.
  // Keep them complete so resuming never re-asks the whole academic history.
  if (!profile.academicDetails) return true;
  return getNextAcademicQuestion(profile, options) === null;
}

export function academicScoreLabel(
  profile: StudentProfile,
  options: AcademicFlowOptions = {},
): string {
  const stage = academicStage(profile.level, options.programme);
  const primary = profile.academicQualification || profile.academicDetails?.qualification || '';
  const route = academicRoute(stage, primary);
  if (route === 'class12') return 'Class 12';
  if (route === 'diploma') return 'Diploma';
  if (route === 'bachelor') return "Bachelor's degree";
  if (route === 'master') return "Master's degree";
  return primary ? 'Qualification' : 'academic';
}

function routeKind(stage: AcademicStage, route: AcademicRoute): string {
  if (route === 'class12') return 'Class 12';
  if (route === 'diploma') return 'Diploma';
  if (route === 'bachelor') return "Bachelor's degree";
  if (route === 'master') return "Master's degree";
  return stage === 'undergraduate' ? 'qualification' : 'qualification';
}

function optionalChips(chips: AcademicChip[], optional: boolean): AcademicChip[] {
  return optional ? [...chips, OPTIONAL_CHIP] : chips;
}

function boardChips(optional: boolean): AcademicChip[] {
  return optionalChips(CLASS12_BOARD_CHIPS, optional);
}

function inputMeta(type: 'text' | 'number', placeholder: string): NonNullable<AcademicPrompt['input']> {
  return { type, placeholder, submitLabel: 'Continue' };
}

export function academicPrompt(
  profile: StudentProfile,
  field: AcademicField,
  role: 'student' | 'parent' = 'student',
  options: AcademicFlowOptions = {},
): AcademicPrompt {
  const stage = academicStage(profile.level, options.programme);
  const details = profile.academicDetails ?? {};
  const primary = (profile.academicQualification || details.qualification || '').trim();
  const route = academicRoute(stage, primary);
  const kind = routeKind(stage, route);
  const isParent = role === 'parent';
  const your = isParent ? "your student's" : 'your';
  const their = isParent ? 'their' : 'your';
  const they = isParent ? 'your student' : 'you';
  const are = isParent ? 'is your student' : 'are you';
  const have = isParent ? 'has your student' : 'have you';
  const did = isParent ? 'did your student' : 'did you';
  const doThey = isParent ? 'they' : 'you';
  const pursuing = /pursu|ongoing|current/i.test(details.graduationStatus || '') || /pursu/i.test(primary);
  const optional = isOptionalAcademicField(field, route);

  switch (field) {
    case 'qualification': {
      const question =
        stage === 'postgraduate' && (profile.level === 'MBA' || options.programme === 'MBA')
          ? "Most MBA programmes require a completed Bachelor's degree. To understand your eligibility, please tell me about your previous qualification."
          : stage === 'postgraduate'
            ? "Most postgraduate programmes require a previous Bachelor's degree. Please share your previous qualification so I can assess your admission eligibility."
            : stage === 'doctoral'
              ? `What is ${your} current or completed Master's degree?`
              : `What is ${your} current or highest qualification?`;
      return {
        field,
        question,
        label: primaryQualificationLabel(profile.level, options.programme),
        chips: qualificationOptions(profile.level, options.programme),
        input: inputMeta('text', qualificationPlaceholder(profile.level, options.programme)),
      };
    }
    case 'degreeName':
      return {
        field,
        question:
          route === 'master'
            ? `Which Master's degree ${are} ${they} pursuing or ${have} completed?`
            : `Which Bachelor's degree ${are} ${they} pursuing or ${have} completed?`,
        label: 'Degree name',
        chips: route === 'master' ? MASTER_DEGREE_CHIPS : BACHELOR_DEGREE_CHIPS,
        input: inputMeta('text', route === 'master' ? 'e.g. M.Tech / MSc / MA / MBA' : 'e.g. B.Tech / BBA / B.Com'),
      };
    case 'institution': {
      const question =
        route === 'class12'
          ? `Which board did ${they} pass Class 12 from (or will ${they} appear from)?`
          : route === 'diploma'
            ? `Which institution is ${your} Diploma from (or will it be from)?`
            : route === 'bachelor'
              ? `Which university or college awarded ${your} Bachelor's degree (or will award it)?`
              : route === 'master'
                ? `Which university or college awarded ${your} Master's degree (or will award it)?`
                : `Which institution or board awarded ${your} qualification?`;
      const label =
        route === 'class12'
          ? 'Class 12 board'
          : route === 'diploma'
            ? 'Diploma institution'
            : route === 'bachelor' || route === 'master'
              ? 'University / college'
              : 'Institution / board';
      const placeholder =
        route === 'class12'
          ? 'e.g. CBSE, ICSE / ISC, or State Board'
          : route === 'diploma'
            ? 'e.g. Government Polytechnic, Pune'
            : route === 'bachelor' || route === 'master'
              ? 'e.g. University of Delhi / IIT Bombay'
              : 'e.g. University of Delhi / CBSE';
      return {
        field,
        question,
        label,
        chips: route === 'class12' ? boardChips(false) : [],
        input: inputMeta('text', placeholder),
      };
    }
    case 'graduationStatus': {
      const question =
        route === 'master'
          ? `Is ${your} Master's degree completed, or ${isParent ? 'is' : 'are'} ${they} currently pursuing it?`
          : route === 'bachelor'
            ? `Is ${your} Bachelor's degree completed, or ${isParent ? 'is' : 'are'} ${they} currently pursuing it?`
            : `Is ${your} qualification completed, or ${isParent ? 'is' : 'are'} ${they} currently pursuing it?`;
      return {
        field,
        question,
        label: route === 'master' ? 'Completion status' : 'Graduation status',
        chips: COMPLETION_CHIPS,
        input: inputMeta('text', 'Completed or Pursuing'),
      };
    }
    case 'graduationYear': {
      const question =
        route === 'class12'
          ? `In which year did ${they} pass ${their} Class 12 (or when will ${they} appear)?`
          : route === 'diploma'
            ? `In which year did ${they} pass ${their} Diploma (or when will ${they} complete it)?`
            : route === 'bachelor' && stage === 'postgraduate'
              ? `In which year was ${your} Bachelor's degree completed, or when do ${doThey} expect to complete it?`
              : pursuing
                ? `In which year is ${your} ${kind} expected to be completed?`
                : `In which year did ${they} complete ${their} ${kind}?`;
      const postgraduateBachelor = route === 'bachelor' && stage === 'postgraduate';
      const label =
        route === 'class12'
          ? 'Class 12 passing year'
          : route === 'diploma'
            ? 'Diploma passing year'
            : route === 'bachelor'
              ? postgraduateBachelor
                ? "Bachelor's graduation year"
                : pursuing ? 'Expected graduation year' : 'Graduation year'
              : route === 'master'
                ? pursuing ? 'Expected completion year' : 'Completion year'
                : 'Passing / completion year';
      return {
        field,
        question,
        label,
        chips: [],
        input: inputMeta('text', postgraduateBachelor || !pursuing ? 'e.g. 2025' : 'e.g. 2027'),
      };
    }
    case 'percentageOrCgpa': {
      const question =
        route === 'class12'
          ? `What is ${your} Class 12 percentage or marks?`
          : pursuing
            ? `What is ${your} current or expected ${kind} percentage or CGPA?`
            : `What is ${your} ${kind} percentage or CGPA?`;
      const label =
        route === 'class12'
          ? 'Class 12 percentage / marks'
          : route === 'diploma'
            ? 'Diploma percentage / CGPA'
            : route === 'bachelor'
              ? "Bachelor's degree percentage / CGPA"
              : route === 'master'
                ? "Master's degree percentage / CGPA"
                : 'Percentage / CGPA';
      return {
        field,
        question,
        label,
        chips: [],
        input: inputMeta('text', route === 'class12' ? 'e.g. 82%' : 'e.g. 82% or 8.2 CGPA'),
      };
    }
    case 'specialization': {
      const degree = route === 'bachelor' || route === 'master'
        ? (details.degreeName || primary)
        : '';
      const examples = degreeFieldExamples(degree);
      const baseQuestion =
        route === 'class12'
          ? `Which stream ${are} ${they} studying or ${did} ${they} study in Class 12?`
          : route === 'diploma'
            ? `What is ${your} Diploma specialisation or branch?`
            : route === 'bachelor'
              ? `What is ${your} undergraduate discipline or specialisation?`
              : route === 'master'
                ? `What is ${your} postgraduate specialisation?`
                : `What is ${your} stream, discipline, or specialisation?`;
      const question = examples.length > 0
        ? `${baseQuestion} For example: ${examples.slice(0, 6).join(', ')}.`
        : baseQuestion;
      const label =
        route === 'class12'
          ? 'Class 12 stream'
          : route === 'diploma'
            ? 'Diploma specialisation / branch'
            : route === 'bachelor'
              ? 'Undergraduate discipline / specialisation'
              : route === 'master'
                ? 'Postgraduate specialisation'
                : 'Stream / discipline / specialisation';
      const chips =
        route === 'class12'
          ? CLASS12_STREAM_CHIPS
          : examples.map((example) => ({ label: example, value: example }));
      return {
        field,
        question,
        label,
        chips: optionalChips(chips, optional),
        input: inputMeta('text', examples.length > 0 ? `e.g. ${examples.slice(0, 3).join(' / ')}` : 'Type your specialisation'),
        optional,
      };
    }
    case 'class10Board':
      return {
        field,
        question: `Which board did ${they} pass Class 10 from?`,
        label: 'Class 10 board',
        chips: boardChips(true),
        input: inputMeta('text', 'e.g. CBSE, ICSE, or State Board'),
        optional: true,
      };
    case 'class10PassingYear':
      return {
        field,
        question: `In which year did ${they} pass Class 10?`,
        label: 'Class 10 passing year',
        chips: [OPTIONAL_CHIP],
        input: inputMeta('text', 'e.g. 2022'),
        optional: true,
      };
    case 'class10Percentage':
      return {
        field,
        question: `What was ${your} Class 10 percentage or marks?`,
        label: 'Class 10 percentage / marks',
        chips: [OPTIONAL_CHIP],
        input: inputMeta('text', 'e.g. 88%'),
        optional: true,
      };
    case 'bachelorDegreeName':
      return {
        field,
        question: `Which Bachelor's degree ${are} ${they} pursuing or ${have} completed?`,
        label: "Bachelor's degree",
        chips: BACHELOR_DEGREE_CHIPS,
        input: inputMeta('text', 'e.g. B.Tech / BBA / B.Com'),
      };
    case 'bachelorInstitution':
      return {
        field,
        question: `Which university or college awarded ${your} Bachelor's degree (or will award it)?`,
        label: "Bachelor's university / college",
        chips: [],
        input: inputMeta('text', 'e.g. University of Delhi / IIT Bombay'),
      };
    case 'bachelorGraduationYear':
      return {
        field,
        question: `In which year did ${they} complete, or expect to complete, ${their} Bachelor's degree?`,
        label: "Bachelor's graduation year",
        chips: [],
        input: inputMeta('text', 'e.g. 2021'),
      };
    case 'bachelorPercentage':
      return {
        field,
        question: `What was, or is expected to be, ${your} Bachelor's degree percentage or CGPA?`,
        label: "Bachelor's percentage / CGPA",
        chips: [],
        input: inputMeta('text', 'e.g. 82% or 8.2 CGPA'),
      };
  }
}

/** Parse a percentage or CGPA answer without inventing a CGPA-to-percentage conversion. */
export function parseAcademicScore(value: string): { numeric: number | null; isCgpa: boolean; percent: number | null } {
  const raw = (value || '').trim();
  if (!raw) return { numeric: null, isCgpa: false, percent: null };
  const match = raw.match(/(\d{1,3}(?:\.\d+)?)/);
  if (!match) return { numeric: null, isCgpa: /cgpa/i.test(raw), percent: null };
  const numeric = parseFloat(match[1]);
  const isCgpa = /cgpa|grade\s?point|\/\s*10|out\s+of\s+10/i.test(raw) || (!/%/.test(raw) && numeric <= 10);
  return { numeric, isCgpa, percent: isCgpa ? null : numeric };
}

/** Return a percentage for recommendation scoring when one was provided. */
export function academicScorePercent(profile: StudentProfile): number | null {
  const parsed = parseAcademicScore(profile.academicDetails?.percentageOrCgpa || '');
  if (parsed.percent !== null && parsed.percent > 0) return parsed.percent;
  const marks = Number(profile.marks);
  return Number.isFinite(marks) && marks > 0 ? marks : null;
}

function isSkipValue(value: string): boolean {
  return /^(skip|skip for now|prefer not to share|not sure)$/i.test(value.trim());
}

function requiredMessage(
  field: AcademicField,
  stage: AcademicStage,
  route: AcademicRoute,
  profile: StudentProfile,
  role: 'student' | 'parent' = 'student',
): string {
  const your = role === 'parent' ? "your student's" : 'your';
  const kind = routeKind(stage, route);
  switch (field) {
    case 'qualification':
      if (stage === 'postgraduate') return `Enter ${your} current or completed Bachelor's degree (for example, B.Tech, BBA, or B.Com).`;
      if (stage === 'doctoral') return `Enter ${your} current or completed Master's degree (for example, M.Tech, MSc, MA, or MBA).`;
      return `Enter ${your} current or highest qualification.`;
    case 'degreeName':
      return route === 'master'
        ? `Enter the name of ${your} Master's degree (for example, M.Tech, MSc, MA, or MBA).`
        : `Enter the name of ${your} Bachelor's degree (for example, B.Tech, BBA, or B.Com).`;
    case 'institution':
      if (route === 'class12') return `Enter ${your} Class 12 board.`;
      if (route === 'diploma') return `Enter ${your} Diploma institution.`;
      if (route === 'bachelor') return `Enter ${your} Bachelor's degree university or college.`;
      if (route === 'master') return `Enter ${your} Master's degree university or college.`;
      return `Enter ${your} institution or board.`;
    case 'graduationStatus':
      return `Choose whether ${your} ${kind} is Completed or Pursuing.`;
    case 'graduationYear': {
      const label = academicPrompt(profile, field, role).label.toLowerCase();
      return `Enter ${your} ${label} (for example, 2025).`;
    }
    case 'percentageOrCgpa': {
      const label = academicPrompt(profile, field, role).label.toLowerCase();
      return `Enter ${your} ${label} (for example, 82% or 8.2 CGPA).`;
    }
    case 'specialization':
      return `Enter ${your} ${academicPrompt(profile, field, role).label.toLowerCase()}.`;
    case 'class10Board':
      return `Enter ${your} Class 10 board.`;
    case 'class10PassingYear':
      return `Enter ${your} Class 10 passing year (for example, 2022).`;
    case 'class10Percentage':
      return `Enter ${your} Class 10 percentage or marks (for example, 88%).`;
    case 'bachelorDegreeName':
      return `Enter the name of ${your} Bachelor's degree.`;
    case 'bachelorInstitution':
      return `Enter the university or college that awarded ${your} Bachelor's degree.`;
    case 'bachelorGraduationYear':
      return `Enter ${your} Bachelor's degree graduation year (for example, 2021).`;
    case 'bachelorPercentage':
      return `Enter ${your} Bachelor's degree percentage or CGPA (for example, 82% or 8.2 CGPA).`;
  }
}

export function validateAcademicAnswer(
  profile: StudentProfile,
  field: AcademicField,
  rawAnswer: string,
  options: AcademicFlowOptions = {},
  role: 'student' | 'parent' = 'student',
): AcademicValidationResult {
  const value = rawAnswer.trim();
  const stage = academicStage(profile.level, options.programme);
  const primary = (profile.academicQualification || profile.academicDetails?.qualification || '').trim();
  const route = field === 'qualification' ? academicRoute(stage, value) : academicRoute(stage, primary);
  const optional = isOptionalAcademicField(field, route);
  const kind = routeKind(stage, route);

  if (!value) {
    return optional
      ? { valid: true, value: 'Prefer not to share' }
      : { valid: false, error: requiredMessage(field, stage, route, profile, role) };
  }
  if (isSkipValue(value)) {
    return optional
      ? { valid: true, value: 'Prefer not to share' }
      : { valid: false, error: requiredMessage(field, stage, route, profile, role) };
  }

  if (field === 'qualification') {
    if (value.length > 120) return { valid: false, error: 'Keep the qualification name under 120 characters.' };
    if (stage === 'postgraduate') {
      if (looksLikeSchoolOrDiploma(value) || looksLikePlaceholderDegree(value)) {
        return {
          valid: false,
          error: "Enter your Bachelor's degree (for example, B.Tech, BBA, or B.Com). Class 12 or a diploma is not a postgraduate entry qualification.",
        };
      }
    }
    if (stage === 'doctoral') {
      if (looksLikeSchoolOrDiploma(value) || looksLikeBachelorDegree(value) || looksLikePlaceholderDegree(value)) {
        return {
          valid: false,
          error: "Enter your Master's degree (for example, M.Tech, MSc, MA, or MBA). A bachelor's degree or school qualification is not the primary qualification for a PhD.",
        };
      }
    }
    return { valid: true, value };
  }

  if (field === 'degreeName') {
    if (value.length > 120) return { valid: false, error: 'Keep the degree name under 120 characters.' };
    if (looksLikePlaceholderDegree(value) || looksLikeSchoolOrDiploma(value)) {
      return { valid: false, error: requiredMessage(field, stage, route, profile, role) };
    }
    if (route === 'master' && looksLikeBachelorDegree(value)) {
      return { valid: false, error: "Enter the name of your Master's degree (for example, M.Tech, MSc, MA, or MBA)." };
    }
    return { valid: true, value };
  }

  if (field === 'institution') {
    if (value.length > 150) return { valid: false, error: 'Keep the institution or board name under 150 characters.' };
    return { valid: true, value };
  }

  if (field === 'graduationStatus') {
    if (/complete|completed|finished|done/i.test(value)) return { valid: true, value: 'Completed' };
    if (/pursu|ongoing|current|studying/i.test(value)) return { valid: true, value: 'Pursuing' };
    return { valid: false, error: `Choose whether ${role === 'parent' ? "your student's" : 'your'} ${kind} is Completed or Pursuing.` };
  }

  if (field === 'graduationYear' || field === 'class10PassingYear' || field === 'bachelorGraduationYear') {
    const year = value.match(/\b(19[5-9]\d|20[0-4]\d)\b/);
    if (!year) {
      const prompt = academicPrompt(profile, field, role, options);
      return { valid: false, error: `Enter a valid ${prompt.label.toLowerCase()} (for example, 2025).` };
    }
    return { valid: true, value: year[1] };
  }

  if (field === 'percentageOrCgpa' || field === 'class10Percentage' || field === 'bachelorPercentage') {
    const prompt = academicPrompt(profile, field, role, options);
    const parsed = parseAcademicScore(value);
    if (parsed.numeric === null) {
      return { valid: false, error: `Enter a valid ${prompt.label.toLowerCase()} (for example, 82% or 8.2 CGPA).` };
    }
    if (parsed.isCgpa) {
      if (parsed.numeric < 0 || parsed.numeric > 10) {
        return { valid: false, error: `Enter a CGPA between 0 and 10 for ${prompt.label.toLowerCase()}.` };
      }
    } else if (parsed.numeric < 0 || parsed.numeric > 100) {
      return { valid: false, error: `Enter a percentage between 0 and 100 for ${prompt.label.toLowerCase()}.` };
    }
    return { valid: true, value };
  }

  if (field === 'specialization') {
    if (value.length > 150) return { valid: false, error: 'Keep the specialisation name under 150 characters.' };
    return { valid: true, value };
  }

  return { valid: true, value };
}

function emptyProfileFitAnswers() {
  return { qualification: '', academicScore: '', workExperience: '', priorities: '', englishProficiency: '' };
}

/** Apply one validated academic answer while keeping every other profile field. */
export function answerAcademicQuestion(
  profile: StudentProfile,
  field: AcademicField,
  rawAnswer: string,
  options: AcademicFlowOptions = {},
  role: 'student' | 'parent' = 'student',
): AcademicAnswerResult {
  const validation = validateAcademicAnswer(profile, field, rawAnswer, options, role);
  if (!validation.valid || validation.value === undefined) {
    return { ok: false, error: validation.error || 'Enter a valid academic detail.' };
  }
  const value = validation.value;
  const stage = academicStage(profile.level, options.programme);
  const details: AcademicDetails = { ...(profile.academicDetails ?? {}) };
  const fit = { ...emptyProfileFitAnswers(), ...(profile.profileFitAnswers ?? {}) };
  const nextProfile: StudentProfile = { ...profile, academicDetails: details };

  if (field === 'qualification') {
    const previousQualification = String(
      profile.academicQualification || details.qualification || details.degreeName || '',
    ).trim();
    if (previousQualification && previousQualification.toLowerCase() !== value.toLowerCase()) {
      // A different qualification can change the route (for example Class 12
      // to B.Tech), so a discipline collected for the old route is no longer
      // dependable. Ask it again with the new route's examples.
      delete details.specialization;
    }
    nextProfile.academicQualification = value;
    nextProfile.qualificationSkipped = false;
    fit.qualification = value;
    details.qualification =
      stage === 'postgraduate'
        ? "Bachelor's Degree"
        : stage === 'doctoral'
          ? "Master's Degree"
          : stage === 'undergraduate' && /bachelor/i.test(value)
            ? "Bachelor's Degree"
            : value;
    if (stage === 'postgraduate' || stage === 'doctoral') details.degreeName = value;
    if (stage === 'undergraduate' && /bachelor/i.test(value) && /pursu|ongoing|current/i.test(value)) {
      details.graduationStatus = 'Pursuing';
    }
  } else if (field === 'degreeName') {
    if (details.degreeName && details.degreeName.toLowerCase() !== value.toLowerCase()) {
      delete details.specialization;
    }
    details.degreeName = value;
  } else if (field === 'institution') {
    details.universityBoard = value;
  } else if (field === 'graduationStatus') {
    details.graduationStatus = value;
  } else if (field === 'graduationYear') {
    details.graduationYear = value;
    nextProfile.passingYear = value;
  } else if (field === 'percentageOrCgpa') {
    details.percentageOrCgpa = value;
    const parsed = parseAcademicScore(value);
    nextProfile.marks = parsed.percent !== null ? parsed.percent : '';
    nextProfile.extractedMarks = parsed.percent !== null ? parsed.percent : '';
    nextProfile.marksVerified = true;
    nextProfile.marksUploaded = false;
    nextProfile.scorecardSkipped = false;
    fit.academicScore = value;
  } else if (field === 'specialization') {
    details.specialization = value;
  } else if (field === 'class10Board') {
    details.class10Board = value;
  } else if (field === 'class10PassingYear') {
    details.class10PassingYear = value;
  } else if (field === 'class10Percentage') {
    details.class10Percentage = value;
  } else if (field === 'bachelorDegreeName') {
    details.bachelorDegreeName = value;
  } else if (field === 'bachelorInstitution') {
    details.bachelorInstitution = value;
  } else if (field === 'bachelorGraduationYear') {
    details.bachelorGraduationYear = value;
  } else if (field === 'bachelorPercentage') {
    details.bachelorPercentage = value;
  }

  nextProfile.profileFitAnswers = fit;
  const nextField = getNextAcademicQuestion(nextProfile, options);
  return {
    ok: true,
    profile: nextProfile,
    complete: isAcademicQualificationComplete(nextProfile, options),
    nextField,
  };
}
