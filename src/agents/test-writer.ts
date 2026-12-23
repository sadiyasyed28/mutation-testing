import type { MutationResult, Survivor } from '../adapters/stryker.js';
import {
  generateTests,
  validateGeneratedTests,
  type TestGenerationRequest,
  type TestGenerationResult,
  type TirionAdapterDeps,
  type TirionConfig,
} from '../adapters/tirion.js';

export interface MutantSourceContext {
  originalSource: string;
  mutantDescription?: string;
  existingTestContext?: string;
  targetTestFile?: string;
}

export interface TestWriterConfig {
  tirion: TirionConfig;
  testingFramework?: string;
  approvedTestWorkspace?: string;
  concurrency?: number;
  maxGenerationAttempts?: number;
  maxRetries?: number;
  maxMutants?: number;
}

export interface TestWriterInput {
  moduleId: string;
  mutationResult: MutationResult;
  sourceContexts: Record<string, MutantSourceContext>;
  config: TestWriterConfig;
  signal?: AbortSignal;
}

export interface TestGenerationTask {
  mutantId: string;
  moduleId: string;
  file: string;
  line: number;
  mutator: string;
  status: string;
  originalSource: string;
  mutantDescription: string;
  existingTestContext?: string;
  targetTestFile?: string;
}

export interface SkippedMutant {
  mutantId: string;
  file: string;
  line: number;
  status: string;
  reason: string;
}

export interface CandidateTest {
  mutantId: string;
  moduleId: string;
  sourceFile: string;
  sourceLine: number;
  testFilePath?: string;
  code: string;
  explanation?: string;
  sessionId?: string;
  rawStdout: string;
  isUntrustedCandidate: true;
}

export interface PerMutantGenerationStatus {
  mutantId: string;
  status: 'SUCCEEDED' | 'FAILED' | 'SKIPPED' | 'CANCELLED';
  attempts: number;
  durationMs: number;
  errorMessage?: string;
}

export interface TestWriterResult {
  totalSurvivingMutants: number;
  eligibleMutants: number;
  skippedMutants: SkippedMutant[];
  generationAttempts: number;
  successfulGenerations: number;
  failedGenerations: number;
  candidates: CandidateTest[];
  perMutantStatus: PerMutantGenerationStatus[];
  durationMs: number;
  warnings: string[];
  errors: string[];
}

export interface TestWriterDeps {
  generate?: (
    request: TestGenerationRequest,
    config: TirionConfig,
    deps?: TirionAdapterDeps
  ) => Promise<TestGenerationResult>;
  tirionDeps?: TirionAdapterDeps;
  now?: () => number;
}

function isEligibleSurvivor(
  mutant: Survivor,
  context: MutantSourceContext | undefined
): { eligible: boolean; reason?: string } {
  if (mutant.status.toLowerCase() !== 'survived') {
    return { eligible: false, reason: `Mutant status is '${mutant.status}', not 'Survived'` };
  }
  if (!mutant.file || mutant.file.trim().length === 0 || mutant.line <= 0) {
    return { eligible: false, reason: 'Missing or invalid source location' };
  }
  if (!context || !context.originalSource || context.originalSource.trim().length === 0) {
    return { eligible: false, reason: 'Insufficient original source context' };
  }
  return { eligible: true };
}

export function createTestGenerationTasks(input: TestWriterInput): {
  tasks: TestGenerationTask[];
  skipped: SkippedMutant[];
  warnings: string[];
} {
  const warnings: string[] = [];
  const skipped: SkippedMutant[] = [];
  const tasks: TestGenerationTask[] = [];

  const { mutationResult, sourceContexts, moduleId, config } = input;
  if (mutationResult.status === 'FAILED' || mutationResult.status === 'TIMED_OUT') {
    warnings.push(`Mutation result status is ${mutationResult.status}; only verified survivors are considered`);
  }

  const maxMutants = config.maxMutants ?? Infinity;

  for (const mutant of mutationResult.survivors) {
    const context = sourceContexts[mutant.id];
    const check = isEligibleSurvivor(mutant, context);
    if (!check.eligible) {
      skipped.push({
        mutantId: mutant.id,
        file: mutant.file,
        line: mutant.line,
        status: mutant.status,
        reason: check.reason ?? 'Ineligible mutant',
      });
      continue;
    }

    if (tasks.length >= maxMutants) {
      skipped.push({
        mutantId: mutant.id,
        file: mutant.file,
        line: mutant.line,
        status: mutant.status,
        reason: `Skipped due to generation budget limit (maxMutants=${maxMutants})`,
      });
      continue;
    }

    tasks.push({
      mutantId: mutant.id,
      moduleId,
      file: mutant.file,
      line: mutant.line,
      mutator: mutant.mutator,
      status: mutant.status,
      originalSource: context!.originalSource,
      mutantDescription:
        context!.mutantDescription ?? `${mutant.mutator} at ${mutant.file}:${mutant.line}`,
      ...(context!.existingTestContext ? { existingTestContext: context!.existingTestContext } : {}),
      ...(context!.targetTestFile ? { targetTestFile: context!.targetTestFile } : {}),
    });
  }

  return { tasks, skipped, warnings };
}

