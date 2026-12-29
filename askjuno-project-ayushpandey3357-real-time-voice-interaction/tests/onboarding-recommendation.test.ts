import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliseFxResponse } from '../server/fx.js';
import { normalizeAccountState } from '../server/account-state.js';
import {
  INFORMATION_UNAVAILABLE,
  buildCountryRecommendations,
  loadCountryFitData,
} from '../src/lib/countryRecommendation.ts';
import { getNextJourneyStep, getNotApplicableJourneySteps } from '../src/lib/journey.ts';
import {
  applyOnboardingAnswer,
  extractProgrammeRequirements,
  getActiveQuestions,
  getAnsweredOnboardingQuestions,
  getNextOnboardingQuestion,
  getOnboardingProgress,
  getStepQuestions,
  isLegacyOnboardingProfile,
  rebuildOnboardingProfile,
  resetAcademicsForLevel,
  UNKNOWN_REQUIREMENTS,
} from '../src/lib/onboardingEngine.ts';
import { recommend, scoreCollege } from '../src/lib/recommender.ts';
import {
  BACHELOR_DEGREE_OPTIONS,
  MASTER_DEGREE_OPTIONS,
} from '../src/lib/academicDisciplines.ts';
import type { College, CountryFitDataset, FxRatesResponse, StudentProfile } from '../src/types.ts';

const FX: FxRatesResponse = {
  available: true,
  base: 'INR',
  rates: { INR: 1, USD: 84, GBP: 105, EUR: 92, CAD: 61, AUD: 55 },
  source: 'open.er-api.com',
  provider: 'https://www.exchangerate-api.com',
  updatedAt: 'Thu, 25 Dec 2026 00:00:00 +0000',
  error: null,
};

function baseProfile(overrides: Partial<StudentProfile> = {}): StudentProfile {
  return {
    destination: 'Abroad',
    destinationRoute: 'compare',
    location: 'Open to suggestions',
    level: "Bachelor's",
    course: 'Computer Science',
    specialization: 'AI',
    budget: 3000000,
    budgetCurrency: 'INR',
    totalBudget: '',
    hostelBudget: '',
    needsScholarship: false,
    marks: '',
    marksUploaded: false,
    extractedMarks: '',
    marksVerified: false,
    accommodation: '',
    accommodationSkipped: true,
    examName: '',
    passingYear: '',
    entranceScore: '',
    studentName: '',
    studentEmail: '',
    phone: '',
    servicesCompleted: true,
    services: [],
    ...overrides,
  };
}

function answer(profile: StudentProfile, questionId: string, value: unknown, requirements = UNKNOWN_REQUIREMENTS): StudentProfile {
  const res = applyOnboardingAnswer(profile, questionId, value, requirements);
  assert.equal(res.ok, true, `expected ${questionId} to accept ${String(value)}: ${res.ok ? '' : res.error}`);
  return res.ok ? res.profile : profile;
}

function answerNext(profile: StudentProfile, value: unknown, step?: 'qualification' | 'profile-fit-work' | 'profile-fit-english', requirements = UNKNOWN_REQUIREMENTS): StudentProfile {
  const q = getNextOnboardingQuestion(profile, requirements, step);
  assert.ok(q, `expected an open ${step || 'onboarding'} question`);
  return answer(profile, q!.id, value, requirements);
}

function answerStep(profile: StudentProfile, step: 'qualification' | 'profile-fit-work' | 'profile-fit-english', answers: Record<string, unknown>, requirements = UNKNOWN_REQUIREMENTS): StudentProfile {
  let next = profile;
  for (let i = 0; i < 40; i += 1) {
    const q = getNextOnboardingQuestion(next, requirements, step);
    if (!q) return next;
    const value = q.id in answers ? answers[q.id] : q.optional ? 'Skip for now' : undefined;
    assert.notEqual(value, undefined, 'missing test answer for ' + q.id);
    next = answer(next, q.id, value, requirements);
  }
  throw new Error('onboarding step did not finish: ' + step);
}

function programmeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    name: 'MSc Computer Science',
    level: "Master's",
    university: 'API University',
    universityId: 'u1',
    city: 'Berlin',
    fee: 12000,
    currency: 'EUR',
    applicationFee: null,
    duration: '24 Months',
    ielts: '',
    intakes: ['Sep 2026'],
    url: 'https://example.edu/programme',
    executive: false,
    admissionRequirements: null,
    subjectPrerequisites: null,
    workExperienceRequirement: null,
    entranceExams: null,
    applicationDeadline: null,
    livingCost: null,
    scholarships: null,
    ...overrides,
  };
}

