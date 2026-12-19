import { countryKeyFromLocation, livingPerYearFor } from './lib/destinationCost.ts';

// ============================================================================
// ASK JUNO — mock data layer (fallback when live APIs are unavailable)
// ============================================================================
//
// This is the OFFLINE FALLBACK. In production, `src/lib/collegeService.ts`
// fetches from real APIs and normalises into the same College shape. If an
// API is unavailable, it falls back to this catalogue so the app never
// breaks or shows invented data.
//
// College entries are clearly labelled with source + lastUpdated. Nothing
// here is fabricated beyond realistic placeholder figures for the prototype.
// ============================================================================

import type {
  AccommodationPreference,
  College,
  CourseCategory,
  Loan,
  ProgrammeLevel,
} from './types';

export const LOANS: Loan[] = [
  {
    id: 'loan-in-sbi',
    name: 'SBI Student Loan Scheme / Global Ed-Vantage',
    bank: 'State Bank of India',
    amount: 'Up to ₹50 Lakh (India) / ₹1.5 Crore (Abroad)',
    interest: '8.55% – 10.15% p.a.',
    tenure: 'Up to 15 years',
    eligibility: 'Indian citizens with confirmed admission; co-applicant (parent/guardian) required',
    link: 'https://www.sbi.co.in',
    verified: true,
  },
  {
    id: 'loan-in-pnb',
    name: 'PNB Udaan & Saraswati Education Loan',
    bank: 'Punjab National Bank',
    amount: 'Up to ₹20 Lakh (India) / ₹100 Lakh (Abroad)',
    interest: '8.95% – 10.45% p.a.',
    tenure: 'Up to 12–15 years',
    eligibility: 'Indian students; secured and non-collateral options up to lender limits',
    link: 'https://www.pnb.co.in',
    verified: true,
  },
];

// ---------------------------------------------------------------------------
// Static option lists
// ---------------------------------------------------------------------------
export const LEVELS: ProgrammeLevel[] = [
  "Bachelor's",
  "Master's",
  'MBA',
  'Diploma',
  'PhD',
  'Other',
];

export const LEVEL_OPTIONS: { label: string; value: ProgrammeLevel }[] = [
  { label: "Undergraduate / Bachelor's", value: "Bachelor's" },
  { label: "Postgraduate / Master's", value: "Master's" },
  { label: 'MBA', value: 'MBA' },
  { label: 'Diploma / Certificate', value: 'Diploma' },
  { label: 'PhD / Doctoral', value: 'PhD' },
  { label: 'Other', value: 'Other' },
];

export const MBA_SPECIALIZATIONS = [
  'Finance',
  'Marketing',
  'Business Analytics',
  'International Business',
  'Human Resource Management',
  'Entrepreneurship',
  'General Management',
];

export const COURSES: CourseCategory[] = [
  'Engineering',
  'Computer Science',
  'Management',
  'Medical',
  'Arts',
  'Commerce',
  'Science',
  'Law',
  'Other',
];

export const INDIA_REGIONS = ['North', 'South', 'East', 'West', 'Central'];

export const ABROAD_COUNTRIES = [
  'USA',
  'UK',
  'Canada',
  'Australia',
  'Germany',
  'Ireland',
  'New Zealand',
  'Other',
];

// Budget bands and destination cost ranges live in one table
// (src/lib/destinationCost.ts) so the chips, the cost snapshot and the budget
// checks can never disagree. Re-exported here for existing imports.
export {
  BUDGET_PRESETS,
  BUDGET_PRESETS_ABROAD,
  budgetPresetsFor,
  budgetLabelFor,
  abroadCostFloorINR,
} from './lib/destinationCost.ts';

export interface FreeBenefitItem {
  id: string;
  label: string;
  description: string;
  vertical: 'AskJuno' | 'Meet University' | 'Aspirations';
}

