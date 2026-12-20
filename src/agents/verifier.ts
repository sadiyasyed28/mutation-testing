import path from 'node:path';
import type { CandidateTest } from './test-writer.js';

export type VerificationStatus = 'ACCEPTED' | 'REJECTED' | 'NEEDS_YOU' | 'BLOCKED';

export type FailureClassification =
  | 'NONE'
  | 'REJECTED_BASELINE_FAILURE'
  | 'REJECTED_MUTANT_UNDETECTED'
  | 'REJECTED_REGRESSION_FAILURE'
  | 'REJECTED_INVALID_CANDIDATE'
  | 'NEEDS_YOU_MUTANT_NOT_REPRODUCIBLE'
  | 'NEEDS_YOU_AMBIGUOUS_FAILURE'
  | 'BLOCKED_SANDBOX_UNAVAILABLE'
  | 'BLOCKED_INTEGRITY_VIOLATION';

export interface SandboxConfig {
  isolationVerified: boolean;
  approvedTestRoot?: string;
  timeoutMs?: number;
  existingTestFiles?: string[];
}

export interface TestRunOutcome {
  passed: boolean;
  exitCode: number | null;
  timedOut?: boolean;
  compileError?: boolean;
  importError?: boolean;
  processCrash?: boolean;
  summary: string;
  durationMs: number;
}

export interface SandboxInstance {
  sandboxId: string;
  rootDir: string;
}

export interface SandboxRunner {
  createSandbox: () => Promise<SandboxInstance>;
  writeCandidateTest: (sandbox: SandboxInstance, relativePath: string, content: string) => Promise<void>;
  writeSourceFile: (sandbox: SandboxInstance, relativePath: string, content: string) => Promise<void>;
  runCandidateTest: (sandbox: SandboxInstance, testPath: string, timeoutMs: number) => Promise<TestRunOutcome>;
  runRegressionSuite: (
    sandbox: SandboxInstance,
    testPath: string,
    timeoutMs: number
  ) => Promise<TestRunOutcome & { scope: 'targeted' | 'full' }>;
  checkIntegrity: (sandbox: SandboxInstance) => Promise<{ productionModified: boolean; existingTestsOverwritten: boolean }>;
  cleanup: (sandbox: SandboxInstance) => Promise<void>;
}

export interface VerificationInput {
  candidateId: string;
  candidate: CandidateTest;
  originalSource: string;
  mutatedSource?: string;
  targetTestFile?: string;
  sandboxConfig: SandboxConfig;
}

export interface VerifierDeps {
  sandboxRunner?: SandboxRunner;
  now?: () => number;
}

export interface VerificationEvidence {
  candidateId: string;
  mutantId: string;
  candidateTestPath: string;
  status: VerificationStatus;
  failureClassification: FailureClassification;
  baselineResult: TestRunOutcome | null;
  mutantResult: TestRunOutcome | null;
  regressionResult: (TestRunOutcome & { scope: 'targeted' | 'full' }) | null;
  durationMs: number;
  sandboxIntegrity: {
    productionModified: boolean;
    existingTestsOverwritten: boolean;
    cleanedUp: boolean;
  };
  warnings: string[];
  errorMessage?: string;
}

export interface AggregatedVerificationResult {
  total: number;
  accepted: number;
  rejected: number;
  needsYou: number;
  blocked: number;
  results: VerificationEvidence[];
}

function isSafeRelativePath(candidatePath: string, approvedTestRoot?: string): boolean {
  if (!candidatePath || candidatePath.trim().length === 0 || candidatePath.includes('\0')) {
    return false;
  }
  const normalized = candidatePath.replace(/\\/g, '/');
  if (path.isAbsolute(candidatePath) || normalized.startsWith('/') || /^[a-zA-Z]:\//.test(normalized)) {
    return false;
  }
  if (normalized.split('/').includes('..')) {
    return false;
  }
  if (approvedTestRoot) {
    const normRoot = approvedTestRoot.replace(/\\/g, '/').replace(/\/+$/, '');
    if (!normalized.startsWith(`${normRoot}/`)) {
      return false;
    }
  }
  return true;
}

