// ============================================================================
// ASK JUNO — university recommendation engine (API-only)
// ============================================================================
// Recommends only colleges returned by the live provider. Every reason and
// gap comes from API fields or the student's own answers. Missing API data is
// reported as "Information currently unavailable." and never replaced.
//
// The preference-fit score is for ordering only. It is NOT an admission
// probability. A match percentage is shown only when the API returns enough
// verified requirement and cost data to support it.
// ============================================================================

import { collegeMatchesLocation, displayUniversityName, feeInINR } from '../data.ts';
import { convertToINR, getLiveFxRates } from './fx.ts';
import { INFORMATION_UNAVAILABLE } from './countryRecommendation.ts';
import { applyUniversityPriorityOrder } from './universityRanking.ts';
import { onboardingTrack } from './onboardingEngine.ts';
import type {
  BudgetStatus,
  College,
  CollegeCourse,
  EligibilityCheck,
  ProgrammeEligibilityResult,
  ProgrammeEligibilityStatus,
  ProgrammeLevel,
  Recommendation,
  RiskCategory,
  StudentProfile,
} from '../types.ts';

const STATUS_LABEL: Record<ProgrammeEligibilityStatus, string> = {
  eligible: 'Meets published API requirements',
  potentially_eligible: 'Potentially eligible — some requirements not published',
  missing_eligibility_information: 'Missing eligibility information',
  does_not_meet_published_requirements: 'Does not meet published requirements',
  not_eligible: 'Not eligible for this pathway',
};

const BUDGET_LABEL: Record<BudgetStatus, string> = {
  within_budget: 'Within budget',
  potentially_within_budget_with_funding: 'Potentially within budget with funding',
  above_budget: 'Above budget',
  insufficient_cost_information: 'Insufficient cost information',
};

const STATUS_ORDER: Record<ProgrammeEligibilityStatus, number> = {
  eligible: 0,
  potentially_eligible: 1,
  missing_eligibility_information: 2,
  does_not_meet_published_requirements: 3,
  not_eligible: 4,
};

/**
 * Categorise a college by how the student's marks compare to the cutoff.
 * Only used when the API provides a real cutoff. It is not an admission chance.
 */
export function categoriseRisk(
  college: College,
  level: ProgrammeLevel,
  marks: number,
): RiskCategory {
  const required = college.cutoff[level] ?? 0;
  if (required <= 0) return 'Target';
  const diff = marks - required;
  if (diff >= 3) return 'Safe';
  if (diff >= 0) return 'Target';
  return 'Ambitious';
}

