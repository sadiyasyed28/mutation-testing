export const DEFAULT_SONAR_BASE_URL = 'https://sonarcloud.io';

export const DEFAULT_METRIC_KEYS = [
  'coverage',
  'line_coverage',
  'branch_coverage',
  'complexity',
  'cognitive_complexity',
  'ncloc',
  'duplicated_lines_density',
  'reliability_rating',
] as const;

export type SonarMetricKey = (typeof DEFAULT_METRIC_KEYS)[number];

export interface SonarQubeConfig {
  projectKey: string;
  branch?: string;
  token?: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  pageSize?: number;
  maxPages?: number;
}

export interface SonarQubeClientDeps {
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => string;
}

/**
 * Temporary adapter-local contract until shared types are added under packages/types.
 * Unavailable metrics are explicitly `null` — never fabricated as `0`.
 */
export interface QualityMetrics {
  coverage: number | null;
  lineCoverage: number | null;
  branchCoverage: number | null;
  complexity: number | null;
  cognitiveComplexity: number | null;
  linesOfCode: number | null;
  duplicationPercentage: number | null;
  reliabilityRating: number | null;
  rawValues: Record<string, string>;
}

export interface ReliabilityIssue {
  key: string;
  component: string;
  line: number | null;
  message: string;
  type: string;
  severity: string | null;
  impacts?: Array<{ softwareQuality: string; severity: string }>;
  status: string;
  rule: string;
}

export interface ProjectMeasuresResult {
  projectKey: string;
  branch?: string;
  retrievedAt: string;
  metrics: QualityMetrics;
  missingMetrics: string[];
  warnings: string[];
}

export interface ReliabilityIssuesResult {
  projectKey: string;
  branch?: string;
  retrievedAt: string;
  issues: ReliabilityIssue[];
  totalIssues: number;
  retrievedIssues: number;
  isPaginationComplete: boolean;
  warnings: string[];
}

export interface ProjectQualitySnapshot {
  project: {
    projectKey: string;
    branch?: string;
    retrievedAt: string;
  };
  metrics: QualityMetrics;
  issues: ReliabilityIssue[];
  metadata: {
    totalIssues: number;
    retrievedIssues: number;
    isPaginationComplete: boolean;
    warnings: string[];
    dataAvailability: {
      measuresAvailable: boolean;
      issuesAvailable: boolean;
      missingMetrics: string[];
    };
  };
}

export class SonarQubeError extends Error {
  public readonly statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = 'SonarQubeError';
    this.statusCode = statusCode;
  }
}

interface RawSonarMeasure {
  metric?: unknown;
  value?: unknown;
}

interface RawSonarMeasuresResponse {
  component?: {
    key?: unknown;
    measures?: unknown;
  };
}

interface RawSonarIssue {
  key?: unknown;
  component?: unknown;
  line?: unknown;
  message?: unknown;
  type?: unknown;
  severity?: unknown;
  impacts?: unknown;
  status?: unknown;
  rule?: unknown;
}

interface RawSonarIssuesResponse {
  total?: unknown;
  paging?: {
    pageIndex?: unknown;
    pageSize?: unknown;
    total?: unknown;
  };
  issues?: unknown;
}

function resolveToken(config: SonarQubeConfig): string {
  const token = config.token ?? process.env.SONAR_TOKEN;
  if (!token || token.trim().length === 0) {
    throw new SonarQubeError('Missing SONAR_TOKEN environment variable');
  }
  return token.trim();
}

function sanitizeMessage(message: string, token: string): string {
  if (!token) return message;
  return message.split(token).join('[REDACTED]');
}

