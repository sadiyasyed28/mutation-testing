import { motion } from 'framer-motion';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import type {
  ExecutionBudgetValue,
  ValidationPhase,
  ValidationStage,
} from '../types/patrol';
import { RepositoryReadiness } from './RepositoryReadiness';
import { ValidationStep } from './ValidationStep';

interface RepositoryValidationProps {
  repositoryName: string;
  branch: string;
  executionBudget: ExecutionBudgetValue;
  stages: ValidationStage[];
  phase: Exclude<ValidationPhase, 'idle'>;
  errorMessage?: string;
  onRetry: () => void;
  onBack: () => void;
  onStartPatrol: () => void;
  isStarting: boolean;
}

export function RepositoryValidation({
  repositoryName,
  branch,
  executionBudget,
  stages,
  phase,
  errorMessage,
  onRetry,
  onBack,
  onStartPatrol,
  isStarting,
}: RepositoryValidationProps) {
  const completedCount = stages.filter((s) => s.status === 'success').length;
  const progressPercent = Math.round((completedCount / stages.length) * 100);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-5"
      aria-live="polite"
    >
      <div className="space-y-1">
        <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
          Validating repository
        </h2>
        <p className="truncate font-mono text-[13px] text-[var(--text-secondary)]">
          {repositoryName}
        </p>
      </div>

      {/* Subtle progress bar */}
      <div
        className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-card-subtle)]"
        role="progressbar"
        aria-valuenow={progressPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Validation progress"
      >
        <div
          className={`h-full transition-all duration-300 ${
            phase === 'failed'
              ? 'bg-[var(--status-error)]'
              : phase === 'ready'
                ? 'bg-[var(--status-success)]'
                : 'bg-[var(--text-primary)]'
          }`}
          style={{
            width: `${
              phase === 'validating' && progressPercent === 0
                ? 8
                : progressPercent
            }%`,
          }}
        />
      </div>

      <ol className="divide-y divide-[var(--border)]">
        {stages.map((stage) => (
          <ValidationStep key={stage.id} stage={stage} />
        ))}
      </ol>

      {phase === 'failed' ? (
        <div className="space-y-4 border-t border-[var(--border)] pt-5">
          {errorMessage ? (
            <div
              role="alert"
              className="rounded-[7px] border border-[var(--status-error)]/40 bg-[var(--status-error-bg)] px-3.5 py-3 text-[13px] text-[var(--status-error)]"
            >
              {errorMessage}
            </div>
          ) : null}

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[7px] bg-[var(--btn-primary-bg)] px-4 text-[14px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
            >
              <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Retry validation</span>
            </button>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-[7px] border border-[var(--border-input)] bg-transparent px-4 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Back to configuration</span>
            </button>
          </div>
        </div>
      ) : null}

      {phase === 'ready' ? (
        <RepositoryReadiness
          repositoryName={repositoryName}
          branch={branch}
          executionBudget={executionBudget}
          onStartPatrol={onStartPatrol}
          onBack={onBack}
          isStarting={isStarting}
        />
      ) : null}
    </motion.div>
  );
}
