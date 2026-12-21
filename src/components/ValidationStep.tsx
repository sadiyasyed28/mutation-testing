import { CheckCircle2, Circle, Loader2, XCircle } from 'lucide-react';
import type { ValidationStage } from '../types/patrol';

interface ValidationStepProps {
  stage: ValidationStage;
}

export function ValidationStep({ stage }: ValidationStepProps) {
  return (
    <li className="flex items-start gap-3 py-2 text-[13px]">
      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
        {stage.status === 'pending' && (
          <Circle className="h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
        )}
        {stage.status === 'active' && (
          <Loader2
            className="h-4 w-4 animate-spin text-[var(--text-primary)]"
            strokeWidth={2}
            aria-hidden="true"
          />
        )}
        {stage.status === 'success' && (
          <CheckCircle2
            className="h-4 w-4 text-[var(--status-success)]"
            strokeWidth={2}
            aria-hidden="true"
          />
        )}
        {stage.status === 'error' && (
          <XCircle
            className="h-4 w-4 text-[var(--status-error)]"
            strokeWidth={2}
            aria-hidden="true"
          />
        )}
      </span>

      <div className="min-w-0 flex-1 space-y-0.5">
        <p
          className={
            stage.status === 'pending'
              ? 'text-[var(--text-muted)]'
              : stage.status === 'error'
                ? 'text-[var(--status-error)]'
                : 'text-[var(--text-primary)]'
          }
        >
          {stage.label}
        </p>
        {stage.detail && stage.status !== 'error' ? (
          <p className="font-mono text-[12px] text-[var(--text-secondary)]">
            {stage.detail}
          </p>
        ) : null}
        {stage.errorMessage && stage.status === 'error' ? (
          <p role="alert" className="text-[12px] text-[var(--status-error)]">
            {stage.errorMessage}
          </p>
        ) : null}
      </div>
    </li>
  );
}
