import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BACHELOR_DEGREE_OPTIONS,
  MASTER_DEGREE_OPTIONS,
  canonicalDegreeName,
  class12SubjectExamples,
  class12SubjectMarksPrompt,
  class12SubjectPrompt,
  degreeFieldExamples,
  degreeFieldLevel,
  degreeOptionsForLevel,
  graduateEntranceOptions,
  graduateEntranceScoreApplicable,
  targetDegreeForProfile,
  targetFieldOptions,
  targetFieldSelection,
  targetSpecialisationExamples,
  targetSpecialisationPlaceholder,
  targetSpecialisationQuestion,
  undergraduateEntranceOptions,
} from '../src/lib/academicDisciplines.ts';
import { UNKNOWN_REQUIREMENTS, applyOnboardingAnswer, getActiveQuestions } from '../src/lib/onboardingEngine.ts';
import {
  applyCounsellingAnswer,
  applyCounsellingEdit,
  buildCounsellingPlan,
  emptyCounsellingProfile,
  prepareCounsellingProfile,
} from '../src/lib/counsellingFlow.ts';
import { academicPrompt, answerAcademicQuestion, examPlaceholder } from '../src/lib/academicLevel.ts';
import { COURSES } from '../src/data.ts';
import { changeQuestionnaireLevel } from '../src/lib/questionnaire.ts';
import type { StudentProfile } from '../src/types.ts';

const STUDENT = { role: 'student' as const, countries: [], requirements: UNKNOWN_REQUIREMENTS, fxRates: null };

function profileWith(level: StudentProfile['level'], course: string, answers: Record<string, string> = {}): StudentProfile {
  return {
    ...emptyCounsellingProfile(),
    destination: 'India',
    level,
    course,
    onboardingAnswers: { ...answers },
  };
}

function fieldQuestion(profile: StudentProfile, id = 'bachelorField') {
  return getActiveQuestions(profile, UNKNOWN_REQUIREMENTS).find((question) => question.id === id);
}

function optionValues(question: { options?: { value: string }[] } | undefined): string[] {
  return question?.options?.map((option) => option.value) ?? [];
}

test('degree field examples follow the selected degree instead of a generic list', () => {
  const expectations: [string, string[]][] = [
    ['B.Tech', ['Computer Science', 'Information Technology', 'Mechanical Engineering', 'Civil Engineering', 'Electrical Engineering', 'Electronics & Communication']],
    ['B.E.', ['Computer Science', 'Mechanical Engineering', 'Civil Engineering']],
    ['BBA', ['Marketing', 'Finance', 'Human Resources', 'Business Analytics']],
    ['BCA', ['Computer Science', 'Information Technology', 'Data Science']],
    ['B.Com', ['Accounting', 'Finance', 'Taxation', 'Banking']],
    ['BA', ['Economics', 'English', 'Political Science', 'History', 'Psychology']],
    ['B.Sc', ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'Computer Science']],
    ['MBA', ['Finance', 'Marketing', 'Human Resource Management', 'Operations Management', 'Business Analytics']],
    ['MCA', ['Computer Science', 'Information Technology', 'Data Science', 'Artificial Intelligence']],
    ['M.Tech', ['Computer Science', 'Mechanical Engineering', 'VLSI Design', 'Robotics']],
  ];
  for (const [degree, expected] of expectations) {
    const examples = degreeFieldExamples(degree);
    assert.ok(examples.length > 0, `${degree} should have contextual examples`);
    for (const value of expected) {
      assert.ok(examples.includes(value), `${degree} examples should include ${value}, got ${examples.join(', ')}`);
    }
  }
});

test('unrelated examples never leak into a degree field question', () => {
  const leaks: [string, string[]][] = [
    ['B.Tech', ['Accounting', 'Taxation', 'Psychology', 'Pharmacology']],
    ['B.Com', ['Mechanical Engineering', 'Physics', 'Artificial Intelligence']],
    ['BA', ['Mechanical Engineering', 'Accounting', 'Pharmacology']],
    ['B.Sc', ['Marketing', 'Taxation', 'Civil Engineering']],
    ['MBA', ['Mechanical Engineering', 'Physics', 'Pharmacology']],
    ['MCA', ['Mechanical Engineering', 'Accounting', 'Pharmacology']],
    ['M.Tech', ['Accounting', 'Psychology', 'Banking']],
  ];
  for (const [degree, irrelevant] of leaks) {
    const examples = degreeFieldExamples(degree);
    for (const value of irrelevant) {
      assert.ok(!examples.includes(value), `${degree} must not offer ${value}`);
    }
  }
});

