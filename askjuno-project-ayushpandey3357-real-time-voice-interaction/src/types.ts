// ============================================================================
// ASK JUNO — shared domain types
// ============================================================================

export type Destination = 'India' | 'Abroad' | 'Both' | 'Not Sure';

export type DestinationRoute =
  | 'compare'
  | 'help-me-choose'
  | 'explore-both'
  | 'compare-regions'
  | 'compare-countries'
  | 'help-choose-country';

export interface ProfileFitAnswers {
  qualification: string;
  academicScore: string;
  workExperience: string;
  priorities: string;
  englishProficiency: string;
}

export type ProgrammeLevel =
  | 'Diploma'
  | "Bachelor's"
  | "Master's"
  | 'MBA'
  | 'PG Diploma'
  | 'PhD'
  | 'Other';

export type CourseCategory =
  | 'Engineering'
  | 'Computer Science'
  | 'Management'
  | 'Medical'
  | 'Arts'
  | 'Commerce'
  | 'Science'
  | 'Law'
  | 'Other';

// A recommendation categorisation — NOT an admission probability.
export type RiskCategory = 'Ambitious' | 'Target' | 'Safe';

export type DataStatus = 'verified' | 'unverified' | 'historical';

// Accommodation preferences collected before scholarship recommendations.
export type AccommodationPreference =
  | 'College hostel'
  | 'Private hostel / PG'
  | 'Rental accommodation'
  | 'Living with family'
  | 'No accommodation required'
  | 'Need recommendations';

// One course row as listed by a provider (portal/API). Kept separate from the
// college-level `courses` categories so the actual programme names, levels,
// durations and fees can be shown to the student.
export interface CollegeCourse {
  name: string;
  level?: ProgrammeLevel | '';
  duration?: string;
  fee?: number; // in `currency`, as listed by the provider
  currency?: string;
  url?: string;
  intakes?: string[];
  ielts?: string;
  subject?: string;
}

export interface College {
  id: string;
  name: string;
  city: string;
  state: string;
  country: string;
  region: string;
  type: string; // e.g. "Engineering", "Business", "Medical"
  levels: ProgrammeLevel[];
  courses: CourseCategory[];
  annualFees: number; // in INR
  currency: string;
  // minimum admission score/percentile per level (%). 0 = not applicable.
  cutoff: Partial<Record<ProgrammeLevel, number>>;
  admission: string;
  hostel: string;
  attendance: string;
  placements: string;
  placementRate?: number; // % if available
  campusLife: string;
  facilities: string[];
  accreditation: string;
  ranking?: string; // e.g. NIRF rank if available
  programmeDuration?: string;
  courseDetails?: CollegeCourse[];
  scholarshipInfo?: string;
  applicationDeadline?: string;
  accommodationEstimate?: string;
  verified: boolean;
  source: string;
  sourceUrl: string;
  lastUpdated: string; // ISO date
}

export interface Scholarship {
  id: string;
  name: string;
  provider: string;
  amount: string;
  eligibility: string;
  deadline: string;
  link: string;
  forAbroad: boolean;
  verified: boolean;
}

export interface Loan {
  id: string;
  name: string;
  bank: string;
  amount: string;
  interest: string;
  tenure: string;
  eligibility: string;
  link: string;
  verified: boolean;
}

export interface StudentProfile {
  destination: Destination | '';
  destinationRoute?: DestinationRoute;
  location: string;
  budgetSkipped?: boolean;
  specialization?: string;
  specializationSkipped?: boolean;
  academicQualification?: string;
  qualificationSkipped?: boolean;
  careerInterest?: string;
  careerInterestSkipped?: boolean;
  parentName?: string;
  parentRelationship?: string;
  level: ProgrammeLevel | '';
  programmeName?: string;
  course: CourseCategory | '';
  budget: number | ''; // all-in annual budget (INR: tuition + living)
  budgetCurrency: string;
  totalBudget: number | '';
  hostelBudget: number | ''; // monthly accommodation budget
  needsScholarship: boolean;
  marks: number | '';
  marksUploaded: boolean;
  scorecardSkipped?: boolean;
  extractedMarks: number | '';
  marksVerified: boolean;
  // Accommodation (collected before scholarship recommendations)
  accommodation: AccommodationPreference | '';
  accommodationSkipped?: boolean;
  // Academic scorecard detail
  examName: string;
  passingYear: string;
  entranceScore: number | '';
  // Email collection (final step)
  studentName: string;
  studentEmail: string;
  phone: string; // optional contact phone
  // Additional support & services selected after accommodation.
  // Values: 'scholarship' | 'loan' | 'sop' | 'ielts' | 'internship' | 'lor'
  services: string[];
  servicesCompleted?: boolean;
  profileFitAnswers?: ProfileFitAnswers;
  unlockedBenefits?: string[];
  interestEvaluationCompleted?: boolean;
  profileEvaluationRequested?: boolean;
  academicDetails?: AcademicDetails;
  consultationBooking?: ConsultationBooking;
}

