import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateTests, type TirionConfig } from '../src/adapters/tirion.js';
import { redactSecrets } from '../src/agents/verifier.js';

const TIRION_EXE = 'C:\\Users\\sadiy\\AppData\\Local\\Programs\\tirion\\tirion.exe';
const hasTirionExe = existsSync(TIRION_EXE);

const describeLive = hasTirionExe ? describe : describe.skip;

describeLive('Tirion CLI adapter (live integration)', () => {
  it('generates one meaningful Vitest test for a surviving mutant', async () => {
    const config: TirionConfig = {
      executablePath: TIRION_EXE,
      workspaceDir: process.cwd(),
      provider: 'google',
      model: 'gemini-3.5-flash-lite',
      maxModelRequests: 3,
      mode: 'ask',
      access: 'manual',
      promptPermissionMode: 'fail-on-ask',
      ephemeral: true,
      timeoutMs: 45_000,
      outputFormat: 'result-json',
    };

    const result = await generateTests(
      {
        targetModule: 'pricing',
        mutantId: 'live-m1',
        mutatedFile: 'fixtures/pricing/src/discount.ts',
        mutatedLine: 2,
        originalSource: [
          'export function calculateDiscount(price: number, percentage: number): number {',
          '  if (price < 0 || percentage < 0) {',
          "    throw new Error('Price and percentage must be non-negative');",
          '  }',
          '  return price - (price * percentage) / 100;',
          '}',
        ].join('\n'),
        mutantDescription: 'Changed price < 0 to price <= 0',
        additionalInstructions:
          'All required source code and context are already provided in this request. Do not explore the repository. Do not use glob, grep, symbol overview, or file-reading tools. Generate one complete, meaningful Vitest test directly from the supplied source code. Return the test code and a short explanation. Reply with one concise Vitest test verifying that calculateDiscount(0, 10) returns 0 without throwing. Do NOT modify any files.',
      },
      config
    );

    const code = result.generatedTests?.code ?? '';
    const redactedStderr = redactSecrets(result.stderr).slice(0, 1500);
    console.log(
      JSON.stringify(
        {
          status: result.status,
          durationMs: result.durationMs,
          exitCode: result.exitCode,
          isValid: result.isValid,
          validationErrors: result.validationErrors,
          errorMessage: result.errorMessage,
          stderr: redactedStderr,
          candidatePreview: code.slice(0, 500),
        },
        null,
        2
      )
    );

    expect(result.status).toBe('COMPLETED');
    expect(result.isValid).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(code.trim().length).toBeGreaterThan(0);
    expect(code).toMatch(/expect\s*\(/);
  }, 60_000);
});
