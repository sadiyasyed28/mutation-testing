import { describe, expect, it, vi } from 'vitest';
import {
  getProjectMeasures,
  getProjectQualitySnapshot,
  getReliabilityIssues,
  SonarQubeError,
} from '../src/adapters/sonarqube.js';

function makeResponse(body: unknown, status = 200): Response {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return new Response(text, {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const TOKEN = 'squ_super_secret_test_token';
const FIXED_TIME = '2026-12-20T14:45:00.000Z';

describe('SonarQube Cloud adapter', () => {
  it('1. retrieves and normalizes project measures', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeResponse({
        component: {
          key: 'org_proj',
          measures: [
            { metric: 'coverage', value: '82.5' },
            { metric: 'line_coverage', value: '85.0' },
            { metric: 'branch_coverage', value: '70.0' },
            { metric: 'complexity', value: '14' },
            { metric: 'cognitive_complexity', value: '9' },
            { metric: 'ncloc', value: '240' },
            { metric: 'duplicated_lines_density', value: '0' },
            { metric: 'reliability_rating', value: '1.0' },
          ],
        },
      })
    );

    const result = await getProjectMeasures(
      { projectKey: 'org_proj', token: TOKEN },
      { fetch: fetchMock, now: () => FIXED_TIME }
    );

    expect(result.projectKey).toBe('org_proj');
    expect(result.retrievedAt).toBe(FIXED_TIME);
    expect(result.metrics.coverage).toBe(82.5);
    expect(result.metrics.duplicationPercentage).toBe(0);
    expect(result.metrics.linesOfCode).toBe(240);
    expect(result.missingMetrics).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('2. retrieves reliability issues and builds a project snapshot', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        makeResponse({
          component: {
            key: 'org_proj',
            measures: [{ metric: 'coverage', value: '90.0' }],
          },
        })
      )
      .mockResolvedValueOnce(
        makeResponse({
          paging: { pageIndex: 1, pageSize: 100, total: 1 },
          issues: [
            {
              key: 'issue-1',
              component: 'org_proj:src/discount.ts',
              line: 5,
              message: 'Handle boundary condition',
              type: 'BUG',
              severity: 'MAJOR',
              impacts: [{ softwareQuality: 'RELIABILITY', severity: 'HIGH' }],
              status: 'OPEN',
              rule: 'typescript:S1234',
            },
          ],
        })
      );

    const snapshot = await getProjectQualitySnapshot(
      { projectKey: 'org_proj', token: TOKEN },
      { fetch: fetchMock, now: () => FIXED_TIME }
    );

    expect(snapshot.project.projectKey).toBe('org_proj');
    expect(snapshot.issues).toHaveLength(1);
    expect(snapshot.issues[0]?.line).toBe(5);
    expect(snapshot.issues[0]?.impacts?.[0]?.softwareQuality).toBe('RELIABILITY');
    expect(snapshot.metadata.totalIssues).toBe(1);
    expect(snapshot.metadata.isPaginationComplete).toBe(true);
  });

  it('3. fails clearly when SONAR_TOKEN is missing', async () => {
    const original = process.env.SONAR_TOKEN;
    delete process.env.SONAR_TOKEN;
    try {
      await expect(getProjectMeasures({ projectKey: 'org_proj' })).rejects.toThrow(
        /missing SONAR_TOKEN/i
      );
    } finally {
      if (original !== undefined) process.env.SONAR_TOKEN = original;
    }
  });

  it('4. does not retry HTTP 401 authentication failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue(makeResponse({}, 401));
    await expect(
      getProjectMeasures({ projectKey: 'org_proj', token: TOKEN, maxRetries: 2 }, { fetch: fetchMock })
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('5. does not retry HTTP 403 permission denied', async () => {
    const fetchMock = vi.fn().mockResolvedValue(makeResponse({}, 403));
    await expect(
      getProjectMeasures({ projectKey: 'org_proj', token: TOKEN, maxRetries: 2 }, { fetch: fetchMock })
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('6. represents missing metrics as null instead of fabricated zero', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeResponse({
        component: {
          key: 'org_proj',
          measures: [{ metric: 'ncloc', value: '120' }],
        },
      })
    );

    const result = await getProjectMeasures(
      { projectKey: 'org_proj', token: TOKEN },
      { fetch: fetchMock }
    );

    expect(result.metrics.linesOfCode).toBe(120);
    expect(result.metrics.coverage).toBeNull();
    expect(result.metrics.branchCoverage).toBeNull();
    expect(result.missingMetrics).toContain('coverage');
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('7. handles empty issue results cleanly', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeResponse({
        paging: { pageIndex: 1, pageSize: 100, total: 0 },
        issues: [],
      })
    );

    const result = await getReliabilityIssues(
      { projectKey: 'org_proj', token: TOKEN },
      { fetch: fetchMock }
    );

    expect(result.issues).toEqual([]);
    expect(result.totalIssues).toBe(0);
    expect(result.retrievedIssues).toBe(0);
    expect(result.isPaginationComplete).toBe(true);
  });

  it('8. paginates across multiple pages of issues', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        makeResponse({
          paging: { pageIndex: 1, pageSize: 1, total: 2 },
          issues: [{ key: 'i1', component: 'a.ts', message: 'm1', type: 'BUG', status: 'OPEN', rule: 'r1' }],
        })
      )
      .mockResolvedValueOnce(
        makeResponse({
          paging: { pageIndex: 2, pageSize: 1, total: 2 },
          issues: [{ key: 'i2', component: 'b.ts', message: 'm2', type: 'BUG', status: 'OPEN', rule: 'r2' }],
        })
      );

    const result = await getReliabilityIssues(
      { projectKey: 'org_proj', token: TOKEN, pageSize: 1 },
      { fetch: fetchMock }
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.issues.map((i) => i.key)).toEqual(['i1', 'i2']);
    expect(result.totalIssues).toBe(2);
    expect(result.isPaginationComplete).toBe(true);
  });

  it('9. retries HTTP 429 with exponential backoff', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(makeResponse({}, 429))
      .mockResolvedValueOnce(
        makeResponse({
          component: { key: 'org_proj', measures: [{ metric: 'ncloc', value: '50' }] },
        })
      );

    const result = await getProjectMeasures(
      { projectKey: 'org_proj', token: TOKEN, maxRetries: 2, retryDelayMs: 10 },
      { fetch: fetchMock, sleep }
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(10);
    expect(result.metrics.linesOfCode).toBe(50);
  });

  it('10. retries transient HTTP 5xx responses', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(makeResponse({}, 503))
      .mockResolvedValueOnce(
        makeResponse({
          component: { key: 'org_proj', measures: [{ metric: 'complexity', value: '7' }] },
        })
      );

    const result = await getProjectMeasures(
      { projectKey: 'org_proj', token: TOKEN, maxRetries: 2, retryDelayMs: 5 },
      { fetch: fetchMock, sleep }
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.metrics.complexity).toBe(7);
  });

  it('11. aborts and throws on request timeout', async () => {
    const fetchMock = vi.fn().mockRejectedValue(Object.assign(new Error('Aborted'), { name: 'AbortError' }));

    await expect(
      getProjectMeasures({ projectKey: 'org_proj', token: TOKEN, timeoutMs: 25 }, { fetch: fetchMock })
    ).rejects.toThrow(/timed out/i);
  });

  it('12. throws SonarQubeError on malformed JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(makeResponse('{broken-json', 200));

    await expect(
      getProjectMeasures({ projectKey: 'org_proj', token: TOKEN }, { fetch: fetchMock })
    ).rejects.toThrow(/malformed json/i);
  });

  it('13. throws SonarQubeError on unexpected response schema', async () => {
    const fetchMock = vi.fn().mockResolvedValue(makeResponse({ unexpected: true }, 200));

    await expect(
      getProjectMeasures({ projectKey: 'org_proj', token: TOKEN }, { fetch: fetchMock })
    ).rejects.toThrow(/unexpected sonarQube measures response schema/i);
  });

  it('14. passes optional branch parameter to API requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeResponse({ component: { key: 'org_proj', measures: [] } })
    );

    await getProjectMeasures(
      { projectKey: 'org_proj', branch: 'feature/core-engine', token: TOKEN },
      { fetch: fetchMock }
    );

    const calledUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(calledUrl).toContain('branch=feature%2Fcore-engine');
  });

  it('15. never exposes SONAR_TOKEN in error messages', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error(`Request failed with token ${TOKEN}`));

    let caught: unknown;
    try {
      await getProjectMeasures(
        { projectKey: 'org_proj', token: TOKEN, maxRetries: 0 },
        { fetch: fetchMock }
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(SonarQubeError);
    expect((caught as Error).message).not.toContain(TOKEN);
    expect((caught as Error).message).toContain('[REDACTED]');
  });
});
