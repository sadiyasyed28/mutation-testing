import path from 'node:path';
import {
  calculateMutationScore,
  runMutation,
  type ExecutionStatus,
  type MutationResult,
  type StrykerAdapterDeps,
  type Survivor,
} from '../adapters/stryker.js';
import type { ExecutionPlan, PlannedModule } from './planner.js';

export type FailurePolicy = 'STOP' | 'CONTINUE';

export type SourceIntegrityStatus = 'VERIFIED' | 'UNCERTAIN' | 'COMPROMISED';

export interface MutatorConfig {
  workspaceDir: string;
  failurePolicy?: FailurePolicy;
  excludedModules?: string[];
  perModuleMaxBudgetMs?: number;
}

export interface MutantReproductionInfo {
  mutantId: string;
  file: string;
  line: number;
  mutator: string;
  status: string;
}

export interface ModuleMutationResult {
  planId: string;
  moduleId: string;
  modulePath: string;
  executionStatus: ExecutionStatus;
  isComplete: boolean;
  mutationScore: number;
  totalMutants: number;
  killedMutants: number;
  survivedMutants: number;
  timedOutMutants: number;
  noCoverageMutants: number;
  errorCount: number;
  durationMs: number;
  reportPath?: string;
  survivors: Survivor[];
  reproductionMetadata: MutantReproductionInfo[];
  sourceIntegrity: SourceIntegrityStatus;
  requiresManualInspection: boolean;
  errorMessage?: string;
}

export interface AggregatedMutationReport {
  planId: string;
  overallMutationScore: number;
  totalValidMutants: number;
  totalKilled: number;
  totalSurvived: number;
  totalTimedOut: number;
  totalNoCoverage: number;
  totalErrors: number;
  totalDurationMs: number;
  completeModules: number;
  partialModules: number;
  timedOutModules: number;
  failedModules: number;
  requiresManualInspection: boolean;
  moduleResults: ModuleMutationResult[];
  warnings: string[];
}

export interface PlanValidationCheck {
  isValid: boolean;
  errors: string[];
}

export interface MutatorDeps {
  runStryker?: (
    modulePath: string,
    timeBudget: number,
    deps?: StrykerAdapterDeps
  ) => Promise<MutationResult>;
  strykerDeps?: StrykerAdapterDeps;
  verifySourceIntegrity?: (modulePath: string, sourceFile: string) => Promise<SourceIntegrityStatus>;
  now?: () => number;
}