function parseNumber(text: string | null | undefined): number | null {
  if (!text) return null;
  const match = String(text).match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

function parseIeltsRequirement(text: string | null | undefined): number | null {
  if (!text) return null;
  const explicit = String(text).match(/(?:ielts[^0-9]{0,12})(\d(?:\.\d)?)/i);
  const fallback = explicit ? explicit[1] : text.match(/\b(\d(?:\.\d)?)\b/)?.[1];
  const value = fallback ? Number(fallback) : null;
  return value != null && value >= 4 && value <= 9 ? value : null;
}

function studentEnglish(profile: StudentProfile): { test: string; score: number | null; raw: string } {
  const answers = profile.onboardingAnswers || {};
  const test = String(answers.englishTest || profile.academicDetails?.englishTest || '').trim();
  const rawScore = String(
    answers.englishScore && answers.englishScore !== 'Skip for now'
      ? answers.englishScore
      : profile.academicDetails?.englishScore || '',
  ).trim();
  return { test, score: parseNumber(rawScore), raw: rawScore };
}

function isFresher(profile: StudentProfile): boolean {
  const raw = String(
    profile.onboardingAnswers?.mbaWorkExperience
    || profile.onboardingAnswers?.masterWorkExperience
    || profile.profileFitAnswers?.workExperience
    || '',
  ).trim();
  if (!raw || raw === 'Skip for now') return true;
  return /fresher|no experience|less than 1|none/i.test(raw);
}

export type CourseRelevance = 'specialisation' | 'course' | 'level' | 'unknown' | 'none';
export type CourseLevelStatus = 'match' | 'mismatch' | 'unknown';

const KNOWN_COURSE_CATEGORIES = new Set([
  'Engineering',
  'Computer Science',
  'Management',
  'Medical',
  'Arts',
  'Commerce',
  'Science',
  'Law',
]);

// The same category order as the MeetUniversity mapper. The first match wins,
// so "Data Science" stays Computer Science rather than being reduced to the
// generic "science" token.
const COURSE_CATEGORY_PATTERNS: [string, RegExp][] = [
  ['Computer Science', /computer|software|data|cyber|information technology|\bai\b|artificial intelligence|machine learning|computing/i],
  ['Engineering', /engineering|mechanical|civil|electrical|aerospace|robotic/i],
  ['Medical', /medicine|medical|nursing|health|pharma|biolog/i],
  ['Law', /law|legal/i],
  ['Management', /business|management|mba|finance|marketing|econom|account/i],
  ['Commerce', /commerce/i],
  ['Science', /physics|chemistry|math|statistic|\bscience\b/i],
  ['Arts', /art\b|design|media|humanit|journal|music/i],
];

function courseCategory(text: string): string {
  for (const [category, pattern] of COURSE_CATEGORY_PATTERNS) {
    if (pattern.test(text)) return category;
  }
  return '';
}

function normalizedLevelFamily(course: CollegeCourse): string {
  const name = String(course.name || '');
  const raw = String(course.level || '').trim();
  if (/^pg diploma$|post.?graduate diploma|^pgdm$/i.test(raw) || /\bpg\s?diploma\b|post.?graduate diploma/i.test(name)) {
    return 'pgdip';
  }
  if (/^phd$|doctorate|doctoral/i.test(raw) || /\bph\.?\s?d\b|doctorate|doctoral|doctor of philosophy/i.test(name)) {
    return 'phd';
  }
  if (/^mba$/i.test(raw) || /\bmba\b|master of business administration/i.test(name)) return 'mba';
  if (/^master'?s?$|^pg$|post.?graduate|master/i.test(raw) || /\bmaster|masters|\bmsc\b|\bm\.?tech\b|\bmca\b|\bma\b/i.test(name)) {
    return 'master';
  }
  if (/^bachelor'?s?$|^ug$|under.?graduate|bachelor/i.test(raw) || /\bbachelor|\bb\.?tech\b|\bbsc\b|\bbca\b|\bbba\b|\bba\b|undergraduate/i.test(name)) {
    return 'bachelor';
  }
  if (/^diploma$|certificate/i.test(raw) || /\bdiploma\b|\bcertificate\b/i.test(name)) return 'diploma';
  return '';
}

function selectedLevelFamily(level: ProgrammeLevel | ''): string {
  const text = String(level || '').trim().toLowerCase();
  if (!text) return '';
  if (/^mba$/.test(text)) return 'mba';
  if (/ph\.?d|doctor/.test(text)) return 'phd';
  if (/pg diploma/.test(text)) return 'pgdip';
  if (/master|post.?graduate/.test(text)) return 'master';
  if (/bachelor|under.?graduate/.test(text)) return 'bachelor';
  if (/diploma|certificate/.test(text)) return 'diploma';
  return '';
}

/**
 * Strict level evaluation. An absent level is NOT treated as Master's; the
 * level is inferred only when the programme name is unmistakable. This keeps
 * unknown eligibility separate from a confirmed level mismatch.
 */
export function courseLevelStatus(course: CollegeCourse, level: ProgrammeLevel | ''): CourseLevelStatus {
  const target = selectedLevelFamily(level);
  if (!target) return 'match';
  const family = normalizedLevelFamily(course);
  if (!family) return 'unknown';
  if (family === target) return 'match';
  // MBA is a separate pathway from a general Master's even though both are PG.
  if (target === 'master' && family === 'mba') return 'mismatch';
  if (target === 'mba' && family === 'master') return 'mismatch';
  // Diploma and PG Diploma are adjacent but distinct pathways.
  if ((target === 'diploma' || target === 'pgdip') && (family === 'diploma' || family === 'pgdip')) {
    return target === family ? 'match' : 'mismatch';
  }
  return 'mismatch';
}

export function courseMatchesLevel(course: CollegeCourse, level: ProgrammeLevel | ''): boolean {
  return courseLevelStatus(course, level) === 'match';
}

/** Field/category evaluation, independent of level and specialisation. */
export function courseMatchesField(course: CollegeCourse, profile: StudentProfile): boolean {
  const selected = String(profile.course || '').trim();
  if (!selected || selected === 'Other') return true;
  const text = `${course.subject || ''} ${course.name || ''}`;
  const category = courseCategory(text);
  if (KNOWN_COURSE_CATEGORIES.has(selected) && category) {
    return category.toLowerCase() === selected.toLowerCase();
  }
  const selectedLower = selected.toLowerCase();
  if (text.toLowerCase().includes(selectedLower)) return true;
  const tokens = selectedLower
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1 && !['and', 'the', 'of', 'in'].includes(token));
  return tokens.some((token) => new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));
}

/**
 * Exact or documented-alias specialisation match. AI is two characters, so a
 * plain `token.length > 2` filter (the old behaviour) silently dropped it.
 */
export function courseMatchesSpecialization(course: CollegeCourse, profile: StudentProfile): boolean {
  const spec = String(profile.specialization || '').trim().toLowerCase();
  if (!spec) return false;
  const text = `${course.subject || ''} ${course.name || ''}`.toLowerCase();
  if (/^(ai|a\.i\.|artificial intelligence|machine learning|ml)$/.test(spec)) {
    return /\bai\b|artificial intelligence|machine learning|deep learning/.test(text);
  }
  if (text.includes(spec)) return true;
  const tokens = spec.split(/[^a-z0-9]+/).filter((token) => token.length > 1);
  return tokens.some((token) => new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));
}

