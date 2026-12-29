import assert from 'node:assert/strict';
import test from 'node:test';
import {
  academicPrompt,
  academicRoute,
  academicScoreLabel,
  academicStage,
  answerAcademicQuestion,
  getAcademicQuestionPlan,
  getNextAcademicQuestion,
  isAcademicQualificationComplete,
  levelForProgrammeName,
  isOptionalAcademicField,
  isPostgraduateLevel,
  programmeEducationLevel,
  qualificationOptions,
  type AcademicField,
  type AcademicFlowOptions,
} from '../src/lib/academicLevel.ts';
import { getNextJourneyStep } from '../src/lib/journey.ts';
import { EMPTY_PROFILE_FIT_ANSWERS } from '../src/lib/valueFirst.ts';
import type { StudentProfile } from '../src/types.ts';

function readyProfile(level: StudentProfile['level']): StudentProfile {
  return {
    destination: 'India',
    location: 'Delhi',
    level,
    course: 'Management',
    specialization: '',
    specializationSkipped: true,
    academicQualification: '',
    qualificationSkipped: false,
    budgetSkipped: true,
    budget: '',
    budgetCurrency: 'INR',
    totalBudget: '',
    hostelBudget: '',
    needsScholarship: false,
    marks: '',
    marksUploaded: false,
    extractedMarks: '',
    marksVerified: false,
    accommodation: '',
    examName: '',
    passingYear: '',
    entranceScore: '',
    studentName: '',
    studentEmail: '',
    phone: '',
    services: [],
    servicesCompleted: true,
    profileFitAnswers: { ...EMPTY_PROFILE_FIT_ANSWERS },
  };
}

function answer(profile: StudentProfile, field: AcademicField, value: string, options: AcademicFlowOptions = {}) {
  const result = answerAcademicQuestion(profile, field, value, options);
  assert.equal(result.ok, true, result.error ?? `Could not answer ${field}`);
  assert.ok(result.profile);
  return result.profile;
}

function answerAll(
  profile: StudentProfile,
  steps: [AcademicField, string][],
  options: AcademicFlowOptions = {},
): StudentProfile {
  let next = profile;
  for (const [field, value] of steps) {
    assert.equal(getNextAcademicQuestion(next, options), field);
    next = answer(next, field, value, options);
  }
  return next;
}

test('programme levels are resolved dynamically, including all common postgraduate and doctoral names', () => {
  for (const programme of ['MBA', 'MCA', 'M.Tech', 'MA', 'MSc', "Master's", 'PG Diploma']) {
    assert.equal(academicStage(programme), 'postgraduate', programme);
    assert.equal(isPostgraduateLevel(programme), true, programme);
    assert.equal(programmeEducationLevel(programme), "Master's", programme);
  }
  for (const programme of ['PhD', 'Ph.D.', 'Doctorate']) {
    assert.equal(academicStage(programme), 'doctoral', programme);
    assert.equal(programmeEducationLevel(programme), 'PhD', programme);
  }
  for (const programme of ['B.Tech', 'BBA', 'BCA', 'BA', 'BSc', "Bachelor's", 'Diploma']) {
    assert.equal(academicStage(programme), 'undergraduate', programme);
    assert.equal(isPostgraduateLevel(programme), false, programme);
    assert.equal(programmeEducationLevel(programme), "Bachelor's", programme);
  }
});

test('named programmes under Other resolve to the right programme level', () => {
  assert.equal(levelForProgrammeName('MCA'), "Master's");
  assert.equal(levelForProgrammeName('PG Diploma'), 'PG Diploma');
  assert.equal(levelForProgrammeName('PGDM'), 'PG Diploma');
  assert.equal(levelForProgrammeName('MBA'), 'MBA');
  assert.equal(levelForProgrammeName('BBA'), "Bachelor's");
  assert.equal(levelForProgrammeName('Diploma'), 'Diploma');
  assert.equal(levelForProgrammeName('PhD'), 'PhD');
  assert.equal(levelForProgrammeName('Interior design'), 'Other');
});

