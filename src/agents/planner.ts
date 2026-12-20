import type { ProjectQualitySnapshot } from '../adapters/sonarqube.js';

export type PriorityCategory = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface ModuleMetadata {
  id: string;
  sourcePath: string;
  testPaths?: string[];
  linesOfCode?: number | null;
  coverage?: number | null;
  lineCoverage?: number | null;
  branchCoverage?: number | null;
  complexity?: number | null;
  cognitiveComplexity?: number | null;
  previousMutationScore?: number | null;
}

export interface PlannerConfig {
  totalMutationBudgetMs: number;
  maxModules: number;
  minModuleBudgetMs?: number;
  excludedModules?: string[];
  excludedPaths?: string[];
  defaultTimeBudgetPerMutantMs?: number;
}

export interface RepositoryMetadata {
  name: string;
  branch?: string;
  commitSha?: string;
}

export interface PlannerInput {
  planId?: string;
  repository: RepositoryMetadata;
  modules: ModuleMetadata[];
  config: PlannerConfig;
  sonarSnapshot?: ProjectQualitySnapshot | null;
}

export interface PlannerDeps {
  now?: () => string;
  generatePlanId?: () => string;
}

export interface ModulePriorityResult {
  score: number;
  category: PriorityCategory;
  evidence: string[];
  unknownMetrics: string[];
  issueCount: number;
}

export interface PlannedModule {
  moduleId: string;
  sourcePath: string;
  testPaths: string[];
  priorityScore: number;
  priorityCategory: PriorityCategory;
  supportingEvidence: string[];
  unknownMetrics: string[];
  recommendedMutationScope: string[];
  estimatedBudgetMs: number;
  executionConstraints: {
    maxTimeBudgetMs: number;
    requireCleanWorkspace: boolean;
  };
  explicitExclusions: string[];
}

export interface PlanValidationResult {
  isValid: boolean;
  errors: string[];
}

export interface ExecutionPlan {
  planId: string;
  createdAt: string;
  repository: RepositoryMetadata;
  rankedModules: PlannedModule[];
  totalMutationBudgetMs: number;
  allocatedBudgetMs: number;
  estimatedExecutionLimits: {
    maxModules: number;
    selectedModules: number;
    minModuleBudgetMs: number;
  };
  warnings: string[];
  validation: PlanValidationResult;
}

function isSafeModulePath(sourcePath: string): boolean {
  if (!sourcePath || sourcePath.trim().length === 0 || sourcePath.includes('\0')) {
    return false;
  }
  const normalized = sourcePath.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:\//.test(normalized)) {
    return false;
  }
  return !normalized.split('/').includes('..');
}

function isModuleExcluded(module: ModuleMetadata, config: PlannerConfig): boolean {
  if (config.excludedModules?.includes(module.id)) {
    return true;
  }
  const normalizedPath = module.sourcePath.replace(/\\/g, '/');
  return (config.excludedPaths ?? []).some((pattern) => {
    const normPattern = pattern.replace(/\\/g, '/');
    return normalizedPath === normPattern || normalizedPath.startsWith(normPattern);
  });
}

function categorizePriority(score: number): PriorityCategory {
  if (score >= 60) return 'CRITICAL';
  if (score >= 40) return 'HIGH';
  if (score >= 20) return 'MEDIUM';
  return 'LOW';
}