/** Relevance of a listed programme to the selected level, course and specialisation. */
export function courseRelevance(course: CollegeCourse | null, profile: StudentProfile): CourseRelevance {
  if (!course) return profile.course && profile.course !== 'Other' ? 'none' : 'level';
  const levelStatus = courseLevelStatus(course, profile.level);
  if (levelStatus === 'unknown') return 'unknown';
  if (levelStatus === 'mismatch') return 'none';
  if (!courseMatchesField(course, profile)) return 'none';
  if (courseMatchesSpecialization(course, profile)) return 'specialisation';
  return profile.course && profile.course !== 'Other' ? 'course' : 'level';
}

function evaluateCourse(
  college: College,
  course: CollegeCourse | null,
  profile: StudentProfile,
  track: ReturnType<typeof onboardingTrack>,
): ProgrammeEligibilityResult {
  const name = course?.name || `${college.courses[0] || 'General'} programme`;
  const checks: EligibilityCheck[] = [];
  const level = profile.level;
  const levelStatus = course ? courseLevelStatus(course, level) : 'match';
  const relevance = courseRelevance(course, profile);
  checks.push({
    criterion: 'level',
    status: levelStatus === 'match' ? 'met' : levelStatus === 'unknown' ? 'missing_information' : 'not_met',
    detail: levelStatus === 'match'
      ? `Listed programme fits the selected ${level || 'pathway'} level.`
      : levelStatus === 'unknown'
        ? `The API does not publish a level for this listing, so it cannot be confirmed as ${level || 'the selected pathway'}.`
        : `Listed programme does not match the selected ${level || 'pathway'} level.`,
    source: 'MeetUniversity programme listing and student selection',
  });
  if (levelStatus === 'mismatch') {
    return {
      programmeName: name,
      programmeId: course?.portalCourseId,
      status: 'not_eligible',
      label: STATUS_LABEL.not_eligible,
      checks,
      relevance: 'none',
      officialUrl: course?.url || college.sourceUrl,
    };
  }
  if (levelStatus === 'unknown') {
    return {
      programmeName: name,
      programmeId: course?.portalCourseId,
      status: 'missing_eligibility_information',
      label: STATUS_LABEL.missing_eligibility_information,
      checks,
      relevance: 'unknown',
      officialUrl: course?.url || college.sourceUrl,
    };
  }

  // Field/course relevance: a programme in a different subject must never earn
  // the course-match points or be described as a listed match.
  const fieldOk = !course || !profile.course || profile.course === 'Other'
    || courseMatchesField(course, profile);
  checks.push({
    criterion: 'course',
    status: fieldOk ? 'met' : 'not_met',
    detail: fieldOk
      ? `Listed programme matches your selected field${profile.course ? ` (${profile.course})` : ''}.`
      : `Listed programme is not in your selected field (${profile.course}).`,
    source: 'MeetUniversity programme listing and student selection',
  });
  if (!fieldOk) {
    return {
      programmeName: name,
      programmeId: course?.portalCourseId,
      status: 'not_eligible',
      label: STATUS_LABEL.not_eligible,
      checks,
      relevance: 'none',
      officialUrl: course?.url || college.sourceUrl,
    };
  }

  // English requirement: compare only when the API lists a requirement and the
  // student shared the same test type.
  const ieltsReq = parseIeltsRequirement(course?.ielts || college.ielts);
  const english = studentEnglish(profile);
  if (ieltsReq == null) {
    checks.push({
      criterion: 'english',
      status: 'missing_information',
      detail: `English requirement: ${INFORMATION_UNAVAILABLE}`,
      source: 'MeetUniversity',
    });
  } else if (english.test.toUpperCase() === 'IELTS' && english.score != null) {
    checks.push({
      criterion: 'english',
      status: english.score >= ieltsReq ? 'met' : 'not_met',
      detail: english.score >= ieltsReq
        ? `Your IELTS ${english.score} meets the listed requirement (${ieltsReq}).`
        : `Your IELTS ${english.score} is below the listed requirement (${ieltsReq}).`,
      source: 'MeetUniversity programme listing and your English answer',
    });
  } else {
    checks.push({
      criterion: 'english',
      status: 'missing_information',
      detail: `The listing states IELTS ${ieltsReq}. A matching IELTS score is not available on your profile.`,
      source: 'MeetUniversity programme listing',
    });
  }

  // Academic requirement: use the listed admission requirement only if the API
  // returns one. MeetUniversity currently returns none, so it stays missing.
  const admissionText = String(course?.admissionRequirements || '').trim();
  const marks = Number(profile.marks) || 0;
  const marksReq = admissionText ? parseNumber(admissionText.match(/(\d+(?:\.\d+)?)\s*%/)?.[0]) : null;
  if (marksReq != null) {
    checks.push({
      criterion: 'academic_marks',
      status: marks > 0 ? (marks >= marksReq ? 'met' : 'not_met') : 'missing_information',
      detail: marks > 0
        ? `Your academic score (${marks}%) ${marks >= marksReq ? 'meets' : 'is below'} the listed minimum (${marksReq}%).`
        : `The listing states a minimum of ${marksReq}%. Add your score to check it.`,
      source: 'MeetUniversity programme listing',
    });
  } else {
    checks.push({
      criterion: 'academic_marks',
      status: 'missing_information',
      detail: `Published academic requirement: ${INFORMATION_UNAVAILABLE}`,
      source: 'MeetUniversity',
    });
  }

  // Work experience: applies to MBA (and a Master's only if the listing says so).
  const workText = String(course?.workExperienceRequirement || '').trim();
  const isMbaPath = track === 'mba' || /master of business administration|\bMBA\b/i.test(name);
  if (workText) {
    const required = /required|must|minimum|[1-9]\s*(\+|-)?\s*year/i.test(workText) && !/not required|optional|no work/i.test(workText);
    const minYears = parseNumber(workText) ?? (required ? 1 : 0);
    if (!required) {
      checks.push({
        criterion: 'work_experience',
        status: 'not_required',
        detail: 'The listing does not require work experience.',
        source: 'MeetUniversity programme listing',
      });
    } else if (isFresher(profile)) {
      checks.push({
        criterion: 'work_experience',
        status: 'not_met',
        detail: `The listing asks for ${minYears || 'some'} year(s) of work experience. Your profile shows no professional experience.`,
        source: 'MeetUniversity programme listing',
      });
    } else {
      checks.push({
        criterion: 'work_experience',
        status: 'met',
        detail: 'Your shared professional experience may meet the listed work-experience rule. Verify the exact minimum with the university.',
        source: 'MeetUniversity programme listing and your answer',
      });
    }
  } else if (isMbaPath) {
    checks.push({
      criterion: 'work_experience',
      status: 'missing_information',
      detail: isFresher(profile)
        ? `Work-experience requirement: ${INFORMATION_UNAVAILABLE} The API does not say whether this MBA accepts freshers.`
        : `Work-experience requirement: ${INFORMATION_UNAVAILABLE} Your experience (${profile.profileFitAnswers?.workExperience || 'shared'}) was recorded.`,
      source: 'MeetUniversity',
    });
  } else {
    checks.push({
      criterion: 'work_experience',
      status: 'not_required',
      detail: 'Professional work experience is not part of this pathway assessment.',
      source: 'Pathway rule',
    });
  }

  // Entrance exam / subject prerequisites / research fields are only checked
  // when an API returns them.
  const entranceText = String(course?.entranceExams || '').trim();
  const entranceAnswer = String(profile.onboardingAnswers?.entranceExam || profile.onboardingAnswers?.greGmatStatus || '').trim();
  if (entranceText) {
    const listedTests = ['gmat', 'gre', 'gate', 'cuet', 'cat', 'xat', 'neet', 'jee', 'clat', 'sat', 'act']
      .filter((test) => new RegExp(`\\b${test}\\b`, 'i').test(entranceText));
    const hasMatch = listedTests.some((test) => new RegExp(`\\b${test}\\b`, 'i').test(entranceAnswer));
    checks.push({
      criterion: 'entrance_exam',
      status: hasMatch ? 'met' : listedTests.length === 0 ? 'missing_information' : entranceAnswer ? 'not_met' : 'missing_information',
      detail: hasMatch
        ? `Your entrance exam answer matches the listed requirement (${entranceText}).`
        : listedTests.length === 0
          ? `The listing mentions an entrance exam (${entranceText}), but it does not name a test this assessment can verify.`
          : `The listing mentions ${listedTests.join(' / ').toUpperCase()} (${entranceText}). Your recorded entrance answer is ${entranceAnswer || 'not available'}.`,
      source: 'MeetUniversity programme listing',
    });
  } else if (track === 'mba' || track === 'master') {
    const rememberedEntrance = String(
      profile.onboardingAnswers?.greGmatStatus || profile.onboardingAnswers?.entranceExam || '',
    ).trim();
    checks.push({
      criterion: 'entrance_exam',
      status: 'missing_information',
      detail: rememberedEntrance
        ? `Entrance-exam requirement: ${INFORMATION_UNAVAILABLE} Your recorded entrance-test answer is ${rememberedEntrance}.`
        : `Entrance-exam requirement: ${INFORMATION_UNAVAILABLE}`,
      source: 'MeetUniversity',
    });
  } else {
    checks.push({
      criterion: 'entrance_exam',
      status: 'not_required',
      detail: 'No entrance exam is part of this pathway unless a listing states one.',
      source: 'Pathway rule',
    });
  }

  const prerequisites = String(course?.subjectPrerequisites || '').trim();
  checks.push({
    criterion: 'subject_prerequisites',
    status: prerequisites ? 'met' : 'missing_information',
    detail: prerequisites
      ? `Listed prerequisite subjects: ${prerequisites}. Verify your transcripts against this list.`
      : `Subject prerequisites: ${INFORMATION_UNAVAILABLE}`,
    source: 'MeetUniversity',
  });

  if (track === 'phd') {
    const researchAnswer = Boolean(profile.onboardingAnswers?.proposedResearchArea || profile.onboardingAnswers?.researchInterests);
    checks.push({
      criterion: 'research',
      status: researchAnswer ? 'met' : 'missing_information',
      detail: researchAnswer
        ? 'Your research interests and proposed area are recorded and ready for the application.'
        : `Supervisor and research-proposal requirements: ${INFORMATION_UNAVAILABLE}`,
      source: 'MeetUniversity and your answers',
    });
  }

  const decisions = checks.filter((check) => check.criterion !== 'level' && check.criterion !== 'course' && check.status !== 'not_required');
  const failed = decisions.some((check) => check.status === 'not_met');
  const met = decisions.filter((check) => check.status === 'met').length;
  const missing = decisions.filter((check) => check.status === 'missing_information').length;
  let status: ProgrammeEligibilityStatus;
  if (failed) status = 'does_not_meet_published_requirements';
  else if (decisions.length > 0 && missing === 0) status = 'eligible';
  else if (met > 0) status = 'potentially_eligible';
  else status = 'missing_eligibility_information';

  return {
    programmeName: name,
    programmeId: course?.portalCourseId,
    status,
    label: STATUS_LABEL[status],
    checks,
    relevance,
    officialUrl: course?.url || college.sourceUrl,
  };
}

