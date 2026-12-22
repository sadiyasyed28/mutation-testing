import type { BackendRunStatus } from './patrolApi';
import type { ExecutionEvidenceData, ExecutionLogEntry } from '../types/evidence';
import type { RunStatus } from '../types/patrol';
import type { ExecutionFailure, MorningReportData } from '../types/report';

export interface BackendPatrolReport {
  runId: string;
  status: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  mutationResult: {
    status: string;
    total: number;
    killed: number;
    survived: number;
    timeout?: number;
    noCoverage?: number;
    errors?: number;
    mutationScore: number;
  };
  executionPlan: {
    repository: { name: string; branch?: string };
  };
  handoff: {
    moduleId: string;
    totalSurvivors: number;
    verifiableSurvivors: number;
    accepted: number;
    rejected: number;
    unverifiable: number;
    blocked: number;
    failed: number;
  };
  summary: {
    totalSurvivors: number;
    verifiableSurvivors: number;
    accepted: number;
    rejected: number;
    unverifiable: number;
    blocked: number;
    failed: number;
  };
  warnings: string[];
  errors: string[];
}

function mapStatus(raw: string): RunStatus {
  switch (raw) {
    case 'COMPLETED':
    case 'PARTIAL':
      return 'completed';
    case 'RUNNING':
      return 'running';
    case 'INTERRUPTED':
      return 'interrupted';
    case 'FAILED':
    case 'BLOCKED':
    case 'CANCELLED':
    default:
      return 'failed';
  }
}

function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return `${minutes}m ${rem}s`;
}

export function mapToMorningReport(
  status: BackendRunStatus,
  rawReport: unknown | null
): MorningReportData {
  const report = rawReport as BackendPatrolReport | null;
  const failures: ExecutionFailure[] = [];

  if (status.errorMessage) {
    failures.push({
      id: `${status.runId}-err`,
      severity: 'error',
      title: `Run ${status.status}`,
      module: status.moduleId,
      explanation: status.errorMessage,
      timestamp: status.updatedAt,
      agent: 'patrol',
    });
  }

  for (const [idx, err] of (report?.errors ?? []).entries()) {
    failures.push({
      id: `${status.runId}-rep-err-${idx}`,
      severity: 'error',
      title: 'Execution error',
      module: status.moduleId,
      explanation: err,
      timestamp: report?.completedAt ?? status.updatedAt,
      agent: 'patrol',
    });
  }

  const isFinished = status.status === 'COMPLETED' || status.status === 'PARTIAL';
  const hasScore = typeof report?.mutationResult?.mutationScore === 'number';
  const beforeScore = hasScore ? report!.mutationResult.mutationScore : null;
  const afterScore = isFinished && hasScore ? report!.mutationResult.mutationScore : null;
  const totalTestsAdded = report ? report.summary.accepted : null;
  const acceptedModules = report ? (report.summary.accepted > 0 ? 1 : 0) : 0;

  const countsText = report
    ? [
        `${report.mutationResult.killed} killed`,
        `${report.mutationResult.survived} survived`,
        report.mutationResult.timeout !== undefined ? `${report.mutationResult.timeout} timeout` : null,
        report.mutationResult.noCoverage !== undefined ? `${report.mutationResult.noCoverage} no coverage` : null,
        report.mutationResult.errors !== undefined ? `${report.mutationResult.errors} errors` : null,
      ]
        .filter(Boolean)
        .join(', ')
    : '';

  return {
    runId: status.runId,
    runNumber: status.runId.slice(0, 8),
    status: mapStatus(status.status),
    date: status.createdAt,
    repository: report?.executionPlan.repository.name ?? status.moduleId,
    branch: report?.executionPlan.repository.branch ?? '—',
    runtime: report ? formatDuration(report.durationMs) : '—',
    humanInterventions: 0,
    mutationScoreBefore: beforeScore,
    mutationScoreAfter: afterScore,
    totalTestsAdded,
    totalModules: 1,
    acceptedModules,
    pullRequestsCount: 0,
    narrativeSummary: report
      ? `${report.status === 'PARTIAL' ? 'PARTIAL (some items incomplete/failed)' : report.status}: ${countsText} (${report.mutationResult.mutationScore}% score). Handoff: ${report.summary.accepted} accepted, ${report.summary.rejected} rejected, ${report.summary.unverifiable} unverifiable, ${report.summary.blocked} blocked, ${report.summary.failed} failed.`
      : `Run status is ${status.status} (stage: ${status.stage}). Report payload is not yet available.`,
    verification: {
      allAcceptedTestsPassed: report ? report.summary.failed === 0 && report.summary.blocked === 0 : null,
      sonarqubeGatesPassed: null,
      productionCodeUnchanged: null,
    },
    modules: report
      ? [
          {
            id: report.handoff.moduleId,
            module: report.handoff.moduleId,
            beforeScore: report.mutationResult.mutationScore,
            afterScore: null,
            mutantsKilled: report.mutationResult.killed,
            testsAdded: report.summary.accepted,
            qualityGate: 'not_evaluated',
            status:
              report.summary.accepted > 0
                ? 'accepted'
                : report.summary.rejected > 0
                  ? 'rejected'
                  : 'skipped',
          },
        ]
      : [],
    attentionItems: (report?.warnings ?? []).map((w, i) => ({
      id: `${status.runId}-warn-${i}`,
      severity: 'warning',
      title: 'Warning',
      description: w,
    })),
    failures,
    executionSummary: {
      startTime: report?.startedAt ?? status.createdAt,
      finishTime: report?.completedAt ?? null,
      totalRuntime: report ? formatDuration(report.durationMs) : '—',
      humanInterventions: 0,
      unexpectedInterruptions: status.status === 'INTERRUPTED' ? 1 : 0,
    },
    modelUsage: null,
  };
}