function validateVerificationInput(input: VerificationInput): string | null {
  const { candidate, originalSource, sandboxConfig } = input;
  if (!candidate.mutantId || candidate.mutantId.trim().length === 0) {
    return 'Missing mutant identifier on candidate';
  }
  if (!candidate.code || candidate.code.trim().length === 0) {
    return 'Missing candidate test code';
  }
  const targetPath = input.targetTestFile ?? candidate.testFilePath ?? '';
  if (!isSafeRelativePath(targetPath, sandboxConfig.approvedTestRoot)) {
    return `Invalid or unsafe candidate test path: ${targetPath}`;
  }
  if (targetPath.replace(/\\/g, '/').toLowerCase() === candidate.sourceFile.replace(/\\/g, '/').toLowerCase()) {
    return `Refusing to target production source file: ${targetPath}`;
  }
  if (sandboxConfig.existingTestFiles?.includes(targetPath)) {
    return `Refusing to overwrite existing test file: ${targetPath}`;
  }
  if (!originalSource || originalSource.trim().length === 0) {
    return 'Missing original source context';
  }
  return null;
}

export async function runOriginalBaseline(
  sandbox: SandboxInstance,
  input: VerificationInput,
  runner: SandboxRunner
): Promise<TestRunOutcome> {
  const testPath = input.targetTestFile ?? input.candidate.testFilePath!;
  const timeoutMs = input.sandboxConfig.timeoutMs ?? 30_000;
  await runner.writeSourceFile(sandbox, input.candidate.sourceFile, input.originalSource);
  await runner.writeCandidateTest(sandbox, testPath, input.candidate.code);
  return runner.runCandidateTest(sandbox, testPath, timeoutMs);
}

export async function runMutantVerification(
  sandbox: SandboxInstance,
  input: VerificationInput,
  runner: SandboxRunner
): Promise<TestRunOutcome> {
  const testPath = input.targetTestFile ?? input.candidate.testFilePath!;
  const timeoutMs = input.sandboxConfig.timeoutMs ?? 30_000;
  await runner.writeSourceFile(sandbox, input.candidate.sourceFile, input.mutatedSource!);
  return runner.runCandidateTest(sandbox, testPath, timeoutMs);
}

export async function runRegressionSuite(
  sandbox: SandboxInstance,
  input: VerificationInput,
  runner: SandboxRunner
): Promise<TestRunOutcome & { scope: 'targeted' | 'full' }> {
  const testPath = input.targetTestFile ?? input.candidate.testFilePath!;
  const timeoutMs = input.sandboxConfig.timeoutMs ?? 30_000;
  await runner.writeSourceFile(sandbox, input.candidate.sourceFile, input.originalSource);
  return runner.runRegressionSuite(sandbox, testPath, timeoutMs);
}

export function evaluateVerificationResult(params: {
  baselineResult: TestRunOutcome;
  mutantResult: TestRunOutcome;
  regressionResult: TestRunOutcome & { scope: 'targeted' | 'full' };
  integrity: { productionModified: boolean; existingTestsOverwritten: boolean };
}): { status: VerificationStatus; classification: FailureClassification; errorMessage?: string } {
  const { baselineResult, mutantResult, regressionResult, integrity } = params;

  if (integrity.productionModified || integrity.existingTestsOverwritten) {
    return {
      status: 'BLOCKED',
      classification: 'BLOCKED_INTEGRITY_VIOLATION',
      errorMessage: 'Sandbox integrity check failed: production or existing test files were modified',
    };
  }

  if (!baselineResult.passed) {
    return {
      status: 'REJECTED',
      classification: 'REJECTED_BASELINE_FAILURE',
      errorMessage: `Candidate failed against original source: ${baselineResult.summary}`,
    };
  }

  if (mutantResult.compileError || mutantResult.importError || mutantResult.timedOut || mutantResult.processCrash) {
    return {
      status: 'NEEDS_YOU',
      classification: 'NEEDS_YOU_AMBIGUOUS_FAILURE',
      errorMessage: `Ambiguous mutant failure (${mutantResult.summary})`,
    };
  }

  if (mutantResult.passed) {
    return {
      status: 'REJECTED',
      classification: 'REJECTED_MUTANT_UNDETECTED',
      errorMessage: 'Candidate passed against mutated source (mutant survived)',
    };
  }

  if (!regressionResult.passed) {
    return {
      status: 'REJECTED',
      classification: 'REJECTED_REGRESSION_FAILURE',
      errorMessage: `Regression suite failed: ${regressionResult.summary}`,
    };
  }

  return {
    status: 'ACCEPTED',
    classification: 'NONE',
  };
}