test('degree aliases resolve to the same contextual field list', () => {
  assert.equal(canonicalDegreeName('b tech'), 'B.Tech');
  assert.equal(canonicalDegreeName('B.E'), 'B.Tech');
  assert.equal(canonicalDegreeName('m. tech'), 'M.Tech');
  assert.equal(canonicalDegreeName('bcom'), 'B.Com');
  assert.equal(canonicalDegreeName('mba'), 'MBA');
  assert.deepEqual(degreeFieldExamples('b tech'), degreeFieldExamples('B.Tech'));
  assert.deepEqual(degreeFieldExamples('bcom'), degreeFieldExamples('B.Com'));
  assert.deepEqual(degreeFieldExamples('m.tech'), degreeFieldExamples('M.Tech'));
});

test('degree progression is classified as undergraduate or postgraduate', () => {
  assert.equal(degreeFieldLevel('B.Tech'), 'undergraduate');
  assert.equal(degreeFieldLevel('B.Com'), 'undergraduate');
  assert.equal(degreeFieldLevel('M.Tech'), 'postgraduate');
  assert.equal(degreeFieldLevel('MBA'), 'postgraduate');
  assert.equal(degreeFieldLevel('MCA'), 'postgraduate');
  assert.ok(BACHELOR_DEGREE_OPTIONS.includes('B.Tech'));
  assert.ok(MASTER_DEGREE_OPTIONS.includes('M.Tech'));
  assert.ok(!BACHELOR_DEGREE_OPTIONS.includes('M.Tech'));
});

test('unknown degrees degrade to a free-text field question without misleading options', () => {
  const unknown = 'Bachelor of Fine Arts';
  assert.deepEqual(degreeFieldExamples(unknown), []);
  const profile = profileWith("Master's", 'Arts', { bachelorDegree: unknown });
  const question = fieldQuestion(profile);
  assert.ok(question);
  assert.equal(question.type, 'text');
  assert.equal(question.options, undefined);
  assert.ok(!/Computer Science|Commerce|Economics/.test(question.prompt));
});

test('master pathway asks for the field of the recorded bachelor degree', () => {
  for (const degree of ['B.Tech', 'B.Com', 'BBA', 'BA', 'B.Sc', 'BCA', 'MBA']) {
    const profile = profileWith("Master's", 'Computer Science', { bachelorDegree: degree });
    const question = fieldQuestion(profile);
    assert.ok(question, `field question should be active for ${degree}`);
    assert.equal(question.type, 'single', `${degree} should use contextual chips`);
    assert.deepEqual(optionValues(question), degreeFieldExamples(degree), `${degree} chips must match its field examples`);
    assert.ok(question.prompt.includes(degreeFieldExamples(degree)[0]), `${degree} prompt should preview its own examples`);
    if (degree === 'B.Tech') {
      assert.ok(!/Commerce, Economics/.test(question.prompt));
      assert.ok(!optionValues(question).includes('Accounting'));
    }
  }
});

test('answering or changing the degree rebuilds dependent field options', () => {
  let profile = profileWith("Master's", 'Computer Science', { bachelorDegree: 'B.Tech', bachelorField: 'Mechanical Engineering' });
  assert.equal(fieldQuestion(profile)?.type, 'single');

  const changed = applyOnboardingAnswer(profile, 'bachelorDegree', 'B.Com', UNKNOWN_REQUIREMENTS);
  assert.equal(changed.ok, true);
  if (!changed.ok) return;
  profile = changed.profile;
  assert.equal(profile.onboardingAnswers?.bachelorField, undefined, 'stale Mechanical Engineering answer must be cleared');
  const question = fieldQuestion(profile);
  assert.deepEqual(optionValues(question), degreeFieldExamples('B.Com'));
  assert.ok(!optionValues(question).includes('Mechanical Engineering'));

  const answered = applyOnboardingAnswer(profile, 'bachelorField', 'Taxation', UNKNOWN_REQUIREMENTS);
  assert.equal(answered.ok, true);
  if (!answered.ok) return;
  assert.equal(answered.profile.academicDetails?.specialization, 'Taxation');
});

test('undergraduate entrance options match destination and course', () => {
  const cases: [string, string, string[]][] = [
    ['India', 'Engineering', ['JEE Main', 'JEE Advanced']],
    ['India', 'Computer Science', ['JEE Main']],
    ['India', 'Medical', ['NEET']],
    ['India', 'Law', ['CLAT']],
    ['India', 'Management', ['CUET', 'IPMAT']],
    ['India', 'Arts', ['CUET']],
    ['Abroad', 'Engineering', ['SAT', 'ACT']],
    ['Both', 'Commerce', ['SAT', 'CUET']],
  ];
  for (const [destination, course, expected] of cases) {
    const options = undergraduateEntranceOptions(destination, course);
    for (const value of expected) assert.ok(options.includes(value), `${destination}/${course} should include ${value}`);
  }
  assert.ok(!undergraduateEntranceOptions('Abroad', 'Engineering').includes('JEE Main'));
  assert.ok(!undergraduateEntranceOptions('India', 'Medical').includes('CLAT'));
  assert.ok(undergraduateEntranceOptions('Abroad', 'Medical').includes('UCAT'));
  assert.ok(undergraduateEntranceOptions('Abroad', 'Law').includes('LNAT'));
});

