// ============================================================================
// ASK JUNO — country-fit recommendation service (API-only)
// ============================================================================
// Turns the student profile, selected priorities and live country facts from
// /api/country-fit/data into ranked country recommendations.
//
// Rules:
//   - No hardcoded country list or country scores. Destinations come from the
//     MeetUniversity country lookup.
//   - Scores use only factors with live API data. A factor without data scores
//     null and shows "Information currently unavailable."; its weight is
//     re-normalised over the factors that remain.
//   - Currency conversion uses the live FX response (open.er-api.com). There
//     is no hardcoded FX fallback.
//   - Tuition comes from listed MeetUniversity programmes. Living costs,
//     employment data, post-study rules, admission rules, scholarships and
//     loans are not invented. Missing fields stay unavailable.
//   - Country-fit score is NOT an admission probability.
// ============================================================================
import { api } from './api.ts';
import type {
  CountryFitCourseExample,
  CountryFitDataset,
  CountryPriority,
  FxRatesResponse,
  StudentProfile,
} from '../types.ts';

export const INFORMATION_UNAVAILABLE = 'Information currently unavailable.';

export const COUNTRY_PRIORITY_OPTIONS: readonly CountryPriority[] = [
  'Affordable education',
  'Better university rankings',
  'Employment opportunities',
  'Post-study work opportunities',
  'Scholarships and financial support',
  'International exposure',
  'Immigration opportunities (subject to eligibility)',
];

export const COUNTRY_PRIORITY_HELP =
  'Your priorities help us compare countries based on affordability, career opportunities, education quality and long-term prospects.';

/** Country list is now derived from the API lookup. Kept as an empty export for compatibility. */
export const COUNTRY_FIT_COUNTRIES: readonly string[] = [];

// Presentation-only emoji map. Unknown countries get a globe; no recommendation
// facts come from this map.
export const COUNTRY_FLAGS: Record<string, string> = {
  USA: '🇺🇸',
  UK: '🇬🇧',
  Canada: '🇨🇦',
  Australia: '🇦🇺',
  Germany: '🇩🇪',
  Ireland: '🇮🇪',
  'New Zealand': '🇳🇿',
  France: '🇫🇷',
  Netherlands: '🇳🇱',
  Singapore: '🇸🇬',
  'United Arab Emirates': '🇦🇪',
  Switzerland: '🇨🇭',
  Sweden: '🇸🇪',
  Italy: '🇮🇹',
  Spain: '🇪🇸',
};

export function flagForCountry(country: string): string {
  return COUNTRY_FLAGS[country] || '🌍';
}

export type CountryFactorKey =
  | 'affordability'
  | 'employment'
  | 'postStudyWork'
  | 'scholarship'
  | 'universityQuality';

export type CountryWeights = Record<CountryFactorKey, number>;

export const COUNTRY_FACTOR_KEYS: CountryFactorKey[] = [
  'affordability',
  'employment',
  'postStudyWork',
  'scholarship',
  'universityQuality',
];

export const COUNTRY_FACTOR_LABELS: Record<CountryFactorKey, string> = {
  affordability: 'Affordability',
  employment: 'Employment opportunities',
  postStudyWork: 'Post-study work opportunities',
  scholarship: 'Scholarship availability',
  universityQuality: 'University quality',
};

/** Starting weights. They change with the student's priorities. */
export const DEFAULT_COUNTRY_WEIGHTS: CountryWeights = {
  affordability: 30,
  employment: 25,
  postStudyWork: 20,
  scholarship: 15,
  universityQuality: 10,
};

const PRIORITY_FACTOR: Record<CountryPriority, CountryFactorKey | null> = {
  'Affordable education': 'affordability',
  'Better university rankings': 'universityQuality',
  'Employment opportunities': 'employment',
  'Post-study work opportunities': 'postStudyWork',
  'Scholarships and financial support': 'scholarship',
  'International exposure': null,
  'Immigration opportunities (subject to eligibility)': 'postStudyWork',
};

/** Map loosely worded saved answers to one of the seven priority options. */
export function normalizePriority(value: unknown): CountryPriority | null {
  const text = String(value ?? '').trim().toLowerCase();
  if (!text) return null;
  if (/afford|cheap|low cost|budget/.test(text)) return 'Affordable education';
  if (/rank|quality|reputation/.test(text)) return 'Better university rankings';
  if (/post.?study|stay back|stay-back/.test(text)) return 'Post-study work opportunities';
  if (/employ|job|career opportunit/.test(text)) return 'Employment opportunities';
  if (/scholarship|financial support|funding/.test(text)) return 'Scholarships and financial support';
  if (/international exposure|global exposure|exposure/.test(text)) return 'International exposure';
  if (/immigrat|permanent resid|pr\b/.test(text)) {
    return 'Immigration opportunities (subject to eligibility)';
  }
  return null;
}

export function normalizePriorities(values: unknown): CountryPriority[] {
  const list = Array.isArray(values) ? values : [values];
  const out: CountryPriority[] = [];
  for (const value of list) {
    for (const part of String(value ?? '').split(/\s*[,;|]\s*/)) {
      const priority = normalizePriority(part);
      if (priority && !out.includes(priority)) out.push(priority);
    }
  }
  return out;
}

/** Round the weights and make them add up to exactly 100. */
export function normalizeWeights(weights: CountryWeights): CountryWeights {
  const safe = COUNTRY_FACTOR_KEYS.map((key) => Math.max(0, Number(weights[key]) || 0));
  const total = safe.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return { ...DEFAULT_COUNTRY_WEIGHTS };
  const out = {} as CountryWeights;
  let running = 0;
  COUNTRY_FACTOR_KEYS.forEach((key, index) => {
    if (index === COUNTRY_FACTOR_KEYS.length - 1) {
      out[key] = Math.round((100 - running) * 100) / 100;
    } else {
      const value = Math.round((safe[index] / total) * 10000) / 100;
      out[key] = value;
      running += value;
    }
  });
  return out;
}

