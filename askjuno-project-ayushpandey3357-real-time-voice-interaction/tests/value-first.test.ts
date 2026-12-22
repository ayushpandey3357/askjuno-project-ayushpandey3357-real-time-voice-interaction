import assert from 'node:assert/strict';
import test from 'node:test';
import { getNextJourneyStep } from '../src/lib/journey.ts';
import { matchSpokenChoice } from '../src/lib/voice.ts';
import {
  EMPTY_PROFILE_FIT_ANSWERS,
  PROFILE_FIT_QUESTIONS,
  buildApplicationJourneyCard,
  buildBudgetBreakdownCard,
  buildCollegeComparisonCard,
  buildContextualBenefitOffer,
  buildCountryInsightPayload,
  buildCourseInsightCard,
  buildEligibilityAssessmentCard,
  buildFreeResourceMessage,
  buildFundingOverviewCard,
  buildProfileFitReportCard,
  detectCrossVerticalRoute,
  evaluateProfileFit,
  formatLocationDisplay,
  hasAbroadSelection,
  hasIndiaRegionSelection,
  normalizeLocationStorage,
  primaryAbroadLocation,
  getContextualInsight,
  getDestinationContextPrompt,
  getRelevantFreeResources,
  recommendInterestMatches,
  resolveProfileFitAnswers,
  routeForDestinationGuide,
  withProfileFitAnswer,
} from '../src/lib/valueFirst.ts';
import type { StudentProfile } from '../src/types.ts';

const profile: StudentProfile = {
  destination: '',
  location: '',
  level: '',
  course: '',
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
  profileFitAnswers: { ...EMPTY_PROFILE_FIT_ANSWERS },
};

test('destination branching supports India, abroad, both, and not-sure guidance', () => {
  assert.equal(getNextJourneyStep(profile), 'destination');
  assert.equal(getNextJourneyStep({ ...profile, destination: 'Not Sure' }), 'destination-guide');
  assert.equal(getNextJourneyStep({ ...profile, destination: 'India' }), 'location');
  assert.equal(getNextJourneyStep({ ...profile, destination: 'Both', destinationRoute: 'explore-both' }), 'location');
  assert.deepEqual(routeForDestinationGuide('Compare India and abroad'), {
    destination: 'Both',
    route: 'compare',
  });
  assert.deepEqual(routeForDestinationGuide('Help me choose'), {
    destination: 'Both',
    route: 'help-me-choose',
  });
  assert.equal(routeForDestinationGuide('unrecognized'), null);
});

test('selected discovery answers unlock useful context with illustrative cost and duration caveats', () => {
  const abroad = { ...profile, destination: 'Abroad' as const, location: 'UK' };
  assert.match(getContextualInsight('location', abroad), /not a representative or current country cost range|no live admissions or visa-policy check/i);
  assert.match(getContextualInsight('programme', { ...abroad, level: "Master's" }), /1–2 years/);
  assert.match(getContextualInsight('programme', { ...abroad, level: "Master's" }), /illustrative guide/i);
  assert.match(getContextualInsight('course', { ...profile, course: 'Computer Science' }), /AI|cybersecurity/i);
  assert.match(getContextualInsight('budget', { ...profile, budget: 250000 }), /not a fee quote/i);
});

test('profile-fit evaluation has exactly five dimensions and no result until all are answered', () => {
  assert.deepEqual(PROFILE_FIT_QUESTIONS.map((question) => question.id), [
    'qualification', 'academicScore', 'workExperience', 'priorities', 'englishProficiency',
  ]);
  assert.equal(evaluateProfileFit(EMPTY_PROFILE_FIT_ANSWERS), null);

  const answers = {
    qualification: 'Class 12',
    academicScore: '82%',
    workExperience: 'None / not applicable',
    priorities: 'Affordability',
    englishProficiency: 'Not yet tested',
  };
  assert.deepEqual(evaluateProfileFit(answers), {
    answered: 5,
    specific: 4,
    total: 5,
    label: 'Well-defined starting profile',
  });
  assert.match(getContextualInsight('profile-fit-english', {
    ...profile,
    profileFitAnswers: answers,
  }), /all profile-fit areas answered.*not a psychometric test.*admission\/visa prediction/i);
});

