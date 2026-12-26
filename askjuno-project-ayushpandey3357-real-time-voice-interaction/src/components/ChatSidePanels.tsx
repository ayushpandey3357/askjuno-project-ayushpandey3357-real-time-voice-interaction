// ============================================================================
// ASK JUNO — chat side panels
// ============================================================================
// Left: the bot flow — done, current and next step. Finished steps can be
// clicked to change that answer.
// Right: past searches, click one to resume it.
// ============================================================================
import { CheckCircle2, Circle, History, Pencil, Sparkles } from 'lucide-react';
import { JOURNEY_PROGRESS_STEPS } from '../lib/journey';
import type { SearchThread } from '../lib/searchHistory';

export function BotFlowPanel({
  completedSteps,
  currentStep,
  notApplicableSteps = [],
  editableSteps,
  onEditStep,
}: {
  completedSteps: string[];
  currentStep: string;
  notApplicableSteps?: string[];
  editableSteps: Record<string, string>;
  onEditStep: (stepKey: string) => void;
}) {
  const currentLabel = JOURNEY_PROGRESS_STEPS.find((step) => step.key === currentStep)?.label;
  return (
    <aside className="self-start rounded-2xl border border-neutral-200 bg-white p-4 lg:sticky lg:top-4" aria-label="Bot flow">
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 text-indigo-600" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-neutral-800">Bot flow</h2>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-neutral-500">
        {currentStep === 'colleges'
          ? 'All planning steps are done.'
          : currentLabel
            ? `Next: ${currentLabel}`
            : 'Answer the question in the chat to move on.'}
      </p>

      <ol className="mt-3 space-y-1">
        {JOURNEY_PROGRESS_STEPS.map((step, index) => {
          const notApplicable = notApplicableSteps.includes(step.key);
          const done = completedSteps.includes(step.key);
          const current = !notApplicable && step.key === currentStep;
          const editable = !notApplicable && Boolean(editableSteps[step.key]) && (done || current);
          const content = (
            <>
              <span
                className={`grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-semibold ${
                  current
                    ? 'bg-indigo-600 text-white'
                    : done
                      ? 'bg-emerald-50 text-emerald-600'
                      : 'bg-neutral-100 text-neutral-400'
                }`}
              >
                {done && !current ? <CheckCircle2 className="size-3.5" /> : notApplicable ? '–' : index + 1}
              </span>
              <span className="min-w-0 flex-1 truncate text-left">
                {step.label}
                {notApplicable && <span className="ml-1 text-[10px] text-neutral-400">· Not required</span>}
              </span>
              {editable && <Pencil className="size-3 shrink-0 text-neutral-400" aria-hidden="true" />}
            </>
          );
          return (
            <li key={step.key}>
              {editable ? (
                <button
                  type="button"
                  onClick={() => onEditStep(step.key)}
                  title={`Change ${step.label}`}
                  className={`flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-xs transition hover:bg-indigo-50 hover:text-indigo-700 ${
                    current ? 'font-semibold text-indigo-700' : done ? 'text-neutral-700' : 'text-neutral-400'
                  }`}
                >
                  {content}
                </button>
              ) : (
                <div
                  className={`flex items-center gap-2 px-1.5 py-1.5 text-xs ${
                    notApplicable ? 'text-neutral-400' : current ? 'font-semibold text-indigo-700' : done ? 'text-neutral-700' : 'text-neutral-400'
                  }`}
                >
                  {content}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-3 border-t border-neutral-100 pt-2.5 text-[11px] leading-relaxed text-neutral-400">
        Click a step with a pencil to go back and change that answer.
      </p>
    </aside>
  );
}

export function ActivityHistoryPanel({
  threads,
  activeId,
  onResume,
}: {
  threads: SearchThread[];
  activeId: string;
  onResume: (thread: SearchThread) => void;
}) {
  return (
    <aside className="self-start rounded-2xl border border-neutral-200 bg-white p-4 lg:sticky lg:top-4" aria-label="Activity history">
      <div className="flex items-center gap-2">
        <History className="size-4 text-indigo-600" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-neutral-800">Activity history</h2>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-neutral-500">Your past searches. Click one to resume it.</p>

      {threads.length === 0 ? (
        <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-neutral-50 p-2.5 text-[11px] leading-relaxed text-neutral-500">
          <Circle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          Searches appear here as you answer Juno, for example “MBA in India”.
        </p>
      ) : (
        <ul className="mt-3 space-y-1">
          {[...threads].reverse().map((thread) => {
            const active = thread.id === activeId;
            return (
              <li key={thread.id}>
                <button
                  type="button"
                  onClick={() => onResume(thread)}
                  className={`w-full rounded-lg px-2 py-1.5 text-left transition ${
                    active ? 'bg-indigo-50 text-indigo-700' : 'text-neutral-700 hover:bg-neutral-50'
                  }`}
                >
                  <span className="block truncate text-xs font-medium">{thread.label}</span>
                  <span className="block text-[11px] text-neutral-400">
                    {new Date(thread.updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    {active ? ' · open now' : ''}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
