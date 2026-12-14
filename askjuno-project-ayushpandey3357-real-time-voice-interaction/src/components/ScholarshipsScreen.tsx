// ============================================================================
// ASK JUNO — Scholarships & Loans dashboard
// ============================================================================
import { useEffect, useState, useCallback } from 'react';
import { Plus, ExternalLink, Filter, AlertTriangle } from 'lucide-react';
import { api, type ScholarshipRecord, type ScholarshipTrack } from '../lib/api';
import { Card, EmptyState, LoadingState, Badge } from './ui';
import { LOANS } from '../data';
import { isPlaceholderUrl } from '../lib/funding';

const STATUSES = ['Interested', 'Applied', 'Under Review', 'Accepted', 'Rejected'];

export function ScholarshipsScreen() {
  const [list, setList] = useState<ScholarshipRecord[]>([]);
  const [tracked, setTracked] = useState<(ScholarshipTrack & { scholarship: ScholarshipRecord })[]>([]);
  const [destination, setDestination] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [l, t] = await Promise.all([
        api.scholarships.list(destination ? { destination } : {}),
        api.scholarships.tracked(),
      ]);
      setList(l.scholarships);
      setTracked(t.tracked);
    } catch {
      setError('Could not load funding options. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [destination]);

  useEffect(() => { load(); }, [load]);

  const track = async (id: string) => {
    setBusyId(id);
    setError('');
    try {
      await api.scholarships.track(id);
      await load();
    } catch {
      setError('Could not track this scholarship. Please try again.');
    } finally {
      setBusyId('');
    }
  };
  const setStatus = async (id: string, status: string) => {
    setBusyId(id);
    setError('');
    try {
      await api.scholarships.updateStatus(id, status);
      await load();
    } catch {
      setError('Could not update the application status. Please try again.');
    } finally {
      setBusyId('');
    }
  };

  const filtered = list.filter((s) => !isPlaceholderUrl(s.applicationUrl)).filter((s) =>
    s.name.toLowerCase().includes(q.toLowerCase()) || s.eligibility.toLowerCase().includes(q.toLowerCase())
  );
  const loans = LOANS.filter((loan) =>
    !isPlaceholderUrl(loan.link) &&
    `${loan.name} ${loan.bank} ${loan.eligibility}`.toLowerCase().includes(q.toLowerCase())
  );
  const trackedIds = new Set(tracked.map((t) => t.scholarship_id));

  if (loading) return <LoadingState label="Loading scholarships…" />;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-neutral-800">Scholarships & Loans</h1>
        <p className="text-sm text-neutral-500">Explore opportunities and track the ones you apply to.</p>
      </div>

      {/* Filters */}
      {error && <div role="alert" className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><AlertTriangle className="size-4 shrink-0" />{error}</div>}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-2">
          <Filter className="size-4 text-neutral-400" />
          <select value={destination} onChange={(e) => setDestination(e.target.value)} className="bg-transparent text-sm outline-none">
            <option value="">All destinations</option>
            <option value="India">India</option>
            <option value="Abroad">Abroad</option>
          </select>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search scholarships and loans…"
          className="flex-1 rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
      </div>

      {/* Tracked */}
      {tracked.length > 0 && (
        <Card>
          <h2 className="mb-3 text-sm font-semibold text-neutral-700">Your tracked scholarships</h2>
          <div className="space-y-3">
            {tracked.map((t) => (
              <div key={t.id} className="flex flex-col gap-2 rounded-xl border border-neutral-100 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="font-medium text-neutral-800">{t.scholarship.name}</div>
                  <div className="text-xs text-neutral-500">{t.scholarship.amount} · due {t.scholarship.deadline}</div>
                  {isPlaceholderUrl(t.scholarship.applicationUrl) && (
                    <div className="mt-1 text-xs text-amber-700">This saved opportunity has no verified application link.</div>
                  )}
                </div>
                <select value={t.applicationStatus} disabled={busyId === t.id} onChange={(e) => setStatus(t.id, e.target.value)}
                  className="rounded-lg border border-neutral-200 px-2 py-1 text-xs outline-none focus:border-indigo-400">
                  {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Available */}
      <Card>
        <h2 className="mb-3 text-sm font-semibold text-neutral-700">Available scholarships</h2>
        {filtered.length === 0 ? (
          <EmptyState icon={<Filter className="size-8" />} title="No scholarships found" description="Try a different search or destination filter." />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {filtered.map((s) => {
              const isTracked = trackedIds.has(s.id);
              const t = tracked.find((x) => x.scholarship_id === s.id);
              return (
                <div key={s.id} className="rounded-xl border border-neutral-200 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-medium text-neutral-800">{s.name}</h3>
                      <p className="mt-0.5 text-xs text-neutral-500">{s.amount}</p>
                    </div>
                    {isTracked ? <Badge tone="emerald">Tracking</Badge> : <Badge tone="neutral">{s.forAbroad ? 'Abroad' : 'India'}</Badge>}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-neutral-500">{s.eligibility}</p>
                  <div className="mt-3 flex items-center justify-between border-t border-neutral-100 pt-3">
                    <span className="text-xs text-neutral-400">Deadline: {s.deadline}</span>
                    <div className="flex gap-2">
                      {s.applicationUrl ? (
                        <a href={s.applicationUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline">
                          Apply <ExternalLink className="size-3" />
                        </a>
                      ) : (
                        <span className="text-xs text-neutral-400">No official link yet</span>
                      )}
                      {isTracked && t ? (
                        <span className="text-xs text-neutral-500">Already tracking</span>
                      ) : (
                        <button disabled={busyId === s.id} onClick={() => track(s.id)} className="flex items-center gap-1 rounded-full bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
                          <Plus className="size-3.5" /> Track
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
      <Card>
        <h2 className="mb-3 text-sm font-semibold text-neutral-700">Education loans</h2>
        <p className="mb-3 text-xs text-neutral-500">Loan terms can change; confirm rates and eligibility with the lender before applying.</p>
        {loans.length === 0 ? (
          <p className="text-sm text-neutral-500">No loan options match this search.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {loans.map((loan) => (
              <div key={loan.id} className="rounded-xl border border-neutral-200 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-medium text-neutral-800">{loan.name}</h3>
                    <p className="text-xs text-neutral-500">{loan.bank}</p>
                  </div>
                  {loan.verified && <Badge tone="emerald">Verified</Badge>}
                </div>
                <p className="mt-2 text-sm font-semibold text-emerald-700">{loan.amount}</p>
                <dl className="mt-2 space-y-1 text-xs text-neutral-600">
                  <div><dt className="inline text-neutral-400">Interest: </dt><dd className="inline">{loan.interest}</dd></div>
                  <div><dt className="inline text-neutral-400">Tenure: </dt><dd className="inline">{loan.tenure}</dd></div>
                  <div><dt className="inline text-neutral-400">Eligibility: </dt><dd className="inline">{loan.eligibility}</dd></div>
                </dl>
                <a href={loan.link} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline">
                  Official site <ExternalLink className="size-3" />
                </a>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