function parseNumericMetric(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === '') {
    return null;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

async function fetchJsonWithRetry<T>(
  url: string,
  token: string,
  config: SonarQubeConfig,
  deps: SonarQubeClientDeps
): Promise<T> {
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const timeoutMs = config.timeoutMs ?? 15_000;
  const maxRetries = config.maxRetries ?? 2;
  const baseDelayMs = config.retryDelayMs ?? 250;

  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchFn(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (response.status === 401) {
        throw new SonarQubeError('SonarQube authentication failed (HTTP 401)', 401);
      }
      if (response.status === 403) {
        throw new SonarQubeError('SonarQube permission denied (HTTP 403)', 403);
      }

      if (response.status === 429 || response.status >= 500) {
        if (attempt < maxRetries) {
          await sleep(baseDelayMs * Math.pow(2, attempt));
          continue;
        }
        throw new SonarQubeError(
          `SonarQube API request failed after retries (HTTP ${response.status})`,
          response.status
        );
      }

      if (!response.ok) {
        throw new SonarQubeError(`SonarQube API error (HTTP ${response.status})`, response.status);
      }

      let text: string;
      try {
        text = await response.text();
      } catch (err) {
        throw new SonarQubeError(
          sanitizeMessage(
            `Failed to read SonarQube response body: ${err instanceof Error ? err.message : String(err)}`,
            token
          )
        );
      }

      try {
        return JSON.parse(text) as T;
      } catch {
        throw new SonarQubeError('Malformed JSON response from SonarQube API');
      }
    } catch (err) {
      clearTimeout(timer);

      if (err instanceof SonarQubeError) {
        throw err;
      }

      const isAbort =
        err instanceof Error && (err.name === 'AbortError' || err.message.toLowerCase().includes('abort'));
      if (isAbort) {
        throw new SonarQubeError(`SonarQube API request timed out after ${timeoutMs}ms`);
      }

      lastError = new SonarQubeError(
        sanitizeMessage(
          `SonarQube API network error: ${err instanceof Error ? err.message : String(err)}`,
          token
        )
      );
      if (attempt < maxRetries) {
        await sleep(baseDelayMs * Math.pow(2, attempt));
        continue;
      }
    }
  }

  throw lastError ?? new SonarQubeError('SonarQube API request failed');
}

export async function getProjectMeasures(
  config: SonarQubeConfig,
  deps: SonarQubeClientDeps = {}
): Promise<ProjectMeasuresResult> {
  const token = resolveToken(config);
  const baseUrl = (config.baseUrl ?? DEFAULT_SONAR_BASE_URL).replace(/\/+$/, '');
  const retrievedAt = (deps.now ?? (() => new Date().toISOString()))();

  const params = new URLSearchParams({
    component: config.projectKey,
    metricKeys: DEFAULT_METRIC_KEYS.join(','),
  });
  if (config.branch) {
    params.set('branch', config.branch);
  }

  const url = `${baseUrl}/api/measures/component?${params.toString()}`;
  const data = await fetchJsonWithRetry<RawSonarMeasuresResponse>(url, token, config, deps);

  if (!data || typeof data !== 'object' || !data.component || !Array.isArray(data.component.measures)) {
    throw new SonarQubeError('Unexpected SonarQube measures response schema');
  }

  const rawValues: Record<string, string> = {};
  for (const item of data.component.measures as RawSonarMeasure[]) {
    if (item && typeof item.metric === 'string' && typeof item.value === 'string') {
      rawValues[item.metric] = item.value;
    }
  }

  const missingMetrics = DEFAULT_METRIC_KEYS.filter((key) => rawValues[key] === undefined);
  const warnings: string[] = [];
  if (missingMetrics.length > 0) {
    warnings.push(`Missing metrics: ${missingMetrics.join(', ')}`);
  }

  return {
    projectKey: config.projectKey,
    ...(config.branch ? { branch: config.branch } : {}),
    retrievedAt,
    metrics: {
      coverage: parseNumericMetric(rawValues.coverage),
      lineCoverage: parseNumericMetric(rawValues.line_coverage),
      branchCoverage: parseNumericMetric(rawValues.branch_coverage),
      complexity: parseNumericMetric(rawValues.complexity),
      cognitiveComplexity: parseNumericMetric(rawValues.cognitive_complexity),
      linesOfCode: parseNumericMetric(rawValues.ncloc),
      duplicationPercentage: parseNumericMetric(rawValues.duplicated_lines_density),
      reliabilityRating: parseNumericMetric(rawValues.reliability_rating),
      rawValues,
    },
    missingMetrics,
    warnings,
  };
}

