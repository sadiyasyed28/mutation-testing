import { AlertTriangle, XCircle } from 'lucide-react';
import type { ExecutionFailure } from '../types/report';

interface ExecutionFailuresProps {
  failures: ExecutionFailure[];
  onOpenEvidence?: () => void;
}

export function ExecutionFailures({
  failures,
  onOpenEvidence,
}: ExecutionFailuresProps) {
  return (
    <div className="space-y-4">
      <h3 className="text-[20px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--text-primary)]">
        What went wrong
      </h3>

      {failures.length === 0 ? (
        <p className="text-[13px] text-[var(--text-muted)]">
          No execution failures recorded.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {failures.map((failure) => (
            <li key={failure.id} className="flex items-start gap-3 py-3 first:pt-0">
              {failure.severity === 'error' ? (
                <XCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-error)]"
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
              ) : (
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]"
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-baseline gap-2">
                  <p className="text-[16px] font-medium leading-[1.5] text-[var(--text-primary)]">
                    {failure.title}
                  </p>
                  <span className="font-mono text-[13px] text-[var(--text-muted)]">
                    {failure.module}
                  </span>
                </div>
                <p className="text-[15px] leading-[1.6] text-[var(--text-secondary)]">
                  {failure.explanation}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 font-mono text-[13px] text-[var(--text-muted)]">
                  <span>{failure.timestamp}</span>
                  <span>·</span>
                  <span>{failure.agent}</span>
                  {onOpenEvidence ? (
                    <>
                      <span>·</span>
                      <button
                        type="button"
                        onClick={onOpenEvidence}
                        className="font-sans text-[12px] font-medium transition-opacity hover:opacity-80"
                        style={{ color: 'var(--link-accent)' }}
                      >
                        View log in Evidence
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
