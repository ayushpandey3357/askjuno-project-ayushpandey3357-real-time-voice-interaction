// ============================================================================
// ASK JUNO — three-stage journey (UI layer)
// ============================================================================
// One product view of the paid journey: DISCOVER → EVALUATE → PLAN.
//
// This module is deliberately UI-only. It defines what each stage offers, the
// proposed prices to *present*, the assessment questions and document checklist
// for Stage 2, the Stage 3 booking preferences and the local drafts those two
// stages collect.
//
// What it does NOT do (by design, and stated in the UI):
//   · no payment, no gateway, no order, no entitlement
//   · no booking, no calendar, no CRM, no webinar registration
//   · no assessment score, no counsellor finding, no strategy document
//   · no university or scholarship record of its own
//
// Stage 2 and 3 answers are a device-local draft. They are never sent to the
// server and never written into StudentProfile, so existing answers, the full
// counselling plan, guest state and the account profile whitelist are untouched.
// ============================================================================

import type { StudentProfile } from '../types.ts';
import { graduateEntranceOptions } from './academicDisciplines.ts';

// ---------------------------------------------------------------------------
// Stages, prices and deliverables
// ---------------------------------------------------------------------------

export type JourneyStageId = 'discover' | 'evaluate' | 'plan';

export interface StagePrice {
  /** Amount in INR, presented only. Nothing is charged here. */
  amount: number;
  /** Display string, e.g. "₹1,999". */
  display: string;
}

export interface JourneyStage {
  id: JourneyStageId;
  index: number;
  /** Short label used in the journey indicator. */
  label: string;
  /** Full stage name, e.g. "Profile Strength Assessment". */
  name: string;
  tagline: string;
  description: string;
  price: StagePrice;
  /** Duration of the human deliverable, when the stage has one. */
  duration?: string;
  /** What the student receives. */
  deliverables: string[];
  /** What the stage looks at, when it is an assessment. */
  coverage?: string[];
  cta: string;
}

export const PROPOSED_PRICE_NOTE =
  'Proposed price — not approved and not charged. No payment gateway is connected in this build.';

export const PROPOSED_PRICES: Record<JourneyStageId, StagePrice> = {
  discover: { amount: 9, display: '₹9' },
  evaluate: { amount: 1999, display: '₹1,999' },
  plan: { amount: 2999, display: '₹2,999' },
};

export const JOURNEY_STAGES: JourneyStage[] = [
  {
    id: 'discover',
    index: 1,
    label: 'Discover',
    name: 'University Match Report',
    tagline: 'Short discovery conversation, then an indicative match report.',
    description:
      'Tell Juno where and what you want to study. Stage 1 checks live provider records and shows which universities, programmes and awards fit your profile — with every gap left visible.',
    price: PROPOSED_PRICES.discover,
    deliverables: [
      'Profile summary you can edit at any time',
      'Indicative university and programme matches from live provider records',
      'Indicative tuition and cost where the provider publishes it',
      'Eligibility indicators and missing information',
      'Intake and application timing where available',
      'Complimentary Country Guidance Webinar seat',
    ],
    cta: 'Start discovery',
  },
  {
    id: 'evaluate',
    index: 2,
    label: 'Evaluate',
    name: 'Profile Strength Assessment',
    tagline: 'A structured assessment of how strong your profile is today.',
    description:
      'Tests, experience, projects and documents are reviewed together, so you know what is competitive, what is thin and what to fix before you apply.',
    price: PROPOSED_PRICES.evaluate,
    duration: 'Includes a limited 15-minute expert guidance call (proposed, subject to confirmation)',
    deliverables: [
      'Detailed Profile Strength Assessment',
      'Academic and subject fit review',
      'Experience, project and document readiness review',
      'University competitiveness indicators',
      'Scholarship readiness check',
      'Priority gaps and recommended improvements',
      'Limited 15-minute expert guidance session (proposed)',
    ],
    coverage: [
      'English and entrance test status',
      'Work experience, internships, projects and research',
      'Certifications and extracurricular achievements',
      'CV, SOP and document readiness',
      'Profile confidence',
    ],
    cta: 'Start the assessment',
  },
  {
    id: 'plan',
    index: 3,
    label: 'Plan',
    name: 'One-to-One Admission Strategy',
    tagline: 'A private session with an admissions expert, ending in a written plan.',
    description:
      'Bring your shortlist, funding questions and drafts. The expert helps you finalise what to apply to, in what order, and what has to happen before each deadline.',
    price: PROPOSED_PRICES.plan,
    duration: 'Proposed 45–60-minute one-to-one session',
    deliverables: [
      'One-to-one strategy session with an admissions expert (proposed 45–60 minutes)',
      'Priority university and course shortlist',
      'Application timeline with target dates',
      'Funding and scholarship action plan',
      'Document and draft requirements',
      'Written Admission Strategy Summary',
    ],
    coverage: [
      'University and course selection',
      'Scholarships and funding',
      'Application strategy and sequencing',
      'SOP and CV review',
      'End-to-end guidance',
    ],
    cta: 'Set up your strategy session',
  },
];