export function evaluateCollegeEligibility(college: College, profile: StudentProfile): ProgrammeEligibilityResult[] {
  const track = onboardingTrack(profile);
  const details = Array.isArray(college.courseDetails) ? college.courseDetails : [];
  const matching = details.filter((course) => courseMatchesLevel(course, profile.level));
  if (matching.length > 0) {
    return matching.slice(0, 8).map((course) => evaluateCourse(college, course, profile, track));
  }
  if (details.length > 0) {
    // The college lists programmes, but none matches the selected pathway.
    return [evaluateCourse(college, details[0], profile, track)];
  }
  return [evaluateCourse(college, null, profile, track)];
}

function summariseEligibility(results: ProgrammeEligibilityResult[]): {
  status: ProgrammeEligibilityStatus;
  summary: string;
} {
  const sortedResults = [...results].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  const status = sortedResults[0]?.status || 'missing_eligibility_information';
  const counts = new Map<ProgrammeEligibilityStatus, number>();
  for (const result of results) counts.set(result.status, (counts.get(result.status) || 0) + 1);
  const parts = [...counts.entries()].map(([key, count]) => `${count} ${STATUS_LABEL[key].toLowerCase()}`);
  const summary = results.length === 0
    ? `Programme eligibility: ${INFORMATION_UNAVAILABLE}`
    : `${results.length} matching programme${results.length === 1 ? '' : 's'} checked: ${parts.join('; ')}.`;
  return { status, summary };
}

