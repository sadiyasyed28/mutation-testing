import { MotionConfig } from 'framer-motion';
import { useTheme } from '../hooks/useTheme';
import { getConfiguredSourceRepoUrl } from '../services/patrolApi';
import type { MorningReportData } from '../types/report';
import { AdvancedReportsAccordion } from './AdvancedReportsAccordion';
import { ExecutionMetrics } from './ExecutionMetrics';
import { ModuleResults } from './ModuleResults';
import { MutationScoreSection } from './MutationScoreSection';
import { Navbar } from './Navbar';
import { OfflineBanner } from './OfflineBanner';
import { OvernightSummary } from './OvernightSummary';
import { RunHeader } from './RunHeader';

interface MorningReportPageProps {
  report: MorningReportData;
  onNavigateHome: () => void;
  onNavigateEvidence?: () => void;
}

export function MorningReportPage({
  report,
  onNavigateHome,
  onNavigateEvidence,
}: MorningReportPageProps) {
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
          activeTab="report"
          onSelectTab={(tab) => {
            if (tab === 'evidence') onNavigateEvidence?.();
          }}
        />
        <OfflineBanner />

        <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
          <RunHeader
            runNumber={report.runNumber}
            date={report.date}
            repository={report.repository}
            branch={report.branch}
            runtime={report.runtime}
            humanInterventions={report.humanInterventions}
            status={report.status}
          />

          <MutationScoreSection
            beforeScore={report.mutationScoreBefore}
            afterScore={report.mutationScoreAfter}
          />

          <ExecutionMetrics
            totalTestsAdded={report.totalTestsAdded}
            acceptedModules={report.acceptedModules}
            totalModules={report.totalModules}
            pullRequestsCount={report.pullRequestsCount}
          />

          <OvernightSummary
            narrative={report.narrativeSummary}
            verification={report.verification}
          />

          <ModuleResults modules={report.modules} />

          <AdvancedReportsAccordion
            attentionItems={report.attentionItems}
            failures={report.failures}
            executionSummary={report.executionSummary}
            modelUsage={report.modelUsage}
            onOpenEvidence={onNavigateEvidence}
          />
        </main>
      </div>
    </MotionConfig>
  );
}
