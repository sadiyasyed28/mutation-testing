interface HeartbeatStatisticsProps {
  expected: number;
  received: number;
  missing: number;
}

export function HeartbeatStatistics({
  expected,
  received,
  missing,
}: HeartbeatStatisticsProps) {
  return (
    <div className="grid grid-cols-1 gap-4 pt-4 sm:grid-cols-3 sm:gap-0">
      <div className="space-y-0.5 sm:pr-6">
        <p className="text-[13px] text-[var(--text-secondary)]">Expected</p>
        <p className="font-mono text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
          {expected}
        </p>
      </div>

      <div className="space-y-0.5 border-t border-[var(--border)] pt-3 sm:border-l sm:border-t-0 sm:px-6 sm:pt-0">
        <p className="text-[13px] text-[var(--text-secondary)]">Received</p>
        <p className="font-mono text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
          {received}
        </p>
      </div>

      <div className="space-y-0.5 border-t border-[var(--border)] pt-3 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
        <p className="text-[13px] text-[var(--text-secondary)]">Missing</p>
        <p
          className="font-mono text-[22px] font-semibold tracking-[-0.02em]"
          style={{
            color:
              missing === 0 ? 'var(--status-success)' : 'var(--status-error)',
          }}
        >
          {missing}
        </p>
      </div>
    </div>
  );
}