function dataset(country: string, currency: string, fee: number, extra: Partial<CountryFitDataset> = {}): CountryFitDataset {
  return {
    country,
    portalCountry: country === 'USA' ? 'United States' : country === 'UK' ? 'United Kingdom' : country,
    supported: true,
    error: null,
    lookup: { courseCount: 500, universityCount: 40 },
    universities: {
      total: 40,
      listedCount: 40,
      rankedCount: 5,
      ignoredRankOneCount: 1,
      topRanked: [{ name: 'Top University', rank: 20, label: '#20 QS' }],
    },
    programmes: {
      offered: true,
      courseCount: 8,
      collegeCount: 4,
      executiveCourseCount: 0,
      standardCourseCount: 8,
      executiveTitles: [],
      examples: [],
      programmes: [programmeRow({ fee, currency, name: 'MBA' }) as never],
      tuitionByCurrency: [{ currency, min: fee, max: fee + 5000, median: fee, count: 3 }],
      ielts: ['6.5'],
      workExperienceRequirement: null,
      admissionRequirements: null,
      subjectPrerequisites: null,
      entranceExams: null,
      livingCosts: null,
      scholarships: null,
    },
    scholarships: null,
    updatedAt: '2026-12-05T06:04:00Z',
    ...extra,
  };
}

function college(overrides: Partial<College> = {}): College {
  return {
    id: 'portal-u1',
    name: 'API University',
    city: 'Berlin',
    state: '',
    country: 'Germany',
    region: '',
    type: 'Computer Science',
    levels: ["Master's"],
    courses: ['Computer Science'],
    annualFees: 12000,
    currency: 'EUR',
    cutoff: {},
    admission: 'See official website',
    hostel: 'See official website',
    attendance: 'See official website',
    placements: 'See official website',
    campusLife: 'See official website',
    facilities: [],
    accreditation: 'See official website',
    verified: false,
    source: 'MeetUniversity',
    sourceUrl: 'https://example.edu/programme',
    lastUpdated: '2026-12-05',
    updatedAt: '2026-12-05T06:04:00Z',
    courseDetails: [
      {
        name: 'MSc Computer Science',
        portalCourseId: 'p1',
        level: "Master's",
        duration: '24 Months',
        fee: 12000,
        currency: 'EUR',
        url: 'https://example.edu/programme',
        intakes: ['Sep 2026'],
        ielts: '6.5',
      },
    ],
    ...overrides,
  };
}

test('scenario 1: Bachelor’s fresher gets no work-experience question and no work step', () => {
  const p = baseProfile({ level: "Bachelor's" });
  assert.equal(isLegacyOnboardingProfile(p), false);
  const ids = getActiveQuestions(p, UNKNOWN_REQUIREMENTS).map((q) => q.id);
  assert.equal(ids.includes('mbaWorkExperience'), false);
  assert.equal(ids.includes('masterWorkExperience'), false);
  assert.equal(ids.some((id) => /work/i.test(id)), false);
  const workQuestions = getStepQuestions(p, UNKNOWN_REQUIREMENTS, 'profile-fit-work');
  assert.equal(workQuestions.length, 0);
  assert.deepEqual(getNotApplicableJourneySteps(p), ['profile-fit-work']);

  const next = answerStep(p, 'qualification', {
    currentQualification: 'Class 12',
    class10Board: 'CBSE',
    class10Percentage: '88%',
    class12Board: 'CBSE',
    class12Year: '2026',
    class12Stream: 'Science',
    class12Percentage: '91%',
    class12Subjects: 'Physics, Chemistry, Mathematics, English',
    class12SubjectMarks: 'Maths 95, Physics 90',
    entranceExam: 'SAT',
    entranceExamScore: '1450',
  });
  assert.equal(getNextOnboardingQuestion(next, UNKNOWN_REQUIREMENTS, 'qualification'), null);
  assert.equal(getNextJourneyStep(next), 'profile-fit-priorities');
  assert.equal(next.academicQualification, 'Class 12');
  assert.equal(next.academicDetails?.class12Percentage, '91%');
  assert.equal(next.marks, 91);
  assert.equal(next.academicDetails?.class10Percentage, '88%');
  assert.equal(next.passingYear, '2026');
});

test('scenario 2: Bachelor’s with internships still skips work experience and keeps entrance test answer', () => {
  const p = baseProfile({ level: "Bachelor's" });
  const next = answerStep(p, 'qualification', {
    currentQualification: 'Class 12',
    class10Board: 'Skip for now',
    class10Percentage: 'Skip for now',
    class12Board: 'IB',
    class12Year: '2025',
    class12Stream: 'Commerce',
    class12Percentage: '84%',
    class12Subjects: 'Business, Economics, Maths',
    class12SubjectMarks: 'Skip for now',
    entranceExam: 'Not applicable',
  });
  // SAT/ACT score is not asked when the test is not applicable.
  assert.equal(getNextOnboardingQuestion(next, UNKNOWN_REQUIREMENTS, 'qualification'), null);
  assert.equal(getActiveQuestions(next, UNKNOWN_REQUIREMENTS).some((q) => q.id === 'entranceExamScore'), false);
  // Internship answers belong to the Master's pathway, not Bachelor's.
  assert.equal(getActiveQuestions(next, UNKNOWN_REQUIREMENTS).some((q) => q.id === 'projectsInternshipsResearch'), false);
});

