import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export interface Survivor {
  id: string;
  file: string;
  line: number;
  mutator: string;
  status: string;
}

export interface MutationResult {
  total: number;
  killed: number;
  survived: number;
  timeout: number;
  noCoverage: number;
  errors: number;
  mutationScore: number;
  survivors: Survivor[];
}

interface StrykerMutantLocation {
  start?: {
    line?: number;
  };
}

interface StrykerMutant {
  id?: string;
  mutatorName?: string;
  status?: string;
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
  stderr?: string;
}

export type StrykerExecutor = (
  modulePath: string,
  timeBudgetMs: number,
  reportPath: string
) => Promise<ExecutionResult>;

export interface StrykerAdapterDeps {
  execute?: StrykerExecutor;
  readReport?: (reportPath: string) => Promise<string>;
  reportRelativePath?: string;
}

const DEFAULT_REPORT_RELATIVE_PATH = path.join('reports', 'mutation', 'mutation-report.json');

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

export function emptyMutationResult(errors = 0): MutationResult {
  return {
    total: 0,
    killed: 0,
    survived: 0,
    timeout: 0,
    noCoverage: 0,
    errors,
    mutationScore: 0,
    survivors: [],
  };
}

export function parseMutationReport(rawJson: string): MutationResult {
  let report: StrykerJsonReport;
  try {
    report = JSON.parse(rawJson) as StrykerJsonReport;
  } catch {
    return emptyMutationResult(1);
  }

  if (!report || typeof report !== 'object' || !report.files || typeof report.files !== 'object') {
    return emptyMutationResult(1);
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
        survivors.push({
          id: mutant.id ?? `${file}:${mutant.location?.start?.line ?? 0}:${mutant.mutatorName ?? 'unknown'}`,
          file,
          line: mutant.location?.start?.line ?? 0,
          mutator: mutant.mutatorName ?? 'unknown',
          status,
        });
      } else if (normalized === 'nocoverage') {
        noCoverage += 1;
        validMutants += 1;
      } else if (normalized === 'runtimeerror' || normalized === 'compileerror') {
        errors += 1;
      } else {
        // Unclassified mutants are NOT silently treated as equivalent.
        validMutants += 1;
      }
    }
  }

  return {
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

export const defaultStrykerExecutor: StrykerExecutor = async (
  modulePath: string,
  timeBudgetMs: number,
  _reportPath: string
): Promise<ExecutionResult> => {
  return new Promise<ExecutionResult>((resolve) => {
    const strykerBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    const child = spawn(strykerBin, ['stryker', 'run'], {
      cwd: modulePath,
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderr = '';
    let timedOut = false;

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    const timer =
      timeBudgetMs > 0
        ? setTimeout(() => {
            timedOut = true;
            child.kill('SIGTERM');
          }, timeBudgetMs)
        : undefined;

    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      resolve({ exitCode: 1, timedOut, stderr: err.message });
    });

    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      resolve({ exitCode: code, timedOut, stderr });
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
  const reportRelativePath = deps.reportRelativePath ?? DEFAULT_REPORT_RELATIVE_PATH;
  const reportPath = path.join(modulePath, reportRelativePath);

  let execResult: ExecutionResult;
  try {
    execResult = await execute(modulePath, timeBudget, reportPath);
  } catch {
    return emptyMutationResult(1);
  }

  let rawReport: string | null = null;
  try {
    rawReport = await readReport(reportPath);
  } catch {
    rawReport = null;
  }

  if (rawReport === null) {
    // Missing report is an execution error, not a surviving mutant.
    return emptyMutationResult(1);
  }

  const parsed = parseMutationReport(rawReport);

  // Preserve partial results on timeout, and count the timeout/failure as an error if non-zero exit.
  if (execResult.timedOut || (execResult.exitCode !== null && execResult.exitCode !== 0)) {
    return {
      ...parsed,
      errors: parsed.errors + 1,
    };
  }

  return parsed;
}
