// ============================================================================
// ASK JUNO — conditional onboarding engine
// ============================================================================
// Question plans depend on the selected education level (and any programme
// requirements obtained from API rows). Answers live in profile.onboardingAnswers
// and are mirrored into the academic/profile-fit fields used by results.
//
// The engine never invents facts about universities, countries, fees or rules.
// Programme requirements default to "unknown" and become known only when an API
// row actually returns a requirement field.
// ============================================================================

import type {
  AcademicDetails,
  CountryFitCourseExample,
  OnboardingAnswers,
  ProgrammeLevel,
  StudentProfile,
} from '../types.ts';

export type OnboardingTrack = 'bachelor' | 'master' | 'mba' | 'diploma' | 'phd' | 'generic';

export type OnboardingStep = 'qualification' | 'profile-fit-work' | 'profile-fit-english';

export interface OnboardingOption {
  label: string;
  value: string;
  hint?: string;
}

export interface OnboardingInputDef {
  type: 'text' | 'number';
  placeholder: string;
  label?: string;
  submitLabel: string;
}

export interface OnboardingQuestion {
  id: string;
  label: string;
  step: OnboardingStep;
  type: 'single' | 'multi' | 'text' | 'number';
  prompt: string;
  options?: OnboardingOption[];
  input?: OnboardingInputDef;
  allowCustom?: boolean;
  optional?: boolean;
  help?: string;
  /** Used only for validation hints. */
  format?: 'year' | 'score' | 'text';
}

export interface ProgrammeRequirements {
  source: string;
  requiresGmatGre: boolean | null;
  requiresWorkExperience: boolean | null;
  requiresWorkExperienceForMaster: boolean | null;
  requiresEntranceExam: boolean | null;
  requiresEnglishTest: boolean | null;
}

export const UNKNOWN_REQUIREMENTS: ProgrammeRequirements = {
  source: 'No published programme requirements returned by the API.',
  requiresGmatGre: null,
  requiresWorkExperience: null,
  requiresWorkExperienceForMaster: null,
  requiresEntranceExam: null,
  requiresEnglishTest: null,
};

const SKIP = 'Skip for now';

function opts(...values: string[]): OnboardingOption[] {
  return values.map((value) => ({ label: value, value }));
}

function textQuestion(
  id: string,
  label: string,
  step: OnboardingStep,
  prompt: string,
  extra: Partial<OnboardingQuestion> = {},
): OnboardingQuestion {
  return {
    id,
    label,
    step,
    type: 'text',
    prompt,
    format: 'text',
    input: { type: 'text', placeholder: extra.format === 'score' ? 'e.g. 82% or 7.8 CGPA' : 'Type your answer', submitLabel: 'Continue' },
    ...extra,
  };
}

function scoreQuestion(id: string, label: string, step: OnboardingStep, prompt: string, extra: Partial<OnboardingQuestion> = {}): OnboardingQuestion {
  return {
    ...textQuestion(id, label, step, prompt, { format: 'score', ...extra }),
  };
}

function yearQuestion(id: string, label: string, step: OnboardingStep, prompt: string, extra: Partial<OnboardingQuestion> = {}): OnboardingQuestion {
  return {
    ...textQuestion(id, label, step, prompt, {
      format: 'year',
      input: { type: 'text', placeholder: 'e.g. 2025', submitLabel: 'Continue' },
      ...extra,
    }),
  };
}

function optionalTextQuestion(id: string, label: string, step: OnboardingStep, prompt: string, extra: Partial<OnboardingQuestion> = {}): OnboardingQuestion {
  return {
    ...textQuestion(id, label, step, prompt, {
      optional: true,
      options: opts(SKIP),
      ...extra,
    }),
  };
}

function singleQuestion(
  id: string,
  label: string,
  step: OnboardingStep,
  prompt: string,
  options: string[],
  extra: Partial<OnboardingQuestion> = {},
): OnboardingQuestion {
  return {
    id,
    label,
    step,
    type: 'single',
    prompt,
    options: opts(...options),
    ...extra,
  };
}

const ENGLISH_STEP: OnboardingStep = 'profile-fit-english';

export function onboardingTrack(profile: StudentProfile): OnboardingTrack {
  const level = String(profile.level || '').trim();
  if (level === "Bachelor's") return 'bachelor';
  if (level === 'MBA') return 'mba';
  if (level === "Master's" || level === 'PG Diploma') return level === 'PG Diploma' ? 'diploma' : 'master';
  if (level === 'Diploma') return 'diploma';
  if (level === 'PhD') return 'phd';
  if (level === 'Other' || !level) {
    const name = String(profile.programmeName || '').toLowerCase();
    if (/\bmba\b|business administration/.test(name)) return 'mba';
    if (/\bph\.?d\b|doctor/.test(name)) return 'phd';
    if (/\bmaster|\bmsc\b|\bma\b|m\.tech/.test(name)) return 'master';
    if (/\bbachelor|\bbsc\b|\bba\b|b\.tech/.test(name)) return 'bachelor';
    if (/diploma|certificate/.test(name)) return 'diploma';
    return 'generic';
  }
  return 'generic';
}

