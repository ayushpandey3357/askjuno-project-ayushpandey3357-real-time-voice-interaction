// ============================================================================
// ASK JUNO — degree- and course-aware academic vocabulary
// ============================================================================
// A single source for the examples and option labels shown in academic
// questions. The lists are intentionally finite prompts (users can always type
// their own answer); they keep a B.Tech applicant from being shown Commerce or
// Economics examples, and keep a B.Com applicant from being shown engineering
// branches. Unknown degrees deliberately get no curated examples.
// ============================================================================

import { COURSES, MBA_SPECIALIZATIONS } from '../data.ts';
import type { CourseCategory, StudentProfile } from '../types.ts';

export type DegreeFieldLevel = 'undergraduate' | 'postgraduate';

export const BACHELOR_DEGREE_OPTIONS = [
  'B.Tech',
  'B.E.',
  'BBA',
  'B.Com',
  'BA',
  'BSc',
  'BCA',
  'B.Arch',
  'B.Pharm',
  // MBBS is intentionally not offered in the Bachelor's degree picker.
  // Existing MBBS profiles still resolve through the aliases below.
  'LLB',
  'B.Ed',
  'B.Des',
  'Other',
] as const;

export const MASTER_DEGREE_OPTIONS = [
  'M.Tech',
  'M.E.',
  'MBA',
  'MCA',
  'MSc',
  'MA',
  'M.Com',
  'M.Arch',
  'M.Pharm',
  'LLM',
  'M.Ed',
  'Other',
] as const;

const BACHELOR_FIELDS: Record<string, readonly string[]> = {
  'B.Tech': [
    'Computer Science',
    'Information Technology',
    'Mechanical Engineering',
    'Civil Engineering',
    'Electrical Engineering',
    'Electronics & Communication',
    'Chemical Engineering',
    'Aerospace Engineering',
  ],
  BBA: [
    'Marketing',
    'Finance',
    'Human Resources',
    'Business Analytics',
    'Operations Management',
    'International Business',
    'Entrepreneurship',
  ],
  'B.Com': ['Accounting', 'Finance', 'Taxation', 'Banking', 'Auditing', 'Business Economics'],
  BA: ['Economics', 'English', 'Political Science', 'History', 'Psychology', 'Sociology', 'Geography', 'Philosophy'],
  BSc: ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'Computer Science', 'Statistics', 'Environmental Science'],
  BCA: ['Computer Science', 'Information Technology', 'Software Engineering', 'Data Science', 'Cybersecurity'],
  'B.Arch': ['Architecture', 'Urban Planning', 'Interior Design', 'Landscape Architecture'],
  'B.Pharm': ['Pharmacy', 'Pharmaceutical Chemistry', 'Pharmacology', 'Clinical Pharmacy'],
  MBBS: [
    'General Medicine',
    'Surgery',
    'Pediatrics',
    'Obstetrics & Gynecology',
    'Psychiatry',
    'Radiology',
    'Anesthesiology',
    'Dermatology',
    'Orthopedics',
    'Ophthalmology',
    'ENT',
    'Community Medicine',
  ],
  LLB: ['Corporate Law', 'Criminal Law', 'Constitutional Law', 'International Law'],
  'B.Ed': ['Education', 'Pedagogy', 'Special Education', 'Educational Leadership'],
  'B.Des': ['Graphic Design', 'Product Design', 'UX/UI Design', 'Fashion Design', 'Interior Design'],
};

