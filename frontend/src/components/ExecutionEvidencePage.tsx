import { MotionConfig } from 'framer-motion';
import { Calendar, GitBranch } from 'lucide-react';
import { useTheme } from '../hooks/useTheme';
import { getConfiguredSourceRepoUrl } from '../services/patrolApi';
import type { ExecutionEvidenceData } from '../types/evidence';
import { AdvancedEvidenceAccordion } from './AdvancedEvidenceAccordion';
import { AgentExecution } from './AgentExecution';
import { EvidenceMetrics } from './EvidenceMetrics';
import { ExecutionLog } from './ExecutionLog';
import { HeartbeatTimeline } from './HeartbeatTimeline';
import { Navbar } from './Navbar';
import { OfflineBanner } from './OfflineBanner';
import { RunStatusIndicator } from './RunStatusIndicator';

interface ExecutionEvidencePageProps {
  evidence: ExecutionEvidenceData;
  onNavigateHome: () => void;
  onNavigateReport: () => void;
}

export function ExecutionEvidencePage({
  evidence,
  onNavigateHome,
  onNavigateReport,
}: ExecutionEvidencePageProps) {
  const { theme, toggleTheme } = useTheme();
  const sourceRepositoryUrl = getConfiguredSourceRepoUrl();

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-dvh bg-[var(--bg-page)] text-[var(--text-primary)]">
        <Navbar
          theme={theme}
          onToggleTheme={toggleTheme}
          sourceRepositoryUrl={sourceRepositoryUrl}
          onNavigateHome={onNavigateHome}
          activeTab="evidence"
          onSelectTab={(tab) => {
            if (tab === 'report') onNavigateReport();
          }}
        />
        <OfflineBanner />

        <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
          {/* Header */}
          <header className="space-y-2.5 border-b border-[var(--border)] pb-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5">
                <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                  Nightly run / {evidence.runNumber}
                </p>
                <h1 className="text-[30px] font-semibold leading-[1.15] tracking-[-0.03em] text-[var(--text-primary)] sm:text-[34px]">
                  Execution evidence
                </h1>
                <p className="text-[14.5px] text-[var(--text-secondary)]">
                  Execution records, recovery verification and audit artifacts.
                </p>
              </div>

              <div className="pt-1 sm:pt-5">
                <RunStatusIndicator status={evidence.status} />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-[13px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-2">
                <Calendar
                  className="h-3.5 w-3.5 text-[var(--text-muted)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{evidence.dateRange}</span>
              </span>
              <span className="text-[var(--border-hover)]" aria-hidden="true">
                |
              </span>
              <span className="inline-flex items-center gap-2">
                <GitBranch
                  className="h-3.5 w-3.5 text-[var(--text-muted)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="font-mono text-[12.5px]">
                  {evidence.repository} / {evidence.branch}
                </span>
              </span>
            </div>
          </header>

          <EvidenceMetrics
            unattendedRuntime={evidence.unattendedRuntime}
            qualifyingRequirementMet={evidence.qualifyingRequirementMet}
            qualifyingRequirementLabel={evidence.qualifyingRequirementLabel}
            humanInterventions={evidence.humanInterventions}
            heartbeatCoverage={evidence.heartbeatCoverage}
            duplicateWork={evidence.duplicateWork}
          />

          <HeartbeatTimeline
            isContinuous={evidence.isContinuous}
            intervalSeconds={evidence.heartbeatIntervalSeconds}
            intervals={evidence.heartbeatIntervals}
            labels={evidence.heartbeatLabels}
            expected={evidence.expectedHeartbeats}
            received={evidence.receivedHeartbeats}
            missing={evidence.missingHeartbeats}
          />

          <AgentExecution agents={evidence.agents} />

          <ExecutionLog logs={evidence.logs} />

          <div className="pt-1">
            <AdvancedEvidenceAccordion
              crashRecovery={evidence.crashRecovery}
              artifacts={evidence.artifacts}
              auditLogs={evidence.auditLogs}
            />
          </div>
        </main>
      </div>
    </MotionConfig>
  );
}