export interface AcademicDetails {
  qualification?: string;
  degreeName?: string;
  graduationStatus?: string;
  graduationYear?: string;
  universityBoard?: string;
  percentageOrCgpa?: string;
  specialization?: string;
  class10Board?: string;
  class10PassingYear?: string;
  class10Percentage?: string;
  bachelorDegreeName?: string;
  bachelorInstitution?: string;
  bachelorGraduationYear?: string;
  bachelorPercentage?: string;
  backlogs?: string;
  englishTestScore?: string;
  gmatGreScore?: string;
  workExperience?: string;
}

export interface ConsultationBooking {
  type: 'study-abroad' | 'indian-admissions';
  name: string;
  phone: string;
  email: string;
  preferredTime: string;
  destinationCourse: string;
  consent: boolean;
  submittedAt: string;
}

export interface ConversationRichCard {
  kind:
    | 'country-comparison'
    | 'course-insight'
    | 'budget-breakdown'
    | 'profile-fit-report'
    | 'benefit-offer'
    | 'eligibility-assessment'
    | 'college-comparison'
    | 'funding-overview'
    | 'application-journey'
    | 'vertical-routing';
  title: string;
  subtitle?: string;
  items?: { label: string; value: string; note?: string }[];
  bullets?: string[];
  table?: { headers: string[]; rows: string[][] };
  note?: string;
}

export interface ConversationEntry {
  id: number;
  role: 'juno' | 'user';
  text: string;
  step?: string;
  chips?: { label: string; value: string; hint?: string }[];
  multi?: boolean;
  input?: {
    type: 'number' | 'text';
    placeholder: string;
    label?: string;
    submitLabel: string;
  };
  attachment?: { name: string; type: string };
  recommendations?: Recommendation[];
  richCard?: ConversationRichCard;
  inlineForm?: 'academic-profile' | 'consultation-abroad' | 'consultation-india';
}

export interface PersistedReport {
  id: string;
  role: 'student' | 'parent';
  format: 'pdf' | 'csv';
  filename: string;
  content: string;
  createdAt: string;
}

export interface AccountState {
  version: 1;
  role: 'student' | 'parent';
  profile: Partial<StudentProfile>;
  savedCollegeIds: string[];
  comparedCollegeIds: string[];
  recommendationIds: string[];
  conversation: ConversationEntry[];
  reportHistory: PersistedReport[];
  documentMetadata: { name: string; type: string; createdAt: string }[];
}

export interface Recommendation {
  college: College;
  score: number; // 0–100 recommendation score (NOT admission probability)
  risk: RiskCategory;
  reasons: string[];
  gaps: string[]; // missing data caveats
}

export interface SavedCollege {
  college: College;
  savedAt: string;
}

export interface ComparisonRow {
  label: string;
  values: (string | number)[];
}


// ---------------------------------------------------------------------------
// Auth & platform types
// ---------------------------------------------------------------------------
export interface User {
  id: string;
  fullName: string;
  email: string;
  profileImage: string | null;
  isVerified: boolean;
  createdAt: string;
  role?: 'student' | 'parent';
}

export interface JourneyProgress {
  currentStep: string;
  completedSteps: string;
  journeyStatus: string;
}

export interface ApplicationStatus {
  id: string;
  collegeId: string;
  collegeName: string;
  location: string;
  status: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AcademicDocument {
  id: string;
  documentName: string;
  documentType: string;
  createdAt: string;
}

export interface DashboardStats {
  recommended: number;
  saved: number;
  shortlisted: number;
  scholarshipsTracked: number;
  applicationsInProgress: number;
}

export interface RecentActivity {
  type: 'viewed' | 'saved' | 'searched' | 'scholarship';
  collegeName?: string;
  description: string;
  at: string;
}