/**
 * Profiles saved by the previous adaptive flow already have an academic
 * qualification. They keep the old route so no already-collected answer is
 * asked again. New profiles (and profiles with engine answers) use the engine.
 */
export function usesConditionalOnboarding(profile: StudentProfile): boolean {
  if (profile.onboardingAnswers !== undefined) return true;
  const legacyQualification = String(profile.academicQualification || '').trim();
  return !legacyQualification && !profile.qualificationSkipped;
}

export function isLegacyOnboardingProfile(profile: StudentProfile): boolean {
  return !usesConditionalOnboarding(profile);
}

/**
 * Derive requirement flags from API programme rows. Absent fields stay null;
 * nothing is assumed from the selected level alone.
 */
export function extractProgrammeRequirements(
  rows: Array<Partial<CountryFitCourseExample>> | null | undefined,
  source = 'MeetUniversity',
): ProgrammeRequirements {
  const list = Array.isArray(rows) ? rows.filter(Boolean) : [];
  if (list.length === 0) return { ...UNKNOWN_REQUIREMENTS, source };

  const result: ProgrammeRequirements = { ...UNKNOWN_REQUIREMENTS, source: `${source} programme rows` };
  const flags = { gmat: [] as boolean[], work: [] as boolean[], masterWork: [] as boolean[], entrance: [] as boolean[], english: [] as boolean[] };

  for (const row of list) {
    const admission = String(row.admissionRequirements || '').toLowerCase();
    const work = String(row.workExperienceRequirement || '').toLowerCase();
    const entrance = String(row.entranceExams || row.admissionRequirements || '').toLowerCase();
    const english = String(row.ielts || '').trim();

    if (work) {
      const required = /required|minimum|must have|[1-9]\s*(\+|-)?\s*year/.test(work) && !/\bnot required\b|\bno\s+work\b/.test(work);
      flags.work.push(required);
      flags.masterWork.push(required);
    }
    if (admission) {
      if (/gmat/.test(admission)) flags.gmat.push(!/\bnot required\b|\bwaived\b/.test(admission));
      if (/gre\b/.test(admission) && !/gmat/.test(admission)) flags.gmat.push(!/\bnot required\b|\bwaived\b/.test(admission));
      if (/entrance|sat\b|act\b|exam/.test(admission) && !/gmat|gre\b/.test(admission)) {
        flags.entrance.push(!/\bnot required\b|\bwaived\b/.test(admission));
      }
    }
    if (entrance && /sat\b|act\b|entrance exam|gmat|gre\b/.test(entrance)) {
      flags.entrance.push(!/\bnot required\b|\bwaived\b/.test(entrance));
    }
    if (english) {
      flags.english.push(true);
    }
  }

  const any = (values: boolean[]) => (values.length ? values.some(Boolean) : null);
  const all = (values: boolean[]) => (values.length ? values.every(Boolean) : null);
  result.requiresGmatGre = flags.gmat.length ? any(flags.gmat) : null;
  result.requiresWorkExperience = flags.work.length ? any(flags.work) : null;
  result.requiresWorkExperienceForMaster = flags.masterWork.length ? any(flags.masterWork) : null;
  result.requiresEntranceExam = flags.entrance.length ? any(flags.entrance) : null;
  result.requiresEnglishTest = flags.english.length ? all(flags.english) : null;
  return result;
}

function buildEnglishQuestions(): OnboardingQuestion[] {
  const questions: OnboardingQuestion[] = [
    singleQuestion(
      'englishTest',
      'English proficiency test',
      ENGLISH_STEP,
      'Which English proficiency test have you taken, or are you planning to take?',
      ['IELTS', 'TOEFL', 'PTE', 'Duolingo English Test', 'Not taken yet'],
      {
        allowCustom: true,
        help: 'Only universities that publish an English requirement can be checked against this answer.',
      },
    ),
  ];
  return questions;
}

function englishFollowUps(answers: OnboardingAnswers): OnboardingQuestion[] {
  const test = answers.englishTest || '';
  if (!test) return [];
  if (test === 'Not taken yet') {
    return [
      singleQuestion(
        'englishPlan',
        'English test plan',
        ENGLISH_STEP,
        'What is your plan for an English test?',
        ['Planning to take', 'Not taking a test', 'Need help improving my English'],
      ),
    ];
  }
  return [
    optionalTextQuestion(
      'englishScore',
      'English test score',
      ENGLISH_STEP,
      `What is your ${test} score? Enter the score you received, or choose ${SKIP} if the result is awaited.`,
      {
        format: 'score',
        input: { type: 'text', placeholder: test === 'IELTS' ? 'e.g. 7.0' : 'Enter your score', submitLabel: 'Continue' },
      },
    ),
  ];
}

