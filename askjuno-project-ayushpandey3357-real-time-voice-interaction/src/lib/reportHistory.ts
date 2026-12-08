import type { AudienceRole } from './roles';

export const REPORT_HISTORY_KEY = 'askjuno_report_history';
const MAX_SAVED_REPORTS = 5;

export interface SavedReport {
  id: string;
  role: AudienceRole;
  format: 'pdf' | 'csv';
  filename: string;
  content: string;
  createdAt: string;
}

export function readSavedReports(raw: string | null): SavedReport[] {
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('Saved reports are not in the expected format.');
  return parsed.filter((item): item is SavedReport =>
    typeof item === 'object' &&
    item !== null &&
    typeof item.id === 'string' &&
    (item.role === 'student' || item.role === 'parent') &&
    (item.format === 'pdf' || item.format === 'csv') &&
    typeof item.filename === 'string' &&
    typeof item.content === 'string' &&
    typeof item.createdAt === 'string'
  );
}

export function appendSavedReport(raw: string | null, report: SavedReport): string {
  const reports = readSavedReports(raw).filter((item) => item.id !== report.id);
  return JSON.stringify([...reports, report].slice(-MAX_SAVED_REPORTS));
}
