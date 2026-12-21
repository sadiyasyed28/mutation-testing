import { runMutation, type MutationResult, type StrykerAdapterDeps } from '../adapters/stryker.js';
import type { TestGenerationRequest, TestGenerationResult, TirionAdapterDeps, TirionConfig } from '../adapters/tirion.js';
import {
  createExecutionPlan,
  type ExecutionPlan,
  type ModuleMetadata,
  type PlannerConfig,
  type RepositoryMetadata,
} from '../agents/planner.js';
import type { TestWriterConfig } from '../agents/test-writer.js';
import type { SandboxConfig, SandboxRunner } from '../agents/verifier.js';
import { DockerSandboxRunner } from '../sandbox/docker-sandbox.js';
import {
  runMutationToVerificationHandoff,
  type HandoffPipelineResult,
} from './handoff.js';

export type PatrolRunStatus = 'COMPLETED' | 'PARTIAL' | 'FAILED' | 'BLOCKED';

export interface PatrolRequest {
  runId: string;
  repository: RepositoryMetadata;
  moduleId: string;
  modulePath: string;
  modules: ModuleMetadata[];
  originalSources: Record<string, string>;
  strykerTimeBudgetMs: number;
  plannerConfig: PlannerConfig;
  testWriterConfig: TestWriterConfig;
  sandboxConfig: SandboxConfig;
  existingTestContext?: string;
}

export interface PatrolDeps {
  runStryker?: (
    modulePath: string,
    timeBudget: number,
    deps?: StrykerAdapterDeps
  ) => Promise<MutationResult>;
  strykerDeps?: StrykerAdapterDeps;
  plan?: typeof createExecutionPlan;
  sandboxRunner?: SandboxRunner;
  generateTestsFn?: (
    request: TestGenerationRequest,
    config: TirionConfig,
    deps?: TirionAdapterDeps
  ) => Promise<TestGenerationResult>;
  tirionDeps?: TirionAdapterDeps;
  sensitiveValues?: string[];
  now?: () => number;
}

export interface PatrolReport {
  runId: string;
  status: PatrolRunStatus;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  mutationResult: MutationResult;
  executionPlan: ExecutionPlan;
  handoff: HandoffPipelineResult;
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

function derivePatrolStatus(
  mutationResult: MutationResult,
  handoff: HandoffPipelineResult
): PatrolRunStatus {
  if (mutationResult.status === 'FAILED' || mutationResult.status === 'TIMED_OUT') {
    return 'FAILED';
  }
  if (handoff.blocked > 0 && handoff.accepted === 0) {
    return 'BLOCKED';
  }
  if (handoff.failed > 0 || handoff.blocked > 0 || handoff.unverifiable > 0 || mutationResult.status === 'PARTIAL') {
    return 'PARTIAL';
  }
  return 'COMPLETED';
}

export async function runNightPatrol(
  request: PatrolRequest,
  deps: PatrolDeps = {}
): Promise<PatrolReport> {
  const now = deps.now ?? Date.now;
  const startedMs = now();
  const startedAt = new Date(startedMs).toISOString();
  const warnings: string[] = [];
  const errors: string[] = [];

  const runStryker = deps.runStryker ?? runMutation;
  const planFn = deps.plan ?? createExecutionPlan;
  const sandboxRunner = deps.sandboxRunner ?? new DockerSandboxRunner();

  // 1. Run Stryker mutation testing.
  const mutationResult = await runStryker(
    request.modulePath,
    request.strykerTimeBudgetMs,
    deps.strykerDeps
  );

  if (mutationResult.errorMessage) {
    errors.push(`Stryker: ${mutationResult.errorMessage}`);
  }

  // 2. Build prioritized execution plan using Planner Agent.
  const executionPlan = planFn({
    planId: `plan-${request.runId}`,
    repository: request.repository,
    modules: request.modules.map((m) =>
      m.id === request.moduleId
        ? { ...m, previousMutationScore: mutationResult.mutationScore }
        : m
    ),
    config: request.plannerConfig,
  });

  warnings.push(...executionPlan.warnings);

  if (!executionPlan.validation.isValid) {
    errors.push(...executionPlan.validation.errors.map((e) => `Planner: ${e}`));
  }

  // 3. Run mutation-to-verification handoff (Test Writer -> Tirion -> Code Extraction -> Docker Verifier).
  const handoff = await runMutationToVerificationHandoff(
    {
      moduleId: request.moduleId,
      mutationResult,
      originalSources: request.originalSources,
      testWriterConfig: request.testWriterConfig,
      sandboxConfig: request.sandboxConfig,
      ...(request.existingTestContext ? { existingTestContext: request.existingTestContext } : {}),
    },
    {
      sandboxRunner,
      generateTestsFn: deps.generateTestsFn,
      tirionDeps: deps.tirionDeps,
      sensitiveValues: deps.sensitiveValues,
      now,
    }
  );

  for (const r of handoff.results) {
    if (r.failureReason && (r.status === 'FAILED' || r.status === 'BLOCKED')) {
      errors.push(`${r.mutantId} (${r.status}): ${r.failureReason}`);
    }
  }

  const completedMs = now();
  const status = derivePatrolStatus(mutationResult, handoff);

  return {
    runId: request.runId,
    status,
    startedAt,
    completedAt: new Date(completedMs).toISOString(),
    durationMs: completedMs - startedMs,
    mutationResult,
    executionPlan,
    handoff,
    summary: {
      totalSurvivors: handoff.totalSurvivors,
      verifiableSurvivors: handoff.verifiableSurvivors,
      accepted: handoff.accepted,
      rejected: handoff.rejected,
      unverifiable: handoff.unverifiable,
      blocked: handoff.blocked,
      failed: handoff.failed,
    },
    warnings,
    errors,
  };
}
