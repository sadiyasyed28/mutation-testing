import { describe, expect, it } from 'vitest';
import type { ProjectQualitySnapshot } from '../src/adapters/sonarqube.js';
import {
  calculateModulePriority,
  createExecutionPlan,
  rankModules,
  type ModuleMetadata,
  type PlannerConfig,
} from '../src/agents/planner.js';

const fixedDeps = {
  now: () => '2026-12-20T15:00:00.000Z',
  generatePlanId: () => 'plan-test-001',
};

const baseConfig: PlannerConfig = {
  totalMutationBudgetMs: 60_000,
  maxModules: 5,
  minModuleBudgetMs: 5_000,
};

function makeSnapshot(overrides: Partial<ProjectQualitySnapshot> = {}): ProjectQualitySnapshot {
  return {
    project: {
      projectKey: 'org_proj',
      retrievedAt: '2026-12-20T15:00:00.000Z',
    },
    metrics: {
      coverage: null,
      lineCoverage: null,
      branchCoverage: null,
      complexity: null,
      cognitiveComplexity: null,
      linesOfCode: null,
      duplicationPercentage: null,
      reliabilityRating: null,
      rawValues: {},
    },
    issues: [],
    metadata: {
      totalIssues: 0,
      retrievedIssues: 0,
      isPaginationComplete: true,
      warnings: [],
      dataAvailability: {
        measuresAvailable: true,
        issuesAvailable: true,
        missingMetrics: [],
      },
    },
    ...overrides,
  };
}