/** Each selected priority doubles its matching factor's weight, then normalises to 100%. */
export function weightsForPriorities(priorities: unknown): CountryWeights {
  const raw: CountryWeights = { ...DEFAULT_COUNTRY_WEIGHTS };
  for (const priority of normalizePriorities(priorities)) {
    const factor = PRIORITY_FACTOR[priority];
    if (factor) raw[factor] *= 2;
  }
  return normalizeWeights(raw);
}

export function formatINR(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return INFORMATION_UNAVAILABLE;
  if (value >= 10000000) return `₹${(value / 10000000).toFixed(2).replace(/\.00$/, '')} crore`;
  if (value >= 100000) return `₹${(value / 100000).toFixed(1).replace(/\.0$/, '')} lakh`;
  return `₹${Math.round(value).toLocaleString('en-IN')}`;
}

function formatCurrencyAmount(amount: number, currency: string): string {
  const symbol =
    currency === 'INR' ? '₹' :
    currency === 'EUR' ? '€' :
    currency === 'GBP' ? '£' :
    currency === 'AUD' ? 'A$' :
    currency === 'CAD' ? 'C$' :
    currency === 'NZD' ? 'NZ$' :
    currency === 'SGD' ? 'S$' :
    currency === 'USD' ? '$' : `${currency} `;
  return `${symbol}${Math.round(amount).toLocaleString('en-IN')}`;
}

export interface CountryFactorResult {
  key: CountryFactorKey;
  label: string;
  configuredWeight: number;
  effectiveWeight: number | null;
  score: number | null;
  available: boolean;
  detail: string;
}

export interface LoanGuidance {
  bank: string;
  name: string;
  link: string;
  note: string;
}

export interface ProgrammeEligibilitySummary {
  eligible: number;
  potentiallyEligible: number;
  missingInformation: number;
  doesNotMeet: number;
  summary: string;
}

export type CountryBudgetStatus =
  | 'within_budget'
  | 'potentially_within_budget_with_funding'
  | 'above_budget'
  | 'insufficient_cost_information';

export interface CountryRecommendation {
  country: string;
  flag: string;
  fitScore: number | null;
  fitLabel: string;
  /** Number of factors with live data, out of 5. */
  factorCoverage: { available: number; total: number };
  weights: CountryWeights;
  priorityLabels: CountryPriority[];
  factors: CountryFactorResult[];
  explanation: string[];
  warnings: string[];
  limitations: string[];
  disadvantages: string[];
  tuitionSummary: string;
  lowestTuitionINR: number | null;
  lowestTuitionText: string;
  livingExpenses: string;
  totalAnnualCost: string;
  totalAnnualCostNote: string;
  withinBudget: boolean | null;
  budgetStatus: CountryBudgetStatus;
  budgetStatusLabel: string;
  fundingGap: string;
  scholarships: { available: boolean; summary: string };
  loans: LoanGuidance[];
  loansSummary: string;
  mba: { summary: string; count: number | null; collegeCount: number | null; offered: boolean | null };
  admission: { summary: string; ielts: string[] };
  workExperience: { requirement: string; note: string };
  postStudyWork: { summary: string };
  employment: { summary: string };
  programmeEligibility: ProgrammeEligibilitySummary;
  scoreNote: string;
  sourceNote: string;
  hasLiveData: boolean;
}

const BUDGET_STATUS_LABEL: Record<CountryBudgetStatus, string> = {
  within_budget: 'Within budget',
  potentially_within_budget_with_funding: 'Potentially within budget with funding',
  above_budget: 'Above budget',
  insufficient_cost_information: 'Insufficient cost information',
};

const LOAN_UNAVAILABLE = `${INFORMATION_UNAVAILABLE} No education-loan provider API is connected.`;

function cleanProgrammeRows(rows: unknown): CountryFitCourseExample[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Partial<CountryFitCourseExample>;
    if (typeof item.name !== 'string' || !item.name.trim()) return [];
    const currency = typeof item.currency === 'string' && /^[A-Z]{3}$/.test(item.currency) ? item.currency : null;
    const fee = Number(item.fee);
    return [{
      id: typeof item.id === 'string' ? item.id : undefined,
      name: item.name.trim().slice(0, 180),
      university: typeof item.university === 'string' ? item.university.trim() : '',
      universityId: typeof item.universityId === 'string' ? item.universityId : undefined,
      city: typeof item.city === 'string' ? item.city : undefined,
      fee: Number.isFinite(fee) && fee > 0 ? fee : null,
      currency,
      applicationFee: item.applicationFee && typeof item.applicationFee === 'object'
        ? item.applicationFee
        : null,
      duration: typeof item.duration === 'string' ? item.duration : '',
      ielts: typeof item.ielts === 'string' ? item.ielts : '',
      intakes: Array.isArray(item.intakes) ? item.intakes.filter((x): x is string => typeof x === 'string') : [],
      url: typeof item.url === 'string' ? item.url : '',
      executive: Boolean(item.executive),
      admissionRequirements: typeof item.admissionRequirements === 'string' ? item.admissionRequirements : null,
      subjectPrerequisites: typeof item.subjectPrerequisites === 'string' ? item.subjectPrerequisites : null,
      workExperienceRequirement: typeof item.workExperienceRequirement === 'string' ? item.workExperienceRequirement : null,
      entranceExams: typeof item.entranceExams === 'string' ? item.entranceExams : null,
      applicationDeadline: typeof item.applicationDeadline === 'string' ? item.applicationDeadline : null,
      livingCost: null,
      scholarships: null,
    }];
  });
}

