import type { MutationResult, Survivor } from '../adapters/stryker.js';
import type { TestGenerationRequest, TestGenerationResult, TirionAdapterDeps, TirionConfig } from '../adapters/tirion.js';
import {
  generateCandidateTests,
  type CandidateTest,
  type MutantSourceContext,
  type TestWriterConfig,
} from '../agents/test-writer.js';
import {
  buildMutantPatchFromSurvivor,
  reconstructMutatedSource,
  verifyCandidateTest,
  type SandboxConfig,
  type SandboxRunner,
  type VerificationEvidence,
} from '../agents/verifier.js';

export type HandoffStatus = 'ACCEPTED' | 'REJECTED' | 'UNVERIFIABLE' | 'BLOCKED' | 'FAILED';

export interface HandoffMutantResult {
  mutantId: string;
  candidateId: string | null;
  moduleId: string;
  status: HandoffStatus;
  baselinePassed: boolean | null;
  mutantKilled: boolean | null;
  regressionPassed: boolean | null;
  durationMs: number;
  failureReason?: string;
  evidence?: VerificationEvidence;
}

export interface HandoffPipelineInput {
  moduleId: string;
  mutationResult: MutationResult;
  originalSources: Record<string, string>;
  testWriterConfig: TestWriterConfig;
  sandboxConfig: SandboxConfig;
  existingTestContext?: string;
}

export interface HandoffPipelineDeps {
  sandboxRunner?: SandboxRunner;
  generateTestsFn?: (
    request: TestGenerationRequest,
    config: TirionConfig,
    deps?: TirionAdapterDeps
  ) => Promise<TestGenerationResult>;
  tirionDeps?: TirionAdapterDeps;
  sensitiveValues?: string[];
  now?: () => number;
}

export interface HandoffPipelineResult {
  moduleId: string;
  totalSurvivors: number;
  verifiableSurvivors: number;
  accepted: number;
  rejected: number;
  unverifiable: number;
  blocked: number;
  failed: number;
  results: HandoffMutantResult[];
}

function mapVerificationStatus(ev: VerificationEvidence): HandoffStatus {
  if (ev.status === 'ACCEPTED') return 'ACCEPTED';
  if (ev.status === 'BLOCKED') return 'BLOCKED';
  if (ev.status === 'NEEDS_YOU') return 'UNVERIFIABLE';
  return 'REJECTED';
}