test('scenario 3: Master’s student with no work experience gets an optional work question', () => {
  const p = baseProfile({ level: "Master's", course: 'Computer Science' });
  const ids = getActiveQuestions(p, UNKNOWN_REQUIREMENTS).map((q) => q.id);
  assert.ok(ids.includes('bachelorDegree'));
  assert.ok(ids.includes('bachelorField'));
  assert.ok(ids.includes('bachelorYear'));
  assert.equal(ids.includes('bachelorUniversity'), false, 'a PG applicant is not asked for the awarding university');
  assert.equal(ids.includes('bachelorStatus'), false, 'a PG applicant is not asked for a completed/pursuing status');
  assert.ok(ids.includes('bachelorPercentage'));
  assert.ok(ids.includes('relevantSubjects'));
  assert.ok(ids.includes('projectsInternshipsResearch'));
  assert.ok(ids.includes('greGmatStatus'));
  const workQ = getActiveQuestions(p, UNKNOWN_REQUIREMENTS).find((q) => q.id === 'masterWorkExperience');
  assert.ok(workQ?.optional === true);
  assert.ok(workQ?.options?.some((option) => option.value === 'Skip for now'));
  assert.equal(getStepQuestions(p, UNKNOWN_REQUIREMENTS, 'profile-fit-work').length, 0);

  const next = answerStep(p, 'qualification', {
    bachelorDegree: 'B.Tech',
    bachelorField: 'Computer Science',
    bachelorYear: '2025',
    bachelorPercentage: '8.1 CGPA',
    greGmatStatus: 'Not required by my target programme',
    relevantSubjects: 'Skip for now',
    projectsInternshipsResearch: 'Academic project(s)',
    experienceDetails: 'Capstone project on databases',
    masterWorkExperience: 'Skip for now',
  });
  assert.equal(next.marks, 77); // 8.1 × 9.5 estimate
  assert.equal(next.profileFitAnswers?.workExperience, '');
  assert.equal(getNextJourneyStep(next), 'profile-fit-priorities');
});

test("Master’s and MBA ask only for the Bachelor’s completion year, while a current Bachelor’s keeps its details", () => {
  for (const level of ["Master's", 'MBA'] as const) {
    const p = baseProfile({ level, course: level === 'MBA' ? 'Management' : 'Computer Science' });
    const questions = getActiveQuestions(p, UNKNOWN_REQUIREMENTS);
    const ids = questions.map((question) => question.id);
    assert.ok(ids.includes('bachelorYear'), level);
    assert.equal(ids.includes('bachelorUniversity'), false, `${level} does not ask for the awarding university`);
    assert.equal(ids.includes('bachelorStatus'), false, `${level} does not ask for completed/pursuing status`);
    const yearQuestion = questions.find((question) => question.id === 'bachelorYear');
    assert.equal(yearQuestion?.prompt, "In which year was your Bachelor's degree completed, or when do you expect to complete it?");
    assert.equal(yearQuestion?.input?.placeholder, 'e.g. 2025');

    const next = answerStep(p, 'qualification', {
      bachelorDegree: level === 'MBA' ? 'BBA' : 'B.Tech',
      bachelorField: level === 'MBA' ? 'Management' : 'Computer Science',
      bachelorYear: '2025',
      bachelorPercentage: '80%',
      greGmatStatus: 'Not taken yet',
      relevantSubjects: 'Skip for now',
      projectsInternshipsResearch: 'Skip for now',
      experienceDetails: 'Skip for now',
      masterWorkExperience: 'Skip for now',
    });
    assert.equal(next.onboardingAnswers?.bachelorYear, '2025');
    assert.equal(next.academicDetails?.graduationYear, '2025');
    assert.equal(next.academicDetails?.bachelorGraduationYear, '2025');
    assert.equal(next.passingYear, '2025');
    assert.equal(next.academicDetails?.universityBoard, undefined);
    assert.equal(next.academicDetails?.graduationStatus, undefined);

    // Editing the year must not restore the two retired questions, and a
    // refresh that still carries their old answers must not rebuild them.
    const edited = answer(next, 'bachelorYear', '2024');
    assert.equal(edited.passingYear, '2024');
    const editedIds = getActiveQuestions(edited, UNKNOWN_REQUIREMENTS).map((question) => question.id);
    assert.equal(editedIds.includes('bachelorUniversity'), false);
    assert.equal(editedIds.includes('bachelorStatus'), false);

    const refreshed = rebuildOnboardingProfile({
      ...edited,
      onboardingAnswers: {
        ...edited.onboardingAnswers,
        bachelorUniversity: 'Legacy University',
        bachelorStatus: 'Completed',
      },
    });
    const refreshedIds = getActiveQuestions(refreshed, UNKNOWN_REQUIREMENTS).map((question) => question.id);
    assert.equal(refreshedIds.includes('bachelorUniversity'), false);
    assert.equal(refreshedIds.includes('bachelorStatus'), false);
    assert.equal(refreshed.academicDetails?.graduationYear, '2024');
    assert.equal(refreshed.passingYear, '2024');
    assert.equal(refreshed.academicDetails?.universityBoard, undefined);
    assert.equal(refreshed.academicDetails?.graduationStatus, undefined);
  }

  // A student already pursuing a Bachelor's degree still needs their current
  // institution and status; only the postgraduate pathway drops them.
  const pursuing = baseProfile({
    level: "Bachelor's",
    onboardingAnswers: { currentQualification: "Bachelor's (pursuing)" },
  });
  const pursuingIds = getActiveQuestions(pursuing, UNKNOWN_REQUIREMENTS).map((question) => question.id);
  assert.ok(pursuingIds.includes('bachelorUniversity'));
  assert.ok(pursuingIds.includes('bachelorStatus'));
  assert.ok(pursuingIds.includes('bachelorYear'));
});

