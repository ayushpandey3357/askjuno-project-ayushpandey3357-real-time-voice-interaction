import type { StudentProfile } from '../types';

export type AudienceRole = 'student' | 'parent';
export type RoleIntroStep = 'student-name' | 'parent-name' | 'parent-relationship';

export const ROLE_STORAGE_KEY = 'askjuno_role';

export function parseAudienceRole(value: string | null | undefined): AudienceRole | null {
  return value === 'student' || value === 'parent' ? value : null;
}

export function migrateGuestDataWithRole(raw: string, role: AudienceRole): string {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Saved guest data must be an object.');
  }
  return JSON.stringify({ ...parsed, role });
}

export function roleFromGuestData(raw: string | null | undefined): AudienceRole | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parseAudienceRole((parsed as { role?: string }).role);
  } catch {
    return null;
  }
}

export function audienceRoleFromTranscript(transcript: string): AudienceRole | null {
  const normalized = transcript.trim().toLowerCase();
  if (/\b(parent|my child|my son|my daughter|child's|children)\b/.test(normalized)) return 'parent';
  if (/\b(student|myself|my own|for me|i am the student)\b/.test(normalized)) return 'student';
  return null;
}

export function getRoleIntroStep(role: AudienceRole, profile: StudentProfile): RoleIntroStep | null {
  if (role === 'parent') {
    if (!profile.parentName?.trim()) return 'parent-name';
    if (!profile.parentRelationship?.trim()) return 'parent-relationship';
  }
  if (!profile.studentName.trim()) return 'student-name';
  return null;
}

export function roleIntroMessage(
  role: AudienceRole,
  step: RoleIntroStep,
): { text: string; input: { type: 'text'; placeholder: string; label: string; submitLabel: string } } {
  const prompts: Record<RoleIntroStep, { text: string; placeholder: string; label: string }> = {
    'student-name': {
      text: role === 'parent'
        ? "What's your child's name? We’ll use one shared admissions profile for their college exploration."
        : "To start, what should I call you?",
      placeholder: role === 'parent' ? "Student's name" : 'Your name',
      label: role === 'parent' ? "Student's name" : 'Your name',
    },
    'parent-name': {
      text: "I'm glad you're here. What should I call you?",
      placeholder: 'Your name',
      label: 'Parent or guardian name',
    },
    'parent-relationship': {
      text: 'And what is your relationship to the student?',
      placeholder: 'For example, mother, father, or guardian',
      label: 'Relationship to student',
    },
  };
  const prompt = prompts[step];
  return {
    text: prompt.text,
    input: {
      type: 'text',
      placeholder: prompt.placeholder,
      label: prompt.label,
      submitLabel: 'Continue',
    },
  };
}

export function roleGreeting(role: AudienceRole): string {
  return role === 'parent'
    ? 'I can help you and your student explore college options together.'
    : 'I can help you explore college options at your pace.';
}
