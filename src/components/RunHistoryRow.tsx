import { ChevronRight } from 'lucide-react';
import type { PatrolRun, RunStatus } from '../types/patrol';
import { GitHubIcon } from './GitHubIcon';

interface RunHistoryRowProps {
  run: PatrolRun;
  onSelect: (run: PatrolRun) => void;
}

const STATUS_META: Record<
  RunStatus,
  { label: string; dotColor: string; textColor: string; bgColor: string }
> = {
  queued: {
    label: 'Queued',
    dotColor: 'var(--text-muted)',
    textColor: 'var(--text-secondary)',
    bgColor: 'var(--bg-card-subtle)',
  },
  completed: {
    label: 'Completed',
    dotColor: 'var(--status-success)',
    textColor: 'var(--status-success)',
    bgColor: 'var(--status-success-bg)',
  },
  running: {
    label: 'Running',
    dotColor: 'var(--status-running)',
    textColor: 'var(--status-running)',
    bgColor: 'var(--status-running-bg)',
  },
  interrupted: {
    label: 'Interrupted',
    dotColor: 'var(--status-warning)',
    textColor: 'var(--status-warning)',
    bgColor: 'var(--status-warning-bg)',
  },
  failed: {
    label: 'Failed',
    dotColor: 'var(--status-error)',
    textColor: 'var(--status-error)',
    bgColor: 'var(--status-error-bg)',
  },
};

export function RunHistoryRow({ run, onSelect }: RunHistoryRowProps) {
  const status = STATUS_META[run.status];

  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(run)}
        className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors hover:bg-[var(--bg-hover)] sm:px-6"
      >
        <div className="flex min-w-0 items-center gap-3.5">
          <GitHubIcon className="h-[18px] w-[18px] shrink-0 text-[var(--text-primary)]" />
          <div className="min-w-0">
            <p className="truncate text-[14px] font-medium text-[var(--text-primary)]">
              {run.repository}
            </p>
            <p className="truncate font-mono text-[12px] text-[var(--text-muted)]">
              {run.runNumber} · {run.date} · {run.runtime}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium"
            style={{
              backgroundColor: status.bgColor,
              color: status.textColor,
            }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: status.dotColor }}
              aria-hidden="true"
            />
            {status.label}
          </span>
          <ChevronRight
            className="h-4 w-4 text-[var(--text-muted)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </div>
      </button>
    </li>
  );
}