test('qualification choices never offer Class 12 or a diploma as a postgraduate entry qualification', () => {
  for (const level of ['MBA', "Master's", 'PG Diploma', 'MCA', 'M.Tech', 'MA', 'MSc']) {
    const options = qualificationOptions(level).map((option) => option.value);
    assert.ok(options.includes('B.Tech') || options.includes('BBA') || options.includes('B.Com'));
    assert.equal(options.some((value) => /class 12|diploma/i.test(value)), false, level);
  }
  const doctoral = qualificationOptions('PhD').map((option) => option.value);
  assert.ok(doctoral.includes('M.Tech'));
  assert.ok(doctoral.includes('MSc'));
  assert.equal(doctoral.some((value) => /class 12|diploma/i.test(value)), false);

  const undergraduate = qualificationOptions("Bachelor's").map((option) => option.value);
  assert.ok(undergraduate.includes('Class 12'));
  assert.ok(undergraduate.includes('Diploma'));
});

test('MBA asks for Bachelor\'s degree details and never asks Class 12 or diploma questions', () => {
  let profile = readyProfile('MBA');
  assert.equal(getNextJourneyStep(profile), 'qualification');
  assert.equal(getNextAcademicQuestion(profile), 'qualification');

  const primary = academicPrompt(profile, 'qualification');
  assert.equal(primary.question, "Most MBA programmes require a completed Bachelor's degree. To understand your eligibility, please tell me about your previous qualification.");
  assert.equal(primary.chips.some((chip) => /class 12|diploma/i.test(chip.value)), false);

  const rejected = answerAcademicQuestion(profile, 'qualification', 'Class 12');
  assert.equal(rejected.ok, false);
  assert.match(rejected.error ?? '', /Bachelor's degree/i);

  profile = answer(profile, 'qualification', 'B.Tech');
  const plan = getAcademicQuestionPlan(profile);
  // The previous degree only needs its completion year; the awarding
  // university and completed/pursuing status are no longer asked for PG.
  assert.deepEqual(plan, ['graduationYear', 'percentageOrCgpa', 'specialization']);
  assert.equal(plan.includes('institution'), false);
  assert.equal(plan.includes('graduationStatus'), false);
  for (const field of plan) {
    const prompt = academicPrompt(profile, field);
    assert.doesNotMatch(`${prompt.question} ${prompt.label}`, /Class 12|Class 10|Diploma/i, field);
    assert.match(`${prompt.question} ${prompt.label}`, /Bachelor's degree|undergraduate/i, field);
  }
  const yearPrompt = academicPrompt(profile, 'graduationYear');
  assert.equal(yearPrompt.question, "In which year was your Bachelor's degree completed, or when do you expect to complete it?");
  assert.equal(yearPrompt.input?.placeholder, 'e.g. 2025');

  const completed = answerAll(profile, [
    ['graduationYear', '2025'],
    ['percentageOrCgpa', '82%'],
    ['specialization', 'Computer Science'],
  ]);
  assert.equal(isAcademicQualificationComplete(completed), true);
  assert.equal(completed.academicQualification, 'B.Tech');
  assert.equal(completed.academicDetails?.degreeName, 'B.Tech');
  assert.equal(completed.academicDetails?.qualification, "Bachelor's Degree");
  assert.equal(completed.academicDetails?.universityBoard, undefined);
  assert.equal(completed.academicDetails?.graduationStatus, undefined);
  assert.equal(completed.academicDetails?.graduationYear, '2025');
  assert.equal(completed.academicDetails?.percentageOrCgpa, '82%');
  assert.equal(completed.marks, 82);
  assert.equal(completed.passingYear, '2025');
  assert.equal(completed.profileFitAnswers?.qualification, 'B.Tech');
  assert.equal(completed.profileFitAnswers?.academicScore, '82%');
  assert.equal(getNextJourneyStep(completed), 'profile-fit-work');
  assert.equal(academicScoreLabel(completed), "Bachelor's degree");
});

test('a pursuing postgraduate applicant only gives the Bachelor’s completion year and a CGPA', () => {
  let profile = readyProfile('MCA');
  assert.equal(academicPrompt(profile, 'qualification').question, "Most postgraduate programmes require a previous Bachelor's degree. Please share your previous qualification so I can assess your admission eligibility.");

  profile = answer(profile, 'qualification', 'BBA');
  assert.equal(getNextAcademicQuestion(profile), 'graduationYear');
  const yearPrompt = academicPrompt(profile, 'graduationYear');
  assert.equal(yearPrompt.question, "In which year was your Bachelor's degree completed, or when do you expect to complete it?");
  assert.equal(yearPrompt.label, "Bachelor's graduation year");
  assert.equal(yearPrompt.input?.placeholder, 'e.g. 2025');
  profile = answer(profile, 'graduationYear', '2027');
  assert.equal(getNextAcademicQuestion(profile), 'percentageOrCgpa');
  const scorePrompt = academicPrompt(profile, 'percentageOrCgpa');
  assert.match(scorePrompt.question, /Bachelor's degree percentage/i);
  profile = answer(profile, 'percentageOrCgpa', '8.4 CGPA');
  profile = answer(profile, 'specialization', 'skip');

  assert.equal(profile.academicDetails?.graduationStatus, undefined);
  assert.equal(profile.academicDetails?.universityBoard, undefined);
  assert.equal(profile.academicDetails?.graduationYear, '2027');
  assert.equal(profile.passingYear, '2027');
  assert.equal(profile.academicDetails?.percentageOrCgpa, '8.4 CGPA');
  assert.equal(profile.academicDetails?.specialization, 'Prefer not to share');
  assert.equal(profile.marks, '');
  assert.equal(profile.profileFitAnswers?.academicScore, '8.4 CGPA');
  assert.equal(isAcademicQualificationComplete(profile), true);
  assert.equal(getNextJourneyStep(profile), 'profile-fit-work');
});

test('other postgraduate programme names use the same adaptive Bachelor\'s degree flow', () => {
  for (const programme of ['MCA', 'M.Tech', 'MA', 'MSc', 'PG Diploma']) {
    // "Other" level with a named programme still resolves to the right stage.
    let profile = readyProfile('Other');
    const primary = academicPrompt(profile, 'qualification', 'student', { programme });
    assert.equal(primary.question, "Most postgraduate programmes require a previous Bachelor's degree. Please share your previous qualification so I can assess your admission eligibility.", programme);
    assert.ok(primary.chips.some((chip) => chip.value === 'B.Tech' || chip.value === 'BBA'), programme);
    assert.equal(primary.chips.some((chip) => /class 12|diploma/i.test(chip.value)), false, programme);
    const result = answerAcademicQuestion(profile, 'qualification', 'B.Com', { programme });
    assert.equal(result.ok, true, programme);
    profile = result.profile!;
    assert.equal(academicRoute(academicStage(profile.level, programme), profile.academicQualification), 'bachelor');
    assert.equal(getNextAcademicQuestion(profile, { programme }), 'graduationYear');
    assert.deepEqual(
      getAcademicQuestionPlan(profile, { programme }),
      ['graduationYear', 'percentageOrCgpa', 'specialization'],
      programme,
    );
    assert.equal(academicPrompt(profile, 'graduationYear', 'student', { programme }).question,
      "In which year was your Bachelor's degree completed, or when do you expect to complete it?");
  }
});

test('PhD asks for Master\'s degree details and only asks Bachelor\'s details when required', () => {
  let profile = readyProfile('PhD');
  assert.equal(academicPrompt(profile, 'qualification').question, "What is your current or completed Master's degree?");
  assert.equal(academicPrompt(profile, 'qualification').chips.some((chip) => /class 12|diploma/i.test(chip.value)), false);
  assert.equal(answerAcademicQuestion(profile, 'qualification', 'Class 12').ok, false);
  assert.equal(answerAcademicQuestion(profile, 'qualification', 'B.Tech').ok, false);

  profile = answer(profile, 'qualification', 'M.Tech');
  assert.deepEqual(getAcademicQuestionPlan(profile), [
    'institution',
    'graduationStatus',
    'graduationYear',
    'percentageOrCgpa',
    'specialization',
  ]);
  for (const field of getAcademicQuestionPlan(profile)) {
    const prompt = academicPrompt(profile, field);
    assert.doesNotMatch(`${prompt.question} ${prompt.label}`, /Class 12|Class 10|Diploma|Bachelor's degree/i, field);
    assert.match(`${prompt.question} ${prompt.label}`, /Master's degree|postgraduate/i, field);
  }

  profile = answerAll(profile, [
    ['institution', 'IIT Delhi'],
    ['graduationStatus', 'Completed'],
    ['graduationYear', '2023'],
    ['percentageOrCgpa', '8.7 CGPA'],
    ['specialization', 'Structural Engineering'],
  ]);
  assert.equal(isAcademicQualificationComplete(profile), true);
  assert.equal(academicDetailsValue(profile, 'degreeName'), 'M.Tech');
  assert.equal(profile.academicDetails?.qualification, "Master's Degree");
  assert.equal(profile.academicDetails?.percentageOrCgpa, '8.7 CGPA');
  assert.equal(profile.marks, '');
  assert.equal(profile.profileFitAnswers?.qualification, 'M.Tech');
  assert.equal(getNextJourneyStep(profile), 'profile-fit-work');
  assert.equal(academicScoreLabel(profile), "Master's degree");

  const criteria = { includeBachelorDetails: true };
  assert.equal(getNextAcademicQuestion(profile, criteria), 'bachelorDegreeName');
  assert.equal(isAcademicQualificationComplete(profile, criteria), false);
  const bachelorProfile = answerAll(profile, [
    ['bachelorDegreeName', 'B.Tech'],
    ['bachelorInstitution', 'Delhi Technological University'],
    ['bachelorGraduationYear', '2021'],
    ['bachelorPercentage', '84%'],
  ], criteria);
  assert.equal(isAcademicQualificationComplete(bachelorProfile, criteria), true);
  assert.equal(bachelorProfile.academicDetails?.bachelorDegreeName, 'B.Tech');
  assert.equal(bachelorProfile.academicDetails?.percentageOrCgpa, '8.7 CGPA');
});

function academicDetailsValue(profile: StudentProfile, key: 'degreeName'): string | undefined {
  return profile.academicDetails?.[key];
}

test('undergraduate Class 12 route asks Class 12 and Class 10 details, not postgraduate questions', () => {
  let profile = readyProfile("Bachelor's");
  const primary = academicPrompt(profile, 'qualification');
  assert.equal(primary.question, 'What is your current or highest qualification?');
  assert.ok(primary.chips.some((chip) => chip.value === 'Class 12'));
  assert.ok(primary.chips.some((chip) => chip.value === 'Diploma'));

  profile = answer(profile, 'qualification', 'Class 12');
  assert.deepEqual(getAcademicQuestionPlan(profile), [
    'specialization',
    'institution',
    'graduationYear',
    'percentageOrCgpa',
    'class10Board',
    'class10PassingYear',
    'class10Percentage',
  ]);
  assert.equal(isOptionalAcademicField('class10Board', 'class12'), true);
  assert.equal(isOptionalAcademicField('specialization', 'class12'), false);

  for (const field of getAcademicQuestionPlan(profile)) {
    const prompt = academicPrompt(profile, field);
    assert.match(`${prompt.question} ${prompt.label}`, /Class (12|10)/, field);
    assert.doesNotMatch(`${prompt.question} ${prompt.label}`, /Bachelor's|Master's|Diploma/i, field);
  }

  profile = answerAll(profile, [
    ['specialization', 'Science'],
    ['institution', 'CBSE'],
    ['graduationYear', '2024'],
    ['percentageOrCgpa', '88%'],
    ['class10Board', 'skip'],
    ['class10PassingYear', 'skip'],
    ['class10Percentage', 'skip'],
  ]);
  assert.equal(isAcademicQualificationComplete(profile), true);
  assert.equal(profile.academicQualification, 'Class 12');
  assert.equal(profile.academicDetails?.specialization, 'Science');
  assert.equal(profile.academicDetails?.universityBoard, 'CBSE');
  assert.equal(profile.academicDetails?.graduationYear, '2024');
  assert.equal(profile.academicDetails?.percentageOrCgpa, '88%');
  assert.equal(profile.academicDetails?.class10Board, 'Prefer not to share');
  assert.equal(profile.passingYear, '2024');
  assert.equal(profile.marks, 88);
  assert.equal(academicScoreLabel(profile), 'Class 12');
  assert.equal(getNextJourneyStep(profile), 'profile-fit-work');
});

test('undergraduate diploma route asks for diploma details and not Class 12 details', () => {
  let profile = readyProfile("Bachelor's");
  profile = answer(profile, 'qualification', 'Diploma');
  assert.equal(academicRoute('undergraduate', profile.academicQualification), 'diploma');
  assert.deepEqual(getAcademicQuestionPlan(profile), [
    'specialization',
    'institution',
    'graduationYear',
    'percentageOrCgpa',
  ]);
  for (const field of getAcademicQuestionPlan(profile)) {
    const prompt = academicPrompt(profile, field);
    assert.match(`${prompt.question} ${prompt.label}`, /Diploma/i, field);
    assert.doesNotMatch(`${prompt.question} ${prompt.label}`, /Class 12|Class 10/i, field);
  }
  profile = answerAll(profile, [
    ['specialization', 'Mechanical Engineering'],
    ['institution', 'Government Polytechnic, Pune'],
    ['graduationYear', '2023'],
    ['percentageOrCgpa', '79%'],
  ]);
  assert.equal(isAcademicQualificationComplete(profile), true);
  assert.equal(profile.academicDetails?.universityBoard, 'Government Polytechnic, Pune');
  assert.equal(profile.passingYear, '2023');
  assert.equal(profile.marks, 79);
  assert.equal(academicScoreLabel(profile), 'Diploma');
});

test('undergraduate Bachelor\'s-pursuing route asks for degree and expected graduation details', () => {
  let profile = readyProfile("Bachelor's");
  profile = answer(profile, 'qualification', "Bachelor's (pursuing)");
  assert.equal(profile.academicDetails?.graduationStatus, 'Pursuing');
  assert.deepEqual(getAcademicQuestionPlan(profile), [
    'degreeName',
    'institution',
    'graduationStatus',
    'graduationYear',
    'percentageOrCgpa',
    'specialization',
  ]);
  assert.equal(academicPrompt(profile, 'degreeName').question.includes("Bachelor's degree"), true);
  assert.match(academicPrompt(profile, 'graduationYear').question, /expected/i);
  profile = answerAll(profile, [
    ['degreeName', 'B.Tech'],
    ['institution', 'Delhi Technological University'],
    ['graduationYear', '2028'],
    ['percentageOrCgpa', '78%'],
    ['specialization', 'keep it open'],
  ]);
  assert.equal(isAcademicQualificationComplete(profile), true);
  assert.equal(profile.academicDetails?.degreeName, 'B.Tech');
  assert.equal(profile.academicDetails?.graduationYear, '2028');
  assert.equal(profile.marks, 78);
});

test('validation messages and labels name the correct qualification for each stage', () => {
  let pg = readyProfile('MBA');
  assert.match(answerAcademicQuestion(pg, 'qualification', '').error ?? '', /Bachelor's degree/i);
  pg = answer(pg, 'qualification', 'B.Tech');
  assert.equal(getAcademicQuestionPlan(pg).some((field) => field === 'institution' || field === 'graduationStatus'), false);
  assert.match(answerAcademicQuestion(pg, 'graduationYear', 'soon').error ?? '', /graduation year/i);
  assert.match(answerAcademicQuestion(pg, 'percentageOrCgpa', '150%').error ?? '', /Bachelor's degree percentage/i);

  let ug = readyProfile("Bachelor's");
  ug = answer(ug, 'qualification', 'Class 12');
  assert.match(answerAcademicQuestion(ug, 'institution', '').error ?? '', /Class 12 board/i);
  assert.match(answerAcademicQuestion(ug, 'graduationYear', 'soon').error ?? '', /Class 12 passing year/i);
  assert.match(answerAcademicQuestion(ug, 'percentageOrCgpa', '150').error ?? '', /Class 12 percentage/i);

  let phd = readyProfile('PhD');
  assert.match(answerAcademicQuestion(phd, 'qualification', '').error ?? '', /Master's degree/i);
  phd = answer(phd, 'qualification', 'MSc');
  assert.match(answerAcademicQuestion(phd, 'institution', '').error ?? '', /Master's degree/i);
  assert.match(answerAcademicQuestion(phd, 'graduationStatus', 'maybe').error ?? '', /Master's degree/i);
  assert.match(answerAcademicQuestion(phd, 'percentageOrCgpa', '11 CGPA').error ?? '', /Master's degree percentage/i);
});

test('legacy profiles with only a qualification label stay complete when resumed', () => {
  const legacy = { ...readyProfile("Bachelor's"), academicQualification: 'Class 12' };
  assert.equal(isAcademicQualificationComplete(legacy), true);
  assert.equal(getNextJourneyStep(legacy), 'scorecard');
  const legacyPg = { ...readyProfile('MBA'), academicQualification: "Bachelor's Degree" };
  assert.equal(isAcademicQualificationComplete(legacyPg), true);
});
