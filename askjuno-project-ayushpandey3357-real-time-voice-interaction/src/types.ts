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
  portalCourseId?: string;
  level?: ProgrammeLevel | '';
  duration?: string;
  fee?: number; // in `currency`, as listed by the provider
  currency?: string;
  applicationFee?: { amount: number; currency: string };
  url?: string;
  intakes?: string[];
  ielts?: string;
  subject?: string;
  // Requirement fields are only present when the upstream API returns them.
  admissionRequirements?: string | null;
  subjectPrerequisites?: string | null;
  workExperienceRequirement?: string | null;
  entranceExams?: string | null;
  applicationDeadline?: string | null;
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
  intakes?: string[];
  ielts?: string;
  updatedAt?: string;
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
  /** Study destination country slug from the Scholarship Engine (e.g. usa, uk). */
  countrySlug?: string | null;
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

export type CountryPriority =
  | 'Affordable education'
  | 'Better university rankings'
  | 'Employment opportunities'
  | 'Post-study work opportunities'
  | 'Scholarships and financial support'
  | 'International exposure'
  | 'Immigration opportunities (subject to eligibility)';

export interface CountryFitTuitionRange {
  currency: string;
  min: number;
  max: number;
  median: number;
  count: number;
}

export interface CountryFitCourseExample {
  id?: string;
  name: string;
  university: string;
  universityId?: string;
  city?: string;
  fee: number | null;
  currency: string | null;
  applicationFee?: { amount: number; currency: string } | null;
  duration: string;
  ielts: string;
  intakes?: string[];
  url: string;
  executive: boolean;
  admissionRequirements?: string | null;
  subjectPrerequisites?: string | null;
  workExperienceRequirement?: string | null;
  entranceExams?: string | null;
  applicationDeadline?: string | null;
  livingCost?: null;
  scholarships?: null;
}

export interface CountryFitDataset {
  country: string;
  portalCountry: string;
  supported: boolean | null;
  error: string | null;
  lookup: { courseCount: number | null; universityCount: number | null } | null;
  universities: {
    total: number;
    listedCount: number;
    rankedCount: number;
    ignoredRankOneCount: number;
    topRanked: { name: string; rank: number; label: string }[];
  } | null;
  programmes: {
    offered: boolean;
    courseCount: number;
    collegeCount: number;
    executiveCourseCount: number;
    standardCourseCount: number;
    executiveTitles: string[];
    examples: CountryFitCourseExample[];
    programmes?: CountryFitCourseExample[];
    tuitionByCurrency: CountryFitTuitionRange[];
    ielts: string[];
    workExperienceRequirement: string | null;
    admissionRequirements?: string | null;
    subjectPrerequisites?: string | null;
    entranceExams?: string | null;
    livingCosts?: string | null;
    scholarships?: string | null;
  } | null;
  scholarships: { count: number } | null;
  updatedAt?: string;
}

export interface FxRatesResponse {
  available: boolean;
  base: 'INR';
  /** INR per one unit of each foreign currency. Empty when unavailable. */
  rates: Record<string, number>;
  source: string;
  provider: string | null;
  updatedAt: string | null;
  error: string | null;
}

export interface PortalUniversityResultsResponse {
  success: boolean;
  enabled?: boolean;
  available?: boolean;
  source?: string;
  updatedAt?: string;
  items?: College[];
  total?: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  sort?: string;
  filters?: { country?: string; programme?: string; tuitionMin?: number | null; tuitionMax?: number | null };
  dataset?: {
    source: string;
    complete: boolean;
    queryComplete?: boolean;
    upstreamTotal: number | null;
    providerTotal?: number | null;
    fetchedCourses: number;
    maxPages?: number;
    pageLimit?: number;
    globalDiscovery?: boolean;
    partial?: boolean;
    pageErrors?: { page: number; message: string }[];
    requestedPages?: number;
  };
  error?: string;
  code?: string;
}

export interface PortalProgrammeRequirementsResponse {
  success: boolean;
  enabled?: boolean;
  available?: boolean;
  source?: string;
  requirements?: {
    source: string;
    sampleRows?: number;
    requiresGmatGre: boolean | null;
    requiresWorkExperience: boolean | null;
    requiresWorkExperienceForMaster: boolean | null;
    requiresEntranceExam: boolean | null;
    requiresEnglishTest: boolean | null;
  } | null;
  error?: string;
}