test('graduate entrance options match the target programme', () => {
  assert.deepEqual(
    graduateEntranceOptions('MBA', 'Management', 'India').filter((option) => option.endsWith('taken')),
    ['CAT taken', 'GMAT taken', 'GRE taken'],
  );
  assert.ok(graduateEntranceOptions("Master's", 'Computer Science', 'India').includes('GATE taken'));
  assert.ok(!graduateEntranceOptions("Master's", 'Computer Science', 'India').includes('CAT taken'));
  assert.ok(graduateEntranceOptions("Master's", 'Computer Science', 'Abroad').includes('GRE taken'));
  assert.ok(graduateEntranceOptions("Master's", 'Medical', 'Abroad').includes('MCAT taken'));
  assert.ok(graduateEntranceOptions("Master's", 'Law', 'Abroad').includes('LSAT taken'));
  assert.ok(!graduateEntranceOptions("Master's", 'Computer Science', 'Abroad').includes('GATE taken'));
  assert.equal(graduateEntranceScoreApplicable('Not taken yet'), false);
  assert.equal(graduateEntranceScoreApplicable('GATE taken'), true);
});

test('bachelor pathway asks the entrance question only after a current qualification', () => {
  const profile = profileWith("Bachelor's", 'Engineering', { currentQualification: 'Class 12' });
  const question = getActiveQuestions(profile, UNKNOWN_REQUIREMENTS).find((item) => item.id === 'entranceExam');
  assert.ok(question);
  assert.deepEqual(optionValues(question), undergraduateEntranceOptions('India', 'Engineering'));
  assert.ok(!optionValues(question).includes('NEET'));

  const medical = getActiveQuestions(profileWith("Bachelor's", 'Medical', { currentQualification: 'Class 12' }), UNKNOWN_REQUIREMENTS)
    .find((item) => item.id === 'entranceExam');
  assert.deepEqual(optionValues(medical), undergraduateEntranceOptions('India', 'Medical'));
});

test('counselling specialisation question follows level and course', () => {
  const cases: [StudentProfile['level'], string, string[], string[]][] = [
    ['MBA', 'Management', ['Finance', 'Marketing', 'Human Resource Management', 'Operations Management'], ['Artificial Intelligence', 'Physics']],
    ["Master's", 'Computer Science', ['Artificial Intelligence', 'Machine Learning', 'Data Science'], ['Accounting', 'Mechanical Engineering']],
    ["Master's", 'Commerce', ['Accounting', 'Finance', 'Taxation'], ['Artificial Intelligence', 'Pharmacology']],
    ["Bachelor's", 'Arts', ['Economics', 'English', 'Psychology'], ['Mechanical Engineering', 'Pharmacology']],
    ['PhD', 'Science', ['Physics', 'Chemistry', 'Mathematics'], ['Marketing', 'Banking']],
    ['Other', 'Other', [], ['Artificial Intelligence', 'Accounting']],
  ];
  for (const [level, course, expected, irrelevant] of cases) {
    const profile = { ...profileWith(level, course), destination: 'India' as const };
    const step = buildCounsellingPlan(profile, STUDENT).find((item) => item.id === 'flow:specialization');
    assert.ok(step, `specialisation step should exist for ${level}/${course}`);
    const values = optionValues(step);
    for (const value of expected) assert.ok(values.includes(value), `${level}/${course} should offer ${value}`);
    for (const value of irrelevant) assert.ok(!values.includes(value), `${level}/${course} must not offer ${value}`);
    assert.ok(!/Commerce, Economics/.test(step.question));
    assert.equal(step.placeholder, targetSpecialisationPlaceholder(level, course));
  }
});

test('changing programme level changes the dependent specialisation options', () => {
  const profile = { ...profileWith("Master's", 'Computer Science'), destination: 'India' as const };
  const masterStep = buildCounsellingPlan(profile, STUDENT).find((item) => item.id === 'flow:specialization');
  assert.ok(optionValues(masterStep).includes('Artificial Intelligence'));

  const switched = { ...profile, level: 'MBA' as const, course: 'Management' };
  const mbaStep = buildCounsellingPlan(switched, STUDENT).find((item) => item.id === 'flow:specialization');
  assert.ok(optionValues(mbaStep).includes('Finance'));
  assert.ok(!optionValues(mbaStep).includes('Artificial Intelligence'));
});