export function mapToExecutionEvidence(
  status: BackendRunStatus,
  rawReport: unknown | null
): ExecutionEvidenceData {
  const report = rawReport as BackendPatrolReport | null;
  const logs: ExecutionLogEntry[] = [];

  for (const [idx, w] of (report?.warnings ?? []).entries()) {
    logs.push({
      id: `${status.runId}-w-${idx}`,
      timestamp: report?.completedAt ?? status.updatedAt,
      level: 'WARN',
      source: 'patrol',
      message: w,
    });
  }
  for (const [idx, e] of (report?.errors ?? []).entries()) {
    logs.push({
      id: `${status.runId}-e-${idx}`,
      timestamp: report?.completedAt ?? status.updatedAt,
      level: 'ERROR',
      source: 'patrol',
      message: e,
    });
  }

  return {
    runId: status.runId,
    runNumber: status.runId.slice(0, 8),
    status: mapStatus(status.status),
    dateRange: report ? `${report.startedAt} – ${report.completedAt}` : status.createdAt,
    repository: report?.executionPlan.repository.name ?? status.moduleId,
    branch: report?.executionPlan.repository.branch ?? '—',
    unattendedRuntime: report ? formatDuration(report.durationMs) : '—',
    qualifyingRequirementMet: false,
    qualifyingRequirementLabel: 'Backend heartbeat telemetry unavailable',
    humanInterventions: null,
    heartbeatCoverage: null,
    duplicateWork: null,
    isContinuous: false,
    heartbeatIntervalSeconds: 60,
    heartbeatLabels: [],
    heartbeatIntervals: [],
    expectedHeartbeats: 0,
    receivedHeartbeats: 0,
    missingHeartbeats: 0,
    agents: report
      ? [
          {
            key: 'mutator',
            name: 'Mutator',
            description: 'Stryker mutation execution',
            result: `${report.mutationResult.killed}/${report.mutationResult.total} killed (${report.mutationResult.mutationScore}%)`,
            status: report.mutationResult.status === 'COMPLETED' ? 'completed' : 'failed',
          },
          {
            key: 'verifier',
            name: 'Verifier',
            description: 'Isolated Docker candidate verification',
            result: `${report.summary.accepted} accepted, ${report.summary.rejected} rejected, ${report.summary.blocked} blocked`,
            status:
              report.summary.blocked > 0
                ? 'failed'
                : report.summary.accepted > 0
                  ? 'completed'
                  : 'skipped',
          },
        ]
      : [],
    logs,
    crashRecovery: null,
    artifacts: [],
    auditLogs: [],
  };
}