function buildDegreeBlock(prefix: 'bachelor' | 'master', requirements: ProgrammeRequirements, includeGreGmat = false): OnboardingQuestion[] {
  const isMaster = prefix === 'master';
  const degreeLabel = isMaster ? "Master's degree" : "Bachelor's degree";
  const statusId = `${prefix}Status`;
  const yearId = `${prefix}Year`;
  const percentageId = `${prefix}Percentage`;
  const step: OnboardingStep = 'qualification';
  const list: OnboardingQuestion[] = [
    singleQuestion(
      `${prefix}Degree`,
      degreeLabel,
      step,
      isMaster
        ? "Which Master's degree are you pursuing or have you completed?"
        : "Which Bachelor's degree are you pursuing or have you completed?",
      isMaster
        ? ['M.Tech', 'MSc', 'MA', 'MBA', 'M.Com', 'MCA', 'Other']
        : ['B.Tech', 'BBA', 'B.Com', 'BA', 'BSc', 'BCA', 'Other'],
      { allowCustom: true },
    ),
    textQuestion(
      `${prefix}Field`,
      isMaster ? "Master's field of study" : "Bachelor's field of study",
      step,
      isMaster
        ? "What is your Master's field of study?"
        : "What is your Bachelor's field of study? For example: Computer Science, Commerce, Economics.",
      { format: 'text' },
    ),
    textQuestion(
      `${prefix}University`,
      isMaster ? "Master's university" : "Bachelor's university",
      step,
      isMaster
        ? "Which university or college awarded, or will award, your Master's degree?"
        : "Which university or college awarded, or will award, your Bachelor's degree?",
      { format: 'text' },
    ),
    singleQuestion(
      statusId,
      `${degreeLabel} status`,
      step,
      isMaster ? "Have you completed your Master's degree?" : "Have you completed your Bachelor's degree?",
      ['Completed', 'Pursuing'],
    ),
    yearQuestion(
      yearId,
      `${degreeLabel} year`,
      step,
      isMaster
        ? "Which year did you complete, or do you expect to complete, your Master's degree?"
        : "Which year did you complete, or do you expect to complete, your Bachelor's degree?",
    ),
    scoreQuestion(
      percentageId,
      `${degreeLabel} academic performance`,
      step,
      isMaster
        ? "What was your Master's academic performance? Enter a percentage or CGPA."
        : "What was your Bachelor's academic performance? Enter a percentage or CGPA.",
    ),
  ];

  // Entrance test status is asked for MBA and for Master's unless the API says
  // no programme needs it.
  if (!includeGreGmat) return list;
  if (requirements.requiresGmatGre === false) return list;
  list.push(
    singleQuestion(
      'greGmatStatus',
      'GRE / GMAT status',
      step,
      requirements.requiresGmatGre === true
        ? "At least one returned programme lists GRE/GMAT. What is your GRE/GMAT status?"
        : 'What is your GRE/GMAT status? Some programmes require it and many do not.',
      requirements.requiresGmatGre === true
        ? ['GRE taken', 'GMAT taken', 'Planning to take']
        : ['Not required by my target programme', 'Not taken yet', 'GRE taken', 'GMAT taken', 'Planning to take'],
    ),
  );
  return list;
}

function greGmatFollowUps(answers: OnboardingAnswers): OnboardingQuestion[] {
  const status = answers.greGmatStatus || '';
  if (!/GRE taken|GMAT taken|Planning to take/.test(status)) return [];
  return [
    optionalTextQuestion(
      'greGmatScore',
      'GRE / GMAT score',
      'qualification',
      'Enter your GRE/GMAT score if you received it, or choose Skip for now if you are still waiting for the result.',
      { format: 'score' },
    ),
  ];
}