test('specialisation wording helper keeps a stable, contextual prompt', () => {
  assert.ok(targetSpecialisationQuestion("Master's", 'Computer Science').includes('Artificial Intelligence'));
  assert.ok(targetSpecialisationQuestion('MBA', 'Management').includes('MBA'));
  assert.deepEqual(targetSpecialisationExamples('Other', 'Other'), []);
  assert.ok(!targetSpecialisationQuestion('Other', 'Other').includes('For example'));
});


test('Class 12 subject examples follow the chosen stream', () => {
  assert.ok(class12SubjectPrompt('Science').includes('Physics'));
  assert.ok(class12SubjectPrompt('Commerce').includes('Accountancy'));
  assert.ok(!class12SubjectPrompt('Commerce').includes('Physics'));
  assert.ok(class12SubjectPrompt('Arts / Humanities').includes('Political Science'));
  assert.ok(!class12SubjectPrompt('Arts / Humanities').includes('Accountancy'));
  assert.ok(class12SubjectMarksPrompt('Commerce').includes('Accountancy'));
  assert.ok(!class12SubjectMarksPrompt('Commerce').includes('Physics'));
  assert.deepEqual(class12SubjectExamples(''), []);
  assert.ok(!class12SubjectPrompt('').includes('For example'));
});

test('entrance-exam placeholders avoid unrelated tests', () => {
  assert.ok(examPlaceholder("Bachelor's", 'Engineering').includes('JEE'));
  assert.ok(!examPlaceholder("Bachelor's", 'Engineering').includes('NEET'));
  assert.ok(examPlaceholder("Bachelor's", 'Medical').includes('NEET'));
  assert.ok(examPlaceholder("Bachelor's", 'Law').includes('CLAT'));
  assert.ok(examPlaceholder("Master's", 'Computer Science').includes('GATE'));
  assert.ok(!examPlaceholder("Master's", 'Computer Science').includes('CAT'));
  assert.ok(examPlaceholder('MBA', 'Management').includes('CAT'));
});

function applyStep(profile: StudentProfile, stepId: string, value: string): StudentProfile {
  const result = applyCounsellingAnswer(profile, stepId, { value }, STUDENT);
  assert.equal(result.ok, true, result.ok ? '' : result.error);
  assert.ok(result.ok);
  return result.profile;
}

test('editing the degree in the counselling flow reopens the field question with new options', () => {
  let profile = { ...profileWith("Master's", 'Computer Science'), destination: 'India' as const };
  profile = applyStep(profile, 'flow:onboarding:bachelorDegree', 'B.Tech');
  profile = applyStep(profile, 'flow:onboarding:bachelorField', 'Mechanical Engineering');

  const edit = applyCounsellingEdit(profile, 'flow:onboarding:bachelorDegree', { value: 'B.Com' }, STUDENT);
  assert.equal(edit.ok, true);
  if (!edit.ok) return;
  assert.equal(edit.profile.onboardingAnswers?.bachelorField, undefined);
  assert.ok(edit.clearedStepIds.includes('flow:onboarding:bachelorField'));

  const field = buildCounsellingPlan(edit.profile, STUDENT).find((step) => step.id === 'flow:onboarding:bachelorField');
  assert.ok(field);
  const values = optionValues(field);
  assert.ok(values.includes('Accounting'));
  assert.ok(!values.includes('Mechanical Engineering'));
});

test('editing the course clears an unrelated specialisation and rebuilds its chips', () => {
  let profile = { ...profileWith("Master's", 'Computer Science'), destination: 'India' as const };
  profile = applyStep(profile, 'flow:specialization', 'Artificial Intelligence');
  assert.equal(profile.specialization, 'Artificial Intelligence');

  const edited = applyCounsellingEdit(profile, 'flow:course', { value: 'Commerce' }, STUDENT);
  assert.equal(edited.ok, true);
  if (!edited.ok) return;
  assert.equal(edited.profile.specialization, '');
  const step = buildCounsellingPlan(edited.profile, STUDENT).find((item) => item.id === 'flow:specialization');
  const values = optionValues(step);
  assert.ok(values.includes('Accounting'));
  assert.ok(!values.includes('Artificial Intelligence'));
});


