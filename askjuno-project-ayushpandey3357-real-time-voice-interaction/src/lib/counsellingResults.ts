// ============================================================================
// ASK JUNO — recommendation card models
// ============================================================================
// Pure presentation helpers for the final counselling results. University data
// comes only from MeetUniversity rows (through the existing API proxy) and
// scholarships only from the live Scholarship Engine catalogue. Nothing here
// invents a university, fee, deadline or award: missing API fields stay
// explicitly unavailable.
// ============================================================================

import type { College, CollegeCourse, Scholarship, StudentProfile } from '../types.ts';
import { convertToINR } from './fx.ts';
import {
  courseMatchesField,
  courseMatchesLevel,
  courseMatchesSpecialization,
  scoreCollege,
} from './recommender.ts';
import { isScholarshipPlaceholder } from './scholarshipService.ts';
import {
  hasUniversityRankingPriority,
  sortByUniversityRanking,
} from './universityRanking.ts';

export const NOT_LISTED = 'Not available';

export type MatchTone = 'emerald' | 'indigo' | 'amber' | 'neutral';

export interface UniversityCourseModel {
  name: string;
  level: string;
  duration: string;
  fee: string;
}

export interface UniversityMatchModel {
  percent: number | null;
  label: string;
  tone: MatchTone;
  eligibility: string;
  budget: string;
  reasons: string[];
}

export interface UniversityCardModel {
  college: College;
  name: string;
  location: string;
  courses: UniversityCourseModel[];
  tuition: { listed: string; inr: string };
  match: UniversityMatchModel;
  /** Numeric ranking score from published API fields only. */
  score: number;
  eligibilityStatus: string;
  countryPreferred: boolean;
  scholarshipCountForCountry: number;
}

function listedFee(amount: number | null | undefined, currency: string | undefined, fxRates: Record<string, number> | null): { listed: string; inr: string } {
  const fee = Number(amount);
  const code = String(currency || '').trim().toUpperCase();
  if (!Number.isFinite(fee) || fee <= 0 || !/^[A-Z]{3}$/.test(code)) {
    return { listed: NOT_LISTED, inr: '' };
  }
  const listed = `${code} ${fee.toLocaleString('en-IN')} / year`;
  const inrValue = convertToINR(fee, code, fxRates);
  const inr = inrValue != null && code !== 'INR'
    ? `≈ ₹${Math.round(inrValue).toLocaleString('en-IN')} / year`
    : '';
  return { listed, inr };
}

function relevantCourses(college: College, profile: StudentProfile): CollegeCourse[] {
  const details = Array.isArray(college.courseDetails) ? college.courseDetails.filter(Boolean) : [];
  if (details.length === 0) return [];
  const levelPool = profile.level ? details.filter((course) => courseMatchesLevel(course, profile.level)) : details;
  if (levelPool.length === 0) return [];
  const selectedCourse = String(profile.course || '').trim();
  if (!selectedCourse || selectedCourse === 'Other') return levelPool.slice(0, 3);
  // If a field is selected, never fall back to an unrelated programme at the
  // same level. A card with no matching programme is honest; an MSc Mechanical
  // Engineering card for a Computer Science applicant is not.
  const coursePool = levelPool.filter((course) => courseMatchesField(course, profile));
  if (coursePool.length === 0) return [];
  const specialisationPool = coursePool.filter((course) => courseMatchesSpecialization(course, profile));
  const remaining = coursePool.filter((course) => !specialisationPool.includes(course));
  return [...specialisationPool, ...remaining].slice(0, 3);
}

function eligibilityLabel(collegeRec: ReturnType<typeof scoreCollege>): string {
  switch (collegeRec.eligibilityStatus) {
    case 'eligible':
      return 'Meets published API criteria';
    case 'potentially_eligible':
      return 'Insufficient published criteria';
    case 'does_not_meet_published_requirements':
      return 'Does not meet published criteria';
    case 'not_eligible':
      return 'Does not match this pathway';
    default:
      return 'Eligibility not available';
  }
}

function matchTone(collegeRec: ReturnType<typeof scoreCollege>): MatchTone {
  if (collegeRec.eligibilityStatus === 'eligible') return 'emerald';
  if (
    collegeRec.eligibilityStatus === 'does_not_meet_published_requirements' ||
    collegeRec.eligibilityStatus === 'not_eligible'
  ) {
    return 'amber';
  }
  return 'indigo';
}