test('profile-fit detail count excludes unreviewed uploads and tolerates older profiles', () => {
  const resolved = resolveProfileFitAnswers({
    ...profile,
    profileFitAnswers: undefined,
    marksUploaded: true,
  });
  assert.equal(resolved.academicScore, 'Scorecard shared; details not read in this demo');
  assert.deepEqual(evaluateProfileFit({
    qualification: 'Class 12',
    academicScore: resolved.academicScore,
    workExperience: 'None / not applicable',
    priorities: 'Affordability',
    englishProficiency: 'Not yet tested',
  }), {
    answered: 5,
    specific: 3,
    total: 5,
    label: 'Profile taking shape',
  });
});

test('profile-fit answers progress one at a time and are retained in the shared profile', () => {
  const readyForFit: StudentProfile = {
    ...profile,
    destination: 'India',
    location: 'North',
    level: "Bachelor's",
    course: 'Computer Science',
    specializationSkipped: true,
    academicQualification: 'Class 12',
    marks: 82,
    budgetSkipped: true,
    servicesCompleted: true,
    profileFitAnswers: { ...EMPTY_PROFILE_FIT_ANSWERS, qualification: 'Class 12', academicScore: '82%' },
  };
  assert.equal(getNextJourneyStep(readyForFit), 'profile-fit-work');
  const afterWork = withProfileFitAnswer(readyForFit, 'workExperience', 'None / not applicable');
  assert.equal(getNextJourneyStep(afterWork), 'profile-fit-priorities');
  const afterPriority = withProfileFitAnswer(afterWork, 'priorities', 'Affordability');
  assert.equal(getNextJourneyStep(afterPriority), 'profile-fit-english');
  const completed = withProfileFitAnswer(afterPriority, 'englishProficiency', 'Intermediate');
  assert.equal(getNextJourneyStep(completed), 'accommodation');
  assert.equal(completed.academicQualification, 'Class 12');
  assert.equal(completed.profileFitAnswers?.workExperience, 'None / not applicable');
});

test('accommodation is optional before discovery and accepts Skip or Not sure without a career-interest step', () => {
  const readyForAccommodation: StudentProfile = {
    ...profile,
    destination: 'India',
    location: 'North',
    level: "Bachelor's",
    course: 'Computer Science',
    specializationSkipped: true,
    budgetSkipped: true,
    academicQualification: 'Class 12',
    marks: 82,
    servicesCompleted: true,
    profileFitAnswers: {
      qualification: 'Class 12',
      academicScore: '82%',
      workExperience: 'None / not applicable',
      priorities: 'Affordability',
      englishProficiency: 'Intermediate',
    },
  };
  assert.equal(getNextJourneyStep(readyForAccommodation), 'accommodation');
  assert.equal(getNextJourneyStep({ ...readyForAccommodation, accommodationSkipped: true }), 'colleges');
  assert.equal(getNextJourneyStep({ ...readyForAccommodation, accommodation: 'Need recommendations' }), 'colleges');
  assert.equal(getNextJourneyStep({ ...readyForAccommodation, accommodation: 'College hostel' }), 'colleges');
});

test('budget goes straight to qualification without a required services or career-interest step', () => {
  const readyForQualification: StudentProfile = {
    ...profile,
    destination: 'Abroad',
    location: 'Canada',
    level: "Master's",
    course: 'Computer Science',
    specializationSkipped: true,
    budget: 1200000,
  };
  assert.equal(getNextJourneyStep(readyForQualification), 'qualification');
  const withServices = { ...readyForQualification, servicesCompleted: true, services: ['loan'] };
  assert.equal(getNextJourneyStep(withServices), 'qualification');
});

test('free planning resources vary by destination and promise only in-chat checklists', () => {
  const domesticResources = getRelevantFreeResources({
    ...profile,
    destination: 'India',
    budgetSkipped: true,
  }).map((resource) => resource.value);
  const abroadResources = getRelevantFreeResources({
    ...profile,
    destination: 'Abroad',
    budgetSkipped: true,
  }).map((resource) => resource.value);
  assert.deepEqual(domesticResources, ['scholarship', 'loan']);
  assert.ok(abroadResources.includes('ielts'));
  assert.ok(abroadResources.includes('sop'));
  const checklist = buildFreeResourceMessage(['internship']);
  assert.match(checklist, /not a placement promise/);
  assert.match(checklist, /No consultation.*booked or provisioned/);
  assert.doesNotMatch(checklist, /selections stay in this browser profile/i);
});