test('custom-enabled degree questions expose one custom Other choice', () => {
  const cases: Array<{
    level: string;
    id: string;
    source: readonly string[];
    onboardingAnswers?: Record<string, string>;
  }> = [
    {
      level: "Bachelor's",
      id: 'bachelorDegree',
      source: BACHELOR_DEGREE_OPTIONS,
      onboardingAnswers: { currentQualification: "Bachelor's (pursuing)" },
    },
    { level: "Master's", id: 'bachelorDegree', source: BACHELOR_DEGREE_OPTIONS },
    { level: 'PhD', id: 'masterDegree', source: MASTER_DEGREE_OPTIONS },
  ];

  for (const entry of cases) {
    const profile = baseProfile({
      level: entry.level,
      onboardingAnswers: entry.onboardingAnswers,
    });
    const question = getActiveQuestions(profile, UNKNOWN_REQUIREMENTS)
      .find((item) => item.id === entry.id);
    assert.ok(question, `${entry.level}: ${entry.id} should be active`);
    assert.equal(question.allowCustom, true, `${entry.level}: custom degree should remain enabled`);
    assert.deepEqual(
      question.options?.map((option) => option.value),
      entry.source.filter((degree) => degree !== 'Other'),
      `${entry.level}: all named degrees should remain, without a duplicate Other`,
    );
    assert.equal(
      question.options?.some((option) => option.value === 'Other' || option.label === 'Other'),
      false,
      `${entry.level}: plain Other should be left to the custom answer control`,
    );

    const custom = applyOnboardingAnswer(profile, entry.id, 'Bachelor of Fine Arts', UNKNOWN_REQUIREMENTS);
    assert.equal(custom.ok, true, `${entry.level}: custom degree should be accepted`);
    if (custom.ok) {
      assert.equal(custom.profile.onboardingAnswers?.[entry.id], 'Bachelor of Fine Arts');
    }
  }
});

test('scenario 3b: Master’s work question becomes required only when API requirements demand it', () => {
  const requirements = extractProgrammeRequirements([
    programmeRow({ workExperienceRequirement: 'Minimum 2 years work experience required' }),
  ]);
  assert.equal(requirements.requiresWorkExperienceForMaster, true);
  const p = baseProfile({ level: "Master's" });
  const workQ = getActiveQuestions(p, requirements).find((q) => q.id === 'masterWorkExperience');
  assert.ok(workQ);
  assert.equal(workQ?.optional, false);
  assert.equal(workQ?.options?.some((option) => option.value === 'Skip for now'), false);
});

test('scenario 4: Master’s student with professional experience keeps it in the profile', () => {
  const p = baseProfile({ level: "Master's" });
  const next = answerStep(p, 'qualification', {
    bachelorDegree: 'B.Com',
    bachelorField: 'Commerce',
    bachelorYear: '2021',
    bachelorPercentage: '78%',
    greGmatStatus: 'Not taken yet',
    relevantSubjects: 'Skip for now',
    projectsInternshipsResearch: 'Internship(s)',
    experienceDetails: 'Finance internship',
    masterWorkExperience: '2–5 years',
  });
  assert.equal(next.profileFitAnswers?.workExperience, '2–5 years');
  assert.equal(next.academicDetails?.workExperience, '2–5 years');
});

test('scenario 5: MBA fresher gets experience questions and is not auto-rejected', () => {
  const p = baseProfile({ level: 'MBA', course: 'Management' });
  let next = answerStep(p, 'qualification', {
    bachelorDegree: 'BBA',
    bachelorField: 'Management',
    bachelorYear: '2026',
    bachelorPercentage: '80%',
    greGmatStatus: 'Not taken yet',
  });
  assert.equal(getNextJourneyStep(next), 'profile-fit-work');
  assert.equal(getNextOnboardingQuestion(next, UNKNOWN_REQUIREMENTS, 'profile-fit-work')?.id, 'mbaWorkExperience');
  next = answerStep(next, 'profile-fit-work', { mbaWorkExperience: 'No experience / Fresher' });
  // Fresher does not get job-role or leadership follow-ups.
  assert.equal(getNextOnboardingQuestion(next, UNKNOWN_REQUIREMENTS, 'profile-fit-work'), null);
  const qs = getActiveQuestions(next, UNKNOWN_REQUIREMENTS).map((q) => q.id);
  assert.equal(qs.includes('mbaCurrentRole'), false);
  assert.equal(qs.includes('mbaLeadership'), false);
  assert.equal(next.profileFitAnswers?.workExperience, 'No experience / Fresher');

  // A fresher is not labelled "does not meet" when the API publishes no work rule.
  const fresherMba = baseProfile({ level: 'MBA', course: 'Management', onboardingAnswers: next.onboardingAnswers, marks: 80 });
  const rec = scoreCollege(college({
    courseDetails: [{ name: 'Master of Business Administration (MBA)', level: "Master's", fee: 25000, currency: 'EUR', duration: '18 Months' }],
    courses: ['Management'],
    type: 'Management',
  }), fresherMba, FX.rates);
  assert.notEqual(rec.eligibilityStatus, 'does_not_meet_published_requirements');
  assert.equal(rec.eligibilityStatus, 'missing_eligibility_information');
  const workCheck = rec.programmeEligibility[0].checks.find((check) => check.criterion === 'work_experience');
  assert.match(workCheck?.detail ?? '', /does not say whether this MBA accepts freshers/i);
});

