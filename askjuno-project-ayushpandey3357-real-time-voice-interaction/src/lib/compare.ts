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