function financialAssessment(college: College, profile: StudentProfile, fxRates?: Record<string, number> | null) {
  const budget = Number(profile.budget) || 0;
  const courseWithFee = (college.courseDetails || []).find((course) =>
    course.fee
    && course.currency
    && courseMatchesLevel(course, profile.level)
    && courseMatchesField(course, profile)
  );
  // Keep the old college-level fallback only when the provider returned no
  // course rows at all. Otherwise an unrelated programme's annual fee could be
  // used to judge affordability.
  const hasDetails = Array.isArray(college.courseDetails) && college.courseDetails.length > 0;
  const listedFee = courseWithFee?.fee ?? (hasDetails ? null : college.annualFees);
  const listedCurrency = courseWithFee?.currency ?? (hasDetails ? '' : college.currency);
  const inr = listedFee != null && listedFee > 0
    ? convertToINR(listedFee, listedCurrency, fxRates ?? getLiveFxRates())
    : null;

  if (budget <= 0) {
    return {
      status: 'insufficient_cost_information' as BudgetStatus,
      label: BUDGET_LABEL.insufficient_cost_information,
      tuitionINR: inr,
      note: inr != null
        ? `Listed tuition is about ₹${Math.round(inr).toLocaleString('en-IN')} per year. Add a budget to check affordability.`
        : `Annual tuition: ${INFORMATION_UNAVAILABLE}`,
    };
  }
  if (inr == null) {
    return {
      status: 'insufficient_cost_information' as BudgetStatus,
      label: BUDGET_LABEL.insufficient_cost_information,
      tuitionINR: null,
      note: `Annual tuition or a live INR conversion rate is unavailable, so the budget cannot be checked.`,
    };
  }
  if (inr > budget) {
    const status: BudgetStatus = profile.needsScholarship ? 'potentially_within_budget_with_funding' : 'above_budget';
    return {
      status,
      label: BUDGET_LABEL[status],
      tuitionINR: inr,
      note:
        status === 'potentially_within_budget_with_funding'
          ? `Listed tuition (about ₹${Math.round(inr).toLocaleString('en-IN')}) is above your budget. You asked to use scholarship or loan funding; funding is not guaranteed. Living costs are ${INFORMATION_UNAVAILABLE.toLowerCase()}`
          : `Listed tuition (about ₹${Math.round(inr).toLocaleString('en-IN')}) is above your ₹${budget.toLocaleString('en-IN')} budget before living costs.`,
    };
  }
  return {
    status: 'insufficient_cost_information' as BudgetStatus,
    label: BUDGET_LABEL.insufficient_cost_information,
    tuitionINR: inr,
    note: `Listed tuition (about ₹${Math.round(inr).toLocaleString('en-IN')}) is within your budget, but living costs are ${INFORMATION_UNAVAILABLE.toLowerCase()} so the full annual cost is unknown.`,
  };
}