export const FREE_BENEFITS: FreeBenefitItem[] = [
  {
    id: 'sop',
    label: 'Free SOP assistance',
    description: 'Structured Statement of Purpose outline and prompt checklist',
    vertical: 'AskJuno',
  },
  {
    id: 'ielts',
    label: 'Free IELTS and English learning classes',
    description: 'English proficiency prep plan and practice resources',
    vertical: 'AskJuno',
  },
  {
    id: 'profile-evaluation',
    label: 'Free profile evaluation',
    description: '5-question preliminary country-fit & strength report',
    vertical: 'AskJuno',
  },
  {
    id: 'career-guidance',
    label: 'Free career guidance',
    description: 'Explore career options with our Aspirations team',
    vertical: 'Aspirations',
  },
  {
    id: 'well-being',
    label: 'Free emotional well-being assessment',
    description: 'Check stress, decision confidence and study readiness',
    vertical: 'Aspirations',
  },
  {
    id: 'ai-readiness',
    label: 'Free AI readiness assessment',
    description: 'Assess AI skills and future-ready study tracks',
    vertical: 'Aspirations',
  },
  {
    id: 'career-clarity',
    label: 'Free career path clarity',
    description: 'Interest-based evaluation to narrow down specialisations',
    vertical: 'Aspirations',
  },
  {
    id: 'counsellor',
    label: 'Free consultation with an India or Study Abroad counsellor',
    description: '1-on-1 shortlist & application planning with Meet University',
    vertical: 'Meet University',
  },
];

// Accommodation preference options.
export const ACCOMMODATION_OPTIONS: AccommodationPreference[] = [
  'College hostel',
  'Private hostel / PG',
  'Rental accommodation',
  'Living with family',
  'No accommodation required',
  'Need recommendations',
];

// Additional support & services offered after accommodation and before college
// recommendations.
export interface ServiceOption {
  value: string;
  label: string;
  hint?: string;
}

export const SERVICES: ServiceOption[] = [
  { value: 'scholarship', label: 'Scholarship search checklist' },
  { value: 'loan', label: 'Loan comparison checklist' },
  { value: 'sop', label: 'SOP outline checklist' },
  { value: 'ielts', label: 'English-test planning checklist' },
  {
    value: 'internship',
    label: 'Internship search checklist',
    hint: 'self-guided; no placement promise',
  },
  { value: 'lor', label: 'Recommendation-letter checklist' },
];

// ---------------------------------------------------------------------------
// FX rates (approximate, for budget comparison in INR)
// ---------------------------------------------------------------------------
export const FX_TO_INR: Record<string, number> = {
  INR: 1,
  USD: 84,
  GBP: 105,
  EUR: 92,
  CAD: 61,
  AUD: 55,
};

export function feeInINR(c: College): number {
  return c.annualFees * (FX_TO_INR[c.currency] ?? 1);
}

/** Estimated all-in annual cost in INR: tuition + illustrative living costs. */
export function annualCostINR(c: College): number {
  return feeInINR(c) + livingPerYearFor(countryKeyFromLocation(c.country), c.currency);
}


export function formatFees(c: College): string {
  const sym = c.currency === 'INR' ? '₹' : c.currency === 'EUR' ? '€' : c.currency === 'GBP' ? '£' : '$';
  return `${sym}${c.annualFees.toLocaleString('en-IN')} / year`;
}

export const UNIVERSITY_NAME_UNAVAILABLE = 'University name unavailable';

/** Actual provider name, or the required fallback when the API omits it. */
export function displayUniversityName(
  value: { name?: string | null } | string | null | undefined
): string {
  const name =
    typeof value === 'string'
      ? value.trim()
      : typeof value?.name === 'string'
        ? value.name.trim()
        : '';
  return name || UNIVERSITY_NAME_UNAVAILABLE;
}

/** "City, State, Country" with blank parts skipped (API rows often lack a city). */
export function formatCollegeLocation(c: College): string {
  const parts = [c.city, c.state, c.country].map((part) => part?.trim()).filter(Boolean);
  return parts.length ? parts.join(', ') : 'Location not listed';
}

/** One course row's fee, in the currency the provider listed it in. */
export function formatCourseFee(course: { fee?: number; currency?: string }): string {
  if (!course.fee || course.fee <= 0) return 'Fee not listed';
  const currency = (course.currency || 'INR').toUpperCase();
  if (currency === 'INR') return `₹${course.fee.toLocaleString('en-IN')} / yr`;
  const symbol =
    currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : currency === 'AUD' ? 'A$' : currency === 'CAD' ? 'C$' : '$';
  return `${symbol}${course.fee.toLocaleString('en-IN')} / yr`;
}
