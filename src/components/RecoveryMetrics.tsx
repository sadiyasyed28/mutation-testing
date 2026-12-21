interface RecoveryMetricsProps {
  recoveryTimeLabel: string;
  repeatedModules: number;
  duplicatePrs: number;
}

export function RecoveryMetrics({
  recoveryTimeLabel,
  repeatedModules,
  duplicatePrs,
}: RecoveryMetricsProps) {
  return (
    <dl className="grid grid-cols-3 gap-4 border-t border-[var(--border)] pt-4">
      <div className="space-y-0.5">
        <dt className="text-[12px] text-[var(--text-muted)]">Recovery time</dt>
        <dd className="font-mono text-[16px] font-semibold text-[var(--text-primary)]">
          {recoveryTimeLabel}
        </dd>
      </div>
      <div className="space-y-0.5 border-l border-[var(--border)] pl-4">
        <dt className="text-[12px] text-[var(--text-muted)]">Repeated modules</dt>
        <dd
          className="font-mono text-[16px] font-semibold"
          style={{
            color:
              repeatedModules === 0 ? 'var(--status-success)' : 'var(--status-error)',
          }}
        >
          {repeatedModules}
        </dd>
      </div>
      <div className="space-y-0.5 border-l border-[var(--border)] pl-4">
        <dt className="text-[12px] text-[var(--text-muted)]">Duplicate PRs</dt>
        <dd
          className="font-mono text-[16px] font-semibold"
          style={{
            color:
              duplicatePrs === 0 ? 'var(--status-success)' : 'var(--status-error)',
          }}
        >
          {duplicatePrs}
        </dd>
      </div>
    </dl>
  );
}
