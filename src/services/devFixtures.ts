import type { PatrolRun } from '../types/patrol';

/**
 * Clearly separated development fixtures for local UI testing only.
 * Not imported or rendered in production.
 */
export const DEV_SAMPLE_RUNS: PatrolRun[] = [
  {
    id: 'run-004',
    runNumber: '#004',
    repository: 'example/typescript-utils',
    date: 'Dec 21, 2026',
    runtime: '7h 24m',
    status: 'completed',
    branch: 'main',
    reportPath: '/runs/004/report',
  },
  {
    id: 'run-003',
    runNumber: '#003',
    repository: 'example/validator',
    date: 'Dec 20, 2026',
    runtime: '42m',
    status: 'interrupted',
    branch: 'main',
    reportPath: '/runs/003/report',
  },
];
