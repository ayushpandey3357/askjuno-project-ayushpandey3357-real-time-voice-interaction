// ============================================================================
// ASK JUNO — Student Dashboard
// ============================================================================

import {
  Heart,
  MapPin,
  Wallet,
  GraduationCap,
  Sparkles,
  Trash2,
  ArrowUpRight,
} from 'lucide-react';
import { SERVICES, annualCostINR, displayUniversityName, formatFees } from '../data';
import type { College, StudentProfile } from '../types';
import { Badge, Card, EmptyState } from './ui';
import { formatLocationDisplay } from '../lib/valueFirst';
import { api } from '../lib/api';
import { useCallback, useEffect, useState } from 'react';

export function StudentDashboard({
  profile,
  saved,
  setSaved,
  onOpenDetails,
}: {
  profile: StudentProfile;
  saved: Set<string>;
  setSaved: (s: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
  onOpenDetails: (c: College) => void;
}) {
    const [savedRecords, setSavedRecords] = useState<{ id: string; college: College | null }[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [savedError, setSavedError] = useState('');
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set());
  const loadSaved = useCallback(async () => {
    setLoadingSaved(true);
    setSavedError('');
    try {
      const res = await api.colleges.saved();
      setSavedRecords(res.saved.map((item) => ({ id: item.id, college: item.college })));
    } catch (err) {
      setSavedError(err instanceof Error ? err.message : 'Could not load saved universities.');
    } finally {
      setLoadingSaved(false);
    }
  }, []);
  useEffect(() => {
    void loadSaved();
  }, [loadSaved]);
    const retry = async (id: string) => {
    if (retryingIds.has(id)) return;
    setRetryingIds((prev) => new Set(prev).add(id));
    setSavedError('');
    try {
      const res = await api.colleges.retry(id);
      if (res.college) {
        setSavedRecords((prev) => prev.map((row) => (row.id === id ? { ...row, college: res.college } : row)));
      } else {
        setSavedError('University details unavailable.');
      }
    } catch (err) {
      setSavedError(err instanceof Error ? err.message : 'Could not retry loading this university.');
    } finally {
      setRetryingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const progress = computeProgress(profile);

  return (
    <div className="space-y-5">
      <h2 className="font-serif text-xl font-semibold">Student dashboard</h2>

      {/* Progress */}
      <Card>
        <h3 className="mb-3 text-sm font-semibold">Application progress</h3>
        <div className="space-y-2">
          {progress.map((p) => (
            <div key={p.label} className="flex items-center gap-3">
              <span className="w-32 shrink-0 text-sm text-neutral-500">
                {p.label}
              </span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-neutral-100">
                <div
                  className={`h-full rounded-full ${
                    p.done ? 'bg-indigo-600' : 'bg-neutral-300'
                  }`}
                  style={{ width: `${p.pct}%` }}
                />
              </div>
              <span className="w-8 text-right text-xs text-neutral-400">
                {p.done ? '✓' : '—'}
              </span>
            </div>
          ))}
        </div>
      </Card>

      {/* Academic profile */}
      <Card>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <GraduationCap className="size-4 text-indigo-600" /> Academic profile
        </h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <ProfileRow label="Destination" value={profile.destination || '—'} />
          <ProfileRow label="Location" value={formatLocationDisplay(profile.location) || profile.location || '—'} />
          <ProfileRow label="Programme" value={profile.level || '—'} />
          <ProfileRow label="Course" value={profile.course || '—'} />
          <ProfileRow
            label="Budget (annual)"
            value={profile.budget ? `₹${Number(profile.budget).toLocaleString('en-IN')}` : '—'}
          />
          <ProfileRow
            label="Qualification"
            value={profile.academicQualification || profile.academicDetails?.degreeName || '—'}
          />
          <ProfileRow
            label="Academic score"
            value={
              profile.marks
                ? `${profile.marks}%`
                : profile.academicDetails?.percentageOrCgpa || (profile.marksUploaded ? 'Uploaded' : '—')
            }
          />
          <ProfileRow label="Examination" value={profile.examName || '—'} />
          <ProfileRow label="Passing / expected year" value={profile.passingYear || '—'} />
          {profile.entranceScore !== '' && profile.entranceScore != null && (
            <ProfileRow label="Entrance score" value={`${profile.entranceScore}%`} />
          )}
          <ProfileRow label="Accommodation" value={profile.accommodation || '—'} />
          <ProfileRow
            label="Accommodation budget"
            value={profile.hostelBudget ? `₹${Number(profile.hostelBudget).toLocaleString('en-IN')}/mo` : '—'}
          />
          {profile.services.length > 0 && (
            <ProfileRow
              label="Additional services"
              value={SERVICES.filter((sv) => profile.services.includes(sv.value))
                .map((sv) => sv.label)
                .join(', ')}
            />
          )}
          <ProfileRow label="Email" value={profile.studentEmail || '—'} />
        </div>
        {profile.marksUploaded && !profile.marks && (
          <p className="mt-2 text-xs text-amber-600">
            Scorecard uploaded, but marks not extracted — enter marks to refine recommendations.
          </p>
        )}
      </Card>

      {/* Saved colleges */}
      <div>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Heart className="size-4 text-rose-500" /> Saved colleges ({saved.size})
        </h3>
        {savedError && (
          <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <span>{savedError}</span>
            <button type="button" onClick={() => void loadSaved()} disabled={loadingSaved} className="shrink-0 font-semibold underline disabled:opacity-50">
              Retry
            </button>
          </div>
        )}
        {loadingSaved && savedRecords.length === 0 ? (
          <p className="text-sm text-neutral-500">Loading saved universities…</p>
        ) : savedRecords.length === 0 ? (
          savedError ? null : (
            <EmptyState
              icon={<Heart className="size-10" />}
              title="No saved colleges yet"
              description="Shortlist colleges from recommendations or discovery and they'll appear here."
            />
          )
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {savedRecords.map(({ id: recordId, college: c }) =>
              c ? (
                <Card key={recordId} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="truncate font-semibold">{displayUniversityName(c)}</h4>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-neutral-500">
                      <MapPin className="size-3" /> {c.city}, {c.country}
                    </p>
                  </div>
                  <button
                    onClick={async () => {
                      try {
                        await api.colleges.remove(recordId);
                        setSavedRecords((prev) => prev.filter((r) => r.id !== recordId));
                        setSaved((s) => {
                          const n = new Set(s);
                          n.delete(c.id);
                          return n;
                        });
                      } catch {
                        setSavedError('Could not remove saved university.');
                      }
                    }}
                    className="rounded-full p-1.5 text-neutral-400 hover:bg-rose-50 hover:text-rose-500"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1 text-neutral-500">
                    <Wallet className="size-3" /> {formatFees(c)}
                  </span>
                  <button
                    onClick={() => onOpenDetails(c)}
                    className="font-medium text-indigo-600 hover:underline"
                  >
                    View <ArrowUpRight className="inline size-3" />
                  </button>
                </div>
                <div className="mt-2">
                  <Badge tone={annualCostINR(c) <= Number(profile.budget || Infinity) ? 'neutral' : 'amber'}>
                    {feeInININRLabel(c, profile.budget)}
                  </Badge>
                </div>
              </Card>
              ) : (
                <Card key={recordId} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="truncate font-semibold">University details unavailable</h4>
                      <p className="mt-0.5 text-xs text-neutral-500">Saved university ID: {recordId}</p>
                    </div>
                    <button
                      onClick={async () => {
                        try {
                          await api.colleges.remove(recordId);
                          setSavedRecords((prev) => prev.filter((r) => r.id !== recordId));
                        } catch {
                          setSavedError('Could not remove saved university.');
                        }
                      }}
                      className="rounded-full p-1.5 text-neutral-400 hover:bg-rose-50 hover:text-rose-500"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                  <div className="mt-2">
                    <button
                      onClick={() => void retry(recordId)}
                      disabled={retryingIds.has(recordId)}
                      className="text-xs font-medium text-indigo-600 hover:underline disabled:opacity-50"
                    >
                      {retryingIds.has(recordId) ? 'Retrying…' : 'Retry'}
                    </button>
                  </div>
                </Card>
              )
            )}
          </div>
        )}
      </div>

      {/* Scholarships shortcut */}
      <Card className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-indigo-600" />
          <div>
            <p className="text-sm font-semibold">Scholarship opportunities</p>
            <p className="text-xs text-neutral-500">
              {profile.needsScholarship
                ? 'You indicated you need funding — review matching scholarships.'
                : 'Explore scholarships matching your destination.'}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function ProfileRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm text-neutral-400">{label}</span>
      <span className="text-right font-medium text-neutral-800">{value}</span>
    </div>
  );
}

function feeInININRLabel(c: College, budget: number | ''): string {
  if (!budget || annualCostINR(c) <= 0) return 'Insufficient cost information';
  return annualCostINR(c) <= Number(budget)
    ? 'Tuition fits budget · full cost unknown'
    : 'Listed tuition above budget';
}

function computeProgress(profile: StudentProfile) {
  const steps = [
    { label: 'Destination', done: !!profile.destination },
    { label: 'Location', done: !!profile.location },
    { label: 'Programme', done: !!profile.level },
    { label: 'Course', done: !!profile.course },
    { label: 'Scorecard', done: !!profile.marks || !!profile.examName },
    { label: 'Budget', done: !!profile.budget },
    { label: 'Accommodation', done: !!profile.accommodation },
    { label: 'Email', done: !!profile.studentEmail },
  ];
  const done = steps.filter((s) => s.done).length;
  return steps.map((s) => ({
    ...s,
    pct: Math.round((done / steps.length) * 100),
  }));
}
