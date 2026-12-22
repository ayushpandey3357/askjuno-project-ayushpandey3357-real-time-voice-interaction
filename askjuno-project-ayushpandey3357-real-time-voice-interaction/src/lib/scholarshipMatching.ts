// ============================================================================
// ASK JUNO — profile-based scholarship matching
// ============================================================================
// This is NOT an official eligibility decision. It compares structured API
// fields with the student's Ask Juno profile and labels missing evidence as
// unknown. The API eligibility check (India eligibility) is kept separate.
// ============================================================================
import type { EngineScholarship } from './api.ts';

export type ScholarshipMatchCategory = 'best' | 'potential' | 'unknown' | 'not_eligible';
export type ApiEligibilityStatus = 'verified' | 'not_eligible' | 'unknown';
export type DeadlineState = 'upcoming' | 'closing_soon' | 'expired' | 'closed' | 'unknown';

export interface ScholarshipMatchProfile {
  nationality: string | null;
  destination: string | null;
  preferredCountry: string | null;
  programmeLevel: string | null;
  preferredCourse: string | null;
  highestQualification: string | null;
  marks: number | null;
  annualTuitionBudget: number | null;
  budgetCurrency: string;
  needsScholarship: boolean;
}

export interface ScholarshipMatch {
  category: ScholarshipMatchCategory;
  categoryLabel: string;
  reasons: string[];
  missingProfileFields: string[];
  apiEligibility: ApiEligibilityStatus;
  deadlineState: DeadlineState;
}

export interface ScholarshipWithMatch {
  scholarship: EngineScholarship;
  match: ScholarshipMatch;
}

export const EMPTY_MATCH_PROFILE: ScholarshipMatchProfile = {
  nationality: null,
  destination: null,
  preferredCountry: null,
  programmeLevel: null,
  preferredCourse: null,
  highestQualification: null,
  marks: null,
  annualTuitionBudget: null,
  budgetCurrency: 'INR',
  needsScholarship: false,
};

export const MATCH_CATEGORY_LABELS: Record<ScholarshipMatchCategory, string> = {
  best: 'Best Match',
  potential: 'Other Potential Match',
  unknown: 'Eligibility Unknown',
  not_eligible: 'Not Eligible',
};

const COUNTRY_ALIASES: Record<string, string> = {
  india: 'india',
  indian: 'india',
  in: 'india',
  usa: 'usa',
  us: 'usa',
  'united states': 'usa',
  'united states of america': 'usa',
  america: 'usa',
  uk: 'uk',
  'united kingdom': 'uk',
  britain: 'uk',
  'great britain': 'uk',
  england: 'uk',
  uae: 'uae',
  'united arab emirates': 'uae',
  canada: 'canada',
  canadian: 'canada',
  australia: 'australia',
  australian: 'australia',
  germany: 'germany',
  german: 'germany',
  france: 'france',
  french: 'france',
  japan: 'japan',
  japanese: 'japan',
};

const BROAD_OPEN_NATIONALITY_TERMS = [
  'all nationalities',
  'open to all',
  'all countries',
  'any nationality',
  'international students',
  'international',
  'worldwide',
  'global',
];
const BROAD_UNCLEAR_NATIONALITY_TERMS = [
  'developing',
  'low income',
  'low-income',
  'eligible countries',
  'specific countries',
  'commonwealth',
  'african union',
  'oecd',
  'eu/eea',
];

const LEVEL_GROUPS: { family: string; terms: string[] }[] = [
  { family: 'phd', terms: ['phd', 'doctorate', 'doctoral', 'doctor of philosophy', 'ph.d'] },
  { family: 'master', terms: ['master', 'masters', 'mba', 'm.tech', 'mtech', 'mca', 'postgraduate', 'post graduate', 'pg diploma', 'postgrad'] },
  { family: 'bachelor', terms: ['bachelor', 'bachelors', 'b.tech', 'btech', 'bba', 'undergraduate', 'undergrad'] },
  { family: 'diploma', terms: ['diploma', 'advanced diploma'] },
];

const FIELD_GROUPS: string[][] = [
  ['computer science', 'computing', 'information technology', 'software engineering', 'software', 'computer', 'cs'],
  ['engineering', 'technology', 'technical', 'stem'],
  ['management', 'business', 'mba', 'administration', 'commerce', 'finance', 'accounting', 'economics'],
  ['medical', 'medicine', 'health', 'mbbs', 'nursing', 'pharmacy'],
  ['science', 'mathematics', 'physics', 'chemistry', 'biology', 'statistics'],
  ['arts', 'humanities', 'design', 'literature', 'history'],
  ['law', 'legal', 'llb'],
];

