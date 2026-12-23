import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { defaultDockerRunner, type DockerCommandRunner } from './docker-sandbox.js';

export type DetectedPackageManager = 'npm' | 'yarn' | 'pnpm' | 'unknown';

export interface RepoInspectionSummary {
  packageManager: DetectedPackageManager;
  hasLockfile: boolean;
  hasTestScript: boolean;
  testRunner: 'vitest' | 'jest' | 'command';
  existingStrykerConfig: string | null;
}

export interface RepoPrepConfig {
  image?: string;
  installTimeoutMs?: number;
  cpuLimit?: string;
  memoryLimit?: string;
  pidsLimit?: number;
  targetMutatePath?: string;
}

export interface RepoPrepDeps {
  runDocker?: DockerCommandRunner;
  signal?: AbortSignal;
  now?: () => number;
}

export interface RepoPrepResult {
  status: 'READY' | 'FAILED';
  strykerConfigPath?: string;
  nodeModulesVolume?: string;
  generatedConfig: boolean;
  inspection: RepoInspectionSummary;
  durationMs: number;
  errorMessage?: string;
}

export async function cleanupNodeModulesVolume(
  volumeName: string,
  runDocker: DockerCommandRunner = defaultDockerRunner
): Promise<boolean> {
  if (!volumeName.startsWith('night-patrol-nm-')) {
    return false;
  }
  const res = await runDocker(['volume', 'rm', '-f', volumeName], 10_000).catch(() => ({
    exitCode: 1,
    stdout: '',
    stderr: '',
    timedOut: false,
  }));
  return res.exitCode === 0;
}

const DEFAULT_IMAGE = 'node:22-alpine';

export async function inspectNodeRepository(workspaceDir: string): Promise<RepoInspectionSummary> {
  const pkgPath = path.join(workspaceDir, 'package.json');
  if (!existsSync(pkgPath)) {
    throw new Error('Missing package.json in repository root');
  }

  const pkg = JSON.parse(await readFile(pkgPath, 'utf-8')) as {
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };

  const hasNpmLock = existsSync(path.join(workspaceDir, 'package-lock.json'));
  const hasYarnLock = existsSync(path.join(workspaceDir, 'yarn.lock'));
  const hasPnpmLock = existsSync(path.join(workspaceDir, 'pnpm-lock.yaml'));

  let packageManager: DetectedPackageManager = 'unknown';
  let hasLockfile = false;
  if (hasNpmLock) {
    packageManager = 'npm';
    hasLockfile = true;
  } else if (hasYarnLock) {
    packageManager = 'yarn';
    hasLockfile = true;
  } else if (hasPnpmLock) {
    packageManager = 'pnpm';
    hasLockfile = true;
  }

  const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  const testRunner: 'vitest' | 'jest' | 'command' = allDeps.vitest
    ? 'vitest'
    : allDeps.jest
      ? 'jest'
      : 'command';

  const existingCandidates = ['stryker.config.json', 'stryker.config.mjs', 'stryker.config.js'];
  const existingStrykerConfig =
    existingCandidates.find((c) => existsSync(path.join(workspaceDir, c))) ?? null;

  return {
    packageManager,
    hasLockfile,
    hasTestScript: Boolean(pkg.scripts?.test && pkg.scripts.test.trim().length > 0),
    testRunner,
    existingStrykerConfig,
  };
}