test('legacy academic prompt chips and examples follow the recorded degree', () => {
  const cases: [StudentProfile['level'], string, string, string, string[]][] = [
    ["Bachelor's", 'B.Tech', 'Engineering', 'Computer Science', ['Accounting', 'Psychology']],
    ["Bachelor's", 'B.Com', 'Commerce', 'Accounting', ['Mechanical Engineering', 'Physics']],
    ["Bachelor's", 'BBA', 'Management', 'Marketing', ['Physics', 'Pharmacology']],
    ["Bachelor's", 'BA', 'Arts', 'Political Science', ['Mechanical Engineering', 'Taxation']],
    ["Bachelor's", 'BSc', 'Science', 'Physics', ['Marketing', 'Banking']],
    ["Master's", 'M.Tech', 'Engineering', 'Computer Science', ['Accounting', 'Psychology']],
    ["Master's", 'MCA', 'Computer Science', 'Computer Science', ['Taxation', 'Civil Engineering']],
  ];
  for (const [level, degree, course, expected, irrelevant] of cases) {
    const profile: StudentProfile = {
      ...emptyCounsellingProfile(),
      level,
      course,
      academicQualification: degree,
      academicDetails: { degreeName: degree },
    };
    const prompt = academicPrompt(profile, 'specialization');
    const chips = prompt.chips.map((chip) => chip.value);
    assert.ok(chips.includes(expected), `${degree} prompt should include ${expected}`);
    for (const value of irrelevant) assert.ok(!chips.includes(value), `${degree} prompt must not include ${value}`);
    assert.ok(prompt.question.includes(expected), `${degree} prompt wording should preview ${expected}`);
    assert.ok(prompt.input?.placeholder?.includes(expected), `${degree} placeholder should be contextual`);
  }
});


test('every supported degree and course has a deliberate, non-mixed example list', () => {
  for (const degree of BACHELOR_DEGREE_OPTIONS) {
    if (degree === 'Other') {
      assert.deepEqual(degreeFieldExamples(degree), []);
      continue;
    }
    assert.ok(degreeFieldExamples(degree).length > 0, `${degree} needs contextual field examples`);
    assert.equal(degreeFieldLevel(degree), 'undergraduate', `${degree} is an undergraduate degree`);
  }
  for (const degree of MASTER_DEGREE_OPTIONS) {
    if (degree === 'Other') {
      assert.deepEqual(degreeFieldExamples(degree), []);
      continue;
    }
    assert.ok(degreeFieldExamples(degree).length > 0, `${degree} needs contextual field examples`);
    assert.equal(degreeFieldLevel(degree), 'postgraduate', `${degree} is a postgraduate degree`);
  }
  for (const course of COURSES) {
    const examples = targetSpecialisationExamples("Master's", course);
    if (course === 'Other') assert.deepEqual(examples, []);
    else assert.ok(examples.length > 0, `${course} needs contextual specialisation examples`);
  }
});


test('switching programme level replaces dependent academic questions', () => {
  const bachelor = profileWith("Bachelor's", 'Engineering', { currentQualification: 'Class 12' });
  const before = getActiveQuestions(bachelor, UNKNOWN_REQUIREMENTS).map((question) => question.id);
  assert.ok(before.includes('class12Board'));
  assert.ok(before.includes('entranceExam'));

  const master = { ...bachelor, level: "Master's" as const };
  const after = getActiveQuestions(master, UNKNOWN_REQUIREMENTS).map((question) => question.id);
  assert.ok(after.includes('bachelorDegree'));
  assert.ok(after.includes('bachelorField'));
  assert.ok(after.includes('greGmatStatus'));
  assert.ok(!after.includes('class12Board'));
  assert.ok(!after.includes('entranceExam'));
});

test('unsupported qualifications ask open questions without curated options', () => {
  const profile = profileWith('Other', 'Other', { currentQualificationOther: 'Vocational certificate' });
  const questions = getActiveQuestions(profile, UNKNOWN_REQUIREMENTS);
  assert.ok(questions.length > 0);
  assert.ok(!questions.some((question) => question.id === 'bachelorDegree'));
  assert.ok(!questions.some((question) => question.id === 'greGmatStatus'));
  const generic = questions.find((question) => question.id === 'currentQualificationOther');
  assert.ok(generic);
  assert.equal(generic.type, 'text');
  assert.equal(generic.options, undefined);
});


test('editing a parent answer clears only its dependent follow-ups', () => {
  let profile = profileWith("Bachelor's", 'Engineering', {
    currentQualification: 'Class 12',
    class12Stream: 'Science',
    class12Subjects: 'Physics, Chemistry, Mathematics',
    class12SubjectMarks: 'Maths 95, Physics 90',
    entranceExam: 'JEE Main',
    entranceExamScore: '95',
  });
  const stream = applyOnboardingAnswer(profile, 'class12Stream', 'Commerce', UNKNOWN_REQUIREMENTS);
  assert.equal(stream.ok, true);
  if (!stream.ok) return;
  profile = stream.profile;
  assert.equal(profile.onboardingAnswers?.class12Subjects, undefined);
  assert.equal(profile.onboardingAnswers?.class12SubjectMarks, undefined);

  const entrance = applyOnboardingAnswer(profile, 'entranceExam', 'Not taken yet', UNKNOWN_REQUIREMENTS);
  assert.equal(entrance.ok, true);
  if (!entrance.ok) return;
  assert.equal(entrance.profile.onboardingAnswers?.entranceExamScore, undefined);

  let master = profileWith("Master's", 'Computer Science', {
    bachelorDegree: 'B.Tech',
    greGmatStatus: 'GATE taken',
    greGmatScore: '650',
    englishTest: 'IELTS',
    englishScore: '7.0',
  });
  const status = applyOnboardingAnswer(master, 'greGmatStatus', 'Not taken yet', UNKNOWN_REQUIREMENTS);
  assert.equal(status.ok, true);
  if (!status.ok) return;
  assert.equal(status.profile.onboardingAnswers?.greGmatScore, undefined);
  master = status.profile;
  const english = applyOnboardingAnswer(master, 'englishTest', 'TOEFL', UNKNOWN_REQUIREMENTS);
  assert.equal(english.ok, true);
  if (!english.ok) return;
  assert.equal(english.profile.onboardingAnswers?.englishScore, undefined);
});


