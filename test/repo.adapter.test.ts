import { describe, expect, it, vi } from 'vitest';
import {
  buildPatrolRequestFromSubmission,
  RepositoryAdapterError,
  type RepositoryInspector,
} from '../src/api/repo-adapter.js';

function makeInspector(overrides: Partial<RepositoryInspector> = {}): RepositoryInspector {
  return {
    inspect: vi.fn().mockResolvedValue({
      name: 'mutation-testing',
      workspaceDir: '/sandbox/worktrees/run-1',
      modules: [
        { id: 'pricing', sourcePath: 'src/discount.ts', testPaths: ['test/discount.test.ts'] },
      ],
      originalSources: { 'src/discount.ts': 'export const a = 1;' },
    }),
    ...overrides,
  };
}

describe('Repository Submission Adapter', () => {
  it('1. converts a valid frontend submission into a PatrolRequest', async () => {
    const req = await buildPatrolRequestFromSubmission(
      {
        repositoryUrl: 'https://github.com/sadiyasyed28/mutation-testing.git',
        branch: 'feature/core-engine',
        executionBudget: '1h',
      },
      makeInspector()
    );

    expect(req.repository).toEqual({ name: 'mutation-testing', branch: 'feature/core-engine' });
    expect(req.moduleId).toBe('pricing');
    expect(req.plannerConfig.totalMutationBudgetMs).toBe(3_600_000);
    expect(req.sandboxConfig.approvedTestRoot).toBe('test');
  });

  it('2. rejects non-https and invalid repository URLs', async () => {
    const inspector = makeInspector();
    await expect(
      buildPatrolRequestFromSubmission(
        { repositoryUrl: 'file:///etc/passwd', branch: 'main', executionBudget: '30m' },
        inspector
      )
    ).rejects.toThrow(/https:/i);

    await expect(
      buildPatrolRequestFromSubmission(
        { repositoryUrl: 'not-a-url', branch: 'main', executionBudget: '30m' },
        inspector
      )
    ).rejects.toThrow(/Invalid repository URL/i);
  });

  it('3. rejects invalid branch names', async () => {
    await expect(
      buildPatrolRequestFromSubmission(
        {
          repositoryUrl: 'https://github.com/org/repo.git',
          branch: '../evil',
          executionBudget: '30m',
        },
        makeInspector()
      )
    ).rejects.toThrow(/Invalid branch name/i);
  });

  it('4. rejects repositories with no discovered modules', async () => {
    const inspector = makeInspector({
      inspect: vi.fn().mockResolvedValue({
        name: 'empty',
        workspaceDir: '/tmp/empty',
        modules: [],
        originalSources: {},
      }),
    });

    await expect(
      buildPatrolRequestFromSubmission(
        {
          repositoryUrl: 'https://github.com/org/empty.git',
          branch: 'main',
          executionBudget: '30m',
        },
        inspector
      )
    ).rejects.toThrow(/No eligible modules/i);
  });

  it('5. rejects unsafe module paths (path traversal)', async () => {
    const inspector = makeInspector({
      inspect: vi.fn().mockResolvedValue({
        name: 'evil',
        workspaceDir: '/tmp/evil',
        modules: [{ id: 'bad', sourcePath: '../secrets.ts' }],
        originalSources: {},
      }),
    });

    await expect(
      buildPatrolRequestFromSubmission(
        {
          repositoryUrl: 'https://github.com/org/evil.git',
          branch: 'main',
          executionBudget: '30m',
        },
        inspector
      )
    ).rejects.toThrow(/Unsafe module path/i);
  });

  it('6. wraps repository preparation failures as RepositoryAdapterError', async () => {
    const inspector = makeInspector({
      inspect: vi.fn().mockRejectedValue(new Error('clone failed')),
    });

    await expect(
      buildPatrolRequestFromSubmission(
        {
          repositoryUrl: 'https://github.com/org/repo.git',
          branch: 'main',
          executionBudget: '30m',
        },
        inspector
      )
    ).rejects.toBeInstanceOf(RepositoryAdapterError);
  });
});
