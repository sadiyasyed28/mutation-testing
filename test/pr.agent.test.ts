import { describe, expect, it, vi } from 'vitest';
import {
  buildPrDescription,
  createModulePullRequest,
  type PrCandidateInput,
  type PrGitClient,
} from '../src/agents/pr.js';

const baseInput: PrCandidateInput = {
  runId: 'run-1',
  moduleId: 'pricing',
  baseBranch: 'main',
  changedFiles: [{ path: 'test/discount.boundary.test.ts', content: 'it("works", () => {});' }],
  verificationAccepted: true,
  sonarGatePassed: true,
  regressionPassed: true,
  mutationScoreBefore: 75,
  mutationScoreAfter: 90,
  coverageBefore: 80,
  coverageAfter: 85,
  survivorsKilled: 3,
  testsAdded: 2,
  runLogRef: 'runs/run-1/events.jsonl',
};

function makeClient(overrides: Partial<PrGitClient> = {}): PrGitClient {
  return {
    branchExists: vi.fn().mockResolvedValue(false),
    createBranchAndCommit: vi.fn().mockResolvedValue('abc1234'),
    findOpenPrByBranch: vi.fn().mockResolvedValue(null),
    createPullRequest: vi.fn().mockResolvedValue({ number: 42, url: 'https://github.com/org/repo/pull/42' }),
    ...overrides,
  };
}

describe('PR Agent', () => {
  it('1. creates branch and PR when all gates pass', async () => {
    const client = makeClient();
    const res = await createModulePullRequest(baseInput, client);

    expect(res.status).toBe('CREATED');
    expect(res.prNumber).toBe(42);
    expect(res.branchName).toBe('night-patrol/run-1-pricing');
    expect(client.createBranchAndCommit).toHaveBeenCalledTimes(1);
    expect(client.createPullRequest).toHaveBeenCalledTimes(1);
  });

  it('2. rejects production-file modifications via diff guard', async () => {
    const client = makeClient();
    const res = await createModulePullRequest(
      { ...baseInput, changedFiles: [{ path: 'src/discount.ts', content: 'bad' }] },
      client
    );

    expect(res.status).toBe('REJECTED');
    expect(res.rejectionReasons[0]).toMatch(/non-test file/i);
    expect(client.createBranchAndCommit).not.toHaveBeenCalled();
  });

  it('3. rejects when SonarQube gate fails, coverage drops, or mutation score does not improve', async () => {
    const client = makeClient();
    const res = await createModulePullRequest(
      {
        ...baseInput,
        sonarGatePassed: false,
        coverageAfter: 70,
        mutationScoreAfter: 75,
      },
      client
    );

    expect(res.status).toBe('REJECTED');
    expect(res.rejectionReasons.length).toBeGreaterThanOrEqual(3);
  });

  it('4. prevents duplicate PRs using idempotency/existing PR check', async () => {
    const client = makeClient({
      findOpenPrByBranch: vi.fn().mockResolvedValue({ number: 42, url: 'https://github.com/org/repo/pull/42' }),
    });

    const res = await createModulePullRequest(baseInput, client);
    expect(res.status).toBe('EXISTING');
    expect(res.prNumber).toBe(42);
    expect(client.createPullRequest).not.toHaveBeenCalled();
  });

  it('5. includes all required evidence fields in PR description', () => {
    const body = buildPrDescription(baseInput);
    expect(body).toContain('pricing');
    expect(body).toContain('75% → 90%');
    expect(body).toContain('Survivors Killed:** 3');
    expect(body).toContain('Tests Added:** 2');
    expect(body).toContain('PASSED');
    expect(body).toContain('ACCEPTED');
    expect(body).toContain('runs/run-1/events.jsonl');
  });

  it('6. handles GitHub API failures safely', async () => {
    const client = makeClient({
      createPullRequest: vi.fn().mockRejectedValue(new Error('API error with ghp_secret123456')),
    });

    const res = await createModulePullRequest(baseInput, client);
    expect(res.status).toBe('FAILED');
    expect(res.errorMessage).not.toContain('ghp_secret123456');
  });
});
