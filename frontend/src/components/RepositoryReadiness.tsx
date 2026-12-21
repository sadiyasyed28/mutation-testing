import { ArrowLeft, CheckCircle2, Play } from 'lucide-react';
import {
  EXECUTION_BUDGET_OPTIONS,
  type ExecutionBudgetValue,
} from '../types/patrol';

interface RepositoryReadinessProps {
  repositoryName: string;
  branch: string;
  executionBudget: ExecutionBudgetValue;
  onStartPatrol: () => void;
  onBack: () => void;
  isStarting: boolean;
}

export function RepositoryReadiness({
  repositoryName,
  branch,
  executionBudget,
  onStartPatrol,
  onBack,
  isStarting,
}: RepositoryReadinessProps) {
  const budgetLabel =
    EXECUTION_BUDGET_OPTIONS.find((opt) => opt.value === executionBudget)?.label ??
    executionBudget;

  return (
    <div className="space-y-4 border-t border-[var(--border)] pt-5">
      <div className="flex items-start gap-2.5 rounded-[7px] border border-[var(--border)] bg-[var(--bg-card-subtle)] p-3.5">
        <CheckCircle2
          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-success)]"
          strokeWidth={2}
          aria-hidden="true"
        />
        <div className="min-w-0 space-y-1">
          <p className="text-[13px] font-medium text-[var(--text-primary)]">
            Repository ready for Night Patrol
          </p>
          <p className="font-mono text-[12px] text-[var(--text-secondary)]">
            {repositoryName} · {branch || 'default'} · {budgetLabel}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2.5 sm:flex-row">
        <button
          type="button"
          onClick={onStartPatrol}
          disabled={isStarting}
          className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[7px] bg-[var(--btn-primary-bg)] px-4 text-[14px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Play className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{isStarting ? 'Starting Night Patrol…' : 'Start Night Patrol'}</span>
        </button>
        <button
          type="button"
          onClick={onBack}
          disabled={isStarting}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-[7px] border border-[var(--border-input)] bg-transparent px-4 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>Back</span>
        </button>
      </div>
    </div>
  );
}