test('editing a legacy degree name clears the old discipline and rebuilds examples', () => {
  const profile: StudentProfile = {
    ...emptyCounsellingProfile(),
    level: "Bachelor's",
    course: 'Engineering',
    academicQualification: 'B.Tech',
    academicDetails: { degreeName: 'B.Tech', specialization: 'Mechanical Engineering' },
  };
  const result = answerAcademicQuestion(profile, 'degreeName', 'B.Com');
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.profile.academicDetails?.specialization, undefined);
  const prompt = academicPrompt(result.profile, 'specialization');
  assert.ok(prompt.chips.some((chip) => chip.value === 'Accounting'));
  assert.ok(!prompt.chips.some((chip) => chip.value === 'Mechanical Engineering'));
});


test('switching into or out of MBA clears an unrelated course and specialisation', () => {
  const master = { ...profileWith("Master's", 'Computer Science'), specialization: 'Artificial Intelligence' };
  const mba = changeQuestionnaireLevel(master, 'MBA');
  assert.equal(mba.level, 'MBA');
  assert.equal(mba.course, '');
  assert.equal(mba.specialization, '');

  const back = changeQuestionnaireLevel({ ...mba, course: 'Management', specialization: 'Finance' }, "Master's");
  assert.equal(back.course, '');
  assert.equal(back.specialization, '');

  const sameTrack = changeQuestionnaireLevel(master, 'PhD');
  assert.equal(sameTrack.course, 'Computer Science');
  assert.equal(sameTrack.specialization, 'Artificial Intelligence');
});


// ---------------------------------------------------------------------------
// Course/field options must follow the target degree in every counselling
// entry point, not only in the later specialisation question.
// ---------------------------------------------------------------------------

