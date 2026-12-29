// ============================================================================
// ASK JUNO — My Colleges (saved + recommended)
// ============================================================================
import { useEffect, useState, useCallback } from 'react';
import { AlertTriangle, Bookmark, Plus, X, ExternalLink, Search } from 'lucide-react';
import { api, type College, type Recommendation, type SavedCollegeRecord } from '../lib/api';
import { Card, EmptyState, LoadingState, Badge } from './ui';
import type { NavKey } from './Sidebar';
import type { PortalUniversityResultsResponse } from '../types';
import { addComparedCollegeId } from '../lib/compare';
import { addSavedCollegeToList } from '../lib/savedColleges';
import { applyUniversityPriorityOrder, hasUniversityRankingPriority } from '../lib/universityRanking';
import { useAuth } from '../lib/auth';
import { displayUniversityName } from '../data';

const RECOMMENDATIONS_PAGE_SIZE = 12;

export function MyColleges({ onNavigate }: { onNavigate: (k: NavKey) => void }) {
  const { accountState } = useAuth();
  const profile = accountState?.profile;
  const [tab, setTab] = useState<'saved' | 'recommended'>('recommended');
  const [saved, setSaved] = useState<(SavedCollegeRecord & { college: College | null })[]>([]);
  const [recs, setRecs] = useState<(Recommendation & { saved: boolean })[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [recsError, setRecsError] = useState('');
  const [q, setQ] = useState('');
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set());
  const [visibleRecommendations, setVisibleRecommendations] = useState(RECOMMENDATIONS_PAGE_SIZE);
  const [recsDataset, setRecsDataset] = useState<PortalUniversityResultsResponse['dataset'] | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setRecsError('');
    setRecsDataset(null);
    try {
      const [s, r] = await Promise.all([api.colleges.saved(), api.colleges.recommendations()]);
      setSaved(s.saved);
      if (r.status && r.status !== 'ok') {
        setRecsError(r.message || 'No live college records are available right now. Please try again later.');
      } else {
        setRecs(r.recommendations);
        setRecsDataset(r.dataset ?? null);
        setVisibleRecommendations(RECOMMENDATIONS_PAGE_SIZE);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your colleges. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (id: string) => {
    setError('');
    try {
      await api.colleges.remove(id);
      setSaved((s) => s.filter((x) => x.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove the college. Please try again.');
    }
  };

  const save = async (collegeId: string) => {
    setError('');
    try {
      const res = await api.colleges.save(collegeId);
      setRecs((r) => r.map((x) => (x.college.id === collegeId ? { ...x, saved: true } : x)));
      const rec = recs.find((x) => x.college.id === collegeId);
      if (rec) {
        setSaved((s) => addSavedCollegeToList(s, { ...res.saved, college: rec.college }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the college. Please try again.');
    }
  };

  const compare = async (collegeId: string) => {
    setError('');
    try {
      const { state } = await api.account.state();
      const next = addComparedCollegeId(state.comparedCollegeIds, collegeId);
      await api.account.saveComparedCollegeIds(next);
      onNavigate('compare');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the comparison. Please try again.');
    }
  };

  const retry = async (id: string) => {
    if (retryingIds.has(id)) return;
    setRetryingIds((prev) => new Set(prev).add(id));
    setError('');
    try {
      const res = await api.colleges.retry(id);
      if (res.college) {
        setSaved((prev) => prev.map((row) => (row.id === id ? { ...row, college: res.college } : row)));
      } else {
        setError('University details unavailable.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not retry loading this university.');
    } finally {
      setRetryingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const unsave = async (id: string) => {
    const rec = recs.find((r) => r.college.id === id);
    const savedRow = saved.find((x) => x.college?.id === id);
    if (savedRow) await remove(savedRow.id);
    if (rec) setRecs((r) => r.map((x) => (x.college.id === id ? { ...x, saved: false } : x)));
  };

  if (loading) return <LoadingState label="Loading colleges…" />;

  const recsIncomplete = recsDataset?.complete === false || recsDataset?.partial === true;
  const providerTotal = recsDataset?.providerTotal ?? recsDataset?.upstreamTotal ?? null;
  const pageFailures = Array.isArray(recsDataset?.pageErrors) ? recsDataset.pageErrors.length : 0;
  const partialNote = recsIncomplete
    ? `MeetUniversity returned a partial catalogue: ${recsDataset?.fetchedCourses ?? recs.length} matching course records were loaded${providerTotal != null ? ` from a provider total of ${providerTotal}` : ''}${recsDataset?.requestedPages ? ` across ${recsDataset.requestedPages} page${recsDataset.requestedPages === 1 ? '' : 's'}` : ''}.${pageFailures > 0 ? ` ${pageFailures} provider page${pageFailures === 1 ? '' : 's'} failed.` : ''} Recommendations cover only the loaded records.`
    : '';

  const filteredSaved = saved.filter((s) => {
    if (!s.college) return true;
    return displayUniversityName(s.college).toLowerCase().includes(q.toLowerCase());
  });
  const filteredRecs = recs.filter((r) => displayUniversityName(r.college).toLowerCase().includes(q.toLowerCase()));
  // Order the complete filtered recommendation set before the 12-row page
  // slice, so Load more continues in ranking order rather than re-sorting each
  // page independently.
  const orderedRecs = applyUniversityPriorityOrder(filteredRecs, (r) => r.college, profile);
  const shownRecs = orderedRecs.slice(0, visibleRecommendations);
  const remainingRecs = Math.max(0, orderedRecs.length - shownRecs.length);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-neutral-800">My Colleges</h1>
        <p className="text-sm text-neutral-500">Saved colleges and your personalised recommendations.</p>
      </div>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <span>{error}</span>
          <button type="button" onClick={() => void load()} className="shrink-0 font-semibold underline">Retry</button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-full bg-neutral-100 p-0.5">
          <button onClick={() => setTab('recommended')} className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${tab === 'recommended' ? 'bg-white text-indigo-600 shadow-sm' : 'text-neutral-500'}`}>Recommended</button>
          <button onClick={() => setTab('saved')} className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${tab === 'saved' ? 'bg-white text-indigo-600 shadow-sm' : 'text-neutral-500'}`}>Saved ({saved.length})</button>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-neutral-200 px-3 py-1.5">
          <Search className="size-4 text-neutral-400" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setVisibleRecommendations(RECOMMENDATIONS_PAGE_SIZE);
            }}
            placeholder="Search…"
            className="w-40 bg-transparent text-sm outline-none"
          />
        </div>
      </div>

      {tab === 'saved' ? (
        filteredSaved.length === 0 ? (
          <EmptyState icon={<Bookmark className="size-8" />} title="No saved colleges yet"
            description="Browse recommendations and save the ones you like."
            action={<button onClick={() => setTab('recommended')} className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Browse recommendations</button>} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {filteredSaved.map((s) =>
              s.college ? (
                <SavedCard key={s.id} college={s.college} onRemove={() => remove(s.id)} onCompare={() => void compare(s.collegeId)} />
              ) : (
                <Card key={s.id} className="p-5">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-semibold text-neutral-800">University details unavailable</h3>
                      <p className="text-xs text-neutral-500">Saved university ID: {s.collegeId}</p>
                    </div>
                    <button onClick={() => remove(s.id)} className="text-neutral-400 hover:text-rose-600"><X className="size-4" /></button>
                  </div>
                  <div className="mt-3">
                    <button
                      onClick={() => void retry(s.id)}
                      disabled={retryingIds.has(s.id)}
                      className="text-xs font-medium text-indigo-600 hover:underline disabled:opacity-50"
                    >
                      {retryingIds.has(s.id) ? 'Retrying…' : 'Retry'}
                    </button>
                  </div>
                </Card>
              )
            )}
          </div>
        )
      ) : (
        <>
          {recsError && (
            <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <span>{recsError}</span>
              <button type="button" onClick={() => void load()} className="shrink-0 font-semibold underline">Retry</button>
            </div>
          )}
          {partialNote && (
            <div role="status" className="flex items-start gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-600">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
              <span>{partialNote}</span>
            </div>
          )}
          {hasUniversityRankingPriority(profile) && !recsError && filteredRecs.length > 0 && (
            <p className="text-xs text-neutral-500">
              Ordered by the live published university ranking; records without a usable ranking follow the ranked list.
            </p>
          )}
          {filteredRecs.length === 0 ? (
            recsError ? null : (
              <EmptyState icon={<Search className="size-8" />} title="No recommendations yet"
                description="Complete your admission profile to get personalised college recommendations."
                action={<button onClick={() => onNavigate('counsellor')} className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Start journey</button>} />
            )
          ) : (
            <div className="space-y-3">
              {shownRecs.map((r) => (
                <RecRow key={r.college.id} rec={r} onSave={() => save(r.college.id)} onUnsave={() => unsave(r.college.id)} />
              ))}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <p className="text-xs text-neutral-500">
                  Showing {shownRecs.length} of {filteredRecs.length} recommended universities.
                </p>
                {remainingRecs > 0 && (
                  <button
                    type="button"
                    onClick={() => setVisibleRecommendations((current) => Math.min(current + RECOMMENDATIONS_PAGE_SIZE, filteredRecs.length))}
                    className="rounded-full border border-neutral-300 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:border-indigo-400"
                  >
                    Load {Math.min(RECOMMENDATIONS_PAGE_SIZE, remainingRecs)} more
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SavedCard({ college, onRemove, onCompare }: { college: College; onRemove: () => void; onCompare: () => void }) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between">
        <div>
          <h3 className="font-semibold text-neutral-800">{displayUniversityName(college)}</h3>
          <p className="text-xs text-neutral-500">{college.city}, {college.country}</p>
        </div>
        <button onClick={onRemove} className="text-neutral-400 hover:text-rose-600"><X className="size-4" /></button>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {college.courses.slice(0, 3).map((c) => <span key={c} className="rounded-md bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600">{c}</span>)}
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-neutral-100 pt-3 text-sm">
        <span className="text-neutral-500">{college.annualFees.toLocaleString('en-IN')} {college.currency}/yr</span>
        <div className="flex gap-2">
          <button onClick={onCompare} className="text-xs font-medium text-indigo-600 hover:underline">Compare</button>
          <a href={college.sourceUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-indigo-600">View <ExternalLink className="size-3" /></a>
        </div>
      </div>
    </Card>
  );
}

function RecRow({ rec, onSave, onUnsave }: { rec: Recommendation & { saved: boolean }; onSave: () => void; onUnsave: () => void }) {
  const c = rec.college;
  return (
    <Card className="p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-neutral-800">{displayUniversityName(c)}</h3>
            <Badge tone={rec.eligibilityStatus === 'eligible' ? 'emerald' : rec.eligibilityStatus === 'does_not_meet_published_requirements' ? 'amber' : 'neutral'}>
              {rec.eligibilityStatus === 'eligible'
                ? 'Eligible (published criteria)'
                : rec.eligibilityStatus === 'potentially_eligible'
                  ? 'Potentially eligible'
                  : rec.eligibilityStatus === 'does_not_meet_published_requirements'
                    ? 'Does not meet published requirements'
                    : 'Missing eligibility information'}
            </Badge>
          </div>
          <p className="text-xs text-neutral-500">{c.city}, {c.country} · {c.type}{c.ranking ? ` · Ranking: ${c.ranking}` : ''}</p>
          {rec.reasons.slice(0, 2).map((r, i) => <p key={i} className="mt-1 text-xs text-neutral-500">✓ {r}</p>)}
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-xs font-semibold text-indigo-600">{rec.budgetStatusLabel}</div>
            <div className="text-[10px] text-neutral-400">{rec.matchPercent != null ? `${rec.matchPercent}% verified match` : 'No admission percentage'}</div>
          </div>
          {rec.saved ? (
            <button onClick={onUnsave} className="rounded-full border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:text-rose-600">Saved ✓</button>
          ) : (
            <button onClick={onSave} className="flex items-center gap-1 rounded-full bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"><Plus className="size-3.5" /> Save</button>
          )}
        </div>
      </div>
    </Card>
  );
}