export interface CollegeRankingSignals {
  /** Countries the student chose, in addition to the location text. */
  preferredCountries?: string[];
  /** Live scholarships that explicitly name this college's country. */
  scholarshipCountForCountry?: number;
  /** Whether the live scholarship catalogue was loaded for this request. */
  scholarshipCatalogueLoaded?: boolean;
  /** Awards that do not name a destination; used as a general caveat only. */
  scholarshipsWithoutDestination?: number;
}

/**
 * Score one college with reasons and caveats from API data only.
 */
export function scoreCollege(
  college: College,
  profile: StudentProfile,
  fxRates?: Record<string, number> | null,
  signals: CollegeRankingSignals = {},
): Recommendation {
  const reasons: string[] = [];
  const gaps: string[] = [];
  const eligibility = evaluateCollegeEligibility(college, profile);
  const { status: eligibilityStatus, summary: eligibilitySummary } = summariseEligibility(eligibility);
  const finance = financialAssessment(college, profile, fxRates);

  const level = profile.level;
  const marks = Number(profile.marks) || 0;
  const budget = Number(profile.budget) || 0;
  let score = 0;

  // 1. Course/programme match from listed API programmes (max 30, plus an
  // 8-point bonus when the listed specialisation itself matches). A programme
  // in another field or at another level never earns these points.
  const matched = eligibility.filter((item) =>
    item.status !== 'not_eligible'
    && item.relevance !== 'none'
    && item.relevance !== 'unknown',
  );
  if (matched.length > 0) {
    const best = matched.find((item) => item.relevance === 'specialisation') || matched[0];
    score += 30;
    reasons.push(best.relevance === 'specialisation'
      ? `Listed specialisation match: ${best.programmeName}.`
      : `Listed programme: ${best.programmeName}.`);
    if (best.relevance === 'specialisation') score += 8;
  } else {
    gaps.push(`No ${profile.course && profile.course !== 'Other' ? `${profile.course} ` : ''}${level || 'selected'} programme matching this profile was returned by the API for this university.`);
  }

  // 2. Location preference (max 15).
  if (
    profile.location &&
    profile.location !== 'Open to suggestions' &&
    profile.location !== 'Other' &&
    profile.location !== 'Other countries'
  ) {
    const locs = profile.location.split(',').map((item) => item.trim()).filter(Boolean);
    if (locs.some((loc) => collegeMatchesLocation(college, loc))) {
      score += 15;
      reasons.push(`Matches your preferred location (${college.city || INFORMATION_UNAVAILABLE}, ${college.country}).`);
    }
  } else if (profile.location === 'Open to suggestions') {
    score += 8;
    reasons.push('Location left open — results come from the live API without a preferred-country restriction.');
  }

  // 3. Tuition vs budget using live FX (max 30).
  if (budget > 0 && finance.tuitionINR != null) {
    if (finance.tuitionINR <= budget) {
      score += Math.max(10, Math.round(30 - 15 * (finance.tuitionINR / budget)));
    } else {
      score += 5;
    }
    reasons.push(finance.note);
  } else {
    gaps.push(finance.note);
  }

  // 4. Ranking / quality fields supplied by the API (max 10).
  if (college.ranking) {
    score += 10;
    reasons.push(`Ranking listed by the API: ${college.ranking}.`);
  } else {
    gaps.push(`Ranking: ${INFORMATION_UNAVAILABLE}`);
  }

  // 5. Academic eligibility strength (max 12). Meeting a published criterion
  // is stronger evidence than a listing with no requirements; it is not an
  // admission probability.
  if (eligibilityStatus === 'eligible') {
    score += 12;
    reasons.push('The published API requirements available for a matching programme are met.');
  } else if (eligibilityStatus === 'potentially_eligible') {
    score += 6;
    reasons.push('Some published requirements are met; others are not listed by the API.');
  } else if (eligibilityStatus === 'does_not_meet_published_requirements') {
    gaps.push('One or more published API requirements are not met; this is ranked lower, not hidden.');
  }

  // 6. Preferred countries chosen in the counselling flow (max 10). Location
  // text and preferredCountry chips usually agree, but old profiles may have
  // only one of them.
  const preferred = (Array.isArray(signals.preferredCountries) && signals.preferredCountries.length > 0
    ? signals.preferredCountries
    : Array.isArray(profile.preferredCountries) ? profile.preferredCountries : [])
    .map((country) => String(country || '').trim())
    .filter(Boolean);
  const preferredMatch = preferred.some((country) => collegeMatchesLocation(college, country));
  if (preferredMatch) {
    score += 10;
    reasons.push(`In your preferred country (${college.country || 'destination'}).`);
  } else if (preferred.length > 0) {
    reasons.push('Outside your preferred countries; included as a global option.');
  }

  // 7. Intake availability from the API (max 4). Missing intake data is shown
  // as unknown, not treated as no intake.
  const intakes = Array.isArray(college.intakes) ? college.intakes.filter(Boolean) : [];
  if (intakes.length > 0) {
    score += 4;
    reasons.push(`Intake listed by the API: ${intakes.slice(0, 3).join(', ')}.`);
  } else {
    gaps.push(`Intake availability: ${INFORMATION_UNAVAILABLE}`);
  }

  // 8. Scholarship opportunity signal (max 8). Only awards that explicitly
  // name this destination are attributed to the university.
  if (signals.scholarshipCatalogueLoaded) {
    const count = Math.max(0, Number(signals.scholarshipCountForCountry) || 0);
    if (count > 0) {
      score += Math.min(8, 2 + count);
      reasons.push(`${count} live scholarship${count === 1 ? '' : 's'} name ${college.country || 'this destination'}; check eligibility separately.`);
    } else {
      gaps.push(`No live scholarship in the current catalogue explicitly names ${college.country || 'this destination'}; global awards may still apply.`);
    }
  }

  // 9. Panel gap list: be explicit about fields the API does not return.
  gaps.push(`Living costs: ${INFORMATION_UNAVAILABLE}`);
  gaps.push(`Admission requirements: ${INFORMATION_UNAVAILABLE}`);
  gaps.push(`Application deadlines: ${INFORMATION_UNAVAILABLE}`);
  if (!signals.scholarshipCatalogueLoaded) {
    gaps.push(`Scholarships: ${INFORMATION_UNAVAILABLE}`);
  } else if (signals.scholarshipsWithoutDestination && signals.scholarshipsWithoutDestination > 0) {
    gaps.push(`${signals.scholarshipsWithoutDestination} live award(s) do not name a destination; confirm whether they apply.`);
  }
  if (eligibilityStatus === 'missing_eligibility_information' || eligibilityStatus === 'potentially_eligible') {
    gaps.push('Eligibility cannot be confirmed because one or more published requirements were not returned by the API.');
  }
  if (eligibilityStatus === 'does_not_meet_published_requirements') {
    gaps.push('Your profile does not meet at least one requirement listed by the API for a matching programme.');
  }
  if (level && marks <= 0) {
    gaps.push('Academic score not shared, so academic requirements cannot be checked.');
  }

  score = Math.max(0, Math.min(100, score));
  const risk: RiskCategory = level && marks > 0 ? categoriseRisk(college, level, marks) : 'Target';
  const matchPercent =
    eligibilityStatus !== 'missing_eligibility_information' &&
    eligibilityStatus !== 'not_eligible' &&
    finance.status !== 'insufficient_cost_information' &&
    !gaps.some((gap) => /Information currently unavailable/.test(gap) && /Admission|Living|Scholarships/i.test(gap))
      ? score
      : null;

  return {
    college,
    score,
    risk,
    reasons,
    gaps,
    matchPercent,
    eligibilityStatus,
    eligibilitySummary,
    programmeEligibility: eligibility,
    budgetStatus: finance.status,
    budgetStatusLabel: finance.label,
    dataSource: college.source || INFORMATION_UNAVAILABLE,
    lastUpdated: college.updatedAt || college.lastUpdated || INFORMATION_UNAVAILABLE,
  };
}

