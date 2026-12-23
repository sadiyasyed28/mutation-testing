import { describe, expect, it } from 'vitest';
import { createPatrolServer } from '../src/api/server.js';

describe('live patrol heartbeats', () => {
  it('emits periodic heartbeats while running, persists to SQLite, and stops on completion', async () => {
    let finishRun!: () => void;
    const runGate = new Promise<void>((resolve) => {
      finishRun = resolve;
    });

    const { server, store } = createPatrolServer({
      dbPath: ':memory:',
      heartbeatIntervalMs: 25,
      runPatrol: async (req) => {
        await runGate;
        return {
          runId: req.runId,
          status: 'COMPLETED',
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          durationMs: 100,
          mutationResult: {
            status: 'COMPLETED',
            isComplete: true,
            durationMs: 10,
            total: 1,
            killed: 1,
            survived: 0,
            timeout: 0,
            noCoverage: 0,
            errors: 0,
            mutationScore: 100,
            survivors: [],
          },
          executionPlan: { repository: req.repository } as never,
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
        };
      },
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const startRes = await fetch(`${base}/api/patrol/runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repository: { name: 'repo', defaultBranch: 'main' },
          moduleId: 'pricing',
          modulePath: '.',
          modules: [],
          originalSources: {},
          strykerTimeBudgetMs: 1000,
          plannerConfig: {},
          testWriterConfig: { approvedTestWorkspace: 'test', tirion: { workspaceDir: '.' } },
          sandboxConfig: { approvedTestRoot: 'test' },
        }),
      });
      expect(startRes.status).toBe(202);
      const { runId } = (await startRes.json()) as { runId: string };

      await new Promise((r) => setTimeout(r, 90));
      const midHeartbeat = store.getRun(runId)?.lastHeartbeatAt;
      expect(midHeartbeat).toBeDefined();

      finishRun();
      await new Promise((r) => setTimeout(r, 50));
      const finalHeartbeat = store.getRun(runId)?.lastHeartbeatAt;
      expect(store.getRun(runId)?.status).toBe('COMPLETED');

      await new Promise((r) => setTimeout(r, 90));
      expect(store.getRun(runId)?.lastHeartbeatAt).toBe(finalHeartbeat);
    } finally {
      server.close();
      store.close();
    }
  });
});
