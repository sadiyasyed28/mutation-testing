interface MutationProgressBarProps {
  label: string;
  value: number | null;
  tone: 'neutral' | 'success';
}

export function MutationProgressBar({
  label,
  value,
  tone,
}: MutationProgressBarProps) {
  const clamped = value === null ? 0 : Math.max(0, Math.min(100, value));
  const fillColor =
    tone === 'success' ? 'var(--status-success)' : 'var(--text-secondary)';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[14px] leading-[1.4]">
        <span className="font-normal text-[var(--text-secondary)]">{label}</span>
        <span className="font-mono text-[14px] font-medium tabular-nums text-[var(--text-primary)]">
          {value === null ? '—' : `${value}%`}
        </span>
      </div>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-card-subtle)]"
        role="progressbar"
        aria-label={label}
        aria-valuenow={value ?? 0}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full transition-all duration-500 ease-out"
          style={{
            width: `${clamped}%`,
            backgroundColor: value === null ? 'transparent' : fillColor,
          }}
        />
      </div>
    </div>
  );
}
