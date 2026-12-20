import { describe, expect, it, vi } from 'vitest';
import {
  calculateMutationScore,
  parseMutationReport,
  runMutation,
} from '../src/adapters/stryker.js';

describe('Stryker adapter', () => {
  it('1. executes successfully and parses a valid mutation report', async () => {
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
      execute: vi.fn().mockResolvedValue({ exitCode: 0, timedOut: false }),
      readReport: vi.fn().mockResolvedValue(mockReport),
    });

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

  it('2. extracts surviving mutants with file, line, mutator, and status', () => {
    const parsed = parseMutationReport(
      JSON.stringify({
        files: {
          'src/math.ts': {
            mutants: [
              { id: 'm-1', mutatorName: 'ConditionalExpression', status: 'Survived', location: { start: { line: 5 } } },
            ],
          },
        },
      })
    );

    expect(parsed.survived).toBe(1);
    expect(parsed.survivors).toEqual([
      {
        id: 'm-1',
        file: 'src/math.ts',
        line: 5,
        mutator: 'ConditionalExpression',
        status: 'Survived',
      },
    ]);
  });

  it('3. counts killed and timeout mutants accurately', () => {
    const parsed = parseMutationReport(
      JSON.stringify({
        files: {
          'src/math.ts': {
            mutants: [
              { id: '1', status: 'Killed' },
              { id: '2', status: 'Killed' },
              { id: '3', status: 'Timeout' },
              { id: '4', status: 'NoCoverage' },
            ],
          },
        },
      })
    );

    expect(parsed.killed).toBe(2);
    expect(parsed.timeout).toBe(1);
    expect(parsed.noCoverage).toBe(1);
    expect(parsed.mutationScore).toBe(75);
  });

  it('4. preserves partial results on timeout and increments errors', async () => {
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
      execute: vi.fn().mockResolvedValue({ exitCode: null, timedOut: true }),
      readReport: vi.fn().mockResolvedValue(partialReport),
    });

    expect(result.killed).toBe(1);
    expect(result.errors).toBe(1);
    expect(result.mutationScore).toBe(100);
  });

  it('5. handles missing JSON report as an execution error, not a survivor', async () => {
    const result = await runMutation('/fake/module', 5000, {
      execute: vi.fn().mockResolvedValue({ exitCode: 1, timedOut: false }),
      readReport: vi.fn().mockRejectedValue(new Error('ENOENT')),
    });

    expect(result.total).toBe(0);
    expect(result.survived).toBe(0);
    expect(result.survivors).toEqual([]);
    expect(result.errors).toBe(1);
  });

  it('6. handles malformed JSON report safely', () => {
    const parsed = parseMutationReport('{not valid json');

    expect(parsed.total).toBe(0);
    expect(parsed.errors).toBe(1);
    expect(parsed.mutationScore).toBe(0);
  });

  it('7. handles empty mutation results and division by zero safely', () => {
    const parsed = parseMutationReport(JSON.stringify({ files: {} }));

    expect(parsed.total).toBe(0);
    expect(parsed.errors).toBe(0);
    expect(parsed.mutationScore).toBe(0);
    expect(calculateMutationScore(0, 0, 0)).toBe(0);
  });

  it('8. calculates mutation score using (killed + timeout) / valid * 100', () => {
    expect(calculateMutationScore(3, 1, 5)).toBe(80);
    expect(calculateMutationScore(2, 0, 3)).toBe(66.67);
  });

  it('9. excludes ignored mutants from valid mutants', () => {
    const parsed = parseMutationReport(
      JSON.stringify({
        files: {
          'src/a.ts': {
            mutants: [
              { id: '1', status: 'Killed' },
              { id: '2', status: 'Ignored' },
            ],
          },
        },
      })
    );

    expect(parsed.total).toBe(1);
    expect(parsed.mutationScore).toBe(100);
  });

  it('10. excludes equivalent mutants from valid mutants', () => {
    const parsed = parseMutationReport(
      JSON.stringify({
        files: {
          'src/a.ts': {
            mutants: [
              { id: '1', status: 'Killed' },
              { id: '2', status: 'Equivalent' },
              { id: '3', status: 'Survived', mutatorName: 'ArithmeticOperator', location: { start: { line: 4 } } },
            ],
          },
        },
      })
    );

    expect(parsed.total).toBe(2);
    expect(parsed.killed).toBe(1);
    expect(parsed.survived).toBe(1);
    expect(parsed.mutationScore).toBe(50);
  });
});
