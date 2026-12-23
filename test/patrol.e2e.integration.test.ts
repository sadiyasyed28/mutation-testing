import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MutationResult } from '../src/adapters/stryker.js';
import { runMutation } from '../src/adapters/stryker.js';
import type { TestGenerationResult } from '../src/adapters/tirion.js';
import { createPatrolServer } from '../src/api/server.js';
import type { PatrolReport } from '../src/orchestrator/patrol.js';
import { DockerSandboxRunner } from '../src/sandbox/docker-sandbox.js';

function isDockerAvailable(): boolean {
  try {
    execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const tempDirs: string[] = [];
const openServers: Array<ReturnType<typeof createPatrolServer>['server']> = [];

afterEach(async () => {
  await Promise.all(
    openServers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve())))
  );
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

const describeDocker = isDockerAvailable() ? describe : describe.skip;

const originalSource = [
  'export function calculateDiscount(price, percentage) {',
  '  if (price < 0 || percentage < 0) {',
  '    throw new Error("negative");',
  '  }',
  '  return price - (price * percentage) / 100;',
  '}',
].join('\n');

const candidateCode = [
  'import assert from "node:assert/strict";',
  'import { calculateDiscount } from "../src/discount.mjs";',
  'assert.equal(calculateDiscount(0, 10), 0);',
  'console.log("candidate-verified");',
].join('\n');

describeDocker('Patrol End-to-End Integration (real Docker sandbox + API + SQLite)', () => {
  it('runs real orchestrator, planner, handoff, verifier, DockerSandboxRunner, and SQLite API', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'patrol-e2e-'));
    tempDirs.push(dir);
    const dbPath = path.join(dir, 'patrol.sqlite');

    const sandboxRunner = new DockerSandboxRunner({
      image: 'node:22-alpine',
      testCommand: ['node', 'test/discount.boundary.test.mjs'],
      regressionCommand: ['node', 'test/discount.boundary.test.mjs'],
    });

    const injectedMutationResult: MutationResult = {
      status: 'COMPLETED',
      isComplete: true,
      durationMs: 250,
      total: 1,
      killed: 0,
      survived: 1,
      timeout: 0,
      noCoverage: 0,
      errors: 0,
      mutationScore: 0,
      survivors: [
        {
          id: 'e2e-m1',
          file: 'src/discount.mjs',
          line: 2,
          mutator: 'EqualityOperator',
          status: 'Survived',
          replacement: '<=',
          location: { start: { line: 2, column: 13 }, end: { line: 2, column: 14 } },
        },
      ],
    };

    const injectedGenerator = vi.fn().mockResolvedValue({
      status: 'COMPLETED',
      durationMs: 10,
      exitCode: 0,
      generatedTests: {
        testFilePath: 'test/discount.boundary.test.mjs',
        code: candidateCode,
        explanation: 'Protects price === 0 boundary',
      },
      stdout: JSON.stringify({ final_text: candidateCode }),
      stderr: '',
      isValid: true,
      validationErrors: [],
    } satisfies TestGenerationResult);

    const { server, store } = createPatrolServer({
      dbPath,
      generateRunId: () => 'e2e-run-1',
      patrolDeps: {
        runStryker: vi.fn().mockResolvedValue(injectedMutationResult),
        generateTestsFn: injectedGenerator,
        sandboxRunner,
      },
    });
    openServers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      const postRes = await fetch(`${base}/api/patrol/runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repository: { name: 'e2e-pricing', branch: 'feature/core-engine' },
          moduleId: 'pricing',
          modulePath: dir,
          modules: [{ id: 'pricing', sourcePath: 'src/discount.mjs', testPaths: ['test/discount.boundary.test.mjs'] }],
          originalSources: { 'src/discount.mjs': originalSource },
          strykerTimeBudgetMs: 30_000,
          plannerConfig: { totalMutationBudgetMs: 60_000, maxModules: 1, minModuleBudgetMs: 5_000 },
          testWriterConfig: { tirion: { workspaceDir: dir, approvedTestRoot: 'test' } },
          sandboxConfig: { approvedTestRoot: 'test', timeoutMs: 20_000 },
        }),
      });
      expect(postRes.status).toBe(202);

      // Poll until terminal state (Docker runs 3 sequential container invocations).
      let statusData: { status: string } = { status: 'RUNNING' };
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const sr = await fetch(`${base}/api/patrol/runs/e2e-run-1`);
        statusData = (await sr.json()) as { status: string };
        if (statusData.status !== 'RUNNING') break;
      }

      expect(statusData.status).toBe('COMPLETED');
      expect(injectedGenerator).toHaveBeenCalledTimes(1);

      const reportRes = await fetch(`${base}/api/patrol/runs/e2e-run-1/result`);
      expect(reportRes.status).toBe(200);
      const report = (await reportRes.json()) as PatrolReport;

      expect(report.runId).toBe('e2e-run-1');
      expect(report.summary.accepted).toBe(1);
      expect(report.handoff.results[0]?.baselinePassed).toBe(true);
      expect(report.handoff.results[0]?.mutantKilled).toBe(true);
      expect(report.handoff.results[0]?.regressionPassed).toBe(true);
    } finally {
      store.close();
    }
  }, 60_000);

  it('runs real Stryker adapter against fixtures/pricing through the patrol pipeline', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'patrol-stryker-e2e-'));
    tempDirs.push(dir);
    const dbPath = path.join(dir, 'patrol.sqlite');
    const fixturePath = path.resolve('fixtures/pricing');

    const realStrykerResult = await runMutation(fixturePath, 60_000, {
      reportRelativePath: path.join('reports', 'mutation', 'mutation-report.json'),
    });

    expect(realStrykerResult.status).toBe('COMPLETED');
    expect(realStrykerResult.total).toBeGreaterThan(0);
    expect(realStrykerResult.survived).toBeGreaterThan(0);
    expect(realStrykerResult.mutationScore).toBe(75);
    expect(realStrykerResult.survivors.length).toBeGreaterThan(0);

    const { server, store } = createPatrolServer({
      dbPath,
      generateRunId: () => 'e2e-stryker-1',
      patrolDeps: {
        runStryker: async () => realStrykerResult,
        generateTestsFn: vi.fn().mockResolvedValue({
          status: 'FAILED',
          durationMs: 10,
          exitCode: 1,
          generatedTests: null,
          stdout: '',
          stderr: 'injected generator skipped (no live AI)',
          isValid: false,
          validationErrors: ['injected'],
          errorMessage: 'injected generator skipped (no live AI)',
        } satisfies TestGenerationResult),
      },
    });
    openServers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      const postRes = await fetch(`${base}/api/patrol/runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repository: { name: 'pricing-fixture', branch: 'feature/core-engine' },
          moduleId: 'pricing',
          modulePath: fixturePath,
          modules: [{ id: 'pricing', sourcePath: 'src/discount.ts', testPaths: ['test/discount.test.ts'] }],
          originalSources: {
            'src/discount.ts': [
              'export function calculateDiscount(price: number, percentage: number): number {',
              '  if (price < 0 || percentage < 0) {',
              "    throw new Error('Price and percentage must be non-negative');",
              '  }',
              '  if (percentage > 100) {',
              '    return 0;',
              '  }',
              '  return price - (price * percentage) / 100;',
              '}',
            ].join('\n'),
          },
          strykerTimeBudgetMs: 60_000,
          plannerConfig: { totalMutationBudgetMs: 60_000, maxModules: 1, minModuleBudgetMs: 5_000 },
          testWriterConfig: { tirion: { workspaceDir: fixturePath, approvedTestRoot: 'test' } },
          sandboxConfig: { approvedTestRoot: 'test', timeoutMs: 20_000 },
        }),
      });
      expect(postRes.status).toBe(202);

      let statusData: { status: string } = { status: 'RUNNING' };
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 250));
        const sr = await fetch(`${base}/api/patrol/runs/e2e-stryker-1`);
        statusData = (await sr.json()) as { status: string };
        if (statusData.status !== 'RUNNING') break;
      }

      expect(statusData.status).toBe('PARTIAL');
      const reportRes = await fetch(`${base}/api/patrol/runs/e2e-stryker-1/result`);
      expect(reportRes.status).toBe(200);
      const report = (await reportRes.json()) as PatrolReport;
      expect(report.mutationResult.total).toBe(realStrykerResult.total);
      expect(report.mutationResult.survived).toBe(realStrykerResult.survived);
      expect(report.mutationResult.mutationScore).toBe(75);
    } finally {
      store.close();
    }
  }, 120_000);
});