export interface CountryFitDataResponse {
  success: boolean;
  available?: boolean;
  source?: string;
  updatedAt?: string;
  providerUpdatedAt?: string | null;
  fx?: FxRatesResponse;
  countries?: CountryFitDataset[];
  error?: string;
}

/** Answers collected by the conditional onboarding engine, keyed by question id. */
export type OnboardingAnswers = Record<string, string>;

export interface StudentProfile {
  destination: Destination | '';
  destinationRoute?: DestinationRoute;
  location: string;
  /** Countries chosen in the conversational counselling flow. */
  preferredCountries?: string[];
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
  /** Amount the student typed in `budgetCurrency` (questionnaire display value). */
  budgetInput?: number | '';
  budgetMode?: 'annual' | 'total';
  totalBudget: number | '';
  totalBudgetSkipped?: boolean;
  /** Preferred admission intake, collected in the conversational flow. */
  preferredIntake?: string;
  hostelBudget: number | ''; // monthly accommodation budget
  needsScholarship: boolean;
  /** True once the conversational flow has asked about scholarship support. */
  scholarshipAnswered?: boolean;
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
  countryPriorities?: string[];
  unlockedBenefits?: string[];
  interestEvaluationCompleted?: boolean;
  profileEvaluationRequested?: boolean;
  academicDetails?: AcademicDetails;
  onboardingAnswers?: OnboardingAnswers;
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
  // Conditional onboarding detail fields (only saved from actual answers).
  class12Board?: string;
  class12Year?: string;
  class12Stream?: string;
  class12Percentage?: string;
  class12Subjects?: string;
  class12SubjectMarks?: string;
  relevantSubjects?: string;
  englishTest?: string;
  englishScore?: string;
  entranceExam?: string;
  entranceExamName?: string;
  entranceExamScore?: string;
  greGmatStatus?: string;
  projectsInternshipsResearch?: string;
  experienceDetails?: string;
  diplomaInstitution?: string;
  diplomaYear?: string;
  diplomaSpecialisation?: string;
  diplomaPercentage?: string;
  mbaWorkExperience?: string;
  mbaCurrentRole?: string;
  mbaLeadership?: string;
  mbaLeadershipDetails?: string;
  masterDegree?: string;
  masterField?: string;
  masterUniversity?: string;
  masterStatus?: string;
  masterYear?: string;
  masterPercentage?: string;
  researchInterests?: string;
  researchExperience?: string;
  researchProjects?: string;
  publications?: string;
  proposedResearchArea?: string;
  supervisorPreferences?: string;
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

export type ProgrammeEligibilityStatus =
  | 'eligible'
  | 'potentially_eligible'
  | 'missing_eligibility_information'
  | 'does_not_meet_published_requirements'
  | 'not_eligible';

export interface EligibilityCheck {
  criterion: 'level' | 'course' | 'english' | 'academic_marks' | 'work_experience' | 'entrance_exam' | 'subject_prerequisites' | 'research';
  status: 'met' | 'not_met' | 'missing_information' | 'not_required';
  detail: string;
  source: string;
}

export interface ProgrammeEligibilityResult {
  programmeName: string;
  programmeId?: string;
  status: ProgrammeEligibilityStatus;
  label: string;
  checks: EligibilityCheck[];
  /** Relevance of the listed programme to the student's level, field and specialisation. */
  relevance?: 'specialisation' | 'course' | 'level' | 'unknown' | 'none';
  officialUrl?: string;
}

export type BudgetStatus =
  | 'within_budget'
  | 'potentially_within_budget_with_funding'
  | 'above_budget'
  | 'insufficient_cost_information';

export interface Recommendation {
  college: College;
  score: number; // 0–100 preference-fit score from available API fields (NOT admission probability)
  risk: RiskCategory;
  reasons: string[];
  gaps: string[]; // missing data caveats
  /** Verified match percentage; null when the API data is incomplete. */
  matchPercent: number | null;
  eligibilityStatus: ProgrammeEligibilityStatus;
  eligibilitySummary: string;
  programmeEligibility: ProgrammeEligibilityResult[];
  budgetStatus: BudgetStatus;
  budgetStatusLabel: string;
  dataSource: string;
  lastUpdated: string;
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