test('spoken compare choices are handled through the chat choice matcher', () => {
  const choices = [
    { label: 'Compare India and abroad', value: 'Compare India and abroad' },
    { label: 'Help me choose', value: 'Help me choose' },
  ];
  assert.deepEqual(matchSpokenChoice('Could you compare India and abroad?', choices), choices[0]);
});

test('destination context keeps an Abroad choice international', () => {
  const abroadCtx = getDestinationContextPrompt('Abroad');
  assert.match(abroadCtx.text, /outside India/i);
  assert.deepEqual(abroadCtx.chips.map((c) => c.label), ['Explore Abroad']);
  // No Indian-university pitch or India-vs-Abroad offer once Abroad is chosen.
  assert.equal(/Compare India/.test(abroadCtx.text), false);

  const indiaCtx = getDestinationContextPrompt('India');
  assert.deepEqual(indiaCtx.chips.map((c) => c.label), ['Explore India', 'Compare India vs Abroad']);
});

test('country insight delivers highlights and comparison table with non-guarantee caveat', () => {
  const aus = buildCountryInsightPayload('Australia');
  assert.match(aus.text, /Globally recognised universities/);
  assert.equal(aus.richCard.table?.rows.length, 6);
  assert.match(aus.richCard.note ?? '', /not guarantees of admission, employment or visa outcomes/i);
});

test('location display keeps India, Abroad and Both selections distinct', () => {
  assert.equal(formatLocationDisplay('West'), 'India · West');
  assert.equal(formatLocationDisplay('India · West'), 'India · West');
  assert.equal(formatLocationDisplay('USA'), 'USA');
  assert.equal(formatLocationDisplay('USA, UK'), 'USA, UK');
  assert.equal(formatLocationDisplay('USA, West'), 'USA + India · West');
  assert.equal(formatLocationDisplay('West, USA'), 'USA + India · West');
  assert.equal(formatLocationDisplay('USA, India · West'), 'USA + India · West');
  assert.equal(formatLocationDisplay('Open to suggestions'), 'Open to suggestions');

  assert.equal(hasAbroadSelection('USA, West'), true);
  assert.equal(hasAbroadSelection('USA'), true);
  assert.equal(hasAbroadSelection('West'), false);

  assert.equal(normalizeLocationStorage('USA, India · West'), 'USA, West');
});

test('Both-country insight treats an Indian region as India, not as an international country', () => {
  const both = buildCountryInsightPayload('USA, West');
  assert.match(both.text, /The USA offers/);
  assert.match(both.text, /I will use USA \+ India · West as we shape your options/);
  assert.equal(both.richCard.subtitle, 'Selected: USA + India · West');
  assert.equal(both.text.includes('USA, West'), false);

  const reversed = buildCountryInsightPayload('West, USA');
  assert.match(reversed.text, /The USA offers/);
  assert.equal(reversed.richCard.subtitle, 'Selected: USA + India · West');

  const bothProfile = {
    ...profile,
    destination: 'Both' as const,
    location: 'USA, West',
    level: "Master's" as const,
  };
  assert.match(getContextualInsight('programme', bothProfile), /bachelor’s GPA/);
  assert.match(getContextualInsight('location', bothProfile), /USA/);

  const indiaRegionOnly = { ...bothProfile, location: 'West' };
  assert.match(getContextualInsight('programme', indiaRegionOnly), /Indian Master’s programmes/);
  assert.match(getContextualInsight('location', indiaRegionOnly), /Region is a useful starting filter/);
});