export async function getReliabilityIssues(
  config: SonarQubeConfig,
  deps: SonarQubeClientDeps = {}
): Promise<ReliabilityIssuesResult> {
  const token = resolveToken(config);
  const baseUrl = (config.baseUrl ?? DEFAULT_SONAR_BASE_URL).replace(/\/+$/, '');
  const retrievedAt = (deps.now ?? (() => new Date().toISOString()))();
  const pageSize = Math.min(Math.max(config.pageSize ?? 100, 1), 500);
  const maxPages = config.maxPages ?? 20;

  const issues: ReliabilityIssue[] = [];
  const warnings: string[] = [];
  let totalIssues = 0;
  let page = 1;
  let isPaginationComplete = true;

  while (page <= maxPages) {
    const params = new URLSearchParams({
      componentKeys: config.projectKey,
      types: 'BUG',
      p: String(page),
      ps: String(pageSize),
    });
    if (config.branch) {
      params.set('branch', config.branch);
    }

    const url = `${baseUrl}/api/issues/search?${params.toString()}`;
    const data = await fetchJsonWithRetry<RawSonarIssuesResponse>(url, token, config, deps);

    if (!data || typeof data !== 'object' || !Array.isArray(data.issues)) {
      throw new SonarQubeError('Unexpected SonarQube issues response schema');
    }

    totalIssues =
      typeof data.paging?.total === 'number'
        ? data.paging.total
        : typeof data.total === 'number'
          ? data.total
          : issues.length + data.issues.length;

    for (const raw of data.issues as RawSonarIssue[]) {
      const impacts = Array.isArray(raw.impacts)
        ? raw.impacts
            .filter(
              (imp): imp is { softwareQuality: string; severity: string } =>
                Boolean(imp) &&
                typeof (imp as { softwareQuality?: unknown }).softwareQuality === 'string' &&
                typeof (imp as { severity?: unknown }).severity === 'string'
            )
        : undefined;

      issues.push({
        key: typeof raw.key === 'string' ? raw.key : 'unknown',
        component: typeof raw.component === 'string' ? raw.component : '',
        line: typeof raw.line === 'number' ? raw.line : null,
        message: typeof raw.message === 'string' ? raw.message : '',
        type: typeof raw.type === 'string' ? raw.type : 'UNKNOWN',
        severity: typeof raw.severity === 'string' ? raw.severity : null,
        ...(impacts && impacts.length > 0 ? { impacts } : {}),
        status: typeof raw.status === 'string' ? raw.status : 'UNKNOWN',
        rule: typeof raw.rule === 'string' ? raw.rule : '',
      });
    }

    if (issues.length >= totalIssues || data.issues.length === 0) {
      break;
    }

    if (page === maxPages) {
      isPaginationComplete = false;
      warnings.push(`Pagination stopped at maxPages=${maxPages} (${issues.length}/${totalIssues} issues retrieved)`);
      break;
    }

    page += 1;
  }

  return {
    projectKey: config.projectKey,
    ...(config.branch ? { branch: config.branch } : {}),
    retrievedAt,
    issues,
    totalIssues,
    retrievedIssues: issues.length,
    isPaginationComplete,
    warnings,
  };
}

export async function getProjectQualitySnapshot(
  config: SonarQubeConfig,
  deps: SonarQubeClientDeps = {}
): Promise<ProjectQualitySnapshot> {
  const retrievedAt = (deps.now ?? (() => new Date().toISOString()))();
  const [measuresResult, issuesResult] = await Promise.all([
    getProjectMeasures(config, { ...deps, now: () => retrievedAt }),
    getReliabilityIssues(config, { ...deps, now: () => retrievedAt }),
  ]);

  return {
    project: {
      projectKey: config.projectKey,
      ...(config.branch ? { branch: config.branch } : {}),
      retrievedAt,
    },
    metrics: measuresResult.metrics,
    issues: issuesResult.issues,
    metadata: {
      totalIssues: issuesResult.totalIssues,
      retrievedIssues: issuesResult.retrievedIssues,
      isPaginationComplete: issuesResult.isPaginationComplete,
      warnings: [...measuresResult.warnings, ...issuesResult.warnings],
      dataAvailability: {
        measuresAvailable: true,
        issuesAvailable: true,
        missingMetrics: measuresResult.missingMetrics,
      },
    },
  };
}