function availableDataset(dataset: CountryFitDataset | null | undefined, country: string): CountryFitDataset | null {
  if (!dataset || typeof dataset !== 'object') return null;
  if (typeof dataset.country !== 'string' || !dataset.country.trim()) return null;
  if (dataset.error) return null;
  const rawProgrammes = dataset.programmes && typeof dataset.programmes === 'object' ? dataset.programmes : null;
  const cleanProgrammes = rawProgrammes
    ? {
        ...rawProgrammes,
        offered: Boolean(rawProgrammes.offered),
        courseCount: Number.isFinite(Number(rawProgrammes.courseCount)) ? Number(rawProgrammes.courseCount) : 0,
        collegeCount: Number.isFinite(Number(rawProgrammes.collegeCount)) ? Number(rawProgrammes.collegeCount) : 0,
        executiveCourseCount: Number.isFinite(Number(rawProgrammes.executiveCourseCount)) ? Number(rawProgrammes.executiveCourseCount) : 0,
        standardCourseCount: Number.isFinite(Number(rawProgrammes.standardCourseCount)) ? Number(rawProgrammes.standardCourseCount) : 0,
        executiveTitles: Array.isArray(rawProgrammes.executiveTitles) ? rawProgrammes.executiveTitles.filter((t) => typeof t === 'string') : [],
        examples: cleanProgrammeRows(rawProgrammes.examples),
        programmes: cleanProgrammeRows(rawProgrammes.programmes ?? rawProgrammes.examples),
        tuitionByCurrency: Array.isArray(rawProgrammes.tuitionByCurrency)
          ? rawProgrammes.tuitionByCurrency.filter((range) =>
              range &&
              typeof range.currency === 'string' &&
              /^[A-Z]{3}$/.test(range.currency) &&
              Number(range.min) > 0 &&
              Number(range.max) > 0 &&
              Number.isFinite(Number(range.median)) &&
              Number(range.count) > 0,
            )
          : [],
        ielts: Array.isArray(rawProgrammes.ielts) ? rawProgrammes.ielts.filter((v) => typeof v === 'string' && v.trim()) : [],
        workExperienceRequirement: typeof rawProgrammes.workExperienceRequirement === 'string' ? rawProgrammes.workExperienceRequirement : null,
        admissionRequirements: typeof rawProgrammes.admissionRequirements === 'string' ? rawProgrammes.admissionRequirements : null,
        subjectPrerequisites: typeof rawProgrammes.subjectPrerequisites === 'string' ? rawProgrammes.subjectPrerequisites : null,
        entranceExams: typeof rawProgrammes.entranceExams === 'string' ? rawProgrammes.entranceExams : null,
        livingCosts: typeof rawProgrammes.livingCosts === 'string' ? rawProgrammes.livingCosts : null,
        scholarships: typeof rawProgrammes.scholarships === 'string' ? rawProgrammes.scholarships : null,
      }
    : null;
  const universities = dataset.universities && typeof dataset.universities === 'object'
    ? {
        total: Number.isFinite(Number(dataset.universities.total)) ? Number(dataset.universities.total) : 0,
        listedCount: Number.isFinite(Number(dataset.universities.listedCount)) ? Number(dataset.universities.listedCount) : 0,
        rankedCount: Number.isFinite(Number(dataset.universities.rankedCount)) ? Number(dataset.universities.rankedCount) : 0,
        ignoredRankOneCount: Number.isFinite(Number(dataset.universities.ignoredRankOneCount)) ? Number(dataset.universities.ignoredRankOneCount) : 0,
        topRanked: Array.isArray(dataset.universities.topRanked)
          ? dataset.universities.topRanked.filter((item) =>
              item && typeof item.name === 'string' && Number.isFinite(Number(item.rank)) && Number(item.rank) >= 2,
            )
          : [],
      }
    : null;
  const scholarships = dataset.scholarships && Number.isFinite(Number(dataset.scholarships.count))
    ? { count: Number(dataset.scholarships.count) }
    : null;
  // Keep only validated rows: need a portal country name and at least one data block.
  if (typeof dataset.portalCountry !== 'string' || !dataset.portalCountry.trim()) return null;
  if (!cleanProgrammes && !universities) return null;
  return {
    country: dataset.country.trim() || country,
    portalCountry: dataset.portalCountry,
    supported: dataset.supported === true ? true : dataset.supported === false ? false : null,
    error: null,
    lookup: dataset.lookup,
    universities,
    programmes: cleanProgrammes,
    scholarships,
    updatedAt: dataset.updatedAt,
  };
}

/**
 * Transparent, continuous quality index from the best usable live ranking.
 * rank 1 = 100, rank 500 and above = 0. No per-country values.
 */
function qualityScore(rank: number): number {
  if (!Number.isFinite(rank) || rank < 1) return 0;
  return Math.max(0, Math.round(100 - ((rank - 1) / 499) * 100));
}

/**
 * Transparent affordability index for tuition against the stated budget.
 * At or below budget: 100 down to 70 at exactly the budget.
 * Above budget: falls from 70 to 0 at twice the budget.
 */
function affordabilityScore(lowestINR: number, budget: number): number {
  const ratio = lowestINR / budget;
  if (ratio <= 1) return Math.round(70 + (1 - ratio) * 30);
  return Math.max(0, Math.round(70 * (2 - ratio)));
}

function unavailableRecommendation(
  country: string,
  weights: CountryWeights,
  priorityLabels: CountryPriority[],
  errorText: string,
): CountryRecommendation {
  const factors: CountryFactorResult[] = COUNTRY_FACTOR_KEYS.map((key) => ({
    key,
    label: COUNTRY_FACTOR_LABELS[key],
    configuredWeight: weights[key],
    effectiveWeight: null,
    score: null,
    available: false,
    detail: errorText,
  }));
  const summary = INFORMATION_UNAVAILABLE;
  return {
    country,
    flag: flagForCountry(country),
    fitScore: null,
    fitLabel: INFORMATION_UNAVAILABLE,
    factorCoverage: { available: 0, total: COUNTRY_FACTOR_KEYS.length },
    weights,
    priorityLabels,
    factors,
    explanation: [`${country}: ${errorText}`],
    warnings: ['Country data is unavailable right now, so this destination could not be scored.'],
    limitations: [errorText],
    disadvantages: [errorText],
    tuitionSummary: summary,
    lowestTuitionINR: null,
    lowestTuitionText: summary,
    livingExpenses: summary,
    totalAnnualCost: summary,
    totalAnnualCostNote: summary,
    withinBudget: null,
    budgetStatus: 'insufficient_cost_information',
    budgetStatusLabel: BUDGET_STATUS_LABEL.insufficient_cost_information,
    fundingGap: summary,
    scholarships: { available: false, summary },
    loans: [],
    loansSummary: LOAN_UNAVAILABLE,
    mba: { summary, count: null, collegeCount: null, offered: null },
    admission: { summary, ielts: [] },
    workExperience: { requirement: sumOrUnavailable(summary), note: summary },
    postStudyWork: { summary },
    employment: { summary },
    programmeEligibility: {
      eligible: 0,
      potentiallyEligible: 0,
      missingInformation: 0,
      doesNotMeet: 0,
      summary: `Programme eligibility: ${summary}`,
    },
    scoreNote: 'Not scored: live data is unavailable.',
    sourceNote: 'MeetUniversity data unavailable.',
    hasLiveData: false,
  };
}

