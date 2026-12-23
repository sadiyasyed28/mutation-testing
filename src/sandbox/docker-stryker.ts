import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  emptyMutationResult,
  parseMutationReport,
  type MutationResult,
} from '../adapters/stryker.js';
import { defaultDockerRunner, type DockerCommandRunner } from './docker-sandbox.js';

export interface DockerStrykerConfig {
  image?: string;
  cpuLimit?: string;
  memoryLimit?: string;
  pidsLimit?: number;
  nodeModulesVolume: string;
  configFile?: string;
  reportRelativePath?: string;
}

export interface DockerStrykerDeps {
  runDocker?: DockerCommandRunner;
  readReport?: (filePath: string) => Promise<string>;
  signal?: AbortSignal;
  now?: () => number;
}

const DEFAULT_IMAGE = 'node:22-alpine';
const DEFAULT_REPORT_REL = path.join('reports', 'mutation', 'mutation-report.json');

export function toContainerConfigPath(workspaceDir: string, configFile?: string): string | null {
  if (!configFile) return null;
  const isWin = /^[a-zA-Z]:[\\/]/.test(workspaceDir) || /^[a-zA-Z]:[\\/]/.test(configFile);
  const rel = (isWin ? path.win32.relative(workspaceDir, configFile) : path.relative(workspaceDir, configFile)).replace(
    /\\/g,
    '/'
  );
  if (rel.startsWith('..') || path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) {
    throw new Error(`Stryker config file must live inside workspaceDir: ${configFile}`);
  }
  return `/workspace/${rel}`;
}

export function buildDockerStrykerArgs(params: {
  workspaceDir: string;
  containerName: string;
  config: DockerStrykerConfig;
}): string[] {
  const { workspaceDir, containerName, config } = params;
  const image = config.image ?? DEFAULT_IMAGE;
  const containerConfig = toContainerConfigPath(workspaceDir, config.configFile);

  const strykerCmd = ['./node_modules/.bin/stryker', 'run'];
  if (containerConfig) {
    strykerCmd.push(containerConfig);
  }

  return [
    'run',
    '--rm',
    '--name',
    containerName,
    '--network=none',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges:true',
    `--cpus=${config.cpuLimit ?? '1'}`,
    `--memory=${config.memoryLimit ?? '1024m'}`,
    `--pids-limit=${config.pidsLimit ?? 256}`,
    '-v',
    `${workspaceDir}:/workspace:rw`,
    '-v',
    `${config.nodeModulesVolume}:/workspace/node_modules:ro`,
    '-w',
    '/workspace',
    image,
    ...strykerCmd,
  ];
}

export async function runStrykerInDocker(
  workspaceDir: string,
  timeBudgetMs: number,
  config: DockerStrykerConfig,
  deps: DockerStrykerDeps = {}
): Promise<MutationResult> {
  const runDocker = deps.runDocker ?? defaultDockerRunner;
  const readReport = deps.readReport ?? ((filePath: string) => readFile(filePath, 'utf-8'));
  const now = deps.now ?? Date.now;
  const startedAt = now();

  if (!config.nodeModulesVolume || config.nodeModulesVolume.trim().length === 0) {
    return emptyMutationResult(
      'FAILED',
      1,
      0,
      'Missing nodeModulesVolume for containerized Stryker execution'
    );
  }

  const containerName = `night-patrol-stryker-${randomUUID().slice(0, 12)}`;
  let args: string[];
  try {
    args = buildDockerStrykerArgs({ workspaceDir, containerName, config });
  } catch (err) {
    return emptyMutationResult(
      'FAILED',
      1,
      now() - startedAt,
      err instanceof Error ? err.message : String(err)
    );
  }

  const execRes = await runDocker(args, timeBudgetMs, deps.signal);
  if (execRes.aborted || deps.signal?.aborted) {
    await runDocker(['rm', '-f', containerName], 5_000).catch(() => undefined);
    return {
      ...emptyMutationResult('FAILED', 1, now() - startedAt, 'Containerized Stryker cancelled'),
      stdout: execRes.stdout,
      stderr: execRes.stderr,
    };
  }
  if (execRes.timedOut) {
    await runDocker(['rm', '-f', containerName], 5_000).catch(() => undefined);
  }

  const reportPath = path.join(workspaceDir, config.reportRelativePath ?? DEFAULT_REPORT_REL);
  let rawReport: string | null = null;
  try {
    rawReport = await readReport(reportPath);
  } catch {
    rawReport = null;
  }

  const durationMs = now() - startedAt;

  if (execRes.spawnError) {
    return {
      ...emptyMutationResult('FAILED', 1, durationMs, `Docker spawn failure: ${execRes.spawnError}`),
      reportPath,
      stdout: execRes.stdout,
      stderr: execRes.stderr,
    };
  }

  if (rawReport === null) {
    if (execRes.timedOut) {
      return {
        ...emptyMutationResult('TIMED_OUT', 1, durationMs, `Containerized Stryker timed out after ${timeBudgetMs}ms`),
        reportPath,
        stdout: execRes.stdout,
        stderr: execRes.stderr,
      };
    }
    return {
      ...emptyMutationResult(
        'FAILED',
        1,
        durationMs,
        `Missing Stryker JSON report (exit code: ${execRes.exitCode}): ${execRes.stderr.trim()}`
      ),
      reportPath,
      stdout: execRes.stdout,
      stderr: execRes.stderr,
    };
  }

  const parsed = parseMutationReport(rawReport);
  if (execRes.timedOut) {
    return {
      ...parsed,
      status: 'PARTIAL',
      isComplete: false,
      durationMs,
      reportPath,
      stdout: execRes.stdout,
      stderr: execRes.stderr,
      errors: parsed.errors + 1,
      errorMessage: 'Containerized Stryker timed out after writing a JSON report',
    };
  }

  if (execRes.exitCode !== 0) {
    return {
      ...parsed,
      status: 'PARTIAL',
      isComplete: false,
      durationMs,
      reportPath,
      stdout: execRes.stdout,
      stderr: execRes.stderr,
      errors: parsed.errors + 1,
      errorMessage: `Containerized Stryker exited with non-zero code ${execRes.exitCode}`,
    };
  }

  return {
    ...parsed,
    status: 'COMPLETED',
    isComplete: true,
    durationMs,
    reportPath,
    stdout: execRes.stdout,
    stderr: execRes.stderr,
  };
}