export function getActiveQuestions(
  profile: StudentProfile,
  requirements: ProgrammeRequirements = UNKNOWN_REQUIREMENTS,
): OnboardingQuestion[] {
  if (!usesConditionalOnboarding(profile)) return [];
  const answers: OnboardingAnswers = profile.onboardingAnswers || {};
  const track = onboardingTrack(profile);
  const qualification: OnboardingQuestion[] = [];
  const work: OnboardingQuestion[] = [];

  if (track === 'bachelor') {
    qualification.push(
      singleQuestion(
        'currentQualification',
        'Current qualification',
        'qualification',
        'What is your current qualification?',
        ['Class 12', 'Diploma', "Bachelor's (pursuing)"],
        {
          allowCustom: true,
          help: 'This decides which academic questions you see next.',
        },
      ),
    );
    const current = answers.currentQualification || '';
    if (current === 'Diploma') {
      qualification.push(
        textQuestion('diplomaInstitution', 'Diploma institution', 'qualification', 'Which institution or board awarded your diploma?'),
        yearQuestion('diplomaYear', 'Diploma year', 'qualification', 'Which year did you complete, or do you expect to complete, your diploma?'),
        textQuestion('diplomaSpecialisation', 'Diploma subject', 'qualification', 'What is your diploma in?'),
        scoreQuestion('diplomaPercentage', 'Diploma academic performance', 'qualification', 'What was your diploma academic performance? Enter a percentage or CGPA.'),
        optionalTextQuestion('relevantSubjects', 'Relevant subjects', 'qualification', 'Which subjects have you studied that relate to your intended Bachelor\'s programme? Choose Skip for now if not sure.'),
      );
    } else if (current === "Bachelor's (pursuing)") {
      qualification.push(...buildDegreeBlock('bachelor', requirements, false));
    } else if (current) {
      qualification.push(
        singleQuestion(
          'class10Board',
          'Class 10 board',
          'qualification',
          'Which board did you study under in Class 10?',
          ['CBSE', 'ICSE / ISC', 'State Board', 'IB', 'IGCSE', 'Other', 'Skip for now'],
          { optional: true },
        ),
      );
      qualification.push(
        optionalTextQuestion('class10Percentage', 'Class 10 academic performance', 'qualification', 'What was your Class 10 percentage or CGPA? Choose Skip for now if not available.', { format: 'score' }),
        singleQuestion(
          'class12Board',
          'Class 12 board',
          'qualification',
          'Which board did you study under in Class 12?',
          ['CBSE', 'ICSE / ISC', 'State Board', 'IB', 'IGCSE', 'Other'],
          { allowCustom: true },
        ),
        yearQuestion('class12Year', 'Class 12 year', 'qualification', 'Which year did you complete, or do you expect to complete, Class 12?'),
        singleQuestion(
          'class12Stream',
          'Class 12 stream',
          'qualification',
          'Which stream did you study in Class 12?',
          ['Science', 'Commerce', 'Arts / Humanities', 'Vocational'],
          { allowCustom: true },
        ),
        scoreQuestion('class12Percentage', 'Class 12 academic performance', 'qualification', 'What was your Class 12 academic performance? Enter a percentage or CGPA.'),
        textQuestion('class12Subjects', 'Class 12 subjects', 'qualification', 'List your main Class 12 subjects, separated by commas. For example: Physics, Chemistry, Mathematics, English.'),
        optionalTextQuestion('class12SubjectMarks', 'Class 12 subject-wise marks', 'qualification', 'Enter subject-wise marks if you have them, for example: Maths 88, Physics 84. Choose Skip for now if not available.', { format: 'score' }),
      );
    }
    if (current) {
      qualification.push(
        singleQuestion(
          'entranceExam',
          'Entrance examination',
          'qualification',
          'Which entrance examination have you taken, or plan to take, for undergraduate admission?',
          ['SAT', 'ACT', 'Other entrance exam', 'Not taken yet', 'Not applicable'],
        ),
      );
      if (answers.entranceExam === 'Other entrance exam') {
        qualification.push(textQuestion('entranceExamName', 'Entrance exam name', 'qualification', 'What is the name of the entrance examination?'));
      }
      if (['SAT', 'ACT', 'Other entrance exam'].includes(answers.entranceExam || '')) {
        qualification.push(
          optionalTextQuestion('entranceExamScore', 'Entrance exam score', 'qualification', 'Enter your entrance exam score if you received it, or choose Skip for now if the result is awaited.', { format: 'score' }),
        );
      }
    }
  }

  if (track === 'master') {
    qualification.push(...buildDegreeBlock('bachelor', requirements, true), ...greGmatFollowUps(answers));
    qualification.push(
      optionalTextQuestion(
        'relevantSubjects',
        'Relevant subjects',
        'qualification',
        "Which Bachelor's subjects are most relevant to your intended Master's programme? Choose Skip for now if not sure.",
      ),
    );
    qualification.push({
      id: 'projectsInternshipsResearch',
      label: 'Projects, internships or research',
      step: 'qualification',
      type: 'single',
      prompt: 'Which of these have you completed? Choose the main one, or choose Skip for now.',
      options: opts('Internship(s)', 'Academic project(s)', 'Research experience', 'More than one of these', 'None yet', SKIP),
      optional: true,
    });
    const projects = answers.projectsInternshipsResearch || '';
    if (projects && projects !== SKIP && projects !== 'None yet') {
      qualification.push(
        optionalTextQuestion('experienceDetails', 'Projects / internship details', 'qualification', 'Briefly describe your most relevant project, internship or research work. Choose Skip for now if you prefer not to add detail.'),
      );
    }
    if (requirements.requiresWorkExperienceForMaster !== false) {
      const required = requirements.requiresWorkExperienceForMaster === true || requirements.requiresWorkExperience === true;
      qualification.push(
        singleQuestion(
          'masterWorkExperience',
          'Professional experience (optional)',
          'qualification',
          required
            ? 'A returned programme lists work experience as required. How much professional experience do you have?'
            : 'How much professional experience do you have? This is optional for most Master\'s programmes.',
          required
            ? ['No experience / Fresher', 'Less than 1 year', '1–2 years', '2–5 years', '5+ years']
            : ['No experience / Fresher', 'Less than 1 year', '1–2 years', '2–5 years', '5+ years', SKIP],
          { optional: !required },
        ),
      );
    }
  }

  if (track === 'mba') {
    qualification.push(...buildDegreeBlock('bachelor', requirements, true), ...greGmatFollowUps(answers));
    work.push(
      singleQuestion(
        'mbaWorkExperience',
        'Total professional experience',
        'profile-fit-work',
        'How much total professional work experience do you have? Freshers are welcome to apply to programmes that accept them.',
        ['No experience / Fresher', 'Less than 1 year', '1–2 years', '2–5 years', '5+ years'],
      ),
    );
    const exp = answers.mbaWorkExperience || '';
    if (exp && exp !== 'No experience / Fresher') {
      work.push(
        textQuestion('mbaCurrentRole', 'Current or previous job role', 'profile-fit-work', 'What is your current or most recent job role?'),
        singleQuestion('mbaLeadership', 'Leadership or managerial experience', 'profile-fit-work', 'Do you have leadership or managerial experience?', ['Yes', 'No']),
      );
      if (answers.mbaLeadership === 'Yes') {
        work.push(
          optionalTextQuestion('mbaLeadershipDetails', 'Leadership details', 'profile-fit-work', 'Briefly describe your leadership or managerial experience. Choose Skip for now if you prefer not to add detail.'),
        );
      }
    }
  }

  if (track === 'phd') {
    qualification.push(
      singleQuestion(
        'masterDegree',
        "Master's degree",
        'qualification',
        "Which Master's degree have you completed, or are you pursuing?",
        ['M.Tech', 'MSc', 'MA', 'MBA', 'M.Com', 'MCA', 'Other'],
        { allowCustom: true, help: "Most doctoral programmes expect a Master's qualification; check each programme." },
      ),
      textQuestion('masterField', "Master's field of study", 'qualification', "What is your Master's field of study?"),
      textQuestion('masterUniversity', "Master's university", 'qualification', "Which university awarded, or will award, your Master's degree?"),
      singleQuestion('masterStatus', "Master's degree status", 'qualification', "Have you completed your Master's degree?", ['Completed', 'Pursuing']),
      yearQuestion('masterYear', "Master's degree year", 'qualification', "Which year did you complete, or do you expect to complete, your Master's degree?"),
      scoreQuestion('masterPercentage', "Master's academic performance", 'qualification', "What was your Master's academic performance? Enter a percentage or CGPA."),
      textQuestion('researchInterests', 'Research interests', 'qualification', 'What are your main research interests?'),
      singleQuestion('researchExperience', 'Research experience', 'qualification', 'How much research experience do you have?', ['None yet', 'Less than 1 year', '1–2 years', '2–5 years', '5+ years']),
      optionalTextQuestion('researchProjects', 'Research projects', 'qualification', 'Describe your research projects, or choose Skip for now if you have none.'),
      optionalTextQuestion('publications', 'Publications', 'qualification', 'List your publications with links or DOIs, or choose Skip for now if you have none.'),
      textQuestion('proposedResearchArea', 'Proposed research area', 'qualification', 'What research area or topic do you propose to study?'),
      optionalTextQuestion('supervisorPreferences', 'Supervisor preferences', 'qualification', 'Do you have a preferred supervisor or research group? Choose Skip for now if not sure.'),
    );
  }

  if (track === 'diploma') {
    qualification.push(
      singleQuestion(
        'highestQualification',
        'Highest qualification',
        'qualification',
        'What is your highest completed qualification?',
        ['Class 10', 'Class 12', 'Diploma', "Bachelor's", 'Other'],
        { allowCustom: true },
      ),
      textQuestion('qualificationBoardInstitution', 'Institution or board', 'qualification', 'Which institution or board awarded your highest qualification?'),
      yearQuestion('qualificationYear', 'Qualification year', 'qualification', 'Which year did you complete your highest qualification?'),
      scoreQuestion('qualificationPercentage', 'Academic performance', 'qualification', 'What was your academic performance in your highest qualification? Enter a percentage or CGPA.'),
      optionalTextQuestion('relevantSubjects', 'Relevant subjects', 'qualification', 'Which subjects have you studied that relate to your intended programme? Choose Skip for now if not sure.'),
    );
  }

  if (track === 'generic') {
    qualification.push(
      textQuestion('currentQualificationOther', 'Current qualification', 'qualification', 'What is your current or highest qualification?'),
      scoreQuestion('qualificationPercentage', 'Academic performance', 'qualification', 'What was your academic performance in your highest qualification? Enter a percentage or CGPA.'),
      optionalTextQuestion('relevantSubjects', 'Relevant subjects', 'qualification', 'Which subjects relate to your intended programme? Choose Skip for now if not sure.'),
    );
  }

  const english = [...buildEnglishQuestions(), ...englishFollowUps(answers)];
  // Follow-up questions depend on answers, so filter/insert in plan order.
  return [...qualification, ...work, ...english];
}

