import { describe, expect, it } from 'vitest';
import { PatrolRunStore } from '../src/api/store.js';
import { type TestRunOutcome } from '../src/agents/verifier.js';
import { runMutationToVerificationHandoff } from '../src/orchestrator/handoff.js';
import { parseVitestTestCounts } from '../src/sandbox/docker-sandbox.js';

const passingOutcome = (overrides: Partial<TestRunOutcome> = {}): TestRunOutcome => ({
  passed: true,
  exitCode: 0,
  timedOut: false,
  summary: '1 passed',
  stdout: 'vitest stdout',
  stderr: '',
  durationMs: 100,
  ...overrides,
});

describe('evidence persistence and equivalent-mutant classification', () => {
  it('persists candidateEvidence (source, provider, model, validation) and classifies MUTANT_NOT_KILLED', async () => {
    const sampleCode = `import { expect, it } from 'vitest';\nit('ok', () => expect(1).toBe(1));\n`;
    const result = await runMutationToVerificationHandoff(
      {
        moduleId: 'pricing',
        mutationResult: {
          status: 'COMPLETED',
          isComplete: true,
          durationMs: 100,
          total: 1,
          killed: 0,
          survived: 1,
          timeout: 0,
          noCoverage: 0,
          errors: 0,
          mutationScore: 0,
          survivors: [
            {
              id: '5',
              file: 'src/discount.ts',
              line: 2,
              mutator: 'EqualityOperator',
              status: 'Survived',
              replacement: 'price <= 0',
              location: { start: { line: 2, column: 7 }, end: { line: 2, column: 16 } },
            },
          ],
        },
        originalSources: {
          'src/discount.ts': 'export function f(price: number) {\n  if (price < 0) return -1;\n  return price;\n}\n',
        },
        testWriterConfig: {
          approvedTestWorkspace: 'test',
          tirion: {
            workspaceDir: '.',
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
          },
        },
        sandboxConfig: {
          approvedTestRoot: 'test',
          isolation: {
            filesystemBounded: true,
            processRestricted: true,
            envSanitized: true,
            networkRestricted: true,
          },
        },
      },
      {
        generateTestsFn: async () => ({
          status: 'COMPLETED',
          durationMs: 50,
          exitCode: 0,
          generatedTests: { code: sampleCode },
          stdout: '{}',
          stderr: '',
          isValid: true,
          validationErrors: [],
        }),
        sandboxRunner: {
          getIsolationCapabilities: () => ({
            filesystemBounded: true,
            processRestricted: true,
            envSanitized: true,
            networkRestricted: true,
          }),
          createSandbox: async () => ({ sandboxId: 'sb-1', rootDir: '/tmp/sb-1' }),
          writeCandidateTest: async () => {},
          writeSourceFile: async () => {},
          runCandidateTest: async () => passingOutcome(),
          runRegressionSuite: async () => ({ ...passingOutcome(), scope: 'full' }),
          checkIntegrity: async () => ({ productionModified: false, existingTestsOverwritten: false }),
          cleanup: async () => {},
        },
      }
    );

    expect(result.results).toHaveLength(1);
    const entry = result.results[0]!;
    expect(entry.status).toBe('REJECTED');
    expect(entry.evidence?.failureClassification).toBe('MUTANT_NOT_KILLED');
    expect(entry.candidateEvidence).toBeDefined();
    expect(entry.candidateEvidence?.code).toBe(sampleCode);
    expect(entry.candidateEvidence?.provider).toBe('groq');
    expect(entry.candidateEvidence?.model).toBe('openai/gpt-oss-120b');
    expect(entry.candidateEvidence?.isValid).toBe(true);
    expect(entry.evidence?.baselineResult?.stdout).toBe('vitest stdout');
  });

  it('parses Vitest test counts and returns undefined for unparseable output', () => {
    expect(parseVitestTestCounts('      Tests  2 passed (2)')).toEqual({
      total: 2,
      passed: 2,
      failed: 0,
      skipped: 0,
    });
    expect(parseVitestTestCounts('      Tests  1 failed | 1 passed (2)')).toEqual({
      total: 2,
      passed: 1,
      failed: 1,
      skipped: 0,
    });
    expect(parseVitestTestCounts('      Tests  no tests')).toEqual({
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
    });
    expect(parseVitestTestCounts('unexpected runner output')).toBeUndefined();
  });

  it('persists and reads back partial patrol evidence intact in SQLite', () => {
    const store = new PatrolRunStore(':memory:');
    store.createRun({
      runId: 'partial-1',
      moduleId: 'pricing',
      status: 'PARTIAL',
      stage: 'completed',
      createdAt: '2026-12-23T00:00:00.000Z',
      updatedAt: '2026-12-23T00:01:00.000Z',
      report: {
        runId: 'partial-1',
        status: 'PARTIAL',
        startedAt: '2026-12-23T00:00:00.000Z',
        completedAt: '2026-12-23T00:01:00.000Z',
        durationMs: 60_000,
        mutationResult: {
          status: 'COMPLETED',
          isComplete: true,
          durationMs: 1000,
          total: 2,
          killed: 1,
          survived: 1,
          timeout: 0,
          noCoverage: 0,
          errors: 0,
          mutationScore: 50,
          survivors: [],
        },
        executionPlan: { repository: { name: 'repo' } } as never,
        handoff: {
          moduleId: 'pricing',
          totalSurvivors: 1,
          verifiableSurvivors: 1,
          accepted: 0,
          rejected: 1,
          unverifiable: 0,
          blocked: 0,
          failed: 0,
          results: [
            {
              mutantId: '5',
              candidateId: 'cand-5',
              moduleId: 'pricing',
              status: 'REJECTED',
              baselinePassed: true,
              mutantKilled: false,
              regressionPassed: true,
              durationMs: 500,
              candidateEvidence: {
                candidateId: 'cand-5',
                sessionId: 'sess_abc',
                code: 'it("x", () => {})',
                testFilePath: 'test/night-patrol-5.test.ts',
                provider: 'groq',
                model: 'openai/gpt-oss-120b',
                generatedAt: '2026-12-23T00:00:30.000Z',
                isValid: true,
                validationErrors: [],
              },
            },
          ],
        },
        summary: {
          totalSurvivors: 1,
          verifiableSurvivors: 1,
          accepted: 0,
          rejected: 1,
          unverifiable: 0,
          blocked: 0,
          failed: 0,
        },
        warnings: [],
        errors: [],
      },
    });
    const loaded = store.getRun('partial-1');
    expect(loaded?.report?.handoff.results[0]?.candidateEvidence?.sessionId).toBe('sess_abc');
    store.close();
  });

  it('reads older SQLite patrol records without candidateEvidence or stdout/stderr', () => {
    const store = new PatrolRunStore(':memory:');
    store.createRun({
      runId: 'legacy-1',
      moduleId: 'pricing',
      status: 'COMPLETED',
      stage: 'completed',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:01:00.000Z',
    });
    const loaded = store.getRun('legacy-1');
    expect(loaded?.runId).toBe('legacy-1');
    expect(loaded?.status).toBe('COMPLETED');
    store.close();
  });
});