function sumOrUnavailable(value: string): string {
  return value;
}

function studentMarks(profile: StudentProfile): number {
  return Number(profile.marks) || 0;
}

function ieltsScoreFor(profile: StudentProfile): number | null {
  const answers = profile.onboardingAnswers || {};
  const test = String(answers.englishTest || profile.academicDetails?.englishTest || '').toUpperCase();
  if (test !== 'IELTS') return null;
  const raw = String(answers.englishScore || profile.academicDetails?.englishScore || '');
  const match = raw.match(/(\d+(?:\.\d+)?)/);
  const value = match ? Number(match[1]) : null;
  return value != null && value >= 4 && value <= 9 ? value : null;
}

function isProfileFresher(profile: StudentProfile): boolean {
  const raw = String(
    profile.onboardingAnswers?.mbaWorkExperience
    || profile.onboardingAnswers?.masterWorkExperience
    || profile.profileFitAnswers?.workExperience
    || '',
  ).trim();
  if (!raw || raw === 'Skip for now') return true;
  return /fresher|no experience|less than 1|none/i.test(raw);
}

/**
 * Check each listed programme row against the student's profile using only API
 * fields. Four outcomes: meets (eligible), potentially eligible, missing
 * eligibility information, or does not meet a published requirement.
 */
function summariseProgrammeEligibility(
  programmes: CountryFitDataset['programmes'],
  profile: StudentProfile,
  level: string,
): ProgrammeEligibilitySummary {
  const rows = programmes?.programmes ?? programmes?.examples ?? [];
  const total = rows.length || programmes?.courseCount || 0;
  if (!programmes || total === 0) {
    return {
      eligible: 0,
      potentiallyEligible: 0,
      missingInformation: total,
      doesNotMeet: 0,
      summary: `Programme eligibility: ${INFORMATION_UNAVAILABLE} ${programmes ? 'No matching programme rows were returned.' : ''}`.trim(),
    };
  }
  let eligible = 0;
  let potentiallyEligible = 0;
  let missingInformation = 0;
  let doesNotMeet = 0;
  const marks = studentMarks(profile);
  const ielts = ieltsScoreFor(profile);
  const fresher = isProfileFresher(profile);
  let evaluatedRows = 0;

  for (const row of rows) {
    if (evaluatedRows >= 150) break;
    evaluatedRows += 1;
    const checks: Array<'met' | 'not_met' | 'missing' | 'not_required'> = [];
    const ieltsText = String(row.ielts || '').trim();
    if (ieltsText) {
      const req = Number((ieltsText.match(/(\d(?:\.\d)?)/) || [])[1]);
      if (Number.isFinite(req) && ielts != null) checks.push(ielts >= req ? 'met' : 'not_met');
      else checks.push('missing');
    }
    const admission = String(row.admissionRequirements || '').trim();
    const minPercent = Number((admission.match(/(\d+(?:\.\d+)?)\s*%/) || [])[1]);
    if (admission && Number.isFinite(minPercent)) {
      checks.push(marks > 0 ? (marks >= minPercent ? 'met' : 'not_met') : 'missing');
    }
    const work = String(row.workExperienceRequirement || '').trim();
    // Only an MBA-titled programme carries MBA work-experience rules. Do not
    // apply them to unrelated Master's rows returned in the same country.
    const mbaPath = /\bMBA\b|master of business administration/i.test(row.name);
    if (work) {
      const required = /required|minimum|must|[1-9]\s*(\+|-)?\s*year/i.test(work) && !/not required|optional|no work/i.test(work);
      if (required) checks.push(fresher ? 'not_met' : 'met');
      else checks.push('not_required');
    } else if (mbaPath) {
      checks.push('missing');
    }
    const entranceText = String(row.entranceExams || '').trim();
    if (entranceText) {
      if (/^(not required|none|no entrance exam|not applicable)\b/i.test(entranceText)) {
        checks.push('not_required');
      } else {
        const answer = String(profile.onboardingAnswers?.greGmatStatus || profile.onboardingAnswers?.entranceExam || '');
        const listedTests = ['gmat', 'gre', 'gate', 'cuet', 'cat', 'xat', 'neet', 'jee', 'clat', 'sat', 'act']
          .filter((test) => new RegExp(`\\b${test}\\b`, 'i').test(entranceText));
        const has = listedTests.some((test) => new RegExp(`\\b${test}\\b`, 'i').test(answer));
        checks.push(has ? 'met' : listedTests.length === 0 ? 'missing' : answer ? 'not_met' : 'missing');
      }
    } else if (level === 'MBA' || level === "Master's") {
      checks.push('missing');
    }
    if (String(row.subjectPrerequisites || '').trim()) checks.push('met');
    else checks.push('missing');

    const decisive = checks.filter((check) => check !== 'not_required');
    if (decisive.includes('not_met')) {
      doesNotMeet += 1;
    } else if (decisive.length > 0 && decisive.every((check) => check === 'met')) {
      eligible += 1;
    } else if (decisive.includes('met')) {
      potentiallyEligible += 1;
    } else {
      missingInformation += 1;
    }
  }

  const summary = [
    `${evaluatedRows} listed programme${evaluatedRows === 1 ? '' : 's'} checked against published API fields:`,
    `${eligible} eligible (meets published requirements)`,
    `${potentiallyEligible} potentially eligible`,
    `${missingInformation} with missing eligibility information`,
    `${doesNotMeet} not meeting published requirements`,
  ].join(' ');

  return { eligible, potentiallyEligible, missingInformation, doesNotMeet, summary };
}

