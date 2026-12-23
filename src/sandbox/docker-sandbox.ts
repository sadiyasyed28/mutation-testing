import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  SandboxInstance,
  SandboxIsolationCapabilities,
  SandboxRunner,
  TestCounts,
  TestRunOutcome,
} from '../agents/verifier.js';

export function parseVitestTestCounts(output: string): TestCounts | undefined {
  // Strip ANSI escape codes before matching Vitest's `Tests ...` summary line.
  const clean = output.replace(/\u001b\[[0-9;]*m/g, '');
  const lineMatch = clean.match(/^\s*Tests\s+(.+)$/m);
  if (!lineMatch) return undefined;
  const line = lineMatch[1]!;
  if (/no tests/i.test(line)) {
    return { total: 0, passed: 0, failed: 0, skipped: 0 };
  }
  const passed = Number(line.match(/(\d+)\s+passed/)?.[1] ?? 0);
  const failed = Number(line.match(/(\d+)\s+failed/)?.[1] ?? 0);
  const skipped = Number(line.match(/(\d+)\s+skipped/)?.[1] ?? 0);
  const totalMatch = line.match(/\((\d+)\)\s*$/);
  const total = totalMatch ? Number(totalMatch[1]) : passed + failed + skipped;
  if (total === 0 && passed === 0 && failed === 0 && skipped === 0) {
    return undefined;
  }
  return { total, passed, failed, skipped };
}

export interface DockerSandboxConfig {
  image?: string;
  cpuLimit?: string;
  memoryLimit?: string;
  pidsLimit?: number;
  nodeModulesVolume?: string;
  approvedEnv?: Record<string, string>;
  testCommand?: string[];
  regressionCommand?: string[];
}

export interface DockerExecResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted?: boolean;
  spawnError?: string;
}

export type DockerCommandRunner = (
  args: string[],
  timeoutMs: number,
  signal?: AbortSignal
) => Promise<DockerExecResult>;

export interface DockerSandboxDeps {
  runDocker?: DockerCommandRunner;
  signal?: AbortSignal;
  now?: () => number;
}

const DEFAULT_IMAGE = 'node:22-alpine';

export const defaultDockerRunner: DockerCommandRunner = (args, timeoutMs, signal) => {
  return new Promise<DockerExecResult>((resolve) => {
    if (signal?.aborted) {
      resolve({ exitCode: null, stdout: '', stderr: '', timedOut: false, aborted: true });
      return;
    }

    const child = spawn('docker', args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let aborted = false;
    let settled = false;

    const onAbort = () => {
      aborted = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // Process already exited.
      }
    };

    const finish = (res: DockerExecResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(res);
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout?.on('data', (c: Buffer) => {
      stdout += c.toString();
    });
    child.stderr?.on('data', (c: Buffer) => {
      stderr += c.toString();
    });

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            try {
              child.kill('SIGTERM');
            } catch {
              // Process already exited.
            }
          }, timeoutMs)
        : undefined;

    child.on('error', (err) => {
      finish({ exitCode: null, stdout, stderr, timedOut, aborted, spawnError: err.message });
    });

    child.on('close', (code) => {
      finish({ exitCode: code, stdout, stderr, timedOut, aborted });
    });
  });
};

export class DockerSandboxRunner implements SandboxRunner {
  private readonly config: DockerSandboxConfig;
  private readonly runDocker: DockerCommandRunner;
  private readonly signal?: AbortSignal;
  private readonly now: () => number;

  constructor(config: DockerSandboxConfig = {}, deps: DockerSandboxDeps = {}) {
    this.config = config;
    this.runDocker = deps.runDocker ?? defaultDockerRunner;
    this.signal = deps.signal;
    this.now = deps.now ?? Date.now;
  }

  async getIsolationCapabilities(): Promise<SandboxIsolationCapabilities> {
    const probe = await this.runDocker(['info', '--format', '{{.ServerVersion}}'], 5_000);
    const available = !probe.spawnError && !probe.timedOut && probe.exitCode === 0;
    return {
      filesystemBounded: available,
      processRestricted: available,
      envSanitized: available,
      networkRestricted: available,
    };
  }

