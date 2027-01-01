import { Check, ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * One collapsible section of the "Your plan so far" card.
 *
 * The body animates open with grid-template-rows and is marked `inert` while
 * collapsed, so its answers and edit buttons are neither shown nor reachable
 * from the keyboard until the section is opened.
 */
export function PlanSummarySection({
  title,
  contentId,
  expanded,
  answered = false,
  onToggle,
  children,
}: {
  title: string;
  contentId: string;
  expanded: boolean;
  answered?: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section>
      <h3>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={contentId}
          className="flex w-full items-center justify-between gap-3 rounded-lg px-1 py-2.5 text-left transition hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
        >
          {/* The rail is narrow, so a long heading wraps onto a second line
              instead of being clipped: every section name stays readable. */}
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase leading-snug tracking-wide text-neutral-500">
              {title}
            </span>
            {answered && (
              <>
                <Check className="size-3 shrink-0 text-indigo-500" aria-hidden="true" />
                <span className="sr-only">Complete</span>
              </>
            )}
          </span>
          <ChevronDown
            className={`size-3.5 shrink-0 text-neutral-400 transition-transform duration-200 ${
              expanded ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>
      </h3>
      <div
        className="grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none"
        style={{ gridTemplateRows: expanded ? '1fr' : '0fr' }}
        inert={!expanded}
      >
        <div className="min-h-0 overflow-hidden">
          <div id={contentId} className="pb-2">
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}