test('scenario 6: MBA applicant with 3 years experience gets role and leadership follow-ups', () => {
  const p = baseProfile({ level: 'MBA', course: 'Management' });
  let next = answerStep(p, 'qualification', {
    bachelorDegree: 'B.Tech',
    bachelorField: 'Engineering',
    bachelorYear: '2022',
    bachelorPercentage: '75%',
    greGmatStatus: 'Planning to take',
    greGmatScore: 'Skip for now',
  });
  assert.ok(getActiveQuestions(next, UNKNOWN_REQUIREMENTS).some((q) => q.id === 'greGmatScore'));
  next = answerStep(next, 'profile-fit-work', {
    mbaWorkExperience: '2–5 years',
    mbaCurrentRole: 'Software Engineer',
    mbaLeadership: 'Yes',
    mbaLeadershipDetails: 'Led a team of four',
  });
  assert.equal(getNextJourneyStep(next), 'profile-fit-priorities');
  assert.equal(next.academicDetails?.mbaCurrentRole, 'Software Engineer');
  assert.equal(next.profileFitAnswers?.workExperience, '2–5 years');

  // With an API-published work rule, the experienced applicant is not rejected.
  const requirements = extractProgrammeRequirements([
    programmeRow({ name: 'MBA', workExperienceRequirement: '2 years work experience required' }),
  ]);
  const experienced = baseProfile({ level: 'MBA', course: 'Management', onboardingAnswers: next.onboardingAnswers, marks: 75 });
  const rec = scoreCollege(college({
    courseDetails: [programmeRow({ name: 'Master of Business Administration (MBA)', fee: 25000, currency: 'EUR', workExperienceRequirement: '2 years work experience required' }) as never],
    courses: ['Management'],
    type: 'Management',
  }), experienced, FX.rates);
  const workCheck = rec.programmeEligibility[0].checks.find((check) => check.criterion === 'work_experience');
  assert.equal(workCheck?.status, 'met');
  assert.equal(requirements.requiresWorkExperience, true);
});

test('scenario 7: PhD applicant answers research questions and gets no work-experience question', () => {
  const p = baseProfile({ level: 'PhD', course: 'Computer Science' });
  const ids = getActiveQuestions(p, UNKNOWN_REQUIREMENTS).map((q) => q.id);
  for (const id of ['masterDegree', 'masterField', 'masterUniversity', 'masterStatus', 'masterYear', 'masterPercentage', 'researchInterests', 'researchExperience', 'researchProjects', 'publications', 'proposedResearchArea', 'supervisorPreferences']) {
    assert.ok(ids.includes(id), `PhD plan should include ${id}`);
  }
  assert.equal(ids.some((id) => /mbaWork|masterWork/.test(id)), false);
  assert.equal(getStepQuestions(p, UNKNOWN_REQUIREMENTS, 'profile-fit-work').length, 0);
  assert.deepEqual(getNotApplicableJourneySteps(p), ['profile-fit-work']);

  const next = answerStep(p, 'qualification', {
    masterDegree: 'M.Tech',
    masterField: 'Computer Science',
    masterUniversity: 'Institute of Technology',
    masterStatus: 'Completed',
    masterYear: '2024',
    masterPercentage: '85%',
    researchInterests: 'Machine learning systems',
    researchExperience: '2–5 years',
    researchProjects: 'Distributed training research project',
    publications: 'Skip for now',
    proposedResearchArea: 'Efficient model training',
    supervisorPreferences: 'Skip for now',
  });
  assert.equal(getNextOnboardingQuestion(next, UNKNOWN_REQUIREMENTS, 'qualification'), null);
  assert.equal(next.academicDetails?.researchInterests, 'Machine learning systems');
  assert.equal(next.academicDetails?.researchExperience, '2–5 years');
  assert.equal(next.academicDetails?.proposedResearchArea, 'Efficient model training');
  assert.equal(next.marks, 85);
});