export function getStepQuestions(
  profile: StudentProfile,
  requirements: ProgrammeRequirements = UNKNOWN_REQUIREMENTS,
  step?: OnboardingStep,
): OnboardingQuestion[] {
  const all = getActiveQuestions(profile, requirements);
  return step ? all.filter((question) => question.step === step) : all;
}

export function isAnsweredValue(value: string | undefined | null): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isQuestionAnswered(question: OnboardingQuestion, profile: StudentProfile): boolean {
  const raw = profile.onboardingAnswers?.[question.id];
  return isAnsweredValue(raw);
}

export function getNextOnboardingQuestion(
  profile: StudentProfile,
  requirements: ProgrammeRequirements = UNKNOWN_REQUIREMENTS,
  step?: OnboardingStep,
): OnboardingQuestion | null {
  const questions = getStepQuestions(profile, requirements, step);
  return questions.find((question) => !isQuestionAnswered(question, profile)) || null;
}

export function getOnboardingProgress(
  profile: StudentProfile,
  requirements: ProgrammeRequirements = UNKNOWN_REQUIREMENTS,
): { total: number; answered: number; percent: number; complete: boolean; unanswered: OnboardingQuestion[] } {
  const questions = getActiveQuestions(profile, requirements);
  const unanswered = questions.filter((question) => !isQuestionAnswered(question, profile));
  const total = questions.length;
  const answered = total - unanswered.length;
  return {
    total,
    answered,
    percent: total > 0 ? Math.round((answered / total) * 100) : 0,
    complete: total > 0 ? unanswered.length === 0 : true,
    unanswered,
  };
}