export function buildGenerationRequest(
  task: TestGenerationTask,
  config: TestWriterConfig
): TestGenerationRequest {
  const framework = config.testingFramework ?? 'vitest';
  const approvedRoot = config.approvedTestWorkspace ?? config.tirion.approvedTestRoot ?? 'test';

  const instructions = [
    'All required source code and context are already provided in this request. Do not explore the repository. Do not use glob, grep, symbol overview, or file-reading tools. Generate one complete, meaningful test directly from the supplied source code. Do NOT modify any files.',
    `Testing framework: ${framework}.`,
    `Approved test workspace: ${approvedRoot}.`,
    task.targetTestFile ? `Target test file: ${task.targetTestFile}.` : '',
    'Provide: (1) complete candidate test code, (2) intended test path, (3) test rationale, (4) expected assertion behavior, (5) mutant identifier.',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    targetModule: task.moduleId,
    mutantId: task.mutantId,
    mutatedFile: task.file,
    mutatedLine: task.line,
    originalSource: task.originalSource,
    mutantDescription: task.mutantDescription,
    ...(task.existingTestContext ? { existingTestContext: task.existingTestContext } : {}),
    outputFormat: config.tirion.outputFormat ?? 'result-json',
    additionalInstructions: instructions,
  };
}

export function validateCandidateCollection(
  candidates: CandidateTest[],
  config: TirionConfig
): { valid: CandidateTest[]; rejected: Array<{ mutantId: string; reason: string }> } {
  const valid: CandidateTest[] = [];
  const rejected: Array<{ mutantId: string; reason: string }> = [];
  const seenMutants = new Set<string>();
  const seenSignatures = new Set<string>();

  for (const candidate of candidates) {
    if (seenMutants.has(candidate.mutantId)) {
      rejected.push({ mutantId: candidate.mutantId, reason: 'Duplicate candidate for mutantId' });
      continue;
    }

    const signature = `${candidate.testFilePath ?? ''}::${candidate.code.trim()}`;
    if (seenSignatures.has(signature)) {
      rejected.push({ mutantId: candidate.mutantId, reason: 'Duplicate candidate test content' });
      continue;
    }

    const check = validateGeneratedTests(
      {
        testFilePath: candidate.testFilePath,
        code: candidate.code,
        explanation: candidate.explanation,
      },
      config,
      candidate.sourceFile
    );

    if (!check.isValid) {
      rejected.push({
        mutantId: candidate.mutantId,
        reason: check.errors.join('; '),
      });
      continue;
    }

    seenMutants.add(candidate.mutantId);
    seenSignatures.add(signature);
    valid.push(candidate);
  }

  return { valid, rejected };
}

function isTransientFailure(result: TestGenerationResult): boolean {
  if (result.status === 'TIMED_OUT') {
    return true;
  }
  if (result.status === 'FAILED' && result.errorMessage) {
    return /spawn failure|ECONNRESET|ETIMEDOUT|temporarily unavailable/i.test(result.errorMessage);
  }
  return false;
}

