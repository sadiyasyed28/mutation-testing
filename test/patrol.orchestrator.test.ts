import { describe, expect, it, vi } from 'vitest';
import type { MutationResult, Survivor } from '../src/adapters/stryker.js';
import type { TestGenerationResult } from '../src/adapters/tirion.js';
import type { SandboxIsolationCapabilities, SandboxRunner } from '../src/agents/verifier.js';
import { runNightPatrol, type PatrolRequest } from '../src/orchestrator/patrol.js';

const originalDiscount = [
  'export function calculateDiscount(price: number, percentage: number): number {',
  '  if (price < 0 || percentage < 0) {',
  "    throw new Error('Price and percentage must be non-negative');",
  '  }',
  '  return price - (price * percentage) / 100;',
  '}',
].join('\n');

const fullIsolation: SandboxIsolationCapabilities = {
  filesystemBounded: true,
  processRestricted: true,
  envSanitized: true,
  networkRestricted: true,
};

const survivor1: Survivor = {
  id: 'm1',
  file: 'src/discount.ts',
  line: 2,
  mutator: 'EqualityOperator',
  status: 'Survived',
  replacement: '<=',
  location: { start: { line: 2, column: 13 }, end: { line: 2, column: 14 } },
};

const survivor2: Survivor = {
  id: 'm2',
  file: 'src/discount.ts',
  line: 2,
  mutator: 'EqualityOperator',
  status: 'Survived',
};

function makeMutationResult(survivors: Survivor[], overrides: Partial<MutationResult> = {}): MutationResult {
  return {
    status: 'COMPLETED',
    isComplete: true,
    durationMs: 100,
    total: 20,
    killed: 15,
    survived: survivors.length,
    timeout: 0,
    noCoverage: 0,
    errors: 0,
    mutationScore: 75,
    survivors,
    ...overrides,
  };
}

function makeTirionOk(code = 'it("kills", () => { expect(1).toBe(1); });'): TestGenerationResult {
  return {
    status: 'COMPLETED',
    durationMs: 25,
    exitCode: 0,
    generatedTests: { testFilePath: 'test/discount.boundary.test.ts', code },
    stdout: JSON.stringify({ final_text: code }),
    stderr: '',
    isValid: true,
    validationErrors: [],
  };
}

