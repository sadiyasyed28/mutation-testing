import { describe, expect, it } from 'vitest';
import { generateTests, type TirionExecutor } from '../src/adapters/tirion.js';
import { RepositoryAdapterError, resolveTirionEnvConfig } from '../src/api/repo-adapter.js';

describe('Tirion CLI flags and env config', () => {
  it('forwards --no-subagents and one --deny-tool per pattern before --prompt', async () => {
    let capturedArgs: string[] = [];
    const execute: TirionExecutor = async (args) => {
      capturedArgs = args;
      return {
        exitCode: 0,
        timedOut: false,
        stdout: JSON.stringify({ final_text: '```ts\nimport { it, expect } from "vitest";\nit("x", () => expect(1).toBe(1));\n```' }),
        stderr: '',
      };
    };

    await generateTests(
      {
        targetModule: 'pricing',
        mutantId: '5',
        mutatedFile: 'src/discount.ts',
        mutatedLine: 2,
        originalSource: 'export const x = 1;',
        mutantDescription: 'changed operator',
      },
      {
        workspaceDir: '.',
        provider: 'groq',
        model: 'openai/gpt-oss-120b',
        noSubagents: true,
        denyTools: ['*', 'grep'],
      },
      { execute }
    );

    const promptIdx = capturedArgs.indexOf('--prompt');
    expect(promptIdx).toBeGreaterThan(-1);
    expect(capturedArgs).toContain('--no-subagents');
    expect(capturedArgs.indexOf('--no-subagents')).toBeLessThan(promptIdx);

    const denyPairs: string[] = [];
    for (let i = 0; i < capturedArgs.length; i++) {
      if (capturedArgs[i] === '--deny-tool') {
        expect(i).toBeLessThan(promptIdx);
        denyPairs.push(capturedArgs[i + 1]!);
      }
    }
    expect(denyPairs).toEqual(['*', 'grep']);
  });

  it('omits --no-subagents and --deny-tool by default', async () => {
    let capturedArgs: string[] = [];
    const execute: TirionExecutor = async (args) => {
      capturedArgs = args;
      return { exitCode: 0, timedOut: false, stdout: '{}', stderr: '' };
    };

    await generateTests(
      {
        targetModule: 'pricing',
        mutantId: '5',
        mutatedFile: 'src/discount.ts',
        mutatedLine: 2,
        originalSource: 'export const x = 1;',
        mutantDescription: 'changed operator',
      },
      { workspaceDir: '.' },
      { execute }
    );

    expect(capturedArgs).not.toContain('--no-subagents');
    expect(capturedArgs).not.toContain('--deny-tool');
  });

  it('parses TIRION_* environment variables accurately', () => {
    expect(
      resolveTirionEnvConfig({
        TIRION_PROVIDER: 'groq',
        TIRION_MODEL: 'openai/gpt-oss-120b',
        TIRION_NO_SUBAGENTS: 'true',
        TIRION_DENY_TOOLS: '*, grep',
      })
    ).toEqual({
      provider: 'groq',
      model: 'openai/gpt-oss-120b',
      noSubagents: true,
      denyTools: ['*', 'grep'],
    });
  });

  it('returns empty config when TIRION_* env vars are absent', () => {
    expect(resolveTirionEnvConfig({})).toEqual({});
  });

  it('rejects malformed TIRION_* env values explicitly', () => {
    expect(() => resolveTirionEnvConfig({ TIRION_PROVIDER: '   ' })).toThrow(RepositoryAdapterError);
    expect(() => resolveTirionEnvConfig({ TIRION_MODEL: '' })).toThrow(RepositoryAdapterError);
    expect(() => resolveTirionEnvConfig({ TIRION_NO_SUBAGENTS: 'yes' })).toThrow(RepositoryAdapterError);
    expect(() => resolveTirionEnvConfig({ TIRION_DENY_TOOLS: ' , ' })).toThrow(RepositoryAdapterError);
  });
});