const MASTER_FIELDS: Record<string, readonly string[]> = {
  'M.Tech': [
    'Computer Science',
    'Information Technology',
    'Mechanical Engineering',
    'Civil Engineering',
    'Electrical Engineering',
    'Electronics & Communication',
    'VLSI Design',
    'Robotics',
  ],
  MBA: [...MBA_SPECIALIZATIONS],
  MCA: ['Computer Science', 'Information Technology', 'Data Science', 'Cybersecurity', 'Software Engineering', 'Artificial Intelligence'],
  MSc: ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'Computer Science', 'Statistics', 'Environmental Science'],
  MA: ['Economics', 'English', 'Political Science', 'History', 'Psychology', 'Sociology'],
  'M.Com': ['Accounting', 'Finance', 'Taxation', 'Banking', 'Business Economics'],
  'M.Arch': ['Architecture', 'Urban Design', 'Landscape Architecture', 'Sustainable Design'],
  'M.Pharm': ['Pharmacy', 'Pharmaceutical Chemistry', 'Pharmacology', 'Clinical Pharmacy'],
  LLM: ['Corporate Law', 'International Law', 'Constitutional Law', 'Intellectual Property Law'],
  'M.Ed': ['Education', 'Pedagogy', 'Special Education', 'Educational Leadership'],
};

const DEGREE_ALIASES: { canonical: string; aliases: string[] }[] = [
  { canonical: 'B.Tech', aliases: ['btech', 'b tech', 'be', 'bachelor of technology', 'bachelor of engineering'] },
  { canonical: 'BBA', aliases: ['bba', 'bachelor of business administration'] },
  { canonical: 'BCA', aliases: ['bca', 'bachelor of computer applications'] },
  { canonical: 'B.Com', aliases: ['bcom', 'b com', 'bachelor of commerce'] },
  { canonical: 'B.Arch', aliases: ['barch', 'b arch', 'bachelor of architecture'] },
  { canonical: 'B.Pharm', aliases: ['bpharm', 'b pharm', 'bachelor of pharmacy'] },
  { canonical: 'MBBS', aliases: ['mbbs', 'm b b s', 'bachelor of medicine', 'bachelor of surgery'] },
  { canonical: 'B.Ed', aliases: ['bed', 'b ed', 'bachelor of education'] },
  { canonical: 'B.Des', aliases: ['bdes', 'b des', 'bachelor of design'] },
  { canonical: 'LLB', aliases: ['llb', 'bachelor of laws'] },
  { canonical: 'BSc', aliases: ['bsc', 'b sc', 'bachelor of science'] },
  { canonical: 'BA', aliases: ['ba', 'b a', 'bachelor of arts'] },
  { canonical: 'M.Tech', aliases: ['mtech', 'm tech', 'me', 'm e', 'master of technology', 'master of engineering'] },
  { canonical: 'MBA', aliases: ['mba', 'master of business administration'] },
  { canonical: 'MCA', aliases: ['mca', 'master of computer applications'] },
  { canonical: 'M.Com', aliases: ['mcom', 'm com', 'master of commerce'] },
  { canonical: 'M.Arch', aliases: ['march', 'm arch', 'master of architecture'] },
  { canonical: 'M.Pharm', aliases: ['mpharm', 'm pharm', 'master of pharmacy'] },
  { canonical: 'M.Ed', aliases: ['med', 'm ed', 'master of education'] },
  { canonical: 'LLM', aliases: ['llm', 'master of laws'] },
  { canonical: 'MSc', aliases: ['msc', 'm sc', 'master of science'] },
  { canonical: 'MA', aliases: ['ma', 'm a', 'master of arts'] },
];

