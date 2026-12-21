import { AnimatePresence, motion } from 'framer-motion';
import type { FormEvent } from 'react';
import type {
  AdvancedPatrolConfig,
  ExecutionBudgetValue,
  ValidationPhase,
  ValidationStage,
} from '../types/patrol';
import { AdvancedSettings } from './AdvancedSettings';
import { BranchSelector } from './BranchSelector';
import { ExecutionBudgetSelector } from './ExecutionBudgetSelector';
import { RepositoryURLInput } from './RepositoryURLInput';
import { RepositoryValidation } from './RepositoryValidation';
import { SafetyNotice } from './SafetyNotice';
import { ValidateRepositoryButton } from './ValidateRepositoryButton';

interface RepositoryConfigurationCardProps {
  repositoryUrl: string;
  normalizedRepoName: string;
  urlError?: string;
  canSubmit: boolean;
  branch: string;
  branches: string[];
  isLoadingBranches: boolean;
  executionBudget: ExecutionBudgetValue;
  advancedConfig: AdvancedPatrolConfig;
  advancedDefaults: AdvancedPatrolConfig;
  validationPhase: ValidationPhase;
  validationStages: ValidationStage[];
  validationError?: string;
  isStarting: boolean;
  onUrlChange: (value: string) => void;
  onUrlBlur: () => void;
  onBranchChange: (branch: string) => void;
  onExecutionBudgetChange: (budget: ExecutionBudgetValue) => void;
  onAdvancedChange: (next: AdvancedPatrolConfig) => void;
  onSubmit: (event: FormEvent) => void;
  onRetryValidation: () => void;
  onBackToConfig: () => void;
  onStartPatrol: () => void;
}

export function RepositoryConfigurationCard({
  repositoryUrl,
  normalizedRepoName,
  urlError,
  canSubmit,
  branch,
  branches,
  isLoadingBranches,
  executionBudget,
  advancedConfig,
  advancedDefaults,
  validationPhase,
  validationStages,
  validationError,
  isStarting,
  onUrlChange,
  onUrlBlur,
  onBranchChange,
  onExecutionBudgetChange,
  onAdvancedChange,
  onSubmit,
  onRetryValidation,
  onBackToConfig,
  onStartPatrol,
}: RepositoryConfigurationCardProps) {
  return (
    <section
      aria-label="Repository configuration"
      className="rounded-[8px] border border-[var(--border)] bg-[var(--bg-card)] p-6 sm:p-7"
    >
      <AnimatePresence mode="wait" initial={false}>
        {validationPhase === 'idle' ? (
          <motion.form
            key="config-form"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onSubmit={onSubmit}
            noValidate
            className="space-y-5"
          >
            <RepositoryURLInput
              value={repositoryUrl}
              onChange={onUrlChange}
              onBlur={onUrlBlur}
              error={urlError}
            />

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <BranchSelector
                value={branch}
                branches={branches}
                onChange={onBranchChange}
                isLoading={isLoadingBranches}
              />
              <ExecutionBudgetSelector
                value={executionBudget}
                onChange={onExecutionBudgetChange}
              />
            </div>

            <AdvancedSettings
              config={advancedConfig}
              defaults={advancedDefaults}
              onChange={onAdvancedChange}
            />

            <div className="space-y-3 pt-1">
              <ValidateRepositoryButton disabled={!canSubmit} />
              <SafetyNotice />
            </div>
          </motion.form>
        ) : (
          <RepositoryValidation
            key="validation-view"
            repositoryName={normalizedRepoName || repositoryUrl}
            branch={branch}
            executionBudget={executionBudget}
            stages={validationStages}
            phase={validationPhase}
            errorMessage={validationError}
            onRetry={onRetryValidation}
            onBack={onBackToConfig}
            onStartPatrol={onStartPatrol}
            isStarting={isStarting}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