export function calculateModulePriority(
  module: ModuleMetadata,
  sonarSnapshot?: ProjectQualitySnapshot | null
): ModulePriorityResult {
  const evidence: string[] = [];
  const unknownMetrics: string[] = [];
  let score = 0;

  const effectiveCoverage =
    module.coverage !== undefined && module.coverage !== null
      ? module.coverage
      : module.lineCoverage !== undefined && module.lineCoverage !== null
        ? module.lineCoverage
        : sonarSnapshot?.metrics.coverage ?? sonarSnapshot?.metrics.lineCoverage ?? null;

  if (effectiveCoverage !== null && Number.isFinite(effectiveCoverage)) {
    const clamped = Math.min(Math.max(effectiveCoverage, 0), 100);
    const contrib = (100 - clamped) * 0.35;
    score += contrib;
    evidence.push(`Coverage ${clamped}% (+${contrib.toFixed(2)})`);
  } else {
    unknownMetrics.push('coverage');
  }

  const branchCov =
    module.branchCoverage !== undefined && module.branchCoverage !== null
      ? module.branchCoverage
      : sonarSnapshot?.metrics.branchCoverage ?? null;

  if (branchCov !== null && Number.isFinite(branchCov)) {
    const clamped = Math.min(Math.max(branchCov, 0), 100);
    const contrib = (100 - clamped) * 0.2;
    score += contrib;
    evidence.push(`Branch coverage ${clamped}% (+${contrib.toFixed(2)})`);
  } else {
    unknownMetrics.push('branchCoverage');
  }

  const complexity =
    module.complexity !== undefined && module.complexity !== null
      ? module.complexity
      : sonarSnapshot?.metrics.complexity ?? null;

  if (complexity !== null && Number.isFinite(complexity)) {
    const contrib = Math.min(Math.max(complexity, 0), 50) * 0.4;
    score += contrib;
    evidence.push(`Complexity ${complexity} (+${contrib.toFixed(2)})`);
  } else {
    unknownMetrics.push('complexity');
  }

  const cognitive =
    module.cognitiveComplexity !== undefined && module.cognitiveComplexity !== null
      ? module.cognitiveComplexity
      : sonarSnapshot?.metrics.cognitiveComplexity ?? null;

  if (cognitive !== null && Number.isFinite(cognitive)) {
    const contrib = Math.min(Math.max(cognitive, 0), 40) * 0.375;
    score += contrib;
    evidence.push(`Cognitive complexity ${cognitive} (+${contrib.toFixed(2)})`);
  } else {
    unknownMetrics.push('cognitiveComplexity');
  }

  const normalizedSource = module.sourcePath.replace(/\\/g, '/');
  const matchingIssues = (sonarSnapshot?.issues ?? []).filter((issue) =>
    issue.component.replace(/\\/g, '/').endsWith(normalizedSource)
  );
  if (matchingIssues.length > 0) {
    const contrib = Math.min(matchingIssues.length, 5) * 3;
    score += contrib;
    evidence.push(`${matchingIssues.length} reliability issue(s) (+${contrib.toFixed(2)})`);
  }

  if (
    module.previousMutationScore !== undefined &&
    module.previousMutationScore !== null &&
    Number.isFinite(module.previousMutationScore)
  ) {
    const clamped = Math.min(Math.max(module.previousMutationScore, 0), 100);
    const contrib = (100 - clamped) * 0.15;
    score += contrib;
    evidence.push(`Previous mutation score ${clamped}% (+${contrib.toFixed(2)})`);
  }

  const loc =
    module.linesOfCode !== undefined && module.linesOfCode !== null
      ? module.linesOfCode
      : sonarSnapshot?.metrics.linesOfCode ?? null;

  if (loc !== null && Number.isFinite(loc) && loc > 0) {
    // Logarithmic cap prevents large modules from dominating purely due to size.
    const contrib = Math.min(Math.log10(Math.max(loc, 10)) * 2, 5);
    score += contrib;
    evidence.push(`Size ${loc} LOC (+${contrib.toFixed(2)})`);
  } else {
    unknownMetrics.push('linesOfCode');
  }

  const finalScore = Number(score.toFixed(2));
  return {
    score: finalScore,
    category: categorizePriority(finalScore),
    evidence,
    unknownMetrics,
    issueCount: matchingIssues.length,
  };
}

export function rankModules(
  modules: ModuleMetadata[],
  config: PlannerConfig,
  sonarSnapshot?: ProjectQualitySnapshot | null
): Array<{ module: ModuleMetadata; priority: ModulePriorityResult }> {
  const eligible = modules.filter(
    (m) => isSafeModulePath(m.sourcePath) && !isModuleExcluded(m, config)
  );

  return eligible
    .map((module) => ({
      module,
      priority: calculateModulePriority(module, sonarSnapshot),
    }))
    .sort((a, b) => {
      if (b.priority.score !== a.priority.score) {
        return b.priority.score - a.priority.score;
      }
      const idCmp = a.module.id.localeCompare(b.module.id);
      if (idCmp !== 0) return idCmp;
      return a.module.sourcePath.localeCompare(b.module.sourcePath);
    });
}

