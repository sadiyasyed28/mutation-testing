import { describe, expect, it, vi } from 'vitest';
import type { MutationResult } from '../src/adapters/stryker.js';
import type { TestGenerationResult, TirionConfig } from '../src/adapters/tirion.js';
import {
  buildGenerationRequest,
  createTestGenerationTasks,
  generateCandidateTests,
  validateCandidateCollection,
  type CandidateTest,
  type TestWriterInput,
} from '../src/agents/test-writer.js';

const tirionConfig: TirionConfig = {
  workspaceDir: '/repo',
  timeoutMs: 5000,
  outputFormat: 'result-json',
  approvedTestRoot: 'test',
};

function makeMutationResult(survivors: MutationResult['survivors'] = []): MutationResult {
  return {
    status: 'COMPLETED',
    isComplete: true,
    durationMs: 100,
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

function makeTirionSuccess(code: string, testFilePath = 'test/generated.test.ts'): TestGenerationResult {
  return {
    status: 'COMPLETED',
    durationMs: 50,
    exitCode: 0,
    generatedTests: {
      testFilePath,
      code,
      explanation: 'Kills mutant',
    },
    stdout: JSON.stringify({ testFilePath, code }),
    stderr: '',
    isValid: true,
    validationErrors: [],
  };
}

describe('Test Writer Agent', () => {
  it('1. generates candidate test for a single surviving mutant', async () => {
    const input: TestWriterInput = {
      moduleId: 'pricing',
      mutationResult: makeMutationResult([
        { id: 'm1', file: 'src/discount.ts', line: 2, mutator: 'EqualityOperator', status: 'Survived' },
      ]),
      sourceContexts: {
        m1: { originalSource: 'if (price < 0) throw new Error();' },
      },
      config: { tirion: tirionConfig },
    };

    const result = await generateCandidateTests(input, {
      generate: vi.fn().mockResolvedValue(makeTirionSuccess('it("kills m1", () => {});')),
    });

    expect(result.eligibleMutants).toBe(1);
    expect(result.successfulGenerations).toBe(1);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.isUntrustedCandidate).toBe(true);
  });

  it('2. generates candidate tests for multiple surviving mutants', async () => {
    const input: TestWriterInput = {
      moduleId: 'pricing',
      mutationResult: makeMutationResult([
        { id: 'm1', file: 'src/a.ts', line: 2, mutator: 'EqualityOperator', status: 'Survived' },
        { id: 'm2', file: 'src/a.ts', line: 5, mutator: 'ArithmeticOperator', status: 'Survived' },
      ]),
      sourceContexts: {
        m1: { originalSource: 'if (a < 0) return 0;' },
        m2: { originalSource: 'return a + b;' },
      },
      config: { tirion: tirionConfig },
    };

    const generate = vi
      .fn()
      .mockResolvedValueOnce(makeTirionSuccess('it("kills m1", () => {});', 'test/a1.test.ts'))
      .mockResolvedValueOnce(makeTirionSuccess('it("kills m2", () => {});', 'test/a2.test.ts'));

    const result = await generateCandidateTests(input, { generate });
    expect(result.successfulGenerations).toBe(2);
    expect(result.candidates).toHaveLength(2);
  });

  it('3. excludes killed mutants', () => {
    const { tasks, skipped } = createTestGenerationTasks({
      moduleId: 'pricing',
      mutationResult: makeMutationResult([
        { id: 'm1', file: 'src/a.ts', line: 2, mutator: 'EqualityOperator', status: 'Killed' },
      ]),
      sourceContexts: { m1: { originalSource: 'return 1;' } },
      config: { tirion: tirionConfig },
    });

    expect(tasks).toHaveLength(0);
    expect(skipped[0]?.reason).toMatch(/Killed/);
  });

  it('4. excludes timeout mutants', () => {
    const { tasks, skipped } = createTestGenerationTasks({
      moduleId: 'pricing',
      mutationResult: makeMutationResult([
        { id: 'm1', file: 'src/a.ts', line: 2, mutator: 'EqualityOperator', status: 'Timeout' },
      ]),
      sourceContexts: { m1: { originalSource: 'return 1;' } },
      config: { tirion: tirionConfig },
    });

    expect(tasks).toHaveLength(0);
    expect(skipped[0]?.reason).toMatch(/Timeout/);
  });

  it('5. excludes no-coverage mutants', () => {
    const { tasks, skipped } = createTestGenerationTasks({
      moduleId: 'pricing',
      mutationResult: makeMutationResult([
        { id: 'm1', file: 'src/a.ts', line: 2, mutator: 'EqualityOperator', status: 'NoCoverage' },
      ]),
      sourceContexts: { m1: { originalSource: 'return 1;' } },
      config: { tirion: tirionConfig },
    });

    expect(tasks).toHaveLength(0);
    expect(skipped[0]?.reason).toMatch(/NoCoverage/);
  });

  it('6. skips mutants with insufficient source context', () => {
    const { tasks, skipped } = createTestGenerationTasks({
      moduleId: 'pricing',
      mutationResult: makeMutationResult([
        { id: 'm1', file: 'src/a.ts', line: 2, mutator: 'EqualityOperator', status: 'Survived' },
      ]),
      sourceContexts: {},
      config: { tirion: tirionConfig },
    });

    expect(tasks).toHaveLength(0);
    expect(skipped[0]?.reason).toMatch(/insufficient original source context/i);
  });

  it('7. records successful Tirion generation metadata', async () => {
    const result = await generateCandidateTests(
      {
        moduleId: 'pricing',
        mutationResult: makeMutationResult([
          { id: 'm1', file: 'src/a.ts', line: 2, mutator: 'EqualityOperator', status: 'Survived' },
        ]),
        sourceContexts: { m1: { originalSource: 'return a < b;' } },
        config: { tirion: tirionConfig },
      },
      { generate: vi.fn().mockResolvedValue(makeTirionSuccess('it("ok", () => {});')) }
    );

    expect(result.perMutantStatus[0]?.status).toBe('SUCCEEDED');
    expect(result.candidates[0]?.rawStdout).toContain('ok');
  });

  it('8. handles failed Tirion generation without retrying non-transient errors', async () => {
    const generate = vi.fn().mockResolvedValue({
      status: 'FAILED',
      durationMs: 20,
      exitCode: 1,
      generatedTests: null,
      stdout: '',
      stderr: 'bad prompt',
      isValid: false,
      validationErrors: ['Invalid output'],
      errorMessage: 'Invalid output',
    } satisfies TestGenerationResult);

    const result = await generateCandidateTests(
      {
        moduleId: 'pricing',
        mutationResult: makeMutationResult([
          { id: 'm1', file: 'src/a.ts', line: 2, mutator: 'EqualityOperator', status: 'Survived' },
        ]),
        sourceContexts: { m1: { originalSource: 'return a < b;' } },
        config: { tirion: tirionConfig, maxRetries: 2 },
      },
      { generate }
    );

    expect(generate).toHaveBeenCalledTimes(1);
    expect(result.failedGenerations).toBe(1);
    expect(result.perMutantStatus[0]?.status).toBe('FAILED');
  });

  it('9. retries transient timeout failures', async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce({
        status: 'TIMED_OUT',
        durationMs: 5000,
        exitCode: null,
        generatedTests: null,
        stdout: '',
        stderr: '',
        isValid: false,
        validationErrors: ['Timed out'],
        errorMessage: 'Timed out',
      } satisfies TestGenerationResult)
      .mockResolvedValueOnce(makeTirionSuccess('it("recovered", () => {});'));

    const result = await generateCandidateTests(
      {
        moduleId: 'pricing',
        mutationResult: makeMutationResult([
          { id: 'm1', file: 'src/a.ts', line: 2, mutator: 'EqualityOperator', status: 'Survived' },
        ]),
        sourceContexts: { m1: { originalSource: 'return a < b;' } },
        config: { tirion: tirionConfig, maxRetries: 1 },
      },
      { generate }
    );

    expect(generate).toHaveBeenCalledTimes(2);
    expect(result.successfulGenerations).toBe(1);
    expect(result.generationAttempts).toBe(2);
  });

  it('10. rejects invalid output even if Tirion exited 0', async () => {
    const generate = vi.fn().mockResolvedValue({
      status: 'COMPLETED',
      durationMs: 10,
      exitCode: 0,
      generatedTests: { testFilePath: 'test/a.test.ts', code: '' },
      stdout: '{}',
      stderr: '',
      isValid: false,
      validationErrors: ['Generated test code is empty'],
      errorMessage: 'Generated test code is empty',
    } satisfies TestGenerationResult);

    const result = await generateCandidateTests(
      {
        moduleId: 'pricing',
        mutationResult: makeMutationResult([
          { id: 'm1', file: 'src/a.ts', line: 2, mutator: 'EqualityOperator', status: 'Survived' },
        ]),
        sourceContexts: { m1: { originalSource: 'return a < b;' } },
        config: { tirion: tirionConfig },
      },
      { generate }
    );

    expect(result.successfulGenerations).toBe(0);
    expect(result.failedGenerations).toBe(1);
  });

  it('11. enforces maxGenerationAttempts budget', async () => {
    const generate = vi.fn().mockResolvedValue(makeTirionSuccess('it("ok", () => {});'));
    const result = await generateCandidateTests(
      {
        moduleId: 'pricing',
        mutationResult: makeMutationResult([
          { id: 'm1', file: 'src/a.ts', line: 2, mutator: 'EqualityOperator', status: 'Survived' },
          { id: 'm2', file: 'src/a.ts', line: 5, mutator: 'ArithmeticOperator', status: 'Survived' },
        ]),
        sourceContexts: {
          m1: { originalSource: 'return a < b;' },
          m2: { originalSource: 'return a + b;' },
        },
        config: { tirion: tirionConfig, maxGenerationAttempts: 1 },
      },
      { generate }
    );

    expect(result.generationAttempts).toBe(1);
    expect(result.successfulGenerations).toBe(1);
    expect(result.perMutantStatus.some((s) => s.status === 'SKIPPED')).toBe(true);
  });

  it('12. respects concurrency limits', async () => {
    let active = 0;
    let maxActive = 0;
    const generate = vi.fn().mockImplementation(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 10));
      active -= 1;
      return makeTirionSuccess(`it("t-${Math.random()}", () => {});`, `test/t-${Math.random()}.test.ts`);
    });

    await generateCandidateTests(
      {
        moduleId: 'pricing',
        mutationResult: makeMutationResult([
          { id: 'm1', file: 'src/a.ts', line: 1, mutator: 'A', status: 'Survived' },
          { id: 'm2', file: 'src/a.ts', line: 2, mutator: 'B', status: 'Survived' },
          { id: 'm3', file: 'src/a.ts', line: 3, mutator: 'C', status: 'Survived' },
        ]),
        sourceContexts: {
          m1: { originalSource: 'a' },
          m2: { originalSource: 'b' },
          m3: { originalSource: 'c' },
        },
        config: { tirion: tirionConfig, concurrency: 2 },
      },
      { generate }
    );

    expect(maxActive).toBeLessThanOrEqual(2);
  });

  it('13. rejects path traversal in candidate collection', () => {
    const candidates: CandidateTest[] = [
      {
        mutantId: 'm1',
        moduleId: 'pricing',
        sourceFile: 'src/a.ts',
        sourceLine: 2,
        testFilePath: '../evil.test.ts',
        code: 'it("x", () => {});',
        rawStdout: '{}',
        isUntrustedCandidate: true,
      },
    ];

    const { valid, rejected } = validateCandidateCollection(candidates, tirionConfig);
    expect(valid).toHaveLength(0);
    expect(rejected[0]?.reason).toMatch(/unsafe/i);
  });

  it('14. prevents targeting production source files', () => {
    const candidates: CandidateTest[] = [
      {
        mutantId: 'm1',
        moduleId: 'pricing',
        sourceFile: 'src/a.ts',
        sourceLine: 2,
        testFilePath: 'src/a.ts',
        code: 'export const x = 1;',
        rawStdout: '{}',
        isUntrustedCandidate: true,
      },
    ];

    const { valid, rejected } = validateCandidateCollection(candidates, {
      ...tirionConfig,
      approvedTestRoot: undefined,
    });
    expect(valid).toHaveLength(0);
    expect(rejected[0]?.reason).toMatch(/production source file/i);
  });

  it('15. deduplicates duplicate candidate tests', () => {
    const candidates: CandidateTest[] = [
      {
        mutantId: 'm1',
        moduleId: 'pricing',
        sourceFile: 'src/a.ts',
        sourceLine: 2,
        testFilePath: 'test/a.test.ts',
        code: 'it("same", () => {});',
        rawStdout: '{}',
        isUntrustedCandidate: true,
      },
      {
        mutantId: 'm2',
        moduleId: 'pricing',
        sourceFile: 'src/a.ts',
        sourceLine: 3,
        testFilePath: 'test/a.test.ts',
        code: 'it("same", () => {});',
        rawStdout: '{}',
        isUntrustedCandidate: true,
      },
    ];

    const { valid, rejected } = validateCandidateCollection(candidates, tirionConfig);
    expect(valid).toHaveLength(1);
    expect(rejected[0]?.reason).toMatch(/duplicate/i);
  });

  it('16. preserves candidate-to-mutant traceability and builds focused requests', () => {
    const req = buildGenerationRequest(
      {
        mutantId: 'm-42',
        moduleId: 'pricing',
        file: 'src/discount.ts',
        line: 5,
        mutator: 'EqualityOperator',
        status: 'Survived',
        originalSource: 'if (percentage > 100) return 0;',
        mutantDescription: 'Changed > to >=',
        targetTestFile: 'test/discount.test.ts',
      },
      { tirion: tirionConfig, testingFramework: 'vitest' }
    );

    expect(req.mutantId).toBe('m-42');
    expect(req.additionalInstructions).toContain('vitest');
    expect(req.additionalInstructions).toContain('test/discount.test.ts');
    expect(req.additionalInstructions).toContain('Do not explore the repository');
  });

  it('17. handles empty survivor input cleanly', async () => {
    const result = await generateCandidateTests({
      moduleId: 'pricing',
      mutationResult: makeMutationResult([]),
      sourceContexts: {},
      config: { tirion: tirionConfig },
    });

    expect(result.totalSurvivingMutants).toBe(0);
    expect(result.eligibleMutants).toBe(0);
    expect(result.candidates).toEqual([]);
    expect(result.errors).toEqual([]);
  });
});