export async function runMutationToVerificationHandoff(
  input: HandoffPipelineInput,
  deps: HandoffPipelineDeps = {}
): Promise<HandoffPipelineResult> {
  const now = deps.now ?? Date.now;
  const results: HandoffMutantResult[] = [];
  const sourceContexts: Record<string, MutantSourceContext> = {};
  const survivorsById = new Map<string, Survivor>();
  const mutatedSourceById = new Map<string, string>();

  // 1. Identify surviving mutants and reconstruct exact mutated source.
  for (const survivor of input.mutationResult.survivors) {
    if (survivor.status.toLowerCase() !== 'survived') {
      continue;
    }

    survivorsById.set(survivor.id, survivor);
    const originalSource = input.originalSources[survivor.file];
    if (!originalSource || originalSource.trim().length === 0) {
      results.push({
        mutantId: survivor.id,
        candidateId: null,
        moduleId: input.moduleId,
        status: 'UNVERIFIABLE',
        baselinePassed: null,
        mutantKilled: null,
        regressionPassed: null,
        durationMs: 0,
        failureReason: `Missing original source for ${survivor.file}`,
      });
      continue;
    }

    const patch = buildMutantPatchFromSurvivor(survivor);
    const mutatedSource = patch ? reconstructMutatedSource(originalSource, patch) : null;
    if (!patch || !mutatedSource) {
      results.push({
        mutantId: survivor.id,
        candidateId: null,
        moduleId: input.moduleId,
        status: 'UNVERIFIABLE',
        baselinePassed: null,
        mutantKilled: null,
        regressionPassed: null,
        durationMs: 0,
        failureReason: `Cannot reconstruct exact mutated source for mutant ${survivor.id}`,
      });
      continue;
    }

    mutatedSourceById.set(survivor.id, mutatedSource);
    sourceContexts[survivor.id] = {
      originalSource,
      mutantDescription: `${survivor.mutator} replacement "${survivor.replacement}" at ${survivor.file}:${survivor.line}`,
      ...(input.existingTestContext ? { existingTestContext: input.existingTestContext } : {}),
    };
  }

  const verifiableSurvivors = Object.keys(sourceContexts);
  if (verifiableSurvivors.length === 0) {
    return {
      moduleId: input.moduleId,
      totalSurvivors: input.mutationResult.survivors.length,
      verifiableSurvivors: 0,
      accepted: 0,
      rejected: 0,
      unverifiable: results.filter((r) => r.status === 'UNVERIFIABLE').length,
      blocked: 0,
      failed: 0,
      results,
    };
  }

  // 2. Generate untrusted candidate tests for verifiable surviving mutants.
  const writerResult = await generateCandidateTests(
    {
      moduleId: input.moduleId,
      mutationResult: input.mutationResult,
      sourceContexts,
      config: input.testWriterConfig,
    },
    {
      generate: deps.generateTestsFn,
      tirionDeps: deps.tirionDeps,
      now,
    }
  );

  const candidateByMutant = new Map<string, CandidateTest>();
  for (const cand of writerResult.candidates) {
    candidateByMutant.set(cand.mutantId, cand);
  }

  // 3. Verify each candidate against exact original & reconstructed mutated source.
  for (const mutantId of verifiableSurvivors) {
    const survivor = survivorsById.get(mutantId)!;
    const candidate = candidateByMutant.get(mutantId);
    if (!candidate) {
      const statusEntry = writerResult.perMutantStatus.find((s) => s.mutantId === mutantId);
      results.push({
        mutantId,
        candidateId: null,
        moduleId: input.moduleId,
        status: 'FAILED',
        baselinePassed: null,
        mutantKilled: null,
        regressionPassed: null,
        durationMs: statusEntry?.durationMs ?? 0,
        failureReason: statusEntry?.errorMessage ?? 'Test Writer did not produce a valid candidate',
      });
      continue;
    }

    const candidateId = `cand-${mutantId}`;
    const originalSource = input.originalSources[survivor.file]!;
    const mutatedSource = mutatedSourceById.get(mutantId)!;

    const evidence = await verifyCandidateTest(
      {
        candidateId,
        candidate,
        expectedMutant: {
          mutantId: survivor.id,
          file: survivor.file,
          line: survivor.line,
        },
        originalSource,
        mutatedSource,
        sandboxConfig: input.sandboxConfig,
      },
      {
        sandboxRunner: deps.sandboxRunner,
        sensitiveValues: deps.sensitiveValues,
        now,
      }
    );

    const status = mapVerificationStatus(evidence);
    results.push({
      mutantId,
      candidateId,
      moduleId: input.moduleId,
      status,
      baselinePassed: evidence.baselineResult ? evidence.baselineResult.passed : null,
      mutantKilled: evidence.mutantResult ? !evidence.mutantResult.passed : null,
      regressionPassed: evidence.regressionResult ? evidence.regressionResult.passed : null,
      durationMs: evidence.durationMs,
      ...(evidence.errorMessage ? { failureReason: evidence.errorMessage } : {}),
      evidence,
    });
  }

  return {
    moduleId: input.moduleId,
    totalSurvivors: input.mutationResult.survivors.length,
    verifiableSurvivors: verifiableSurvivors.length,
    accepted: results.filter((r) => r.status === 'ACCEPTED').length,
    rejected: results.filter((r) => r.status === 'REJECTED').length,
    unverifiable: results.filter((r) => r.status === 'UNVERIFIABLE').length,
    blocked: results.filter((r) => r.status === 'BLOCKED').length,
    failed: results.filter((r) => r.status === 'FAILED').length,
    results,
  };
}
