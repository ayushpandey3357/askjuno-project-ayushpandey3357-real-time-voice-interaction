// ============================================================================
// ASK JUNO — Application Tracker
// ============================================================================
import { useEffect, useState, useCallback } from 'react';
import { Plus, Trash2, ClipboardList } from 'lucide-react';
import { api, type ApplicationStatus, type College } from '../lib/api';
import { Card, EmptyState, LoadingState, Badge } from './ui';
import type { NavKey } from './Sidebar';
import { displayUniversityName } from '../data';

const STATUSES = ['Interested', 'Shortlisted', 'Application Started', 'Applied', 'Under Review', 'Accepted', 'Rejected'];

const STATUS_TONE: Record<string, 'neutral' | 'indigo' | 'amber' | 'emerald' | 'rose'> = {
  Interested: 'neutral',
  Shortlisted: 'indigo',
  'Application Started': 'amber',
  Applied: 'amber',
  'Under Review': 'indigo',
  Accepted: 'emerald',
  Rejected: 'rose',
};

export function Applications({ onNavigate }: { onNavigate: (k: NavKey) => void }) {
  const [apps, setApps] = useState<ApplicationStatus[]>([]);
  const [list, setList] = useState<College[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState<string>('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [a, s] = await Promise.all([api.applications.list(), api.colleges.saved()]);
      setApps(a.applications);
      setList(s.saved.map((row) => row.college).filter(Boolean) as College[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your applications. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const add = async () => {
    if (!adding) return;
    setError('');
    try {
      await api.applications.create({ collegeId: adding, status: 'Interested' });
      setAdding('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the application. Please try again.');
    }
  };
  const update = async (id: string, status: string) => {
    setError('');
    try {
      await api.applications.update(id, { status });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the application status. Please try again.');
    }
  };
  const remove = async (id: string) => {
    setError('');
    try {
      await api.applications.remove(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove the application. Please try again.');
    }
  };

  if (loading) return <LoadingState label="Loading applications…" />;

  const available = list.filter((c) => !apps.some((a) => a.collegeId === c.id));

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-neutral-800">Application Tracker</h1>
        <p className="text-sm text-neutral-500">Track the status of every college you apply to.</p>
      </div>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <span>{error}</span>
          <button type="button" onClick={() => void load()} className="shrink-0 font-semibold underline">Retry</button>
        </div>
      )}

      {/* Add */}
      <Card>
        <h2 className="mb-3 text-sm font-semibold text-neutral-700">Add a college</h2>
        <div className="flex gap-2">
          <select value={adding} onChange={(e) => setAdding(e.target.value)}
            className="flex-1 rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400">
            <option value="">Select a college…</option>
            {available.map((c) => <option key={c.id} value={c.id}>{displayUniversityName(c)} ({c.city})</option>)}
        </select>
          <button onClick={add} disabled={!adding} className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-40">
            <Plus className="size-4" /> Add
          </button>
        </div>
      </Card>

      {/* List */}
      {apps.length === 0 ? (
        error ? null : (
          <EmptyState icon={<ClipboardList className="size-8" />} title="No applications yet"
            description="Add a college above to start tracking your application." />
        )
      ) : (
        <div className="space-y-3">
          {apps.map((a) => (
            <Card key={a.id} className="p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="font-medium text-neutral-800">{displayUniversityName(a.collegeName)}</div>
                  <div className="text-xs text-neutral-500">{a.location}</div>
                  {a.notes && <div className="mt-1 text-xs text-neutral-400">📝 {a.notes}</div>}
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={STATUS_TONE[a.status] || 'neutral'}>{a.status}</Badge>
                  <button onClick={() => remove(a.id)} className="text-neutral-400 hover:text-rose-600"><Trash2 className="size-4" /></button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {STATUSES.map((s) => (
                  <button key={s} onClick={() => update(a.id, s)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      a.status === s ? 'bg-indigo-50 text-indigo-700' : 'bg-neutral-50 text-neutral-500 hover:bg-neutral-100'
                    }`}>{s}</button>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      <button onClick={() => onNavigate('colleges')} className="text-sm font-medium text-indigo-600 hover:underline">Browse more colleges &rarr;</button>
    </div>
  );
}