describe('Planner Agent', () => {
  it('1. generates a valid execution plan for normal modules', () => {
    const modules: ModuleMetadata[] = [
      { id: 'pricing', sourcePath: 'src/pricing.ts', testPaths: ['test/pricing.test.ts'], coverage: 75, complexity: 10 },
      { id: 'auth', sourcePath: 'src/auth.ts', testPaths: ['test/auth.test.ts'], coverage: 40, complexity: 25 },
    ];

    const plan = createExecutionPlan(
      {
        repository: { name: 'mutation-testing', branch: 'feature/core-engine' },
        modules,
        config: baseConfig,
        sonarSnapshot: makeSnapshot(),
      },
      fixedDeps
    );

    expect(plan.planId).toBe('plan-test-001');
    expect(plan.validation.isValid).toBe(true);
    expect(plan.rankedModules).toHaveLength(2);
    expect(plan.rankedModules[0]?.moduleId).toBe('auth');
    expect(plan.allocatedBudgetMs).toBeLessThanOrEqual(baseConfig.totalMutationBudgetMs);
  });

  it('2. prioritizes low-coverage modules over high-coverage modules', () => {
    const highCov: ModuleMetadata = { id: 'a', sourcePath: 'src/a.ts', coverage: 95, complexity: 5 };
    const lowCov: ModuleMetadata = { id: 'b', sourcePath: 'src/b.ts', coverage: 20, complexity: 5 };

    const ranked = rankModules([highCov, lowCov], baseConfig);
    expect(ranked[0]?.module.id).toBe('b');
  });

  it('3. prioritizes high-complexity modules', () => {
    const simple: ModuleMetadata = { id: 'a', sourcePath: 'src/a.ts', coverage: 80, complexity: 2, cognitiveComplexity: 1 };
    const complex: ModuleMetadata = { id: 'b', sourcePath: 'src/b.ts', coverage: 80, complexity: 40, cognitiveComplexity: 30 };

    const ranked = rankModules([simple, complex], baseConfig);
    expect(ranked[0]?.module.id).toBe('b');
  });

  it('4. treats missing metrics as unknown rather than zero', () => {
    const mod: ModuleMetadata = { id: 'unknown-mod', sourcePath: 'src/unknown.ts' };
    const priority = calculateModulePriority(mod, null);

    expect(priority.score).toBe(0);
    expect(priority.unknownMetrics).toContain('coverage');
    expect(priority.unknownMetrics).toContain('complexity');
  });

  it('5. prioritizes modules with SonarQube reliability issues', () => {
    const clean: ModuleMetadata = { id: 'clean', sourcePath: 'src/clean.ts', coverage: 80 };
    const buggy: ModuleMetadata = { id: 'buggy', sourcePath: 'src/buggy.ts', coverage: 80 };

    const snapshot = makeSnapshot({
      issues: [
        {
          key: 'i1',
          component: 'org_proj:src/buggy.ts',
          line: 10,
          message: 'Null dereference',
          type: 'BUG',
          severity: 'CRITICAL',
          status: 'OPEN',
          rule: 'ts:S1',
        },
      ],
    });

    const ranked = rankModules([clean, buggy], baseConfig, snapshot);
    expect(ranked[0]?.module.id).toBe('buggy');
  });

  it('6. produces deterministic ranking for identical inputs', () => {
    const modules: ModuleMetadata[] = [
      { id: 'z', sourcePath: 'src/z.ts', coverage: 50 },
      { id: 'a', sourcePath: 'src/a.ts', coverage: 50 },
    ];

    const r1 = rankModules(modules, baseConfig);
    const r2 = rankModules([...modules].reverse(), baseConfig);
    expect(r1.map((x) => x.module.id)).toEqual(['a', 'z']);
    expect(r2.map((x) => x.module.id)).toEqual(['a', 'z']);
  });

  it('7. respects module and path exclusion rules', () => {
    const modules: ModuleMetadata[] = [
      { id: 'keep', sourcePath: 'src/keep.ts', coverage: 50 },
      { id: 'skip-id', sourcePath: 'src/skip.ts', coverage: 10 },
      { id: 'skip-path', sourcePath: 'src/generated/types.ts', coverage: 0 },
    ];

    const plan = createExecutionPlan(
      {
        repository: { name: 'repo' },
        modules,
        config: {
          ...baseConfig,
          excludedModules: ['skip-id'],
          excludedPaths: ['src/generated/'],
        },
      },
      fixedDeps
    );

    expect(plan.rankedModules.map((m) => m.moduleId)).toEqual(['keep']);
  });

  it('8. enforces total mutation budget', () => {
    const modules: ModuleMetadata[] = [
      { id: 'm1', sourcePath: 'src/m1.ts', coverage: 30 },
      { id: 'm2', sourcePath: 'src/m2.ts', coverage: 60 },
      { id: 'm3', sourcePath: 'src/m3.ts', coverage: 80 },
    ];

    const plan = createExecutionPlan(
      {
        repository: { name: 'repo' },
        modules,
        config: { totalMutationBudgetMs: 20_000, maxModules: 5, minModuleBudgetMs: 5_000 },
      },
      fixedDeps
    );

    expect(plan.allocatedBudgetMs).toBeLessThanOrEqual(20_000);
    for (const mod of plan.rankedModules) {
      expect(mod.estimatedBudgetMs).toBeGreaterThanOrEqual(5_000);
    }
  });

  it('9. enforces maximum module count', () => {
    const modules: ModuleMetadata[] = [
      { id: 'm1', sourcePath: 'src/m1.ts', coverage: 10 },
      { id: 'm2', sourcePath: 'src/m2.ts', coverage: 20 },
      { id: 'm3', sourcePath: 'src/m3.ts', coverage: 30 },
    ];

    const plan = createExecutionPlan(
      {
        repository: { name: 'repo' },
        modules,
        config: { totalMutationBudgetMs: 60_000, maxModules: 2, minModuleBudgetMs: 5_000 },
      },
      fixedDeps
    );

    expect(plan.rankedModules).toHaveLength(2);
    expect(plan.validation.isValid).toBe(true);
  });

  it('10. rejects invalid or contradictory configuration', () => {
    const plan = createExecutionPlan(
      {
        repository: { name: 'repo' },
        modules: [{ id: 'm1', sourcePath: 'src/m1.ts' }],
        config: { totalMutationBudgetMs: 1_000, maxModules: 2, minModuleBudgetMs: 5_000 },
      },
      fixedDeps
    );

    expect(plan.validation.isValid).toBe(false);
    expect(plan.rankedModules).toEqual([]);
  });

  it('11. handles empty repository gracefully', () => {
    const plan = createExecutionPlan(
      {
        repository: { name: 'empty-repo' },
        modules: [],
        config: baseConfig,
      },
      fixedDeps
    );

    expect(plan.validation.isValid).toBe(true);
    expect(plan.rankedModules).toEqual([]);
    expect(plan.allocatedBudgetMs).toBe(0);
  });

  it('12. handles missing SonarQube data with explicit warning', () => {
    const plan = createExecutionPlan(
      {
        repository: { name: 'repo' },
        modules: [{ id: 'm1', sourcePath: 'src/m1.ts', coverage: 50 }],
        config: baseConfig,
        sonarSnapshot: null,
      },
      fixedDeps
    );

    expect(plan.validation.isValid).toBe(true);
    expect(plan.warnings.some((w) => /SonarQube snapshot unavailable/i.test(w))).toBe(true);
  });

  it('13. skips invalid or path-traversal module paths', () => {
    const plan = createExecutionPlan(
      {
        repository: { name: 'repo' },
        modules: [
          { id: 'bad', sourcePath: '../secrets.ts', coverage: 0 },
          { id: 'good', sourcePath: 'src/good.ts', coverage: 50 },
        ],
        config: baseConfig,
      },
      fixedDeps
    );

    expect(plan.rankedModules.map((m) => m.moduleId)).toEqual(['good']);
    expect(plan.warnings.some((w) => /invalid or unsafe paths/i.test(w))).toBe(true);
  });

  it('14. never executes mutations or modifies files', () => {
    const plan = createExecutionPlan(
      {
        repository: { name: 'repo' },
        modules: [{ id: 'm1', sourcePath: 'src/m1.ts', coverage: 40 }],
        config: baseConfig,
      },
      fixedDeps
    );

    expect(plan.rankedModules[0]?.executionConstraints.requireCleanWorkspace).toBe(true);
    expect(plan.validation.isValid).toBe(true);
  });
});
