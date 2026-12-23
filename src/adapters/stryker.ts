import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

export type ExecutionStatus = 'COMPLETED' | 'PARTIAL' | 'TIMED_OUT' | 'FAILED';

export interface SurvivorLocation {
  start: { line: number; column: number };
  end: { line: number; column: number };
}

export interface Survivor {
  id: string;
  file: string;
  line: number;
  mutator: string;
  status: string;
  replacement?: string;
  location?: SurvivorLocation;
}

export interface MutationResult {
  status: ExecutionStatus;
  isComplete: boolean;
  durationMs: number;
  total: number;
  killed: number;
  survived: number;
  timeout: number;
  noCoverage: number;
  errors: number;
  mutationScore: number;
  survivors: Survivor[];
  errorMessage?: string;
  reportPath?: string;
  stdout?: string;
  stderr?: string;
}

interface StrykerMutantLocation {
  start?: {
    line?: number;
    column?: number;
  };
  end?: {
    line?: number;
    column?: number;
  };
}

interface StrykerMutant {
  id?: string;
  mutatorName?: string;
  status?: string;
  replacement?: string;
  location?: StrykerMutantLocation;
}

interface StrykerFileResult {
  mutants?: StrykerMutant[];
}

export interface StrykerJsonReport {
  files?: Record<string, StrykerFileResult>;
}

export interface ExecutionResult {
  exitCode: number | null;
  timedOut: boolean;
  signal?: NodeJS.Signals | null;
  stdout?: string;
  stderr?: string;
  spawnError?: string;
}

export type StrykerExecutor = (
  modulePath: string,
  timeBudgetMs: number,
  reportPath: string,
  configFile?: string
) => Promise<ExecutionResult>;

export interface StrykerAdapterDeps {
  execute?: StrykerExecutor;
  readReport?: (reportPath: string) => Promise<string>;
  removeReportDir?: (reportDir: string) => Promise<void>;
  ensureDir?: (dir: string) => Promise<void>;
  generateRunId?: () => string;
  terminateProcess?: (child: ChildProcess) => void;
  now?: () => number;
  reportRelativePath?: string;
  configFile?: string;
}

export function calculateMutationScore(
  killed: number,
  timeout: number,
  validMutants: number
): number {
  if (validMutants <= 0) {
    return 0;
  }
  return Number((((killed + timeout) / validMutants) * 100).toFixed(2));
}

export function emptyMutationResult(
  status: ExecutionStatus = 'FAILED',
  errors = 0,
  durationMs = 0,
  errorMessage?: string
): MutationResult {
  return {
    status,
    isComplete: status === 'COMPLETED',
    durationMs,
    total: 0,
    killed: 0,
    survived: 0,
    timeout: 0,
    noCoverage: 0,
    errors,
    mutationScore: 0,
    survivors: [],
    ...(errorMessage ? { errorMessage } : {}),
  };
}

export function parseMutationReport(rawJson: string): MutationResult {
  let report: StrykerJsonReport;
  try {
    report = JSON.parse(rawJson) as StrykerJsonReport;
  } catch {
    return emptyMutationResult('FAILED', 1, 0, 'Malformed Stryker JSON report');
  }

  if (!report || typeof report !== 'object' || !report.files || typeof report.files !== 'object') {
    return emptyMutationResult('FAILED', 1, 0, 'Invalid Stryker JSON report: missing files object');
  }

  let total = 0;
  let killed = 0;
  let survived = 0;
  let timeout = 0;
  let noCoverage = 0;
  let errors = 0;
  let validMutants = 0;
  const survivors: Survivor[] = [];

  for (const [file, fileResult] of Object.entries(report.files)) {
    const mutants = Array.isArray(fileResult?.mutants) ? fileResult.mutants : [];
    for (const mutant of mutants) {
      const status = typeof mutant.status === 'string' ? mutant.status : 'Unknown';
      const normalized = status.toLowerCase();

      // Exclude Ignored and Equivalent mutants from validMutants per PRD.
      if (normalized === 'ignored' || normalized === 'equivalent') {
        continue;
      }

      total += 1;

      if (normalized === 'killed') {
        killed += 1;
        validMutants += 1;
      } else if (normalized === 'timeout') {
        timeout += 1;
        validMutants += 1;
      } else if (normalized === 'survived') {
        survived += 1;
        validMutants += 1;
        const loc = mutant.location;
        const hasFullLoc =
          loc?.start?.line !== undefined &&
          loc?.start?.column !== undefined &&
          loc?.end?.line !== undefined &&
          loc?.end?.column !== undefined;

        survivors.push({
          id: mutant.id ?? `${file}:${mutant.location?.start?.line ?? 0}:${mutant.mutatorName ?? 'unknown'}`,
          file,
          line: mutant.location?.start?.line ?? 0,
          mutator: mutant.mutatorName ?? 'unknown',
          status,
          ...(typeof mutant.replacement === 'string' ? { replacement: mutant.replacement } : {}),
          ...(hasFullLoc
            ? {
                location: {
                  start: { line: loc!.start!.line!, column: loc!.start!.column! },
                  end: { line: loc!.end!.line!, column: loc!.end!.column! },
                },
              }
            : {}),
        });
      } else if (normalized === 'nocoverage') {
        noCoverage += 1;
        validMutants += 1;
      } else if (normalized === 'runtimeerror' || normalized === 'compileerror') {
        errors += 1;
      } else {
        // Unclassified/unknown mutants are NOT silently treated as equivalent.
        validMutants += 1;
      }
    }
  }

  return {
    status: 'COMPLETED',
    isComplete: true,
    durationMs: 0,
    total,
    killed,
    survived,
    timeout,
    noCoverage,
    errors,
    mutationScore: calculateMutationScore(killed, timeout, validMutants),
    survivors,
  };
}

