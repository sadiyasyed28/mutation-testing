import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultGitRunner, GitRepositoryInspector, type GitCommandRunner } from '../src/api/git-inspector.js';
import { createPatrolServer } from '../src/api/server.js';
import { RepositoryAdapterError } from '../src/api/repo-adapter.js';
import type { PatrolReport } from '../src/orchestrator/patrol.js';

const cleanupDirs: string[] = [];

afterEach(async () => {
  await Promise.all(cleanupDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe('GitRepositoryInspector', () => {
  it('1. performs shallow clone with hooks disabled, discovers real files, and keeps workspace alive', async () => {
    let capturedArgs: string[] = [];
    const runGit: GitCommandRunner = vi.fn().mockImplementation(async (args) => {
      capturedArgs = args;
      const targetDir = args[args.length - 1]!;
      cleanupDirs.push(targetDir);
      await mkdir(path.join(targetDir, 'src'), { recursive: true });
      await writeFile(path.join(targetDir, 'src', 'discount.ts'), 'export const x = 1;', 'utf-8');
      await writeFile(path.join(targetDir, 'src', 'discount.test.ts'), 'it("skip", () => {});', 'utf-8');
      return { exitCode: 0, timedOut: false, stderr: '' };
    });

    const inspector = new GitRepositoryInspector({}, { runGit });
    const inspected = await inspector.inspect(
      'https://github.com/sadiyasyed28/mutation-testing.git',
      'feature/core-engine'
    );

    expect(capturedArgs).toContain('--depth');
    expect(capturedArgs).toContain('--single-branch');
    expect(capturedArgs).toContain('--branch');
    expect(capturedArgs).toContain('feature/core-engine');
    expect(capturedArgs.some((a) => a.startsWith('core.hooksPath='))).toBe(true);
    expect(inspected.name).toBe('mutation-testing');
    expect(inspected.modules).toHaveLength(1);
    expect(inspected.modules[0]?.sourcePath).toBe('src/discount.ts');
    expect(inspected.originalSources['src/discount.ts']).toBe('export const x = 1;');
    await expect(access(inspected.workspaceDir)).resolves.toBeUndefined();
  });

  it('2. cleans up temp workspace on clone failure (branch not found)', async () => {
    let targetDir = '';
    const runGit: GitCommandRunner = vi.fn().mockImplementation(async (args) => {
      targetDir = args[args.length - 1]!;
      return { exitCode: 128, timedOut: false, stderr: 'Remote branch nope not found' };
    });

    const inspector = new GitRepositoryInspector({}, { runGit });
    await expect(
      inspector.inspect('https://github.com/org/repo.git', 'nope')
    ).rejects.toThrow(/Remote branch nope not found/i);

    await expect(access(targetDir)).rejects.toThrow();
  });

  it('3. cleans up temp workspace on clone timeout', async () => {
    let targetDir = '';
    const runGit: GitCommandRunner = vi.fn().mockImplementation(async (args) => {
      targetDir = args[args.length - 1]!;
      return { exitCode: null, timedOut: true, stderr: '' };
    });

    const inspector = new GitRepositoryInspector({ cloneTimeoutMs: 50 }, { runGit });
    await expect(
      inspector.inspect('https://github.com/org/repo.git', 'main')
    ).rejects.toThrow(/timed out/i);

    await expect(access(targetDir)).rejects.toThrow();
  });

  it('4. rejects and cleans up repositories with no supported source files', async () => {
    let targetDir = '';
    const runGit: GitCommandRunner = vi.fn().mockImplementation(async (args) => {
      targetDir = args[args.length - 1]!;
      await writeFile(path.join(targetDir, 'README.md'), '# hello', 'utf-8');
      return { exitCode: 0, timedOut: false, stderr: '' };
    });

    const inspector = new GitRepositoryInspector({}, { runGit });
    await expect(
      inspector.inspect('https://github.com/org/docs-only.git', 'main')
    ).rejects.toBeInstanceOf(RepositoryAdapterError);

    await expect(access(targetDir)).rejects.toThrow();
  });

  it('5. wires frontend repositoryUrl submission into POST /api/patrol/runs', async () => {
    const runPatrol = vi.fn().mockImplementation(async (req): Promise<PatrolReport> => ({
      runId: req.runId,
      status: 'COMPLETED',
      startedAt: '2026-12-22T00:00:00.000Z',
      completedAt: '2026-12-22T00:00:01.000Z',
      durationMs: 1000,
      mutationResult: {
        status: 'COMPLETED',
        isComplete: true,
        durationMs: 500,
        total: 1,
        killed: 1,
        survived: 0,
        timeout: 0,
        noCoverage: 0,
        errors: 0,
        mutationScore: 100,
        survivors: [],
      },
      executionPlan: {
        planId: 'p1',
        createdAt: '2026-12-22T00:00:00.000Z',
        repository: req.repository,
        rankedModules: [],
        totalMutationBudgetMs: 1800000,
        allocatedBudgetMs: 0,
        estimatedExecutionLimits: { maxModules: 1, selectedModules: 0, minModuleBudgetMs: 5000 },
        warnings: [],
        validation: { isValid: true, errors: [] },
      },
      handoff: {
        moduleId: req.moduleId,
        totalSurvivors: 0,
        verifiableSurvivors: 0,
        accepted: 0,
        rejected: 0,
        unverifiable: 0,
        blocked: 0,
        failed: 0,
        results: [],
      },
      summary: {
        totalSurvivors: 0,
        verifiableSurvivors: 0,
        accepted: 0,
        rejected: 0,
        unverifiable: 0,
        blocked: 0,
        failed: 0,
      },
      warnings: [],
      errors: [],
    }));

    const { server } = createPatrolServer({
      generateRunId: () => 'run-repo-1',
      runPatrol,
      repositoryInspector: {
        inspect: vi.fn().mockResolvedValue({
          name: 'demo',
          workspaceDir: '/tmp/demo-ws',
          modules: [{ id: 'src_index', sourcePath: 'src/index.ts' }],
          originalSources: { 'src/index.ts': 'export const ok = true;' },
        }),
      },
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    try {
      const port = (server.address() as AddressInfo).port;
      const res = await fetch(`http://127.0.0.1:${port}/api/patrol/runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repositoryUrl: 'https://github.com/org/demo.git',
          branch: 'main',
          executionBudget: '30m',
        }),
      });
      expect(res.status).toBe(202);
      const data = (await res.json()) as { runId: string; status: string };
      expect(data.runId).toBe('run-repo-1');
      expect(data.status).toBe('RUNNING');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('executes defaultGitRunner for --version and returns exit code', async () => {
    const res = await defaultGitRunner(['--version'], 10_000);
    expect(res.exitCode).toBe(0);
    expect(res.timedOut).toBe(false);
  });
});
