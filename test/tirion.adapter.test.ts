import { describe, expect, it, vi } from 'vitest';
import {
  buildTestGenerationPrompt,
  generateTests,
  parseTirionResult,
  validateGeneratedTests,
  type TestGenerationRequest,
  type TirionConfig,
} from '../src/adapters/tirion.js';

const baseConfig: TirionConfig = {
  workspaceDir: '/repo',
  timeoutMs: 5000,
  outputFormat: 'result-json',
  approvedTestRoot: 'test',
};

const baseRequest: TestGenerationRequest = {
  targetModule: 'pricing',
  mutantId: 'm-1',
  mutatedFile: 'src/discount.ts',
  mutatedLine: 2,
  originalSource: 'if (price < 0 || percentage < 0) throw new Error("invalid");',
  mutantDescription: 'Changed < to <= on price < 0',
  existingTestContext: 'it("throws on negative price", () => {});',
};

describe('Tirion CLI adapter', () => {
  it('1. generates and validates tests on successful execution', async () => {
    const stdout = JSON.stringify({
      testFilePath: 'test/discount.boundary.test.ts',
      code: 'it("allows price 0", () => { expect(calculateDiscount(0, 10)).toBe(0); });',
      explanation: 'Protects price === 0 boundary',
    });

    const result = await generateTests(baseRequest, baseConfig, {
      now: vi.fn().mockReturnValueOnce(100).mockReturnValueOnce(350),
      execute: vi.fn().mockResolvedValue({
        exitCode: 0,
        timedOut: false,
        stdout,
        stderr: '',
      }),
    });

    expect(result.status).toBe('COMPLETED');
    expect(result.isValid).toBe(true);
    expect(result.durationMs).toBe(250);
    expect(result.generatedTests?.testFilePath).toBe('test/discount.boundary.test.ts');
    expect(result.validationErrors).toEqual([]);
  });

  it('2. handles missing Tirion executable (spawn error)', async () => {
    const result = await generateTests(baseRequest, baseConfig, {
      execute: vi.fn().mockResolvedValue({
        exitCode: null,
        timedOut: false,
        stdout: '',
        stderr: '',
        spawnError: 'spawn tirion ENOENT',
      }),
    });

    expect(result.status).toBe('FAILED');
    expect(result.isValid).toBe(false);
    expect(result.errorMessage).toMatch(/ENOENT/);
  });

  it('3. surfaces missing provider configuration hint on non-zero exit', async () => {
    const result = await generateTests(baseRequest, baseConfig, {
      execute: vi.fn().mockResolvedValue({
        exitCode: 1,
        timedOut: false,
        stdout: '',
        stderr: 'Error: No LLM provider configured / missing API key',
      }),
    });

    expect(result.status).toBe('FAILED');
    expect(result.errorMessage).toMatch(/provider configuration/i);
  });

  it('4. handles generic non-zero exit code', async () => {
    const result = await generateTests(baseRequest, baseConfig, {
      execute: vi.fn().mockResolvedValue({
        exitCode: 2,
        timedOut: false,
        stdout: '',
        stderr: 'unexpected error',
      }),
    });

    expect(result.status).toBe('FAILED');
    expect(result.exitCode).toBe(2);
    expect(result.errorMessage).toMatch(/non-zero code 2/i);
  });

  it('5. handles timeout cleanly', async () => {
    const result = await generateTests(baseRequest, { ...baseConfig, timeoutMs: 200 }, {
      execute: vi.fn().mockResolvedValue({
        exitCode: null,
        timedOut: true,
        signal: 'SIGTERM',
        stdout: '',
        stderr: '',
      }),
    });

    expect(result.status).toBe('TIMED_OUT');
    expect(result.isValid).toBe(false);
    expect(result.errorMessage).toMatch(/timed out after 200ms/i);
  });

  it('6. handles unexpected process termination', async () => {
    const result = await generateTests(baseRequest, baseConfig, {
      execute: vi.fn().mockResolvedValue({
        exitCode: null,
        timedOut: false,
        signal: 'SIGKILL',
        stdout: '',
        stderr: '',
      }),
    });

    expect(result.status).toBe('FAILED');
    expect(result.errorMessage).toMatch(/terminated unexpectedly/i);
  });

  it('7. rejects empty stdout', async () => {
    const result = await generateTests(baseRequest, baseConfig, {
      execute: vi.fn().mockResolvedValue({
        exitCode: 0,
        timedOut: false,
        stdout: '   ',
        stderr: '',
      }),
    });

    expect(result.status).toBe('FAILED');
    expect(result.isValid).toBe(false);
    expect(result.errorMessage).toMatch(/empty stdout/i);
  });

  it('8. rejects malformed JSON output in result-json mode', () => {
    const parsed = parseTirionResult('{not-json', 'result-json');
    expect(parsed.candidate).toBeNull();
    expect(parsed.error).toMatch(/malformed json/i);
  });

  it('9. parses valid structured result-json output', () => {
    const parsed = parseTirionResult(
      JSON.stringify({
        testFilePath: 'test/a.test.ts',
        code: 'it("works", () => {});',
        explanation: 'Covers branch',
      }),
      'result-json'
    );
    expect(parsed.error).toBeUndefined();
    expect(parsed.candidate?.code).toContain('it("works"');
  });

  it('10. rejects generated output with missing test code', () => {
    const parsed = parseTirionResult(JSON.stringify({ testFilePath: 'test/a.test.ts' }), 'result-json');
    expect(parsed.candidate).toBeNull();
    expect(parsed.error).toMatch(/did not contain test code/i);
  });

  it('11. rejects path traversal in generated test file path', () => {
    const validation = validateGeneratedTests(
      { testFilePath: '../outside/evil.test.ts', code: 'it("x", () => {});' },
      baseConfig
    );
    expect(validation.isValid).toBe(false);
    expect(validation.errors[0]).toMatch(/unsafe/i);
  });

  it('12. prevents targeting production source files', () => {
    const validation = validateGeneratedTests(
      { testFilePath: 'src/discount.ts', code: 'export const x = 1;' },
      { ...baseConfig, approvedTestRoot: undefined },
      'src/discount.ts'
    );
    expect(validation.isValid).toBe(false);
    expect(validation.errors[0]).toMatch(/production source file/i);
  });

  it('13. captures stdout and stderr separately', async () => {
    const result = await generateTests(
      baseRequest,
      { ...baseConfig, outputFormat: 'text' },
      {
        execute: vi.fn().mockResolvedValue({
          exitCode: 0,
          timedOut: false,
          stdout: 'it("ok", () => {});',
          stderr: 'warning: minor notice',
        }),
      }
    );

    expect(result.status).toBe('COMPLETED');
    expect(result.stdout).toBe('it("ok", () => {});');
    expect(result.stderr).toBe('warning: minor notice');
  });

  it('14. constructs structured prompts with mutation context and safety rules', () => {
    const prompt = buildTestGenerationPrompt(baseRequest);
    expect(prompt).toContain('do NOT modify production source files');
    expect(prompt).toContain('src/discount.ts:2');
    expect(prompt).toContain('m-1');
    expect(prompt).toContain('Changed < to <= on price < 0');
  });

  it('15. passes injectable terminateProcess callback to executor', async () => {
    const terminateProcess = vi.fn();
    const execute = vi.fn().mockImplementation(async (_args, _cfg, term) => {
      expect(term).toBe(terminateProcess);
      return { exitCode: null, timedOut: true, stdout: '', stderr: '' };
    });

    const result = await generateTests(baseRequest, baseConfig, { execute, terminateProcess });
    expect(result.status).toBe('TIMED_OUT');
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