test('location normalization and display cover India, Abroad, Both, regions and edge cases', () => {
  assert.equal(formatLocationDisplay(''), '');
  assert.equal(formatLocationDisplay(undefined), '');
  assert.equal(formatLocationDisplay('Open to suggestions'), 'Open to suggestions');
  assert.equal(formatLocationDisplay('Other countries'), 'Other countries');

  assert.equal(formatLocationDisplay('North, West'), 'India · North, West');
  assert.equal(formatLocationDisplay('USA, UK, West'), 'USA, UK + India · West');
  assert.equal(formatLocationDisplay('India · West'), 'India · West');
  assert.equal(formatLocationDisplay('west'), 'India · West');

  assert.equal(hasAbroadSelection('Open to suggestions'), true);
  assert.equal(hasIndiaRegionSelection('Open to suggestions'), false);
  assert.equal(hasIndiaRegionSelection('USA, West'), true);

  assert.equal(normalizeLocationStorage('USA, India · West'), 'USA, West');
  assert.equal(normalizeLocationStorage('USA, UK'), 'USA, UK');
  assert.equal(normalizeLocationStorage('India · West'), 'West');
  assert.equal(normalizeLocationStorage('Open to suggestions'), 'Open to suggestions');
  assert.equal(normalizeLocationStorage(''), '');

  assert.equal(primaryAbroadLocation('West, USA'), 'USA');
  assert.equal(primaryAbroadLocation('West'), '');

  const multiCountry = buildCountryInsightPayload('USA, UK');
  assert.match(multiCountry.text, /The USA offers/);
  assert.match(multiCountry.text, /The UK is known/);
});

test('course insight, interest evaluation, budget breakdown, and profile-fit report deliver structured value', () => {
  const courseCard = buildCourseInsightCard('Management', 'Finance');
  assert.equal(courseCard.items?.length, 5);
  assert.equal(recommendInterestMatches('tech-building').course, 'Computer Science');

  const budgetCard = buildBudgetBreakdownCard({
    ...profile,
    destination: 'Abroad',
    location: 'Germany',
    budget: 1500000,
  });
  assert.match(budgetCard.title, /Germany/);
  assert.match(budgetCard.items?.[0]?.value ?? '', /public universities/i);

  const fitCard = buildProfileFitReportCard({
    ...profile,
    destination: 'Abroad',
    location: 'Australia',
    level: 'MBA',
    course: 'Management',
    profileFitAnswers: {
      qualification: "Bachelor's Degree",
      academicScore: '80–90%',
      workExperience: '2–5 years',
      priorities: 'Post-study work opportunities',
      englishProficiency: 'Planning to take IELTS / TOEFL',
    },
  });
  assert.equal(fitCard.items?.length, 5);
  assert.match(fitCard.note ?? '', /not a formal psychometric test or an admission prediction/i);
});

test('contextual benefits, eligibility assessment, 7-factor comparison, funding, journey, and vertical routing work', () => {
  const sopOffer = buildContextualBenefitOffer('sop', { ...profile, destination: 'Abroad' });
  assert.equal(sopOffer.acceptLabel, 'Yes, Get Free SOP Assistance');

  const eligibility = buildEligibilityAssessmentCard(
    {
      ...profile,
      destination: 'Abroad',
      level: 'MBA',
      academicDetails: { qualification: 'B.Tech', percentageOrCgpa: '82%' },
    },
    [],
  );
  assert.equal(eligibility.items?.length, 4);
  assert.match(eligibility.note ?? '', /never a guarantee of admission/i);

  const comparison = buildCollegeComparisonCard([{ id: 'c1', name: 'Uni 1', city: 'City', country: 'India', state: '', region: '', type: 'Multi', levels: ["Bachelor's"], courses: ['Computer Science'], courseDetails: [], annualFees: 100000, currency: 'INR', cutoff: {}, admission: 'See official website', hostel: 'See official website', attendance: 'See official website', placements: 'See official website', campusLife: 'See official website', facilities: [], accreditation: 'See official website', verified: false, source: 'MeetUniversity', sourceUrl: '', lastUpdated: '' } as any]);
  assert.equal(comparison.table?.rows.length, 7);

  const funding = buildFundingOverviewCard('all', { ...profile, destination: 'Abroad', location: 'Australia' });
  assert.ok((funding.items?.length ?? 0) >= 3);

  const journey = buildApplicationJourneyCard();
  assert.equal(journey.bullets?.length, 7);

  const routeAspirations = detectCrossVerticalRoute("I don't know whether I should pursue an MBA or something else", profile);
  assert.equal(routeAspirations?.vertical, 'Aspirations');
  assert.equal(routeAspirations?.benefitKey, 'career-guidance');

  const routeMeetUni = detectCrossVerticalRoute('I want to book consultation with a counsellor', profile);
  assert.equal(routeMeetUni?.vertical, 'Meet University');
  assert.equal(routeMeetUni?.benefitKey, 'counsellor');
});
