export type ExecutionBudgetValue = '30m' | '1h' | '6h' | '7h' | '8h';

export interface ExecutionBudgetOption {
  value: ExecutionBudgetValue;
  label: string;
}

export const EXECUTION_BUDGET_OPTIONS: ExecutionBudgetOption[] = [
  { value: '30m', label: '30 minutes' },
  { value: '1h', label: '1 hour' },
  { value: '6h', label: '6 hours' },
  { value: '7h', label: '7 hours' },
  { value: '8h', label: '8 hours' },
];

export interface AdvancedPatrolConfig {
  modelSpendingCap?: number;
  perModuleTimeBudgetMinutes?: number;
  maxModules?: number;
  reportDeliveryEnabled?: boolean;
  reportDeliveryTarget?: string;
}

export interface RepositoryMetadata {
  owner: string;
  name: string;
  fullName: string;
  url: string;
  defaultBranch: string;
  branches: string[];
  language?: string;
  isPublic: boolean;
}

export type ValidationStageId =
  | 'accessibility'
  | 'language_config'
  | 'test_suite'
  | 'mutation_compatibility'
  | 'github_permissions'
  | 'sonarqube'
  | 'runtime';

export type ValidationStageStatus = 'pending' | 'active' | 'success' | 'error';

export interface ValidationStage {
  id: ValidationStageId;
  label: string;
  status: ValidationStageStatus;
  errorMessage?: string;
  detail?: string;
}

export const INITIAL_VALIDATION_STAGES: ValidationStage[] = [
  { id: 'accessibility', label: 'Checking repository accessibility.', status: 'pending' },
  { id: 'language_config', label: 'Detecting language and project configuration.', status: 'pending' },
  { id: 'test_suite', label: 'Verifying existing test suite.', status: 'pending' },
  { id: 'mutation_compatibility', label: 'Checking mutation testing compatibility.', status: 'pending' },
  { id: 'github_permissions', label: 'Verifying GitHub permissions.', status: 'pending' },
  { id: 'sonarqube', label: 'Checking SonarQube integration.', status: 'pending' },
  { id: 'runtime', label: 'Checking Tirion and Omega runtime.', status: 'pending' },
];

export type RunStatus = 'queued' | 'running' | 'interrupted' | 'completed' | 'failed';

export interface PatrolRun {
  id: string;
  runNumber: string;
  repository: string;
  date: string;
  runtime: string;
  status: RunStatus;
  branch?: string;
  reportPath?: string;
}

export interface ValidationEvent {
  stageId: ValidationStageId;
  status: ValidationStageStatus;
  errorMessage?: string;
  detail?: string;
}

export interface PatrolConfigPayload {
  repositoryUrl: string;
  branch: string;
  executionBudget: ExecutionBudgetValue;
  advanced?: AdvancedPatrolConfig;
}

export interface BackendDefaults {
  executionBudget: ExecutionBudgetValue;
  advanced: AdvancedPatrolConfig;
  sourceRepositoryUrl: string;
}

export interface PatrolRunCreatedResponse {
  runId: string;
  reportRoute: string;
}

export type ValidationPhase = 'idle' | 'validating' | 'ready' | 'failed';
