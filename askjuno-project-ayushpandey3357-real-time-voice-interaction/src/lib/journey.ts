import type { StudentProfile } from '../types';
import { isAcademicQualificationComplete } from './academicLevel.ts';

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
  if (isAcademicQualificationComplete(profile)) steps.push('qualification');
  if (profile.marks || profile.marksUploaded || profile.examName || profile.scorecardSkipped || profile.academicDetails?.percentageOrCgpa) steps.push('scorecard');
  if (profile.profileFitAnswers?.workExperience) steps.push('profile-fit-work');
  if (profile.profileFitAnswers?.priorities) steps.push('profile-fit-priorities');
  if (profile.profileFitAnswers?.englishProficiency) steps.push('profile-fit-english');
  if (profile.accommodation || profile.accommodationSkipped) steps.push('accommodation');
  return steps;
}

export function getNextJourneyStep(profile: StudentProfile): JourneyStep {
  if (!profile.destination) return 'destination';
  if (profile.destination === 'Not Sure' && !profile.destinationRoute) return 'destination-guide';
  if (!profile.location) return 'location';
  if (!profile.level) return 'programme';
  if (profile.level === 'Other' && !profile.programmeName) return 'programme-name';
  if (!profile.course) return 'course';
  if (!profile.specialization && !profile.specializationSkipped) return 'specialization';
  if (!profile.budget && !profile.budgetSkipped) return 'budget';
  // Free checklists and career interest are optional extras, not required steps.
  if (!isAcademicQualificationComplete(profile)) return 'qualification';
  if (!(profile.marks || profile.marksUploaded || profile.examName || profile.scorecardSkipped || profile.academicDetails?.percentageOrCgpa)) return 'scorecard';
  if (!profile.profileFitAnswers?.workExperience) return 'profile-fit-work';
  if (!profile.profileFitAnswers?.priorities) return 'profile-fit-priorities';
  if (!profile.profileFitAnswers?.englishProficiency) return 'profile-fit-english';
  if (!profile.accommodation && !profile.accommodationSkipped) return 'accommodation';
  return 'colleges';
}