function makeSandbox(overrides: Partial<SandboxRunner> = {}): SandboxRunner {
  let n = 0;
  return {
    getIsolationCapabilities: vi.fn().mockResolvedValue(fullIsolation),
    createSandbox: vi.fn().mockResolvedValue({ sandboxId: 'sb-p1', rootDir: '/tmp/sb-p1' }),
    writeCandidateTest: vi.fn().mockResolvedValue(undefined),
    writeSourceFile: vi.fn().mockResolvedValue(undefined),
    runProjectBaseline: vi.fn().mockResolvedValue({ passed: true, exitCode: 0, summary: 'ok', durationMs: 5 }),
    runCandidateTest: vi.fn().mockImplementation(async () => {
      n += 1;
      return n % 2 === 1
        ? { passed: true, exitCode: 0, summary: 'baseline ok', durationMs: 5 }
        : { passed: false, exitCode: 1, summary: 'AssertionError', durationMs: 5 };
    }),
    runRegressionSuite: vi.fn().mockResolvedValue({
      passed: true,
      exitCode: 0,
      summary: 'all pass',
      durationMs: 5,
      scope: 'full',
    }),
    checkIntegrity: vi.fn().mockResolvedValue({ productionModified: false, existingTestsOverwritten: false }),
    cleanup: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function makeRequest(overrides: Partial<PatrolRequest> = {}): PatrolRequest {
  return {
    runId: 'patrol-1',
    repository: { name: 'mutation-testing', branch: 'feature/core-engine' },
    moduleId: 'pricing',
    modulePath: '/repo/fixtures/pricing',
    modules: [{ id: 'pricing', sourcePath: 'src/discount.ts', testPaths: ['test/discount.test.ts'] }],
    originalSources: { 'src/discount.ts': originalDiscount },
    strykerTimeBudgetMs: 30_000,
    plannerConfig: { totalMutationBudgetMs: 60_000, maxModules: 3, minModuleBudgetMs: 5_000 },
    testWriterConfig: { tirion: { workspaceDir: '/repo', approvedTestRoot: 'test' } },
    sandboxConfig: { approvedTestRoot: 'test' },
    ...overrides,
  };
}

describe('Night Patrol Orchestrator', () => {
  it('1. runs complete workflow and returns COMPLETED when candidate is accepted', async () => {
    const report = await runNightPatrol(makeRequest(), {
      runStryker: vi.fn().mockResolvedValue(makeMutationResult([survivor1])),
      generateTestsFn: vi.fn().mockResolvedValue(makeTirionOk()),
      sandboxRunner: makeSandbox(),
    });

    expect(report.status).toBe('COMPLETED');
    expect(report.summary.accepted).toBe(1);
    expect(report.executionPlan.validation.isValid).toBe(true);
    expect(report.errors).toEqual([]);
  });

  it('2. marks PARTIAL and records error when Tirion generation fails', async () => {
    const report = await runNightPatrol(makeRequest(), {
      runStryker: vi.fn().mockResolvedValue(makeMutationResult([survivor1])),
      generateTestsFn: vi.fn().mockResolvedValue({
        status: 'FAILED',
        durationMs: 10,
        exitCode: 1,
        generatedTests: null,
        stdout: '',
        stderr: 'rate limit',
        isValid: false,
        validationErrors: ['CLI failed'],
        errorMessage: 'CLI failed',
      }),
      sandboxRunner: makeSandbox(),
    });

    expect(report.status).toBe('PARTIAL');
    expect(report.summary.failed).toBe(1);
    expect(report.summary.accepted).toBe(0);
    expect(report.errors.length).toBeGreaterThan(0);
  });

  it('3. handles blocked sandbox without reporting acceptance', async () => {
    const report = await runNightPatrol(makeRequest(), {
      runStryker: vi.fn().mockResolvedValue(makeMutationResult([survivor1])),
      generateTestsFn: vi.fn().mockResolvedValue(makeTirionOk()),
      sandboxRunner: makeSandbox({
        getIsolationCapabilities: vi.fn().mockResolvedValue({
          filesystemBounded: false,
          processRestricted: false,
          envSanitized: false,
          networkRestricted: false,
        }),
      }),
    });

    expect(report.status).toBe('BLOCKED');
    expect(report.summary.blocked).toBe(1);
    expect(report.summary.accepted).toBe(0);
  });

  it('4. aggregates mixed outcomes (accepted + unverifiable) accurately', async () => {
    const report = await runNightPatrol(makeRequest(), {
      runStryker: vi.fn().mockResolvedValue(makeMutationResult([survivor1, survivor2])),
      generateTestsFn: vi.fn().mockResolvedValue(makeTirionOk()),
      sandboxRunner: makeSandbox(),
    });

    expect(report.status).toBe('PARTIAL');
    expect(report.summary.totalSurvivors).toBe(2);
    expect(report.summary.verifiableSurvivors).toBe(1);
    expect(report.summary.accepted).toBe(1);
    expect(report.summary.unverifiable).toBe(1);
  });

  it('5. reports FAILED when Stryker execution fails', async () => {
    const report = await runNightPatrol(makeRequest(), {
      runStryker: vi.fn().mockResolvedValue(
        makeMutationResult([], { status: 'FAILED', isComplete: false, errors: 1, errorMessage: 'Stryker crashed' })
      ),
      sandboxRunner: makeSandbox(),
    });

    expect(report.status).toBe('FAILED');
    expect(report.errors[0]).toMatch(/Stryker crashed/);
  });

  it('6. returns FAILED without running Stryker when repository preparation fails', async () => {
    const runStryker = vi.fn();
    const report = await runNightPatrol(makeRequest(), {
      runStryker,
      prepareRepository: vi.fn().mockResolvedValue({
        status: 'FAILED',
        generatedConfig: false,
        inspection: {
          packageManager: 'unknown',
          hasLockfile: false,
          hasTestScript: false,
          testRunner: 'command',
          existingStrykerConfig: null,
        },
        durationMs: 10,
        errorMessage: 'Missing package-lock.json',
      }),
      sandboxRunner: makeSandbox(),
    });

    expect(report.status).toBe('FAILED');
    expect(report.errors[0]).toMatch(/Missing package-lock\.json/);
    expect(runStryker).not.toHaveBeenCalled();
  });

  it('7. forwards generated strykerConfigPath to runStryker', async () => {
    const runStryker = vi.fn().mockResolvedValue(makeMutationResult([survivor1]));
    const report = await runNightPatrol(makeRequest(), {
      runStryker,
      prepareRepository: vi.fn().mockResolvedValue({
        status: 'READY',
        strykerConfigPath: '/repo/stryker.patrol.config.json',
        generatedConfig: true,
        inspection: {
          packageManager: 'npm',
          hasLockfile: true,
          hasTestScript: true,
          testRunner: 'vitest',
          existingStrykerConfig: null,
        },
        durationMs: 10,
      }),
      generateTestsFn: vi.fn().mockResolvedValue(makeTirionOk()),
      sandboxRunner: makeSandbox(),
    });

    expect(report.status).toBe('COMPLETED');
    expect(runStryker).toHaveBeenCalledWith(
      '/repo/fixtures/pricing',
      30_000,
      expect.objectContaining({ configFile: '/repo/stryker.patrol.config.json' })
    );
  });

  it('8. skips handoff and downstream stages when AbortSignal is aborted', async () => {
    const controller = new AbortController();
    const generateTestsFn = vi.fn();
    const runStryker = vi.fn().mockImplementation(async () => {
      controller.abort();
      return makeMutationResult([survivor1]);
    });

    const report = await runNightPatrol(makeRequest(), {
      runStryker,
      generateTestsFn,
      sandboxRunner: makeSandbox(),
      signal: controller.signal,
    });

    expect(runStryker).toHaveBeenCalledTimes(1);
    expect(generateTestsFn).not.toHaveBeenCalled();
    expect(report.handoff.results).toEqual([]);
  });
});