export function getStage(id: JourneyStageId): JourneyStage {
  const stage = JOURNEY_STAGES.find((item) => item.id === id);
  if (!stage) throw new Error(`Unknown journey stage: ${id}`);
  return stage;
}

/** The complimentary webinar shown with the Stage 1 report. */
export const COUNTRY_WEBINAR = {
  title: 'Complimentary Country Guidance Webinar',
  description:
    'A live walkthrough of study destinations, costs and timelines with the Juno team — included with Stage 1 at no cost.',
  format: 'Live session · schedule shared by email',
  note: 'Registration is not connected in this build. Nothing is reserved when you click.',
} as const;

// ---------------------------------------------------------------------------
// Stage 2 — assessment questionnaire
// ---------------------------------------------------------------------------

export type AssessSectionId = 'tests' | 'experience' | 'readiness' | 'confidence';

export interface AssessSection {
  id: AssessSectionId;
  title: string;
  description: string;
}

export const ASSESS_SECTIONS: AssessSection[] = [
  {
    id: 'tests',
    title: 'Test readiness',
    description: 'What you have taken, what is planned, and what is still open.',
  },
  {
    id: 'experience',
    title: 'Experience and projects',
    description: 'Internships, research, projects, certifications and achievements.',
  },
  {
    id: 'readiness',
    title: 'Application readiness',
    description: 'How far your CV, SOP and supporting documents have come.',
  },
  {
    id: 'confidence',
    title: 'Where you stand',
    description: 'Your own read on how ready you feel right now.',
  },
];

/** Option vocabularies kept identical to the existing onboarding engine. */
export const ENGLISH_TEST_OPTIONS = [
  'IELTS',
  'TOEFL',
  'PTE',
  'Duolingo English Test',
  'Planning to take',
  'Not taken yet',
] as const;

export const WORK_EXPERIENCE_OPTIONS = [
  'No experience / Fresher',
  'Less than 1 year',
  '1–2 years',
  '2–5 years',
  '5+ years',
] as const;

export const PROJECT_OPTIONS = [
  'Internship(s)',
  'Academic project(s)',
  'Research experience',
  'More than one of these',
  'None yet',
] as const;

export const READINESS_OPTIONS = ['Ready to share', 'Draft in progress', 'Not started'] as const;

export const CONFIDENCE_OPTIONS = ['Very confident', 'Somewhat confident', 'Not confident yet'] as const;

export const DOCUMENT_KIND_OPTIONS = [
  'Academic transcripts',
  'CV / resume',
  'English test score',
  'GRE/GMAT score',
  'Project or experience evidence',
  'SOP / personal statement',
] as const;