function norm(value: string | null | undefined): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalCountry(value: string | null | undefined): string {
  const text = norm(value);
  if (!text) return '';
  return COUNTRY_ALIASES[text] ?? text;
}

function sameNationality(left: string, right: string): boolean {
  const a = canonicalCountry(left);
  const b = canonicalCountry(right);
  if (!a || !b) return false;
  if (a === b) return true;
  return a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a));
}

function hasPhrase(text: string, phrase: string): boolean {
  return text === phrase || text.includes(phrase);
}

/** Parse the API's India eligibility text without assuming a missing value means eligible. */
export function normalizeApiEligibility(raw: string | null | undefined): ApiEligibilityStatus {
  const text = norm(raw);
  if (!text) return 'unknown';
  if (
    text.includes('not eligible')
    || text.includes('not_eligible')
    || text.includes('ineligible')
    || text === 'no'
    || text === 'false'
  ) {
    return 'not_eligible';
  }
  if (
    text.includes('unverified')
    || text.includes('not verified')
    || text.includes('unknown')
    || text.includes('pending')
  ) {
    return 'unknown';
  }
  if (text === 'verified' || text === 'eligible' || text === 'confirmed' || text === 'yes' || text === 'true') {
    return 'verified';
  }
  return 'unknown';
}

export function getDeadlineState(item: EngineScholarship, now: Date = new Date()): DeadlineState {
  const status = norm(item.applicationStatus);
  if (['closed', 'expired', 'withdrawn', 'inactive', 'not open'].some((word) => status.includes(word))) {
    return 'closed';
  }
  if (item.applicationDeadlineIso) {
    const end = Date.parse(`${item.applicationDeadlineIso}T23:59:59.999Z`);
    if (Number.isFinite(end)) {
      if (end < now.getTime()) return 'expired';
      const daysLeft = (end - now.getTime()) / 86_400_000;
      return daysLeft <= 30 ? 'closing_soon' : 'upcoming';
    }
  }
  return 'unknown';
}

function levelFamily(value: string): string | null {
  const text = norm(value);
  if (!text) return null;
  if (hasPhrase(text, 'all level') || hasPhrase(text, 'any level') || text === 'any' || text === 'all') return 'any';
  for (const group of LEVEL_GROUPS) {
    if (group.terms.some((term) => text === term || text.includes(term))) return group.family;
  }
  return null;
}

function levelsMatch(studentLevel: string | null, levels: string[]): 'match' | 'no_match' | 'unknown' {
  if (!studentLevel || !norm(studentLevel)) return 'unknown';
  if (levels.length === 0) return 'unknown';
  const studentFamily = levelFamily(studentLevel);
  if (!studentFamily) return 'unknown';
  const families = levels.map(levelFamily);
  if (families.includes('any') || families.includes(studentFamily)) return 'match';
  if (families.every((family) => family == null)) return 'unknown';
  return 'no_match';
}

function fieldAliasSet(value: string): Set<string> {
  const text = norm(value);
  const out = new Set<string>();
  if (!text) return out;
  out.add(text);
  for (const group of FIELD_GROUPS) {
    const groupMatches = group.some((term) => text === term || text.includes(term));
    if (groupMatches) {
      for (const term of group) out.add(term);
    }
  }
  return out;
}

function fieldsMatch(studentField: string | null, fields: string[]): 'match' | 'no_match' | 'unknown' {
  if (!studentField || !norm(studentField)) return 'unknown';
  if (fields.length === 0) return 'unknown';
  const studentAliases = fieldAliasSet(studentField);
  if (studentAliases.size === 0) return 'unknown';
  for (const field of fields) {
    for (const alias of fieldAliasSet(field)) {
      if (studentAliases.has(alias)) return 'match';
    }
  }
  // A very broad field name such as "Any" or "All fields" is not a conflict.
  if (fields.some((field) => ['any', 'all', 'any field', 'all fields', 'open'].includes(norm(field)))) return 'match';
  return 'no_match';
}

