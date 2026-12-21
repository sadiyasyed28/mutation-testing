import type { ModelUsageData } from '../types/report';

interface ModelUsageSectionProps {
  usage?: ModelUsageData | null;
}

export function ModelUsageSection({ usage }: ModelUsageSectionProps) {
  if (!usage) {
    return (
      <div className="space-y-2">
        <h3 className="text-[20px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--text-primary)]">
          Model usage
        </h3>
        <p className="text-[14px] text-[var(--text-muted)]">
          No model usage or spending records reported by the backend.
        </p>
      </div>
    );
  }

  const ratio =
    usage.spendingCapUsd && usage.spendingCapUsd > 0
      ? Math.min(100, Math.round((usage.spendingUsd / usage.spendingCapUsd) * 100))
      : null;

  const remaining =
    usage.spendingCapUsd !== null
      ? Math.max(0, usage.spendingCapUsd - usage.spendingUsd)
      : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[20px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--text-primary)]">
          Model usage
        </h3>
        <span className="text-[13px] text-[var(--text-muted)]">
          {usage.isEstimate ? 'Estimated spending' : 'Recorded provider billing'}
        </span>
      </div>

      {ratio !== null && usage.spendingCapUsd !== null ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[14px]">
            <span className="text-[var(--text-secondary)]">
              Model spending: ${usage.spendingUsd.toFixed(2)} / ${usage.spendingCapUsd.toFixed(2)}
            </span>
            <span className="font-mono text-[13px] tabular-nums text-[var(--text-muted)]">
              {ratio}% of budget consumed
            </span>
          </div>
          <div
            className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-card-subtle)]"
            role="progressbar"
            aria-label="Model spending budget usage"
            aria-valuenow={ratio}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${ratio}%`,
                backgroundColor:
                  ratio >= 95
                    ? 'var(--status-error)'
                    : ratio >= 80
                      ? 'var(--status-warning)'
                      : 'var(--status-success)',
              }}
            />
          </div>
        </div>
      ) : null}

      <dl className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="space-y-0.5">
          <dt className="text-[13px] text-[var(--text-muted)]">Provider</dt>
          <dd className="font-mono text-[14px] text-[var(--text-primary)]">{usage.provider}</dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-[13px] text-[var(--text-muted)]">Model</dt>
          <dd className="font-mono text-[14px] text-[var(--text-primary)]">{usage.model}</dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-[13px] text-[var(--text-muted)]">Requests</dt>
          <dd className="font-mono text-[14px] tabular-nums text-[var(--text-primary)]">
            {usage.requests.toLocaleString()}
          </dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-[13px] text-[var(--text-muted)]">Input / Output</dt>
          <dd className="font-mono text-[14px] tabular-nums text-[var(--text-primary)]">
            {usage.inputTokens.toLocaleString()} / {usage.outputTokens.toLocaleString()}
          </dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-[13px] text-[var(--text-muted)]">Total tokens</dt>
          <dd className="font-mono text-[14px] tabular-nums text-[var(--text-primary)]">
            {usage.totalTokens.toLocaleString()}
          </dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-[13px] text-[var(--text-muted)]">Remaining</dt>
          <dd className="font-mono text-[14px] tabular-nums text-[var(--text-primary)]">
            {remaining === null ? '—' : `$${remaining.toFixed(2)}`}
          </dd>
        </div>
      </dl>
    </div>
  );
}