export interface AssessField {
  id: string;
  section: AssessSectionId;
  label: string;
  helper?: string;
  kind: 'single' | 'multi' | 'text';
  options?: readonly string[];
  placeholder?: string;
  optional?: boolean;
  /** Existing profile value, so the student never re-types what Juno knows. */
  prefill?: (profile: StudentProfile) => string;
  /** Existing profile value for multi-choice fields. */
  prefillMulti?: (profile: StudentProfile) => string[];
  /** Conditional fields only render when this passes. */
  visible?: (ctx: AssessContext) => boolean;
  /** True when the answer also exists in the full counselling plan. */
  fromProfile?: boolean;
}

/** Lets a field's visibility depend on answers already given in this draft. */
export interface AssessContext {
  profile: StudentProfile;
  /** Resolved single value: the draft answer first, then the profile value. */
  value: (id: string) => string;
  multi: (id: string) => string[];
}

const POSTGRAD_LEVELS = new Set(["Master's", 'MBA', 'PG Diploma', 'PhD']);
const TAKEN_TEST = /taken/i;

function isPostgraduate(profile: StudentProfile): boolean {
  return POSTGRAD_LEVELS.has(String(profile.level || ''));
}

function firstFilled(...values: (string | undefined)[]): string {
  for (const value of values) {
    const text = String(value ?? '').trim();
    if (text) return text;
  }
  return '';
}

function profileAnswer(profile: StudentProfile, id: string): string {
  return String(profile.onboardingAnswers?.[id] ?? '').trim();
}

/** Entrance-test vocabulary reused from the academic engine. */
export function entranceOptionsFor(profile: StudentProfile): string[] {
  return graduateEntranceOptions(profile.level, profile.course, profile.destination, null);
}

const englishPrefill = (profile: StudentProfile): string =>
  firstFilled(profile.academicDetails?.englishTest, profileAnswer(profile, 'englishTest'));

const entrancePrefill = (profile: StudentProfile): string =>
  firstFilled(profile.academicDetails?.greGmatStatus, profileAnswer(profile, 'greGmatStatus'));

const workPrefill = (profile: StudentProfile): string =>
  firstFilled(
    profile.academicDetails?.workExperience,
    profile.academicDetails?.mbaWorkExperience,
    profileAnswer(profile, 'mbaWorkExperience'),
    profileAnswer(profile, 'masterWorkExperience'),
  );

const projectPrefill = (profile: StudentProfile): string =>
  firstFilled(
    profile.academicDetails?.projectsInternshipsResearch,
    profileAnswer(profile, 'projectsInternshipsResearch'),
  );

const projectMultiPrefill = (profile: StudentProfile): string[] => {
  const value = projectPrefill(profile);
  if (!value || /^none/i.test(value)) return [];
  if (/more than one/i.test(value)) return ['Internship(s)', 'Academic project(s)'];
  return [value];
};