function preferredCountryValues(profile: StudentProfile): string[] {
  // An India destination uses regions (North, West, ...), not preferred
  // countries, and a "Both" plan intentionally includes India alongside the
  // international choices. Only an Abroad plan has a preferred-country list
  // that can restrict the shortlist without hiding India.
  if (profile.destination === 'India') return [];
  const chosen = Array.isArray(profile.preferredCountries)
    ? profile.preferredCountries.map((country) => String(country || '').trim()).filter(Boolean)
    : [];
  const locationText = String(profile.location || '').trim();
  const fallback = locationText
    .split(',')
    .map((country) => country.trim())
    .filter((country) => Boolean(country) && !/^open to suggestions$/i.test(country) && !/^other/i.test(country));
  // `location` is the answer the student can see and edit. Prefer it whenever
  // it names countries so a new selection cannot be overridden by an older
  // `preferredCountries` array saved by a previous plan. "Open to suggestions"
  // is an explicit no-preference answer and must not fall back to stale chips.
  // Only legacy profiles that kept the array without a location use the array.
  const values = /^open to suggestions$/i.test(locationText)
    ? []
    : fallback.length > 0
      ? fallback
      : chosen;
  return [...new Set(values.map((country) => canonicalScholarshipCountry(country)).filter(Boolean))];
}

function collegeCountryValue(college: College): string {
  return canonicalScholarshipCountry(college.country);
}

function scholarshipSignalsForCollege(
  college: College,
  scholarships: Scholarship[] | undefined,
): { loaded: boolean; count: number; withoutDestination: number } {
  if (!Array.isArray(scholarships)) {
    return { loaded: false, count: 0, withoutDestination: 0 };
  }
  const target = collegeCountryValue(college);
  let count = 0;
  let withoutDestination = 0;
  for (const scholarship of scholarships) {
    const destination = canonicalScholarshipCountry(scholarship.countrySlug)
      || (!scholarship.forAbroad ? 'india' : '');
    if (!destination) {
      withoutDestination += 1;
    } else if (target && destination === target) {
      count += 1;
    }
  }
  return { loaded: true, count, withoutDestination };
}

export function buildUniversityCard(
  college: College,
  profile: StudentProfile,
  fxRates: Record<string, number> | null = null,
  scholarships?: Scholarship[],
): UniversityCardModel {
  const courses = relevantCourses(college, profile);
  const primary = courses[0];
  // A college-level annual fee is only a safe fallback when the provider did
  // not return programme rows. With rows but no relevant programme it would
  // describe a course the card is not showing.
  const hasDetails = Array.isArray(college.courseDetails) && college.courseDetails.length > 0;
  const fee = primary?.fee != null ? primary.fee : (hasDetails ? null : college.annualFees);
  const currency = primary?.currency || (hasDetails ? '' : college.currency);
  const preferredCountries = preferredCountryValues(profile);
  const country = collegeCountryValue(college);
  const countryPreferred = Boolean(country) && preferredCountries.includes(country);
  const scholarshipSignals = scholarshipSignalsForCollege(college, scholarships);
  const rec = scoreCollege(college, profile, fxRates, {
    preferredCountries,
    scholarshipCountForCountry: scholarshipSignals.count,
    scholarshipCatalogueLoaded: scholarshipSignals.loaded,
    scholarshipsWithoutDestination: scholarshipSignals.withoutDestination,
  });
  const location = [college.city, college.state, college.country]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(', ');

  const reasons = [...rec.reasons, ...rec.gaps].filter(Boolean).slice(0, 3);

  return {
    college,
    name: college.name,
    location: location || NOT_LISTED,
    courses: courses.map((course) => ({
      name: String(course.name || '').trim() || NOT_LISTED,
      level: String(course.level || '').trim(),
      duration: String(course.duration || '').trim(),
      fee: listedFee(course.fee, course.currency, fxRates).listed,
    })),
    tuition: listedFee(fee, currency, fxRates),
    match: {
      percent: rec.matchPercent,
      label: rec.matchPercent != null
        ? `${rec.matchPercent}% verified match`
        : `${rec.score}/100 preference fit`,
      tone: matchTone(rec),
      eligibility: eligibilityLabel(rec),
      budget: rec.budgetStatusLabel,
      reasons,
    },
    score: rec.score,
    eligibilityStatus: rec.eligibilityStatus,
    countryPreferred,
    scholarshipCountForCountry: scholarshipSignals.count,
  };
}

export function buildUniversityCards(
  colleges: College[],
  profile: StudentProfile,
  fxRates: Record<string, number> | null = null,
  scholarships?: Scholarship[],
): UniversityCardModel[] {
  return (Array.isArray(colleges) ? colleges : []).map((college) =>
    buildUniversityCard(college, profile, fxRates, scholarships),
  );
}

