import { access, mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPatrolServer } from '../src/api/server.js';
import { PatrolRunStore } from '../src/api/store.js';
import type { PatrolReport } from '../src/orchestrator/patrol.js';

const tempDirs: string[] = [];
const openServers: Array<ReturnType<typeof createPatrolServer>['server']> = [];

afterEach(async () => {
  await Promise.all(
    openServers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve())))
  );
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function makeTempDbPath(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'patrol-life-'));
  tempDirs.push(dir);
  return path.join(dir, 'patrol.sqlite');
}

async function start(deps: Parameters<typeof createPatrolServer>[0]) {
  const instance = createPatrolServer(deps);
  openServers.push(instance.server);
  await new Promise<void>((resolve) => instance.server.listen(0, '127.0.0.1', () => resolve()));
  const port = (instance.server.address() as AddressInfo).port;
  return { base: `http://127.0.0.1:${port}`, ...instance };
}

function makeReport(runId: string): PatrolReport {
  return {
    runId,
    status: 'COMPLETED',
    startedAt: '2026-12-22T00:00:00.000Z',
    completedAt: '2026-12-22T00:00:02.000Z',
    durationMs: 2000,
    mutationResult: {
      status: 'COMPLETED',
      isComplete: true,
      durationMs: 1000,
      total: 10,
      killed: 9,
      survived: 1,
      timeout: 0,
      noCoverage: 0,
      errors: 0,
      mutationScore: 90,
      survivors: [],
    },
    executionPlan: {
      planId: `plan-${runId}`,
      createdAt: '2026-12-22T00:00:00.000Z',
      repository: { name: 'demo', branch: 'main' },
      rankedModules: [],
      totalMutationBudgetMs: 1_800_000,
      allocatedBudgetMs: 0,
      estimatedExecutionLimits: { maxModules: 1, selectedModules: 0, minModuleBudgetMs: 5_000 },
      warnings: [],
      validation: { isValid: true, errors: [] },
    },
    handoff: {
      moduleId: 'src_index',
      totalSurvivors: 1,
      verifiableSurvivors: 1,
      accepted: 1,
      rejected: 0,
      unverifiable: 0,
      blocked: 0,
      failed: 0,
      results: [],
    },
    summary: {
      totalSurvivors: 1,
      verifiableSurvivors: 1,
      accepted: 1,
      rejected: 0,
      unverifiable: 0,
      blocked: 0,
      failed: 0,
    },
    warnings: [],
    errors: [],
  };
}

describe('Patrol HTTP API & Persistence Lifecycle Integration', () => {
  it('1-4. persists repository submission, serves status, report, and list', async () => {
    const dbPath = await makeTempDbPath();
    const managedWs = await mkdtemp(path.join(os.tmpdir(), 'night-patrol-repo-'));
    const { base, store } = await start({
      dbPath,
      generateRunId: () => 'life-1',
      repositoryInspector: {
        inspect: vi.fn().mockResolvedValue({
          name: 'demo',
          workspaceDir: managedWs,
          modules: [{ id: 'src_index', sourcePath: 'src/index.ts' }],
          originalSources: { 'src/index.ts': 'export const ok = true;' },
        }),
      },
      runPatrol: vi.fn().mockImplementation(async (req) => makeReport(req.runId)),
    });

    const postRes = await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repositoryUrl: 'https://github.com/org/demo.git',
        branch: 'main',
        executionBudget: '30m',
      }),
    });
    expect(postRes.status).toBe(202);
    expect(((await postRes.json()) as { runId: string }).runId).toBe('life-1');

    await new Promise((r) => setTimeout(r, 40));

    const statusRes = await fetch(`${base}/api/patrol/runs/life-1`);
    expect(statusRes.status).toBe(200);
    expect(((await statusRes.json()) as { status: string }).status).toBe('COMPLETED');

    const resultRes = await fetch(`${base}/api/patrol/runs/life-1/result`);
    expect(resultRes.status).toBe(200);
    expect(((await resultRes.json()) as PatrolReport).mutationResult.mutationScore).toBe(90);

    const listRes = await fetch(`${base}/api/patrol/runs`);
    expect(((await listRes.json()) as { runs: unknown[] }).runs).toHaveLength(1);

    // 7. Managed temporary workspace is cleaned up after execution.
    await expect(access(managedWs)).rejects.toThrow();
    store.close();
  });

  it('5-6. preserves completed history and marks RUNNING runs INTERRUPTED across server restart', async () => {
    const dbPath = await makeTempDbPath();
    const s1 = new PatrolRunStore(dbPath);
    s1.createRun({
      runId: 'done-1',
      moduleId: 'pricing',
      status: 'COMPLETED',
      stage: 'completed',
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:02.000Z',
      report: makeReport('done-1'),
    });
    s1.createRun({
      runId: 'mid-1',
      moduleId: 'auth',
      status: 'RUNNING',
      stage: 'running',
      createdAt: '2026-12-22T00:01:00.000Z',
      updatedAt: '2026-12-22T00:01:00.000Z',
    });
    s1.close();

    const runPatrol = vi.fn();
    const { base, store } = await start({ dbPath, runPatrol });

    expect(runPatrol).not.toHaveBeenCalled();

    const doneRes = await fetch(`${base}/api/patrol/runs/done-1`);
    expect(((await doneRes.json()) as { status: string }).status).toBe('COMPLETED');

    const midRes = await fetch(`${base}/api/patrol/runs/mid-1`);
    const midData = (await midRes.json()) as { status: string; errorMessage: string };
    expect(midData.status).toBe('INTERRUPTED');
    expect(midData.errorMessage).toMatch(/restarted/i);
    store.close();
  });

  it('7. cleans up managed workspace on execution failure', async () => {
    const dbPath = await makeTempDbPath();
    const managedWs = await mkdtemp(path.join(os.tmpdir(), 'night-patrol-repo-'));
    const { base, store } = await start({
      dbPath,
      generateRunId: () => 'fail-ws',
      repositoryInspector: {
        inspect: vi.fn().mockResolvedValue({
          name: 'demo',
          workspaceDir: managedWs,
          modules: [{ id: 'src_index', sourcePath: 'src/index.ts' }],
          originalSources: { 'src/index.ts': 'export const ok = true;' },
        }),
      },
      runPatrol: vi.fn().mockRejectedValue(new Error('patrol boom')),
    });

    const postRes = await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repositoryUrl: 'https://github.com/org/demo.git',
        branch: 'main',
        executionBudget: '30m',
      }),
    });
    expect(postRes.status).toBe(202);

    await new Promise((r) => setTimeout(r, 40));

    const statusRes = await fetch(`${base}/api/patrol/runs/fail-ws`);
    expect(((await statusRes.json()) as { status: string }).status).toBe('FAILED');
    await expect(access(managedWs)).rejects.toThrow();
    store.close();
  });
});