export async function generateCandidateTests(
  input: TestWriterInput,
  deps: TestWriterDeps = {}
): Promise<TestWriterResult> {
  const now = deps.now ?? Date.now;
  const generate = deps.generate ?? generateTests;
  const startedAt = now();

  const { tasks, skipped, warnings } = createTestGenerationTasks(input);
  const perMutantStatus: PerMutantGenerationStatus[] = skipped.map((s) => ({
    mutantId: s.mutantId,
    status: 'SKIPPED',
    attempts: 0,
    durationMs: 0,
    errorMessage: s.reason,
  }));

  const rawCandidates: CandidateTest[] = [];
  const errors: string[] = [];
  let generationAttempts = 0;
  let successfulGenerations = 0;
  let failedGenerations = 0;

  const maxAttemptsBudget = input.config.maxGenerationAttempts ?? Infinity;
  const maxRetries = input.config.maxRetries ?? 1;
  const concurrency = Math.max(1, input.config.concurrency ?? 1);

  let nextIndex = 0;

  const worker = async () => {
    while (nextIndex < tasks.length) {
      if (input.signal?.aborted) {
        break;
      }

      const currentIndex = nextIndex++;
      const task = tasks[currentIndex];
      if (!task) break;

      if (generationAttempts >= maxAttemptsBudget) {
        perMutantStatus.push({
          mutantId: task.mutantId,
          status: 'SKIPPED',
          attempts: 0,
          durationMs: 0,
          errorMessage: 'Generation attempt budget exhausted',
        });
        continue;
      }

      const taskStart = now();
      let attemptsForTask = 0;
      let lastResult: TestGenerationResult | null = null;

      while (attemptsForTask <= maxRetries && generationAttempts < maxAttemptsBudget) {
        if (input.signal?.aborted) {
          break;
        }

        attemptsForTask += 1;
        generationAttempts += 1;

        const request = buildGenerationRequest(task, input.config);
        lastResult = await generate(
          request,
          input.config.tirion,
          input.signal ? { ...deps.tirionDeps, signal: input.signal } : deps.tirionDeps
        );

        if (lastResult.status === 'COMPLETED' && lastResult.isValid && lastResult.generatedTests) {
          break;
        }

        // Do NOT retry invalid generated output.
        if (!isTransientFailure(lastResult)) {
          break;
        }
      }

      if (input.signal?.aborted) {
        perMutantStatus.push({
          mutantId: task.mutantId,
          status: 'CANCELLED',
          attempts: attemptsForTask,
          durationMs: now() - taskStart,
          errorMessage: 'Cancelled by AbortSignal',
        });
        continue;
      }

      if (
        lastResult &&
        lastResult.status === 'COMPLETED' &&
        lastResult.isValid &&
        lastResult.generatedTests
      ) {
        successfulGenerations += 1;
        rawCandidates.push({
          mutantId: task.mutantId,
          moduleId: task.moduleId,
          sourceFile: task.file,
          sourceLine: task.line,
          testFilePath: lastResult.generatedTests.testFilePath,
          code: lastResult.generatedTests.code,
          explanation: lastResult.generatedTests.explanation,
          ...(lastResult.generatedTests.sessionId ? { sessionId: lastResult.generatedTests.sessionId } : {}),
          rawStdout: lastResult.stdout,
          isUntrustedCandidate: true,
        });
        perMutantStatus.push({
          mutantId: task.mutantId,
          status: 'SUCCEEDED',
          attempts: attemptsForTask,
          durationMs: now() - taskStart,
        });
      } else {
        failedGenerations += 1;
        const errMsg = lastResult?.errorMessage ?? 'Test generation failed';
        errors.push(`${task.mutantId}: ${errMsg}`);
        perMutantStatus.push({
          mutantId: task.mutantId,
          status: 'FAILED',
          attempts: attemptsForTask,
          durationMs: now() - taskStart,
          errorMessage: errMsg,
        });
      }
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, Math.max(tasks.length, 1)) }, () =>
    worker()
  );
  await Promise.all(workers);

  const { valid, rejected } = validateCandidateCollection(rawCandidates, input.config.tirion);
  for (const item of rejected) {
    warnings.push(`Rejected candidate for ${item.mutantId}: ${item.reason}`);
  }

  return {
    totalSurvivingMutants: input.mutationResult.survivors.length,
    eligibleMutants: tasks.length,
    skippedMutants: skipped,
    generationAttempts,
    successfulGenerations,
    failedGenerations,
    candidates: valid,
    perMutantStatus,
    durationMs: now() - startedAt,
    warnings,
    errors,
  };
}
