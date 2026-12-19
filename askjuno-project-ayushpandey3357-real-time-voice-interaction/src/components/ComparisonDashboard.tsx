// ============================================================================
// ASK JUNO — Comparison Dashboard (3 colleges)
// ============================================================================

import { Fragment } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Trophy,
  AlertTriangle,
  X,
} from 'lucide-react';
import { buildComparison, compareStrengths } from '../lib/recommender';
import type { College } from '../types';
import { displayUniversityName } from '../data';
import { Badge, Button, Card } from './ui';

export function ComparisonDashboard({
  colleges,
  onBack,
  onRemove,
  onOpenDetails,
}: {
  colleges: College[];
  onBack: () => void;
  onRemove: (id: string) => void;
  onOpenDetails: (c: College) => void;
}) {
  const rows = buildComparison(colleges);
  const { strengths, weaknesses } = compareStrengths(colleges);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <Button variant="ghost" onClick={onBack} className="gap-1">
          <ArrowLeft className="size-4" /> Back
        </Button>
        <h2 className="font-serif text-xl font-semibold">Compare colleges</h2>
      </div>

      {colleges.length < 3 ? (
        <Card className="text-sm text-neutral-500">
          Add more colleges to compare. You can compare up to three at a time.
        </Card>
      ) : (
        <>
          {/* College headers */}
          <div className="grid gap-3 lg:grid-cols-3">
            {colleges.map((c, i) => (
              <Card key={c.id} className="relative p-4">
                <button
                  onClick={() => onRemove(c.id)}
                  className="absolute right-2 top-2 rounded-full p-1 text-neutral-300 hover:bg-neutral-100 hover:text-neutral-500"
                >
                  <X className="size-3.5" />
                </button>
                <h3 className="font-semibold leading-tight">{displayUniversityName(c)}</h3>
                <p className="mt-0.5 text-xs text-neutral-500">
                  {c.city}, {c.country}
                </p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {c.verified ? (
                    <Badge tone="emerald">
                      <BadgeCheck className="size-3" /> Verified
                    </Badge>
                  ) : (
                    <Badge tone="amber">Unverified</Badge>
                  )}
                </div>
                <Button
                  variant="ghost"
                  className="mt-3 gap-1"
                  onClick={() => onOpenDetails(c)}
                >
                  Details <ArrowUpRight className="size-3.5" />
                </Button>
                <span className="sr-only">{i}</span>
              </Card>
            ))}
          </div>

          {/* Comparison table */}
          <Card className="overflow-hidden p-0">
            <div className="grid grid-cols-[1fr_1fr_1fr_1fr]">
              <div className="border-b border-neutral-100 bg-neutral-50 p-3 text-xs font-semibold text-neutral-500">
                Field
              </div>
              {colleges.map((c) => (
                <div
                  key={c.id}
                  className="border-b border-neutral-100 bg-neutral-50 p-3 text-xs font-semibold text-neutral-500"
                >
                  {displayUniversityName(c)}
                </div>
              ))}
              {rows.map((row) => (
                <Fragment key={row.label}>
                  <div className="border-b border-neutral-100 p-3 text-sm font-medium text-neutral-700">
                    {row.label}
                  </div>
                  {row.values.map((v, i) => (
                    <div
                      key={`${row.label}-${i}`}
                      className="border-b border-neutral-100 p-3 text-sm text-neutral-600"
                    >
                      {String(v)}
                    </div>
                  ))}
                </Fragment>
              ))}
            </div>
          </Card>

          {/* Strengths & weaknesses */}
          <div className="grid gap-3 sm:grid-cols-2">
            <Card className="border-emerald-100 bg-emerald-50/40">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-emerald-700">
                <Trophy className="size-4" /> Strengths
              </h3>
              <ul className="space-y-1 text-sm text-neutral-700">
                {strengths.map((s, i) => (
                  <li key={i}>• {s}</li>
                ))}
              </ul>
            </Card>
            <Card className="border-amber-100 bg-amber-50/40">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-700">
                <AlertTriangle className="size-4" /> Considerations
              </h3>
              <ul className="space-y-1 text-sm text-neutral-700">
                {weaknesses.length > 0 ? (
                  weaknesses.map((w, i) => (
                    <li key={i}>• {w}</li>
                  ))
                ) : (
                  <li>All key data verified for these colleges.</li>
                )}
              </ul>
            </Card>
          </div>

          <p className="text-xs text-neutral-400">
            Comparison is based on the data available from each college's source.
            Missing fields are marked "—" and are not used to penalise a college.
          </p>
        </>
      )}
    </div>
  );
}
