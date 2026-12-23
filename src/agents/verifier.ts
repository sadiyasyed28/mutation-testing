import path from 'node:path';
import type { Survivor } from '../adapters/stryker.js';
import type { CandidateTest } from './test-writer.js';

export type VerificationStatus = 'ACCEPTED' | 'REJECTED' | 'NEEDS_YOU' | 'BLOCKED';

export type FailureClassification =
  | 'NONE'
  | 'REJECTED_BASELINE_FAILURE'
  | 'REJECTED_MUTANT_UNDETECTED'
  | 'MUTANT_NOT_KILLED'
  | 'REJECTED_REGRESSION_FAILURE'
  | 'REJECTED_INVALID_CANDIDATE'
  | 'NEEDS_YOU_MUTANT_NOT_REPRODUCIBLE'
  | 'NEEDS_YOU_AMBIGUOUS_FAILURE'
  | 'NEEDS_YOU_PROJECT_BASELINE_FAILURE'
  | 'BLOCKED_SANDBOX_UNAVAILABLE'
  | 'BLOCKED_INTEGRITY_VIOLATION';

export interface SandboxIsolationCapabilities {
  filesystemBounded: boolean;
  processRestricted: boolean;
  envSanitized: boolean;
  networkRestricted: boolean;
}

export interface SandboxConfig {
  isolation?: SandboxIsolationCapabilities;
  approvedTestRoot?: string;
  timeoutMs?: number;
  existingTestFiles?: string[];
}

export interface TestCounts {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
}

export interface TestRunOutcome {
  passed: boolean;
  exitCode: number | null;
  timedOut?: boolean;
  compileError?: boolean;
  importError?: boolean;
  processCrash?: boolean;
  summary: string;
  stdout?: string;
  stderr?: string;
  testCounts?: TestCounts;
  errorMessage?: string;
  durationMs: number;
}

export interface SandboxInstance {
  sandboxId: string;
  rootDir: string;
}

export interface SandboxRunner {
  getIsolationCapabilities?: () => Promise<SandboxIsolationCapabilities> | SandboxIsolationCapabilities;
  createSandbox: () => Promise<SandboxInstance>;
  writeCandidateTest: (sandbox: SandboxInstance, relativePath: string, content: string) => Promise<void>;
  writeSourceFile: (sandbox: SandboxInstance, relativePath: string, content: string) => Promise<void>;
  runProjectBaseline?: (sandbox: SandboxInstance, timeoutMs: number) => Promise<TestRunOutcome>;
  runCandidateTest: (sandbox: SandboxInstance, testPath: string, timeoutMs: number) => Promise<TestRunOutcome>;
  runRegressionSuite: (
    sandbox: SandboxInstance,
    testPath: string,
    timeoutMs: number
  ) => Promise<TestRunOutcome & { scope: 'targeted' | 'full' }>;
  checkIntegrity: (sandbox: SandboxInstance) => Promise<{ productionModified: boolean; existingTestsOverwritten: boolean }>;
  cleanup: (sandbox: SandboxInstance) => Promise<void>;
}

export interface ExpectedMutantReference {
  mutantId: string;
  file: string;
  line: number;
}

export interface MutantLocationPatch {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  replacement: string;
}

export interface VerificationInput {
  candidateId: string;
  candidate: CandidateTest;
  expectedMutant?: ExpectedMutantReference;
  originalSource: string;
  mutatedSource?: string;
  mutantPatch?: MutantLocationPatch;
  targetTestFile?: string;
  sandboxConfig: SandboxConfig;
}

export interface VerifierDeps {
  sandboxRunner?: SandboxRunner;
  sensitiveValues?: string[];
  now?: () => number;
}