function nationalityCheck(
  studentNationality: string | null,
  eligible: string[],
): 'match' | 'no_match' | 'unknown' | 'open' {
  if (!studentNationality || !norm(studentNationality)) return 'unknown';
  if (eligible.length === 0) return 'unknown';
  const list = eligible.map(norm);
  if (list.some((item) => BROAD_OPEN_NATIONALITY_TERMS.some((term) => hasPhrase(item, term)))) return 'open';
  if (list.some((item) => sameNationality(item, studentNationality))) return 'match';
  if (list.some((item) => BROAD_UNCLEAR_NATIONALITY_TERMS.some((term) => hasPhrase(item, term)))) return 'unknown';
  return 'no_match';
}

function countryFit(item: EngineScholarship, profile: ScholarshipMatchProfile): boolean | null {
  const itemCountry = canonicalCountry(item.countryName || item.countrySlug);
  const preferred = canonicalCountry(profile.preferredCountry);
  if (preferred) {
    return itemCountry === preferred
      || canonicalCountry(item.countrySlug) === preferred
      || sameNationality(itemCountry, preferred);
  }
  const destination = norm(profile.destination);
  if (destination === 'india') return canonicalCountry(item.countrySlug) === 'india' || itemCountry === 'india';
  if (destination === 'abroad') {
    const isIndia = canonicalCountry(item.countrySlug) === 'india' || itemCountry === 'india';
    return !isIndia;
  }
  return null;
}

export function getMissingProfileFields(profile: ScholarshipMatchProfile): string[] {
  const missing: string[] = [];
  if (!norm(profile.nationality)) missing.push('nationality');
  if (!norm(profile.programmeLevel) || !levelFamily(profile.programmeLevel ?? '')) missing.push('programme level');
  if (!norm(profile.preferredCourse)) missing.push('course or field');
  if (!norm(profile.highestQualification)) missing.push('highest qualification');
  return missing;
}

function budgetReason(profile: ScholarshipMatchProfile, item: EngineScholarship): string {
  if (!profile.needsScholarship) return 'You did not mark that you need a scholarship.';
  if (profile.annualTuitionBudget == null) {
    return 'No annual tuition budget is saved, so budget fit was not checked.';
  }
  const budget = `${profile.budgetCurrency} ${profile.annualTuitionBudget.toLocaleString('en-IN')}`;
  if (item.awardAmount != null && item.currency) {
    if (item.currency.toUpperCase() === profile.budgetCurrency.toUpperCase()) {
      return `Your annual tuition budget is ${budget}. The listed award value is ${item.currency} ${item.awardAmount.toLocaleString('en-IN')}. Check the funding period on the official page.`;
    }
    return `Your annual tuition budget is ${budget}. The award is in ${item.currency}; Ask Juno does not convert currencies, so it does not compare them.`;
  }
  return `You marked that you need a scholarship. Your annual tuition budget is ${budget}. The listed award value is not a number, so budget fit was not checked.`;
}

