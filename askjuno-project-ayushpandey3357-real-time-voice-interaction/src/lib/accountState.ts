import type { AccountState, StudentProfile } from '../types';
import { REPORT_HISTORY_KEY, readSavedReports } from './reportHistory.ts';
import { readSavedCompareIds } from './compare.ts';

const GUEST_DATA_KEY = 'askjuno_guest_data';
const GUEST_CONVERSATION_KEY = 'askjuno_guest_conversation';

export function emptyAccountState(role: 'student' | 'parent' = 'student'): AccountState {
  return {
    version: 1,
    role,
    profile: {},
    savedCollegeIds: [],
    comparedCollegeIds: [],
    recommendationIds: [],
    conversation: [],
    reportHistory: [],
    documentMetadata: [],
  };
}

export function readGuestAccountState(
  role: 'student' | 'parent',
  profileOverride?: StudentProfile,
): AccountState {
  let guestData: Record<string, unknown> = {};
  const rawData = localStorage.getItem(GUEST_DATA_KEY) ?? localStorage.getItem('askjuno_account_data');
  if (rawData) {
    const parsed: unknown = JSON.parse(rawData);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('Saved guest preferences could not be read. Your guest data has not been changed.');
    }
    guestData = parsed as Record<string, unknown>;
  }

  let conversation: AccountState['conversation'] = [];
  const rawConversation = localStorage.getItem(GUEST_CONVERSATION_KEY);
  if (rawConversation) {
    const parsed: unknown = JSON.parse(rawConversation);
    if (!Array.isArray(parsed)) {
      throw new Error('Saved guest conversation could not be read. Your guest data has not been changed.');
    }
    conversation = parsed.filter((message): message is AccountState['conversation'][number] =>
      typeof message === 'object' &&
      message !== null &&
      ((message as { role?: unknown }).role === 'juno' || (message as { role?: unknown }).role === 'user') &&
      typeof (message as { text?: unknown }).text === 'string' &&
      typeof (message as { id?: unknown }).id === 'number',
    );
  }

  let reportHistory: AccountState['reportHistory'] = [];
  try {
    reportHistory = readSavedReports(localStorage.getItem(REPORT_HISTORY_KEY));
  } catch {
    throw new Error('Saved report history could not be read. Your guest data has not been changed.');
  }

  const stringIds = (value: unknown) =>
    Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  const hasValue = (value: unknown) =>
    value !== '' && value !== null && value !== undefined && (!Array.isArray(value) || value.length > 0);
  const storedProfile = typeof guestData.profile === 'object' && guestData.profile !== null
    ? guestData.profile as Partial<StudentProfile>
    : {};
  const profile: Partial<StudentProfile> = { ...storedProfile };
  for (const [key, value] of Object.entries((profileOverride ?? {}) as Record<string, unknown>)) {
    // Empty questionnaire fields must not erase details saved by the chat flow.
    if (hasValue(value) || !(key in profile)) {
      (profile as Record<string, unknown>)[key] = value;
    }
  }
  const comparedCollegeIds = stringIds(guestData.comparedCollegeIds);
  const attachmentMetadata = conversation.flatMap((message) =>
    message.attachment
      ? [{ name: message.attachment.name, type: message.attachment.type, createdAt: new Date().toISOString() }]
      : [],
  );
  return {
    ...emptyAccountState(role),
    profile,
    savedCollegeIds: stringIds(guestData.savedCollegeIds),
    comparedCollegeIds: (
      comparedCollegeIds.length
        ? comparedCollegeIds
        : readSavedCompareIds(localStorage.getItem('askjuno_compare'))
    ).slice(-3),
    recommendationIds: stringIds(guestData.recommendationIds),
    conversation,
    reportHistory: reportHistory.slice(-5),
    documentMetadata: attachmentMetadata.slice(-100),
  };
}

export function hasGuestAccountData(state: AccountState): boolean {
  return Object.values(state.profile).some((value) =>
    value !== '' && value !== false && value != null && (!Array.isArray(value) || value.length > 0),
  ) ||
    state.savedCollegeIds.length > 0 ||
    state.comparedCollegeIds.length > 0 ||
    state.comparedCollegeIds.length > 0 ||
    state.conversation.length > 1 ||
    state.reportHistory.length > 0;
}

export function clearGuestAccountData(): void {
  for (const key of [
    GUEST_DATA_KEY,
    'askjuno_account_data',
    'askjuno_demo_user',
    'askjuno_guest_session',
    'askjuno_questionnaire_state',
    'askjuno_counselling_state',
    GUEST_CONVERSATION_KEY,
    REPORT_HISTORY_KEY,
    'askjuno_compare',
  ]) {
    localStorage.removeItem(key);
  }
}