test('scenario 8: changing Bachelor’s to Master’s keeps English and shared answers but clears Class 12 mirrors', () => {
  let p = baseProfile({ level: "Bachelor's" });
  p = answerNext(p, 'Class 12');
  p = answer(p, 'class12Board', 'CBSE');
  p = answer(p, 'class12Year', '2026');
  p = answer(p, 'class12Stream', 'Science');
  p = answer(p, 'class12Percentage', '91%');
  p = answer(p, 'class12Subjects', 'Physics, Chemistry, Maths');
  p = answer(p, 'entranceExam', 'Not applicable');
  p = answer(p, 'englishTest', 'IELTS');
  p = answer(p, 'englishScore', '7.5');
  assert.equal(getOnboardingProgress(p, UNKNOWN_REQUIREMENTS).complete, false);
  assert.equal(p.profileFitAnswers?.englishProficiency, 'IELTS — 7.5');

  const master = resetAcademicsForLevel({ ...p, level: "Master's", course: 'Computer Science' }, "Master's", UNKNOWN_REQUIREMENTS);
  assert.equal(master.academicQualification, '');
  assert.equal(master.marks, '');
  assert.equal(master.academicDetails?.class12Percentage, undefined);
  assert.equal(master.onboardingAnswers?.englishTest, 'IELTS');
  assert.equal(master.profileFitAnswers?.englishProficiency, 'IELTS — 7.5');
  const ids = getActiveQuestions(master, UNKNOWN_REQUIREMENTS).map((q) => q.id);
  assert.ok(ids.includes('bachelorDegree'));
  assert.equal(ids.some((id) => /^class(10|12)/.test(id)), false);
  // English is not asked again because the answer is preserved.
  assert.equal(getNextOnboardingQuestion(master, UNKNOWN_REQUIREMENTS, 'profile-fit-english'), null);

  // Complete Master's qualification and check the journey continues.
  let next = answerStep(master, 'qualification', {
    bachelorDegree: 'B.Tech',
    bachelorField: 'Computer Science',
    bachelorYear: '2026',
    bachelorPercentage: '88%',
    greGmatStatus: 'Not required by my target programme',
    relevantSubjects: 'Skip for now',
    projectsInternshipsResearch: 'Skip for now',
    masterWorkExperience: 'Skip for now',
  });
  assert.equal(getNextJourneyStep(next), 'profile-fit-priorities');
  // Earlier editing: a new answer replaces the saved value and updates mirrors.
  const edited = answer(next, 'bachelorPercentage', '92%');
  assert.equal(edited.marks, 92);
});

test('editing an earlier answer updates later conditional questions', () => {
  let p = baseProfile({ level: "Bachelor's" });
  p = answerNext(p, 'Class 12');
  p = answer(p, 'class12Board', 'CBSE');
  p = answer(p, 'class12Year', '2026');
  p = answer(p, 'class12Stream', 'Science');
  p = answer(p, 'class12Percentage', '88%');
  p = answer(p, 'class12Subjects', 'Physics, Chemistry, Maths');
  assert.ok(getActiveQuestions(p, UNKNOWN_REQUIREMENTS).some((q) => q.id === 'class12Percentage'));
  // User goes back and changes current qualification to Diploma.
  p = answer(p, 'currentQualification', 'Diploma');
  const ids = getActiveQuestions(p, UNKNOWN_REQUIREMENTS).map((q) => q.id);
  assert.ok(ids.includes('diplomaInstitution'));
  assert.equal(ids.includes('class12Percentage'), false);
  assert.equal(p.marks, '');
  assert.equal(p.academicQualification, 'Diploma');
  // Old answer is preserved in storage and reappears if the student switches back.
  const back = answer(p, 'currentQualification', 'Class 12');
  assert.equal(back.academicDetails?.class12Percentage, '88%');
  assert.equal(back.marks, 88);
});

test('scenario 9: incomplete API university information is shown as unavailable with no fake match %', () => {
  const p = baseProfile({ level: "Master's", marks: 80 });
  const incomplete = college({
    courseDetails: [{
      name: 'MSc Computer Science',
      portalCourseId: 'p1',
      level: "Master's",
      duration: '24 Months',
      fee: 12000,
      currency: 'EUR',
      url: 'https://example.edu/programme',
    }],
  });
  const rec = scoreCollege(incomplete, p, FX.rates);
  assert.equal(rec.eligibilityStatus, 'missing_eligibility_information');
  assert.equal(rec.budgetStatus, 'insufficient_cost_information');
  assert.equal(rec.budgetStatusLabel, 'Insufficient cost information');
  assert.equal(rec.matchPercent, null);
  assert.ok(rec.gaps.some((gap) => gap.includes(INFORMATION_UNAVAILABLE) && /Living costs/.test(gap)));
  assert.ok(rec.gaps.some((gap) => gap.includes(INFORMATION_UNAVAILABLE) && /Admission requirements/.test(gap)));
  assert.equal(rec.dataSource, 'MeetUniversity');
  assert.equal(rec.lastUpdated, '2026-12-05T06:04:00Z');
  assert.ok(rec.reasons.some((reason) => /Listed tuition/.test(reason) && /₹/.test(reason)));
});

