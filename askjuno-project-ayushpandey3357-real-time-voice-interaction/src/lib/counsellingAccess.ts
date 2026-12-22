// ============================================================================
// ASK JUNO — guest counselling step access
// ============================================================================
// Guests can complete the counselling journey without an account. Ask for an
// account only when the student chooses an account-required action (save plan,
// unlock profile evaluation, track scholarships, or another account-only
// feature). This is separate from the three-free-search limit.
import type { ConversationEntry, StudentProfile } from '../types';
import type { AudienceRole } from './roles';
import { getCompletedJourneySteps, JOURNEY_PROGRESS_STEPS, type JourneyStep } from './journey.ts';

export const PENDING_COUNSELLING_KEY = 'askjuno_pending_counselling';
export const COUNSELLING_GATE_KEY = 'askjuno_counselling_gate_required';

export interface PendingCounselling {
  profile: StudentProfile;
  role: AudienceRole;
  conversation: ConversationEntry[];
  nextStep: JourneyStep;
  savedAt: number;
}

export function getCompletedCounsellingStepCount(profile: StudentProfile): number {
  const completed = new Set<string>(getCompletedJourneySteps(profile));
  return JOURNEY_PROGRESS_STEPS.filter((step) => completed.has(step.key)).length;
}

export function hasCounsellingGateFlag(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(COUNSELLING_GATE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markCounsellingGateRequired(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(COUNSELLING_GATE_KEY, '1');
  } catch {
    /* ignore */
  }
}

export function clearCounsellingGateFlag(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(COUNSELLING_GATE_KEY);
  } catch {
    /* ignore */
  }
}

export function needsCounsellingAuth(_profile: StudentProfile, authenticated: boolean): boolean {
  if (authenticated) return false;
  // A saved gate flag is only used when a previous account-required action
  // left a pending signup. Normal counselling steps never force auth.
  return hasCounsellingGateFlag();
}

export function savePendingCounselling(
  pending: Omit<PendingCounselling, 'savedAt'>,
): PendingCounselling {
  const stored: PendingCounselling = { ...pending, savedAt: Date.now() };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PENDING_COUNSELLING_KEY, JSON.stringify(stored));
    }
  } catch {
    /* ignore */
  }
  return stored;
}

export function getPendingCounselling(): PendingCounselling | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(PENDING_COUNSELLING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingCounselling> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.profile || typeof parsed.profile !== 'object') return null;
    if (!Array.isArray(parsed.conversation)) return null;
    if (typeof parsed.nextStep !== 'string') return null;
    return {
      profile: parsed.profile as StudentProfile,
      role: parsed.role === 'parent' ? 'parent' : 'student',
      conversation: parsed.conversation as ConversationEntry[],
      nextStep: parsed.nextStep as JourneyStep,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearPendingCounselling(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(PENDING_COUNSELLING_KEY);
  } catch {
    /* ignore */
  }
}

export function readStoredGuestConversation(): ConversationEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem('askjuno_guest_conversation');
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((message): message is ConversationEntry =>
      typeof message === 'object' &&
      message !== null &&
      ((message as { role?: unknown }).role === 'juno' || (message as { role?: unknown }).role === 'user') &&
      typeof (message as { text?: unknown }).text === 'string' &&
      typeof (message as { id?: unknown }).id === 'number',
    );
  } catch {
    return [];
  }
}
