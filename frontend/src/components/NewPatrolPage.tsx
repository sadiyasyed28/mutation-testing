import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { MotionConfig } from 'framer-motion';
import { useTheme } from '../hooks/useTheme';
import { getConfiguredSourceRepoUrl, patrolApi } from '../services/patrolApi';
import {
  INITIAL_VALIDATION_STAGES,
  type AdvancedPatrolConfig,
  type ExecutionBudgetValue,
  type PatrolConfigPayload,
  type PatrolRun,
  type ValidationPhase,
  type ValidationStage,
} from '../types/patrol';
import { parseGitHubRepositoryUrl } from '../utils/githubUrl';
import { Navbar } from './Navbar';
import { OfflineBanner } from './OfflineBanner';
import { PageHeader } from './PageHeader';
import { PreviousRuns } from './PreviousRuns';
import { RepositoryConfigurationCard } from './RepositoryConfigurationCard';

interface NewPatrolPageProps {
  onNavigateToReport?: (reportRoute: string, runId: string) => void;
}

export function NewPatrolPage({ onNavigateToReport }: NewPatrolPageProps) {
  const { theme, toggleTheme } = useTheme();

  const [sourceRepositoryUrl, setSourceRepositoryUrl] = useState(getConfiguredSourceRepoUrl);
  const [repositoryUrl, setRepositoryUrl] = useState('');
  const [urlTouched, setUrlTouched] = useState(false);

  const [branch, setBranch] = useState('');
  const [branches, setBranches] = useState<string[]>([]);
  const [isLoadingBranches, setIsLoadingBranches] = useState(false);

  const [executionBudget, setExecutionBudget] = useState<ExecutionBudgetValue>('8h');
  const [advancedDefaults, setAdvancedDefaults] = useState<AdvancedPatrolConfig>({});
  const [advancedConfig, setAdvancedConfig] = useState<AdvancedPatrolConfig>({});

  const [validationPhase, setValidationPhase] = useState<ValidationPhase>('idle');
  const [validationStages, setValidationStages] = useState<ValidationStage[]>(
    INITIAL_VALIDATION_STAGES,
  );
  const [validationError, setValidationError] = useState<string | undefined>(undefined);
  const [isStarting, setIsStarting] = useState(false);

  const [previousRuns, setPreviousRuns] = useState<PatrolRun[]>([]);

  const abortRef = useRef<AbortController | null>(null);

  const parsedUrl = useMemo(
    () => parseGitHubRepositoryUrl(repositoryUrl),
    [repositoryUrl],
  );

  const urlError = useMemo(() => {
    if (!urlTouched || repositoryUrl.trim() === '') return undefined;
    return parsedUrl.isValid ? undefined : parsedUrl.error;
  }, [urlTouched, repositoryUrl, parsedUrl]);

  const canSubmit = parsedUrl.isValid && validationPhase === 'idle';

  // Load backend defaults and previous runs on mount
  useEffect(() => {
    const controller = new AbortController();

    patrolApi
      .getDefaults()
      .then((defaults) => {
        if (controller.signal.aborted) return;
        setExecutionBudget(defaults.executionBudget);
        setAdvancedDefaults(defaults.advanced);
        if (defaults.sourceRepositoryUrl) {
          setSourceRepositoryUrl(defaults.sourceRepositoryUrl);
        }
      })
      .catch(() => {
        // Keep safe empty defaults when backend is not connected
      });

    patrolApi
      .getPreviousRuns(controller.signal)
      .then((runs) => {
        if (controller.signal.aborted) return;
        setPreviousRuns(runs);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setPreviousRuns([]);
      });

    return () => controller.abort();
  }, []);

  // Fetch repository metadata & branches when a valid URL is entered
  useEffect(() => {
    if (!parsedUrl.isValid) {
      setBranches([]);
      setBranch('');
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setIsLoadingBranches(true);
      patrolApi
        .fetchRepositoryMetadata(parsedUrl.normalizedUrl, controller.signal)
        .then((meta) => {
          if (controller.signal.aborted) return;
          setBranches(meta.branches);
          setBranch(meta.defaultBranch);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setBranches([]);
          setBranch('');
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setIsLoadingBranches(false);
          }
        });
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [parsedUrl.isValid, parsedUrl.normalizedUrl]);

  const buildPayload = useCallback((): PatrolConfigPayload => {
    return {
      repositoryUrl: parsedUrl.normalizedUrl,
      branch,
      executionBudget,
      advanced: Object.keys(advancedConfig).length > 0 ? advancedConfig : undefined,
    };
  }, [parsedUrl.normalizedUrl, branch, executionBudget, advancedConfig]);

  const runValidation = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setValidationStages(
      INITIAL_VALIDATION_STAGES.map((stage, index) => ({
        ...stage,
        status: index === 0 ? 'active' : 'pending',
      })),
    );
    setValidationError(undefined);
    setValidationPhase('validating');

    try {
      const result = await patrolApi.validateRepository(
        buildPayload(),
        (event) => {
          setValidationStages((prev) =>
            prev.map((stage) =>
              stage.id === event.stageId
                ? {
                    ...stage,
                    status: event.status,
                    errorMessage: event.errorMessage,
                    detail: event.detail,
                  }
                : stage,
            ),
          );
        },
        controller.signal,
      );

      if (controller.signal.aborted) return;

      if (result.ready) {
        setValidationPhase('ready');
      } else {
        const message = result.error ?? 'Repository validation failed.';
        setValidationError(message);
        setValidationStages((prev) => {
          const hasError = prev.some((s) => s.status === 'error');
          if (hasError) return prev;
          return prev.map((stage, index) =>
            index === 0 ? { ...stage, status: 'error', errorMessage: message } : stage,
          );
        });
        setValidationPhase('failed');
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      const message =
        err instanceof Error ? err.message : 'Unable to reach the validation service.';
      setValidationError(message);
      setValidationStages((prev) =>
        prev.map((stage) =>
          stage.status === 'active'
            ? { ...stage, status: 'error', errorMessage: message }
            : stage,
        ),
      );
      setValidationPhase('failed');
    }
  }, [buildPayload]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setUrlTouched(true);
    if (!parsedUrl.isValid) return;
    setRepositoryUrl(parsedUrl.normalizedUrl);
    void runValidation();
  };

  const handleBackToConfig = () => {
    abortRef.current?.abort();
    setValidationPhase('idle');
    setValidationError(undefined);
  };

  const handleStartPatrol = async () => {
    setIsStarting(true);
    setValidationError(undefined);
    try {
      const payload = buildPayload();
      await patrolApi.prepareRepository(payload);
      const created = await patrolApi.startRun(payload);
      if (onNavigateToReport) {
        onNavigateToReport(created.reportRoute, created.runId);
      } else {
        window.location.assign(created.reportRoute);
      }
    } catch (err) {
      setValidationError(
        err instanceof Error ? err.message : 'Failed to start Night Patrol.',
      );
      setValidationPhase('failed');
    } finally {
      setIsStarting(false);
    }
  };

  const handleSelectRun = (run: PatrolRun) => {
    if (!run.reportPath) return;
    if (onNavigateToReport) {
      onNavigateToReport(run.reportPath, run.id);
    } else {
      window.location.assign(run.reportPath);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-dvh bg-[var(--bg-page)] text-[var(--text-primary)]">
        <Navbar
          theme={theme}
          onToggleTheme={toggleTheme}
          sourceRepositoryUrl={sourceRepositoryUrl}
          onNavigateHome={handleBackToConfig}
        />
        <OfflineBanner />

        <main className="mx-auto w-full max-w-[720px] px-4 py-10 sm:px-6 sm:py-12">
          <div className="space-y-8">
            <PageHeader />

            <RepositoryConfigurationCard
              repositoryUrl={repositoryUrl}
              normalizedRepoName={parsedUrl.fullName}
              urlError={urlError}
              canSubmit={canSubmit}
              branch={branch}
              branches={branches}
              isLoadingBranches={isLoadingBranches}
              executionBudget={executionBudget}
              advancedConfig={advancedConfig}
              advancedDefaults={advancedDefaults}
              validationPhase={validationPhase}
              validationStages={validationStages}
              validationError={validationError}
              isStarting={isStarting}
              onUrlChange={(value) => {
                setRepositoryUrl(value);
                if (!urlTouched && value.trim().length > 0) {
                  setUrlTouched(true);
                }
              }}
              onUrlBlur={() => {
                setUrlTouched(true);
                if (parsedUrl.isValid) {
                  setRepositoryUrl(parsedUrl.normalizedUrl);
                }
              }}
              onBranchChange={setBranch}
              onExecutionBudgetChange={setExecutionBudget}
              onAdvancedChange={setAdvancedConfig}
              onSubmit={handleSubmit}
              onRetryValidation={() => void runValidation()}
              onBackToConfig={handleBackToConfig}
              onStartPatrol={() => void handleStartPatrol()}
            />

            <PreviousRuns runs={previousRuns} onSelectRun={handleSelectRun} />
          </div>
        </main>
      </div>
    </MotionConfig>
  );
}
