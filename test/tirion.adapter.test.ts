import { describe, expect, it, vi } from 'vitest';
import {
  buildTestGenerationPrompt,
  generateTests,
  parseTirionResult,
  resolveTirionExecutable,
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

  it('16. passes --build-provider-profile and --build-base-model instead of --provider/--model', async () => {
    const execute = vi.fn().mockResolvedValue({
      exitCode: 0,
      timedOut: false,
      stdout: JSON.stringify({ final_text: 'it("ok", () => {});' }),
      stderr: '',
    });

    await generateTests(
      baseRequest,
      { ...baseConfig, provider: 'google', model: 'gemini-3.5-flash-lite' },
      { execute }
    );

    const args = execute.mock.calls[0]?.[0] as string[];
    expect(args).toContain('--build-provider-profile');
    expect(args).toContain('google');
    expect(args).toContain('--build-base-model');
    expect(args).toContain('gemini-3.5-flash-lite');
    expect(args).not.toContain('--provider');
    expect(args).not.toContain('--model');
  });

  it('17. resolves executable path priority (config > TIRION_EXECUTABLE > default)', () => {
    const orig = process.env.TIRION_EXECUTABLE;
    try {
      delete process.env.TIRION_EXECUTABLE;
      expect(resolveTirionExecutable(baseConfig)).toBe('tirion');

      process.env.TIRION_EXECUTABLE = 'C:\\Tools\\tirion.exe';
      expect(resolveTirionExecutable(baseConfig)).toBe('C:\\Tools\\tirion.exe');

      expect(
        resolveTirionExecutable({ ...baseConfig, executablePath: 'D:\\Custom\\tirion.exe' })
      ).toBe('D:\\Custom\\tirion.exe');
    } finally {
      if (orig !== undefined) process.env.TIRION_EXECUTABLE = orig;
      else delete process.env.TIRION_EXECUTABLE;
    }
  });

  it('18. extracts final_text from result-json output', () => {
    const parsed = parseTirionResult(
      JSON.stringify({ final_text: 'TIRION ADAPTER CONFIG VERIFIED' }),
      'result-json'
    );
    expect(parsed.error).toBeUndefined();
    expect(parsed.candidate?.code).toBe('TIRION ADAPTER CONFIG VERIFIED');
  });

  it('19. redacts secrets from stderr on non-zero exit', async () => {
    const result = await generateTests(baseRequest, baseConfig, {
      execute: vi.fn().mockResolvedValue({
        exitCode: 1,
        timedOut: false,
        stdout: '',
        stderr: 'Auth failed with Bearer AIzaSyFakeSecret12345',
      }),
    });

    expect(result.status).toBe('FAILED');
    expect(result.stderr).not.toContain('AIzaSyFakeSecret12345');
    expect(result.stderr).toContain('[REDACTED]');
  });

  it('20. passes default execution control flags before --prompt with timeout in seconds', async () => {
    const execute = vi.fn().mockResolvedValue({
      exitCode: 0,
      timedOut: false,
      stdout: JSON.stringify({ final_text: 'it("ok", () => {});' }),
      stderr: '',
    });

    await generateTests(baseRequest, { ...baseConfig, timeoutMs: 45_000 }, { execute });

    const args = execute.mock.calls[0]?.[0] as string[];
    const promptIndex = args.indexOf('--prompt');
    expect(promptIndex).toBeGreaterThan(0);
    expect(args.slice(0, promptIndex)).toEqual(
      expect.arrayContaining([
        '--mode',
        'build',
        '--access',
        'manual',
        '--prompt-permission-mode',
        'fail-on-ask',
        '--max-model-requests',
        '1',
        '--timeout',
        '45',
        '--format',
        'result-json',
        '--ephemeral',
      ])
    );
  });

  it('21. supports overriding execution controls and disabling --ephemeral', async () => {
    const execute = vi.fn().mockResolvedValue({
      exitCode: 0,
      timedOut: false,
      stdout: JSON.stringify({ final_text: 'it("ok", () => {});' }),
      stderr: '',
    });

    await generateTests(
      baseRequest,
      {
        ...baseConfig,
        timeoutMs: 1200,
        maxModelRequests: 3,
        mode: 'plan',
        access: 'auto',
        promptPermissionMode: 'allow',
        ephemeral: false,
      },
      { execute }
    );

    const args = execute.mock.calls[0]?.[0] as string[];
    expect(args).toEqual(
      expect.arrayContaining([
        '--mode',
        'plan',
        '--access',
        'auto',
        '--prompt-permission-mode',
        'allow',
        '--max-model-requests',
        '3',
        '--timeout',
        '2',
      ])
    );
    expect(args).not.toContain('--ephemeral');
  });

  it('22. redacts secrets from spawn failures and unexpected executor errors', async () => {
    const spawnRes = await generateTests(baseRequest, baseConfig, {
      execute: vi.fn().mockResolvedValue({
        exitCode: null,
        timedOut: false,
        stdout: '',
        stderr: '',
        spawnError: 'ENOENT with Bearer ghp_secretToken123456',
      }),
    });
    expect(spawnRes.errorMessage).not.toContain('ghp_secretToken123456');
    expect(spawnRes.errorMessage).toContain('[REDACTED]');

    const throwRes = await generateTests(baseRequest, baseConfig, {
      execute: vi.fn().mockRejectedValue(new Error('Crash with AIzaSyThrownSecret999')),
    });
    expect(throwRes.errorMessage).not.toContain('AIzaSyThrownSecret999');
    expect(throwRes.errorMessage).toContain('[REDACTED]');
  });
});
