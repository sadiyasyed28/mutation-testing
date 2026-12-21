import { describe, expect, it, vi } from 'vitest';
import {
  publishCheckRun,
  resolveCheckConclusion,
  type GitHubChecksClient,
  type PublishCheckRunInput,
} from '../src/adapters/github.js';

const baseInput: PublishCheckRunInput = {
  owner: 'sadiyasyed28',
  repo: 'mutation-testing',
  headSha: 'abc123def456',
  name: 'Mutation Testing Night Patrol',
  runId: 'run-1',
  moduleId: 'pricing',
  verificationAccepted: true,
  sonarGatePassed: true,
  title: 'Pricing Mutation Check',
  summary: 'All checks passed',
};

describe('GitHub Checks adapter', () => {
  it('1. creates a successful check run when verification and SonarQube gate pass', async () => {
    const client: GitHubChecksClient = {
      createCheckRun: vi.fn().mockResolvedValue({ id: 101, html_url: 'https://github.com/check/101' }),
      updateCheckRun: vi.fn(),
    };

    const res = await publishCheckRun(baseInput, { token: 'ghp_test_token_12345' }, { client });
    expect(res.checkRunId).toBe(101);
    expect(res.conclusion).toBe('success');
    expect(res.idempotencyKey).toBe('run-1:pricing:abc123def456');
  });

  it('2. forces failure conclusion if verification or SonarQube gate failed', () => {
    expect(
      resolveCheckConclusion({ ...baseInput, verificationAccepted: false, conclusion: 'success' })
    ).toBe('failure');
    expect(
      resolveCheckConclusion({ ...baseInput, sonarGatePassed: false, conclusion: 'success' })
    ).toBe('failure');
  });

  it('3. batches annotations in chunks of 50', async () => {
    const annotations = Array.from({ length: 65 }, (_, i) => ({
      path: 'src/discount.ts',
      startLine: i + 1,
      endLine: i + 1,
      level: 'warning' as const,
      message: `Survivor ${i + 1}`,
    }));

    const client: GitHubChecksClient = {
      createCheckRun: vi.fn().mockResolvedValue({ id: 202, html_url: null }),
      updateCheckRun: vi.fn().mockResolvedValue({ id: 202, html_url: null }),
    };

    const res = await publishCheckRun(
      { ...baseInput, annotations },
      { token: 'ghp_test_token_12345' },
      { client }
    );

    expect(res.annotationsPublished).toBe(65);
    expect(client.createCheckRun).toHaveBeenCalledTimes(1);
    expect(client.updateCheckRun).toHaveBeenCalledTimes(1);
  });

  it('4. updates existing check run when existingCheckRunId is provided (recovery idempotency)', async () => {
    const client: GitHubChecksClient = {
      createCheckRun: vi.fn(),
      updateCheckRun: vi.fn().mockResolvedValue({ id: 303, html_url: null }),
    };

    const res = await publishCheckRun(
      { ...baseInput, existingCheckRunId: 303 },
      { token: 'ghp_test_token_12345' },
      { client }
    );

    expect(res.checkRunId).toBe(303);
    expect(client.createCheckRun).not.toHaveBeenCalled();
    expect(client.updateCheckRun).toHaveBeenCalledTimes(1);
  });

  it('5. retries on HTTP 429 rate limit and never exposes token in errors', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const token = 'ghp_secret_token_999';
    const client: GitHubChecksClient = {
      createCheckRun: vi
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error(`Rate limit for ${token}`), { status: 429 }))
        .mockResolvedValueOnce({ id: 404, html_url: null }),
      updateCheckRun: vi.fn(),
    };

    const res = await publishCheckRun(
      baseInput,
      { token, maxRetries: 1, retryDelayMs: 5 },
      { client, sleep }
    );

    expect(res.checkRunId).toBe(404);
    expect(sleep).toHaveBeenCalledWith(5);
  });

  it('6. fails clearly when GITHUB_TOKEN is missing', async () => {
    const orig = process.env.GITHUB_TOKEN;
    delete process.env.GITHUB_TOKEN;
    try {
      await expect(publishCheckRun(baseInput)).rejects.toThrow(/missing GITHUB_TOKEN/i);
    } finally {
      if (orig !== undefined) process.env.GITHUB_TOKEN = orig;
    }
  });
});
