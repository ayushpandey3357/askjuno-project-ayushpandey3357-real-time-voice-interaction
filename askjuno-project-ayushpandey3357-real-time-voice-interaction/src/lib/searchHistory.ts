// ============================================================================
// ASK JUNO — past searches (activity history)
// ============================================================================
// Each finished search ("Management in Canada") is kept in the browser with
// the answers and messages of that moment, so the student can pick it up again.
// ============================================================================
import type { ConversationEntry, StudentProfile } from '../types';

export const SEARCH_HISTORY_KEY = 'askjuno_search_history';
const MAX_THREADS = 12;

export interface SearchThread {
  id: string;
  label: string;
  updatedAt: string;
  profile: StudentProfile;
  messages: ConversationEntry[];
}

export function readSearchThreads(raw: string | null): SearchThread[] {
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('Saved searches are not in the expected format.');
  return parsed.filter((item): item is SearchThread =>
    typeof item === 'object' &&
    item !== null &&
    typeof (item as SearchThread).id === 'string' &&
    typeof (item as SearchThread).label === 'string' &&
    typeof (item as SearchThread).updatedAt === 'string' &&
    typeof (item as SearchThread).profile === 'object' &&
    (item as SearchThread).profile !== null &&
    Array.isArray((item as SearchThread).messages)
  );
}

// One entry per search, newest last. Another search that happens to share the
// name is kept, so a saved conversation is never thrown away.
export function upsertSearchThread(raw: string | null, thread: SearchThread): string {
  const threads = readSearchThreads(raw).filter((item) => item.id !== thread.id);
  return JSON.stringify([...threads, thread].slice(-MAX_THREADS));
}

function newThreadId(): string {
  return `thread-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Which entry the live chat belongs to.
 * Same search name → keep the open entry and update it. A saved search taken
 * somewhere else (another place or programme) is a new search, so it gets its
 * own entry and the saved one stays as it was. After a reload there is no open
 * entry yet, so the entry with the same name is picked up instead of a copy.
 */
export function resolveThreadId(raw: string | null, activeId: string, label: string): string {
  const threads = readSearchThreads(raw);
  if (!activeId) return threads.find((item) => item.label === label)?.id ?? newThreadId();
  const active = threads.find((item) => item.id === activeId);
  if (!active) return threads.find((item) => item.label === label)?.id ?? activeId;
  return active.label === label ? activeId : newThreadId();
}

/** "Management in Canada", "MBA in India" — empty until the search has a place. */
export function searchLabel(profile: StudentProfile): string {
  if (!profile.location) return '';
  const programme = profile.level === 'MBA'
    ? 'MBA'
    : profile.course || profile.level;
  if (!programme) return '';
  return `${programme} in ${profile.location}`;
}