function normaliseDegree(value: string): string {
  return value
    .toLowerCase()
    .replace(/[.’']/g, '')
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Resolve common degree spellings (B.E., B.Sc., M. Tech, …) to one key. */
export function canonicalDegreeName(value?: string): string | null {
  const text = normaliseDegree(String(value || ''));
  if (!text) return null;
  const match = DEGREE_ALIASES.find(({ aliases }) =>
    aliases.some((alias) => text === alias || text.startsWith(`${alias} `)),
  );
  return match?.canonical ?? null;
}

const CLASS12_SUBJECTS: { stream: string; subjects: readonly string[] }[] = [
  { stream: 'science', subjects: ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'Computer Science', 'English'] },
  { stream: 'commerce', subjects: ['Accountancy', 'Business Studies', 'Economics', 'Mathematics', 'English'] },
  { stream: 'arts', subjects: ['History', 'Political Science', 'Economics', 'Psychology', 'English'] },
  { stream: 'vocational', subjects: ['Business Studies', 'Entrepreneurship', 'Information Technology', 'English'] },
];

/** Class 12 subject examples follow the stream the student chose. */
export function class12SubjectExamples(stream?: string): string[] {
  const text = String(stream || '').toLowerCase();
  if (!text) return [];
  const match = CLASS12_SUBJECTS.find(({ stream: key }) => text.includes(key));
  return match ? [...match.subjects] : [];
}

/** Prompt for the Class 12 subjects question, with stream-aware examples. */
export function class12SubjectPrompt(stream?: string): string {
  const examples = class12SubjectExamples(stream);
  if (examples.length === 0) return 'List your main Class 12 subjects, separated by commas.';
  return `List your main Class 12 subjects, separated by commas. For example: ${examples.slice(0, 4).join(', ')}.`;
}

/** Prompt for subject-wise marks, using examples from the selected stream. */
export function class12SubjectMarksPrompt(stream?: string): string {
  const examples = class12SubjectExamples(stream);
  const sample = examples.length > 0
    ? examples.slice(0, 2).map((subject, index) => `${subject} ${88 - index * 4}`).join(', ')
    : '';
  return sample
    ? `Enter subject-wise marks if you have them, for example: ${sample}. Choose Skip for now if not available.`
    : 'Enter subject-wise marks if you have them. Choose Skip for now if not available.';
}

export function degreeFieldLevel(degree?: string): DegreeFieldLevel | null {
  const canonical = canonicalDegreeName(degree);
  if (!canonical) return null;
  if (canonical in BACHELOR_FIELDS) return 'undergraduate';
  if (canonical in MASTER_FIELDS) return 'postgraduate';
  return null;
}

/**
 * Relevant fields for the selected degree. Unknown/custom degrees return an
 * empty list so the UI can ask an open question without misleading examples.
 */
export function degreeFieldExamples(degree?: string): string[] {
  const canonical = canonicalDegreeName(degree);
  if (!canonical) return [];
  return [...(BACHELOR_FIELDS[canonical] ?? MASTER_FIELDS[canonical] ?? [])];
}

export function degreeFieldPrompt(prefix: 'bachelor' | 'master', degree?: string): string {
  const label = prefix === 'master' ? "Master's" : "Bachelor's";
  const examples = degreeFieldExamples(degree);
  if (examples.length === 0) return `What is your ${label} field of study?`;
  return `What is your ${label} field of study? For example: ${examples.slice(0, 6).join(', ')}.`;
}

export function degreeFieldHelp(degree?: string): string | undefined {
  return degreeFieldExamples(degree).length > 0 ? 'Choose the closest field, or type your own.' : undefined;
}

/**
 * The broad MeetUniversity subject category a target degree belongs to. The
 * API keeps course and specialisation as separate search parameters, so the
 * exact degree/field stays in `specialization` while this category becomes
 * `course` (and later the portal's `subject` query).
 */
const DEGREE_COURSE_CATEGORY: Record<string, CourseCategory> = {
  'B.Tech': 'Engineering',
  'B.E.': 'Engineering',
  'M.Tech': 'Engineering',
  'M.E.': 'Engineering',
  'B.Arch': 'Engineering',
  'M.Arch': 'Engineering',
  'BBA': 'Management',
  MBA: 'Management',
  'B.Com': 'Commerce',
  'M.Com': 'Commerce',
  BCA: 'Computer Science',
  MCA: 'Computer Science',
  BA: 'Arts',
  MA: 'Arts',
  BSc: 'Science',
  MSc: 'Science',
  MBBS: 'Medical',
  'B.Pharm': 'Medical',
  'M.Pharm': 'Medical',
  LLB: 'Law',
  LLM: 'Law',
  'B.Ed': 'Arts',
  'M.Ed': 'Arts',
  'B.Des': 'Arts',
};

/** Degree choices that belong to a programme level. */
export function degreeOptionsForLevel(level?: string): string[] {
  if (level === "Bachelor's") return [...BACHELOR_DEGREE_OPTIONS];
  if (level === "Master's") return [...MASTER_DEGREE_OPTIONS];
  if (level === 'MBA') return ['MBA'];
  return [];
}

/**
 * Degree behind the target programme. An explicit programme name wins; an MBA
 * level is itself a degree. A broad Bachelor's/Master's level is not enough to
 * infer B.Tech, B.Com, etc., so those return null until the student picks one.
 */
export function targetDegreeForProfile(level?: string, programmeName?: string): string | null {
  // An MBA level is always the MBA pathway, even if an older profile still
  // carries a stale programme name from another degree.
  if (level === 'MBA') return 'MBA';
  return canonicalDegreeName(programmeName);
}

export function targetCourseCategory(degree?: string): CourseCategory | null {
  const canonical = canonicalDegreeName(degree);
  return canonical ? DEGREE_COURSE_CATEGORY[canonical] ?? null : null;
}

export interface TargetFieldOption {
  label: string;
  value: string;
  course: CourseCategory;
  /** True for the legacy broad course list (no degree selected yet). */
  broad?: boolean;
}

/**
 * Course/field options for the target programme. This is the single source
 * used by the conversational flow, the questionnaire and the legacy chat:
 * - MBA → MBA specialisations
 * - B.Tech/B.Com/… → fields belonging to that degree
 * - no degree yet → the broad course categories used to narrow a pathway
 */
export function targetFieldOptions(
  level?: string,
  programmeName?: string,
): TargetFieldOption[] {
  const degree = targetDegreeForProfile(level, programmeName);
  if (degree) {
    const course = targetCourseCategory(degree);
    if (course) {
      return degreeFieldExamples(degree).map((value) => ({
        label: value,
        value,
        course,
      }));
    }
  }
  return COURSES.map((course) => ({
    label: course,
    value: course,
    course,
    broad: true,
  }));
}

export function targetFieldQuestion(level?: string, programmeName?: string): string {
  const degree = targetDegreeForProfile(level, programmeName);
  if (degree === 'MBA') return 'Which MBA specialisation are you most interested in?';
  if (degree) return `Which ${degree} field or specialisation are you most interested in?`;
  return 'Which course or field are you most interested in?';
}

export function targetFieldHelper(level?: string, programmeName?: string): string {
  const degree = targetDegreeForProfile(level, programmeName);
  if (degree) {
    return `These options follow ${degree}. Choose one, or type your own field.`;
  }
  return 'This narrows the live programmes we fetch from MeetUniversity.';
}

export function targetFieldPlaceholder(level?: string, programmeName?: string): string {
  const degree = targetDegreeForProfile(level, programmeName);
  if (degree === 'MBA') return 'For example, Finance or Business Analytics';
  if (degree) return `For example, ${degreeFieldExamples(degree).slice(0, 2).join(' or ') || 'your field'}`;
  return 'Type a course or field';
}

/**
 * Remove legacy answers that contradict the selected target degree. The old
 * generic course list could leave MBA + Engineering or B.Tech + Management in
 * storage; dropping those values here means the summary, API query and the
 * next question all see one coherent pathway instead of merely hiding it.
 */
export function sanitiseAcademicTarget(profile: StudentProfile): StudentProfile {
  const degree = targetDegreeForProfile(profile.level, profile.programmeName);
  if (!degree) return profile;
  const expectedCourse = targetCourseCategory(degree);
  const specialization = String(profile.specialization || '').trim();
  // "Computer Science" is both a broad course category and a valid B.Tech /
  // BCA / M.Tech field. A curated field for the selected degree must survive a
  // refresh even when its label also appears in the legacy broad course list;
  // otherwise loading a completed plan reopens the course and field questions.
  const isCuratedField = Boolean(specialization) && targetFieldOptions(profile.level, profile.programmeName)
    .some((option) => option.value.toLowerCase() === specialization.toLowerCase());
  if (expectedCourse && profile.course && profile.course !== expectedCourse) {
    if (isCuratedField) {
      return { ...profile, course: expectedCourse };
    }
    return {
      ...profile,
      course: '',
      specialization: '',
      specializationSkipped: false,
    };
  }
  if (specialization && !isCuratedField
    && (specialization === profile.course || (COURSES as readonly string[]).includes(specialization))) {
    return {
      ...profile,
      specialization: '',
      specializationSkipped: false,
    };
  }
  // A saved specialisation without its broad subject would reach the portal
  // with an empty `subject` search parameter. Restore the degree's existing
  // category instead of inventing a new API field.
  if (expectedCourse && specialization && !profile.course) {
    return { ...profile, course: expectedCourse };
  }
  return profile;
}

function inferCourseCategory(value: string): CourseCategory | null {
  const text = value.toLowerCase();
  if (/engineer|mechanical|civil|electrical|electronics|aerospace|chemical|robotic|vlsi/.test(text)) return 'Engineering';
  if (/computer|software|data science|artificial intelligence|\bai\b|machine learning|cyber|information technology|\bit\b/.test(text)) return 'Computer Science';
  if (/management|business|finance|marketing|human resource|operations|entrepreneur|supply chain|healthcare management/.test(text)) return 'Management';
  if (/medical|medicine|health|pharm|mbbs|surgery|nursing|physio|clinical|biomedical/.test(text)) return 'Medical';
  if (/law|legal|llb|llm|corporate|constitutional|criminal/.test(text)) return 'Law';
  if (/commerce|accounting|tax|bank|audit|economics/.test(text)) return 'Commerce';
  if (/physics|chemistry|biology|science|mathematics|maths|statistics|environment/.test(text)) return 'Science';
  if (/arts|english|history|psychology|sociology|geography|philosophy|political|design|education/.test(text)) return 'Arts';
  return null;
}

/**
 * Map a field option (or a custom answer) to the two values the rest of the
 * app expects: the broad API `course` and the specific `specialization`.
 */
export function targetFieldSelection(
  level?: string,
  programmeName?: string,
  rawValue?: string,
  fallbackCourse?: string,
): { course: CourseCategory; specialization: string } | null {
  const value = String(rawValue || '').trim();
  if (!value) return null;
  const degree = targetDegreeForProfile(level, programmeName);
  const option = targetFieldOptions(level, programmeName).find(
    (item) => item.value.toLowerCase() === value.toLowerCase(),
  );
  if (option) {
    return { course: option.course, specialization: option.value };
  }
  // A broad course answer remains valid for legacy profiles that have no
  // target degree yet; its specialisation is collected by the next question.
  if (!degree && (COURSES as string[]).includes(value)) {
    return { course: value as CourseCategory, specialization: '' };
  }
  const course = degree
    ? targetCourseCategory(degree)
    : (fallbackCourse && (COURSES as string[]).includes(fallbackCourse)
      ? fallbackCourse as CourseCategory
      : inferCourseCategory(value) ?? 'Other');
  return { course: course ?? 'Other', specialization: value };
}

const COURSE_SPECIALISATIONS: Record<string, readonly string[]> = {
  Engineering: [
    'Mechanical Engineering',
    'Civil Engineering',
    'Electrical Engineering',
    'Electronics & Communication',
    'Aerospace Engineering',
    'Chemical Engineering',
    'Robotics',
    'Structural Engineering',
  ],
  'Computer Science': [
    'Artificial Intelligence',
    'Machine Learning',
    'Data Science',
    'Cybersecurity',
    'Software Engineering',
    'Cloud Computing',
    'Human-Computer Interaction',
  ],
  Management: [...MBA_SPECIALIZATIONS],
  Commerce: ['Accounting', 'Finance', 'Taxation', 'Banking', 'Business Analytics'],
  Arts: ['Economics', 'English', 'Political Science', 'History', 'Psychology', 'Sociology'],
  Science: ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'Statistics', 'Environmental Science'],
  Medical: ['Public Health', 'Clinical Research', 'Biomedical Sciences', 'Health Informatics', 'Healthcare Management'],
  Law: ['Corporate Law', 'International Law', 'Constitutional Law', 'Criminal Law', 'Intellectual Property Law'],
};

/**
 * Target-programme specialisations, derived from the selected level and course.
 * An unknown course intentionally returns no examples rather than a generic
 * list that could imply an unrelated field.
 */
export function targetSpecialisationExamples(level?: string, course?: string): string[] {
  if (level === 'MBA' || course === 'Management') return [...MBA_SPECIALIZATIONS];
  const examples = COURSE_SPECIALISATIONS[String(course || '')] ?? [];
  return [...examples];
}

export function targetSpecialisationQuestion(level?: string, course?: string): string {
  if (level === 'MBA') return 'Which MBA specialisation interests you?';
  if (course === 'Management') return 'Which management specialisation interests you?';
  const examples = targetSpecialisationExamples(level, course);
  const base = 'Is there a specialisation, subject or programme name you have in mind?';
  return examples.length === 0 ? base : `${base} For example: ${examples.slice(0, 6).join(', ')}.`;
}

export function targetSpecialisationPlaceholder(level?: string, course?: string): string {
  const examples = targetSpecialisationExamples(level, course);
  if (examples.length === 0) return 'Type your specialisation';
  return `For example, ${examples.slice(0, 3).join(', ')}`;
}

/** Entrance tests that make sense for the selected destination and course. */
export function undergraduateEntranceOptions(destination?: string, course?: string): string[] {
  const india = destination === 'India' || destination === 'Both' || !destination;
  const abroad = destination === 'Abroad' || destination === 'Both' || !destination;
  const options: string[] = [];
  if (abroad) {
    options.push('SAT', 'ACT');
    if (course === 'Medical') options.push('UCAT', 'MCAT');
    if (course === 'Law') options.push('LNAT');
  }
  if (india) {
    if (course === 'Medical') options.push('NEET');
    else if (course === 'Law') options.push('CLAT', 'AILET');
    else if (course === 'Management') options.push('CUET', 'IPMAT');
    else if (course === 'Engineering' || course === 'Computer Science') options.push('JEE Main', 'JEE Advanced');
    else options.push('CUET');
  }
  options.push('Other entrance exam', 'Not taken yet', 'Not applicable');
  return [...new Set(options)];
}

/** Whether an entrance-exam selection has a score worth asking for. */
export function entranceScoreApplicable(value?: string): boolean {
  const text = String(value || '').trim();
  return Boolean(text) && !/not taken yet|not applicable/i.test(text);
}

/** Graduate entrance tests, based on the target level, course and destination. */
export function graduateEntranceOptions(
  level?: string,
  course?: string,
  destination?: string,
  requiresGmatGre?: boolean | null,
): string[] {
  const india = destination === 'India' || destination === 'Both';
  const management = level === 'MBA' || course === 'Management';
  const options: string[] = [];
  if (management) {
    options.push('CAT taken', 'GMAT taken', 'GRE taken');
  } else if (india && ['Engineering', 'Computer Science', 'Science'].includes(String(course || ''))) {
    options.push('GATE taken', 'CUET-PG taken', 'GRE taken');
  } else if (india && course === 'Medical') {
    options.push('NEET-PG taken', 'GRE taken');
  } else if (india && course === 'Law') {
    options.push('CLAT-PG taken', 'GRE taken');
  } else if (india) {
    options.push('CUET-PG taken', 'GRE taken');
  } else if (course === 'Medical') {
    options.push('MCAT taken', 'GRE taken');
  } else if (course === 'Law') {
    options.push('LSAT taken', 'GRE taken');
  } else {
    options.push('GRE taken', 'GMAT taken');
  }
  options.push('Planning to take', 'Not taken yet', 'Not required by my target programme');
  if (requiresGmatGre === true) return options.filter((option) => !/not required/i.test(option));
  return [...new Set(options)];
}

/** Whether a graduate entrance-test selection has a score worth asking for. */
export function graduateEntranceScoreApplicable(value?: string): boolean {
  const text = String(value || '').trim();
  return /\btaken\b|planning to take/i.test(text) && !/not taken yet|not required/i.test(text);
}