export function getAnsweredOnboardingQuestions(
  profile: StudentProfile,
  requirements: ProgrammeRequirements = UNKNOWN_REQUIREMENTS,
): OnboardingQuestion[] {
  return getActiveQuestions(profile, requirements).filter((question) => isQuestionAnswered(question, profile));
}

export function isStepApplicable(
  profile: StudentProfile,
  requirements: ProgrammeRequirements,
  step: OnboardingStep,
): boolean {
  return getStepQuestions(profile, requirements, step).length > 0;
}

export function parseAcademicScorePercent(raw: string): number | null {
  const text = String(raw || '').toLowerCase().replace(/,/g, '');
  if (!text.trim()) return null;
  const match = text.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 0) return null;
  if (value > 10) return Math.min(100, Math.round(value));
  if (value <= 10) {
    // CGPA is on a 10-point scale in most cases; shown as an estimate only.
    if (text.includes('%')) return Math.min(100, Math.round(value));
    return Math.min(100, Math.round(value * 9.5));
  }
  return null;
}

function normaliseText(raw: unknown): string {
  if (Array.isArray(raw)) return raw.map((value) => String(value ?? '').trim()).filter(Boolean).join(', ');
  return typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
}

export function validateOnboardingAnswer(
  question: OnboardingQuestion,
  raw: unknown,
): { ok: true; value: string } | { ok: false; error: string } {
  const value = normaliseText(raw);
  if (!value) {
    if (question.optional) return { ok: true, value: SKIP };
    return { ok: false, error: 'Please answer this question to continue.' };
  }
  if (value.length > 500) return { ok: false, error: 'Please keep your answer shorter.' };

  if (question.optional && (value === SKIP || /^skip$/i.test(value))) {
    return { ok: true, value: SKIP };
  }

  if (question.type === 'single') {
    const match = question.options?.find((option) => option.value.toLowerCase() === value.toLowerCase() || option.label.toLowerCase() === value.toLowerCase());
    if (match) return { ok: true, value: match.value };
    if (question.allowCustom && value.length <= 100) return { ok: true, value };
    return { ok: false, error: 'Choose one of the options shown, or type a valid answer.' };
  }

  if (question.type === 'multi') {
    const tokens = value.split(',').map((part) => part.trim()).filter(Boolean);
    if (tokens.length === 0) {
      if (question.optional) return { ok: true, value: SKIP };
      return { ok: false, error: 'Choose at least one option.' };
    }
    const canonical: string[] = [];
    for (const token of tokens) {
      const match = question.options?.find((option) => option.value.toLowerCase() === token.toLowerCase() || option.label.toLowerCase() === token.toLowerCase());
      if (!match) return { ok: false, error: 'Choose only the options shown.' };
      if (match.value === SKIP) return { ok: true, value: SKIP };
      if (!canonical.includes(match.value)) canonical.push(match.value);
    }
    if (canonical.includes('None yet') && canonical.length > 1) {
      return { ok: false, error: 'Choose either "None yet" or your experience items.' };
    }
    return { ok: true, value: canonical.join(', ') };
  }

  if (question.format === 'year') {
    const year = Number(value);
    if (!/^\d{4}$/.test(value) || year < 1950 || year > 2100) {
      return { ok: false, error: 'Enter a four-digit year, for example 2025.' };
    }
    return { ok: true, value };
  }

  if (question.format === 'score') {
    if (!/\d/.test(value)) {
      return { ok: false, error: 'Enter a score or percentage, or choose Skip for now.' };
    }
    if (value.length > 80) return { ok: false, error: 'Enter a shorter score, for example 82% or 7.5.' };
    return { ok: true, value };
  }

  if (value.length < 2) return { ok: false, error: 'Please enter a little more detail.' };
  return { ok: true, value };
}

function englishSummary(answers: OnboardingAnswers): string {
  const test = (answers.englishTest || '').trim();
  if (!test) return '';
  if (test === 'Not taken yet') {
    const plan = (answers.englishPlan || '').trim();
    return plan ? `Not taken yet — ${plan}` : 'Not taken yet';
  }
  const score = (answers.englishScore || '').trim();
  if (score && score !== SKIP) return `${test} — ${score}`;
  if (score === SKIP) return `${test} — result awaited`;
  return test;
}

