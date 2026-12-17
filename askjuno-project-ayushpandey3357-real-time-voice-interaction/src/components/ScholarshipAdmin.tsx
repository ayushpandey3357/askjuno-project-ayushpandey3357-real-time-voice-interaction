// ============================================================================
// ASK JUNO — Scholarship Engine admin panel
// ============================================================================
// Visible only after /api/scholarships/status confirms both an Ask Juno admin
// account and an engine admin account. Every route is also protected on the
// server, so hiding the button is not the security boundary.
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, Building2, Flag, Globe2, GraduationCap, RefreshCw, Trash2 } from 'lucide-react';
import { api, type ScholarshipAdminSummary, type ScholarshipReport } from '../lib/api';
import { Badge, Button, Card, EmptyState, LoadingState } from './ui';

function countText(value: number | null): string {
  return value == null ? '—' : value.toLocaleString('en-IN');
}

function dateText(value: string | null): string {
  if (!value) return 'Date not provided';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function ScholarshipAdmin({ onClose }: { onClose: () => void }) {
  const [summary, setSummary] = useState<ScholarshipAdminSummary | null>(null);
  const [reports, setReports] = useState<ScholarshipReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [confirmId, setConfirmId] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [summaryRes, reportsRes] = await Promise.all([
        api.scholarships.adminSummary(),
        api.scholarships.adminReports(),
      ]);
      setSummary(summaryRes.summary);
      setReports(reportsRes.reports);
    } catch (err) {
      setError(errorText(err, 'Could not load the scholarship admin data. Try again.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const removeReport = async (id: string) => {
    if (!id || busyId) return;
    setBusyId(id);
    setError('');
    setMessage('');
    try {
      await api.scholarships.adminDeleteReport(id);
      setReports((current) => current.filter((report) => report.id !== id));
      setSummary((current) => (
        current && current.totalReports != null
          ? { ...current, totalReports: Math.max(0, current.totalReports - 1) }
          : current
      ));
      setConfirmId('');
      setMessage('Report deleted.');
    } catch (err) {
      setError(errorText(err, 'Could not delete this report. Try again.'));
    } finally {
      setBusyId('');
    }
  };

  const summaryCards: { label: string; value: number | null; icon: typeof Globe2 }[] = [
    { label: 'Total countries', value: summary?.totalCountries ?? null, icon: Globe2 },
    { label: 'Countries with scholarship data', value: summary?.countriesWithScholarships ?? null, icon: Building2 },
    { label: 'Total scholarships', value: summary?.totalScholarships ?? null, icon: GraduationCap },
    { label: 'Total reports', value: summary?.totalReports ?? null, icon: Flag },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <button
            type="button"
            onClick={onClose}
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-indigo-600"
          >
            <ArrowLeft className="size-3.5" /> Back to Scholarships & Loans
          </button>
          <h1 className="text-xl font-semibold text-neutral-800">Scholarship admin</h1>
          <p className="text-sm text-neutral-500">
            Country coverage and user reports sent to the Scholarship Engine.
          </p>
        </div>
        <Button variant="secondary" onClick={() => void load()} disabled={loading}>
          <span className="inline-flex items-center gap-1.5"><RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} /> Refresh</span>
        </Button>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <AlertTriangle className="size-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => void load()} className="font-semibold underline">Retry</button>
        </div>
      )}
      {message && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      {loading ? (
        <LoadingState label="Loading scholarship admin data…" />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {summaryCards.map((card) => {
              const Icon = card.icon;
              return (
                <Card key={card.label} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium text-neutral-500">{card.label}</p>
                      <p className="mt-1 text-2xl font-semibold text-neutral-800">{countText(card.value)}</p>
                    </div>
                    <span className="grid size-9 place-items-center rounded-xl bg-indigo-50 text-indigo-600">
                      <Icon className="size-4.5" />
                    </span>
                  </div>
                </Card>
              );
            })}
          </div>

          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-neutral-700">Reports</h2>
              <Badge tone="neutral">{reports.length} shown</Badge>
            </div>

            {reports.length === 0 ? (
              <EmptyState
                icon={<Flag className="size-8" />}
                title="No reports yet"
                description="Reports submitted from scholarship cards will appear here."
              />
            ) : (
              <div className="space-y-3">
                {reports.map((report, index) => {
                  const key = report.id || `${report.recordId || 'report'}-${index}`;
                  const scholarshipName = report.scholarshipName || report.scholarship?.name || report.recordId || 'Scholarship not named';
                  const provider = report.provider || report.scholarship?.provider;
                  const countryName = report.countryName || report.country?.name || report.countrySlug;
                  return (
                    <div key={key} className="rounded-xl border border-neutral-200 p-3">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-medium text-neutral-800">{scholarshipName}</h3>
                            {report.status && <Badge tone="amber">{report.status}</Badge>}
                          </div>
                          <p className="text-xs text-neutral-500">
                            {[provider, countryName, report.recordId].filter(Boolean).join(' · ') || 'No scholarship details'}
                          </p>
                          <p className="rounded-lg bg-neutral-50 px-3 py-2 text-sm text-neutral-700">{report.reason || 'No reason given'}</p>
                          <p className="text-[11px] text-neutral-400">
                            {dateText(report.createdAt)}
                            {report.scholarship?.applicationDeadline ? ` · Deadline: ${report.scholarship.applicationDeadline}` : ''}
                            {report.scholarship?.applicationStatus ? ` · Status: ${report.scholarship.applicationStatus}` : ''}
                          </p>
                        </div>
                        {report.id && (
                          <div className="flex shrink-0 items-center gap-2">
                            {confirmId === report.id ? (
                              <>
                                <span className="text-xs text-neutral-500">Delete this report?</span>
                                <button
                                  type="button"
                                  disabled={busyId === report.id}
                                  onClick={() => void removeReport(report.id as string)}
                                  className="rounded-full bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                                >
                                  {busyId === report.id ? 'Deleting…' : 'Yes, delete'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmId('')}
                                  className="rounded-full border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-600"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmId(report.id as string)}
                                className="inline-flex items-center gap-1 rounded-full border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                              >
                                <Trash2 className="size-3.5" /> Delete
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