/**
 * Score and rank a list of API-returned colleges against the student profile.
 */
export function recommend(
  colleges: College[],
  profile: StudentProfile,
  fxRates?: Record<string, number> | null,
): Recommendation[] {
  const rankedByRelevance = colleges
    .map((college) => scoreCollege(college, profile, fxRates))
    // A college whose listed programmes do not match the selected pathway is not
    // a recommendation. The caller then shows an honest no-results state.
    .filter((rec) => rec.eligibilityStatus !== 'not_eligible')
    .sort((a, b) => {
      const statusDiff = STATUS_ORDER[a.eligibilityStatus] - STATUS_ORDER[b.eligibilityStatus];
      if (statusDiff !== 0) return statusDiff;
      return b.score - a.score;
    });
  // "Better university rankings" changes the ordering, not the eligible set:
  // filtered recommendations are ranked by the live published ranking, with
  // unranked records last. Every other priority keeps the relevance order.
  return applyUniversityPriorityOrder(rankedByRelevance, (rec) => rec.college, profile);
}

/**
 * Build side-by-side comparison rows for three colleges from API fields only.
 */
export function buildComparison(colleges: College[]): {
  label: string;
  values: string[];
}[] {
  const orUnknown = (value: string | null | undefined) => (value && value !== 'See official website' ? value : INFORMATION_UNAVAILABLE);
  return [
    {
      label: 'Tuition fees',
      values: colleges.map((c) => (feeInINR(c) > 0
        ? `${c.currency === 'INR' ? '₹' : `${c.currency} `}${c.annualFees.toLocaleString('en-IN')} / yr`
        : INFORMATION_UNAVAILABLE)),
    },
    {
      label: 'Programme duration',
      values: colleges.map((c) => orUnknown(c.programmeDuration || c.courseDetails?.[0]?.duration)),
    },
    {
      label: 'Eligibility',
      values: colleges.map((c) => {
        const status = evaluateCollegeEligibility(c, { level: c.levels[0] } as StudentProfile);
        return status[0]?.label || INFORMATION_UNAVAILABLE;
      }),
    },
    { label: 'Scholarships', values: colleges.map((c) => orUnknown(c.scholarshipInfo)) },
    { label: 'Application deadline', values: colleges.map((c) => orUnknown(c.applicationDeadline)) },
    { label: 'Location', values: colleges.map((c) => `${c.city || INFORMATION_UNAVAILABLE}, ${c.country || INFORMATION_UNAVAILABLE}`) },
    { label: 'Accommodation', values: colleges.map((c) => orUnknown(c.accommodationEstimate || c.hostel)) },
    { label: 'Placements', values: colleges.map((c) => orUnknown(c.placements)) },
    { label: 'Ranking', values: colleges.map((c) => orUnknown(c.ranking)) },
    { label: 'Accreditation', values: colleges.map((c) => orUnknown(c.accreditation)) },
  ];
}

