import type { RunStatus } from './patrol';

export type HeartbeatStatus = 'ok' | 'missing' | 'interrupted' | 'pending';

export interface HeartbeatIntervalData {
  id: string;
  timestamp: string;
  expected: number;
  received: number;
  missing: number;
  status: HeartbeatStatus;
}

export type AgentKey =
  | 'planner'
  | 'mutator'
  | 'test_writer'
  | 'verifier'
  | 'pr_agent'
  | 'reporter';

export type AgentStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'interrupted'
  | 'failed'
  | 'skipped';

export interface AgentExecutionRecord {
  key: AgentKey;
  name: string;
  description: string;
  result: string;
  status: AgentStatus;
  currentTask?: string;
  currentModule?: string;
  startedAt?: string;
  finishedAt?: string;
  duration?: string;
  inputReceived?: string;
  outputProduced?: string;
  handoffTo?: string;
  eventId?: string;
}

export type LogLevel = 'INFO' | 'PASS' | 'WARN' | 'ERROR';

export interface ExecutionLogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  source: string;
  message: string;
}

export interface CrashRecoveryEvent {
  id: string;
  title: string;
  meta: string;
  description: string;
  kind: 'terminated' | 'checkpoint' | 'resumed' | 'verified';
}

export interface CrashRecoveryData {
  runNumber: string;
  status: 'passed' | 'failed' | 'none';
  recoveryTimeLabel: string;
  repeatedModules: number;
  duplicatePrs: number;
  events: CrashRecoveryEvent[];
}

export interface VerificationArtifact {
  id: string;
  title: string;
  description: string;
  url?: string;
  downloadName?: string;
  kind: 'external' | 'download';
  available: boolean;
}

export interface DetailedAuditLogItem {
  id: string;
  title: string;
  description: string;
  url?: string;
}

export interface ExecutionEvidenceData {
  runId: string;
  runNumber: string;
  status: RunStatus;
  dateRange: string;
  repository: string;
  branch: string;
  unattendedRuntime: string;
  qualifyingRequirementMet: boolean;
  qualifyingRequirementLabel: string;
  humanInterventions: number | null;
  heartbeatCoverage: number | null;
  duplicateWork: number | null;
  isContinuous: boolean;
  heartbeatIntervalSeconds: number;
  heartbeatLabels: string[];
  heartbeatIntervals: HeartbeatIntervalData[];
  expectedHeartbeats: number;
  receivedHeartbeats: number;
  missingHeartbeats: number;
  agents: AgentExecutionRecord[];
  logs: ExecutionLogEntry[];
  crashRecovery: CrashRecoveryData | null;
  artifacts: VerificationArtifact[];
  auditLogs: DetailedAuditLogItem[];
}
