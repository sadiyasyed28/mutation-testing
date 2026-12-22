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

  it('5. derives a deterministic path under approvedTestRoot when Tirion omits testFilePath', async () => {
    const runner = makeSandboxRunner();
    const generateTestsFn = vi.fn().mockResolvedValue({
      status: 'COMPLETED',
      durationMs: 40,
      exitCode: 0,
      generatedTests: {
        code: 'it("allows price 0", () => { expect(calculateDiscount(0, 10)).toBe(0); });',
        explanation: 'Kills boundary mutant',
      },
      stdout: JSON.stringify({ final_text: 'it("allows price 0", () => {});' }),
      stderr: '',
      isValid: true,
      validationErrors: [],
    } satisfies TestGenerationResult);

    const res = await runMutationToVerificationHandoff(
      {
        moduleId: 'pricing',
        mutationResult: makeMutationResult([baseSurvivor]),
        originalSources: { 'src/discount.ts': originalDiscount },
        testWriterConfig: { tirion: { workspaceDir: '/repo', approvedTestRoot: 'fixtures/pricing/test' } },
        sandboxConfig: { approvedTestRoot: 'fixtures/pricing/test' },
      },
      { sandboxRunner: runner, generateTestsFn }
    );

    expect(res.accepted).toBe(1);
    expect(runner.writeCandidateTest).toHaveBeenCalledWith(
      expect.anything(),
      'fixtures/pricing/test/night-patrol-m-discount-1.test.ts',
      expect.stringContaining('calculateDiscount(0, 10)')
    );
    expect(res.results[0]?.evidence?.candidateTestPath).toBe(
      'fixtures/pricing/test/night-patrol-m-discount-1.test.ts'
    );
  });

  it('6. preserves valid candidate testFilePath when Tirion supplies one', async () => {
    const runner = makeSandboxRunner();
    const generateTestsFn = vi.fn().mockResolvedValue(
      makeTirionSuccess('it("allows price 0", () => {});', 'test/custom-boundary.test.ts')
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
    expect(runner.writeCandidateTest).toHaveBeenCalledWith(
      expect.anything(),
      'test/custom-boundary.test.ts',
      expect.any(String)
    );
  });

  it('7. rejects path traversal in candidate testFilePath before writing to sandbox', async () => {
    const runner = makeSandboxRunner();
    const generateTestsFn = vi.fn().mockResolvedValue(
      makeTirionSuccess('it("bad", () => {});', '../outside/evil.test.ts')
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

    expect(res.failed).toBe(1);
    expect(res.accepted).toBe(0);
    expect(runner.writeCandidateTest).not.toHaveBeenCalled();
  });

  it('8. skips already-accepted mutant IDs and processes remaining survivors independently', async () => {
    const runner = makeSandboxRunner();
    const sAccepted = { ...baseSurvivor, id: '5' };
    const sFail = { ...baseSurvivor, id: '6' };
    const sOk = { ...baseSurvivor, id: '7' };

    const generateTestsFn = vi
      .fn()
      .mockResolvedValueOnce({
        status: 'FAILED',
        durationMs: 10,
        exitCode: 1,
        generatedTests: null,
        stdout: '',
        stderr: 'provider error',
        isValid: false,
        validationErrors: ['failed'],
        errorMessage: 'provider error',
      } satisfies TestGenerationResult)
      .mockResolvedValueOnce(
        makeTirionSuccess('it("kills 7", () => { expect(calculateDiscount(0, 10)).toBe(0); });', 'test/m7.test.ts')
      );

    const res = await runMutationToVerificationHandoff(
      {
        moduleId: 'pricing',
        mutationResult: makeMutationResult([sAccepted, sFail, sOk]),
        originalSources: { 'src/discount.ts': originalDiscount },
        testWriterConfig: {
          maxRetries: 0,
          tirion: { workspaceDir: '/repo', approvedTestRoot: 'test' },
        },
        sandboxConfig: { approvedTestRoot: 'test' },
        skipMutantIds: ['5'],
      },
      { sandboxRunner: runner, generateTestsFn }
    );

    expect(generateTestsFn).toHaveBeenCalledTimes(2);
    expect(generateTestsFn.mock.calls.map((c) => c[0]?.mutantId)).toEqual(['6', '7']);
    expect(res.verifiableSurvivors).toBe(2);
    expect(res.failed).toBe(1);
    expect(res.accepted).toBe(1);
    expect(res.results.find((r) => r.mutantId === '5')).toBeUndefined();
    expect(res.results.find((r) => r.mutantId === '6')?.status).toBe('FAILED');
    expect(res.results.find((r) => r.mutantId === '7')?.status).toBe('ACCEPTED');
  });
});
