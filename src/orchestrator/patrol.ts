import { existsSync } from 'node:fs';
import path from 'node:path';
import { emptyMutationResult, runMutation, type MutationResult, type StrykerAdapterDeps } from '../adapters/stryker.js';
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
import { runStrykerInDocker } from '../sandbox/docker-stryker.js';
import { cleanupNodeModulesVolume, prepareNodeRepository, type RepoPrepResult } from '../sandbox/repo-prep.js';
import {
  runMutationToVerificationHandoff,
  type HandoffPipelineResult,
} from './handoff.js';
import { runCheckpointedWorkflow, type WorkflowRunResult } from './omega-workflow.js';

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
  skipMutantIds?: string[];
  checkpointPath?: string;
}

export interface PatrolDeps {
  runStryker?: (
    modulePath: string,
    timeBudget: number,
    deps?: StrykerAdapterDeps
  ) => Promise<MutationResult>;
  strykerDeps?: StrykerAdapterDeps;
  prepareRepository?: (workspaceDir: string) => Promise<RepoPrepResult>;
  plan?: typeof createExecutionPlan;
  sandboxRunner?: SandboxRunner;
  generateTestsFn?: (
    request: TestGenerationRequest,
    config: TirionConfig,
    deps?: TirionAdapterDeps
  ) => Promise<TestGenerationResult>;
  tirionDeps?: TirionAdapterDeps;
  sensitiveValues?: string[];
  signal?: AbortSignal;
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
  checkpoint?: WorkflowRunResult;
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
  let nodeModulesVolume: string | undefined;

  try {
    // 1. Prepare fresh repository inside Docker when using real Stryker or injected preparer.
    let effectiveStrykerDeps: StrykerAdapterDeps | undefined = deps.strykerDeps;
    const hasNodeModules = existsSync(path.join(request.modulePath, 'node_modules'));
    const hasConfig =
      existsSync(path.join(request.modulePath, 'stryker.config.json')) ||
      existsSync(path.join(request.modulePath, 'stryker.config.mjs')) ||
      existsSync(path.join(request.modulePath, 'stryker.config.js'));

    if (deps.prepareRepository || (!deps.runStryker && (!hasNodeModules || !hasConfig))) {
      const targetMutatePath = request.modules.find((m) => m.id === request.moduleId)?.sourcePath;
      const prepare =
        deps.prepareRepository ??
        ((dir: string) => prepareNodeRepository(dir, { targetMutatePath }, { signal: deps.signal }));
      const prepResult = await prepare(request.modulePath);
      nodeModulesVolume = prepResult.nodeModulesVolume;
      if (prepResult.status !== 'READY') {
        const failedAt = now();
        const errMsg = prepResult.errorMessage ?? 'Repository preparation failed';
        return {
          runId: request.runId,
          status: 'FAILED',
          startedAt,
          completedAt: new Date(failedAt).toISOString(),
          durationMs: failedAt - startedMs,
          mutationResult: emptyMutationResult('FAILED', 1, 0, errMsg),
          executionPlan: planFn({
            planId: `plan-${request.runId}`,
            repository: request.repository,
            modules: request.modules,
            config: request.plannerConfig,
          }),
          handoff: {
            moduleId: request.moduleId,
            totalSurvivors: 0,
            verifiableSurvivors: 0,
            accepted: 0,
            rejected: 0,
            unverifiable: 0,
            blocked: 0,
            failed: 0,
            results: [],
          },
          summary: {
            totalSurvivors: 0,
            verifiableSurvivors: 0,
            accepted: 0,
            rejected: 0,
            unverifiable: 0,
            blocked: 0,
            failed: 0,
          },
          warnings,
          errors: [`Preparation: ${errMsg}`],
        };
      }
      if (prepResult.strykerConfigPath) {
        effectiveStrykerDeps = {
          ...deps.strykerDeps,
          configFile: prepResult.strykerConfigPath,
        };
      }
    }

    const sandboxRunner =
      deps.sandboxRunner ?? new DockerSandboxRunner({ nodeModulesVolume }, { signal: deps.signal });

    // 2. Run Stryker mutation testing (containerized when a prepared nodeModulesVolume exists).
    const mutationResult =
      !deps.runStryker && nodeModulesVolume
        ? await runStrykerInDocker(
            request.modulePath,
            request.strykerTimeBudgetMs,
            {
              nodeModulesVolume,
              configFile: effectiveStrykerDeps?.configFile,
            },
            { signal: deps.signal }
          )
        : await runStryker(
            request.modulePath,
            request.strykerTimeBudgetMs,
            effectiveStrykerDeps
          );

    if (mutationResult.errorMessage) {
      errors.push(`Stryker: ${mutationResult.errorMessage}`);
    }

    // 3. Build prioritized execution plan using Planner Agent.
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

    // 4. Run mutation-to-verification handoff (Test Writer -> Tirion -> Code Extraction -> Docker Verifier).
    const handoff = deps.signal?.aborted
      ? {
          moduleId: request.moduleId,
          totalSurvivors: mutationResult.survivors.length,
          verifiableSurvivors: 0,
          accepted: 0,
          rejected: 0,
          unverifiable: 0,
          blocked: 0,
          failed: 0,
          results: [],
        }
      : await runMutationToVerificationHandoff(
          {
            moduleId: request.moduleId,
            mutationResult,
            originalSources: request.originalSources,
            testWriterConfig: request.testWriterConfig,
            sandboxConfig: request.sandboxConfig,
            ...(request.existingTestContext ? { existingTestContext: request.existingTestContext } : {}),
            ...(request.skipMutantIds ? { skipMutantIds: request.skipMutantIds } : {}),
          },
          {
            sandboxRunner,
            generateTestsFn: deps.generateTestsFn,
            tirionDeps: deps.tirionDeps,
            sensitiveValues: deps.sensitiveValues,
            signal: deps.signal,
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

    let checkpoint: WorkflowRunResult | undefined;
    if (request.checkpointPath) {
      checkpoint = await runCheckpointedWorkflow({
        runId: request.runId,
        moduleIds: [request.moduleId],
        checkpointPath: request.checkpointPath,
        signal: deps.signal,
        handlers: {
          mutate: async () => ({
            ok: mutationResult.status === 'COMPLETED',
            ...(mutationResult.status !== 'COMPLETED' ? { error: `Mutation status: ${mutationResult.status}` } : {}),
          }),
          writeTests: async () => ({
            ok: handoff.failed === 0 && handoff.blocked === 0,
            ...(handoff.failed > 0 || handoff.blocked > 0
              ? { error: `${handoff.failed} failed, ${handoff.blocked} blocked` }
              : {}),
          }),
          verify: async () => ({
            accepted: handoff.accepted > 0,
            ...(handoff.accepted === 0 ? { error: 'No candidates accepted' } : {}),
          }),
        },
      });
    }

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
      ...(checkpoint ? { checkpoint } : {}),
    };
  } finally {
    if (nodeModulesVolume) {
      await cleanupNodeModulesVolume(nodeModulesVolume).catch(() => undefined);
    }
  }
}
