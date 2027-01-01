import { Check } from 'lucide-react';
import type { JourneySection } from '../../lib/journeyTimeline.ts';

const STATE_LABEL: Record<JourneySection['state'], string> = {
  complete: 'Completed',
  current: 'Current section',
  upcoming: 'Upcoming',
};

/**
 * The compact progress panel that sits to the right of the conversation.
 * Vertical timeline: one node per journey section, with the current section,
 * the completed ones and the ones still ahead clearly distinguished.
 */
export function StageProgressPanel({
  heading,
  stageLabel,
  summary,
  percent,
  ariaValueText,
  sections,
}: {
  heading: string;
  stageLabel: string;
  summary: string;
  percent: number;
  ariaValueText: string;
  sections: JourneySection[];
}) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-sm">
      <h2 id="stage-progress-heading" className="text-sm font-semibold text-neutral-800">
        {heading}
      </h2>
      <p className="mt-0.5 text-[11px] font-medium text-neutral-500">{stageLabel}</p>
      <p className="mt-0.5 text-[11px] font-semibold text-indigo-600">{summary}</p>
      <div
        role="progressbar"
        aria-label="Conversation progress"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={ariaValueText}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-100"
      >
        <div
          className="h-full rounded-full bg-indigo-600 transition-all duration-500"
          style={{ width: `${percent}%` }}
        />
      </div>

      <ol aria-label="Journey sections" className="mt-3">
        {sections.map((section, index) => {
          const last = index === sections.length - 1;
          return (
            <li
              key={section.label}
              aria-current={section.state === 'current' ? 'step' : undefined}
              className="flex gap-2.5"
            >
              <span className="flex flex-col items-center" aria-hidden="true">
                {section.state === 'complete' ? (
                  <span className="mt-0.5 grid size-3.5 shrink-0 place-items-center rounded-full bg-indigo-600">
                    <Check className="size-2.5 text-white" strokeWidth={3} />
                  </span>
                ) : section.state === 'current' ? (
                  <span className="mt-0.5 grid size-3.5 shrink-0 place-items-center rounded-full border border-indigo-600 bg-white">
                    <span className="size-1.5 rounded-full bg-indigo-600" />
                  </span>
                ) : (
                  <span className="mt-0.5 size-3.5 shrink-0 rounded-full border border-neutral-300 bg-white" />
                )}
                {!last && <span className="mt-0.5 w-px flex-1 bg-neutral-200" />}
              </span>
              <span className={last ? 'min-w-0 pb-0' : 'min-w-0 pb-2.5'}>
                <span
                  className={`block text-[11px] leading-4 ${
                    section.state === 'current'
                      ? 'font-semibold text-indigo-700'
                      : section.state === 'complete'
                        ? 'text-neutral-700'
                        : 'text-neutral-400'
                  }`}
                >
                  {section.label}
                </span>
                <span className="sr-only">{STATE_LABEL[section.state]}</span>
                {section.state === 'current' && section.total > 0 && (
                  <span className="block text-[10px] leading-3 text-neutral-400">
                    {section.answered} of {section.total} answered
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