/** All fields, before the conditional filter. */
function allAssessFields(): AssessField[] {
  return [
    {
      id: 'englishStatus',
      section: 'tests',
      label: 'English proficiency test status',
      helper: 'Only universities that publish an English requirement can be checked against this.',
      kind: 'single',
      options: ENGLISH_TEST_OPTIONS,
      prefill: englishPrefill,
      fromProfile: true,
    },
    {
      id: 'englishScore',
      section: 'tests',
      label: 'English test score',
      helper: 'The score you would put on an application.',
      kind: 'text',
      placeholder: 'e.g. 7.5 overall',
      optional: true,
      visible: (ctx) => {
        const status = ctx.value('englishStatus');
        return Boolean(status) && !/planning|not taken/i.test(status);
      },
    },
    {
      id: 'englishPlan',
      section: 'tests',
      label: 'When do you plan to take it?',
      kind: 'text',
      placeholder: 'e.g. March 2027',
      optional: true,
      visible: (ctx) => /planning/i.test(ctx.value('englishStatus')),
    },
    {
      id: 'entranceStatus',
      section: 'tests',
      label: 'GRE / GMAT status',
      helper: 'The list follows your programme level, course and destination.',
      kind: 'single',
      options: entranceOptionsFor({ level: '', course: '', destination: '' } as StudentProfile),
      prefill: entrancePrefill,
      fromProfile: true,
      visible: (ctx) => isPostgraduate(ctx.profile),
    },
    {
      id: 'entranceScore',
      section: 'tests',
      label: 'Entrance test score',
      kind: 'text',
      placeholder: 'e.g. 320 (GRE) / 690 (GMAT)',
      optional: true,
      visible: (ctx) => isPostgraduate(ctx.profile) && TAKEN_TEST.test(ctx.value('entranceStatus')),
    },
    {
      id: 'plannedTests',
      section: 'tests',
      label: 'Planned tests',
      helper: 'Select anything you still intend to sit.',
      kind: 'multi',
      options: ['IELTS', 'TOEFL', 'PTE', 'Duolingo English Test', 'GRE', 'GMAT', 'None planned'],
      optional: true,
    },
    {
      id: 'workExperience',
      section: 'experience',
      label: 'Professional work experience',
      kind: 'single',
      options: WORK_EXPERIENCE_OPTIONS,
      prefill: workPrefill,
      fromProfile: true,
      visible: (ctx) => isPostgraduate(ctx.profile),
    },
    {
      id: 'workDetail',
      section: 'experience',
      label: 'Current or most recent role',
      helper: 'Optional — a line is enough.',
      kind: 'text',
      placeholder: 'e.g. Analyst, 2 years, financial services',
      optional: true,
      visible: (ctx) => {
        const value = ctx.value('workExperience');
        return isPostgraduate(ctx.profile) && Boolean(value) && !/fresher|no experience/i.test(value);
      },
    },
    {
      id: 'projects',
      section: 'experience',
      label: 'Internships, projects and research',
      kind: 'multi',
      options: PROJECT_OPTIONS,
      prefillMulti: projectMultiPrefill,
      fromProfile: true,
    },
    {
      id: 'projectsDetail',
      section: 'experience',
      label: 'Most relevant project or research work',
      helper: 'Optional — what you built, studied or published.',
      kind: 'text',
      placeholder: 'e.g. Final-year ML project on crop disease detection',
      optional: true,
      visible: (ctx) => ctx.multi('projects').some((item) => !/^none/i.test(item)),
    },
    {
      id: 'certifications',
      section: 'experience',
      label: 'Certifications',
      helper: 'Optional — courses, licences or professional certificates.',
      kind: 'text',
      placeholder: 'e.g. AWS Cloud Practitioner, CFA Level I',
      optional: true,
    },
    {
      id: 'extracurriculars',
      section: 'experience',
      label: 'Extracurricular achievements',
      helper: 'Optional — leadership, sport, volunteering, competitions.',
      kind: 'text',
      placeholder: 'e.g. Student council president, state-level debate winner',
      optional: true,
    },
    {
      id: 'cvReadiness',
      section: 'readiness',
      label: 'CV / resume readiness',
      kind: 'single',
      options: READINESS_OPTIONS,
    },
    {
      id: 'sopReadiness',
      section: 'readiness',
      label: 'SOP / personal statement readiness',
      kind: 'single',
      options: READINESS_OPTIONS,
    },
    {
      id: 'documentReadiness',
      section: 'readiness',
      label: 'Documents you already have',
      helper: 'Select everything that is ready to share today.',
      kind: 'multi',
      options: DOCUMENT_KIND_OPTIONS,
      optional: true,
    },
    {
      id: 'profileConfidence',
      section: 'confidence',
      label: 'How confident do you feel about your profile today?',
      helper: 'Your own read — it does not change your matches.',
      kind: 'single',
      options: CONFIDENCE_OPTIONS,
    },
  ];
}

const ASSESS_FIELD_INDEX = new Map(allAssessFields().map((field) => [field.id, field]));

