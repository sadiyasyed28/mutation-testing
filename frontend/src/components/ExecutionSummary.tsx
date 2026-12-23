import { ArrowRight } from 'lucide-react';
import type { ExecutionSummaryData } from '../types/report';

interface ExecutionSummaryProps {
  summary: ExecutionSummaryData;
  onOpenEvidence?: () => void;
}

export function ExecutionSummary({
  summary,
  onOpenEvidence,
}: ExecutionSummaryProps) {
  const items = [
    { label: 'Execution start time', value: summary.startTime },
    { label: 'Execution finish time', value: summary.finishTime ?? 'In progress' },
    { label: 'Total runtime', value: summary.totalRuntime },
    { label: 'Human interventions', value: String(summary.humanInterventions) },
    {
      label: 'Unexpected interruptions',
      value: String(summary.unexpectedInterruptions),
    },
    ...(summary.recoveryTestStatus
      ? [{ label: 'Controlled crash recovery test', value: summary.recoveryTestStatus }]
      : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[20px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--text-primary)]">
          Execution summary
        </h3>
        {onOpenEvidence ? (
          <button
            type="button"
            onClick={onOpenEvidence}
            className="inline-flex items-center gap-1 text-[12.5px] font-medium transition-opacity hover:opacity-80"
            style={{ color: 'var(--link-accent)' }}
          >
            <span>View full execution evidence</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <dl className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <div key={item.label} className="space-y-0.5 border-b border-[var(--border)] pb-2.5">
            <dt className="text-[14px] text-[var(--text-muted)]">{item.label}</dt>
            <dd className="font-mono text-[15px] font-medium text-[var(--text-primary)]">
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
