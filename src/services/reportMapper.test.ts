import { describe, expect, it } from 'vitest';
import type { BackendRunStatus } from './patrolApi';
import {
  mapToExecutionEvidence,
  mapToMorningReport,
  type BackendPatrolReport,
} from './reportMapper';

const baseStatus: BackendRunStatus = {
  runId: 'run-12345678',
  moduleId: 'pricing',
  status: 'COMPLETED',
  stage: 'completed',
  createdAt: '2026-12-22T00:00:00.000Z',
  updatedAt: '2026-12-22T00:01:00.000Z',
};

const baseReport: BackendPatrolReport = {
  runId: 'run-12345678',
  status: 'COMPLETED',
  startedAt: '2026-12-22T00:00:00.000Z',
  completedAt: '2026-12-22T00:01:00.000Z',
  durationMs: 60_000,
  mutationResult: {
    status: 'COMPLETED',
    total: 20,
    killed: 15,
    survived: 5,
    mutationScore: 75,
  },
  executionPlan: {
    repository: { name: 'mutation-testing', branch: 'feature/core-engine' },
  },
  handoff: {
    moduleId: 'pricing',
    totalSurvivors: 5,
    verifiableSurvivors: 5,
    accepted: 2,
    rejected: 1,
    unverifiable: 1,
    blocked: 0,
    failed: 1,
  },
  summary: {
    totalSurvivors: 5,
    verifiableSurvivors: 5,
    accepted: 2,
    rejected: 1,
    unverifiable: 1,
    blocked: 0,
    failed: 1,
  },
  warnings: ['One mutant unverifiable'],
  errors: ['One generation failed'],
};

describe('reportMapper', () => {
  it('1. maps real PatrolReport fields into MorningReportData', () => {
    const mapped = mapToMorningReport(baseStatus, baseReport);

    expect(mapped.runId).toBe('run-12345678');
    expect(mapped.repository).toBe('mutation-testing');
    expect(mapped.branch).toBe('feature/core-engine');
    expect(mapped.mutationScoreBefore).toBe(75);
    expect(mapped.mutationScoreAfter).toBe(75);
    expect(mapped.totalTestsAdded).toBe(2);
    expect(mapped.modules[0]?.qualityGate).toBe('not_evaluated');
    expect(mapped.modules[0]?.status).toBe('accepted');
    expect(mapped.verification.sonarqubeGatesPassed).toBeNull();
    expect(mapped.modelUsage).toBeNull();
    expect(mapped.attentionItems).toHaveLength(1);
    expect(mapped.failures).toHaveLength(1);
  });

  it('2. leaves missing fields as null when report is unavailable', () => {
    const mapped = mapToMorningReport({ ...baseStatus, status: 'RUNNING', stage: 'running' }, null);

    expect(mapped.status).toBe('running');
    expect(mapped.mutationScoreBefore).toBeNull();
    expect(mapped.mutationScoreAfter).toBeNull();
    expect(mapped.totalTestsAdded).toBeNull();
    expect(mapped.modules).toEqual([]);
    expect(mapped.verification.allAcceptedTestsPassed).toBeNull();
  });

  it('3. maps FAILED and INTERRUPTED statuses honestly', () => {
    const failed = mapToMorningReport(
      { ...baseStatus, status: 'FAILED', errorMessage: 'Stryker crashed' },
      null
    );
    expect(failed.status).toBe('failed');
    expect(failed.failures[0]?.explanation).toBe('Stryker crashed');

    const interrupted = mapToMorningReport(
      { ...baseStatus, status: 'INTERRUPTED', stage: 'interrupted' },
      null
    );
    expect(interrupted.status).toBe('interrupted');
    expect(interrupted.executionSummary.unexpectedInterruptions).toBe(1);
  });

  it('4. maps real Mutator/Verifier evidence with no fake heartbeats or crash recovery', () => {
    const ev = mapToExecutionEvidence(baseStatus, baseReport);

    expect(ev.heartbeatIntervals).toEqual([]);
    expect(ev.heartbeatCoverage).toBeNull();
    expect(ev.crashRecovery).toBeNull();
    expect(ev.qualifyingRequirementMet).toBe(false);
    expect(ev.agents).toHaveLength(2);
    expect(ev.agents[0]?.name).toBe('Mutator');
    expect(ev.agents[1]?.name).toBe('Verifier');
    expect(ev.logs).toHaveLength(2);
  });

  it('5. returns empty agents and logs when backend report is null', () => {
    const ev = mapToExecutionEvidence(baseStatus, null);

    expect(ev.agents).toEqual([]);
    expect(ev.logs).toEqual([]);
    expect(ev.heartbeatIntervals).toEqual([]);
    expect(ev.crashRecovery).toBeNull();
  });

  it('6. displays actual mutationScoreAfter and counts for PARTIAL runs', () => {
    const partialReport: BackendPatrolReport = {
      ...baseReport,
      status: 'PARTIAL',
      mutationResult: {
        status: 'COMPLETED',
        total: 20,
        killed: 15,
        survived: 5,
        timeout: 0,
        noCoverage: 0,
        errors: 0,
        mutationScore: 75,
      },
    };
    const mapped = mapToMorningReport(
      { ...baseStatus, status: 'PARTIAL', stage: 'completed' },
      partialReport
    );

    expect(mapped.mutationScoreAfter).toBe(75);
    expect(mapped.narrativeSummary).toContain('PARTIAL');
    expect(mapped.narrativeSummary).toContain('15 killed');
    expect(mapped.narrativeSummary).toContain('5 survived');
    expect(mapped.narrativeSummary).toContain('0 timeout');
    expect(mapped.narrativeSummary).toContain('0 no coverage');
    expect(mapped.narrativeSummary).toContain('0 errors');
    expect(mapped.narrativeSummary).toContain('2 accepted');
    expect(mapped.narrativeSummary).toContain('1 rejected');
    expect(mapped.narrativeSummary).toContain('1 unverifiable');
    expect(mapped.narrativeSummary).toContain('0 blocked');
    expect(mapped.narrativeSummary).toContain('1 failed');
  });
});