export interface UniversityRecommendationSections {
  /**
   * Highest-ranked records. For an Abroad plan with selected countries this is
   * restricted to those countries; otherwise it covers every loaded country.
   */
  bestMatches: UniversityCardModel[];
  /** Preferred-country records not already in Best Matches. */
  preferred: UniversityCardModel[];
  /** Additional global records not already shown above. */
  global: UniversityCardModel[];
  /** Every ranked record, used for totals and tests. */
  ranked: UniversityCardModel[];
  preferredCountries: string[];
  countries: string[];
  /** True when the profile asked for university rankings first. */
  rankingPriority: boolean;
  /** True when the shortlist is restricted to the selected Abroad countries. */
  preferredShortlist: boolean;
}

/**
 * Rank universities from published fields and split them into three disjoint
 * sections. A university appears exactly once across best, preferred and global.
 */
export function rankUniversityRecommendations(
  cards: UniversityCardModel[],
  profile: StudentProfile,
): UniversityRecommendationSections {
  const eligibilityRank: Record<string, number> = {
    eligible: 0,
    potentially_eligible: 1,
    missing_eligibility_information: 2,
    does_not_meet_published_requirements: 3,
    not_eligible: 4,
  };
  const unique = new Map<string, UniversityCardModel>();
  for (const card of Array.isArray(cards) ? cards : []) {
    const key = String(card?.college?.id || `${card?.name}|${card?.college?.country}`);
    if (!key || unique.has(key)) continue;
    unique.set(key, card);
  }
  const relevanceOrder = [...unique.values()].sort((left, right) => {
    const byScore = right.score - left.score;
    if (byScore !== 0) return byScore;
    const byEligibility = (eligibilityRank[left.eligibilityStatus] ?? 9)
      - (eligibilityRank[right.eligibilityStatus] ?? 9);
    if (byEligibility !== 0) return byEligibility;
    const byPreferred = Number(right.countryPreferred) - Number(left.countryPreferred);
    if (byPreferred !== 0) return byPreferred;
    const leftTuition = left.tuition.listed !== NOT_LISTED;
    const rightTuition = right.tuition.listed !== NOT_LISTED;
    if (leftTuition !== rightTuition) return Number(rightTuition) - Number(leftTuition);
    return left.name.localeCompare(right.name);
  });
  const rankingPriority = hasUniversityRankingPriority(profile);
  const ranked = rankingPriority
    ? sortByUniversityRanking(relevanceOrder, (card) => card.college)
    : relevanceOrder;

  // Keep a ranked highlight list while guaranteeing that the grouped lists
  // still have room to show the rest of the catalogue. This is a presentation
  // split, not a recommendation cap: best + preferred + global covers every
  // unique university exactly once, and each section has progressive Load more.
  //
  // When the student selected preferred countries, Best Matches is drawn only
  // from those countries. A worldwide record must never appear in the shortlist
  // just because it has a better rank or score; worldwide records stay in the
  // separately labelled global list below. This remains true when the student
  // chose the university-ranking priority: the ranking order is preserved
  // inside each group instead of collapsing the groups into one worldwide list.
  const preferredCountries = preferredCountryValues(profile);
  const hasPreferredCountries = preferredCountries.length > 0;
  // A "Both" plan keeps India in the worldwide list; only an Abroad plan uses
  // the selected countries as the shortlist boundary.
  const restrictToPreferred = hasPreferredCountries && profile.destination === 'Abroad';
  const preferredRanked = restrictToPreferred
    ? ranked.filter((card) => card.countryPreferred)
    : [];
  const bestLimit = restrictToPreferred
    ? Math.max(1, Math.ceil(preferredRanked.length / 2))
    : rankingPriority
      ? ranked.length
      : Math.max(1, Math.ceil(ranked.length / 2));
  const bestMatches = restrictToPreferred
    ? preferredRanked.slice(0, bestLimit)
    : ranked.slice(0, bestLimit);
  const shown = new Set(bestMatches.map((card) => card.college.id));
  const preferred = restrictToPreferred
    ? preferredRanked.filter((card) => !shown.has(card.college.id))
    : rankingPriority
      ? []
      : ranked.filter((card) => card.countryPreferred && !shown.has(card.college.id));
  for (const card of preferred) shown.add(card.college.id);
  const global = restrictToPreferred
    ? ranked.filter((card) => !card.countryPreferred)
    : rankingPriority
      ? []
      : ranked.filter((card) => !card.countryPreferred && !shown.has(card.college.id));
  const countries = [...new Set(
    ranked.map((card) => String(card.college.country || '').trim()).filter(Boolean),
  )].sort((a, b) => a.localeCompare(b));

  return {
    bestMatches,
    preferred,
    global,
    ranked,
    preferredCountries,
    countries,
    rankingPriority,
    preferredShortlist: restrictToPreferred,
  };
}

