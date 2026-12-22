// ============================================================================
// ASK JUNO — College Comparison (up to 3)
// ============================================================================
import { useEffect, useState, useCallback } from 'react';
import { X, ExternalLink, GitCompare, AlertTriangle } from 'lucide-react';
import { api, type College } from '../lib/api';
import { Card, EmptyState, LoadingState } from './ui';
import type { NavKey } from './Sidebar';
import { toggleComparedCollegeId } from '../lib/compare';
import { displayUniversityName } from '../data';
import { CollegeProviderError, PORTAL_UNAVAILABLE_MESSAGE, readPortalItemsResponse } from '../lib/portalResponse';
export function Compare({ onNavigate }: { onNavigate: (k: NavKey) => void }) {
  const [ids, setIds] = useState<string[]>([]);
  const [colleges, setColleges] = useState<College[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (collegeIds: string[]) => {
    if (!collegeIds.length) {
      setColleges([]);
      setLoading(false);
      setError('');
      return;
    }
    setLoading(true);
    try {
      const res = await api.colleges.compare(collegeIds);
      setColleges(res.colleges);
      setError('');
    } catch {
      setColleges([]);
      setError('Could not load the comparison. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api.account.state().then(async ({ state }) => {
      if (cancelled) return;
      const saved = state.comparedCollegeIds;
      setIds(saved);
      if (!cancelled) await load(saved);
    }).catch(() => {
      if (cancelled) return;
      setError('Could not restore your saved comparison. Check your connection and try again.');
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [load]);

  const toggle = async (id: string) => {
    const next = toggleComparedCollegeId(ids, id);
    setIds(next);
    localStorage.setItem('askjuno_compare', JSON.stringify(next));
    try {
      await api.account.saveComparedCollegeIds(next);
      await load(next);
    } catch {
      setError('Could not save your comparison. Check your connection and retry.');
    }
  };

  if (loading) return <LoadingState label="Loading comparison…" />;

  const rows: { label: string; get: (c: College) => string | number }[] = [
    { label: 'Tuition fees', get: (c) => `${c.currency === 'INR' ? '₹' : c.currency === 'EUR' ? '€' : c.currency === 'GBP' ? '£' : '$'}${c.annualFees.toLocaleString('en-IN')} / year` },
    { label: 'Programme duration', get: (c) => c.programmeDuration || (c.country === 'UK' || c.country === 'Ireland' ? '1–2 yrs (PG) · 3–4 yrs (UG)' : '1.5–2 yrs (PG) · 3–4 yrs (UG)') },
    { label: 'Eligibility', get: (c) => c.admission },
    { label: 'Scholarships', get: (c) => c.scholarshipInfo || 'Merit & need-based awards (check official site)' },
    { label: 'Application deadline', get: (c) => c.applicationDeadline || 'Check official admissions portal' },
    { label: 'Location', get: (c) => `${c.city}, ${c.country}` },
    { label: 'Accommodation estimates', get: (c) => c.accommodationEstimate || c.hostel },
    { label: 'Placement', get: (c) => c.placements },
    { label: 'Ranking', get: (c) => c.ranking || '—' },
    { label: 'Accreditation', get: (c) => c.accreditation },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-neutral-800">College Comparison</h1>
          <p className="text-sm text-neutral-500">Compare up to 3 colleges side by side.</p>
        </div>
        <span className="text-xs text-neutral-400">{ids.length}/3 selected</span>
      </div>

      {/* Add from catalog */}
      <AddBar onToggle={toggle} selected={ids} />
      {error && <div role="alert" className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><AlertTriangle className="size-4 shrink-0" /><span className="flex-1">{error}</span><button onClick={() => load(ids)} className="shrink-0 font-semibold underline">Retry</button></div>}

      {colleges.length === 0 ? (
        <EmptyState icon={<GitCompare className="size-8" />} title="No colleges to compare"
          description="Pick up to 3 colleges above to compare them side by side."
          action={<button onClick={() => onNavigate('colleges')} className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Browse colleges</button>} />
      ) : (
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[640px] border-collapse">
          <thead>
            <tr className="border-b border-neutral-200">
              <th className="p-4 text-left text-xs font-semibold uppercase text-neutral-400">Field</th>
              {colleges.map((c) => (
                <th key={c.id} className="p-4 text-left">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-neutral-800">{displayUniversityName(c)}</span>
                    <button onClick={() => toggle(c.id)} className="text-neutral-400 hover:text-rose-600"><X className="size-4" /></button>
                  </div>
                  <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="text-xs text-indigo-500">View site <ExternalLink className="inline size-3" /></a>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-neutral-100">
                <td className="p-4 text-sm font-medium text-neutral-500">{r.label}</td>
                {colleges.map((c) => <td key={c.id} className="p-4 text-sm text-neutral-700">{r.get(c)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      )}
    </div>
  );
}

function AddBar({ onToggle, selected }: { onToggle: (id: string) => void; selected: string[] }) {
  const [list, setList] = useState<College[]>([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      const r = await api.portal.universities();
      const items = readPortalItemsResponse<any>(r);
      setList(items.map((u: any) => ({
        id: `portal-${u.id}`,
        name: displayUniversityName(u),
        city: Array.isArray(u.cities) ? u.cities[0] || '' : '',
        country: u.country || '',
        annualFees: 0,
        currency: 'USD',
        levels: [],
        courses: [],
      } as unknown as College)));
    } catch (err) {
      setError(err instanceof CollegeProviderError
        ? PORTAL_UNAVAILABLE_MESSAGE
        : 'Could not load universities to compare.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const filtered = list.filter((c) => displayUniversityName(c).toLowerCase().includes(q.toLowerCase()));
  return (
    <Card>
      <h2 className="mb-3 text-sm font-semibold text-neutral-700">Add a college to compare</h2>
      {error && (
        <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => void load()} disabled={loading} className="shrink-0 font-semibold underline disabled:opacity-50">
            Retry
          </button>
        </div>
      )}
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search colleges…"
        className="mb-3 w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
      <div className="flex flex-wrap gap-2">
        {filtered.map((c) => {
          const sel = selected.includes(c.id);
          const disabled = !sel && selected.length >= 3;
          return (
            <button key={c.id} disabled={disabled} onClick={() => onToggle(c.id)}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                sel ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-neutral-200 text-neutral-600 hover:border-indigo-300'
              } ${disabled ? 'cursor-not-allowed opacity-40' : ''}`}>
              {displayUniversityName(c)}
            </button>
          );
        })}
      </div>
    </Card>
  );
}
