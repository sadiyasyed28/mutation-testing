import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadCheckpoint, runCheckpointedWorkflow } from '../src/orchestrator/omega-workflow.js';
import { runNightPatrol } from '../src/orchestrator/patrol.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe('Omega integration in runNightPatrol', () => {
  it('writes durable checkpoint tied to runId when checkpointPath is provided', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'omega-int-'));
    tempDirs.push(dir);
    const checkpointPath = path.join(dir, 'checkpoint.json');

    const report = await runNightPatrol(
      {
        runId: 'patrol-omega-1',
        repository: { name: 'repo', defaultBranch: 'main' },
        moduleId: 'pricing',
        modulePath: dir,
        modules: [{ id: 'pricing', name: 'pricing', path: 'src', testFiles: [] }],
        originalSources: { 'src/discount.ts': 'export const x = 1;' },
        strykerTimeBudgetMs: 1000,
        plannerConfig: {},
        testWriterConfig: { approvedTestWorkspace: 'test', tirion: { workspaceDir: dir } },
        sandboxConfig: { approvedTestRoot: 'test' },
        checkpointPath,
      },
      {
        runStryker: async () => ({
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
        }),
      }
    );

    expect(report.checkpoint).toBeDefined();
    expect(report.checkpoint?.runId).toBe('patrol-omega-1');
    const saved = await loadCheckpoint(checkpointPath);
    expect(saved?.runId).toBe('patrol-omega-1');
    expect(saved?.modules.pricing?.state).toBe('rejected');
  });

  it('skips completed modules and retries interrupted ones on resume', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'omega-int-'));
    tempDirs.push(dir);
    const checkpointPath = path.join(dir, 'resume.json');
    const controller = new AbortController();

    await runCheckpointedWorkflow({
      runId: 'patrol-resume-1',
      moduleIds: ['pricing', 'billing'],
      checkpointPath,
      signal: controller.signal,
      handlers: {
        mutate: async (id) => {
          if (id === 'billing') controller.abort();
          return { ok: true };
        },
        writeTests: async () => ({ ok: true }),
        verify: async () => ({ accepted: true }),
      },
    });

    const mutateSpy = vi.fn().mockResolvedValue({ ok: true });
    const resumed = await runCheckpointedWorkflow({
      runId: 'patrol-resume-1',
      moduleIds: ['pricing', 'billing'],
      checkpointPath,
      handlers: {
        mutate: mutateSpy,
        writeTests: async () => ({ ok: true }),
        verify: async () => ({ accepted: true }),
      },
    });

    expect(resumed.resumed).toBe(true);
    expect(mutateSpy).toHaveBeenCalledTimes(1);
    expect(mutateSpy).toHaveBeenCalledWith('billing');
    expect(resumed.completedModules).toEqual(['pricing', 'billing']);
  });
});
