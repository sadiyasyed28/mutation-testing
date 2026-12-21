import { describe, expect, it, vi } from 'vitest';
import type { MutationResult } from '../src/adapters/stryker.js';
import {
  aggregateMutationResults,
  executeModuleMutation,
  executeMutationPlan,
  validateMutationTask,
  type MutatorConfig,
} from '../src/agents/mutator.js';
import type { ExecutionPlan, PlannedModule } from '../src/agents/planner.js';

function makePlannedModule(overrides: Partial<PlannedModule> = {}): PlannedModule {
  return {
    moduleId: 'pricing',
    sourcePath: 'src/discount.ts',
    testPaths: ['test/discount.test.ts'],
    priorityScore: 50,
    priorityCategory: 'HIGH',
    supportingEvidence: ['Coverage 75%'],
    unknownMetrics: [],
    recommendedMutationScope: ['src/discount.ts'],
    estimatedBudgetMs: 10_000,
    executionConstraints: {
      maxTimeBudgetMs: 10_000,
      requireCleanWorkspace: true,
    },
    explicitExclusions: [],
    ...overrides,
  };
}

function makePlan(modules: PlannedModule[] = [makePlannedModule()], overrides: Partial<ExecutionPlan> = {}): ExecutionPlan {
  return {
    planId: 'plan-1',
    createdAt: '2026-12-21T08:00:00.000Z',
    repository: { name: 'mutation-testing', branch: 'feature/core-engine' },
    rankedModules: modules,
    totalMutationBudgetMs: 30_000,
    allocatedBudgetMs: modules.reduce((s, m) => s + m.estimatedBudgetMs, 0),
    estimatedExecutionLimits: {
      maxModules: 5,
      selectedModules: modules.length,
      minModuleBudgetMs: 5_000,
    },
    warnings: [],
    validation: { isValid: true, errors: [] },
    ...overrides,
  };
}

function makeStrykerResult(overrides: Partial<MutationResult> = {}): MutationResult {
  return {
    status: 'COMPLETED',
    isComplete: true,
    durationMs: 1_000,
    total: 20,
    killed: 15,
    survived: 5,
    timeout: 0,
    noCoverage: 0,
    errors: 0,
    mutationScore: 75,
    reportPath: '/repo/reports/mutation/run-1/mutation-report.json',
    survivors: [
      { id: 'm-1', file: 'src/discount.ts', line: 2, mutator: 'EqualityOperator', status: 'Survived' },
    ],
    ...overrides,
  };
}

const baseConfig: MutatorConfig = {
  workspaceDir: '/repo',
  failurePolicy: 'STOP',
};

