import { describe, expect, it, vi } from 'vitest';
import type { CandidateTest } from '../src/agents/test-writer.js';
import {
  aggregateVerificationResults,
  buildMutantPatchFromSurvivor,
  reconstructMutatedSource,
  redactSecrets,
  verifyCandidateTest,
  type SandboxIsolationCapabilities,
  type SandboxRunner,
  type VerificationInput,
} from '../src/agents/verifier.js';
import type { Survivor } from '../src/adapters/stryker.js';

const fullIsolation: SandboxIsolationCapabilities = {
  filesystemBounded: true,
  processRestricted: true,
  envSanitized: true,
  networkRestricted: true,
};

function makeCandidate(overrides: Partial<CandidateTest> = {}): CandidateTest {
  return {
    mutantId: 'm-1',
    moduleId: 'pricing',
    sourceFile: 'src/discount.ts',
    sourceLine: 2,
    testFilePath: 'test/discount.boundary.test.ts',
    code: 'it("allows price 0", () => { expect(calculateDiscount(0, 10)).toBe(0); });',
    rawStdout: '{}',
    isUntrustedCandidate: true,
    ...overrides,
  };
}

function makeRunner(overrides: Partial<SandboxRunner> = {}): SandboxRunner {
  let callCount = 0;
  return {
    createSandbox: vi.fn().mockResolvedValue({ sandboxId: 'sb-1', rootDir: '/tmp/sb-1' }),
    writeCandidateTest: vi.fn().mockResolvedValue(undefined),
    writeSourceFile: vi.fn().mockResolvedValue(undefined),
    runCandidateTest: vi.fn().mockImplementation(async () => {
      callCount += 1;
      if (callCount === 1) {
        return { passed: true, exitCode: 0, summary: 'Baseline passed', durationMs: 10 };
      }
      return { passed: false, exitCode: 1, summary: 'AssertionError: expected 0 to throw', durationMs: 10 };
    }),
    runRegressionSuite: vi.fn().mockResolvedValue({
      passed: true,
      exitCode: 0,
      summary: 'All 3 tests passed',
      durationMs: 20,
      scope: 'full',
    }),
    checkIntegrity: vi.fn().mockResolvedValue({
      productionModified: false,
      existingTestsOverwritten: false,
    }),
    cleanup: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function makeInput(overrides: Partial<VerificationInput> = {}): VerificationInput {
  return {
    candidateId: 'cand-1',
    candidate: makeCandidate(),
    originalSource: 'if (price < 0) throw new Error();',
    mutatedSource: 'if (price <= 0) throw new Error();',
    sandboxConfig: {
      isolation: fullIsolation,
      approvedTestRoot: 'test',
      timeoutMs: 5000,
    },
    ...overrides,
  };
}

describe('Verifier Agent', () => {
  it('1. accepts a valid candidate that passes baseline, kills mutant, and passes regression', async () => {
    const runner = makeRunner();
    const res = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    expect(res.status).toBe('ACCEPTED');
    expect(res.failureClassification).toBe('NONE');
    expect(res.baselineResult?.passed).toBe(true);
    expect(res.mutantResult?.passed).toBe(false);
    expect(res.regressionResult?.passed).toBe(true);
  });

  it('2. rejects candidate on original baseline failure', async () => {
    const runner = makeRunner({
      runCandidateTest: vi.fn().mockResolvedValue({
        passed: false,
        exitCode: 1,
        summary: 'Expected 10, received 20',
        durationMs: 10,
      }),
    });
    const res = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    expect(res.status).toBe('REJECTED');
    expect(res.failureClassification).toBe('REJECTED_BASELINE_FAILURE');
  });

  it('3. rejects candidate when mutant remains undetected (passes against mutant)', async () => {
    const runner = makeRunner({
      runCandidateTest: vi.fn().mockResolvedValue({
        passed: true,
        exitCode: 0,
        summary: 'Passed',
        durationMs: 10,
      }),
    });
    const res = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    expect(res.status).toBe('REJECTED');
    expect(res.failureClassification).toBe('REJECTED_MUTANT_UNDETECTED');
  });

  it('4. detects mutant when baseline passes and mutant fails with assertion error', async () => {
    const runner = makeRunner();
    const res = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    expect(res.status).toBe('ACCEPTED');
  });

  it('5. classifies compilation failure on mutant as NEEDS_YOU', async () => {
    const runner = makeRunner({
      runCandidateTest: vi
        .fn()
        .mockResolvedValueOnce({ passed: true, exitCode: 0, summary: 'ok', durationMs: 5 })
        .mockResolvedValueOnce({
          passed: false,
          exitCode: 2,
          compileError: true,
          summary: 'TS2304: Cannot find name',
          durationMs: 5,
        }),
    });
    const res = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    expect(res.status).toBe('NEEDS_YOU');
    expect(res.failureClassification).toBe('NEEDS_YOU_AMBIGUOUS_FAILURE');
  });

  it('6. classifies import failure on mutant as NEEDS_YOU', async () => {
    const runner = makeRunner({
      runCandidateTest: vi
        .fn()
        .mockResolvedValueOnce({ passed: true, exitCode: 0, summary: 'ok', durationMs: 5 })
        .mockResolvedValueOnce({
          passed: false,
          exitCode: 1,
          importError: true,
          summary: 'ERR_MODULE_NOT_FOUND',
          durationMs: 5,
        }),
    });
    const res = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    expect(res.status).toBe('NEEDS_YOU');
    expect(res.failureClassification).toBe('NEEDS_YOU_AMBIGUOUS_FAILURE');
  });

  it('7. classifies timeout on mutant as NEEDS_YOU', async () => {
    const runner = makeRunner({
      runCandidateTest: vi
        .fn()
        .mockResolvedValueOnce({ passed: true, exitCode: 0, summary: 'ok', durationMs: 5 })
        .mockResolvedValueOnce({
          passed: false,
          exitCode: null,
          timedOut: true,
          summary: 'Timed out',
          durationMs: 5000,
        }),
    });
    const res = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    expect(res.status).toBe('NEEDS_YOU');
  });

  it('8. classifies process crash on mutant as NEEDS_YOU', async () => {
    const runner = makeRunner({
      runCandidateTest: vi
        .fn()
        .mockResolvedValueOnce({ passed: true, exitCode: 0, summary: 'ok', durationMs: 5 })
        .mockResolvedValueOnce({
          passed: false,
          exitCode: 139,
          processCrash: true,
          summary: 'SIGSEGV',
          durationMs: 5,
        }),
    });
    const res = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    expect(res.status).toBe('NEEDS_YOU');
  });

  it('9. rejects candidate when regression suite fails', async () => {
    const runner = makeRunner({
      runRegressionSuite: vi.fn().mockResolvedValue({
        passed: false,
        exitCode: 1,
        summary: 'Existing test failed',
        durationMs: 15,
        scope: 'full',
      }),
    });
    const res = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    expect(res.status).toBe('REJECTED');
    expect(res.failureClassification).toBe('REJECTED_REGRESSION_FAILURE');
  });

  it('10. returns NEEDS_YOU when mutant cannot be reproduced', async () => {
    const res = await verifyCandidateTest(
      makeInput({ mutatedSource: undefined }),
      { sandboxRunner: makeRunner() }
    );
    expect(res.status).toBe('NEEDS_YOU');
    expect(res.failureClassification).toBe('NEEDS_YOU_MUTANT_NOT_REPRODUCIBLE');
  });

  it('11. rejects invalid candidate targeting production file', async () => {
    const res = await verifyCandidateTest(
      makeInput({
        candidate: makeCandidate({ testFilePath: 'src/discount.ts' }),
        sandboxConfig: { isolation: fullIsolation },
      }),
      { sandboxRunner: makeRunner() }
    );
    expect(res.status).toBe('REJECTED');
    expect(res.failureClassification).toBe('REJECTED_INVALID_CANDIDATE');
  });

  it('12. rejects path traversal in candidate test path', async () => {
    const res = await verifyCandidateTest(
      makeInput({
        candidate: makeCandidate({ testFilePath: '../outside.test.ts' }),
      }),
      { sandboxRunner: makeRunner() }
    );
    expect(res.status).toBe('REJECTED');
    expect(res.failureClassification).toBe('REJECTED_INVALID_CANDIDATE');
  });

  it('13. returns BLOCKED when sandbox runner is missing', async () => {
    const res = await verifyCandidateTest(makeInput());
    expect(res.status).toBe('BLOCKED');
    expect(res.failureClassification).toBe('BLOCKED_SANDBOX_UNAVAILABLE');
  });

  it('14. cleans up sandbox even when an error occurs', async () => {
    const cleanup = vi.fn().mockResolvedValue(undefined);
    const runner = makeRunner({
      runCandidateTest: vi.fn().mockRejectedValue(new Error('runner crashed')),
      cleanup,
    });
    const res = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    expect(res.status).toBe('BLOCKED');
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('15. blocks when production source integrity is violated', async () => {
    const runner = makeRunner({
      checkIntegrity: vi.fn().mockResolvedValue({
        productionModified: true,
        existingTestsOverwritten: false,
      }),
    });
    const res = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    expect(res.status).toBe('BLOCKED');
    expect(res.failureClassification).toBe('BLOCKED_INTEGRITY_VIOLATION');
  });

  it('16. prevents overwriting existing test files', async () => {
    const res = await verifyCandidateTest(
      makeInput({
        sandboxConfig: {
          isolation: fullIsolation,
          approvedTestRoot: 'test',
          existingTestFiles: ['test/discount.boundary.test.ts'],
        },
      }),
      { sandboxRunner: makeRunner() }
    );
    expect(res.status).toBe('REJECTED');
    expect(res.failureClassification).toBe('REJECTED_INVALID_CANDIDATE');
  });

  it('17. adds warning when regression verification is targeted instead of full', async () => {
    const runner = makeRunner({
      runRegressionSuite: vi.fn().mockResolvedValue({
        passed: true,
        exitCode: 0,
        summary: 'Targeted pass',
        durationMs: 10,
        scope: 'targeted',
      }),
    });
    const res = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    expect(res.status).toBe('ACCEPTED');
    expect(res.warnings.some((w) => /targeted/i.test(w))).toBe(true);
  });

  it('18. aggregates verification evidence counts accurately', async () => {
    const runner = makeRunner();
    const accepted = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    const blocked = await verifyCandidateTest(makeInput());
    const agg = aggregateVerificationResults([accepted, blocked]);

    expect(agg.total).toBe(2);
    expect(agg.accepted).toBe(1);
    expect(agg.blocked).toBe(1);
    expect(agg.rejected).toBe(0);
    expect(agg.needsYou).toBe(0);
  });

  it('19. returns BLOCKED when sandbox isolation capabilities are incomplete', async () => {
    const res = await verifyCandidateTest(
      makeInput({
        sandboxConfig: {
          isolation: { ...fullIsolation, networkRestricted: false },
          approvedTestRoot: 'test',
        },
      }),
      { sandboxRunner: makeRunner() }
    );
    expect(res.status).toBe('BLOCKED');
    expect(res.failureClassification).toBe('BLOCKED_SANDBOX_UNAVAILABLE');
  });

  it('20. returns NEEDS_YOU when mutatedSource equals originalSource', async () => {
    const res = await verifyCandidateTest(
      makeInput({ mutatedSource: 'if (price < 0) throw new Error();' }),
      { sandboxRunner: makeRunner() }
    );
    expect(res.status).toBe('NEEDS_YOU');
    expect(res.failureClassification).toBe('NEEDS_YOU_MUTANT_NOT_REPRODUCIBLE');
  });

  it('21. rejects candidate/mutant ID mismatch before execution', async () => {
    const runner = makeRunner();
    const res = await verifyCandidateTest(
      makeInput({ expectedMutant: { mutantId: 'm-999', file: 'src/discount.ts', line: 2 } }),
      { sandboxRunner: runner }
    );
    expect(res.status).toBe('REJECTED');
    expect(res.failureClassification).toBe('REJECTED_INVALID_CANDIDATE');
    expect(runner.createSandbox).not.toHaveBeenCalled();
  });

  it('22. rejects candidate file and line mismatch before execution', async () => {
    const runner = makeRunner();
    const fileMismatch = await verifyCandidateTest(
      makeInput({ expectedMutant: { mutantId: 'm-1', file: 'src/other.ts', line: 2 } }),
      { sandboxRunner: runner }
    );
    const lineMismatch = await verifyCandidateTest(
      makeInput({ expectedMutant: { mutantId: 'm-1', file: 'src/discount.ts', line: 99 } }),
      { sandboxRunner: runner }
    );
    expect(fileMismatch.failureClassification).toBe('REJECTED_INVALID_CANDIDATE');
    expect(lineMismatch.failureClassification).toBe('REJECTED_INVALID_CANDIDATE');
    expect(runner.createSandbox).not.toHaveBeenCalled();
  });

  it('23. redacts secrets from outcome summaries and error messages', async () => {
    const fakeSecret = 'my-explicit-secret-value';
    const runner = makeRunner({
      runCandidateTest: vi.fn().mockResolvedValue({
        passed: false,
        exitCode: 1,
        summary: `Failed with Bearer squ_abc1234567 and ${fakeSecret}`,
        durationMs: 10,
      }),
    });

    const res = await verifyCandidateTest(makeInput(), {
      sandboxRunner: runner,
      sensitiveValues: [fakeSecret],
    });

    expect(res.baselineResult?.summary).not.toContain('squ_abc1234567');
    expect(res.baselineResult?.summary).not.toContain(fakeSecret);
    expect(res.errorMessage).not.toContain(fakeSecret);
    expect(redactSecrets('Authorization: Bearer tok_12345678')).toContain('[REDACTED]');
  });

  it('24. distinguishes existing project baseline failure from candidate failure', async () => {
    const runner = makeRunner({
      runProjectBaseline: vi.fn().mockResolvedValue({
        passed: false,
        exitCode: 1,
        summary: 'Pre-existing broken test',
        durationMs: 10,
      }),
    });

    const res = await verifyCandidateTest(makeInput(), { sandboxRunner: runner });
    expect(res.status).toBe('NEEDS_YOU');
    expect(res.failureClassification).toBe('NEEDS_YOU_PROJECT_BASELINE_FAILURE');
    expect(res.existingProjectBaseline?.passed).toBe(false);
    expect(res.baselineResult).toBeNull();
  });

  it('25. reconstructs exact mutated source from mutantPatch and rejects out-of-bounds patches', async () => {
    const reconstructed = reconstructMutatedSource('if (price < 0) throw new Error();', {
      startLine: 1,
      startColumn: 11,
      endLine: 1,
      endColumn: 12,
      replacement: '<=',
    });
    expect(reconstructed).toBe('if (price <= 0) throw new Error();');

    const badPatch = reconstructMutatedSource('short', {
      startLine: 5,
      startColumn: 1,
      endLine: 5,
      endColumn: 2,
      replacement: 'x',
    });
    expect(badPatch).toBeNull();

    const res = await verifyCandidateTest(
      makeInput({
        mutatedSource: undefined,
        mutantPatch: { startLine: 5, startColumn: 1, endLine: 5, endColumn: 2, replacement: 'x' },
      }),
      { sandboxRunner: makeRunner() }
    );
    expect(res.status).toBe('NEEDS_YOU');
    expect(res.failureClassification).toBe('NEEDS_YOU_MUTANT_NOT_REPRODUCIBLE');
  });

  it('26. performs exact Stryker-to-Verifier handoff using fixtures/pricing discount.ts', async () => {
    const originalSource = [
      'export function calculateDiscount(price: number, percentage: number): number {',
      '  if (price < 0 || percentage < 0) {',
      "    throw new Error('Price and percentage must be non-negative');",
      '  }',
      '  if (percentage > 100) {',
      '    return 0;',
      '  }',
      '  return price - (price * percentage) / 100;',
      '}',
    ].join('\n');

    const survivor: Survivor = {
      id: 'pricing-m1',
      file: 'src/discount.ts',
      line: 2,
      mutator: 'EqualityOperator',
      status: 'Survived',
      replacement: '<=',
      location: {
        start: { line: 2, column: 13 },
        end: { line: 2, column: 14 },
      },
    };

    const patch = buildMutantPatchFromSurvivor(survivor);
    expect(patch).not.toBeNull();

    const reconstructed = reconstructMutatedSource(originalSource, patch!);
    expect(reconstructed).toContain('if (price <= 0 || percentage < 0)');

    const runner = makeRunner({
      runProjectBaseline: vi.fn().mockResolvedValue({
        passed: true,
        exitCode: 0,
        summary: '3 existing tests passed',
        durationMs: 10,
      }),
    });

    const res = await verifyCandidateTest(
      makeInput({
        candidate: makeCandidate({ mutantId: 'pricing-m1', sourceFile: 'src/discount.ts', sourceLine: 2 }),
        expectedMutant: { mutantId: 'pricing-m1', file: 'src/discount.ts', line: 2 },
        originalSource,
        mutatedSource: undefined,
        mutantPatch: patch!,
      }),
      { sandboxRunner: runner }
    );

    expect(res.status).toBe('ACCEPTED');
    expect(res.existingProjectBaseline?.passed).toBe(true);
    expect(res.baselineResult?.passed).toBe(true);
    expect(res.mutantResult?.passed).toBe(false);
    expect(res.regressionResult?.passed).toBe(true);
  });
});