/** Resolved single value for a field, draft answer first then profile value. */
export function assessValueOf(
  profile: StudentProfile,
  draft: StageTwoDraft | null | undefined,
  id: string,
): string {
  const stored = String(draft?.answers?.[id] ?? '').trim();
  if (stored) return stored;
  return ASSESS_FIELD_INDEX.get(id)?.prefill?.(profile) ?? '';
}

/** Resolved multi value for a field, draft answer first then profile value. */
export function assessMultiOf(
  profile: StudentProfile,
  draft: StageTwoDraft | null | undefined,
  id: string,
): string[] {
  const stored = draft?.multi?.[id];
  if (Array.isArray(stored) && stored.length > 0) return stored;
  return ASSESS_FIELD_INDEX.get(id)?.prefillMulti?.(profile) ?? [];
}

/** The fields that apply to this profile and these draft answers. */
export function assessFieldsFor(
  profile: StudentProfile,
  draft: StageTwoDraft | null = null,
): AssessField[] {
  const fields = allAssessFields();
  // Entrance-test options follow the profile, so they are resolved per profile.
  const withOptions = fields.map((field) =>
    field.id === 'entranceStatus' ? { ...field, options: entranceOptionsFor(profile) } : field,
  );
  const ctx: AssessContext = {
    profile,
    value: (id) => assessValueOf(profile, draft, id),
    multi: (id) => assessMultiOf(profile, draft, id),
  };
  return withOptions.filter((field) => field.visible?.(ctx) ?? true);
}


// Stage 2 — document checklist
// ---------------------------------------------------------------------------

export type DocumentRequirement = 'required' | 'optional' | 'not-applicable';

export interface ChecklistDoc {
  id: string;
  name: string;
  description: string;
  /** Provider document types that count as this item when the student uploaded it. */
  matchTypes: string[];
  requirement: (profile: StudentProfile) => DocumentRequirement;
}

export function documentRequirementFor(profile: StudentProfile, id: string): DocumentRequirement {
  switch (id) {
    case 'transcripts':
    case 'cv':
    case 'english':
      return 'required';
    case 'entrance':
      return isPostgraduate(profile) ? 'required' : 'not-applicable';
    default:
      return 'optional';
  }
}

export const CHECKLIST_DOCUMENTS: ChecklistDoc[] = [
  {
    id: 'transcripts',
    name: 'Academic transcripts',
    description: 'Marksheets or transcript for your highest qualification.',
    matchTypes: ['transcript', 'marksheet', 'academic', 'grade'],
    requirement: (profile) => documentRequirementFor(profile, 'transcripts'),
  },
  {
    id: 'cv',
    name: 'CV / resume',
    description: 'One or two pages covering education, experience and projects.',
    matchTypes: ['cv', 'resume', 'curriculum'],
    requirement: (profile) => documentRequirementFor(profile, 'cv'),
  },
  {
    id: 'english',
    name: 'English test scores',
    description: 'IELTS, TOEFL, PTE or Duolingo score report, when taken.',
    matchTypes: ['ielts', 'toefl', 'pte', 'duolingo', 'english'],
    requirement: (profile) => documentRequirementFor(profile, 'english'),
  },
  {
    id: 'entrance',
    name: 'GRE / GMAT scores',
    description: 'Score report for the entrance test your programmes ask for.',
    matchTypes: ['gre', 'gmat', 'cat', 'gate', 'entrance'],
    requirement: (profile) => documentRequirementFor(profile, 'entrance'),
  },
  {
    id: 'evidence',
    name: 'Project / experience evidence',
    description: 'Certificates, letters or portfolio links for internships and projects.',
    matchTypes: ['certificate', 'letter', 'portfolio', 'experience', 'project'],
    requirement: (profile) => documentRequirementFor(profile, 'evidence'),
  },
  {
    id: 'sop',
    name: 'SOP / personal statement',
    description: 'Draft or final statement of purpose for your target programmes.',
    matchTypes: ['sop', 'statement', 'essay', 'personal'],
    requirement: (profile) => documentRequirementFor(profile, 'sop'),
  },
];

