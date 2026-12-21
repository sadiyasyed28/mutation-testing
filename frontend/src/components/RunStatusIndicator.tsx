import type { RunStatus } from '../types/patrol';

interface RunStatusIndicatorProps {
  status: RunStatus;
}

const STATUS_CONFIG: Record<RunStatus, { label: string; color: string }> = {
  queued: { label: 'Queued', color: 'var(--text-muted)' },
  completed: { label: 'Completed', color: 'var(--status-success)' },
  running: { label: 'Running', color: 'var(--status-running)' },
  interrupted: { label: 'Interrupted', color: 'var(--status-warning)' },
  failed: { label: 'Failed', color: 'var(--status-error)' },
};

export function RunStatusIndicator({ status }: RunStatusIndicatorProps) {
  const meta = STATUS_CONFIG[status];

  return (
    <div className="inline-flex items-center gap-2 text-[14px] font-medium leading-[1.5] text-[var(--text-primary)]">
      <span
        className={`h-2 w-2 rounded-full ${status === 'running' ? 'animate-pulse' : ''}`}
        style={{ backgroundColor: meta.color }}
        aria-hidden="true"
      />
      <span>{meta.label}</span>
    </div>
  );
}