// ---------------------------------------------------------------------------
// Scholarships
// ---------------------------------------------------------------------------

export type ScholarshipTier = 'strong' | 'possible' | 'unclear';
export type ScholarshipDeadlineState = 'upcoming' | 'closing_soon' | 'expired' | 'closed' | 'unknown';
export type CountryFit = 'match' | 'other' | 'unknown';
export type LevelFit = 'match' | 'unknown' | 'no_match';

export const SCHOLARSHIP_TIER_LABELS: Record<ScholarshipTier, string> = {
  strong: 'Strong fit',
  possible: 'Possible fit',
  unclear: 'Check eligibility',
};

export interface ScholarshipCardModel {
  scholarship: Scholarship;
  tier: ScholarshipTier;
  tierLabel: string;
  reasons: string[];
  deadlineState: ScholarshipDeadlineState;
  deadlineDate: string | null;
  /**
   * True only when the published listing gives a definitive reason this
   * profile cannot apply (for example, the listed minimum mark is above the
   * student's score, or the API text says the applicant is ineligible). These
   * records are never presented as active matches.
   */
  confirmedIneligible: boolean;
  award: { amount: number; currency: string } | null;
  countryLabel: string;
  countryFit: CountryFit;
  countryNote: string;
}

export interface RankCatalogueOptions {
  /** Include awards whose destination does not match the profile. */
  relaxDestination?: boolean;
  /** Include awards whose eligibility clearly names a different level. */
  relaxLevel?: boolean;
  /** Include awards whose deadline has passed (off by default). */
  includeExpired?: boolean;
}

const COURSE_ALIASES: Record<string, RegExp> = {
  Engineering: /\bengineering\b|\bb\.?tech\b|\bm\.?tech\b|\btechnical\b|\bstem\b/i,
  'Computer Science': /\bcomputer\b|\bsoftware\b|\binformation technology\b|\bdata science\b|\bai\b|\bartificial intelligence\b/i,
  Management: /\bmanagement\b|\bbusiness\b|\bmba\b|\bcommerce\b|\bfinance\b/i,
  Medical: /\bmedical\b|\bmedicine\b|\bhealth\b|\bnursing\b|\bmbbs\b/i,
  Arts: /\barts\b|\bhumanities\b|\bdesign\b|\blaw\b/i,
  Commerce: /\bcommerce\b|\baccounting\b|\bfinance\b|\beconomics\b/i,
  Science: /\bscience\b|\bphysics\b|\bchemistry\b|\bbiolog|\bmathematics\b|\bresearch\b/i,
  Law: /\blaw\b|\blegal\b|\bllb\b|\bllm\b/i,
};

const LEVEL_TERMS: Record<string, RegExp> = {
  bachelor: /\bbachelor|\bbachelors|\bb\.?tech\b|\bbsc\b|\bba\b|\bbba\b|\bbca\b|\bundergraduate\b|\bundergrad\b|\b12th\b|\bsecondary\b|\bhigh school\b/i,
  master: /\bmaster|\bmasters|\bmaster's|\bmsc\b|\bm\.?tech\b|\bma\b|\bpostgraduate\b|\bpost graduate\b|\bpostgrad\b|\bpg diploma\b|\bpgd\b/i,
  mba: /\bmba\b|\bmaster of business administration\b/i,
  phd: /\bph\.?d\b|\bdoctorate\b|\bdoctoral\b|\bdoctor of philosophy\b/i,
  diploma: /\bdiploma\b|\badvanced diploma\b|\bcertificate\b|\bvocational\b/i,
};

/** Level families a student at `level` can use. */
function studentLevelFamilies(level: string | undefined): Set<string> {
  const text = String(level || '').toLowerCase();
  if (!text) return new Set();
  if (/ph\.?d|doctor/.test(text)) return new Set(['phd']);
  if (/pg diploma/.test(text)) return new Set(['master', 'mba', 'diploma']);
  if (/mba|business administration/.test(text)) return new Set(['mba', 'master']);
  if (/master|post.?graduate/.test(text)) return new Set(['master', 'mba']);
  if (/bachelor|under.?graduate/.test(text)) return new Set(['bachelor']);
  if (/diploma|certificate/.test(text)) return new Set(['diploma', 'master']);
  return new Set();
}

