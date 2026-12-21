import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPatrolServer } from '../src/api/server.js';
import type { PatrolReport } from '../src/orchestrator/patrol.js';

const servers: Array<ReturnType<typeof createPatrolServer>['server']> = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (s) => new Promise<void>((resolve) => s.close(() => resolve()))
    )
  );
});

async function startServer(deps: Parameters<typeof createPatrolServer>[0] = {}) {
  const { server } = createPatrolServer(deps);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as AddressInfo).port;
  return `http://127.0.0.1:${port}`;
}

const validBody = {
  repository: { name: 'mutation-testing', branch: 'feature/core-engine' },
  moduleId: 'pricing',
  modulePath: '/repo/fixtures/pricing',
  modules: [{ id: 'pricing', sourcePath: 'src/discount.ts' }],
  originalSources: { 'src/discount.ts': 'export const x = 1;' },
  strykerTimeBudgetMs: 30_000,
  plannerConfig: { totalMutationBudgetMs: 60_000, maxModules: 3 },
  testWriterConfig: { tirion: { workspaceDir: '/repo' } },
  sandboxConfig: { approvedTestRoot: 'test' },
};

function makeFakeReport(runId: string): PatrolReport {
  return {
    runId,
    status: 'COMPLETED',
    startedAt: '2026-12-21T16:00:00.000Z',
    completedAt: '2026-12-21T16:00:01.000Z',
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
      planId: `plan-${runId}`,
      createdAt: '2026-12-21T16:00:00.000Z',
      repository: validBody.repository,
      rankedModules: [],
      totalMutationBudgetMs: 60_000,
      allocatedBudgetMs: 0,
      estimatedExecutionLimits: { maxModules: 3, selectedModules: 0, minModuleBudgetMs: 5_000 },
      warnings: [],
      validation: { isValid: true, errors: [] },
    },
    handoff: {
      moduleId: 'pricing',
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
  };
}

describe('Patrol HTTP API', () => {
  it('1. serves GET /health', async () => {
    const base = await startServer();
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { status: string };
    expect(data.status).toBe('ok');
  });

  it('2. submits patrol run, returns runId immediately, and retrieves completed result', async () => {
    const base = await startServer({
      runPatrol: vi.fn().mockImplementation(async (req) => makeFakeReport(req.runId)),
      generateRunId: () => 'run-abc',
    });

    const createRes = await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });
    expect(createRes.status).toBe(202);
    const created = (await createRes.json()) as { runId: string; status: string };
    expect(created.runId).toBe('run-abc');
    expect(created.status).toBe('RUNNING');

    await new Promise((r) => setTimeout(r, 25));

    const statusRes = await fetch(`${base}/api/patrol/runs/run-abc`);
    expect(statusRes.status).toBe(200);
    expect(((await statusRes.json()) as { status: string }).status).toBe('COMPLETED');

    const resultRes = await fetch(`${base}/api/patrol/runs/run-abc/result`);
    expect(resultRes.status).toBe(200);
    expect(((await resultRes.json()) as PatrolReport).runId).toBe('run-abc');
  });

  it('3. handles invalid request bodies with HTTP 400', async () => {
    const base = await startServer();
    const res = await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ moduleId: 'missing-fields' }),
    });
    expect(res.status).toBe(400);
  });

  it('4. returns 404 for unknown run IDs', async () => {
    const base = await startServer();
    expect((await fetch(`${base}/api/patrol/runs/nope`)).status).toBe(404);
    expect((await fetch(`${base}/api/patrol/runs/nope/result`)).status).toBe(404);
  });

  it('5. handles failed patrol execution and redacts secrets', async () => {
    const base = await startServer({
      runPatrol: vi.fn().mockRejectedValue(new Error('Failed with Bearer AIzaSySecret12345')),
      generateRunId: () => 'run-fail',
    });

    await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });

    await new Promise((r) => setTimeout(r, 25));

    const statusRes = await fetch(`${base}/api/patrol/runs/run-fail`);
    const data = (await statusRes.json()) as { status: string; errorMessage: string };
    expect(data.status).toBe('FAILED');
    expect(data.errorMessage).not.toContain('AIzaSySecret12345');
  });

  it('6. handles concurrent submissions and lists all runs', async () => {
    let i = 0;
    const base = await startServer({
      runPatrol: vi.fn().mockImplementation(async (req) => makeFakeReport(req.runId)),
      generateRunId: () => `run-${++i}`,
    });

    await Promise.all([
      fetch(`${base}/api/patrol/runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validBody),
      }),
      fetch(`${base}/api/patrol/runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validBody),
      }),
    ]);

    const listRes = await fetch(`${base}/api/patrol/runs`);
    const listData = (await listRes.json()) as { runs: Array<{ runId: string }> };
    expect(listData.runs).toHaveLength(2);
  });

  it('7. honestly returns 501 for cancel when safe cancellation is unsupported', async () => {
    const base = await startServer({
      runPatrol: vi.fn().mockImplementation(async (req) => makeFakeReport(req.runId)),
      generateRunId: () => 'run-cancel',
    });

    await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });

    const cancelRes = await fetch(`${base}/api/patrol/runs/run-cancel/cancel`, { method: 'POST' });
    expect(cancelRes.status).toBe(501);
    const data = (await cancelRes.json()) as { cancelled: boolean; supported: boolean };
    expect(data.cancelled).toBe(false);
    expect(data.supported).toBe(false);
  });

  it('8. serves GET /api/health with the same contract as GET /health', async () => {
    const base = await startServer();
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { status: string }).status).toBe('ok');
  });

  it('9. applies CORS headers only for configured origins and handles OPTIONS preflight', async () => {
    const base = await startServer({ corsOrigin: 'http://localhost:5173' });

    const allowed = await fetch(`${base}/api/health`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(allowed.headers.get('access-control-allow-methods')).toContain('OPTIONS');

    const disallowed = await fetch(`${base}/api/health`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(disallowed.headers.get('access-control-allow-origin')).toBeNull();

    const preflight = await fetch(`${base}/api/patrol/runs`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(preflight.headers.get('access-control-allow-headers')).toContain('Content-Type');
  });
});
