import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  calculateMutationScore,
  parseMutationReport,
  runMutation,
} from '../src/adapters/stryker.js';

const baseDeps = {
  ensureDir: vi.fn().mockResolvedValue(undefined),
  removeReportDir: vi.fn().mockResolvedValue(undefined),
};

describe('Stryker adapter (hardened)', () => {
  it('1. executes successfully and returns COMPLETED status', async () => {
    const mockReport = JSON.stringify({
      files: {
        'src/discount.ts': {
          mutants: [
            { id: '1', mutatorName: 'ArithmeticOperator', status: 'Killed', location: { start: { line: 8 } } },
            { id: '2', mutatorName: 'EqualityOperator', status: 'Survived', location: { start: { line: 2 } } },
          ],
        },
      },
    });

    const result = await runMutation('/fake/module', 5000, {
      ...baseDeps,
      now: vi.fn().mockReturnValueOnce(1000).mockReturnValueOnce(1250),
      execute: vi.fn().mockResolvedValue({ exitCode: 0, timedOut: false, stdout: 'ok', stderr: '' }),
      readReport: vi.fn().mockResolvedValue(mockReport),
    });

    expect(result.status).toBe('COMPLETED');
    expect(result.isComplete).toBe(true);
    expect(result.durationMs).toBe(250);
    expect(result.total).toBe(2);
    expect(result.killed).toBe(1);
    expect(result.survived).toBe(1);
    expect(result.errors).toBe(0);
    expect(result.mutationScore).toBe(50);
    expect(result.survivors).toEqual([
      {
        id: '2',
        file: 'src/discount.ts',
        line: 2,
        mutator: 'EqualityOperator',
        status: 'Survived',
      },
    ]);
  });

  it('2. returns TIMED_OUT when timeout occurs before report generation', async () => {
    const result = await runMutation('/fake/module', 100, {
      ...baseDeps,
      execute: vi.fn().mockResolvedValue({ exitCode: null, timedOut: true, signal: 'SIGTERM' }),
      readReport: vi.fn().mockRejectedValue(new Error('ENOENT')),
    });

    expect(result.status).toBe('TIMED_OUT');
    expect(result.isComplete).toBe(false);
    expect(result.total).toBe(0);
    expect(result.errors).toBe(1);
    expect(result.errorMessage).toMatch(/timed out before writing/i);
  });

  it('3. returns PARTIAL when timeout occurs after a valid report is generated', async () => {
    const partialReport = JSON.stringify({
      files: {
        'src/discount.ts': {
          mutants: [
            { id: '1', mutatorName: 'ArithmeticOperator', status: 'Killed', location: { start: { line: 8 } } },
          ],
        },
      },
    });

    const result = await runMutation('/fake/module', 100, {
      ...baseDeps,
      execute: vi.fn().mockResolvedValue({ exitCode: null, timedOut: true }),
      readReport: vi.fn().mockResolvedValue(partialReport),
    });

    expect(result.status).toBe('PARTIAL');
    expect(result.isComplete).toBe(false);
    expect(result.killed).toBe(1);
    expect(result.errors).toBe(1);
    expect(result.mutationScore).toBe(100);
  });

  it('4. returns PARTIAL when process exits non-zero with a readable valid report', async () => {
    const report = JSON.stringify({
      files: {
        'src/a.ts': {
          mutants: [{ id: '1', status: 'Survived', mutatorName: 'EqualityOperator' }],
        },
      },
    });

    const result = await runMutation('/fake/module', 5000, {
      ...baseDeps,
      execute: vi.fn().mockResolvedValue({ exitCode: 1, timedOut: false }),
      readReport: vi.fn().mockResolvedValue(report),
    });

    expect(result.status).toBe('PARTIAL');
    expect(result.isComplete).toBe(false);
    expect(result.survived).toBe(1);
    expect(result.errors).toBe(1);
    expect(result.errorMessage).toMatch(/non-zero code 1/i);
  });

  it('5. handles missing report as FAILED, not zero survivors', async () => {
    const result = await runMutation('/fake/module', 5000, {
      ...baseDeps,
      execute: vi.fn().mockResolvedValue({ exitCode: 1, timedOut: false }),
      readReport: vi.fn().mockRejectedValue(new Error('ENOENT')),
    });

    expect(result.status).toBe('FAILED');
    expect(result.isComplete).toBe(false);
    expect(result.total).toBe(0);
    expect(result.survived).toBe(0);
    expect(result.errors).toBe(1);
  });

  it('6. handles malformed JSON report safely', () => {
    const parsed = parseMutationReport('{not valid json');

    expect(parsed.status).toBe('FAILED');
    expect(parsed.isComplete).toBe(false);
    expect(parsed.total).toBe(0);
    expect(parsed.errors).toBe(1);
    expect(parsed.mutationScore).toBe(0);
  });

  it('7. does not silently classify unknown mutant statuses as equivalent', () => {
    const parsed = parseMutationReport(
      JSON.stringify({
        files: {
          'src/a.ts': {
            mutants: [
              { id: '1', status: 'Killed' },
              { id: '2', status: 'CustomUnknownStatus' },
            ],
          },
        },
      })
    );

    expect(parsed.total).toBe(2);
    expect(parsed.killed).toBe(1);
    expect(parsed.mutationScore).toBe(50);
  });

  it('8. handles unexpected child-process termination', async () => {
    const result = await runMutation('/fake/module', 5000, {
      ...baseDeps,
      execute: vi.fn().mockResolvedValue({ exitCode: null, timedOut: false, signal: 'SIGKILL' }),
      readReport: vi.fn().mockRejectedValue(new Error('ENOENT')),
    });

    expect(result.status).toBe('FAILED');
    expect(result.errors).toBe(1);
    expect(result.errorMessage).toMatch(/unexpectedly/i);
  });

  it('9. handles spawn failure cleanly', async () => {
    const result = await runMutation('/fake/module', 5000, {
      ...baseDeps,
      execute: vi.fn().mockResolvedValue({ exitCode: null, timedOut: false, spawnError: 'ENOENT npx' }),
      readReport: vi.fn().mockRejectedValue(new Error('ENOENT')),
    });

    expect(result.status).toBe('FAILED');
    expect(result.errors).toBe(1);
    expect(result.errorMessage).toMatch(/spawn failure/i);
  });

  it('10. prevents stale report reuse by assigning a unique report path per run', async () => {
    const readReport = vi.fn().mockRejectedValue(new Error('ENOENT'));
    const execute = vi.fn().mockResolvedValue({ exitCode: 0, timedOut: false });

    const r1 = await runMutation('/fake/module', 5000, {
      ...baseDeps,
      generateRunId: () => 'run-aaa',
      execute,
      readReport,
    });
    const r2 = await runMutation('/fake/module', 5000, {
      ...baseDeps,
      generateRunId: () => 'run-bbb',
      execute,
      readReport,
    });

    expect(r1.reportPath).toBe(path.join('/fake/module', 'reports', 'mutation', 'run-run-aaa', 'mutation-report.json'));
    expect(r2.reportPath).toBe(path.join('/fake/module', 'reports', 'mutation', 'run-run-bbb', 'mutation-report.json'));
    expect(r1.reportPath).not.toBe(r2.reportPath);
  });

  it('11. isolates concurrent executions with distinct report paths', async () => {
    let counter = 0;
    const execute = vi.fn().mockResolvedValue({ exitCode: 0, timedOut: false });
    const readReport = vi.fn().mockImplementation(async (p: string) =>
      JSON.stringify({
        files: {
          'src/x.ts': {
            mutants: [{ id: p, status: 'Killed' }],
          },
        },
      })
    );

    const [a, b] = await Promise.all([
      runMutation('/fake/module', 5000, {
        ...baseDeps,
        generateRunId: () => `c-${++counter}`,
        execute,
        readReport,
      }),
      runMutation('/fake/module', 5000, {
        ...baseDeps,
        generateRunId: () => `c-${++counter}`,
        execute,
        readReport,
      }),
    ]);

    expect(a.reportPath).not.toBe(b.reportPath);
    expect(a.status).toBe('COMPLETED');
    expect(b.status).toBe('COMPLETED');
  });

  it('12. cleans up unique report directory when executor throws', async () => {
    const removeReportDir = vi.fn().mockResolvedValue(undefined);
    const result = await runMutation('/fake/module', 5000, {
      ensureDir: vi.fn().mockResolvedValue(undefined),
      removeReportDir,
      generateRunId: () => 'cleanup-test',
      execute: vi.fn().mockRejectedValue(new Error('boom')),
    });

    expect(result.status).toBe('FAILED');
    expect(result.errorMessage).toMatch(/boom/);
    expect(removeReportDir).toHaveBeenCalledTimes(1);
    expect(removeReportDir).toHaveBeenCalledWith(
      path.join('/fake/module', 'reports', 'mutation', 'run-cleanup-test')
    );
  });

  it('13. calculates mutation score per PRD formula and excludes ignored/equivalent', () => {
    expect(calculateMutationScore(3, 1, 5)).toBe(80);
    expect(calculateMutationScore(0, 0, 0)).toBe(0);

    const parsed = parseMutationReport(
      JSON.stringify({
        files: {
          'src/a.ts': {
            mutants: [
              { id: '1', status: 'Killed' },
              { id: '2', status: 'Timeout' },
              { id: '3', status: 'Ignored' },
              { id: '4', status: 'Equivalent' },
              { id: '5', status: 'Survived', mutatorName: 'ArithmeticOperator' },
            ],
          },
        },
      })
    );

    expect(parsed.total).toBe(3);
    expect(parsed.killed).toBe(1);
    expect(parsed.timeout).toBe(1);
    expect(parsed.survived).toBe(1);
    expect(parsed.mutationScore).toBe(66.67);
    expect(parsed.survivors[0]?.line).toBe(0);
  });
});
