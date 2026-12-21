import { Box, FlaskConical, GitPullRequest } from 'lucide-react';

interface ExecutionMetricsProps {
  totalTestsAdded: number | null;
  acceptedModules: number;
  totalModules: number;
  pullRequestsCount: number;
}

export function ExecutionMetrics({
  totalTestsAdded,
  acceptedModules,
  totalModules,
  pullRequestsCount,
}: ExecutionMetricsProps) {
  const acceptanceRate =
    totalModules > 0 ? ((acceptedModules / totalModules) * 100).toFixed(1) : null;

  return (
    <section
      aria-label="Execution metrics"
      className="grid grid-cols-1 gap-5 border-b border-[var(--border)] py-4 sm:grid-cols-3 sm:gap-0"
    >
      <div className="flex items-start gap-3 sm:pr-6">
        <FlaskConical
          className="mt-1 h-5 w-5 shrink-0 text-[var(--text-primary)]"
          strokeWidth={1.65}
          aria-hidden="true"
        />
        <div className="space-y-1">
          <p className="text-[26px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-[var(--text-primary)] sm:text-[28px]">
            {totalTestsAdded === null ? '—' : totalTestsAdded}
          </p>
          <p className="text-[14px] font-normal leading-[1.35] text-[var(--text-secondary)]">
            Verified tests added
          </p>
        </div>
      </div>

      <div className="flex items-start gap-3 border-t border-[var(--border)] pt-4 sm:border-l sm:border-t-0 sm:px-6 sm:pt-0">
        <Box
          className="mt-1 h-5 w-5 shrink-0 text-[var(--text-primary)]"
          strokeWidth={1.65}
          aria-hidden="true"
        />
        <div className="space-y-1">
          <p className="text-[26px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-[var(--text-primary)] sm:text-[28px]">
            {acceptedModules} / {totalModules}
          </p>
          <p className="text-[14px] font-normal leading-[1.35] text-[var(--text-secondary)]">
            Modules accepted
            {acceptanceRate !== null ? (
              <span className="block text-[13px] font-normal leading-[1.35] text-[var(--text-muted)]">
                ({acceptanceRate}% acceptance)
              </span>
            ) : null}
          </p>
        </div>
      </div>

      <div className="flex items-start gap-3 border-t border-[var(--border)] pt-4 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
        <GitPullRequest
          className="mt-1 h-5 w-5 shrink-0 text-[var(--text-primary)]"
          strokeWidth={1.65}
          aria-hidden="true"
        />
        <div className="space-y-1">
          <p className="text-[26px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-[var(--text-primary)] sm:text-[28px]">
            {pullRequestsCount}
          </p>
          <p className="text-[14px] font-normal leading-[1.35] text-[var(--text-secondary)]">
            Pull requests
            <span className="block text-[13px] font-normal leading-[1.35] text-[var(--text-muted)]">
              (Awaiting review)
            </span>
          </p>
        </div>
      </div>
    </section>
  );
}
