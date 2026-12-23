import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { MotionConfig } from 'framer-motion';
import { useTheme } from '../hooks/useTheme';
import { useAuth } from '../contexts/AuthContext';
import { getConfiguredSourceRepoUrl, patrolApi, UnauthorizedError } from '../services/patrolApi';
import { AuthPromptCard } from './AuthPromptCard';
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

  const [sourceRepositoryUrl] = useState(getConfiguredSourceRepoUrl);
  const [repositoryUrl, setRepositoryUrl] = useState('');
  const [urlTouched, setUrlTouched] = useState(false);

  const [branch, setBranch] = useState('main');
  const [branches] = useState<string[]>(['main']);
  const [isLoadingBranches] = useState(false);

  const [executionBudget, setExecutionBudget] = useState<ExecutionBudgetValue>('8h');
  const [advancedDefaults] = useState<AdvancedPatrolConfig>({});
  const [advancedConfig, setAdvancedConfig] = useState<AdvancedPatrolConfig>({});

  const [validationPhase, setValidationPhase] = useState<ValidationPhase>('idle');
  const [validationStages] = useState<ValidationStage[]>(INITIAL_VALIDATION_STAGES);
  const [validationError, setValidationError] = useState<string | undefined>(undefined);
  const [isStarting, setIsStarting] = useState(false);

  const { isAuthenticated } = useAuth();
  const [previousRuns, setPreviousRuns] = useState<PatrolRun[]>([]);
  const [runsError, setRunsError] = useState<string | undefined>(undefined);
  const [isLoadingRuns, setIsLoadingRuns] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const parsedUrl = useMemo(
    () => parseGitHubRepositoryUrl(repositoryUrl),
    [repositoryUrl],
  );

  const urlError = useMemo(() => {
    if (!urlTouched || repositoryUrl.trim() === '') return undefined;
    return parsedUrl.isValid ? undefined : parsedUrl.error;
  }, [urlTouched, repositoryUrl, parsedUrl]);

  const canSubmit = parsedUrl.isValid && !isStarting && validationPhase !== 'validating';

  // Load previous runs directly from GET /api/patrol/runs only when authenticated
  useEffect(() => {
    if (!isAuthenticated) {
      setPreviousRuns([]);
      setRunsError(undefined);
      setIsLoadingRuns(false);
      return;
    }

    const controller = new AbortController();
    setIsLoadingRuns(true);
    setRunsError(undefined);

    patrolApi
      .getPreviousRuns(controller.signal)
      .then((runs) => {
        if (controller.signal.aborted) return;
        setPreviousRuns(runs);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setPreviousRuns([]);
        if (!(err instanceof UnauthorizedError)) {
          setRunsError(err instanceof Error ? err.message : 'Failed to load previous runs.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingRuns(false);
        }
      });

    return () => controller.abort();
  }, [isAuthenticated]);

  const buildPayload = useCallback((): PatrolConfigPayload => {
    return {
      repositoryUrl: parsedUrl.normalizedUrl,
      branch: branch.trim() || 'main',
      executionBudget,
    };
  }, [parsedUrl.normalizedUrl, branch, executionBudget]);

  const handleStartPatrol = useCallback(async () => {
    if (isStarting || !parsedUrl.isValid) return;
    setIsStarting(true);
    setValidationError(undefined);
    setValidationPhase('validating');
    try {
      const created = await patrolApi.startRun(buildPayload());
      setValidationPhase('ready');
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
  }, [isStarting, parsedUrl.isValid, buildPayload, onNavigateToReport]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setUrlTouched(true);
    if (!parsedUrl.isValid || isStarting) return;
    setRepositoryUrl(parsedUrl.normalizedUrl);
    void handleStartPatrol();
  };

  const handleBackToConfig = () => {
    abortRef.current?.abort();
    setValidationPhase('idle');
    setValidationError(undefined);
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

            {!isAuthenticated && (
              <AuthPromptCard />
            )}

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
              onRetryValidation={() => void handleStartPatrol()}
              onBackToConfig={handleBackToConfig}
              onStartPatrol={() => void handleStartPatrol()}
            />

            {runsError && (
              <p className="text-sm text-red-600 dark:text-red-400" role="alert">
                {runsError}
              </p>
            )}
            {isLoadingRuns ? (
              <p className="text-sm text-[var(--text-secondary)]">Loading previous runs…</p>
            ) : (
              <PreviousRuns runs={previousRuns} onSelectRun={handleSelectRun} />
            )}
          </div>
        </main>
      </div>
    </MotionConfig>
  );
}