export interface VerificationEvidence {
  candidateId: string;
  mutantId: string;
  candidateTestPath: string;
  status: VerificationStatus;
  failureClassification: FailureClassification;
  existingProjectBaseline: TestRunOutcome | null;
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
  summary?: string;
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

export function redactSecrets(text: string, explicitSecrets: string[] = []): string {
  let redacted = text;

  for (const secret of explicitSecrets) {
    if (secret && secret.length > 0) {
      redacted = redacted.split(secret).join('[REDACTED]');
    }
  }

  redacted = redacted.replace(/(Authorization\s*:\s*Bearer\s+)[^\s"']+/gi, '$1[REDACTED]');
  redacted = redacted.replace(/\b(Bearer\s+)[A-Za-z0-9._\-+=]{8,}/gi, '$1[REDACTED]');
  redacted = redacted.replace(/\b(squ|ghp|gho|ghu|ghs|ghr|sk|AIza)[A-Za-z0-9_\-]{6,}\b/g, '[REDACTED]');
  redacted = redacted.replace(
    /\b((?:SONAR_TOKEN|GITHUB_TOKEN|OPENAI_API_KEY|ANTHROPIC_API_KEY|API_KEY|SECRET_KEY)\s*=\s*)[^\s"']+/gi,
    '$1[REDACTED]'
  );

  return redacted;
}

function redactOutcome<T extends TestRunOutcome>(
  outcome: T,
  explicitSecrets: string[]
): T {
  return {
    ...outcome,
    summary: redactSecrets(outcome.summary, explicitSecrets),
    ...(outcome.errorMessage !== undefined
      ? { errorMessage: redactSecrets(outcome.errorMessage, explicitSecrets) }
      : {}),
  };
}

export function buildMutantPatchFromSurvivor(survivor: Survivor): MutantLocationPatch | null {
  if (!survivor.location || typeof survivor.replacement !== 'string') {
    return null;
  }
  return {
    startLine: survivor.location.start.line,
    startColumn: survivor.location.start.column,
    endLine: survivor.location.end.line,
    endColumn: survivor.location.end.column,
    replacement: survivor.replacement,
  };
}

export function reconstructMutatedSource(
  originalSource: string,
  patch: MutantLocationPatch
): string | null {
  if (
    !originalSource ||
    patch.startLine < 1 ||
    patch.endLine < patch.startLine ||
    patch.startColumn < 1 ||
    patch.endColumn < 1
  ) {
    return null;
  }

  const lines = originalSource.split('\n');
  if (patch.endLine > lines.length) {
    return null;
  }

  const startLineText = lines[patch.startLine - 1];
  const endLineText = lines[patch.endLine - 1];
  if (startLineText === undefined || endLineText === undefined) {
    return null;
  }

  if (
    patch.startColumn - 1 > startLineText.length ||
    patch.endColumn - 1 > endLineText.length
  ) {
    return null;
  }

  const prefix = startLineText.slice(0, patch.startColumn - 1);
  const suffix = endLineText.slice(patch.endColumn - 1);
  const replacedLines = [
    ...lines.slice(0, patch.startLine - 1),
    `${prefix}${patch.replacement}${suffix}`,
    ...lines.slice(patch.endLine),
  ];

  const reconstructed = replacedLines.join('\n');
  return reconstructed === originalSource ? null : reconstructed;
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
  const { candidate, expectedMutant, originalSource, sandboxConfig } = input;
  if (!candidate.mutantId || candidate.mutantId.trim().length === 0) {
    return 'Missing mutant identifier on candidate';
  }
  if (expectedMutant) {
    if (candidate.mutantId !== expectedMutant.mutantId) {
      return `Candidate mutantId (${candidate.mutantId}) does not match expected mutant (${expectedMutant.mutantId})`;
    }
    if (
      candidate.sourceFile.replace(/\\/g, '/') !== expectedMutant.file.replace(/\\/g, '/')
    ) {
      return `Candidate sourceFile (${candidate.sourceFile}) does not match expected file (${expectedMutant.file})`;
    }
    if (candidate.sourceLine !== expectedMutant.line) {
      return `Candidate sourceLine (${candidate.sourceLine}) does not match expected line (${expectedMutant.line})`;
    }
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

function isSandboxSecure(caps?: SandboxIsolationCapabilities): boolean {
  return Boolean(
    caps &&
      caps.filesystemBounded &&
      caps.processRestricted &&
      caps.envSanitized &&
      caps.networkRestricted
  );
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
  runner: SandboxRunner,
  resolvedMutatedSource: string
): Promise<TestRunOutcome> {
  const testPath = input.targetTestFile ?? input.candidate.testFilePath!;
  const timeoutMs = input.sandboxConfig.timeoutMs ?? 30_000;
  await runner.writeSourceFile(sandbox, input.candidate.sourceFile, resolvedMutatedSource);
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
      classification: 'MUTANT_NOT_KILLED',
      errorMessage: 'Candidate passed against both original and mutated source (mutant not killed)',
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
  const secrets = deps.sensitiveValues ?? [];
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
      existingProjectBaseline: null,
      baselineResult: null,
      mutantResult: null,
      regressionResult: null,
      durationMs: now() - startedAt,
      sandboxIntegrity: { productionModified: false, existingTestsOverwritten: false, cleanedUp: true },
      warnings,
      errorMessage: redactSecrets(validationError, secrets),
    };
  }

  const runner = deps.sandboxRunner;
  if (!runner) {
    return {
      candidateId: input.candidateId,
      mutantId: input.candidate.mutantId,
      candidateTestPath: targetPath,
      status: 'BLOCKED',
      failureClassification: 'BLOCKED_SANDBOX_UNAVAILABLE',
      existingProjectBaseline: null,
      baselineResult: null,
      mutantResult: null,
      regressionResult: null,
      durationMs: now() - startedAt,
      sandboxIntegrity: { productionModified: false, existingTestsOverwritten: false, cleanedUp: true },
      warnings,
      errorMessage: 'Isolated sandbox runner is unavailable',
    };
  }

  const caps = runner.getIsolationCapabilities
    ? await runner.getIsolationCapabilities()
    : input.sandboxConfig.isolation;

  if (!isSandboxSecure(caps)) {
    return {
      candidateId: input.candidateId,
      mutantId: input.candidate.mutantId,
      candidateTestPath: targetPath,
      status: 'BLOCKED',
      failureClassification: 'BLOCKED_SANDBOX_UNAVAILABLE',
      existingProjectBaseline: null,
      baselineResult: null,
      mutantResult: null,
      regressionResult: null,
      durationMs: now() - startedAt,
      sandboxIntegrity: { productionModified: false, existingTestsOverwritten: false, cleanedUp: true },
      warnings,
      errorMessage: 'Sandbox isolation requirements (filesystem, process, env, network) are not satisfied',
    };
  }

  let resolvedMutatedSource: string | null = null;
  if (input.mutatedSource && input.mutatedSource !== input.originalSource) {
    resolvedMutatedSource = input.mutatedSource;
  } else if (input.mutantPatch) {
    resolvedMutatedSource = reconstructMutatedSource(input.originalSource, input.mutantPatch);
  }

  if (!resolvedMutatedSource) {
    return {
      candidateId: input.candidateId,
      mutantId: input.candidate.mutantId,
      candidateTestPath: targetPath,
      status: 'NEEDS_YOU',
      failureClassification: 'NEEDS_YOU_MUTANT_NOT_REPRODUCIBLE',
      existingProjectBaseline: null,
      baselineResult: null,
      mutantResult: null,
      regressionResult: null,
      durationMs: now() - startedAt,
      sandboxIntegrity: { productionModified: false, existingTestsOverwritten: false, cleanedUp: true },
      warnings,
      errorMessage: 'Mutant cannot be reproduced: missing or invalid mutated source/patch',
    };
  }

  let sandbox: SandboxInstance | null = null;
  try {
    sandbox = await runner.createSandbox();
    const timeoutMs = input.sandboxConfig.timeoutMs ?? 30_000;

    let existingProjectBaseline: TestRunOutcome | null = null;
    if (runner.runProjectBaseline) {
      await runner.writeSourceFile(sandbox, input.candidate.sourceFile, input.originalSource);
      const rawProjectBaseline = await runner.runProjectBaseline(sandbox, timeoutMs);
      existingProjectBaseline = redactOutcome(rawProjectBaseline, secrets);
      if (!existingProjectBaseline.passed) {
        const integrity = await runner.checkIntegrity(sandbox);
        return {
          candidateId: input.candidateId,
          mutantId: input.candidate.mutantId,
          candidateTestPath: targetPath,
          status: 'NEEDS_YOU',
          failureClassification: 'NEEDS_YOU_PROJECT_BASELINE_FAILURE',
          existingProjectBaseline,
          baselineResult: null,
          mutantResult: null,
          regressionResult: null,
          durationMs: now() - startedAt,
          sandboxIntegrity: { ...integrity, cleanedUp: false },
          warnings,
          errorMessage: redactSecrets(
            `Existing project baseline failed before candidate introduction: ${existingProjectBaseline.summary}`,
            secrets
          ),
        };
      }
    }

    const rawBaseline = await runOriginalBaseline(sandbox, input, runner);
    const baselineResult = redactOutcome(rawBaseline, secrets);

    if (!baselineResult.passed) {
      const integrity = await runner.checkIntegrity(sandbox);
      return {
        candidateId: input.candidateId,
        mutantId: input.candidate.mutantId,
        candidateTestPath: targetPath,
        status: 'REJECTED',
        failureClassification: 'REJECTED_BASELINE_FAILURE',
        existingProjectBaseline,
        baselineResult,
        mutantResult: null,
        regressionResult: null,
        durationMs: now() - startedAt,
        sandboxIntegrity: { ...integrity, cleanedUp: false },
        warnings,
        errorMessage: redactSecrets(
          `Candidate failed against original source: ${baselineResult.summary}`,
          secrets
        ),
      };
    }

    const rawMutant = await runMutantVerification(sandbox, input, runner, resolvedMutatedSource);
    const mutantResult = redactOutcome(rawMutant, secrets);

    const rawRegression = await runRegressionSuite(sandbox, input, runner);
    const regressionResult = redactOutcome(rawRegression, secrets);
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
      existingProjectBaseline,
      baselineResult,
      mutantResult,
      regressionResult,
      durationMs: now() - startedAt,
      sandboxIntegrity: { ...integrity, cleanedUp: false },
      warnings,
      summary: redactSecrets(
        `Verification ${evaluation.status} for mutant ${input.candidate.mutantId}`,
        secrets
      ),
      ...(evaluation.errorMessage
        ? { errorMessage: redactSecrets(evaluation.errorMessage, secrets) }
        : {}),
    };
  } catch (err) {
    return {
      candidateId: input.candidateId,
      mutantId: input.candidate.mutantId,
      candidateTestPath: targetPath,
      status: 'BLOCKED',
      failureClassification: 'BLOCKED_SANDBOX_UNAVAILABLE',
      existingProjectBaseline: null,
      baselineResult: null,
      mutantResult: null,
      regressionResult: null,
      durationMs: now() - startedAt,
      sandboxIntegrity: { productionModified: false, existingTestsOverwritten: false, cleanedUp: false },
      warnings,
      errorMessage: redactSecrets(
        `Sandbox execution error: ${err instanceof Error ? err.message : String(err)}`,
        secrets
      ),
    };
  } finally {
    if (sandbox) {
      await runner.cleanup(sandbox).catch(() => undefined);
    }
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