export type ChecklistState =
  /** A real upload exists in the student's document store. */
  | 'uploaded'
  /** A file was picked on this device. Nothing was uploaded. */
  | 'selected'
  /** Required and still missing. */
  | 'pending'
  /** Optional and not provided. */
  | 'optional-missing'
  /** Not needed for this profile. */
  | 'not-applicable'
  /** The document service could not be checked (guest, or API unavailable). */
  | 'unavailable';

export interface ChecklistItemState {
  doc: ChecklistDoc;
  requirement: DocumentRequirement;
  state: ChecklistState;
  /** Uploaded file name when the document store returned a matching record. */
  uploadedName?: string;
  /** Device-local file selection (never uploaded). */
  localFile?: LocalFileSelection;
}

export function checklistStates(
  profile: StudentProfile,
  localFiles: Record<string, LocalFileSelection>,
  uploaded: { documentName: string; documentType: string }[] | null,
): ChecklistItemState[] {
  return CHECKLIST_DOCUMENTS.map((doc) => {
    const requirement = doc.requirement(profile);
    const localFile = localFiles[doc.id];
    if (requirement === 'not-applicable') {
      return { doc, requirement, state: 'not-applicable' as const, localFile };
    }
    const match = uploaded?.find((item) => {
      const haystack = `${item.documentName} ${item.documentType}`.toLowerCase();
      return doc.matchTypes.some((type) => haystack.includes(type));
    });
    if (match) {
      return { doc, requirement, state: 'uploaded' as const, uploadedName: match.documentName, localFile };
    }
    if (localFile) return { doc, requirement, state: 'selected' as const, localFile };
    if (uploaded === null) {
      // The store could not be read, so "missing" cannot be claimed.
      return { doc, requirement, state: 'unavailable' as const, localFile };
    }
    return {
      doc,
      requirement,
      state: requirement === 'required' ? ('pending' as const) : ('optional-missing' as const),
      localFile,
    };
  });
}

// ---------------------------------------------------------------------------
// Stage 2 / Stage 3 drafts (device-local, never submitted)
// ---------------------------------------------------------------------------

export interface LocalFileSelection {
  name: string;
  size: number;
  /** ISO timestamp of the local selection. */
  addedAt: string;
}

export interface StageTwoDraft {
  version: 1;
  /** Single-choice and text answers, keyed by AssessField id. */
  answers: Record<string, string>;
  /** Multi-choice answers, keyed by AssessField id. */
  multi: Record<string, string[]>;
  /** Device-local file picks per checklist document. */
  files: Record<string, LocalFileSelection>;
  updatedAt?: string;
}

export interface StageThreeDraft {
  version: 1;
  focusAreas: string[];
  decisionMakers: string;
  slot: string;
  notes: string;
  updatedAt?: string;
}

export const STAGE_TWO_DRAFT_KEY = 'juno:stage-two-draft';
export const STAGE_THREE_DRAFT_KEY = 'juno:stage-three-draft';

export const DRAFT_NOTE =
  'Saved on this device only. Nothing is submitted, scored or sent to an expert from this build.';

export function emptyStageTwoDraft(): StageTwoDraft {
  return { version: 1, answers: {}, multi: {}, files: {} };
}

export function emptyStageThreeDraft(): StageThreeDraft {
  return { version: 1, focusAreas: [], decisionMakers: '', slot: '', notes: '' };
}

function readJson<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? ({ ...fallback, ...(parsed as object) } as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* A blocked write only loses the local draft, never a saved answer. */
  }
}

export function readStageTwoDraft(): StageTwoDraft {
  const draft = readJson<StageTwoDraft>(STAGE_TWO_DRAFT_KEY, emptyStageTwoDraft());
  return {
    version: 1,
    answers: draft.answers && typeof draft.answers === 'object' ? draft.answers : {},
    multi: draft.multi && typeof draft.multi === 'object' ? draft.multi : {},
    files: draft.files && typeof draft.files === 'object' ? draft.files : {},
    updatedAt: draft.updatedAt,
  };
}

