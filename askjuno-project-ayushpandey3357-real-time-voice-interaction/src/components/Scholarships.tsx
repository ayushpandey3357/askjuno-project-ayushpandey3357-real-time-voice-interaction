// ============================================================================
// ASK JUNO — Scholarships & Education Loans
// ============================================================================

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  Wallet,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import { LOANS } from '../data';
import {
  filterScholarshipsForDestination,
  INITIAL_SCHOLARSHIP_VIEW_STATE,
  performScholarshipLoad,
  SCHOLARSHIPS_EMPTY_MESSAGE,
  type ScholarshipViewState,
} from '../lib/scholarshipService';
import { isPlaceholderUrl } from '../lib/funding';
import type { Destination } from '../types';
import { Badge, Card, EmptyState, LoadingState } from './ui';

export function Scholarships({
  destination,
}: {
  destination: Destination | '';
}) {
  const [view, setView] = useState<ScholarshipViewState>(INITIAL_SCHOLARSHIP_VIEW_STATE);
  const loadScholarships = useCallback(
    (force = false) => performScholarshipLoad(force, setView),
    [],
  );

  useEffect(() => {
    void loadScholarships();
  }, [loadScholarships]);

  return (
    <ScholarshipsView
      view={view}
      destination={destination}
      onRetry={() => void loadScholarships(true)}
    />
  );
}

export function ScholarshipsView({
  view,
  destination,
  onRetry,
}: {
  view: ScholarshipViewState;
  destination: Destination | '';
  onRetry: () => void;
}) {
  const { loading, result } = view;
  const visibleScholarships = filterScholarshipsForDestination(result.scholarships, destination)
    .filter((s) => !isPlaceholderUrl(s.link));

  return (
    <div className="space-y-6">
      {/* Scholarships */}
      <div>
        <h2 className="mb-3 flex items-center gap-2 font-serif text-lg font-semibold">
          <Sparkles className="size-5 text-indigo-600" /> Scholarships
        </h2>
        {loading ? (
          <LoadingState label="Loading scholarships from the Scholarship Engine…" />
        ) : result.error ? (
          <div role="alert" className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 sm:flex-row sm:items-center">
            <span className="flex-1">{result.error}</span>
            <button
              type="button"
              onClick={onRetry}
              className="self-start font-semibold underline sm:self-auto"
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            {result.notice && (
              <div role="status" className="mb-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>{result.notice}</span>
              </div>
            )}
            {visibleScholarships.length === 0 ? (
              result.status === 'degraded' ? null : (
                <EmptyState
                  icon={<Sparkles className="size-8" />}
                  title={SCHOLARSHIPS_EMPTY_MESSAGE}
                  description="Try another destination or check again later."
                />
              )
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
            {visibleScholarships.map((s) => (
              <Card key={s.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold">{s.name}</h3>
                    <p className="text-xs text-neutral-500">{s.provider}</p>
                  </div>
                  {s.verified ? (
                    <Badge tone="emerald">Verified</Badge>
                  ) : (
                    <Badge tone="amber">Unverified</Badge>
                  )}
                </div>
                <p className="mt-2 text-sm font-semibold text-indigo-600">
                  {s.amount}
                </p>
                <p className="mt-1 text-xs text-neutral-500">{s.eligibility}</p>
                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1 text-neutral-500">
                    <CalendarClock className="size-3.5" /> Deadline: {s.deadline}
                  </span>
                  {s.link && (
                    <a
                      href={s.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 font-medium text-indigo-600 hover:underline"
                    >
                      Apply <ArrowUpRight className="size-3.5" />
                    </a>
                  )}
                </div>
              </Card>
            ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Loans */}
      <div>
        <h2 className="mb-3 flex items-center gap-2 font-serif text-lg font-semibold">
          <Wallet className="size-5 text-emerald-600" /> Education loans
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {LOANS.map((l) => (
            <Card key={l.id} className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{l.name}</h3>
                  <p className="text-xs text-neutral-500">{l.bank}</p>
                </div>
                {l.verified ? (
                  <Badge tone="emerald">Verified</Badge>
                ) : (
                  <Badge tone="amber">Unverified</Badge>
                )}
              </div>
              <p className="mt-2 text-sm font-semibold text-emerald-600">
                {l.amount}
              </p>
              <dl className="mt-2 space-y-1 text-xs">
                <div>
                  <dt className="text-neutral-400">Interest</dt>
                  <dd className="font-medium">{l.interest}</dd>
                </div>
                <div>
                  <dt className="text-neutral-400">Tenure</dt>
                  <dd className="font-medium">{l.tenure}</dd>
                </div>
                <div>
                  <dt className="text-neutral-400">Eligibility</dt>
                  <dd className="font-medium">{l.eligibility}</dd>
                </div>
              </dl>
              <a
                href={l.link}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
              >
                Apply <ArrowUpRight className="size-3.5" />
              </a>
            </Card>
          ))}
        </div>
      </div>

      {/* Transparency note */}
      <Card className="border-amber-100 bg-amber-50/40">
        <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-amber-700">
          <AlertTriangle className="size-4" /> Transparency note
        </h3>
        <p className="text-sm text-neutral-600">
          Scholarships load live from the Scholarship Engine. Loan details are
          drawn from official portals where available and clearly labelled
          verified or unverified. Deadlines and terms change — always confirm on
          the official application link before applying. Ask Juno does not issue
          scholarships or loans directly.
        </p>
      </Card>
    </div>
  );
}
