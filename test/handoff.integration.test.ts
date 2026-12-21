import { describe, expect, it, vi } from 'vitest';
import type { MutationResult } from '../src/adapters/stryker.js';
import type { TestGenerationResult } from '../src/adapters/tirion.js';
import type { SandboxIsolationCapabilities, SandboxRunner } from '../src/agents/verifier.js';
import { runMutationToVerificationHandoff } from '../src/orchestrator/handoff.js';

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

function makeMutationResult(survivors: MutationResult['survivors']): MutationResult {
  return {
    status: 'COMPLETED',
    isComplete: true,
    durationMs: 500,
    total: survivors.length,
    killed: 0,
    survived: survivors.length,
    timeout: 0,
    noCoverage: 0,
    errors: 0,
    mutationScore: 0,
    survivors,
  };
}

function makeTirionSuccess(code: string, testFilePath = 'test/discount.boundary.test.ts'): TestGenerationResult {
  return {
    status: 'COMPLETED',
    durationMs: 50,
    exitCode: 0,
    generatedTests: { testFilePath, code, explanation: 'Kills boundary mutant' },
    stdout: JSON.stringify({ testFilePath, code }),
    stderr: '',
    isValid: true,
    validationErrors: [],
  };
}

function makeSandboxRunner(overrides: Partial<SandboxRunner> = {}): SandboxRunner {
  let runCount = 0;
  return {
    getIsolationCapabilities: vi.fn().mockResolvedValue(fullIsolation),
    createSandbox: vi.fn().mockResolvedValue({ sandboxId: 'sb-h1', rootDir: '/tmp/sb-h1' }),
    writeCandidateTest: vi.fn().mockResolvedValue(undefined),
    writeSourceFile: vi.fn().mockResolvedValue(undefined),
    runProjectBaseline: vi.fn().mockResolvedValue({ passed: true, exitCode: 0, summary: 'ok', durationMs: 5 }),
    runCandidateTest: vi.fn().mockImplementation(async () => {
      runCount += 1;
      return runCount === 1
        ? { passed: true, exitCode: 0, summary: 'baseline pass', durationMs: 5 }
        : { passed: false, exitCode: 1, summary: 'AssertionError: expected 0 to throw', durationMs: 5 };
    }),
    runRegressionSuite: vi.fn().mockResolvedValue({
      passed: true,
      exitCode: 0,
      summary: 'all tests pass',
      durationMs: 10,
      scope: 'full',
    }),
    checkIntegrity: vi.fn().mockResolvedValue({ productionModified: false, existingTestsOverwritten: false }),
    cleanup: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const baseSurvivor = {
  id: 'm-discount-1',
  file: 'src/discount.ts',
  line: 2,
  mutator: 'EqualityOperator',
  status: 'Survived',
  replacement: '<=',
  location: { start: { line: 2, column: 13 }, end: { line: 2, column: 14 } },
};

describe('Mutation-to-Verification Handoff Pipeline', () => {
  it('1. accepts a valid candidate that kills the exact reconstructed mutant', async () => {
    const runner = makeSandboxRunner();
    const generateTestsFn = vi.fn().mockResolvedValue(
      makeTirionSuccess('it("allows price 0", () => { expect(calculateDiscount(0, 10)).toBe(0); });')
    );

    const res = await runMutationToVerificationHandoff(
      {
        moduleId: 'pricing',
        mutationResult: makeMutationResult([baseSurvivor]),
        originalSources: { 'src/discount.ts': originalDiscount },
        testWriterConfig: { tirion: { workspaceDir: '/repo', approvedTestRoot: 'test' } },
        sandboxConfig: { approvedTestRoot: 'test' },
      },
      { sandboxRunner: runner, generateTestsFn }
    );

    expect(res.accepted).toBe(1);
    expect(res.results[0]?.status).toBe('ACCEPTED');
    expect(res.results[0]?.baselinePassed).toBe(true);
    expect(res.results[0]?.mutantKilled).toBe(true);
    expect(res.results[0]?.regressionPassed).toBe(true);
    expect(runner.writeSourceFile).toHaveBeenCalledWith(
      expect.anything(),
      'src/discount.ts',
      expect.stringContaining('if (price <= 0 || percentage < 0)')
    );
  });

  it('2. rejects an ineffective candidate that passes against the mutant', async () => {
    const runner = makeSandboxRunner({
      runCandidateTest: vi.fn().mockResolvedValue({ passed: true, exitCode: 0, summary: 'pass', durationMs: 5 }),
    });
    const generateTestsFn = vi.fn().mockResolvedValue(makeTirionSuccess('it("weak", () => {});'));

    const res = await runMutationToVerificationHandoff(
      {
        moduleId: 'pricing',
        mutationResult: makeMutationResult([baseSurvivor]),
        originalSources: { 'src/discount.ts': originalDiscount },
        testWriterConfig: { tirion: { workspaceDir: '/repo', approvedTestRoot: 'test' } },
        sandboxConfig: { approvedTestRoot: 'test' },
      },
      { sandboxRunner: runner, generateTestsFn }
    );

    expect(res.rejected).toBe(1);
    expect(res.results[0]?.status).toBe('REJECTED');
  });

  it('3. marks survivor UNVERIFIABLE when exact replacement/location is missing', async () => {
    const res = await runMutationToVerificationHandoff({
      moduleId: 'pricing',
      mutationResult: makeMutationResult([
        { id: 'm-no-patch', file: 'src/discount.ts', line: 2, mutator: 'EqualityOperator', status: 'Survived' },
      ]),
      originalSources: { 'src/discount.ts': originalDiscount },
      testWriterConfig: { tirion: { workspaceDir: '/repo', approvedTestRoot: 'test' } },
      sandboxConfig: { approvedTestRoot: 'test' },
    });

    expect(res.unverifiable).toBe(1);
    expect(res.results[0]?.status).toBe('UNVERIFIABLE');
  });

  it('4. returns BLOCKED when sandbox isolation is unavailable', async () => {
    const runner = makeSandboxRunner({
      getIsolationCapabilities: vi.fn().mockResolvedValue({
        filesystemBounded: false,
        processRestricted: false,
        envSanitized: false,
        networkRestricted: false,
      }),
    });
    const generateTestsFn = vi.fn().mockResolvedValue(makeTirionSuccess('it("kills", () => {});'));

    const res = await runMutationToVerificationHandoff(
      {
        moduleId: 'pricing',
        mutationResult: makeMutationResult([baseSurvivor]),
        originalSources: { 'src/discount.ts': originalDiscount },
        testWriterConfig: { tirion: { workspaceDir: '/repo', approvedTestRoot: 'test' } },
        sandboxConfig: { approvedTestRoot: 'test' },
      },
      { sandboxRunner: runner, generateTestsFn }
    );

    expect(res.blocked).toBe(1);
    expect(res.results[0]?.status).toBe('BLOCKED');
  });
});