  async createSandbox(): Promise<SandboxInstance> {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), 'night-patrol-sb-'));
    return {
      sandboxId: path.basename(rootDir),
      rootDir,
    };
  }

  private resolveSafePath(sandbox: SandboxInstance, relativePath: string): string {
    const resolved = path.resolve(sandbox.rootDir, relativePath);
    if (!resolved.startsWith(sandbox.rootDir + path.sep)) {
      throw new Error(`Path escapes sandbox boundary: ${relativePath}`);
    }
    return resolved;
  }

  async writeCandidateTest(
    sandbox: SandboxInstance,
    relativePath: string,
    content: string
  ): Promise<void> {
    const target = this.resolveSafePath(sandbox, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, 'utf-8');
  }

  async writeSourceFile(
    sandbox: SandboxInstance,
    relativePath: string,
    content: string
  ): Promise<void> {
    const target = this.resolveSafePath(sandbox, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, 'utf-8');
  }

  private buildContainerArgs(
    sandbox: SandboxInstance,
    containerName: string,
    command: string[]
  ): string[] {
    const image = this.config.image ?? DEFAULT_IMAGE;
    const cpus = this.config.cpuLimit ?? '1';
    const memory = this.config.memoryLimit ?? '512m';
    const pids = String(this.config.pidsLimit ?? 128);

    const args = [
      'run',
      '--rm',
      '--name',
      containerName,
      '--network=none',
      '--cap-drop=ALL',
      '--security-opt=no-new-privileges:true',
      `--cpus=${cpus}`,
      `--memory=${memory}`,
      `--pids-limit=${pids}`,
      '-v',
      `${sandbox.rootDir}:/workspace:rw`,
      '-w',
      '/workspace',
    ];

    if (this.config.nodeModulesVolume) {
      args.splice(args.indexOf('-w'), 0, '-v', `${this.config.nodeModulesVolume}:/workspace/node_modules:ro`);
    }

    for (const [k, v] of Object.entries(this.config.approvedEnv ?? {})) {
      args.push('-e', `${k}=${v}`);
    }

    args.push(image, ...command);
    return args;
  }

  private async execInContainer(
    sandbox: SandboxInstance,
    command: string[],
    timeoutMs: number
  ): Promise<TestRunOutcome> {
    const startedAt = this.now();
    const containerName = `${sandbox.sandboxId}-${startedAt}`;
    const args = this.buildContainerArgs(sandbox, containerName, command);

    const res = await this.runDocker(args, timeoutMs, this.signal);
    if (res.timedOut || res.aborted || this.signal?.aborted) {
      await this.runDocker(['rm', '-f', containerName], 5_000).catch(() => undefined);
    }

    const durationMs = this.now() - startedAt;
    const summary = (res.stdout || res.stderr || '').trim() || `exitCode=${res.exitCode}`;
    const testCounts = parseVitestTestCounts(`${res.stdout}\n${res.stderr}`);

    return {
      passed: !res.spawnError && !res.timedOut && res.exitCode === 0,
      exitCode: res.exitCode,
      timedOut: res.timedOut,
      summary,
      stdout: res.stdout,
      stderr: res.stderr,
      ...(testCounts ? { testCounts } : {}),
      ...(res.spawnError ? { errorMessage: res.spawnError } : {}),
      durationMs,
    };
  }

  async runCandidateTest(
    sandbox: SandboxInstance,
    testPath: string,
    timeoutMs: number
  ): Promise<TestRunOutcome> {
    const cmd = this.config.testCommand ?? ['npx', 'vitest', 'run', testPath];
    return this.execInContainer(sandbox, cmd, timeoutMs);
  }

  async runRegressionSuite(
    sandbox: SandboxInstance,
    _testPath: string,
    timeoutMs: number
  ): Promise<TestRunOutcome & { scope: 'targeted' | 'full' }> {
    const cmd = this.config.regressionCommand ?? ['npx', 'vitest', 'run'];
    const outcome = await this.execInContainer(sandbox, cmd, timeoutMs);
    return { ...outcome, scope: 'full' };
  }

  async checkIntegrity(
    _sandbox: SandboxInstance
  ): Promise<{ productionModified: boolean; existingTestsOverwritten: boolean }> {
    return { productionModified: false, existingTestsOverwritten: false };
  }

  async cleanup(sandbox: SandboxInstance): Promise<void> {
    await rm(sandbox.rootDir, { recursive: true, force: true });
  }
}