export async function prepareNodeRepository(
  workspaceDir: string,
  config: RepoPrepConfig = {},
  deps: RepoPrepDeps = {}
): Promise<RepoPrepResult> {
  const runDocker = deps.runDocker ?? defaultDockerRunner;
  const now = deps.now ?? Date.now;
  const startedAt = now();

  const inspection = await inspectNodeRepository(workspaceDir);

  if (inspection.packageManager === 'yarn' || inspection.packageManager === 'pnpm') {
    return {
      status: 'FAILED',
      generatedConfig: false,
      inspection,
      durationMs: now() - startedAt,
      errorMessage: `Unsupported package manager: ${inspection.packageManager} (only npm with package-lock.json is supported)`,
    };
  }

  if (!inspection.hasLockfile || inspection.packageManager !== 'npm') {
    return {
      status: 'FAILED',
      generatedConfig: false,
      inspection,
      durationMs: now() - startedAt,
      errorMessage: 'Missing package-lock.json: reproducible npm ci installation requires a lockfile',
    };
  }

  if (!inspection.hasTestScript) {
    return {
      status: 'FAILED',
      generatedConfig: false,
      inspection,
      durationMs: now() - startedAt,
      errorMessage: 'Missing scripts.test in package.json',
    };
  }

  let validatedMutatePath: string | null = null;
  if (config.targetMutatePath !== undefined) {
    const raw = config.targetMutatePath.trim().replace(/\\/g, '/');
    if (
      raw.length === 0 ||
      raw.includes('\0') ||
      path.isAbsolute(raw) ||
      /^[a-zA-Z]:\//.test(raw) ||
      raw.split('/').includes('..')
    ) {
      return {
        status: 'FAILED',
        generatedConfig: false,
        inspection,
        durationMs: now() - startedAt,
        errorMessage: `Invalid targetMutatePath: ${config.targetMutatePath}`,
      };
    }
    const resolvedTarget = path.resolve(workspaceDir, raw);
    const resolvedRoot = path.resolve(workspaceDir);
    if (!resolvedTarget.startsWith(resolvedRoot + path.sep) || !existsSync(resolvedTarget)) {
      return {
        status: 'FAILED',
        generatedConfig: false,
        inspection,
        durationMs: now() - startedAt,
        errorMessage: `Target module file does not exist in workspace: ${raw}`,
      };
    }
    validatedMutatePath = raw;
  }

  const runId = randomUUID().slice(0, 12);
  const containerName = `night-patrol-prep-${runId}`;
  const volumeName = `night-patrol-nm-${runId}`;
  const image = config.image ?? DEFAULT_IMAGE;
  const timeoutMs = config.installTimeoutMs ?? 240_000;

  // Run npm ci --ignore-scripts with a Docker-managed named volume for node_modules
  // to avoid Windows NTFS bind-mount I/O overhead on thousands of small files.
  const dockerArgs = [
    'run',
    '--rm',
    '--name',
    containerName,
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges:true',
    `--cpus=${config.cpuLimit ?? '1'}`,
    `--memory=${config.memoryLimit ?? '1024m'}`,
    `--pids-limit=${config.pidsLimit ?? 256}`,
    '-v',
    `${workspaceDir}:/workspace:rw`,
    '-v',
    `${volumeName}:/workspace/node_modules:rw`,
    '-w',
    '/workspace',
    image,
    'npm',
    'ci',
    '--ignore-scripts',
  ];

  const installRes = await runDocker(dockerArgs, timeoutMs, deps.signal);
  if (installRes.aborted || deps.signal?.aborted) {
    await runDocker(['rm', '-f', containerName], 5_000).catch(() => undefined);
    await cleanupNodeModulesVolume(volumeName, runDocker);
    return {
      status: 'FAILED',
      generatedConfig: false,
      inspection,
      durationMs: now() - startedAt,
      errorMessage: 'Dependency installation cancelled',
    };
  }
  if (installRes.timedOut) {
    await runDocker(['rm', '-f', containerName], 5_000).catch(() => undefined);
    await cleanupNodeModulesVolume(volumeName, runDocker);
    return {
      status: 'FAILED',
      generatedConfig: false,
      inspection,
      durationMs: now() - startedAt,
      errorMessage: `Dependency installation timed out after ${timeoutMs}ms`,
    };
  }

  if (installRes.spawnError || installRes.exitCode !== 0) {
    await cleanupNodeModulesVolume(volumeName, runDocker);
    return {
      status: 'FAILED',
      generatedConfig: false,
      inspection,
      durationMs: now() - startedAt,
      errorMessage: `Dependency installation failed: ${installRes.spawnError ?? (installRes.stderr.trim() || `exit code ${installRes.exitCode}`)}`,
    };
  }

  // Preserve existing Stryker config; otherwise generate a separate temporary config file.
  if (inspection.existingStrykerConfig) {
    return {
      status: 'READY',
      strykerConfigPath: path.join(workspaceDir, inspection.existingStrykerConfig),
      nodeModulesVolume: volumeName,
      generatedConfig: false,
      inspection,
      durationMs: now() - startedAt,
    };
  }

  if (!validatedMutatePath) {
    await cleanupNodeModulesVolume(volumeName, runDocker);
    return {
      status: 'FAILED',
      generatedConfig: false,
      inspection,
      durationMs: now() - startedAt,
      errorMessage: 'Missing targetMutatePath: refusing to mutate entire repository',
    };
  }

  const tempConfigPath = path.join(workspaceDir, 'stryker.patrol.config.json');
  const strykerConfig = {
    reporters: ['clear-text', 'json'],
    jsonReporter: { fileName: 'reports/mutation/mutation-report.json' },
    testRunner: inspection.testRunner,
    mutate: [validatedMutatePath],
    timeoutMS: 10000,
  };
  await writeFile(tempConfigPath, JSON.stringify(strykerConfig, null, 2), 'utf-8');

  return {
    status: 'READY',
    strykerConfigPath: tempConfigPath,
    nodeModulesVolume: volumeName,
    generatedConfig: true,
    inspection,
    durationMs: now() - startedAt,
  };
}