describe('Mutator Agent', () => {
  it('1. executes a single module plan successfully', async () => {
    const report = await executeMutationPlan(makePlan(), baseConfig, {
      runStryker: vi.fn().mockResolvedValue(makeStrykerResult()),
      verifySourceIntegrity: vi.fn().mockResolvedValue('VERIFIED'),
    });

    expect(report.completeModules).toBe(1);
    expect(report.overallMutationScore).toBe(75);
    expect(report.moduleResults[0]?.survivors).toHaveLength(1);
  });

  it('2. executes multiple modules sequentially', async () => {
    const order: string[] = [];
    const runStryker = vi.fn().mockImplementation(async () => {
      order.push(`call-${order.length + 1}`);
      return makeStrykerResult({ durationMs: 500 });
    });

    const plan = makePlan([
      makePlannedModule({ moduleId: 'm1', sourcePath: 'src/a.ts' }),
      makePlannedModule({ moduleId: 'm2', sourcePath: 'src/b.ts' }),
    ]);

    const report = await executeMutationPlan(plan, baseConfig, {
      runStryker,
      verifySourceIntegrity: vi.fn().mockResolvedValue('VERIFIED'),
    });
    expect(order).toEqual(['call-1', 'call-2']);
    expect(report.completeModules).toBe(2);
  });

  it('3. rejects an invalid execution plan without executing Stryker', async () => {
    const runStryker = vi.fn();
    const invalidPlan = makePlan([makePlannedModule()], {
      validation: { isValid: false, errors: ['Bad config'] },
    });

    const report = await executeMutationPlan(invalidPlan, baseConfig, { runStryker });
    expect(runStryker).not.toHaveBeenCalled();
    expect(report.warnings[0]).toMatch(/Plan validation failed/i);
  });

  it('4. rejects plans containing excluded modules', () => {
    const check = validateMutationTask(makePlan(), {
      ...baseConfig,
      excludedModules: ['pricing'],
    });
    expect(check.isValid).toBe(false);
    expect(check.errors[0]).toMatch(/Excluded module/i);
  });

  it('5. rejects plans with duplicate modules', () => {
    const plan = makePlan([makePlannedModule(), makePlannedModule()]);
    const check = validateMutationTask(plan, baseConfig);
    expect(check.isValid).toBe(false);
    expect(check.errors[0]).toMatch(/Duplicate module/i);
  });

  it('6. enforces total mutation budget across modules', async () => {
    const runStryker = vi.fn().mockResolvedValue(makeStrykerResult({ durationMs: 10_000 }));
    const plan = makePlan(
      [
        makePlannedModule({ moduleId: 'm1', estimatedBudgetMs: 10_000 }),
        makePlannedModule({ moduleId: 'm2', estimatedBudgetMs: 10_000 }),
      ],
      { totalMutationBudgetMs: 10_000, allocatedBudgetMs: 20_000 }
    );

    // Force valid flag to test runtime budget guard
    plan.totalMutationBudgetMs = 20_000;
    const runStryker2 = vi.fn().mockResolvedValue(makeStrykerResult({ durationMs: 20_000 }));
    const report = await executeMutationPlan(plan, baseConfig, {
      runStryker: runStryker2,
      verifySourceIntegrity: vi.fn().mockResolvedValue('VERIFIED'),
    });
    expect(report.moduleResults).toHaveLength(1);
    expect(report.warnings.some((w) => /budget exhausted/i.test(w))).toBe(true);
  });

  it('7. enforces per-module budget cap', async () => {
    const runStryker = vi.fn().mockResolvedValue(makeStrykerResult());
    await executeModuleMutation(
      'plan-1',
      makePlannedModule({ estimatedBudgetMs: 15_000, executionConstraints: { maxTimeBudgetMs: 15_000, requireCleanWorkspace: true } }),
      { ...baseConfig, perModuleMaxBudgetMs: 4_000 },
      50_000,
      { runStryker }
    );

    expect(runStryker).toHaveBeenCalledWith(expect.any(String), 4_000, undefined);
  });

  it('8. handles timeout status from Stryker', async () => {
    const report = await executeMutationPlan(makePlan(), baseConfig, {
      runStryker: vi.fn().mockResolvedValue(
        makeStrykerResult({ status: 'TIMED_OUT', isComplete: false, total: 0, killed: 0, survived: 0, errors: 1 })
      ),
    });

    expect(report.timedOutModules).toBe(1);
    expect(report.completeModules).toBe(0);
  });

  it('9. preserves partial mutation results', async () => {
    const report = await executeMutationPlan(makePlan(), baseConfig, {
      runStryker: vi.fn().mockResolvedValue(
        makeStrykerResult({ status: 'PARTIAL', isComplete: false, total: 10, killed: 6, survived: 4, errors: 1 })
      ),
    });

    expect(report.partialModules).toBe(1);
    expect(report.moduleResults[0]?.isComplete).toBe(false);
    expect(report.totalKilled).toBe(6);
  });

  it('10. handles Stryker execution failure', async () => {
    const report = await executeMutationPlan(makePlan(), baseConfig, {
      runStryker: vi.fn().mockResolvedValue(
        makeStrykerResult({ status: 'FAILED', isComplete: false, total: 0, killed: 0, survived: 0, errors: 1, errorMessage: 'spawn error' })
      ),
    });

    expect(report.failedModules).toBe(1);
    expect(report.moduleResults[0]?.errorMessage).toBe('spawn error');
  });

  it('11. stops on first failure under STOP policy', async () => {
    const runStryker = vi
      .fn()
      .mockResolvedValueOnce(makeStrykerResult({ status: 'FAILED', isComplete: false }));

    const plan = makePlan([
      makePlannedModule({ moduleId: 'm1' }),
      makePlannedModule({ moduleId: 'm2' }),
    ]);

    const report = await executeMutationPlan(
      plan,
      { ...baseConfig, failurePolicy: 'STOP' },
      { runStryker, verifySourceIntegrity: vi.fn().mockResolvedValue('VERIFIED') }
    );
    expect(runStryker).toHaveBeenCalledTimes(1);
    expect(report.warnings.some((w) => /STOP policy/i.test(w))).toBe(true);
  });

  it('12. continues after failure under CONTINUE policy when source integrity is verified', async () => {
    const runStryker = vi
      .fn()
      .mockResolvedValueOnce(makeStrykerResult({ status: 'FAILED', isComplete: false }))
      .mockResolvedValueOnce(makeStrykerResult({ status: 'COMPLETED', isComplete: true }));

    const plan = makePlan([
      makePlannedModule({ moduleId: 'm1' }),
      makePlannedModule({ moduleId: 'm2' }),
    ]);

    const report = await executeMutationPlan(
      plan,
      { ...baseConfig, failurePolicy: 'CONTINUE' },
      { runStryker, verifySourceIntegrity: vi.fn().mockResolvedValue('VERIFIED') }
    );

    expect(runStryker).toHaveBeenCalledTimes(2);
    expect(report.failedModules).toBe(1);
    expect(report.completeModules).toBe(1);
  });

  it('13. stops and flags manual inspection when source restoration is uncertain', async () => {
    const runStryker = vi
      .fn()
      .mockResolvedValueOnce(makeStrykerResult({ status: 'TIMED_OUT', isComplete: false }));

    const plan = makePlan([
      makePlannedModule({ moduleId: 'm1' }),
      makePlannedModule({ moduleId: 'm2' }),
    ]);

    const report = await executeMutationPlan(
      plan,
      { ...baseConfig, failurePolicy: 'CONTINUE' },
      { runStryker, verifySourceIntegrity: vi.fn().mockResolvedValue('UNCERTAIN') }
    );

    expect(runStryker).toHaveBeenCalledTimes(1);
    expect(report.requiresManualInspection).toBe(true);
    expect(report.warnings.some((w) => /source restoration uncertain/i.test(w))).toBe(true);
  });

  it('14. calculates aggregate mutation score from total killed/valid rather than averaging percentages', () => {
    const agg = aggregateMutationResults('plan-1', [
      {
        planId: 'plan-1',
        moduleId: 'm1',
        modulePath: 'src/a.ts',
        executionStatus: 'COMPLETED',
        isComplete: true,
        mutationScore: 100,
        totalMutants: 1,
        killedMutants: 1,
        survivedMutants: 0,
        timedOutMutants: 0,
        noCoverageMutants: 0,
        errorCount: 0,
        durationMs: 10,
        survivors: [],
        reproductionMetadata: [],
        sourceIntegrity: 'VERIFIED',
        requiresManualInspection: false,
      },
      {
        planId: 'plan-1',
        moduleId: 'm2',
        modulePath: 'src/b.ts',
        executionStatus: 'COMPLETED',
        isComplete: true,
        mutationScore: 0,
        totalMutants: 9,
        killedMutants: 0,
        survivedMutants: 9,
        timedOutMutants: 0,
        noCoverageMutants: 0,
        errorCount: 0,
        durationMs: 10,
        survivors: [],
        reproductionMetadata: [],
        sourceIntegrity: 'VERIFIED',
        requiresManualInspection: false,
      },
    ]);

    // Weighted: 1 / 10 * 100 = 10%, NOT (100 + 0) / 2 = 50%
    expect(agg.overallMutationScore).toBe(10);
  });

  it('15. handles empty execution plan cleanly', async () => {
    const report = await executeMutationPlan(makePlan([]), baseConfig);
    expect(report.moduleResults).toEqual([]);
    expect(report.overallMutationScore).toBe(0);
    expect(report.warnings[0]).toMatch(/0 modules/i);
  });

  it('16. performs no execution when validation fails', async () => {
    const runStryker = vi.fn();
    const badPlan = makePlan([makePlannedModule({ estimatedBudgetMs: 0 })]);
    const report = await executeMutationPlan(badPlan, baseConfig, { runStryker });
    expect(runStryker).not.toHaveBeenCalled();
    expect(report.moduleResults).toEqual([]);
  });

  it('17. preserves reproducible mutant metadata for Test Writer and Verifier', async () => {
    const report = await executeMutationPlan(makePlan(), baseConfig, {
      runStryker: vi.fn().mockResolvedValue(makeStrykerResult()),
    });

    expect(report.moduleResults[0]?.reproductionMetadata).toEqual([
      {
        mutantId: 'm-1',
        file: 'src/discount.ts',
        line: 2,
        mutator: 'EqualityOperator',
        status: 'Survived',
      },
    ]);
  });

  it('18. marks sourceIntegrity as UNCERTAIN if integrity check throws', async () => {
    const modResult = await executeModuleMutation(
      'plan-1',
      makePlannedModule(),
      baseConfig,
      10_000,
      {
        runStryker: vi.fn().mockResolvedValue(makeStrykerResult({ status: 'FAILED', isComplete: false })),
        verifySourceIntegrity: vi.fn().mockRejectedValue(new Error('fs error')),
      }
    );

    expect(modResult.sourceIntegrity).toBe('UNCERTAIN');
    expect(modResult.requiresManualInspection).toBe(true);
  });

  it('19. fails closed to UNCERTAIN when no integrity checker is provided', async () => {
    const modResult = await executeModuleMutation(
      'plan-1',
      makePlannedModule(),
      baseConfig,
      10_000,
      { runStryker: vi.fn().mockResolvedValue(makeStrykerResult()) }
    );

    expect(modResult.sourceIntegrity).toBe('UNCERTAIN');
    expect(modResult.requiresManualInspection).toBe(true);
  });

  it('20. halts execution under CONTINUE policy when no integrity checker is provided', async () => {
    const runStryker = vi.fn().mockResolvedValue(makeStrykerResult());
    const plan = makePlan([
      makePlannedModule({ moduleId: 'm1' }),
      makePlannedModule({ moduleId: 'm2' }),
    ]);

    const report = await executeMutationPlan(
      plan,
      { ...baseConfig, failurePolicy: 'CONTINUE' },
      { runStryker }
    );

    expect(runStryker).toHaveBeenCalledTimes(1);
    expect(report.requiresManualInspection).toBe(true);
    expect(report.warnings.some((w) => /source restoration uncertain/i.test(w))).toBe(true);
  });

  it('21. halts execution when integrity checker returns COMPROMISED', async () => {
    const runStryker = vi.fn().mockResolvedValue(makeStrykerResult());
    const plan = makePlan([
      makePlannedModule({ moduleId: 'm1' }),
      makePlannedModule({ moduleId: 'm2' }),
    ]);

    const report = await executeMutationPlan(
      plan,
      { ...baseConfig, failurePolicy: 'CONTINUE' },
      { runStryker, verifySourceIntegrity: vi.fn().mockResolvedValue('COMPROMISED') }
    );

    expect(runStryker).toHaveBeenCalledTimes(1);
    expect(report.moduleResults[0]?.sourceIntegrity).toBe('COMPROMISED');
    expect(report.requiresManualInspection).toBe(true);
  });
});
