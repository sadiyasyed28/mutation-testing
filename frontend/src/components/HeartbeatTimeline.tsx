import type { HeartbeatIntervalData } from '../types/evidence';
import { HeartbeatInterval } from './HeartbeatInterval';
import { HeartbeatStatistics } from './HeartbeatStatistics';

interface HeartbeatTimelineProps {
  isContinuous: boolean;
  intervalSeconds: number;
  intervals: HeartbeatIntervalData[];
  labels: string[];
  expected: number;
  received: number;
  missing: number;
}

export function HeartbeatTimeline({
  isContinuous,
  intervalSeconds,
  intervals,
  labels,
  expected,
  received,
  missing,
}: HeartbeatTimelineProps) {
  return (
    <section
      aria-label="Heartbeat timeline"
      className="space-y-4 border-b border-[var(--border)] py-7"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-[20px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            Heartbeat timeline
          </h2>
          <p className="text-[13.5px] text-[var(--text-secondary)]">
            {isContinuous ? 'Continuous unattended execution' : 'Recorded heartbeat intervals'} ·{' '}
            {intervalSeconds}-second heartbeat
          </p>
        </div>

        <span
          className="inline-flex items-center rounded-[5px] border px-2.5 py-0.5 text-[12px] font-medium"
          style={
            isContinuous
              ? {
                  borderColor: 'var(--status-success)',
                  backgroundColor: 'var(--status-success-bg)',
                  color: 'var(--status-success)',
                }
              : {
                  borderColor: 'var(--border-input)',
                  backgroundColor: 'var(--bg-card-subtle)',
                  color: 'var(--text-secondary)',
                }
          }
        >
          {isContinuous ? 'Continuous' : 'Interrupted'}
        </span>
      </div>

      <div className="space-y-2">
        <div
          className="flex w-full items-center gap-[3px] overflow-x-auto pb-1"
          aria-label="Heartbeat interval bars"
        >
          {intervals.map((interval) => (
            <HeartbeatInterval key={interval.id} interval={interval} />
          ))}
        </div>

        <div className="flex items-center justify-between font-mono text-[12px] text-[var(--text-muted)]">
          {labels.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
      </div>

      <HeartbeatStatistics
        expected={expected}
        received={received}
        missing={missing}
      />
    </section>
  );
}
