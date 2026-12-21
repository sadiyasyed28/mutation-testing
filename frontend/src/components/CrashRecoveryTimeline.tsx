import { CheckCircle2, PlayCircle, RotateCcw, XCircle } from 'lucide-react';
import type { CrashRecoveryData, CrashRecoveryEvent } from '../types/evidence';
import { RecoveryMetrics } from './RecoveryMetrics';

interface CrashRecoveryTimelineProps {
  recovery: CrashRecoveryData | null;
}

function EventIcon({ kind }: { kind: CrashRecoveryEvent['kind'] }) {
  if (kind === 'terminated') {
    return (
      <XCircle
        className="h-4 w-4 text-[var(--status-error)]"
        strokeWidth={2}
        aria-hidden="true"
      />
    );
  }
  if (kind === 'checkpoint') {
    return (
      <RotateCcw
        className="h-4 w-4 text-[var(--status-warning)]"
        strokeWidth={2}
        aria-hidden="true"
      />
    );
  }
  if (kind === 'resumed') {
    return (
      <PlayCircle
        className="h-4 w-4 text-[var(--status-success)]"
        strokeWidth={2}
        aria-hidden="true"
      />
    );
  }
  return (
    <CheckCircle2
      className="h-4 w-4 text-[var(--status-success)]"
      strokeWidth={2}
      aria-hidden="true"
    />
  );
}

export function CrashRecoveryTimeline({
  recovery,
}: CrashRecoveryTimelineProps) {
  if (!recovery || recovery.status === 'none') {
    return (
      <div className="space-y-2">
        <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
          Crash recovery
        </h3>
        <p className="text-[13px] text-[var(--text-muted)]">
          No controlled recovery test recorded.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
            Crash recovery
          </h3>
          <p className="text-[12.5px] text-[var(--text-muted)]">
            Controlled recovery test · Run {recovery.runNumber}
          </p>
        </div>
        {recovery.status === 'passed' ? (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--status-success)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-success)]" aria-hidden="true" />
            Passed
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--status-error)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-error)]" aria-hidden="true" />
            Failed
          </span>
        )}
      </div>

      <ol className="relative space-y-5 border-l border-[var(--border)] pl-6">
        {recovery.events.map((event) => (
          <li key={event.id} className="relative space-y-0.5">
            <span className="absolute -left-[32px] top-0.5 flex h-4 w-4 items-center justify-center bg-[var(--bg-page)]">
              <EventIcon kind={event.kind} />
            </span>
            <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
              {event.title}
            </p>
            <p className="font-mono text-[11.5px] text-[var(--text-muted)]">
              {event.meta}
            </p>
            <p className="text-[13px] text-[var(--text-secondary)]">
              {event.description}
            </p>
          </li>
        ))}
      </ol>

      <RecoveryMetrics
        recoveryTimeLabel={recovery.recoveryTimeLabel}
        repeatedModules={recovery.repeatedModules}
        duplicatePrs={recovery.duplicatePrs}
      />
    </div>
  );
}
