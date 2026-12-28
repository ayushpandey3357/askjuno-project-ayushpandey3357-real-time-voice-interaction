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
import { scoreCollege } from './recommender.ts';
import {
  filterScholarshipsForDestination,
  filterScholarshipsForLevel,
  isScholarshipPlaceholder,
} from './scholarshipService.ts';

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
}

function courseMatchesLevel(course: CollegeCourse, level: string): boolean {
  if (!level) return true;
  const name = String(course.name || '');
  const courseLevel = String(course.level || '');
  if (level === 'MBA') return /\bMBA\b|master of business administration/i.test(`${courseLevel} ${name}`);
  if (level === "Master's") {
    if (/\bMBA\b|master of business administration/i.test(name)) return false;
    return courseLevel === "Master's" || /master|msc|\bma\b|m\.tech|pg diploma/i.test(`${courseLevel} ${name}`);
  }
  if (level === 'PhD') return courseLevel === 'PhD' || /\bph\.?d\b|doctorate|doctoral/i.test(name);
  if (level === 'Diploma' || level === 'PG Diploma') {
    return /diploma|certificate/i.test(`${courseLevel} ${name}`);
  }
  if (level === "Bachelor's") {
    return courseLevel === "Bachelor's" || /\bbachelor|b\.?sc|b\.?tech|b\.?a\b|undergraduate/i.test(`${courseLevel} ${name}`);
  }
  return true;
}

function courseMatchesField(course: CollegeCourse, profile: StudentProfile): boolean {
  const field = `${profile.course || ''} ${profile.specialization || ''}`.trim().toLowerCase();
  if (!field) return false;
  const haystack = `${course.name || ''} ${course.subject || ''}`.toLowerCase();
  return field
    .split(/\s+/)
    .filter((token) => token.length > 2)
    .some((token) => haystack.includes(token));
}

function listedFee(amount: number | undefined, currency: string | undefined, fxRates: Record<string, number> | null): { listed: string; inr: string } {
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
  const levelPool = profile.level ? details.filter((course) => courseMatchesLevel(course, profile.level)) : [];
  const fieldPool = (levelPool.length > 0 ? levelPool : details).filter((course) => courseMatchesField(course, profile));
  const pool = fieldPool.length > 0 ? fieldPool : levelPool.length > 0 ? levelPool : details;
  return pool.slice(0, 3);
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

export function buildUniversityCard(
  college: College,
  profile: StudentProfile,
  fxRates: Record<string, number> | null = null,
): UniversityCardModel {
  const courses = relevantCourses(college, profile);
  const primary = courses[0];
  const fee = primary?.fee != null ? primary.fee : college.annualFees;
  const currency = primary?.currency || college.currency;
  const rec = scoreCollege(college, profile, fxRates);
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
  };
}

export function buildUniversityCards(
  colleges: College[],
  profile: StudentProfile,
  fxRates: Record<string, number> | null = null,
): UniversityCardModel[] {
  return (Array.isArray(colleges) ? colleges : []).map((college) =>
    buildUniversityCard(college, profile, fxRates),
  );
}

// ---------------------------------------------------------------------------
// Scholarships
// ---------------------------------------------------------------------------

export type ScholarshipTier = 'strong' | 'possible' | 'unclear';
export type ScholarshipDeadlineState = 'upcoming' | 'closing_soon' | 'expired' | 'unknown';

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
  award: { amount: number; currency: string } | null;
}

const COURSE_ALIASES: Record<string, RegExp> = {
  Engineering: /\bengineering\b|\bb\.?tech\b|\bm\.?tech\b|\btechnical\b/i,
  'Computer Science': /\bcomputer\b|\bsoftware\b|\binformation technology\b|\bdata science\b|\bai\b|\bartificial intelligence\b/i,
  Management: /\bmanagement\b|\bbusiness\b|\bmba\b|\bcommerce\b|\bfinance\b/i,
  Medical: /\bmedical\b|\bmedicine\b|\bhealth\b|\bnursing\b|\bmbbs\b/i,
  Arts: /\barts\b|\bhumanities\b|\bdesign\b|\blaw\b/i,
  Commerce: /\bcommerce\b|\baccounting\b|\bfinance\b|\beconomics\b/i,
  Science: /\bscience\b|\bphysics\b|\bchemistry\b|\bbiolog|\bmathematics\b|\bresearch\b/i,
  Law: /\blaw\b|\blegal\b|\bllb\b|\bllm\b/i,
};