function liveFxRatesFrom(
  fx: FxRatesResponse | Record<string, number> | null | undefined,
): { rates: Record<string, number> | null; source: string | null; updatedAt: string | null } {
  if (!fx || typeof fx !== 'object') return { rates: null, source: null, updatedAt: null };
  if ('rates' in fx && fx.rates && typeof fx.rates === 'object') {
    const obj = fx as FxRatesResponse;
    if (obj.available === false) return { rates: null, source: obj.source || null, updatedAt: obj.updatedAt || null };
    return { rates: obj.rates, source: obj.source || null, updatedAt: obj.updatedAt || null };
  }
  const rates = fx as Record<string, number>;
  return { rates, source: 'open.er-api.com', updatedAt: null };
}

export function buildCountryRecommendations(
  profile: StudentProfile,
  prioritiesInput: unknown,
  datasets: (CountryFitDataset | null | undefined)[],
  fxInput?: FxRatesResponse | Record<string, number> | null,
): CountryRecommendation[] {
  const priorities = normalizePriorities(prioritiesInput);
  const weights = weightsForPriorities(priorities);
  const budget = Number(profile.budget) || 0;
  const marks = studentMarks(profile);
  const level = profile.level || '';
  const workExpRaw = String(
    profile.onboardingAnswers?.mbaWorkExperience
    || profile.onboardingAnswers?.masterWorkExperience
    || profile.profileFitAnswers?.workExperience
    || '',
  ).trim();
  const isFresher = /fresher|no experience|less than 1|none/i.test(workExpRaw) || !workExpRaw;
  const fx = liveFxRatesFrom(fxInput);
  const fxNote = fx.rates
    ? `live exchange rate from ${fx.source || 'the exchange-rate API'}`
    : 'live exchange rate unavailable';
  const loans: LoanGuidance[] = [];

  const byCountry = new Map<string, CountryFitDataset>();
  const orderedCountries: string[] = [];
  for (const row of datasets) {
    if (row && typeof row === 'object' && typeof row.country === 'string' && row.country.trim()) {
      if (!byCountry.has(row.country)) orderedCountries.push(row.country);
      byCountry.set(row.country, row);
    }
  }

  const results: CountryRecommendation[] = [];

  for (const country of orderedCountries) {
    const raw = byCountry.get(country);
    if (!raw || raw.error) {
      results.push(unavailableRecommendation(
        country,
        weights,
        priorities,
        raw?.error || `Information currently unavailable. Live country data was not returned.`,
      ));
      continue;
    }
    const dataset = availableDataset(raw, country);
    if (!dataset) {
      results.push(unavailableRecommendation(
        country,
        weights,
        priorities,
        `${INFORMATION_UNAVAILABLE} The country data response was not valid.`,
      ));
      continue;
    }
    const programmes = dataset.programmes;

    // --- Affordability: live listed tuition converted with live FX ---
    const converted = (programmes?.tuitionByCurrency ?? [])
      .map((range) => {
        const rate = fx.rates?.[range.currency];
        if (!rate || !(range.min > 0)) return null;
        return {
          currency: range.currency,
          minINR: range.min * rate,
          medianINR: (range.median > 0 ? range.median : range.min) * rate,
          maxINR: range.max * rate,
        };
      })
      .filter((item): item is { currency: string; minINR: number; medianINR: number; maxINR: number } => item !== null)
      .sort((a, b) => a.minINR - b.minINR);
    const lowest = converted[0] ?? null;
    const lowestINR = lowest?.minINR ?? null;

    let affordability: CountryFactorResult;
    let withinBudget: boolean | null = null;
    let fundingGap = INFORMATION_UNAVAILABLE;
    if (!programmes || !programmes.offered) {
      affordability = {
        key: 'affordability', label: COUNTRY_FACTOR_LABELS.affordability,
        configuredWeight: weights.affordability, effectiveWeight: null, score: null, available: false,
        detail: programmes
          ? 'Information currently unavailable. No matching programme with a listed fee was returned.'
          : 'Information currently unavailable. Programme fees were not returned by MeetUniversity.',
      };
    } else if (!lowest) {
      affordability = {
        key: 'affordability', label: COUNTRY_FACTOR_LABELS.affordability,
        configuredWeight: weights.affordability, effectiveWeight: null, score: null, available: false,
        detail: fx.rates
          ? `${INFORMATION_UNAVAILABLE} No listed tuition figure in a currency with a live INR conversion rate.`
          : `${INFORMATION_UNAVAILABLE} Live exchange rates could not be loaded, so listed fees cannot be converted to INR.`,
      };
    } else if (budget <= 0) {
      affordability = {
        key: 'affordability', label: COUNTRY_FACTOR_LABELS.affordability,
        configuredWeight: weights.affordability, effectiveWeight: null, score: null, available: false,
        detail: `Lowest listed tuition is about ${formatINR(lowestINR)} per year. Add a budget to check affordability.`,
      };
    } else {
      const score = affordabilityScore(lowest.minINR, budget);
      withinBudget = lowest.minINR <= budget;
      fundingGap = withinBudget
        ? 'No gap on tuition alone. Living costs are missing from the connected data, so a full funding gap cannot be calculated.'
        : `Tuition-only gap: about ${formatINR(lowest.minINR - budget)} per year before living costs.`;
      affordability = {
        key: 'affordability', label: COUNTRY_FACTOR_LABELS.affordability,
        configuredWeight: weights.affordability, effectiveWeight: null, score, available: true,
        detail: `Lowest listed tuition is about ${formatINR(lowest.minINR)} per year against your ${formatINR(budget)} budget (tuition only; living costs are not in the connected data).`,
      };
    }

    // --- Employment: no verified source connected ---
    const employment: CountryFactorResult = {
      key: 'employment', label: COUNTRY_FACTOR_LABELS.employment,
      configuredWeight: weights.employment, effectiveWeight: null, score: null, available: false,
      detail: `${INFORMATION_UNAVAILABLE} The connected APIs do not provide verified employment or salary data.`,
    };

    // --- Post-study work: no verified source connected ---
    const postStudyWork: CountryFactorResult = {
      key: 'postStudyWork', label: COUNTRY_FACTOR_LABELS.postStudyWork,
      configuredWeight: weights.postStudyWork, effectiveWeight: null, score: null, available: false,
      detail: `${INFORMATION_UNAVAILABLE} Post-study work rules are not available from the connected APIs. Check official government immigration sources.`,
    };

    // --- Scholarship availability: live country feed when present ---
    const scholarshipCount = dataset.scholarships?.count ?? null;
    const scholarship: CountryFactorResult = scholarshipCount == null
      ? {
          key: 'scholarship', label: COUNTRY_FACTOR_LABELS.scholarship,
          configuredWeight: weights.scholarship, effectiveWeight: null, score: null, available: false,
          detail: `${INFORMATION_UNAVAILABLE} No country-level scholarship feed is connected right now.`,
        }
      : {
          key: 'scholarship', label: COUNTRY_FACTOR_LABELS.scholarship,
          configuredWeight: weights.scholarship, effectiveWeight: null,
          // Documented relative index: 1 record = 55, 10+ records = 100.
          score: scholarshipCount <= 0 ? 0 : Math.min(100, 50 + scholarshipCount * 5),
          available: true,
          detail: `${scholarshipCount} scholarship record${scholarshipCount === 1 ? '' : 's'} for ${country} in the connected feed. Eligibility is not checked here and funding is not guaranteed.`,
        };

    // --- University quality: usable live ranking values ---
    const topRanked = dataset.universities?.topRanked?.[0] ?? null;
    const universityQuality: CountryFactorResult = topRanked
      ? {
          key: 'universityQuality', label: COUNTRY_FACTOR_LABELS.universityQuality,
          configuredWeight: weights.universityQuality, effectiveWeight: null,
          score: qualityScore(topRanked.rank),
          available: true,
          detail: `Best usable listed rank: #${topRanked.rank} (${topRanked.label}). ${dataset.universities?.rankedCount ?? 0} of ${dataset.universities?.total ?? 0} listed universities have a usable rank. Ranking systems are mixed; confirm the official ranking source.`,
        }
      : {
          key: 'universityQuality', label: COUNTRY_FACTOR_LABELS.universityQuality,
          configuredWeight: weights.universityQuality, effectiveWeight: null, score: null, available: false,
          detail: `${INFORMATION_UNAVAILABLE} No university in the live list has a usable ranking value.`,
        };

    const factors: CountryFactorResult[] = [
      affordability, employment, postStudyWork, scholarship, universityQuality,
    ];

    // --- Overall fit: re-normalise weights over the factors with live data ---
    const availableFactors = factors.filter((f) => f.available && f.score !== null);
    const totalAvailableWeight = availableFactors.reduce((sum, f) => sum + weights[f.key], 0);
    for (const f of factors) {
      f.effectiveWeight = f.available && f.score !== null && totalAvailableWeight > 0
        ? Math.round((weights[f.key] / totalAvailableWeight) * 1000) / 10
        : null;
    }
    const factorCoverage = { available: availableFactors.length, total: COUNTRY_FACTOR_KEYS.length };

    const programmeOffered = programmes ? programmes.offered : null;
    const programmeMissing = level === 'MBA' && programmeOffered === false;
    let fitScore: number | null = null;
    let scoreNote = '';
    if (!programmes) {
      fitScore = null;
      scoreNote = 'Not scored: programme data is unavailable for this country.';
    } else if (programmeMissing) {
      fitScore = null;
      scoreNote = 'Not scored: no MBA-titled programme was found in the live listings for this country.';
    } else if (availableFactors.length === 0 || totalAvailableWeight <= 0) {
      fitScore = null;
      scoreNote = `${INFORMATION_UNAVAILABLE} No scored factor has live data for this country.`;
    } else {
      fitScore = Math.round(
        availableFactors.reduce((sum, f) => sum + (f.score as number) * weights[f.key], 0) /
          totalAvailableWeight,
      );
      scoreNote =
        `Preference-fit score from ${availableFactors.length} of ${COUNTRY_FACTOR_KEYS.length} factors with live data. ` +
        'It is not an admission probability. Factors without data are shown as unavailable and keep their weight out of the score.';
    }

    const programmeEligibility = summariseProgrammeEligibility(programmes, profile, level);

    // --- Explanation ---
    const explanation: string[] = [];
    const addPriorityLine = (priority: CountryPriority) => {
      switch (priority) {
        case 'Affordable education': {
          const f = affordability;
          if (f.available && lowestINR != null && budget > 0) {
            explanation.push(
              withinBudget
                ? `${country} matches your affordability priority on tuition: the lowest listed tuition is about ${formatINR(lowestINR)} per year, within your ${formatINR(budget)} budget. Living costs are not in the connected data, so check the full cost before deciding.`
                : `${country} does not match your affordability priority on tuition alone: the lowest listed tuition is about ${formatINR(lowestINR)} per year, above your ${formatINR(budget)} budget.`,
            );
          } else {
            explanation.push(`${country}: ${f.detail}`);
          }
          break;
        }
        case 'Better university rankings': {
          const f = universityQuality;
          if (f.available && topRanked) {
            explanation.push(
              `${country} matches your university-ranking priority on the live listings: the best usable listed rank is #${topRanked.rank} (${topRanked.label}). Ranking systems are mixed, so verify the official ranking source.`,
            );
          } else {
            explanation.push(`${country}: university-ranking data is unavailable from the connected data.`);
          }
          break;
        }
        case 'Employment opportunities':
          explanation.push(
            `You selected employment opportunities. ${country} could not be scored on employment because the connected APIs do not provide verified employment or salary data.`,
          );
          break;
        case 'Post-study work opportunities':
          explanation.push(
            `You selected post-study work opportunities. Post-study work conditions for ${country} are unavailable from the connected APIs; check official government immigration sources.`,
          );
          break;
        case 'Scholarships and financial support':
          if (scholarshipCount != null) {
            explanation.push(
              `${country} lists ${scholarshipCount} scholarship record${scholarshipCount === 1 ? '' : 's'} in the connected scholarship feed. This does not mean you are eligible or guaranteed funding.`,
            );
          } else {
            explanation.push(
              `${country}: country-level scholarship availability is unavailable from the connected APIs right now.`,
            );
          }
          break;
        case 'International exposure':
          explanation.push(
            `You selected international exposure. The connected APIs do not provide a verified measure for this priority, so it did not change the score for ${country}.`,
          );
          break;
        case 'Immigration opportunities (subject to eligibility)':
          explanation.push(
            `You selected immigration opportunities (subject to eligibility). Long-term immigration rules for ${country} are unavailable from the connected APIs; verify official government sources and your eligibility.`,
          );
          break;
      }
    };
    if (priorities.length > 0) priorities.forEach(addPriorityLine);
    else {
      explanation.push(
        `No priority was selected, so ${country} is ranked with the default weights: affordability, employment, post-study work, scholarships and university quality.`,
      );
    }

    if (dataset.programmes) {
      if (level === 'MBA') {
        explanation.push(
          programmeOffered
            ? `${country} lists ${dataset.programmes.courseCount} MBA-titled programme${dataset.programmes.courseCount === 1 ? '' : 's'} from ${dataset.programmes.collegeCount} institution${dataset.programmes.collegeCount === 1 ? '' : 's'} in the live MeetUniversity data.`
            : `No MBA-titled programme was found in the live MeetUniversity listings for ${country}. Confirm directly before shortlisting.`,
        );
      } else {
        explanation.push(
          programmeOffered
            ? `${country} lists ${dataset.programmes.courseCount} matching ${level || 'selected'} programme${dataset.programmes.courseCount === 1 ? '' : 's'} in the live MeetUniversity data.`
            : `No matching ${level || 'selected'} programme was found in the live MeetUniversity listings for ${country}.`,
        );
      }
    }
    explanation.push(`${country}: ${programmeEligibility.summary}`);

    if (level === 'MBA' || level === "Master's") {
      explanation.push(
        isFresher
          ? 'The live data does not state work-experience requirements. Check that each programme accepts your experience level.'
          : `The live data does not state work-experience requirements. Your experience (${workExpRaw || 'shared'}) was recorded; confirm each programme.`,
      );
    }

    // --- Tuition, living and total cost ---
    const tuitionParts = (programmes?.tuitionByCurrency ?? []).map(
      (range) => `${range.currency} ${formatCurrencyAmount(range.min, range.currency)}–${formatCurrencyAmount(range.max, range.currency)}`,
    );
    const tuitionSummary = !programmes || tuitionParts.length === 0
      ? INFORMATION_UNAVAILABLE
      : `${tuitionParts.join(' · ')} per year (listed tuition; varies by programme)`;
    const lowestTuitionText = lowest != null
      ? `About ${formatINR(lowest.minINR)} per year (lowest listed tuition, INR estimate using ${fxNote}${fx.updatedAt ? `, updated ${fx.updatedAt}` : ''})`
      : INFORMATION_UNAVAILABLE;
    const totalAnnualCostNote = lowest != null
      ? `Tuition-only estimate: about ${formatINR(lowest.minINR)} per year. Living expenses are ${INFORMATION_UNAVAILABLE.toLowerCase()} so a full annual total cannot be calculated.`
      : `Living expenses and tuition are not both available, so a full annual total cannot be calculated.`;

    // --- Budget status (four bands) ---
    let budgetStatus: CountryBudgetStatus = 'insufficient_cost_information';
    if (budget > 0 && lowestINR != null) {
      if (lowestINR > budget) {
        budgetStatus = profile.needsScholarship ? 'potentially_within_budget_with_funding' : 'above_budget';
      } else {
        // Tuition fits, but living costs are missing, so full cost is unknown.
        budgetStatus = 'insufficient_cost_information';
      }
    }

    // --- Warnings and limitations ---
    const warnings: string[] = [];
    const limitations: string[] = [];
    if (level === 'MBA' && programmeOffered === false) {
      warnings.push('No MBA-titled programme was found in the live listings. Confirm directly before shortlisting.');
    }
    if (level === 'MBA' && isFresher) {
      warnings.push('You have no work experience. MBA programmes can require work experience, and the live data does not state which programmes accept fresh graduates.');
    }
    if (withinBudget === false && lowestINR != null) {
      warnings.push(`The lowest listed tuition (about ${formatINR(lowestINR)} per year) is above your ${formatINR(budget)} budget. You would need a scholarship, an education loan, or a lower-cost option.`);
    }
    if (withinBudget === true) {
      warnings.push('Tuition fits your budget, but living costs are missing from the connected data. Confirm the full cost with each university.');
    }
    if (!dataset.scholarships) {
      warnings.push('Country-level scholarship availability is unavailable. Do not assume that funding is available.');
    }
    if (profile.needsScholarship) {
      warnings.push('You plan to use a scholarship or education loan. Scholarships are competitive and never guaranteed; education loans must be repaid.');
    }
    if (dataset.programmes && dataset.programmes.executiveCourseCount > 0) {
      warnings.push(`${dataset.programmes.executiveCourseCount} listed programme title(s) mention "Executive". Check whether they require work experience before applying.`);
    }

    limitations.push(`Living expenses: ${INFORMATION_UNAVAILABLE}`);
    limitations.push(`Employment opportunities: ${INFORMATION_UNAVAILABLE}`);
    limitations.push(`Post-study work conditions: ${INFORMATION_UNAVAILABLE}`);
    limitations.push(`Work-experience requirement: ${INFORMATION_UNAVAILABLE}`);
    limitations.push(`Admission requirements: ${INFORMATION_UNAVAILABLE} except English-test scores that some listed programmes show.`);
    limitations.push('Tuition comes from the live MeetUniversity listings for this country, course and level. It may not cover every university.');
    limitations.push('University rankings in the live feed use mixed systems and are incomplete.');
    if (lowest == null) {
      limitations.push(fx.rates
        ? 'No listed tuition figure in a currency with a live INR conversion rate was available.'
        : 'Live exchange rates were unavailable, so listed fees could not be converted to INR.');
    } else if (converted.length < (programmes?.tuitionByCurrency?.length ?? 0)) {
      limitations.push('Some listed fees use currencies without a live INR conversion rate, so they are excluded from the INR estimate.');
    }

    const disadvantages = [
      ...(level === 'MBA' && programmeOffered === false
        ? ['No MBA-titled programme found in the live listings.']
        : []),
      ...(withinBudget === false && lowestINR != null
        ? [`Lowest listed tuition is above your budget by about ${formatINR(lowestINR - budget)} per year before living costs.`]
        : []),
      ...(level === 'MBA' && isFresher
        ? ['Live data does not confirm which MBA programmes accept fresh graduates.']
        : []),
      ...(lowest == null ? ['Tuition data unavailable for your budget check.'] : []),
      'Living expenses, employment outcomes and visa rules are not in the connected APIs.',
    ];

    const ielts = programmes?.ielts ?? [];
    const admissionSummary = [
      `Admission requirements: ${INFORMATION_UNAVAILABLE}`,
      ielts.length > 0
        ? `Some listed programmes show IELTS scores: ${ielts.slice(0, 4).join(', ')}.`
        : 'No IELTS score is listed in the live data.',
      marks > 0
        ? `Your academic score (${marks}%) must be checked against each programme's official criteria.`
        : 'Share an academic score to check eligibility against each programme.',
    ].join(' ');

    results.push({
      country,
      flag: flagForCountry(country),
      fitScore,
      fitLabel: fitScore == null
        ? INFORMATION_UNAVAILABLE
        : factorCoverage.available >= factorCoverage.total
          ? `${fitScore}% preference fit`
          : `${fitScore}% partial fit (${factorCoverage.available} of ${factorCoverage.total} factors available)`,
      factorCoverage,
      weights,
      priorityLabels: priorities,
      factors,
      explanation,
      warnings,
      limitations,
      disadvantages,
      tuitionSummary,
      lowestTuitionINR: lowestINR,
      lowestTuitionText,
      livingExpenses: INFORMATION_UNAVAILABLE,
      totalAnnualCost: INFORMATION_UNAVAILABLE,
      totalAnnualCostNote,
      withinBudget,
      budgetStatus,
      budgetStatusLabel: BUDGET_STATUS_LABEL[budgetStatus],
      fundingGap,
      scholarships: {
        available: scholarshipCount != null,
        summary: scholarship.detail,
      },
      loans,
      loansSummary: LOAN_UNAVAILABLE,
      mba: {
        summary: !programmes
          ? INFORMATION_UNAVAILABLE
          : programmeOffered
            ? `${programmes.courseCount} MBA-titled programme${programmes.courseCount === 1 ? '' : 's'} across ${programmes.collegeCount} institution${programmes.collegeCount === 1 ? '' : 's'}. ${programmes.executiveCourseCount} title(s) mention "Executive".`
            : 'No MBA-titled programme found in the live listings.',
        count: programmes ? programmes.courseCount : null,
        collegeCount: programmes ? programmes.collegeCount : null,
        offered: programmeOffered,
      },
      admission: { summary: admissionSummary, ielts },
      workExperience: {
        requirement: INFORMATION_UNAVAILABLE,
        note: isFresher
          ? 'Fresher profile: confirm that each programme accepts fresh graduates.'
          : `Profile shows ${workExpRaw || 'work experience'}. Confirm the requirement for each programme.`,
      },
      postStudyWork: { summary: postStudyWork.detail },
      employment: { summary: employment.detail },
      programmeEligibility,
      scoreNote,
      sourceNote: `Live MeetUniversity data${dataset.updatedAt ? ` (updated ${dataset.updatedAt})` : ''}; ${fxNote}.`,
      hasLiveData: Boolean(dataset.programmes || dataset.universities),
    });
  }

  return results
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const aScore = a.item.fitScore ?? -1;
      const bScore = b.item.fitScore ?? -1;
      if (bScore !== aScore) return bScore - aScore;
      return a.index - b.index;
    })
    .map(({ item }) => item);
}

