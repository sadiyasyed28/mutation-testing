import type { RunStatus } from './patrol';

export type ModuleAcceptanceStatus = 'accepted' | 'rejected' | 'skipped';
export type QualityGateStatus =
  | 'passed'
  | 'failed'
  | 'pending'
  | 'unavailable'
  | 'not_evaluated'
  | 'none';

export interface ModuleResult {
  id: string;
  module: string;
  beforeScore: number | null;
  afterScore: number | null;
  mutantsKilled: number | null;
  testsAdded: number;
  qualityGate: QualityGateStatus;
  status: ModuleAcceptanceStatus;
  prNumber?: number;
  prUrl?: string;
}

export interface VerificationChecklistData {
  allAcceptedTestsPassed: boolean | null;
  sonarqubeGatesPassed: boolean | null;
  productionCodeUnchanged: boolean | null;
}

export type AttentionSeverity = 'info' | 'warning' | 'error';

export interface AttentionItem {
  id: string;
  severity: AttentionSeverity;
  title: string;
  description: string;
  actionLabel?: string;
  actionUrl?: string;
}

export interface ExecutionFailure {
  id: string;
  severity: 'error' | 'warning';
  title: string;
  module: string;
  explanation: string;
  timestamp: string;
  agent: string;
  evidenceLogUrl?: string;
}

export interface ExecutionSummaryData {
  startTime: string;
  finishTime: string | null;
  totalRuntime: string;
  humanInterventions: number;
  unexpectedInterruptions: number;
  recoveryTestStatus?: string;
}

export interface ModelUsageData {
  provider: string;
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  spendingUsd: number;
  spendingCapUsd: number | null;
  isEstimate: boolean;
}

export interface MorningReportData {
  runId: string;
  runNumber: string;
  status: RunStatus;
  date: string;
  repository: string;
  branch: string;
  runtime: string;
  humanInterventions: number;
  mutationScoreBefore: number | null;
  mutationScoreAfter: number | null;
  totalTestsAdded: number | null;
  totalModules: number;
  acceptedModules: number;
  pullRequestsCount: number;
  pullRequestsUrl?: string;
  narrativeSummary: string;
  verification: VerificationChecklistData;
  modules: ModuleResult[];
  attentionItems: AttentionItem[];
  failures: ExecutionFailure[];
  executionSummary: ExecutionSummaryData;
  modelUsage?: ModelUsageData | null;
}