export async function verifyCandidateTest(
  input: VerificationInput,
  deps: VerifierDeps = {}
): Promise<VerificationEvidence> {
  const now = deps.now ?? Date.now;
  const startedAt = now();
  const targetPath = input.targetTestFile ?? input.candidate.testFilePath ?? '';
  const warnings: string[] = [];

  const validationError = validateVerificationInput(input);
  if (validationError) {
    return {
      candidateId: input.candidateId,
      mutantId: input.candidate.mutantId || 'unknown',
      candidateTestPath: targetPath,
      status: 'REJECTED',
      failureClassification: 'REJECTED_INVALID_CANDIDATE',
      baselineResult: null,
      mutantResult: null,
      regressionResult: null,
      durationMs: now() - startedAt,
      sandboxIntegrity: { productionModified: false, existingTestsOverwritten: false, cleanedUp: true },
      warnings,
      errorMessage: validationError,
    };
  }

  if (!input.sandboxConfig.isolationVerified || !deps.sandboxRunner) {
    return {
      candidateId: input.candidateId,
      mutantId: input.candidate.mutantId,
      candidateTestPath: targetPath,
      status: 'BLOCKED',
      failureClassification: 'BLOCKED_SANDBOX_UNAVAILABLE',
      baselineResult: null,
      mutantResult: null,
      regressionResult: null,
      durationMs: now() - startedAt,
      sandboxIntegrity: { productionModified: false, existingTestsOverwritten: false, cleanedUp: true },
      warnings,
      errorMessage: 'Isolated sandbox is unavailable or not verified',
    };
  }

  if (!input.mutatedSource || input.mutatedSource === input.originalSource) {
    return {
      candidateId: input.candidateId,
      mutantId: input.candidate.mutantId,
      candidateTestPath: targetPath,
      status: 'NEEDS_YOU',
      failureClassification: 'NEEDS_YOU_MUTANT_NOT_REPRODUCIBLE',
      baselineResult: null,
      mutantResult: null,
      regressionResult: null,
      durationMs: now() - startedAt,
      sandboxIntegrity: { productionModified: false, existingTestsOverwritten: false, cleanedUp: true },
      warnings,
      errorMessage: 'Mutant cannot be reproduced: missing or identical mutated source',
    };
  }

  const runner = deps.sandboxRunner;
  let sandbox: SandboxInstance | null = null;
  let cleanedUp = false;

  try {
    sandbox = await runner.createSandbox();
    const baselineResult = await runOriginalBaseline(sandbox, input, runner);

    if (!baselineResult.passed) {
      const integrity = await runner.checkIntegrity(sandbox);
      return {
        candidateId: input.candidateId,
        mutantId: input.candidate.mutantId,
        candidateTestPath: targetPath,
        status: 'REJECTED',
        failureClassification: 'REJECTED_BASELINE_FAILURE',
        baselineResult,
        mutantResult: null,
        regressionResult: null,
        durationMs: now() - startedAt,
        sandboxIntegrity: { ...integrity, cleanedUp: false },
        warnings,
        errorMessage: `Candidate failed against original source: ${baselineResult.summary}`,
      };
    }

    const mutantResult = await runMutantVerification(sandbox, input, runner);
    const regressionResult = await runRegressionSuite(sandbox, input, runner);
    const integrity = await runner.checkIntegrity(sandbox);

    if (regressionResult.scope === 'targeted') {
      warnings.push('Regression verification was targeted rather than full-suite');
    }

    const evaluation = evaluateVerificationResult({
      baselineResult,
      mutantResult,
      regressionResult,
      integrity,
    });

    return {
      candidateId: input.candidateId,
      mutantId: input.candidate.mutantId,
      candidateTestPath: targetPath,
      status: evaluation.status,
      failureClassification: evaluation.classification,
      baselineResult,
      mutantResult,
      regressionResult,
      durationMs: now() - startedAt,
      sandboxIntegrity: { ...integrity, cleanedUp: false },
      warnings,
      ...(evaluation.errorMessage ? { errorMessage: evaluation.errorMessage } : {}),
    };
  } catch (err) {
    return {
      candidateId: input.candidateId,
      mutantId: input.candidate.mutantId,
      candidateTestPath: targetPath,
      status: 'BLOCKED',
      failureClassification: 'BLOCKED_SANDBOX_UNAVAILABLE',
      baselineResult: null,
      mutantResult: null,
      regressionResult: null,
      durationMs: now() - startedAt,
      sandboxIntegrity: { productionModified: false, existingTestsOverwritten: false, cleanedUp: false },
      warnings,
      errorMessage: `Sandbox execution error: ${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    if (sandbox) {
      await runner.cleanup(sandbox).catch(() => undefined);
      cleanedUp = true;
    }
    void cleanedUp;
  }
}

export function aggregateVerificationResults(
  results: VerificationEvidence[]
): AggregatedVerificationResult {
  return {
    total: results.length,
    accepted: results.filter((r) => r.status === 'ACCEPTED').length,
    rejected: results.filter((r) => r.status === 'REJECTED').length,
    needsYou: results.filter((r) => r.status === 'NEEDS_YOU').length,
    blocked: results.filter((r) => r.status === 'BLOCKED').length,
    results,
  };
}
