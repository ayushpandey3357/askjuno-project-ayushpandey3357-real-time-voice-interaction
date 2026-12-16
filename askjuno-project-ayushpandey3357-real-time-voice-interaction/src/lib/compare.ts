export const MAX_COMPARED_COLLEGES = 3;

/** Add a college to the comparison list, keeping at most three unique IDs. */
export function addComparedCollegeId(ids: string[], id: string, limit = MAX_COMPARED_COLLEGES): string[] {
  if (!id) return [...new Set(ids)].slice(-limit);
  return [...new Set([...ids, id])].slice(-limit);
}

/** Toggle a college in the comparison list; adding past the limit does nothing. */
export function toggleComparedCollegeId(ids: string[], id: string, limit = MAX_COMPARED_COLLEGES): string[] {
  if (!id) return ids.slice(0, limit);
  if (ids.includes(id)) return ids.filter((item) => item !== id);
  if (ids.length >= limit) return ids;
  return [...ids, id];
}

export function readSavedCompareIds(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(
      parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
    )).slice(0, 3);
  } catch {
    return [];
  }
}