const MBA_FIELD_LIST = [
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

function optionValuesFor(profile: StudentProfile, stepId: string): string[] {
  const step = buildCounsellingPlan(profile, STUDENT).find((item) => item.id === stepId);
  return step?.options?.map((option) => option.value) ?? [];
}

test('an MBA pathway shows MBA specialisations as the course/field choices', () => {
  let profile = { ...emptyCounsellingProfile(), studentName: 'Asha Rao', destination: 'India' as const };
  const levelResult = applyCounsellingAnswer(profile, 'flow:level', { value: 'MBA' }, STUDENT);
  assert.equal(levelResult.ok, true);
  if (!levelResult.ok) return;
  profile = levelResult.profile;
  const step = buildCounsellingPlan(profile, STUDENT).find((item) => item.id === 'flow:course');
  assert.equal(step?.id, 'flow:course');
  assert.equal(step?.allowCustom, true, 'the twelfth MBA option is a custom answer');
  const values = step?.options?.map((option) => option.value) ?? [];
  for (const field of MBA_FIELD_LIST) assert.ok(values.includes(field), `MBA should offer ${field}`);
  for (const generic of ['Engineering', 'Computer Science', 'Medical', 'Arts']) {
    assert.equal(values.includes(generic), false, `MBA must not offer ${generic}`);
  }

  const applied = applyCounsellingAnswer(profile, 'flow:course', { value: 'Finance' }, STUDENT);
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  assert.equal(applied.profile.course, 'Management');
  assert.equal(applied.profile.specialization, 'Finance');
  assert.equal(applied.profile.specializationSkipped, false);
});

test('MBA custom fields still work and map onto the existing API course', () => {
  let profile = { ...emptyCounsellingProfile(), studentName: 'Asha Rao', destination: 'India' as const, level: 'MBA' as const };
  const applied = applyCounsellingAnswer(profile, 'flow:course', { value: 'FinTech' }, STUDENT);
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  assert.equal(applied.profile.course, 'Management');
  assert.equal(applied.profile.specialization, 'FinTech', 'a custom answer stays in the separate specialisation field');
});

test('a B.Tech pathway never shows MBA or commerce specialisations', () => {
  let profile = { ...emptyCounsellingProfile(), studentName: 'Asha Rao', destination: 'India' as const };
  let result = applyCounsellingAnswer(profile, 'flow:level', { value: "Bachelor's" }, STUDENT);
  assert.equal(result.ok, true); if (!result.ok) return; profile = result.profile;

  const degreeStep = buildCounsellingPlan(profile, STUDENT).find((item) => item.id === 'flow:degree');
  assert.equal(degreeStep?.id, 'flow:degree');
  assert.ok(degreeStep?.options?.some((option) => option.value === 'B.Tech'));
  assert.ok(degreeStep?.options?.some((option) => option.value === 'B.Com'));
  assert.equal(degreeStep?.options?.some((option) => option.value === 'MBBS'), false, 'MBBS is not a Bachelor\'s degree option');
  assert.equal(degreeStep?.options?.some((option) => option.value === 'MBA'), false, 'MBA is its own level');

  result = applyCounsellingAnswer(profile, 'flow:degree', { value: 'B.Tech' }, STUDENT);
  assert.equal(result.ok, true); if (!result.ok) return; profile = result.profile;
  const fieldStep = buildCounsellingPlan(profile, STUDENT).find((item) => item.id === 'flow:course');
  assert.equal(fieldStep?.id, 'flow:course');
  const values = fieldStep?.options?.map((option) => option.value) ?? [];
  for (const engineering of ['Computer Science', 'Information Technology', 'Mechanical Engineering', 'Civil Engineering', 'Electrical Engineering']) {
    assert.ok(values.includes(engineering), `B.Tech should offer ${engineering}`);
  }
  for (const unrelated of ['Finance', 'Marketing', 'Accounting', 'Taxation', 'General Medicine', 'Corporate Law']) {
    assert.equal(values.includes(unrelated), false, `B.Tech must not offer ${unrelated}`);
  }

  result = applyCounsellingAnswer(profile, 'flow:course', { value: 'Mechanical Engineering' }, STUDENT);
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.profile.course, 'Engineering');
  assert.equal(result.profile.specialization, 'Mechanical Engineering');
});

test('B.Com shows commerce and accounting fields, not engineering branches', () => {
  let profile = { ...emptyCounsellingProfile(), studentName: 'Asha Rao', destination: 'India' as const, level: "Bachelor's" as const, programmeName: 'B.Com' };
  const step = buildCounsellingPlan(profile, STUDENT).find((item) => item.id === 'flow:course');
  assert.equal(step?.id, 'flow:course');
  const values = step?.options?.map((option) => option.value) ?? [];
  for (const commerce of ['Accounting', 'Finance', 'Taxation', 'Banking']) {
    assert.ok(values.includes(commerce), `B.Com should offer ${commerce}`);
  }
  for (const engineering of ['Mechanical Engineering', 'Civil Engineering', 'Computer Science', 'Electrical Engineering']) {
    assert.equal(values.includes(engineering), false, `B.Com must not offer ${engineering}`);
  }
  const applied = applyCounsellingAnswer(profile, 'flow:course', { value: 'Accounting' }, STUDENT);
  assert.equal(applied.ok, true);
  if (applied.ok) {
    assert.equal(applied.profile.course, 'Commerce');
    assert.equal(applied.profile.specialization, 'Accounting');
  }
});

test('every supported degree gets relevant field options and the correct API category', () => {
  const cases: [string, string, string, string[]][] = [
    ["Bachelor's", 'BBA', 'Management', ['Marketing', 'Finance']],
    ["Bachelor's", 'BCA', 'Computer Science', ['Computer Science', 'Data Science']],
    ["Bachelor's", 'BA', 'Arts', ['Economics', 'Psychology']],
    ["Bachelor's", 'BSc', 'Science', ['Physics', 'Chemistry']],
    ["Bachelor's", 'LLB', 'Law', ['Corporate Law', 'Criminal Law']],
    ["Master's", 'M.Tech', 'Engineering', ['Computer Science', 'Mechanical Engineering']],
    ["Master's", 'MCA', 'Computer Science', ['Data Science', 'Artificial Intelligence']],
    ["Master's", 'MSc', 'Science', ['Physics', 'Statistics']],
    ["Master's", 'MA', 'Arts', ['Economics', 'English']],
    ["Master's", 'M.Com', 'Commerce', ['Accounting', 'Taxation']],
    ["Master's", 'LLM', 'Law', ['Corporate Law', 'International Law']],
  ];
  for (const [level, degree, category, expected] of cases) {
    assert.equal(targetDegreeForProfile(level, degree), degree);
    const options = targetFieldOptions(level, degree);
    assert.ok(options.length > 0, `${degree} should have field options`);
    for (const field of expected) assert.ok(options.some((option) => option.value === field), `${degree} should offer ${field}`);
    assert.ok(options.every((option) => option.course === category), `${degree} should map to ${category}`);
    const selection = targetFieldSelection(level, degree, expected[0]);
    assert.deepEqual(selection, { course: category, specialization: expected[0] });
  }
});