export function matchScholarship(
  item: EngineScholarship,
  profile: ScholarshipMatchProfile,
  now: Date = new Date(),
): ScholarshipMatch {
  const reasons: string[] = [];
  const conflicts: string[] = [];
  const missingProfileFields = getMissingProfileFields(profile);
  const apiEligibility = normalizeApiEligibility(item.indiaEligibility);
  const deadlineState = getDeadlineState(item, now);

  // Deadline and open/closed status
  if (deadlineState === 'closed') {
    conflicts.push(`Application status is "${item.applicationStatus}", so this award is not open.`);
  } else if (deadlineState === 'expired') {
    conflicts.push(`The listed deadline (${item.applicationDeadline}) has passed.`);
  } else if (deadlineState === 'closing_soon') {
    reasons.push(`Deadline is close: ${item.applicationDeadline}.`);
  } else if (deadlineState === 'upcoming') {
    reasons.push(`Deadline: ${item.applicationDeadline}.`);
  } else {
    reasons.push('The API does not list a deadline or open status. Check the official page.');
  }

  // Study level
  const levelResult = levelsMatch(profile.programmeLevel, item.studyLevels);
  if (levelResult === 'no_match' && profile.programmeLevel) {
    conflicts.push(`Study levels listed (${item.studyLevels.join(', ')}) do not include your programme level (${profile.programmeLevel}).`);
  } else if (levelResult === 'match') {
    reasons.push(`Study level fits: ${item.studyLevels.join(', ')} includes your ${profile.programmeLevel} level.`);
  } else if (profile.programmeLevel) {
    reasons.push('The API does not list study levels, so level fit is not confirmed.');
  }

  // Study field
  const fieldResult = fieldsMatch(profile.preferredCourse, item.studyFields);
  if (fieldResult === 'no_match' && profile.preferredCourse) {
    conflicts.push(`Study fields listed (${item.studyFields.join(', ')}) do not include your course or field (${profile.preferredCourse}).`);
  } else if (fieldResult === 'match') {
    reasons.push(`Study field fits: ${item.studyFields.join(', ')} relates to your ${profile.preferredCourse} background.`);
  } else if (profile.preferredCourse) {
    reasons.push('The API does not list study fields, so field fit is not confirmed.');
  }

  // Nationality and API eligibility verification (kept separate)
  const studentIsIndia = canonicalCountry(profile.nationality) === 'india';
  const nationality = nationalityCheck(profile.nationality, item.eligibleNationalities);
  if (studentIsIndia && apiEligibility === 'not_eligible') {
    conflicts.push('The API eligibility check says India is not eligible.');
  } else if (nationality === 'no_match' && profile.nationality) {
    conflicts.push(`Eligible nationalities (${item.eligibleNationalities.join(', ')}) do not include ${profile.nationality}.`);
  } else if (nationality === 'open') {
    reasons.push('Eligible nationalities are open to all or international students.');
  } else if (nationality === 'match') {
    reasons.push(`Your nationality (${profile.nationality}) is listed as eligible.`);
  }

  if (apiEligibility === 'verified') {
    reasons.push(
      studentIsIndia
        ? 'API eligibility verification: verified for India.'
        : 'API eligibility verification: verified for India. This does not confirm eligibility for your nationality.',
    );
  } else if (apiEligibility === 'not_eligible') {
    if (!studentIsIndia) {
      reasons.push('API eligibility verification: not eligible for India. This check does not cover your nationality.');
    }
  } else {
    reasons.push(
      item.indiaEligibility
        ? `API eligibility verification: ${item.indiaEligibility} (not confirmed).`
        : 'API eligibility verification: not provided.',
    );
  }

  // Preferred destination / country
  const countryResult = countryFit(item, profile);
  const countryLabel = item.countryName || item.countrySlug || 'This country';
  if (countryResult === true) {
    reasons.push(`Country fit: ${countryLabel} matches your preferred destination.`);
  } else if (countryResult === false) {
    reasons.push(`Country note: ${countryLabel} is not your preferred country or destination.`);
  }

  // Academic qualifications and marks
  if (profile.highestQualification) {
    reasons.push(`Highest qualification on your profile: ${profile.highestQualification}.`);
  }
  if (profile.marks != null) {
    reasons.push(`Marks on your profile: ${profile.marks}%. The API does not provide a structured grade cutoff, so Ask Juno does not use marks to confirm eligibility.`);
  }

  // Budget context
  reasons.push(budgetReason(profile, item));

  if (missingProfileFields.length > 0) {
    reasons.push(`Complete your profile to check this match: add ${missingProfileFields.join(', ')}.`);
  }

  const hasEligibilityEvidence = (studentIsIndia && apiEligibility === 'verified')
    || nationality === 'match'
    || nationality === 'open';

  let category: ScholarshipMatchCategory;
  if (conflicts.length > 0) {
    category = 'not_eligible';
    reasons.unshift(...conflicts);
  } else if (missingProfileFields.length > 0) {
    category = 'unknown';
    reasons.unshift('Your profile is missing information needed to match this scholarship.');
  } else if (!hasEligibilityEvidence) {
    category = 'unknown';
    reasons.unshift('No supporting eligibility evidence was found for your nationality. This is not a rejection.');
  } else if (levelResult === 'unknown' || fieldResult === 'unknown') {
    category = 'unknown';
    reasons.unshift('The API does not list enough study criteria to confirm this match.');
  } else if (countryResult === true && levelResult === 'match' && fieldResult === 'match') {
    category = 'best';
    reasons.unshift('Best match: your profile aligns with the listed criteria and the API data has eligibility evidence.');
  } else {
    category = 'potential';
    reasons.unshift('Other potential match: eligibility evidence is present, but at least one profile preference is not a full match.');
  }

  return {
    category,
    categoryLabel: MATCH_CATEGORY_LABELS[category],
    reasons,
    missingProfileFields,
    apiEligibility,
    deadlineState,
  };
}

export function matchScholarships(
  scholarships: EngineScholarship[],
  profile: ScholarshipMatchProfile,
  now: Date = new Date(),
): ScholarshipWithMatch[] {
  return scholarships.map((scholarship) => ({
    scholarship,
    match: matchScholarship(scholarship, profile, now),
  }));
}
