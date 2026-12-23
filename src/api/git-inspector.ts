import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ModuleMetadata } from '../agents/planner.js';
import { defaultTerminateProcess } from '../adapters/stryker.js';
import {
  RepositoryAdapterError,
  type InspectedRepository,
  type RepositoryInspector,
} from './repo-adapter.js';

export interface GitCommandResult {
  exitCode: number | null;
  timedOut: boolean;
  stderr: string;
  spawnError?: string;
}

export type GitCommandRunner = (
  args: string[],
  timeoutMs: number
) => Promise<GitCommandResult>;

export interface GitInspectorConfig {
  workspaceParentDir?: string;
  cloneTimeoutMs?: number;
  maxFiles?: number;
}

export interface GitInspectorDeps {
  runGit?: GitCommandRunner;
}

const SOURCE_EXT_RE = /\.(ts|tsx|js|jsx|mjs|cjs)$/i;
const TEST_OR_DECL_RE = /(\.test\.|\.spec\.|\.d\.ts$)/i;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'reports']);

const FIXED_GIT_PATHS =
  process.platform === 'win32'
    ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files (x86)\\Git\\cmd\\git.exe']
    : ['/usr/bin/git', '/usr/local/bin/git', '/bin/git'];

function resolveGitExecutable(): string {
  for (const candidate of FIXED_GIT_PATHS) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return 'git';
}

export const defaultGitRunner: GitCommandRunner = (args, timeoutMs) => {
  return new Promise<GitCommandResult>((resolve) => {
    const child = spawn(resolveGitExecutable(), args, {
      shell: false,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: {
        PATH: process.env.PATH ?? '',
        SYSTEMROOT: process.env.SYSTEMROOT ?? '',
        GIT_TERMINAL_PROMPT: '0',
      },
    });

    let stderr = '';
    let timedOut = false;
    let settled = false;

    const finish = (res: GitCommandResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(res);
    };

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            defaultTerminateProcess(child);
          }, timeoutMs)
        : undefined;

    child.on('error', (err) => {
      finish({ exitCode: null, timedOut, stderr, spawnError: err.message });
    });

    child.on('close', (code) => {
      finish({ exitCode: code, timedOut, stderr });
    });
  });
};

async function collectSourceFiles(
  rootDir: string,
  currentDir: string,
  maxFiles: number,
  results: string[]
): Promise<void> {
  if (results.length >= maxFiles) return;
  const entries = await readdir(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (results.length >= maxFiles) break;
  if (entry.isSymbolicLink()) {
      continue;
    }
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        await collectSourceFiles(rootDir, path.join(currentDir, entry.name), maxFiles, results);
      }
      continue;
    }
    if (
      entry.isFile() &&
      SOURCE_EXT_RE.test(entry.name) &&
      !TEST_OR_DECL_RE.test(entry.name)
    ) {
      const rel = path.relative(rootDir, path.join(currentDir, entry.name)).replace(/\\/g, '/');
      results.push(rel);
    }
  }
}

function repoNameFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const base = path.posix.basename(parsed.pathname).replace(/\.git$/i, '');
    return base || parsed.hostname;
  } catch {
    return 'repository';
  }
}

export async function cleanupManagedWorkspace(
  workspaceDir: string,
  parentDir: string = os.tmpdir()
): Promise<boolean> {
  const resolvedParent = path.resolve(parentDir);
  const resolvedTarget = path.resolve(workspaceDir);
  if (
    !resolvedTarget.startsWith(resolvedParent + path.sep) ||
    !path.basename(resolvedTarget).startsWith('night-patrol-repo-')
  ) {
    return false;
  }
  await rm(resolvedTarget, { recursive: true, force: true });
  return true;
}

export class GitRepositoryInspector implements RepositoryInspector {
  private readonly config: GitInspectorConfig;
  private readonly runGit: GitCommandRunner;

  constructor(config: GitInspectorConfig = {}, deps: GitInspectorDeps = {}) {
    this.config = config;
    this.runGit = deps.runGit ?? defaultGitRunner;
  }

  async inspect(repositoryUrl: string, branch: string): Promise<InspectedRepository> {
    const parentDir = this.config.workspaceParentDir ?? os.tmpdir();
    const workspaceDir = await mkdtemp(path.join(parentDir, 'night-patrol-repo-'));
    const timeoutMs = this.config.cloneTimeoutMs ?? 60_000;
    const maxFiles = this.config.maxFiles ?? 50;
    const hooksNull = process.platform === 'win32' ? 'NUL' : '/dev/null';

    const args = [
      '-c',
      `core.hooksPath=${hooksNull}`,
      '-c',
      'filter.lfs.smudge=',
      '-c',
      'filter.lfs.clean=',
      'clone',
      '--depth',
      '1',
      '--single-branch',
      '--branch',
      branch,
      '--',
      repositoryUrl,
      workspaceDir,
    ];

    try {
      const res = await this.runGit(args, timeoutMs);
      if (res.spawnError) {
        throw new RepositoryAdapterError(`Git spawn error: ${res.spawnError}`);
      }
      if (res.timedOut) {
        throw new RepositoryAdapterError(`Git clone timed out after ${timeoutMs}ms`);
      }
      if (res.exitCode !== 0) {
        throw new RepositoryAdapterError(
          `Git clone failed (exit code ${res.exitCode}): ${res.stderr.trim()}`
        );
      }

      const sourceFiles: string[] = [];
      await collectSourceFiles(workspaceDir, workspaceDir, maxFiles, sourceFiles);

      if (sourceFiles.length === 0) {
        throw new RepositoryAdapterError('No supported TypeScript or JavaScript source files found');
      }

      const originalSources: Record<string, string> = {};
      const modules: ModuleMetadata[] = [];

      for (const relPath of sourceFiles) {
        const content = await readFile(path.join(workspaceDir, relPath), 'utf-8');
        originalSources[relPath] = content;
        modules.push({
          id: relPath.replace(/\//g, '_').replace(SOURCE_EXT_RE, ''),
          sourcePath: relPath,
          linesOfCode: content.split('\n').length,
        });
      }

      return {
        name: repoNameFromUrl(repositoryUrl),
        workspaceDir,
        modules,
        originalSources,
      };
    } catch (err) {
      // Safe cleanup strictly inside the freshly created workspaceDir.
      await rm(workspaceDir, { recursive: true, force: true }).catch(() => undefined);
      if (err instanceof RepositoryAdapterError) {
        throw err;
      }
      throw new RepositoryAdapterError(
        `Repository inspection failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
}
