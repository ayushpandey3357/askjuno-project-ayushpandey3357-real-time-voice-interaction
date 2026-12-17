// Pending guest search preservation for continuation after login/signup.
export interface PendingSearch {
  path: string;
  method: string;
  body?: unknown;
  savedAt: number;
}

const KEY = 'askjuno_pending_search';

export function setPendingSearch(pending: Omit<PendingSearch, 'savedAt'>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...pending, savedAt: Date.now() }));
  } catch {
    /* ignore */
  }
}

export function getPendingSearch(): PendingSearch | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingSearch;
    if (!parsed || typeof parsed.path !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingSearch(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
