import { useEffect, useState } from 'react';
import { AuthPromptCard } from './components/AuthPromptCard';
import { ExecutionEvidencePage } from './components/ExecutionEvidencePage';
import { MorningReportPage } from './components/MorningReportPage';
import { NewPatrolPage } from './components/NewPatrolPage';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { usePatrolRun } from './hooks/usePatrolRun';
import { DEV_EXECUTION_EVIDENCE_FIXTURE } from './services/evidenceDevFixtures';
import { DEV_MORNING_REPORT_FIXTURE } from './services/reportDevFixtures';
import { mapToExecutionEvidence, mapToMorningReport } from './services/reportMapper';

type ActiveRoute = 'new-patrol' | 'report' | 'evidence';

interface ParsedRoute {
  route: ActiveRoute;
  runId?: string;
}

function parseRouteFromHash(): ParsedRoute {
  if (typeof window === 'undefined') return { route: 'new-patrol' };
  const rawHash = window.location.hash.replace(/^#/, '');
  const evidenceMatch = rawHash.match(/^\/(?:runs|reports)\/([^/]+)\/evidence\/?$/i);
  if (evidenceMatch) {
    return { route: 'evidence', runId: decodeURIComponent(evidenceMatch[1]!) };
  }
  const reportMatch = rawHash.match(/^\/(?:runs|reports)\/([^/]+)\/?$/i);
  if (reportMatch) {
    return { route: 'report', runId: decodeURIComponent(reportMatch[1]!) };
  }
  if (rawHash.toLowerCase().startsWith('/evidence')) {
    return { route: 'evidence' };
  }
  if (rawHash.toLowerCase().startsWith('/report')) {
    return { route: 'report' };
  }
  return { route: 'new-patrol' };
}

function LiveRunStatusView({
  runId,
  view,
  onNavigateHome,
  onSwitchView,
}: {
  runId: string;
  view: 'report' | 'evidence';
  onNavigateHome: () => void;
  onSwitchView: () => void;
}) {
  const { isAuthenticated } = useAuth();
  const { status, result, isLoading, error } = usePatrolRun(runId, isAuthenticated);

  if (status) {
    if (view === 'evidence') {
      return (
        <ExecutionEvidencePage
          evidence={mapToExecutionEvidence(status, result)}
          onNavigateHome={onNavigateHome}
          onNavigateReport={onSwitchView}
        />
      );
    }
    return (
      <MorningReportPage
        report={mapToMorningReport(status, result)}
        onNavigateHome={onNavigateHome}
        onNavigateEvidence={onSwitchView}
      />
    );
  }

  return (
    <div className="min-h-dvh bg-[var(--bg-page)] px-4 py-10 text-[var(--text-primary)] sm:px-6">
      <div className="mx-auto max-w-[960px] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
              Run / {runId}
            </p>
            <h1 className="text-2xl font-semibold">
              {view === 'report' ? 'Morning Report' : 'Execution Evidence'}
            </h1>
          </div>
          <button
            type="button"
            onClick={onNavigateHome}
            className="rounded border border-[var(--border)] px-3 py-1.5 text-sm hover:opacity-80"
          >
            New Patrol
          </button>
        </div>

        {!isAuthenticated && (
          <AuthPromptCard
            title="Authentication required to view this report"
            description={`Enter your backend PATROL_API_TOKEN to load run ${runId}. No new patrol will be started.`}
          />
        )}

        {isAuthenticated && isLoading && (
          <p className="text-sm text-[var(--text-secondary)]">Loading patrol run status…</p>
        )}

        {isAuthenticated && error && (
          <div
            role="alert"
            className="rounded border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300"
          >
            {error}
          </div>
        )}
      </div>
    </div>
  );
}

function AppRoutes() {
  const [parsed, setParsed] = useState<ParsedRoute>(parseRouteFromHash);

  useEffect(() => {
    const onHashChange = () => setParsed(parseRouteFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigateHome = () => {
    window.location.hash = '';
    setParsed({ route: 'new-patrol' });
  };

  const navigateToReport = (reportRoute = '#/report', runId?: string) => {
    const nextHash = reportRoute.startsWith('#') ? reportRoute : `#${reportRoute}`;
    window.location.hash = nextHash;
    setParsed(runId ? { route: 'report', runId } : parseRouteFromHash());
  };

  const navigateToEvidence = (runId?: string) => {
    const nextHash = runId ? `#/runs/${encodeURIComponent(runId)}/evidence` : '#/evidence';
    window.location.hash = nextHash;
    setParsed({ route: 'evidence', ...(runId ? { runId } : {}) });
  };

  if (parsed.runId && (parsed.route === 'report' || parsed.route === 'evidence')) {
    return (
      <LiveRunStatusView
        runId={parsed.runId}
        view={parsed.route}
        onNavigateHome={navigateHome}
        onSwitchView={() =>
          parsed.route === 'report'
            ? navigateToEvidence(parsed.runId)
            : navigateToReport(`#/runs/${encodeURIComponent(parsed.runId!)}`, parsed.runId)
        }
      />
    );
  }

  if (parsed.route === 'evidence') {
    return (
      <ExecutionEvidencePage
        evidence={DEV_EXECUTION_EVIDENCE_FIXTURE}
        onNavigateHome={navigateHome}
        onNavigateReport={() => navigateToReport('#/report')}
      />
    );
  }

  if (parsed.route === 'report') {
    return (
      <MorningReportPage
        report={DEV_MORNING_REPORT_FIXTURE}
        onNavigateHome={navigateHome}
        onNavigateEvidence={() => navigateToEvidence()}
      />
    );
  }

  return <NewPatrolPage onNavigateToReport={navigateToReport} />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