function workSummary(answers: OnboardingAnswers, track: OnboardingTrack): string {
  if (track === 'mba') return (answers.mbaWorkExperience || '').trim();
  // Only Master's (and MBA above) have a professional-experience question.
  // Stored answers from another level must not leak into Bachelor's/PhD/etc.
  if (track !== 'master') return '';
  const master = (answers.masterWorkExperience || '').trim();
  if (master && master !== SKIP) return master;
  return '';
}

function primaryScoreRaw(track: OnboardingTrack, answers: OnboardingAnswers): string {
  const current = answers.currentQualification || '';
  switch (track) {
    case 'bachelor':
      if (current === 'Diploma') return answers.diplomaPercentage || '';
      if (current === "Bachelor's (pursuing)") return answers.bachelorPercentage || '';
      return answers.class12Percentage || '';
    case 'master':
    case 'mba':
      return answers.bachelorPercentage || '';
    case 'phd':
      return answers.masterPercentage || '';
    case 'diploma':
    case 'generic':
      return answers.qualificationPercentage || '';
  }
}

/**
 * Recompute the profile fields that results and the legacy profile-fit report
 * read, using only answers that are active in the current pathway. This keeps
 * earlier edits (for example changing Class 12 to Diploma, or Bachelor's to
 * Master's) in sync and prevents stale marks from an old pathway.
 */
export function rebuildOnboardingProfile(
  profile: StudentProfile,
  requirements: ProgrammeRequirements = UNKNOWN_REQUIREMENTS,
): StudentProfile {
  if (!usesConditionalOnboarding(profile)) return profile;
  const answers = profile.onboardingAnswers || {};
  const track = onboardingTrack(profile);
  const details: AcademicDetails = {};
  if (profile.academicDetails?.backlogs) details.backlogs = profile.academicDetails.backlogs;

  const setDetail = (key: keyof AcademicDetails, value: string | undefined) => {
    if (value && value.trim() && value.trim() !== SKIP) details[key] = value.trim();
  };

  let qualification = '';
  for (const question of getActiveQuestions(profile, requirements)) {
    const value = (answers[question.id] || '').trim();
    if (!value || value === SKIP) continue;
    switch (question.id) {
      case 'currentQualification':
      case 'highestQualification':
      case 'currentQualificationOther':
        qualification = value;
        setDetail('qualification', value);
        break;
      case 'bachelorDegree':
        qualification = value;
        setDetail('qualification', value);
        setDetail('bachelorDegreeName', value);
        setDetail('degreeName', value);
        break;
      case 'masterDegree':
        qualification = value;
        setDetail('masterDegree', value);
        setDetail('degreeName', value);
        break;
      case 'bachelorField':
        setDetail('specialization', value);
        break;
      case 'masterField':
        setDetail('masterField', value);
        setDetail('specialization', value);
        break;
      case 'bachelorUniversity':
        setDetail('universityBoard', value);
        setDetail('bachelorInstitution', value);
        break;
      case 'masterUniversity':
        setDetail('universityBoard', value);
        setDetail('masterUniversity', value);
        break;
      case 'diplomaInstitution':
      case 'qualificationBoardInstitution':
        setDetail('universityBoard', value);
        break;
      case 'bachelorStatus':
      case 'masterStatus':
        setDetail('graduationStatus', value);
        break;
      case 'bachelorYear':
        setDetail('graduationYear', value);
        setDetail('bachelorGraduationYear', value);
        break;
      case 'masterYear':
        setDetail('graduationYear', value);
        setDetail('masterYear', value);
        break;
      case 'diplomaYear':
      case 'qualificationYear':
        setDetail('graduationYear', value);
        break;
      case 'class10Board':
        setDetail('class10Board', value);
        break;
      case 'class10Percentage':
        setDetail('class10Percentage', value);
        break;
      case 'class12Board':
        setDetail('class12Board', value);
        break;
      case 'class12Year':
        setDetail('class12Year', value);
        setDetail('graduationYear', value);
        break;
      case 'class12Stream':
        setDetail('class12Stream', value);
        break;
      case 'class12Percentage':
        setDetail('class12Percentage', value);
        break;
      case 'class12Subjects':
        setDetail('class12Subjects', value);
        break;
      case 'class12SubjectMarks':
        setDetail('class12SubjectMarks', value);
        break;
      case 'diplomaSpecialisation':
        setDetail('diplomaSpecialisation', value);
        setDetail('specialization', value);
        break;
      case 'diplomaPercentage':
        setDetail('diplomaPercentage', value);
        break;
      case 'bachelorPercentage':
        setDetail('bachelorPercentage', value);
        break;
      case 'masterPercentage':
        setDetail('masterPercentage', value);
        break;
      case 'qualificationPercentage':
        setDetail('percentageOrCgpa', value);
        break;
      case 'relevantSubjects':
        setDetail('relevantSubjects', value);
        break;
      case 'englishTest':
        setDetail('englishTest', value);
        break;
      case 'englishScore':
        setDetail('englishScore', value);
        setDetail('englishTestScore', value);
        break;
      case 'englishPlan':
        setDetail('englishTestScore', value);
        break;
      case 'greGmatStatus':
        setDetail('greGmatStatus', value);
        break;
      case 'greGmatScore':
        setDetail('gmatGreScore', value);
        break;
      case 'entranceExam':
        setDetail('entranceExam', value);
        break;
      case 'entranceExamName':
        setDetail('entranceExamName', value);
        break;
      case 'entranceExamScore':
        setDetail('entranceExamScore', value);
        break;
      case 'projectsInternshipsResearch':
        setDetail('projectsInternshipsResearch', value);
        break;
      case 'experienceDetails':
        setDetail('experienceDetails', value);
        break;
      case 'masterWorkExperience':
        setDetail('workExperience', value);
        break;
      case 'mbaWorkExperience':
        setDetail('mbaWorkExperience', value);
        setDetail('workExperience', value);
        break;
      case 'mbaCurrentRole':
        setDetail('mbaCurrentRole', value);
        break;
      case 'mbaLeadership':
        setDetail('mbaLeadership', value);
        break;
      case 'mbaLeadershipDetails':
        setDetail('mbaLeadershipDetails', value);
        break;
      case 'researchInterests':
        setDetail('researchInterests', value);
        break;
      case 'researchExperience':
        setDetail('researchExperience', value);
        break;
      case 'researchProjects':
        setDetail('researchProjects', value);
        break;
      case 'publications':
        setDetail('publications', value);
        break;
      case 'proposedResearchArea':
        setDetail('proposedResearchArea', value);
        break;
      case 'supervisorPreferences':
        setDetail('supervisorPreferences', value);
        break;
      default:
        break;
    }
  }

  // Keep the legacy degree/programme mirrors for existing cards and reports.
  if (track === 'master' || track === 'mba') {
    if (answers.bachelorDegree) details.degreeName = details.degreeName || answers.bachelorDegree;
  }
  if (track === 'phd' && answers.masterDegree) {
    details.degreeName = details.masterDegree;
  }

  const rawScore = primaryScoreRaw(track, answers);
  const scoreText = rawScore && rawScore !== SKIP ? rawScore : '';
  if (scoreText) details.percentageOrCgpa = scoreText;
  const percent = scoreText ? parseAcademicScorePercent(scoreText) : null;

  const entranceScoreText = (answers.entranceExamScore || '').trim();
  const entranceNumber = entranceScoreText && entranceScoreText !== SKIP
    ? Number((entranceScoreText.match(/\d+(?:\.\d+)?/) || [''])[0])
    : NaN;

  const english = englishSummary(answers);
  if (english) details.englishTestScore = english;
  const work = workSummary(answers, track);

  const nextProfile: StudentProfile = {
    ...profile,
    academicQualification: qualification,
    academicDetails: details,
    passingYear: details.graduationYear || '',
    marks: percent ?? '',
    extractedMarks: percent ?? '',
    marksVerified: percent !== null,
    entranceScore: Number.isFinite(entranceNumber) && entranceNumber > 0 ? entranceNumber : '',
    profileFitAnswers: {
      qualification,
      academicScore: scoreText,
      workExperience: work,
      priorities: profile.profileFitAnswers?.priorities || '',
      englishProficiency: english,
    },
  };
  return nextProfile;
}

