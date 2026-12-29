import { convertToINR, getLiveFxRates } from './lib/fx.ts';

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
  'PG Diploma',
  'Diploma',
  'PhD',
  'Other',
];

export const LEVEL_OPTIONS: { label: string; value: ProgrammeLevel }[] = [
  { label: "Undergraduate / Bachelor's", value: "Bachelor's" },
  { label: "Postgraduate / Master's", value: "Master's" },
  { label: 'MBA', value: 'MBA' },
  { label: 'PG Diploma', value: 'PG Diploma' },
  { label: 'Diploma / Certificate', value: 'Diploma' },
  { label: 'PhD / Doctoral', value: 'PhD' },
  { label: 'Other', value: 'Other' },
];

export const MBA_SPECIALIZATIONS = [
  'Finance',
  'Marketing',
  'Human Resource Management',
  'Business Analytics',
  'Operations Management',
  'International Business',
  'Entrepreneurship',
  'Supply Chain Management',
  'Healthcare Management',
  'Information Systems',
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

// Normalise small spelling variants returned by MeetUniversity to one canonical
// country name. Keep this rule minimal and do not add a country catalogue.
export function normalizeCountryName(name: string): string {
  const trimmed = String(name || '').trim();
  if (/^netherland$/i.test(trimmed)) return 'Netherlands';
  return trimmed;
}

// Maps MeetUniversity portal country names (returned by /lookups/countries) to
// the short labels used in the Ask Juno chat. Unknown names are kept as-is.
export const PORTAL_COUNTRY_NAME_TO_ASK: Record<string, string> = {
  'United States': 'USA',
  'United Kingdom': 'UK',
  Canada: 'Canada',
  Australia: 'Australia',
  Germany: 'Germany',
  Ireland: 'Ireland',
  'New Zealand': 'New Zealand',
  Singapore: 'Singapore',
  Switzerland: 'Switzerland',
  France: 'France',
  'United Arab Emirates': 'UAE',
  Malaysia: 'Malaysia',
  Spain: 'Spain',
  Italy: 'Italy',
  Netherlands: 'Netherlands',
  Finland: 'Finland',
  Malta: 'Malta',
  Turkey: 'Turkey',
  Sweden: 'Sweden',
  Poland: 'Poland',
  Greece: 'Greece',
  Lithuania: 'Lithuania',
  Hungary: 'Hungary',
};

export function askCountryNameFromPortal(name: string): string {
  const trimmed = normalizeCountryName(name);
  return PORTAL_COUNTRY_NAME_TO_ASK[trimmed] || trimmed;
}

// Match short chat labels (USA, UK, UAE) against the full portal country names.
const COUNTRY_MATCH_ALIASES: Record<string, string> = {
  'united states': 'united states',
  usa: 'united states',
  'united kingdom': 'united kingdom',
  uk: 'united kingdom',
  'united arab emirates': 'united arab emirates',
  uae: 'united arab emirates',
};

export function countryMatchKey(value?: string): string {
  const normalized = String(value || '').trim().toLowerCase();
  return COUNTRY_MATCH_ALIASES[normalized] ?? normalized;
}

export function isIndiaRegionName(value?: string): boolean {
  const normalized = String(value || '')
    .trim()
    .replace(/^india\s*(?:·|-|–)\s*/i, '')
    .toLowerCase();
  return INDIA_REGIONS.some((region) => region.toLowerCase() === normalized);
}

// Shared by discovery filtering and recommendation scoring so both use the
// same location rules. An Indian region choice (for example "West") cannot
// exclude a provider record whose region field is missing.
export function collegeMatchesLocation(
  college: Pick<College, 'city' | 'state' | 'country' | 'region'>,
  locationToken: string,
): boolean {
  const token = String(locationToken || '').trim();
  if (!token) return false;
  const lower = token.toLowerCase();
  const collegeCountryKey = countryMatchKey(college.country);
  if (
    college.city.toLowerCase().includes(lower) ||
    college.state.toLowerCase().includes(lower) ||
    college.country.toLowerCase().includes(lower) ||
    collegeCountryKey === countryMatchKey(token) ||
    college.region.toLowerCase().includes(lower)
  ) {
    return true;
  }
  return (
    collegeCountryKey === 'india' &&
    isIndiaRegionName(token) &&
    !String(college.region || '').trim()
  );
}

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
    description: 'Preliminary country-fit and profile-strength report',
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
// Live FX conversion (loaded from /api/fx/rates; no hardcoded rates)
// ---------------------------------------------------------------------------
export function feeInINR(c: College): number {
  if (c.currency === 'INR') return c.annualFees;
  return convertToINR(c.annualFees, c.currency, getLiveFxRates()) ?? 0;
}

/**
 * Annual cost in INR. Living costs are not returned by the connected APIs, so
 * this is the listed tuition converted with live rates. A full all-in total is
 * shown as "Information currently unavailable." in recommendation UI.
 */
export function annualCostINR(c: College): number {
  return feeInINR(c);
}


export function formatFees(c: College): string {
  const sym = c.currency === 'INR' ? '₹' : c.currency === 'EUR' ? '€' : c.currency === 'GBP' ? '£' : '$';
  return `${sym}${c.annualFees.toLocaleString('en-IN')} / year`;
}

export const UNIVERSITY_NAME_UNAVAILABLE = 'University name unavailable';

type UniversityNameLike =
  | string
  | null
  | undefined
  | {
      name?: string | null;
      universityName?: string | null;
      university_name?: string | null;
      institutionName?: string | null;
      institution_name?: string | null;
      collegeName?: string | null;
      college_name?: string | null;
    };

const UNIVERSITY_NAME_KEYS = [
  'name',
  'universityName',
  'university_name',
  'institutionName',
  'institution_name',
  'collegeName',
  'college_name',
] as const;

/** Actual provider name, or the required fallback when the API omits it. */
export function displayUniversityName(value: UniversityNameLike): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || UNIVERSITY_NAME_UNAVAILABLE;
  }
  if (value && typeof value === 'object') {
    for (const key of UNIVERSITY_NAME_KEYS) {
      const candidate = value[key];
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
    }
  }
  return UNIVERSITY_NAME_UNAVAILABLE;
}

/** Cards can use the recommendation's college list when saved results are absent. */
export function recommendationColleges(message: {
  results?: College[] | null;
  recommendations?: { college?: College | null }[] | null;
}): College[] {
  if (Array.isArray(message.results) && message.results.length > 0) return message.results;
  return (message.recommendations ?? [])
    .map((item) => item?.college)
    .filter((college): college is College => Boolean(college));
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
