import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PatrolRunStore } from '../src/api/store.js';
import type { PatrolReport } from '../src/orchestrator/patrol.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function makeTempDbPath(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'patrol-db-'));
  tempDirs.push(dir);
  return path.join(dir, 'patrol.sqlite');
}

function makeReport(runId: string): PatrolReport {
  return {
    runId,
    status: 'COMPLETED',
    startedAt: '2026-12-21T16:00:00.000Z',
    completedAt: '2026-12-21T16:00:05.000Z',
    durationMs: 5000,
    mutationResult: {
      status: 'COMPLETED',
      isComplete: true,
      durationMs: 1000,
      total: 10,
      killed: 8,
      survived: 2,
      timeout: 0,
      noCoverage: 0,
      errors: 0,
      mutationScore: 80,
      survivors: [],
    },
    executionPlan: {
      planId: `plan-${runId}`,
      createdAt: '2026-12-21T16:00:00.000Z',
      repository: { name: 'mutation-testing' },
      rankedModules: [],
      totalMutationBudgetMs: 60_000,
      allocatedBudgetMs: 0,
      estimatedExecutionLimits: { maxModules: 3, selectedModules: 0, minModuleBudgetMs: 5_000 },
      warnings: [],
      validation: { isValid: true, errors: [] },
    },
    handoff: {
      moduleId: 'pricing',
      totalSurvivors: 2,
      verifiableSurvivors: 2,
      accepted: 2,
      rejected: 0,
      unverifiable: 0,
      blocked: 0,
      failed: 0,
      results: [],
    },
    summary: {
      totalSurvivors: 2,
      verifiableSurvivors: 2,
      accepted: 2,
      rejected: 0,
      unverifiable: 0,
      blocked: 0,
      failed: 0,
    },
    warnings: [],
    errors: [],
  };
}

describe('PatrolRunStore (SQLite persistence)', () => {
  it('1. creates and retrieves a persisted run', async () => {
    const dbPath = await makeTempDbPath();
    const store = new PatrolRunStore(dbPath);
    store.createRun({
      runId: 'r-1',
      moduleId: 'pricing',
      status: 'RUNNING',
      stage: 'running',
      createdAt: '2026-12-21T16:00:00.000Z',
      updatedAt: '2026-12-21T16:00:00.000Z',
    });

    const loaded = store.getRun('r-1');
    expect(loaded?.runId).toBe('r-1');
    expect(loaded?.status).toBe('RUNNING');
    store.close();
  });

  it('2. updates a run from RUNNING to COMPLETED with report', async () => {
    const dbPath = await makeTempDbPath();
    const store = new PatrolRunStore(dbPath);
    store.createRun({
      runId: 'r-2',
      moduleId: 'pricing',
      status: 'RUNNING',
      stage: 'running',
      createdAt: '2026-12-21T16:00:00.000Z',
      updatedAt: '2026-12-21T16:00:00.000Z',
    });
    store.updateRun('r-2', {
      status: 'COMPLETED',
      stage: 'completed',
      updatedAt: '2026-12-21T16:00:05.000Z',
      report: makeReport('r-2'),
    });

    const loaded = store.getRun('r-2');
    expect(loaded?.status).toBe('COMPLETED');
    expect(loaded?.report?.mutationResult.mutationScore).toBe(80);
    store.close();
  });

  it('3. persists failed runs with redacted error messages', async () => {
    const dbPath = await makeTempDbPath();
    const store = new PatrolRunStore(dbPath);
    store.createRun({
      runId: 'r-3',
      moduleId: 'pricing',
      status: 'FAILED',
      stage: 'failed',
      createdAt: '2026-12-21T16:00:00.000Z',
      updatedAt: '2026-12-21T16:00:01.000Z',
      errorMessage: 'Auth error Bearer AIzaSyFakeKey12345',
    });

    const loaded = store.getRun('r-3');
    expect(loaded?.status).toBe('FAILED');
    expect(loaded?.errorMessage).not.toContain('AIzaSyFakeKey12345');
    store.close();
  });

  it('4. preserves runs and marks RUNNING runs INTERRUPTED after reopen', async () => {
    const dbPath = await makeTempDbPath();
    const store1 = new PatrolRunStore(dbPath);
    store1.createRun({
      runId: 'r-done',
      moduleId: 'pricing',
      status: 'COMPLETED',
      stage: 'completed',
      createdAt: '2026-12-21T16:00:00.000Z',
      updatedAt: '2026-12-21T16:00:05.000Z',
      report: makeReport('r-done'),
    });
    store1.createRun({
      runId: 'r-crash',
      moduleId: 'auth',
      status: 'RUNNING',
      stage: 'running',
      createdAt: '2026-12-21T16:01:00.000Z',
      updatedAt: '2026-12-21T16:01:00.000Z',
    });
    store1.close();

    // Simulate server restart.
    const store2 = new PatrolRunStore(dbPath);
    const interruptedCount = store2.markInterruptedRuns('2026-12-21T16:05:00.000Z');
    expect(interruptedCount).toBe(1);

    expect(store2.getRun('r-done')?.status).toBe('COMPLETED');
    expect(store2.getRun('r-crash')?.status).toBe('INTERRUPTED');
    expect(store2.getRun('r-crash')?.errorMessage).toMatch(/restarted/i);
    expect(store2.listRuns()).toHaveLength(2);
    store2.close();
  });

  it('5. returns null for unknown run IDs', () => {
    const store = new PatrolRunStore(':memory:');
    expect(store.getRun('does-not-exist')).toBeNull();
    expect(store.hasRun('does-not-exist')).toBe(false);
    store.close();
  });
});
