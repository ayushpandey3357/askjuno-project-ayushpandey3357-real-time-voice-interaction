// ============================================================================
// ASK JUNO — journey indicator and stage switcher
// ============================================================================
// The persistent "where am I" strip for the three-stage journey:
// DISCOVER → EVALUATE → PLAN, with an overview tab for the whole journey.
//
// Every step is a button, so the strip works with a keyboard and tells screen
// readers which step is current. A locked stage can still be opened — it shows
// what the stage offers and what has to happen first, which is more useful than
// a dead control.
// ============================================================================

import { Fragment, useEffect, useRef } from 'react';
import { Check, ChevronRight, LayoutGrid, Lock } from 'lucide-react';
import {
  JOURNEY_STAGES,
  STAGE_STATE_LABELS,
  type JourneyStageId,
  type JourneyStatuses,
  type StageState,
} from '../../lib/threeStageJourney.ts';

export type JourneyTab = 'overview' | JourneyStageId;

const STATE_STYLES: Record<StageState, { ring: string; dot: string; text: string }> = {
  complete: { ring: 'border-emerald-300 bg-emerald-50', dot: 'bg-emerald-600 text-white', text: 'text-emerald-700' },
  'in-progress': { ring: 'border-indigo-300 bg-indigo-50', dot: 'bg-indigo-600 text-white', text: 'text-indigo-700' },
  available: { ring: 'border-indigo-300 bg-white', dot: 'bg-white text-indigo-700 border border-indigo-400', text: 'text-indigo-700' },
  locked: { ring: 'border-neutral-200 bg-neutral-50', dot: 'bg-neutral-200 text-neutral-500', text: 'text-neutral-500' },
  pending: { ring: 'border-amber-200 bg-amber-50', dot: 'bg-amber-500 text-white', text: 'text-amber-700' },
};

export function JourneyNav({
  tab,
  onTabChange,
  statuses,
  completedStages,
}: {
  tab: JourneyTab;
  onTabChange: (next: JourneyTab) => void;
  statuses: JourneyStatuses;
  completedStages: number;
}) {
  // On a phone the strip scrolls horizontally; keep the active stage in view.
  // Only the strip's own scrollLeft is adjusted — `scrollIntoView` would also
  // scroll the page vertically when the nav sits above the fold.
  const currentRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const node = currentRef.current;
    const strip = node?.closest('ol');
    if (!node || !strip || strip.scrollWidth <= strip.clientWidth) return;
    const stripBox = strip.getBoundingClientRect();
    const nodeBox = node.getBoundingClientRect();
    const delta = nodeBox.left - stripBox.left - (stripBox.width - nodeBox.width) / 2;
    strip.scrollTo({ left: Math.max(0, strip.scrollLeft + delta), behavior: 'smooth' });
  }, [tab]);

  return (
    <nav
      aria-label="Three-stage journey"
      className="rounded-2xl border border-neutral-200 bg-white p-3 shadow-sm"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={tab === 'overview'}
            onClick={() => onTabChange('overview')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              tab === 'overview'
                ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                : 'border-neutral-300 bg-white text-neutral-700 hover:border-indigo-400 hover:text-indigo-700'
            }`}
          >
            <LayoutGrid className="size-3.5" aria-hidden="true" /> Journey overview
          </button>
          <span className="hidden text-[11px] text-neutral-400 sm:inline">
            {completedStages} of {JOURNEY_STAGES.length} stages complete
          </span>
        </div>

        <ol className="flex items-stretch gap-1 overflow-x-auto pb-1 [scrollbar-width:thin] lg:pb-0">
          {JOURNEY_STAGES.map((stage, index) => {
            const state = statuses[stage.id];
            const styles = STATE_STYLES[state];
            const current = tab === stage.id;
            return (
              <Fragment key={stage.id}>
                {index > 0 && (
                  <li aria-hidden="true" className="flex items-center px-0.5 text-neutral-300">
                    <ChevronRight className="size-4" />
                  </li>
                )}
                <li className="shrink-0">
                  <button
                    ref={current ? currentRef : undefined}
                    type="button"
                    aria-current={current ? 'step' : undefined}
                    onClick={() => onTabChange(stage.id)}
                    className={`flex min-w-[9.5rem] items-center gap-2 rounded-xl border px-3 py-2 text-left transition ${styles.ring} ${
                      current ? 'ring-2 ring-indigo-300' : 'hover:border-indigo-300'
                    }`}
                  >
                    <span
                      className={`grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${styles.dot}`}
                      aria-hidden="true"
                    >
                      {state === 'complete' ? (
                        <Check className="size-3.5" />
                      ) : state === 'locked' ? (
                        <Lock className="size-3" />
                      ) : (
                        stage.index
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-neutral-800">{stage.label}</span>
                      <span className={`block text-[10px] font-medium uppercase tracking-wide ${styles.text}`}>
                        {STAGE_STATE_LABELS[state]}
                      </span>
                    </span>
                  </button>
                </li>
              </Fragment>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}