export function applyOnboardingAnswer(
  profile: StudentProfile,
  questionId: string,
  raw: unknown,
  requirements: ProgrammeRequirements = UNKNOWN_REQUIREMENTS,
): { ok: true; profile: StudentProfile; answer: string; question: OnboardingQuestion } | { ok: false; error: string } {
  const question = getActiveQuestions(profile, requirements).find((item) => item.id === questionId);
  if (!question) {
    return { ok: false, error: 'This question is not part of your current pathway.' };
  }
  const validation = validateOnboardingAnswer(question, raw);
  if (!validation.ok) return validation;

  const nextAnswers: OnboardingAnswers = {
    ...(profile.onboardingAnswers || {}),
    [questionId]: validation.value,
  };
  const nextProfile = rebuildOnboardingProfile({ ...profile, onboardingAnswers: nextAnswers }, requirements);
  return { ok: true, profile: nextProfile, answer: validation.value, question };
}

/** Clear only the derived academic mirrors when the level changes. */
export function resetAcademicsForLevel(
  profile: StudentProfile,
  level: ProgrammeLevel,
  requirements: ProgrammeRequirements = UNKNOWN_REQUIREMENTS,
): StudentProfile {
  const base: StudentProfile = {
    ...profile,
    level,
    academicQualification: '',
    qualificationSkipped: false,
    marks: '',
    marksUploaded: false,
    scorecardSkipped: false,
    extractedMarks: '',
    marksVerified: false,
    passingYear: '',
    entranceScore: '',
    academicDetails: {},
    ...(profile.onboardingAnswers !== undefined ? { onboardingAnswers: { ...profile.onboardingAnswers } } : {}),
  };
  if (!usesConditionalOnboarding(base)) return base;
  return rebuildOnboardingProfile(base, requirements);
}
