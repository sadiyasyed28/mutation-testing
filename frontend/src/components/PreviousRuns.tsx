import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { PatrolRun } from '../types/patrol';
import { RunHistoryRow } from './RunHistoryRow';

interface PreviousRunsProps {
  runs: PatrolRun[];
  onSelectRun: (run: PatrolRun) => void;
}

const INITIAL_VISIBLE_COUNT = 2;

export function PreviousRuns({ runs, onSelectRun }: PreviousRunsProps) {
  const [expanded, setExpanded] = useState(false);

  const hasMore = runs.length > INITIAL_VISIBLE_COUNT;
  const visibleRuns = expanded ? runs : runs.slice(0, INITIAL_VISIBLE_COUNT);

  return (
    <section
      aria-label="Previous runs"
      className="overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--bg-card)]"
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5 sm:px-6">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
          Previous runs
        </h2>

        {hasMore ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)] underline decoration-[var(--border-hover)] underline-offset-4 transition-colors hover:text-[var(--text-primary)]"
          >
            <span>{expanded ? 'Show less' : 'View all'}</span>
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-[var(--text-muted)]">
            <span>View all</span>
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </span>
        )}
      </div>

      {visibleRuns.length === 0 ? (
        <div className="px-5 py-5 text-[13px] text-[var(--text-muted)] sm:px-6">
          No previous runs. Start your first patrol above.
        </div>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {visibleRuns.map((run) => (
            <RunHistoryRow key={run.id} run={run} onSelect={onSelectRun} />
          ))}
        </ul>
      )}
    </section>
  );
}