function eligibilityLevelFamilies(eligibility: string): Set<string> {
  const families = new Set<string>();
  for (const [family, pattern] of Object.entries(LEVEL_TERMS)) {
    if (pattern.test(eligibility)) families.add(family);
  }
  return families;
}

/**
 * Compare the award's stated study level with the student's level.
 * A "different" level is only returned when the eligibility clearly lists a
 * level family and includes no prerequisite language. A sentence such as
 * "Bachelor's degree required" is an admission requirement, not a signal that
 * a master's student is ineligible.
 */
export function scholarshipLevelFit(profile: StudentProfile, eligibility: string | null | undefined): LevelFit {
  const text = String(eligibility || '').trim();
  if (!text) return 'unknown';
  if (/\b(all|any)\s+(study\s+)?levels?\b|\bopen to all\b|\bany (programme|program)\b|\ball (programmes|programs)\b/i.test(text)) {
    return 'match';
  }
  const student = studentLevelFamilies(profile.level);
  if (student.size === 0) return 'unknown';
  const awardFamilies = eligibilityLevelFamilies(text);
  if (awardFamilies.size === 0) return 'unknown';
  if ([...student].some((family) => awardFamilies.has(family))) return 'match';
  // "Only bachelor's degree students are eligible" names the enrolled level
  // of the award, so it is a definitive mismatch for a master's applicant.
  const enrolledLevel = /\b(bachelor|undergraduate|master|postgraduate|pg|phd|doctoral|diploma|graduate)\b[^.]{0,30}\b(students?|scholars?|candidates?|enrolled|enrolment|enrollment)\b/i.test(text);
  if (enrolledLevel) return 'no_match';
  // "Bachelor's degree required", "completed undergraduate degree", etc. are
  // prerequisites for a postgraduate award, not a level mismatch.
  if (/\b(degree|graduat|complet|equivalent|pursu|final year|pre-?requisite|required)\b/i.test(text)) {
    return 'unknown';
  }
  return 'no_match';
}

const COUNTRY_ALIASES: Record<string, string> = {
  'united states': 'usa',
  'united states of america': 'usa',
  us: 'usa',
  usa: 'usa',
  america: 'usa',
  'united kingdom': 'uk',
  uk: 'uk',
  britain: 'uk',
  'great britain': 'uk',
  england: 'uk',
  scotland: 'uk',
  wales: 'uk',
  'northern ireland': 'uk',
  india: 'india',
  indian: 'india',
  in: 'india',
  canada: 'canada',
  canadian: 'canada',
  germany: 'germany',
  german: 'germany',
  deutschland: 'germany',
  australia: 'australia',
  australian: 'australia',
  ireland: 'ireland',
  'new zealand': 'new zealand',
  singapore: 'singapore',
  france: 'france',
  netherlands: 'netherlands',
  switzerland: 'switzerland',
  'united arab emirates': 'uae',
  uae: 'uae',
};

const COUNTRY_LABELS: Record<string, string> = {
  usa: 'United States',
  uk: 'United Kingdom',
  india: 'India',
  canada: 'Canada',
  germany: 'Germany',
  australia: 'Australia',
  ireland: 'Ireland',
  'new zealand': 'New Zealand',
  singapore: 'Singapore',
  france: 'France',
  netherlands: 'Netherlands',
  switzerland: 'Switzerland',
  uae: 'United Arab Emirates',
};

export function canonicalScholarshipCountry(value: unknown): string {
  const text = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (!text) return '';
  return COUNTRY_ALIASES[text] ?? text;
}