test('scenario 10: API unavailable gives unavailable status, not fallback data', async () => {
  const originalFetch = globalThis.fetch;
  const originalStorage = (globalThis as { localStorage?: unknown }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
  try {
    globalThis.fetch = (async () => new Response(JSON.stringify({
      success: true,
      available: false,
      countries: [],
      fx: { ...FX, available: false, rates: {}, error: 'Information currently unavailable.' },
      error: 'Information currently unavailable.',
    }), { status: 200 })) as typeof fetch;
    const loaded = await loadCountryFitData(baseProfile());
    assert.equal(loaded.available, false);
    assert.equal(loaded.countries.length, 0);
    assert.match(loaded.error, /Information currently unavailable/i);

    globalThis.fetch = (async () => { throw new Error('network down'); }) as typeof fetch;
    const failed = await loadCountryFitData(baseProfile());
    assert.equal(failed.available, false);
    assert.deepEqual(failed.countries, []);

    const recs = buildCountryRecommendations(
      baseProfile({ level: 'MBA', course: 'Management' }),
      ['Affordable education'],
      [dataset('Germany', 'EUR', 10000, { error: 'Information currently unavailable.' })],
      FX,
    );
    assert.equal(recs.length, 1);
    assert.equal(recs[0].fitLabel, INFORMATION_UNAVAILABLE);
    assert.equal(recs[0].tuitionSummary, INFORMATION_UNAVAILABLE);
    assert.equal(recs[0].livingExpenses, INFORMATION_UNAVAILABLE);
    assert.equal(recs[0].hasLiveData, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = originalStorage;
  }
});

test('scenario 11: no eligible universities produces an honest empty list', () => {
  const bachelor = baseProfile({ level: "Bachelor's", course: 'Computer Science' });
  const masterOnly = college({
    courseDetails: [{ name: 'MSc Computer Science', level: "Master's", fee: 12000, currency: 'EUR' }],
    levels: ["Master's"],
  });
  assert.deepEqual(recommend([masterOnly], bachelor, FX.rates), []);

  const mbaCollege = college({
    courseDetails: [{ name: 'Master of Business Administration (MBA)', level: "Master's", fee: 30000, currency: 'EUR' }],
    levels: ["Master's"],
    courses: ['Management'],
  });
  const bachelorRec = scoreCollege(mbaCollege, bachelor, FX.rates);
  assert.equal(bachelorRec.eligibilityStatus, 'not_eligible');
  assert.deepEqual(recommend([mbaCollege], bachelor, FX.rates), []);
});

test('ranking priority orders eligible recommendations by published rank, unranked last', () => {
  const profile = baseProfile({
    level: "Master's",
    course: 'Computer Science',
    countryPriorities: ['Better university rankings'],
    profileFitAnswers: {
      ...baseProfile().profileFitAnswers!,
      priorities: 'Better university rankings',
    },
  });
  const input = [
    college({ id: 'rank-40', name: 'Rank Forty', ranking: '#40' }),
    college({ id: 'unranked', name: 'Unranked', ranking: undefined }),
    college({ id: 'rank-3', name: 'Rank Three', ranking: '#3' }),
    college({ id: 'invalid', name: 'Invalid Rank', ranking: 'N/A' }),
  ];
  const ordered = recommend(input, profile, FX.rates);
  assert.deepEqual(ordered.map((rec) => rec.college.id), ['rank-3', 'rank-40', 'invalid', 'unranked']);
  assert.equal(ordered.length, input.length, 'ranking changes order without dropping eligible records');
});

test('scenario 12: changing budget and country datasets changes ranking and budget status', () => {
  const datasets = [
    dataset('Germany', 'EUR', 10000),
    dataset('USA', 'USD', 30000),
    dataset('UK', 'GBP', 25000),
  ];
  const profile = baseProfile({ level: 'MBA', course: 'Management', needsScholarship: false });
  const low = buildCountryRecommendations({ ...profile, budget: 1500000 }, ['Affordable education'], datasets, FX);
  // EUR 10,000 × 92 = ₹9.2 lakh fits; GBP 25,000 = ₹26.25 lakh and USD 30,000 = ₹25.2 lakh do not.
  const germanyLow = low.find((r) => r.country === 'Germany')!;
  const ukLow = low.find((r) => r.country === 'UK')!;
  assert.equal(germanyLow.withinBudget, true);
  assert.equal(germanyLow.budgetStatus, 'insufficient_cost_information');
  assert.equal(ukLow.withinBudget, false);
  assert.equal(ukLow.budgetStatus, 'above_budget');
  assert.equal(ukLow.budgetStatusLabel, 'Above budget');

  const withFunding = buildCountryRecommendations(
    { ...profile, budget: 1500000, needsScholarship: true },
    ['Affordable education'],
    datasets,
    FX,
  );
  assert.equal(withFunding.find((r) => r.country === 'UK')!.budgetStatus, 'potentially_within_budget_with_funding');
  assert.equal(withFunding.find((r) => r.country === 'UK')!.budgetStatusLabel, 'Potentially within budget with funding');

  const high = buildCountryRecommendations({ ...profile, budget: 6000000 }, ['Affordable education'], datasets, FX);
  assert.equal(high.find((r) => r.country === 'Germany')!.withinBudget, true);
  assert.equal(high.find((r) => r.country === 'USA')!.withinBudget, true);
  // Germany ranks first for affordability at the low budget and at the high budget.
  assert.equal(low[0].country, 'Germany');
  assert.equal(high[0].country, 'Germany');

  // Changing only the returned country list changes the result list (no hardcoded country set).
  const subset = buildCountryRecommendations(profile, ['Affordable education'], [datasets[1]], FX);
  assert.deepEqual(subset.map((r) => r.country), ['USA']);
  assert.ok(subset[0].fitLabel.includes('partial fit') || subset[0].fitLabel === INFORMATION_UNAVAILABLE);
  assert.equal(subset[0].factorCoverage.total, 5);

  // Without live FX, no INR estimate or budget status is invented.
  const noFx = buildCountryRecommendations({ ...profile, budget: 1500000 }, ['Affordable education'], datasets, null);
  const withoutFx = noFx.find((r) => r.country === 'Germany')!;
  assert.equal(withoutFx.lowestTuitionINR, null);
  assert.equal(withoutFx.lowestTuitionText, INFORMATION_UNAVAILABLE);
  assert.equal(withoutFx.withinBudget, null);
  assert.equal(withoutFx.factors.find((f) => f.key === 'affordability')?.available, false);
});

test('country eligibility distinguishes missing info, potentially eligible and published failures', () => {
  const profile = baseProfile({
    level: "Master's",
    marks: 70,
    onboardingAnswers: { englishTest: 'IELTS', englishScore: '7.0', bachelorDegree: 'BSc', bachelorField: 'CS' },
    profileFitAnswers: {
      qualification: 'BSc',
      academicScore: '70%',
      workExperience: '',
      priorities: 'Affordability',
      englishProficiency: 'IELTS — 7.0',
    },
  });
  const withRequirements = dataset('Germany', 'EUR', 10000);
  withRequirements.programmes!.programmes = [
    programmeRow({
      id: 'p-ok',
      ielts: 'IELTS 6.5',
      admissionRequirements: 'Minimum 60% in Bachelor degree',
      subjectPrerequisites: 'Computer Science',
      entranceExams: 'Not required',
    }) as never,
    programmeRow({ id: 'p-missing' }) as never,
    programmeRow({ id: 'p-low', ielts: 'IELTS 7.5' }) as never,
  ];
  withRequirements.programmes!.ielts = ['IELTS 6.5', 'IELTS 7.5'];
  const rec = buildCountryRecommendations(profile, ['Affordable education'], [withRequirements], FX)[0];
  assert.ok(rec.programmeEligibility.summary.includes('potentially eligible'));
  assert.ok(rec.programmeEligibility.summary.includes('missing eligibility information'));
  assert.ok(rec.programmeEligibility.summary.includes('not meeting published requirements'));
  assert.equal(rec.programmeEligibility.eligible, 1);
  assert.equal(rec.programmeEligibility.missingInformation, 1);
  assert.equal(rec.programmeEligibility.doesNotMeet, 1);
});

test('live FX response validation and conversion are strict', () => {
  const fx = normaliseFxResponse({
    result: 'success',
    provider: 'https://www.exchangerate-api.com',
    base_code: 'INR',
    time_last_update_utc: 'Thu, 25 Dec 2026 00:00:00 +0000',
    rates: { INR: 1, USD: 0.012, EUR: 0.011, BAD: -1 },
  });
  assert.equal(fx.available, true);
  assert.equal(fx.base, 'INR');
  assert.ok(Math.abs(fx.rates.USD - (1 / 0.012)) < 1e-9);
  assert.equal(fx.rates.BAD, undefined);
  assert.throws(() => normaliseFxResponse({ result: 'error', base_code: 'INR', rates: {} }));
  assert.throws(() => normaliseFxResponse({ result: 'success', base_code: 'USD', rates: { INR: 84 } }));
  assert.throws(() => normaliseFxResponse({ result: 'success', base_code: 'INR', rates: { INR: 1 } }));
});

test('onboarding answers survive account-state sanitising and progress is accurate', () => {
  const p = baseProfile({ level: "Bachelor's" });
  let next = answerNext(p, 'Class 12');
  next = answer(next, 'class12Board', 'CBSE');
  const state = normalizeAccountState({ profile: next });
  assert.equal(state.profile.onboardingAnswers?.currentQualification, 'Class 12');
  assert.equal(state.profile.onboardingAnswers?.class12Board, 'CBSE');
  assert.deepEqual(getAnsweredOnboardingQuestions(next, UNKNOWN_REQUIREMENTS).map((q) => q.id), ['currentQualification', 'class12Board']);
  const progress = getOnboardingProgress(next, UNKNOWN_REQUIREMENTS);
  assert.equal(progress.total, getActiveQuestions(next, UNKNOWN_REQUIREMENTS).length);
  assert.equal(progress.answered, 2);
  assert.equal(progress.percent, Math.round((2 / progress.total) * 100));
  assert.equal(progress.complete, false);
  assert.ok(progress.unanswered.length > 0);

  // Legacy profiles keep their old route and do not get new questions.
  const legacy = baseProfile({ level: "Bachelor's", academicQualification: 'Class 12', marks: 82 });
  assert.equal(isLegacyOnboardingProfile(legacy), true);
  assert.deepEqual(getActiveQuestions(legacy, UNKNOWN_REQUIREMENTS), []);
  assert.equal(getNextJourneyStep(legacy), 'profile-fit-work');
  const rebuilt = rebuildOnboardingProfile(legacy);
  assert.equal(rebuilt, legacy);
});