/**
 * Identify strengths and weaknesses across a comparison set using API fields.
 */
export function compareStrengths(colleges: College[]): {
  strengths: string[];
  weaknesses: string[];
} {
  const strengths: string[] = [];
  const weaknesses: string[] = [];

  const cheapest = [...colleges].filter((c) => feeInINR(c) > 0).sort((a, b) => feeInINR(a) - feeInINR(b))[0];
  if (cheapest) strengths.push(`${displayUniversityName(cheapest)} has the lowest listed annual tuition.`);

  const bestPlacement = [...colleges]
    .filter((c) => c.placementRate)
    .sort((a, b) => (b.placementRate ?? 0) - (a.placementRate ?? 0))[0];
  if (bestPlacement?.placementRate) {
    strengths.push(`${displayUniversityName(bestPlacement)} lists a placement rate of ${bestPlacement.placementRate}%.`);
  }

  const ranked = colleges.filter((c) => c.ranking && !/^#?1(\D|$)/.test(c.ranking)).sort((a, b) => parseRank(a.ranking) - parseRank(b.ranking))[0];
  if (ranked?.ranking) strengths.push(`${displayUniversityName(ranked)} lists a ranking (${ranked.ranking}).`);

  colleges.forEach((c) => {
    if (!c.placementRate) weaknesses.push(`${displayUniversityName(c)}: placement data ${INFORMATION_UNAVAILABLE}`);
    if (!c.accreditation || c.accreditation === 'See official website') {
      weaknesses.push(`${displayUniversityName(c)}: accreditation ${INFORMATION_UNAVAILABLE}`);
    }
    if (!c.ranking) weaknesses.push(`${displayUniversityName(c)}: ranking ${INFORMATION_UNAVAILABLE}`);
  });

  return { strengths, weaknesses };
}

function parseRank(rank?: string): number {
  if (!rank) return 9999;
  const m = rank.match(/\d+/);
  return m ? parseInt(m[0], 10) : 9999;
}

export { INFORMATION_UNAVAILABLE, STATUS_LABEL, BUDGET_LABEL };