export interface CountryFitLoadResult {
  available: boolean;
  countries: CountryFitDataset[];
  error: string;
  fx: FxRatesResponse | null;
  providerUpdatedAt: string | null;
  source: string;
}

/** Fetch live country facts for the onboarding comparison screen. */
export async function loadCountryFitData(
  profile: StudentProfile,
  countries?: readonly string[],
): Promise<CountryFitLoadResult> {
  try {
    const res = await api.countryFit.data({
      ...(countries && countries.length ? { countries: [...countries] } : {}),
      level: profile.level || '',
      course: profile.course || '',
    });
    const fx = res?.fx && typeof res.fx === 'object' ? res.fx : null;
    if (!res || res.success === false) {
      return {
        available: false,
        countries: [],
        error: res?.error || 'Could not load country information right now. Try again.',
        fx,
        providerUpdatedAt: null,
        source: res?.source || 'MeetUniversity',
      };
    }
    if (res.available === false) {
      return {
        available: false,
        countries: [],
        error: res.error || `${INFORMATION_UNAVAILABLE} Country data could not be loaded right now.`,
        fx,
        providerUpdatedAt: null,
        source: res.source || 'MeetUniversity',
      };
    }
    const rows = Array.isArray(res.countries)
      ? res.countries.filter((row): row is CountryFitDataset =>
          Boolean(row) &&
          typeof row === 'object' &&
          typeof row.country === 'string' &&
          Boolean(row.country.trim()) &&
          (typeof row.portalCountry === 'string' || Boolean(row.error)),
        )
      : [];
    return {
      available: true,
      countries: rows,
      error: '',
      fx,
      providerUpdatedAt: res.providerUpdatedAt || null,
      source: res.source || 'MeetUniversity',
    };
  } catch (error) {
    return {
      available: false,
      countries: [],
      error:
        error instanceof Error && error.message
          ? error.message
          : 'Could not load country information right now. Try again.',
      fx: null,
      providerUpdatedAt: null,
      source: 'MeetUniversity',
    };
  }
}

/** Test-only helper for checking whether a country object is usable. */
export function isUsableCountryDataset(dataset: unknown): dataset is CountryFitDataset {
  return Boolean(
    dataset &&
    typeof dataset === 'object' &&
    typeof (dataset as CountryFitDataset).country === 'string' &&
    !(dataset as CountryFitDataset).error,
  );
}