test('changing the degree clears the old course and specialisation before rebuilding the field list', () => {
  let profile = {
    ...emptyCounsellingProfile(),
    studentName: 'Asha Rao',
    destination: 'India' as const,
    level: "Bachelor's" as const,
    programmeName: 'B.Tech',
    course: 'Engineering' as const,
    specialization: 'Mechanical Engineering',
  };
  const edited = applyCounsellingEdit(profile, 'flow:degree', { value: 'B.Com' }, STUDENT);
  assert.equal(edited.ok, true);
  if (!edited.ok) return;
  assert.equal(edited.profile.programmeName, 'B.Com');
  assert.equal(edited.profile.course, '');
  assert.equal(edited.profile.specialization, '');
  assert.ok(edited.clearedStepIds.includes('flow:course'));
  assert.equal(edited.nextStepId, 'flow:course');
  const values = optionValuesFor(edited.profile, 'flow:course');
  assert.ok(values.includes('Accounting'));
  assert.equal(values.includes('Mechanical Engineering'), false);
});

test('stored legacy MBA/engineering selections are normalised, not merely hidden', () => {
  const prepared = prepareCounsellingProfile({
    ...emptyCounsellingProfile(),
    level: 'MBA',
    course: 'Engineering',
    specialization: 'Mechanical Engineering',
  });
  assert.equal(prepared.level, 'MBA');
  assert.equal(prepared.course, '');
  assert.equal(prepared.specialization, '');

  const withoutCourse = prepareCounsellingProfile({
    ...emptyCounsellingProfile(),
    level: 'MBA',
    course: '',
    specialization: 'Finance',
  });
  assert.equal(withoutCourse.course, 'Management', 'the API subject is restored from the degree');
  assert.equal(withoutCourse.specialization, 'Finance');
});


test('a saved B.Tech Computer Science field survives reload without reopening the course questions', () => {
  const prepared = prepareCounsellingProfile({
    ...emptyCounsellingProfile(),
    destination: 'India',
    level: "Bachelor's",
    programmeName: 'B.Tech',
    course: 'Engineering',
    specialization: 'Computer Science',
  });
  assert.equal(prepared.course, 'Engineering');
  assert.equal(prepared.specialization, 'Computer Science', 'Computer Science is a valid B.Tech field, not a stale broad category');
  const plan = buildCounsellingPlan(prepared, STUDENT);
  assert.equal(plan.find((step) => step.id === 'flow:course')?.isAnswered(prepared), true);
  assert.equal(plan.find((step) => step.id === 'flow:specialization')?.isAnswered(prepared), true);
});

test('MBBS is absent from every Bachelor\'s degree choice while other degrees remain', () => {
  const profile: StudentProfile = {
    ...emptyCounsellingProfile(),
    studentName: 'Asha Rao',
    destination: 'India',
    level: "Bachelor's",
  };
  const fallback = [...BACHELOR_DEGREE_OPTIONS];
  assert.equal(fallback.includes('MBBS'), false, 'the shared fallback list must not include MBBS');
  assert.equal(degreeOptionsForLevel("Bachelor's").includes('MBBS'), false, 'the degree selector must not include MBBS');
  assert.equal(degreeOptionsForLevel("Master's").includes('MBBS'), false, 'the Master\'s selector must not include MBBS');

  const degreeStep = buildCounsellingPlan(profile, STUDENT).find((item) => item.id === 'flow:degree');
  assert.equal(degreeStep?.id, 'flow:degree');
  assert.equal(degreeStep?.options?.some((option) => option.value === 'MBBS'), false, 'the counselling and editing step must not include MBBS');
  for (const degree of ['B.Tech', 'B.Com', 'BBA', 'BCA']) {
    assert.ok(degreeStep?.options?.some((option) => option.value === degree), `${degree} must remain selectable`);
  }
  assert.equal(degreeStep?.options?.some((option) => option.value === 'B.Pharm'), true, 'other medical degrees must remain selectable');
});

test('the degree selector is available only where a level really has multiple degrees', () => {
  assert.deepEqual(degreeOptionsForLevel("Bachelor's"), [...BACHELOR_DEGREE_OPTIONS]);
  assert.deepEqual(degreeOptionsForLevel("Master's"), [...MASTER_DEGREE_OPTIONS]);
  assert.deepEqual(degreeOptionsForLevel('MBA'), ['MBA']);
  assert.deepEqual(degreeOptionsForLevel('PhD'), []);
});