export function validateExecutionPlan(
  plan: ExecutionPlan,
  config: PlannerConfig
): PlanValidationResult {
  const errors: string[] = [];

  if (config.totalMutationBudgetMs <= 0) {
    errors.push('totalMutationBudgetMs must be greater than 0');
  }
  if (config.maxModules <= 0) {
    errors.push('maxModules must be greater than 0');
  }
  if (
    config.minModuleBudgetMs !== undefined &&
    config.minModuleBudgetMs > config.totalMutationBudgetMs
  ) {
    errors.push('minModuleBudgetMs cannot exceed totalMutationBudgetMs');
  }
  if (plan.rankedModules.length > config.maxModules) {
    errors.push(`Selected modules (${plan.rankedModules.length}) exceed maxModules (${config.maxModules})`);
  }
  if (plan.allocatedBudgetMs > config.totalMutationBudgetMs) {
    errors.push(
      `Allocated budget (${plan.allocatedBudgetMs}ms) exceeds totalMutationBudgetMs (${config.totalMutationBudgetMs}ms)`
    );
  }
  for (const mod of plan.rankedModules) {
    if (!isSafeModulePath(mod.sourcePath)) {
      errors.push(`Unsafe module sourcePath: ${mod.sourcePath}`);
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

export function createExecutionPlan(
  input: PlannerInput,
  deps: PlannerDeps = {}
): ExecutionPlan {
  const now = deps.now ?? (() => new Date().toISOString());
  const generatePlanId = deps.generatePlanId ?? (() => `plan-${Date.now()}`);
  const { config, modules, sonarSnapshot } = input;

  const warnings: string[] = [];
  if (!sonarSnapshot) {
    warnings.push('SonarQube snapshot unavailable; ranking relies on module metadata only');
  }

  const invalidPaths = modules.filter((m) => !isSafeModulePath(m.sourcePath));
  if (invalidPaths.length > 0) {
    warnings.push(
      `Skipped ${invalidPaths.length} module(s) with invalid or unsafe paths`
    );
  }

  const minBudget = config.minModuleBudgetMs ?? 5_000;
  if (
    config.totalMutationBudgetMs <= 0 ||
    config.maxModules <= 0 ||
    minBudget > config.totalMutationBudgetMs
  ) {
    const emptyPlan: ExecutionPlan = {
      planId: input.planId ?? generatePlanId(),
      createdAt: now(),
      repository: input.repository,
      rankedModules: [],
      totalMutationBudgetMs: config.totalMutationBudgetMs,
      allocatedBudgetMs: 0,
      estimatedExecutionLimits: {
        maxModules: config.maxModules,
        selectedModules: 0,
        minModuleBudgetMs: minBudget,
      },
      warnings,
      validation: { isValid: false, errors: [] },
    };
    emptyPlan.validation = validateExecutionPlan(emptyPlan, config);
    return emptyPlan;
  }

  const ranked = rankModules(modules, config, sonarSnapshot);
  const maxSelectableByBudget = Math.floor(config.totalMutationBudgetMs / minBudget);
  const limit = Math.min(config.maxModules, maxSelectableByBudget, ranked.length);
  const selected = ranked.slice(0, limit);

  const totalScore = selected.reduce((sum, item) => sum + Math.max(item.priority.score, 1), 0);
  let remainingBudget = config.totalMutationBudgetMs;

  const plannedModules: PlannedModule[] = selected.map((item, index) => {
    const isLast = index === selected.length - 1;
    let allocated: number;
    if (isLast) {
      allocated = remainingBudget;
    } else {
      const weight = Math.max(item.priority.score, 1) / totalScore;
      const proportional = Math.floor(config.totalMutationBudgetMs * weight);
      const maxForCurrent = remainingBudget - minBudget * (selected.length - index - 1);
      allocated = Math.min(Math.max(proportional, minBudget), maxForCurrent);
    }
    remainingBudget -= allocated;

    return {
      moduleId: item.module.id,
      sourcePath: item.module.sourcePath,
      testPaths: item.module.testPaths ?? [],
      priorityScore: item.priority.score,
      priorityCategory: item.priority.category,
      supportingEvidence: item.priority.evidence,
      unknownMetrics: item.priority.unknownMetrics,
      recommendedMutationScope: [item.module.sourcePath],
      estimatedBudgetMs: allocated,
      executionConstraints: {
        maxTimeBudgetMs: allocated,
        requireCleanWorkspace: true,
      },
      explicitExclusions: config.excludedPaths ?? [],
    };
  });

  const allocatedBudgetMs = plannedModules.reduce((sum, m) => sum + m.estimatedBudgetMs, 0);

  const plan: ExecutionPlan = {
    planId: input.planId ?? generatePlanId(),
    createdAt: now(),
    repository: input.repository,
    rankedModules: plannedModules,
    totalMutationBudgetMs: config.totalMutationBudgetMs,
    allocatedBudgetMs,
    estimatedExecutionLimits: {
      maxModules: config.maxModules,
      selectedModules: plannedModules.length,
      minModuleBudgetMs: minBudget,
    },
    warnings,
    validation: { isValid: true, errors: [] },
  };

  plan.validation = validateExecutionPlan(plan, config);
  return plan;
}
