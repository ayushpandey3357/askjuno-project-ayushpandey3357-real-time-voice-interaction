import type { StudentProfile } from '../types.ts';
import { isAcademicQualificationComplete } from './academicLevel.ts';
import {
  getActiveQuestions,
  getAnsweredOnboardingQuestions,
  getNextOnboardingQuestion,
  getOnboardingProgress,
  getStepQuestions,
  isQuestionAnswered,
  usesConditionalOnboarding,
  UNKNOWN_REQUIREMENTS,
} from './onboardingEngine.ts';

// Ordered steps shown in the My Admission Journey dashboard view.
export const JOURNEY_PROGRESS_STEPS: { key: string; label: string }[] = [
  { key: 'destination', label: 'Destination (India / Abroad)' },
  { key: 'location', label: 'Country / Region' },
  { key: 'programme', label: 'Programme Level' },
  { key: 'course', label: 'Course & Specialisation' },
  { key: 'budget', label: 'Budget & Affordability' },
  { key: 'qualification', label: 'Profile Fit: Qualification' },
  { key: 'scorecard', label: 'Profile Fit: Academic Score' },
  { key: 'profile-fit-work', label: 'Profile Fit: Work Experience' },
  { key: 'profile-fit-priorities', label: 'Profile Fit: Priorities' },
  { key: 'profile-fit-english', label: 'Profile Fit: English Status' },
  { key: 'colleges', label: 'University Discovery' },
];

export type JourneyStep =
  | 'destination'
  | 'destination-guide'
  | 'location'
  | 'programme'
  | 'programme-name'
  | 'course'
  | 'specialization'
  | 'services'
  | 'budget'
  | 'qualification'
  | 'scorecard'
  | 'profile-fit-work'
  | 'profile-fit-priorities'
  | 'profile-fit-english'
  | 'accommodation'
  | 'colleges';

function stepFullyAnswered(profile: StudentProfile, step: 'qualification' | 'profile-fit-work' | 'profile-fit-english'): boolean {
  const questions = getStepQuestions(profile, UNKNOWN_REQUIREMENTS, step);
  return questions.length > 0 && questions.every((question) => isQuestionAnswered(question, profile));
}

export function getCompletedJourneySteps(profile: StudentProfile): JourneyStep[] {
  const steps: JourneyStep[] = [];
  if (profile.destination) steps.push('destination');
  if (profile.destinationRoute) steps.push('destination-guide');
  if (profile.location) steps.push('location');
  if (profile.level) steps.push('programme');
  if (profile.course) steps.push('course');
  if (profile.specialization || profile.specializationSkipped) steps.push('specialization');
  if (profile.budget || profile.budgetSkipped) steps.push('budget');
  if (profile.services.length > 0 || profile.servicesCompleted) steps.push('services');

  if (usesConditionalOnboarding(profile)) {
    // Conditional pathway: the engine owns qualification, work (when asked)
    // and English. Academic score is collected inside qualification, so it is
    // marked done with qualification rather than shown as a separate pending step.
    const qualificationDone = stepFullyAnswered(profile, 'qualification');
    if (qualificationDone) {
      steps.push('qualification');
      steps.push('scorecard');
    }
    if (stepFullyAnswered(profile, 'profile-fit-work')) steps.push('profile-fit-work');
    if (profile.profileFitAnswers?.priorities) steps.push('profile-fit-priorities');
    if (stepFullyAnswered(profile, 'profile-fit-english')) steps.push('profile-fit-english');
  } else {
    if (isAcademicQualificationComplete(profile)) steps.push('qualification');
    if (profile.marks || profile.marksUploaded || profile.examName || profile.scorecardSkipped || profile.academicDetails?.percentageOrCgpa) steps.push('scorecard');
    if (profile.profileFitAnswers?.workExperience) steps.push('profile-fit-work');
    if (profile.profileFitAnswers?.priorities) steps.push('profile-fit-priorities');
    if (profile.profileFitAnswers?.englishProficiency) steps.push('profile-fit-english');
  }

  if (profile.accommodation || profile.accommodationSkipped) steps.push('accommodation');
  return steps;
}

/** Steps that do not apply to this student's pathway (shown as not required). */
export function getNotApplicableJourneySteps(profile: StudentProfile): JourneyStep[] {
  if (!usesConditionalOnboarding(profile)) return [];
  const skipped: JourneyStep[] = [];
  if (getStepQuestions(profile, UNKNOWN_REQUIREMENTS, 'profile-fit-work').length === 0) {
    // Only show this for tracks where the old flow would have asked work
    // experience but the selected pathway does not need it.
    if (profile.level) skipped.push('profile-fit-work');
  }
  return skipped;
}

export function getNextJourneyStep(profile: StudentProfile): JourneyStep {
  if (!profile.destination) return 'destination';
  if (profile.destination === 'Not Sure' && !profile.destinationRoute) return 'destination-guide';
  if (!profile.location) return 'location';
  if (!profile.level) return 'programme';
  const needsDegreeName =
    (profile.level === "Bachelor's" || profile.level === "Master's") &&
    !profile.programmeName &&
    !profile.course;
  if ((profile.level === 'Other' || needsDegreeName) && !profile.programmeName) return 'programme-name';
  if (!profile.course) return 'course';
  if (!profile.specialization && !profile.specializationSkipped) return 'specialization';
  if (!profile.budget && !profile.budgetSkipped) return 'budget';

  if (usesConditionalOnboarding(profile)) {
    if (getNextOnboardingQuestion(profile, UNKNOWN_REQUIREMENTS, 'qualification')) return 'qualification';
    if (getNextOnboardingQuestion(profile, UNKNOWN_REQUIREMENTS, 'profile-fit-work')) return 'profile-fit-work';
    if (!profile.profileFitAnswers?.priorities) return 'profile-fit-priorities';
    if (getNextOnboardingQuestion(profile, UNKNOWN_REQUIREMENTS, 'profile-fit-english')) return 'profile-fit-english';
  } else {
    // Free checklists and career interest are optional extras, not required steps.
    if (!isAcademicQualificationComplete(profile)) return 'qualification';
    if (!(profile.marks || profile.marksUploaded || profile.examName || profile.scorecardSkipped || profile.academicDetails?.percentageOrCgpa)) return 'scorecard';
    if (!profile.profileFitAnswers?.workExperience) return 'profile-fit-work';
    if (!profile.profileFitAnswers?.priorities) return 'profile-fit-priorities';
    if (!profile.profileFitAnswers?.englishProficiency) return 'profile-fit-english';
  }

  if (!profile.accommodation && !profile.accommodationSkipped) return 'accommodation';
  return 'colleges';
}

export function getOnboardingStepProgress(profile: StudentProfile) {
  if (!usesConditionalOnboarding(profile)) return null;
  const progress = getOnboardingProgress(profile, UNKNOWN_REQUIREMENTS);
  const answeredQuestions = getAnsweredOnboardingQuestions(profile, UNKNOWN_REQUIREMENTS);
  const activeQuestions = getActiveQuestions(profile, UNKNOWN_REQUIREMENTS);
  return { ...progress, answeredQuestions, activeQuestions };
}
