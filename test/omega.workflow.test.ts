import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCheckpointedWorkflow } from '../src/orchestrator/omega-workflow.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe('Checkpointed Workflow Orchestration', () => {
  it('1. executes all modules and persists terminal states', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'omega-wf-'));
    tempDirs.push(dir);
    const checkpointPath = path.join(dir, 'checkpoint.json');

    const res = await runCheckpointedWorkflow({
      runId: 'run-1',
      moduleIds: ['pricing', 'auth'],
      checkpointPath,
      handlers: {
        mutate: vi.fn().mockResolvedValue({ ok: true }),
        writeTests: vi.fn().mockResolvedValue({ ok: true }),
        verify: vi
          .fn()
          .mockResolvedValueOnce({ accepted: true })
          .mockResolvedValueOnce({ accepted: false, error: 'Undetected' }),
      },
    });

    expect(res.resumed).toBe(false);
    expect(res.modules.pricing?.state).toBe('accepted');
    expect(res.modules.auth?.state).toBe('rejected');
    expect(res.completedModules).toEqual(['pricing', 'auth']);
  });

  it('2. resumes from checkpoint after interruption without repeating completed modules', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'omega-wf-'));
    tempDirs.push(dir);
    const checkpointPath = path.join(dir, 'checkpoint.json');
    const controller = new AbortController();

    const mutate1 = vi.fn().mockImplementation(async (id: string) => {
      if (id === 'auth') {
        controller.abort();
      }
      return { ok: true };
    });

    const firstRun = await runCheckpointedWorkflow({
      runId: 'run-2',
      moduleIds: ['pricing', 'auth'],
      checkpointPath,
      signal: controller.signal,
      handlers: {
        mutate: mutate1,
        writeTests: vi.fn().mockResolvedValue({ ok: true }),
        verify: vi.fn().mockResolvedValue({ accepted: true }),
      },
    });

    expect(firstRun.interrupted).toBe(true);
    expect(firstRun.modules.pricing?.state).toBe('accepted');
    expect(firstRun.modules.auth?.state).toBe('mutating');

    const mutate2 = vi.fn().mockResolvedValue({ ok: true });
    const resumedRun = await runCheckpointedWorkflow({
      runId: 'run-2',
      moduleIds: ['pricing', 'auth'],
      checkpointPath,
      handlers: {
        mutate: mutate2,
        writeTests: vi.fn().mockResolvedValue({ ok: true }),
        verify: vi.fn().mockResolvedValue({ accepted: true }),
      },
    });

    expect(resumedRun.resumed).toBe(true);
    expect(mutate2).toHaveBeenCalledTimes(1);
    expect(mutate2).toHaveBeenCalledWith('auth');
    expect(resumedRun.modules.auth?.state).toBe('accepted');
  });
});