function titleCaseCountry(slug: string): string {
  return slug
    .split(' ')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function scholarshipCountryLabel(scholarship: Scholarship): string {
  const slug = canonicalScholarshipCountry(scholarship.countrySlug);
  if (!slug) return scholarship.forAbroad ? 'Study abroad (country not listed)' : 'India';
  return COUNTRY_LABELS[slug] ?? titleCaseCountry(slug);
}

function destinationFit(scholarship: Scholarship, profile: StudentProfile): 'match' | 'no_match' {
  const destination = profile.destination || '';
  if (destination !== 'Abroad' && destination !== 'India') return 'match';
  const slug = canonicalScholarshipCountry(scholarship.countrySlug);
  const isHome = slug ? slug === 'india' : scholarship.forAbroad === false;
  return destination === 'India'
    ? (isHome ? 'match' : 'no_match')
    : (isHome ? 'no_match' : 'match');
}

function preferredCountryFit(scholarship: Scholarship, profile: StudentProfile): CountryFit {
  const slug = canonicalScholarshipCountry(scholarship.countrySlug);
  if (!slug) return 'unknown';
  const preferred = preferredCountryValues(profile);
  if (preferred.length === 0) return 'unknown';
  return preferred.includes(slug) ? 'match' : 'other';
}

function countryNote(fit: CountryFit, label: string, profile: StudentProfile): string {
  if (fit === 'match') return `In your preferred countries (${preferredCountryValues(profile).length || 1} selected).`;
  if (fit === 'other') return `Listed for ${label}, outside your preferred countries — confirm it still fits.`;
  return 'This listing does not name a destination country — confirm where the award can be used.';
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const MONTH_PATTERN = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const MONTH_DAY_PATTERN = new RegExp(`\\b${MONTH_PATTERN}\\b\\.?\\s*(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i');
const DAY_MONTH_PATTERN = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_PATTERN}\\b`, 'i');

/**
 * Parse "March 31" / "31 March" without a year. Date.parse resolves such a
 * string to 2001, so build the date explicitly and use the next occurrence.
 */
function parseYearlessDeadline(text: string, now: Date): Date | null {
  const monthFirst = text.match(MONTH_DAY_PATTERN);
  const dayFirst = monthFirst ? null : text.match(DAY_MONTH_PATTERN);
  if (!monthFirst && !dayFirst) return null;
  const monthToken = String((monthFirst ?? dayFirst)?.[1] ?? '').toLowerCase();
  const dayToken = String((monthFirst ?? dayFirst)?.[monthFirst ? 2 : 1] ?? '');
  const month = MONTH_INDEX[monthToken];
  const day = Number(dayToken);
  if (month === undefined || !Number.isFinite(day) || day < 1 || day > 31) return null;
  const date = new Date(now.getFullYear(), month, day);
  if (date.getMonth() !== month) return null; // e.g. 31 February
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (date.getTime() < today.getTime()) date.setFullYear(date.getFullYear() + 1);
  return date;
}

export function parseScholarshipDeadline(raw: string | null | undefined, now: Date = new Date()): { date: Date | null; state: ScholarshipDeadlineState } {
  const text = String(raw || '').trim();
  if (!text || /rolling|ongoing|varies|check (the )?official|not listed|see official|open until/i.test(text)) {
    return { date: null, state: 'unknown' };
  }
  // Some providers publish an application status in the deadline field
  // instead of a date. A closed award must never be treated as an open match
  // just because no date could be parsed.
  if (/\b(?:closed|no longer (?:open|accepting)|not accepting|withdrawn|suspended|deadline (?:has )?passed)\b/i.test(text)) {
    return { date: null, state: 'closed' };
  }
  const hasExplicitYear = /\b(?:19|20)\d{2}\b/.test(text);
  const timestamp = Date.parse(text);
  let date: Date | null;
  if (hasExplicitYear) {
    date = Number.isFinite(timestamp) ? new Date(timestamp) : null;
  } else {
    // "March 31" has no year. Date.parse fills in 2001, which would make a
    // still-open cycle look expired on 28 December. Build the date and roll it
    // forward to its next occurrence; an explicit year is always respected.
    date = parseYearlessDeadline(text, now);
  }
  if (!date) return { date: null, state: 'unknown' };
  const days = Math.ceil((date.getTime() - now.getTime()) / 86_400_000);
  if (days < 0) return { date, state: 'expired' };
  if (days <= 60) return { date, state: 'closing_soon' };
  return { date, state: 'upcoming' };
}

function parseAward(text: string): { amount: number; currency: string } | null {
  const raw = String(text || '');
  const match = raw.match(/(INR|Rs\.?|₹|USD|\$|EUR|€|GBP|£|CAD|C\$|AUD|A\$)\s*([\d,.]+)/i)
    ?? raw.match(/([\d,.]+)\s*(INR|USD|EUR|GBP|CAD|AUD)/i);
  if (!match) return null;
  const firstIsCurrency = /^[A-Za-z₹$€£]/.test(match[1]);
  const currencyToken = firstIsCurrency ? match[1] : match[2];
  const numberToken = firstIsCurrency ? match[2] : match[1];
  const amount = Number(numberToken.replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const normalized = currencyToken.toUpperCase();
  const currency =
    normalized.includes('₹') || normalized.startsWith('RS') || normalized === 'INR' ? 'INR'
      : normalized.includes('$') || normalized === 'USD' ? 'USD'
        : normalized.includes('€') || normalized === 'EUR' ? 'EUR'
          : normalized.includes('£') || normalized === 'GBP' ? 'GBP'
            : normalized === 'CAD' || normalized === 'C$' ? 'CAD'
              : normalized === 'AUD' || normalized === 'A$' ? 'AUD'
                : normalized;
  return { amount, currency };
}

function fieldEvidence(profile: StudentProfile, eligibility: string): boolean {
  const course = String(profile.course || '');
  const pattern = COURSE_ALIASES[course];
  if (!pattern) return false;
  return pattern.test(eligibility);
}

function deadlineSortValue(state: ScholarshipDeadlineState, date: string | null): number {
  if (state === 'expired' || state === 'closed') return 3;
  if (!date) return 2;
  return state === 'closing_soon' ? 0 : 1;
}

function countrySortValue(fit: CountryFit): number {
  return fit === 'match' ? 0 : fit === 'unknown' ? 1 : 2;
}

export function matchCatalogueScholarship(
  scholarship: Scholarship,
  profile: StudentProfile,
  now: Date = new Date(),
): ScholarshipCardModel {
  const eligibility = String(scholarship.eligibility || '');
  const reasons: string[] = [];
  let score = 0;

  const level = scholarshipLevelFit(profile, eligibility);
  if (!eligibility.trim()) {
    reasons.push('The Scholarship Engine does not list eligibility for this award. Check the official page.');
  } else if (level === 'match') {
    score += 2;
    reasons.push(`Eligibility mentions ${profile.level || 'your'} level applicants.`);
  } else if (level === 'unknown') {
    reasons.push(`Eligibility does not clearly list the study level; confirm ${profile.level || 'your level'} is accepted.`);
  } else {
    reasons.push(`Eligibility appears to be for a different study level than ${profile.level || 'your level'}; confirm before applying.`);
  }

  if (fieldEvidence(profile, eligibility)) {
    score += 2;
    reasons.push(`Eligibility mentions ${profile.course} or a related field.`);
  }

  const countryLabel = scholarshipCountryLabel(scholarship);
  const countryFit = preferredCountryFit(scholarship, profile);
  if (countryFit === 'match') {
    score += 2;
    reasons.push(`Award is listed for ${countryLabel}, one of your preferred countries.`);
  } else if (countryFit === 'other') {
    reasons.push(`Award is listed for ${countryLabel}, outside your preferred countries.`);
  } else {
    reasons.push('The listing does not name a destination country; confirm where the award can be used.');
  }

  if (/\bindia(n)?\b|\bdeveloping\b|\binternational\b|any nationality/i.test(eligibility)) {
    score += 1;
    reasons.push('Eligibility refers to Indian or international applicants — confirm you qualify.');
  }

  // Academic-profile evidence, when the provider publishes a minimum mark.
  const marks = Number(profile.marks) || 0;
  const minimumMarks = Number((eligibility.match(/(\d{2,3})\s*(?:%|percent|marks?)/i) || [])[1]);
  const marksBelowPublishedMinimum = marks > 0
    && Number.isFinite(minimumMarks)
    && minimumMarks > 0
    && marks < minimumMarks;
  if (marks > 0 && Number.isFinite(minimumMarks) && minimumMarks > 0) {
    if (marks >= minimumMarks) {
      score += 1;
      reasons.push(`Your ${marks}% academic score meets the ${minimumMarks}% minimum mentioned in the listing.`);
    } else {
      reasons.push(`The listing requires ${minimumMarks}% marks; your profile shows ${marks}%, so this award is not an active match.`);
    }
  }
  // "Not eligible"/"ineligible" at the start of the published eligibility text
  // is a definitive provider statement. Do not surface it as a possible match.
  // A conditional phrase such as "below 60% are not eligible" is deliberately
  // not treated as a blanket exclusion; the published minimum is checked above.
  const explicitlyIneligible = /^\s*(?:not eligible|ineligible)\b/i.test(eligibility);
  const confirmedIneligible = marksBelowPublishedMinimum || explicitlyIneligible;

  const { date, state } = parseScholarshipDeadline(scholarship.deadline, now);
  if (state === 'expired') {
    reasons.push(`The listed deadline (${scholarship.deadline}) has passed. Confirm whether a new round is open.`);
  } else if (state === 'closing_soon') {
    score += 1;
    reasons.push(`Deadline is close: ${scholarship.deadline}.`);
  } else if (state === 'upcoming') {
    score += 1;
    reasons.push(`Deadline: ${scholarship.deadline}.`);
  } else {
    reasons.push('The API does not list a deadline. Check the official page.');
  }

  if (profile.needsScholarship) {
    score += 1;
    reasons.push('You marked that you need scholarship support.');
  } else {
    reasons.push('You did not mark a scholarship requirement, so this is optional information.');
  }

  const award = parseAward(scholarship.amount);
  const budget = Number(profile.budget) || 0;
  if (award && budget > 0 && award.currency === 'INR' && award.amount > 0) {
    reasons.push(
      award.amount < budget
        ? `The listed award (₹${award.amount.toLocaleString('en-IN')}) could offset part of your annual tuition budget.`
        : `The listed award (₹${award.amount.toLocaleString('en-IN')}) covers more than your annual tuition budget.`,
    );
  } else if (award && award.currency !== 'INR') {
    reasons.push(`The award is listed in ${award.currency}; Ask Juno does not convert award values.`);
  }

  const linkMissing = isScholarshipPlaceholder(scholarship) || !String(scholarship.link || '').trim();
  const orderedReasons = linkMissing
    ? ['No official application link is listed by the API. Verify the provider before applying.', ...reasons]
    : reasons;

  // Missing or unclear eligibility must never look like a confirmed strong
  // match. "Strong fit" is reserved for awards whose stated level matches.
  const baseTier: ScholarshipTier = !eligibility.trim()
    ? (score >= 4 ? 'possible' : 'unclear')
    : score >= 5 ? 'strong' : score >= 2 ? 'possible' : 'unclear';
  const tier: ScholarshipTier = baseTier === 'strong' && level !== 'match' ? 'possible' : baseTier;
  return {
    scholarship,
    tier,
    tierLabel: SCHOLARSHIP_TIER_LABELS[tier],
    reasons: [...new Set(orderedReasons)].slice(0, 5),
    deadlineState: state,
    deadlineDate: date ? date.toISOString() : null,
    confirmedIneligible,
    award,
    countryLabel,
    countryFit,
    countryNote: countryNote(countryFit, countryLabel, profile),
  };
}

/**
 * Rank the live catalogue against destination, level, preferred countries and
 * academic preferences. Awards are excluded only when the API gives a
 * definitive mismatch (a different destination or a different study level) or
 * the deadline has passed. Missing evidence is ranked, not discarded.
 */
export function rankCatalogueScholarships(
  scholarships: Scholarship[],
  profile: StudentProfile,
  now: Date = new Date(),
  options: RankCatalogueOptions = {},
): ScholarshipCardModel[] {
  const rank: Record<ScholarshipTier, number> = { strong: 0, possible: 1, unclear: 2 };
  const usable = (Array.isArray(scholarships) ? scholarships : []).filter(
    (scholarship) => !isScholarshipPlaceholder(scholarship),
  );
  const deduped: Scholarship[] = [];
  const seen = new Set<string>();
  for (const scholarship of usable) {
    const name = String(scholarship.name || '').trim().toLowerCase();
    const provider = String(scholarship.provider || '').trim().toLowerCase();
    const key = name
      ? `${name}|${provider}`
      : String(scholarship.id || '').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(scholarship);
  }

  return deduped
    .map((scholarship) => matchCatalogueScholarship(scholarship, profile, now))
    .filter((model) => {
      // A confirmed-ineligible award is never an active match, even when the
      // caller asks for a relaxed near-miss list.
      if (model.confirmedIneligible) return false;
      if (!options.includeExpired && (model.deadlineState === 'expired' || model.deadlineState === 'closed')) return false;
      if (!options.relaxDestination && destinationFit(model.scholarship, profile) === 'no_match') return false;
      if (!options.relaxLevel && scholarshipLevelFit(profile, model.scholarship.eligibility) === 'no_match') return false;
      return true;
    })
    .sort((left, right) => {
      const byTier = rank[left.tier] - rank[right.tier];
      if (byTier !== 0) return byTier;
      const byCountry = countrySortValue(left.countryFit) - countrySortValue(right.countryFit);
      if (byCountry !== 0) return byCountry;
      const byDeadline = deadlineSortValue(left.deadlineState, left.deadlineDate)
        - deadlineSortValue(right.deadlineState, right.deadlineDate);
      if (byDeadline !== 0) return byDeadline;
      return left.scholarship.name.localeCompare(right.scholarship.name);
    });
}

/**
 * The recommendation heading must not imply worldwide coverage when the
 * provider catalogue was not fully read.
 */
export function bestMatchesHeading(catalogueIncomplete: boolean): string {
  return catalogueIncomplete ? 'Best Matches from Loaded Records' : 'Best Matches Worldwide';
}
