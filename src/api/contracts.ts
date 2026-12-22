import type { PatrolReport, PatrolRequest } from '../orchestrator/patrol.js';
import type { StoredRunStage, StoredRunStatus } from './store.js';

export type StartPatrolRequest = Omit<PatrolRequest, 'runId'>;

export interface HealthResponse {
  status: 'ok';
  timestamp: string;
}

export interface StartPatrolResponse {
  runId: string;
  status: StoredRunStatus;
  stage: StoredRunStage;
  createdAt: string;
}

export interface PatrolRunSummary {
  runId: string;
  moduleId: string;
  status: StoredRunStatus;
  stage: StoredRunStage;
  createdAt: string;
  updatedAt: string;
}

export interface ListPatrolRunsResponse {
  runs: PatrolRunSummary[];
}

export interface PatrolRunStatusResponse extends PatrolRunSummary {
  errorMessage?: string;
}

export type PatrolResultResponse = PatrolReport;

export interface CancelPatrolResponse {
  runId: string;
  cancelled: boolean;
  alreadyCancelled?: boolean;
  status: StoredRunStatus;
  reason?: string;
}

export interface ApiErrorResponse {
  error: string;
  status?: StoredRunStatus;
  runId?: string;
}