export function writeStageTwoDraft(draft: StageTwoDraft): StageTwoDraft {
  const next: StageTwoDraft = { ...draft, version: 1, updatedAt: new Date().toISOString() };
  writeJson(STAGE_TWO_DRAFT_KEY, next);
  return next;
}

export function readStageThreeDraft(): StageThreeDraft {
  const draft = readJson<StageThreeDraft>(STAGE_THREE_DRAFT_KEY, emptyStageThreeDraft());
  return {
    version: 1,
    focusAreas: Array.isArray(draft.focusAreas) ? draft.focusAreas.filter((item) => typeof item === 'string') : [],
    decisionMakers: typeof draft.decisionMakers === 'string' ? draft.decisionMakers : '',
    slot: typeof draft.slot === 'string' ? draft.slot : '',
    notes: typeof draft.notes === 'string' ? draft.notes : '',
    updatedAt: draft.updatedAt,
  };
}

export function writeStageThreeDraft(draft: StageThreeDraft): StageThreeDraft {
  const next: StageThreeDraft = { ...draft, version: 1, updatedAt: new Date().toISOString() };
  writeJson(STAGE_THREE_DRAFT_KEY, next);
  return next;
}

// ---------------------------------------------------------------------------
// Progress and stage status
// ---------------------------------------------------------------------------

export type StageState = 'complete' | 'in-progress' | 'available' | 'locked' | 'pending';

export interface StageTwoProgress {
  /** Required fields that already have an answer. */
  answered: number;
  /** Required fields (the ones that block completion). */
  required: number;
  /** Same as `required` — kept for the shared progress rendering. */
  total: number;
  /** Optional fields that are visible for this profile. */
  optional: number;
  /** Optional fields the student filled in anyway. */
  optionalAnswered: number;
  /** Share of the required fields answered. */
  percent: number;
  complete: boolean;
  missingLabels: string[];
}

/** Progress over the conditional fields that apply to this profile. */
export function stageTwoProgress(profile: StudentProfile, draft: StageTwoDraft): StageTwoProgress {
  const fields = assessFieldsFor(profile, draft);
  const isAnswered = (field: AssessField): boolean =>
    field.kind === 'multi'
      ? assessMultiOf(profile, draft, field.id).length > 0
      : Boolean(assessValueOf(profile, draft, field.id).trim());
  const requiredFields = fields.filter((field) => !field.optional);
  const optionalFields = fields.filter((field) => field.optional);
  const answered = requiredFields.filter(isAnswered).length;
  const missingLabels = requiredFields.filter((field) => !isAnswered(field)).map((field) => field.label);
  // Optional extras never hold the progress back, so the percentage is measured
  // against the required fields only: 100% means "nothing is blocking you".
  const percent = requiredFields.length > 0 ? Math.round((answered / requiredFields.length) * 100) : 0;
  return {
    answered,
    required: requiredFields.length,
    total: requiredFields.length,
    optional: optionalFields.length,
    optionalAnswered: optionalFields.filter(isAnswered).length,
    percent,
    complete: missingLabels.length === 0,
    missingLabels,
  };
}

export interface StageThreeProgress {
  answered: number;
  total: number;
  percent: number;
  complete: boolean;
  missingLabels: string[];
}

export const BOOKING_FOCUS_AREAS = [
  'University and course selection',
  'Scholarships and funding',
  'Application strategy',
  'SOP and CV',
  'End-to-end guidance',
] as const;

export const DECISION_MAKER_OPTIONS = [
  'Yes — parents or guardians will join',
  'No — I will attend alone',
  'Not sure yet',
] as const;

export function stageThreeProgress(draft: StageThreeDraft): StageThreeProgress {
  const checks: { label: string; done: boolean }[] = [
    { label: 'Session focus areas', done: draft.focusAreas.length > 0 },
    { label: 'Who will join the session', done: Boolean(draft.decisionMakers) },
    { label: 'Preferred session time', done: Boolean(draft.slot) },
  ];
  const answered = checks.filter((check) => check.done).length;
  return {
    answered,
    total: checks.length,
    percent: Math.round((answered / checks.length) * 100),
    complete: answered === checks.length,
    missingLabels: checks.filter((check) => !check.done).map((check) => check.label),
  };
}

