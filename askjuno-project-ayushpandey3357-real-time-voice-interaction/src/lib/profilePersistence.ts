import type { StudentProfile } from '../types';

/**
 * Payloads sent by the AI Counsellor when it saves the chat profile.
 * They must keep fields owned by the Profile page (phone, qualification,
 * examination, country and city) so opening or using the chat never erases them.
 */
export function buildChatProfileUpdate(profile: StudentProfile) {
  return {
    phone: profile.phone || null,
    highestQualification: profile.academicQualification || null,
    examinationName: profile.examName || null,
    marks: profile.marks ? Number(profile.marks) : null,
    passingYear: profile.passingYear || null,
    entranceExam: profile.examName || null,
    entranceScore: profile.entranceScore ? Number(profile.entranceScore) : null,
  };
}

export function buildChatPreferencesUpdate(profile: StudentProfile): Record<string, unknown> {
  const update: Record<string, unknown> = {
    destination: profile.destination || null,
    programmeLevel: profile.level || null,
    preferredCourse: profile.course || null,
    annualTuitionBudget: profile.budget ? Number(profile.budget) : null,
    totalBudget: profile.totalBudget ? Number(profile.totalBudget) : null,
    accommodationType: profile.accommodation || null,
    accommodationBudget: profile.hostelBudget ? Number(profile.hostelBudget) : null,
    services: profile.services.length ? profile.services.join(',') : null,
    needsScholarship: profile.needsScholarship,
  };
  // The chat's location answer is a country/region for Abroad or Both.
  // City and state belong to the Profile page and are never sent from chat.
  if (profile.destination === 'Abroad' || profile.destination === 'Both') {
    update.preferredCountry = profile.location || null;
  }
  return update;
}