function isSafePath(p: string): boolean {
  if (!p || p.trim().length === 0 || p.includes('\0')) return false;
  const norm = p.replace(/\\/g, '/');
  if (norm.startsWith('/') || /^[a-zA-Z]:\//.test(norm)) return false;
  return !norm.split('/').includes('..');
}

export function validateMutationTask(
  plan: ExecutionPlan,
  config: MutatorConfig
): PlanValidationCheck {
  const errors: string[] = [];

  if (!plan.validation.isValid) {
    errors.push(`ExecutionPlan is marked invalid: ${plan.validation.errors.join('; ')}`);
  }

  if (plan.rankedModules.length > plan.estimatedExecutionLimits.maxModules) {
    errors.push(
      `Module count (${plan.rankedModules.length}) exceeds maxModules (${plan.estimatedExecutionLimits.maxModules})`
    );
  }

  const totalAllocated = plan.rankedModules.reduce((sum, m) => sum + m.estimatedBudgetMs, 0);
  if (totalAllocated > plan.totalMutationBudgetMs) {
    errors.push(
      `Total allocated budget (${totalAllocated}ms) exceeds totalMutationBudgetMs (${plan.totalMutationBudgetMs}ms)`
    );
  }

  const seenIds = new Set<string>();
  const excludedSet = new Set(config.excludedModules ?? []);

  for (const mod of plan.rankedModules) {
    if (seenIds.has(mod.moduleId)) {
      errors.push(`Duplicate module in plan: ${mod.moduleId}`);
    }
    seenIds.add(mod.moduleId);

    if (excludedSet.has(mod.moduleId)) {
      errors.push(`Excluded module present in plan: ${mod.moduleId}`);
    }

    if (!isSafePath(mod.sourcePath)) {
      errors.push(`Unsafe module sourcePath: ${mod.sourcePath}`);
    }

    if (mod.estimatedBudgetMs <= 0) {
      errors.push(`Invalid module budget (${mod.estimatedBudgetMs}ms) for ${mod.moduleId}`);
    }

    if (mod.estimatedBudgetMs > mod.executionConstraints.maxTimeBudgetMs) {
      errors.push(
        `Module ${mod.moduleId} budget (${mod.estimatedBudgetMs}ms) exceeds maxTimeBudgetMs (${mod.executionConstraints.maxTimeBudgetMs}ms)`
      );
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

export async function executeModuleMutation(
  planId: string,
  module: PlannedModule,
  config: MutatorConfig,
  remainingTotalBudgetMs: number,
  deps: MutatorDeps = {}
): Promise<ModuleMutationResult> {
  const runStryker = deps.runStryker ?? runMutation;
  const verifyIntegrity =
    deps.verifySourceIntegrity ?? (async () => 'VERIFIED' as SourceIntegrityStatus);

  const moduleDir = path.resolve(config.workspaceDir);
  const perModuleCap = config.perModuleMaxBudgetMs ?? module.executionConstraints.maxTimeBudgetMs;
  const effectiveBudget = Math.min(module.estimatedBudgetMs, perModuleCap, remainingTotalBudgetMs);

  const result = await runStryker(moduleDir, effectiveBudget, deps.strykerDeps);

  let sourceIntegrity: SourceIntegrityStatus = 'VERIFIED';
  if (result.status !== 'COMPLETED') {
    try {
      sourceIntegrity = await verifyIntegrity(moduleDir, module.sourcePath);
    } catch {
      sourceIntegrity = 'UNCERTAIN';
    }
  }

  const requiresManualInspection = sourceIntegrity !== 'VERIFIED';

  const reproductionMetadata: MutantReproductionInfo[] = result.survivors.map((s) => ({
    mutantId: s.id,
    file: s.file,
    line: s.line,
    mutator: s.mutator,
    status: s.status,
  }));

  return {
    planId,
    moduleId: module.moduleId,
    modulePath: module.sourcePath,
    executionStatus: result.status,
    isComplete: result.isComplete,
    mutationScore: result.mutationScore,
    totalMutants: result.total,
    killedMutants: result.killed,
    survivedMutants: result.survived,
    timedOutMutants: result.timeout,
    noCoverageMutants: result.noCoverage,
    errorCount: result.errors,
    durationMs: result.durationMs,
    ...(result.reportPath ? { reportPath: result.reportPath } : {}),
    survivors: result.survivors,
    reproductionMetadata,
    sourceIntegrity,
    requiresManualInspection,
    ...(result.errorMessage ? { errorMessage: result.errorMessage } : {}),
  };
}

export function aggregateMutationResults(
  planId: string,
  moduleResults: ModuleMutationResult[],
  warnings: string[] = []
): AggregatedMutationReport {
  let totalValidMutants = 0;
  let totalKilled = 0;
  let totalSurvived = 0;
  let totalTimedOut = 0;
  let totalNoCoverage = 0;
  let totalErrors = 0;
  let totalDurationMs = 0;
  let completeModules = 0;
  let partialModules = 0;
  let timedOutModules = 0;
  let failedModules = 0;
  let requiresManualInspection = false;

  for (const mod of moduleResults) {
    totalValidMutants += mod.totalMutants;
    totalKilled += mod.killedMutants;
    totalSurvived += mod.survivedMutants;
    totalTimedOut += mod.timedOutMutants;
    totalNoCoverage += mod.noCoverageMutants;
    totalErrors += mod.errorCount;
    totalDurationMs += mod.durationMs;

    if (mod.requiresManualInspection) {
      requiresManualInspection = true;
    }

    if (mod.executionStatus === 'COMPLETED') completeModules += 1;
    else if (mod.executionStatus === 'PARTIAL') partialModules += 1;
    else if (mod.executionStatus === 'TIMED_OUT') timedOutModules += 1;
    else failedModules += 1;
  }

  return {
    planId,
    overallMutationScore: calculateMutationScore(totalKilled, totalTimedOut, totalValidMutants),
    totalValidMutants,
    totalKilled,
    totalSurvived,
    totalTimedOut,
    totalNoCoverage,
    totalErrors,
    totalDurationMs,
    completeModules,
    partialModules,
    timedOutModules,
    failedModules,
    requiresManualInspection,
    moduleResults,
    warnings,
  };
}

export async function executeMutationPlan(
  plan: ExecutionPlan,
  config: MutatorConfig,
  deps: MutatorDeps = {}
): Promise<AggregatedMutationReport> {
  const validation = validateMutationTask(plan, config);
  if (!validation.isValid) {
    return aggregateMutationResults(plan.planId, [], [
      `Plan validation failed: ${validation.errors.join('; ')}`,
    ]);
  }

  if (plan.rankedModules.length === 0) {
    return aggregateMutationResults(plan.planId, [], ['Execution plan contains 0 modules']);
  }

  const failurePolicy: FailurePolicy = config.failurePolicy ?? 'STOP';
  const warnings: string[] = [];
  const moduleResults: ModuleMutationResult[] = [];
  let remainingBudget = plan.totalMutationBudgetMs;

  for (const mod of plan.rankedModules) {
    if (remainingBudget <= 0) {
      warnings.push(`Stopped before ${mod.moduleId}: total mutation budget exhausted`);
      break;
    }

    const modResult = await executeModuleMutation(
      plan.planId,
      mod,
      config,
      remainingBudget,
      deps
    );
    moduleResults.push(modResult);
    remainingBudget = Math.max(0, remainingBudget - modResult.durationMs);

    if (modResult.requiresManualInspection) {
      warnings.push(
        `Stopped after ${mod.moduleId}: source restoration uncertain (${modResult.sourceIntegrity})`
      );
      break;
    }

    if (modResult.executionStatus !== 'COMPLETED' && failurePolicy === 'STOP') {
      warnings.push(`Stopped after ${mod.moduleId} due to STOP policy (${modResult.executionStatus})`);
      break;
    }
  }

  return aggregateMutationResults(plan.planId, moduleResults, warnings);
}
