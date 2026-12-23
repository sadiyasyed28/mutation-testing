import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPatrolServer } from '../src/api/server.js';
import { PatrolRunStore } from '../src/api/store.js';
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
      maxConcurrentRuns: 5,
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

  it('7. cancels an active run, ignores late results, and is idempotent on repeat cancel', async () => {
    let resolvePatrol!: (r: PatrolReport) => void;
    const base = await startServer({
      runPatrol: vi.fn().mockImplementation(
        () => new Promise<PatrolReport>((resolve) => { resolvePatrol = resolve; })
      ),
      generateRunId: () => 'run-cancel',
    });

    await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });

    const cancelRes = await fetch(`${base}/api/patrol/runs/run-cancel/cancel`, { method: 'POST' });
    expect(cancelRes.status).toBe(200);
    const data = (await cancelRes.json()) as { cancelled: boolean; status: string };
    expect(data.cancelled).toBe(true);
    expect(data.status).toBe('CANCELLED');

    // Repeated cancel is idempotent.
    const repeatRes = await fetch(`${base}/api/patrol/runs/run-cancel/cancel`, { method: 'POST' });
    expect(repeatRes.status).toBe(200);
    expect(((await repeatRes.json()) as { alreadyCancelled?: boolean }).alreadyCancelled).toBe(true);

    // Late async resolution must NOT overwrite CANCELLED with COMPLETED.
    resolvePatrol(makeFakeReport('run-cancel'));
    await new Promise((r) => setTimeout(r, 25));

    const statusRes = await fetch(`${base}/api/patrol/runs/run-cancel`);
    expect(((await statusRes.json()) as { status: string }).status).toBe('CANCELLED');
  });

  it('10. returns 409 when cancelling an already-completed run and 404 for unknown ID', async () => {
    const base = await startServer({
      runPatrol: vi.fn().mockImplementation(async (req) => makeFakeReport(req.runId)),
      generateRunId: () => 'run-done',
    });

    expect((await fetch(`${base}/api/patrol/runs/missing/cancel`, { method: 'POST' })).status).toBe(404);

    await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });
    await new Promise((r) => setTimeout(r, 25));

    const cancelDone = await fetch(`${base}/api/patrol/runs/run-done/cancel`, { method: 'POST' });
    expect(cancelDone.status).toBe(409);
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
    expect(preflight.headers.get('access-control-allow-headers')).toContain('Authorization');
  });

  it('11. requires Bearer token on /api/patrol/* while keeping /health public', async () => {
    const token = 'test-patrol-api-token-123456';
    const base = await startServer({ apiToken: token });

    expect((await fetch(`${base}/health`)).status).toBe(200);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    expect((await fetch(`${base}/api/patrol/runs`)).status).toBe(401);
    expect(
      (await fetch(`${base}/api/patrol/runs`, { headers: { Authorization: 'Bearer wrong-token' } })).status
    ).toBe(401);
    expect(
      (await fetch(`${base}/api/patrol/runs`, { headers: { Authorization: `Bearer ${token}` } })).status
    ).toBe(200);
  });

  it('12. enforces maxBodyBytes with HTTP 413', async () => {
    const base = await startServer({ maxBodyBytes: 64 });
    const res = await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pad: 'x'.repeat(200) }),
    });
    expect(res.status).toBe(413);
  });

  it('13. enforces MAX_CONCURRENT_RUNS with HTTP 429 and releases slot on completion', async () => {
    let resolveFirst!: (r: PatrolReport) => void;
    const base = await startServer({
      maxConcurrentRuns: 1,
      runPatrol: vi
        .fn()
        .mockImplementationOnce(() => new Promise<PatrolReport>((resolve) => { resolveFirst = resolve; }))
        .mockImplementationOnce(async (req) => makeFakeReport(req.runId)),
      generateRunId: (() => { let n = 0; return () => `conc-${++n}`; })(),
    });

    const first = await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });
    expect(first.status).toBe(202);

    const blocked = await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });
    expect(blocked.status).toBe(429);

    resolveFirst(makeFakeReport('conc-1'));
    await new Promise((r) => setTimeout(r, 25));

    const next = await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });
    expect(next.status).toBe(202);
  });

  it('14. enforces per-client rate limit with HTTP 429', async () => {
    const base = await startServer({
      maxConcurrentRuns: 5,
      rateLimitMaxRequests: 2,
      rateLimitWindowMs: 60_000,
      runPatrol: vi.fn().mockImplementation(async (req) => makeFakeReport(req.runId)),
    });

    const r1 = await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });
    const r2 = await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });
    const r3 = await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });
    expect(r1.status).toBe(202);
    expect(r2.status).toBe(202);
    expect(r3.status).toBe(429);
  });

  it('15. handles resume API: 404 unknown, 409 invalid state, 202 success, 409 duplicate, 429 concurrency', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const store = new PatrolRunStore(':memory:');
    store.createRun({
      runId: 'interrupted-1',
      moduleId: 'pricing',
      status: 'INTERRUPTED',
      stage: 'interrupted',
      createdAt: '2026-12-23T00:00:00.000Z',
      updatedAt: '2026-12-23T00:00:05.000Z',
      request: validBody,
    });
    store.createRun({
      runId: 'interrupted-2',
      moduleId: 'pricing',
      status: 'INTERRUPTED',
      stage: 'interrupted',
      createdAt: '2026-12-23T00:00:00.000Z',
      updatedAt: '2026-12-23T00:00:05.000Z',
      request: validBody,
    });
    store.createRun({
      runId: 'completed-1',
      moduleId: 'pricing',
      status: 'COMPLETED',
      stage: 'completed',
      createdAt: '2026-12-23T00:00:00.000Z',
      updatedAt: '2026-12-23T00:00:10.000Z',
      request: validBody,
    });
    store.createRun({
      runId: 'no-req-1',
      moduleId: 'pricing',
      status: 'INTERRUPTED',
      stage: 'interrupted',
      createdAt: '2026-12-23T00:00:00.000Z',
      updatedAt: '2026-12-23T00:00:05.000Z',
    });

    const base = await startServer({
      store,
      maxConcurrentRuns: 1,
      runPatrol: vi.fn().mockImplementation(async (req) => {
        await gate;
        return makeFakeReport(req.runId);
      }),
    });

    const r404 = await fetch(`${base}/api/patrol/runs/does-not-exist/resume`, { method: 'POST' });
    expect(r404.status).toBe(404);

    const r409Completed = await fetch(`${base}/api/patrol/runs/completed-1/resume`, { method: 'POST' });
    expect(r409Completed.status).toBe(409);

    const r409NoReq = await fetch(`${base}/api/patrol/runs/no-req-1/resume`, { method: 'POST' });
    expect(r409NoReq.status).toBe(409);

    const r202 = await fetch(`${base}/api/patrol/runs/interrupted-1/resume`, { method: 'POST' });
    expect(r202.status).toBe(202);
    expect(await r202.json()).toEqual({
      runId: 'interrupted-1',
      status: 'RUNNING',
      stage: 'running',
      resumed: true,
    });

    const r409Dup = await fetch(`${base}/api/patrol/runs/interrupted-1/resume`, { method: 'POST' });
    expect(r409Dup.status).toBe(409);

    const r429 = await fetch(`${base}/api/patrol/runs/interrupted-2/resume`, { method: 'POST' });
    expect(r429.status).toBe(429);

    release();
    await new Promise((r) => setTimeout(r, 40));
    expect(store.getRun('interrupted-1')?.status).toBe('COMPLETED');
  });

  it('16. persists FAILED status when resumed patrol execution throws', async () => {
    const store = new PatrolRunStore(':memory:');
    store.createRun({
      runId: 'interrupted-fail',
      moduleId: 'pricing',
      status: 'INTERRUPTED',
      stage: 'interrupted',
      createdAt: '2026-12-23T00:00:00.000Z',
      updatedAt: '2026-12-23T00:00:05.000Z',
      request: validBody,
    });

    const base = await startServer({
      store,
      runPatrol: vi.fn().mockRejectedValue(new Error('resumed boom')),
    });

    const r = await fetch(`${base}/api/patrol/runs/interrupted-fail/resume`, { method: 'POST' });
    expect(r.status).toBe(202);
    await new Promise((res) => setTimeout(res, 40));
    expect(store.getRun('interrupted-fail')?.status).toBe('FAILED');
    expect(store.getRun('interrupted-fail')?.errorMessage).toContain('resumed boom');
  });
});