export function defaultTerminateProcess(child: ChildProcess): void {
  if (!child.pid) {
    child.kill();
    return;
  }

  if (process.platform === 'win32') {
    // Terminate the entire process tree on Windows to prevent orphaned workers.
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
    });
  } else {
    child.kill('SIGTERM');
  }
}

export const defaultStrykerExecutor: StrykerExecutor = async (
  modulePath: string,
  timeBudgetMs: number,
  _reportPath: string,
  configFile?: string
): Promise<ExecutionResult> => {
  return new Promise<ExecutionResult>((resolve) => {
    const strykerBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    const args = ['stryker', 'run'];
    if (configFile) {
      args.push(configFile);
    }
    const child = spawn(strykerBin, args, {
      cwd: modulePath,
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    const finish = (result: ExecutionResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    const timer =
      timeBudgetMs > 0
        ? setTimeout(() => {
            timedOut = true;
            defaultTerminateProcess(child);
          }, timeBudgetMs)
        : undefined;

    child.on('error', (err) => {
      finish({
        exitCode: null,
        timedOut,
        stdout,
        stderr,
        spawnError: err.message,
      });
    });

    child.on('close', (code, signal) => {
      finish({
        exitCode: code,
        timedOut,
        signal,
        stdout,
        stderr,
      });
    });
  });
};

export async function runMutation(
  modulePath: string,
  timeBudget: number,
  deps: StrykerAdapterDeps = {}
): Promise<MutationResult> {
  const execute = deps.execute ?? defaultStrykerExecutor;
  const readReport = deps.readReport ?? ((filePath: string) => readFile(filePath, 'utf-8'));
  const ensureDir = deps.ensureDir ?? ((dir: string) => mkdir(dir, { recursive: true }).then(() => undefined));
  const removeReportDir = deps.removeReportDir ?? ((dir: string) => rm(dir, { recursive: true, force: true }));
  const generateRunId = deps.generateRunId ?? randomUUID;
  const now = deps.now ?? Date.now;

  const startedAt = now();
  const runId = generateRunId();
  const uniqueReportDir = path.join(modulePath, 'reports', 'mutation', `run-${runId}`);
  const reportPath = deps.reportRelativePath
    ? path.join(modulePath, deps.reportRelativePath)
    : path.join(uniqueReportDir, 'mutation-report.json');

  if (!deps.reportRelativePath) {
    try {
      await ensureDir(uniqueReportDir);
    } catch (err) {
      return emptyMutationResult(
        'FAILED',
        1,
        now() - startedAt,
        `Failed to create report directory: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  let execResult: ExecutionResult;
  try {
    execResult = await execute(modulePath, timeBudget, reportPath, deps.configFile);
  } catch (err) {
    const durationMs = now() - startedAt;
    if (!deps.reportRelativePath) {
      await removeReportDir(uniqueReportDir).catch(() => undefined);
    }
    return emptyMutationResult(
      'FAILED',
      1,
      durationMs,
      `Executor threw an error: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  let rawReport: string | null = null;
  try {
    rawReport = await readReport(reportPath);
  } catch {
    rawReport = null;
  }

  const durationMs = now() - startedAt;

  const baseMeta = {
    durationMs,
    reportPath,
    ...(execResult.stdout !== undefined ? { stdout: execResult.stdout } : {}),
    ...(execResult.stderr !== undefined ? { stderr: execResult.stderr } : {}),
  };

  if (execResult.spawnError) {
    return {
      ...emptyMutationResult('FAILED', 1, durationMs, `Spawn failure: ${execResult.spawnError}`),
      ...baseMeta,
    };
  }

  if (rawReport === null) {
    if (execResult.timedOut) {
      return {
        ...emptyMutationResult('TIMED_OUT', 1, durationMs, 'Stryker timed out before writing a JSON report'),
        ...baseMeta,
      };
    }

    const reason =
      execResult.exitCode === null
        ? `Stryker terminated unexpectedly${execResult.signal ? ` (signal: ${execResult.signal})` : ''}`
        : `Missing Stryker JSON report (exit code: ${execResult.exitCode})`;

    return {
      ...emptyMutationResult('FAILED', 1, durationMs, reason),
      ...baseMeta,
    };
  }

  const parsed = parseMutationReport(rawReport);

  if (parsed.status === 'FAILED') {
    return {
      ...parsed,
      ...baseMeta,
      status: execResult.timedOut ? 'TIMED_OUT' : 'FAILED',
      isComplete: false,
    };
  }

  if (execResult.timedOut) {
    return {
      ...parsed,
      ...baseMeta,
      status: 'PARTIAL',
      isComplete: false,
      errors: parsed.errors + 1,
      errorMessage: 'Stryker timed out after writing a JSON report; results may be incomplete',
    };
  }

  if (execResult.exitCode !== 0) {
    const reason =
      execResult.exitCode === null
        ? `Stryker terminated unexpectedly${execResult.signal ? ` (signal: ${execResult.signal})` : ''}`
        : `Stryker exited with non-zero code ${execResult.exitCode}`;

    return {
      ...parsed,
      ...baseMeta,
      status: 'PARTIAL',
      isComplete: false,
      errors: parsed.errors + 1,
      errorMessage: reason,
    };
  }

  return {
    ...parsed,
    ...baseMeta,
    status: 'COMPLETED',
    isComplete: true,
  };
}
