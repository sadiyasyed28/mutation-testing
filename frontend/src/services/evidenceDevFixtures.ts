import type { ExecutionEvidenceData, HeartbeatIntervalData } from '../types/evidence';

function buildDevHeartbeatIntervals(count: number): HeartbeatIntervalData[] {
  return Array.from({ length: count }, (_, idx) => {
    const minutesTotal = 22 * 60 + Math.round((idx / count) * 444);
    const hours = Math.floor(minutesTotal / 60) % 24;
    const mins = minutesTotal % 60;
    const timestamp = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
    return {
      id: `hb-${idx}`,
      timestamp,
      expected: 4,
      received: 4,
      missing: 0,
      status: 'ok',
    };
  });
}

/**
 * Clearly separated development fixture for Screen 03 (Execution Evidence).
 * Not imported or rendered as real backend data in production.
 */
export const DEV_EXECUTION_EVIDENCE_FIXTURE: ExecutionEvidenceData = {
  runId: '004',
  runNumber: '#004',
  status: 'completed',
  dateRange: 'Dec 20–21, 2026',
  repository: 'target-repo',
  branch: 'main',
  unattendedRuntime: '7h 24m',
  qualifyingRequirementMet: true,
  qualifyingRequirementLabel: '6-hour requirement met',
  humanInterventions: 0,
  heartbeatCoverage: 100,
  duplicateWork: 0,
  isContinuous: true,
  heartbeatIntervalSeconds: 60,
  heartbeatLabels: ['22:00', '00:00', '02:00', '04:00', '05:24'],
  heartbeatIntervals: buildDevHeartbeatIntervals(111),
  expectedHeartbeats: 444,
  receivedHeartbeats: 444,
  missingHeartbeats: 0,
  agents: [
    {
      key: 'planner',
      name: 'Planner',
      description: 'Ranked 12 modules using SonarQube risk data',
      result: '12 modules queued',
      status: 'completed',
    },
    {
      key: 'mutator',
      name: 'Mutator',
      description: 'Ran Stryker and prioritized surviving mutants',
      result: '12 modules processed',
      status: 'completed',
    },
    {
      key: 'test_writer',
      name: 'Test Writer',
      description: 'Invoked Tirion to generate targeted tests',
      result: '32 accepted tests',
      status: 'completed',
    },
    {
      key: 'verifier',
      name: 'Verifier',
      description: 'Checked tests, mutation scores and quality gates',
      result: '8 modules accepted',
      status: 'completed',
    },
    {
      key: 'pr_agent',
      name: 'PR Agent',
      description: 'Created pull requests for approved modules',
      result: '8 PRs created',
      status: 'completed',
    },
    {
      key: 'reporter',
      name: 'Reporter',
      description: 'Generated and delivered the morning report',
      result: 'Report delivered',
      status: 'completed',
    },
  ],
  logs: [
    {
      id: 'log-1',
      timestamp: '22:00:00',
      level: 'INFO',
      source: 'Workflow',
      message: 'Nightly run initialized',
    },
    {
      id: 'log-2',
      timestamp: '22:00:12',
      level: 'INFO',
      source: 'Planner',
      message: 'SonarQube risk analysis completed',
    },
    {
      id: 'log-3',
      timestamp: '22:04:18',
      level: 'INFO',
      source: 'Mutator',
      message: '12 surviving mutants detected in auth.ts',
    },
    {
      id: 'log-4',
      timestamp: '22:13:09',
      level: 'PASS',
      source: 'Verifier',
      message: 'Mutation score improved: 65% → 90%',
    },
    {
      id: 'log-5',
      timestamp: '22:13:14',
      level: 'PASS',
      source: 'PR Agent',
      message: 'Pull request #24 created',
    },
    {
      id: 'log-6',
      timestamp: '02:14:00',
      level: 'WARN',
      source: 'Mutator',
      message: 'cache.ts exceeded mutation budget',
    },
    {
      id: 'log-7',
      timestamp: '03:48:21',
      level: 'ERROR',
      source: 'Verifier',
      message: 'serializer.ts candidate rejected',
    },
    {
      id: 'log-8',
      timestamp: '05:24:00',
      level: 'INFO',
      source: 'Reporter',
      message: 'Morning report generated',
    },
  ],
  crashRecovery: {
    runNumber: '#005',
    status: 'passed',
    recoveryTimeLabel: '27s',
    repeatedModules: 0,
    duplicatePrs: 0,
    events: [
      {
        id: 'cr-1',
        title: 'Process terminated',
        meta: '14:32:08 · Module 4',
        description: 'Process killed during the writing stage.',
        kind: 'terminated',
      },
      {
        id: 'cr-2',
        title: 'Checkpoint restored',
        meta: '14:32:31 · Omega',
        description: 'Previously saved workflow state recovered.',
        kind: 'checkpoint',
      },
      {
        id: 'cr-3',
        title: 'Execution resumed',
        meta: '14:32:35 · Module 4',
        description: 'Workflow continued from its saved step.',
        kind: 'resumed',
      },
      {
        id: 'cr-4',
        title: 'Recovery verified',
        meta: '14:33:02 · Verification completed',
        description: 'No completed modules repeated.',
        kind: 'verified',
      },
    ],
  },
  artifacts: [
    {
      id: 'art-patrol-gate',
      title: 'Patrol quality gate',
      description: 'SonarQube analysis of the Night Patrol repository.',
      kind: 'external',
      available: false,
    },
    {
      id: 'art-target-gate',
      title: 'Target repository analysis',
      description: 'SonarQube results for the inspected codebase.',
      kind: 'external',
      available: false,
    },
    {
      id: 'art-prs',
      title: 'GitHub pull requests',
      description: 'Review all accepted test improvements.',
      url: 'https://github.com',
      kind: 'external',
      available: true,
    },
    {
      id: 'art-raw-log',
      title: 'Raw execution log',
      description: 'Original timestamped overnight execution records.',
      kind: 'download',
      available: false,
    },
    {
      id: 'art-human-log',
      title: 'Human input log',
      description: 'Recorded human interactions during execution.',
      kind: 'download',
      available: false,
    },
    {
      id: 'art-recovery-log',
      title: 'Recovery test log',
      description: 'Checkpoint and resume verification.',
      kind: 'download',
      available: false,
    },
    {
      id: 'art-report-md',
      title: 'Morning report',
      description: 'Generated Markdown report.',
      kind: 'download',
      available: false,
    },
  ],
  auditLogs: [
    {
      id: 'aud-hb',
      title: 'Complete heartbeat records',
      description: '444 interval checks recorded at 60-second cadence.',
    },
    {
      id: 'aud-hi',
      title: 'Human input events',
      description: '0 recorded human inputs during execution.',
    },
    {
      id: 'aud-cp',
      title: 'Checkpoint history',
      description: 'Omega state snapshots saved between workflow steps.',
    },
  ],
};
