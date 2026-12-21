import { Octokit } from '@octokit/rest';
import { redactSecrets } from '../agents/verifier.js';

export type CheckConclusion = 'success' | 'failure' | 'neutral' | 'pending';

export interface CheckAnnotation {
  path: string;
  startLine: number;
  endLine: number;
  level: 'notice' | 'warning' | 'failure';
  message: string;
  title?: string;
}

export interface PublishCheckRunInput {
  owner: string;
  repo: string;
  headSha: string;
  name: string;
  runId: string;
  moduleId: string;
  verificationAccepted: boolean;
  sonarGatePassed: boolean;
  conclusion?: CheckConclusion;
  title: string;
  summary: string;
  details?: string;
  annotations?: CheckAnnotation[];
  existingCheckRunId?: number;
}

export interface GitHubConfig {
  token?: string;
  maxRetries?: number;
  retryDelayMs?: number;
}

export interface GitHubChecksClient {
  createCheckRun: (params: Record<string, unknown>) => Promise<{ id: number; html_url: string | null }>;
  updateCheckRun: (params: Record<string, unknown>) => Promise<{ id: number; html_url: string | null }>;
}

export interface GitHubAdapterDeps {
  client?: GitHubChecksClient;
  sleep?: (ms: number) => Promise<void>;
}

export interface PublishCheckRunResult {
  checkRunId: number;
  htmlUrl: string | null;
  conclusion: CheckConclusion;
  annotationsPublished: number;
  idempotencyKey: string;
}

export class GitHubAdapterError extends Error {
  public readonly statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = 'GitHubAdapterError';
    this.statusCode = statusCode;
  }
}

const MAX_ANNOTATIONS_PER_REQUEST = 50;

function resolveGitHubToken(config: GitHubConfig): string {
  const token = config.token ?? process.env.GITHUB_TOKEN;
  if (!token || token.trim().length === 0) {
    throw new GitHubAdapterError('Missing GITHUB_TOKEN environment variable');
  }
  return token.trim();
}

export function resolveCheckConclusion(input: PublishCheckRunInput): CheckConclusion {
  if (input.conclusion === 'pending') {
    return 'pending';
  }
  if (!input.verificationAccepted || !input.sonarGatePassed) {
    return 'failure';
  }
  return input.conclusion ?? 'success';
}

function createDefaultClient(token: string): GitHubChecksClient {
  const octokit = new Octokit({ auth: token });
  return {
    createCheckRun: async (params) => {
      const res = await octokit.rest.checks.create(
        params as unknown as Parameters<typeof octokit.rest.checks.create>[0]
      );
      return { id: res.data.id, html_url: res.data.html_url };
    },
    updateCheckRun: async (params) => {
      const res = await octokit.rest.checks.update(
        params as unknown as Parameters<typeof octokit.rest.checks.update>[0]
      );
      return { id: res.data.id, html_url: res.data.html_url };
    },
  };
}

async function withRateLimitRetry<T>(
  fn: () => Promise<T>,
  token: string,
  config: GitHubConfig,
  sleep: (ms: number) => Promise<void>
): Promise<T> {
  const maxRetries = config.maxRetries ?? 2;
  const baseDelay = config.retryDelayMs ?? 250;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const isRateLimit = status === 429 || (status === 403 && /rate limit/i.test(String(err)));
      const isTransient = isRateLimit || (status !== undefined && status >= 500);

      if (isTransient && attempt < maxRetries) {
        await sleep(baseDelay * Math.pow(2, attempt));
        continue;
      }

      const rawMsg = err instanceof Error ? err.message : String(err);
      throw new GitHubAdapterError(
        `GitHub Checks API error: ${redactSecrets(rawMsg, [token])}`,
        status
      );
    }
  }

  throw new GitHubAdapterError('GitHub Checks API request failed');
}

export async function publishCheckRun(
  input: PublishCheckRunInput,
  config: GitHubConfig = {},
  deps: GitHubAdapterDeps = {}
): Promise<PublishCheckRunResult> {
  const token = resolveGitHubToken(config);
  const client = deps.client ?? createDefaultClient(token);
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  const conclusion = resolveCheckConclusion(input);
  const idempotencyKey = `${input.runId}:${input.moduleId}:${input.headSha}`;
  const annotations = (input.annotations ?? []).map((a) => ({
    path: a.path,
    start_line: a.startLine,
    end_line: a.endLine,
    annotation_level: a.level,
    message: redactSecrets(a.message, [token]),
    ...(a.title ? { title: a.title } : {}),
  }));

  const firstBatch = annotations.slice(0, MAX_ANNOTATIONS_PER_REQUEST);
  const basePayload: Record<string, unknown> = {
    owner: input.owner,
    repo: input.repo,
    name: input.name,
    head_sha: input.headSha,
    external_id: idempotencyKey,
    status: conclusion === 'pending' ? 'in_progress' : 'completed',
    ...(conclusion !== 'pending' ? { conclusion } : {}),
    output: {
      title: redactSecrets(input.title, [token]),
      summary: redactSecrets(input.summary, [token]),
      ...(input.details ? { text: redactSecrets(input.details, [token]) } : {}),
      annotations: firstBatch,
    },
  };

  const created = input.existingCheckRunId
    ? await withRateLimitRetry(
        () => client.updateCheckRun({ ...basePayload, check_run_id: input.existingCheckRunId }),
        token,
        config,
        sleep
      )
    : await withRateLimitRetry(() => client.createCheckRun(basePayload), token, config, sleep);

  for (let i = MAX_ANNOTATIONS_PER_REQUEST; i < annotations.length; i += MAX_ANNOTATIONS_PER_REQUEST) {
    const batch = annotations.slice(i, i + MAX_ANNOTATIONS_PER_REQUEST);
    await withRateLimitRetry(
      () =>
        client.updateCheckRun({
          owner: input.owner,
          repo: input.repo,
          check_run_id: created.id,
          output: {
            title: redactSecrets(input.title, [token]),
            summary: redactSecrets(input.summary, [token]),
            annotations: batch,
          },
        }),
      token,
      config,
      sleep
    );
  }

  return {
    checkRunId: created.id,
    htmlUrl: created.html_url,
    conclusion,
    annotationsPublished: annotations.length,
    idempotencyKey,
  };
}