const LEVEL_TERMS: Record<string, RegExp> = {
  "Bachelor's": /\bbachelor|\bunder-?graduate|\bb\.?tech\b|\bbsc\b|\bba\b|\bbba\b|\bbca\b/i,
  "Master's": /\bmaster|\bpost-?graduate|\bmsc\b|\bma\b|\bm\.?tech\b|\bmba\b/i,
  MBA: /\bmba\b|\bmaster of business administration\b/i,
  PhD: /\bph\.?d\b|\bdoctora|\bresearch\b/i,
  Diploma: /\bdiploma\b|\bcertificate\b|\bvocational\b/i,
  'PG Diploma': /\bpg diploma\b|\bpost-?graduate diploma\b/i,
};

export function parseScholarshipDeadline(raw: string | null | undefined, now: Date = new Date()): { date: Date | null; state: ScholarshipDeadlineState } {
  const text = String(raw || '').trim();
  if (!text || /rolling|ongoing|varies|check (the )?official|not listed|see official|open until/i.test(text)) {
    return { date: null, state: 'unknown' };
  }
  const timestamp = Date.parse(text);
  if (!Number.isFinite(timestamp)) return { date: null, state: 'unknown' };
  const date = new Date(timestamp);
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

function levelEvidence(profile: StudentProfile, eligibility: string): boolean {
  const term = LEVEL_TERMS[String(profile.level || '')];
  return Boolean(term && term.test(eligibility));
}

function fieldEvidence(profile: StudentProfile, eligibility: string): boolean {
  const course = String(profile.course || '');
  const pattern = COURSE_ALIASES[course];
  if (!pattern) return false;
  return pattern.test(eligibility);
}

function deadlineSortValue(state: ScholarshipDeadlineState, date: string | null): number {
  if (state === 'expired') return 3;
  if (!date) return 2;
  return state === 'closing_soon' ? 0 : 1;
}

export function matchCatalogueScholarship(
  scholarship: Scholarship,
  profile: StudentProfile,
  now: Date = new Date(),
): ScholarshipCardModel {
  const eligibility = String(scholarship.eligibility || '');
  const reasons: string[] = [];
  let score = 0;

  if (!eligibility.trim()) {
    reasons.push('The Scholarship Engine does not list eligibility for this award. Check the official page.');
  } else if (levelEvidence(profile, eligibility)) {
    score += 2;
    reasons.push(`Eligibility mentions ${profile.level} level applicants.`);
  } else if (profile.level) {
    reasons.push(`Eligibility details do not clearly mention ${profile.level}; confirm on the official page.`);
  }

  if (fieldEvidence(profile, eligibility)) {
    score += 2;
    reasons.push(`Eligibility mentions ${profile.course} or a related field.`);
  }

  if (/\bindia(n)?\b|\bdeveloping\b|\binternational\b|any nationality/i.test(eligibility)) {
    score += 1;
    reasons.push('Eligibility refers to Indian or international applicants — confirm you qualify.');
  }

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

  const tier: ScholarshipTier = score >= 4 ? 'strong' : score >= 2 ? 'possible' : 'unclear';
  return {
    scholarship,
    tier,
    tierLabel: SCHOLARSHIP_TIER_LABELS[tier],
    reasons: [...new Set(orderedReasons)].slice(0, 5),
    deadlineState: state,
    deadlineDate: date ? date.toISOString() : null,
    award,
  };
}

/** Rank the live catalogue against destination, level and academic preferences. */
export function rankCatalogueScholarships(
  scholarships: Scholarship[],
  profile: StudentProfile,
  now: Date = new Date(),
): ScholarshipCardModel[] {
  const destinationFiltered = filterScholarshipsForDestination(
    Array.isArray(scholarships) ? scholarships : [],
    profile.destination || '',
  );
  const levelFiltered = filterScholarshipsForLevel(destinationFiltered, profile.level || '');
  const usable = levelFiltered.filter((scholarship) => !isScholarshipPlaceholder(scholarship));
  const rank: Record<ScholarshipTier, number> = { strong: 0, possible: 1, unclear: 2 };
  return usable
    .map((scholarship) => matchCatalogueScholarship(scholarship, profile, now))
    .sort((left, right) => {
      const byTier = rank[left.tier] - rank[right.tier];
      if (byTier !== 0) return byTier;
      const byDeadline = deadlineSortValue(left.deadlineState, left.deadlineDate)
        - deadlineSortValue(right.deadlineState, right.deadlineDate);
      if (byDeadline !== 0) return byDeadline;
      return left.scholarship.name.localeCompare(right.scholarship.name);
    });
}