export interface JourneyStatuses {
  discover: StageState;
  evaluate: StageState;
  plan: StageState;
}

/**
 * Stage states for the indicator and the dashboard. "Locked" always means
 * "the previous stage is not finished yet" — never a payment or entitlement.
 */
export function journeyStatuses(
  profile: StudentProfile,
  draftTwo: StageTwoDraft,
  draftThree: StageThreeDraft,
  discoverComplete: boolean,
): JourneyStatuses {
  const two = stageTwoProgress(profile, draftTwo);
  const three = stageThreeProgress(draftThree);
  const discover: StageState = discoverComplete ? 'complete' : 'in-progress';
  const evaluate: StageState = !discoverComplete
    ? 'locked'
    : two.complete
      ? 'complete'
      : two.answered > 0
        ? 'in-progress'
        : 'available';
  const plan: StageState = evaluate !== 'complete'
    ? 'locked'
    : three.complete
      ? 'complete'
      : three.answered > 0
        ? 'in-progress'
        : 'available';
  return { discover, evaluate, plan };
}

export const STAGE_STATE_LABELS: Record<StageState, string> = {
  complete: 'Completed',
  'in-progress': 'In progress',
  available: 'Available',
  locked: 'Locked',
  pending: 'Pending integration',
};

// ---------------------------------------------------------------------------
// Stage 3 — demonstration slots
// ---------------------------------------------------------------------------

export interface DemoSlot {
  id: string;
  dateLabel: string;
  timeLabel: string;
}

export interface DemoSlotDay {
  dateLabel: string;
  dateKey: string;
  slots: DemoSlot[];
}

export const SLOT_NOTE =
  'Demonstration times only. No counsellor calendar is connected, so no slot is held or confirmed when you pick one.';

const SLOT_TIMES = ['10:00', '15:00', '18:30'] as const;

/** Next `days` weekdays from `from`, three demonstration times each. */
export function demoSlotDays(from: Date = new Date(), days = 5): DemoSlotDay[] {
  const result: DemoSlotDay[] = [];
  const cursor = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  let guard = 0;
  while (result.length < days && guard < 30) {
    cursor.setDate(cursor.getDate() + 1);
    guard += 1;
    const weekday = cursor.getDay();
    if (weekday === 0 || weekday === 6) continue;
    const dateKey = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(
      cursor.getDate(),
    ).padStart(2, '0')}`;
    const dateLabel = cursor.toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
    result.push({
      dateLabel,
      dateKey,
      slots: SLOT_TIMES.map((time) => ({
        id: `${dateKey}T${time}`,
        dateLabel,
        timeLabel: `${time} IST`,
      })),
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Small helpers shared by the journey UI
// ---------------------------------------------------------------------------

/** "Not provided" style fallback used across the report placeholders. */
export function present(value: string | undefined | null): string {
  const text = String(value ?? '').trim();
  return text || 'Not provided yet';
}

export function firstName(name: string | undefined): string {
  return String(name ?? '').trim().split(/\s+/)[0] || 'there';
}

export function studentGoal(profile: StudentProfile): string {
  const level = String(profile.level || '').trim();
  const course = String(profile.course || profile.specialization || '').trim();
  const where =
    profile.destination === 'India'
      ? 'in India'
      : profile.destination === 'Abroad'
        ? 'abroad'
        : profile.destination === 'Both'
          ? 'in India or abroad'
          : 'at a destination still to be decided';
  if (!level && !course) return 'Goal not set yet — finish the discovery questions first.';
  return `${level || 'Study'}${course ? ` in ${course}` : ''} ${where}`.replace(/\s+/g, ' ').trim();
}
