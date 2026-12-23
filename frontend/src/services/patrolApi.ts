import type {
  BackendDefaults,
  PatrolConfigPayload,
  PatrolRun,
  PatrolRunCreatedResponse,
  RepositoryMetadata,
  ValidationEvent,
} from '../types/patrol';

/**
 * Typed API service interface for Night Patrol backend integration.
 *
 * When a real backend URL is configured via `VITE_API_BASE_URL`, these methods
 * communicate directly with the backend endpoints. When no backend is running,
 * methods report unavailability honestly rather than fabricating success.
 */
export interface PatrolApiService {
  getDefaults(): Promise<BackendDefaults>;
  fetchRepositoryMetadata(url: string, signal?: AbortSignal): Promise<RepositoryMetadata>;
  validateRepository(
    payload: PatrolConfigPayload,
    onEvent: (event: ValidationEvent) => void,
    signal?: AbortSignal,
  ): Promise<{ ready: boolean; error?: string }>;
  prepareRepository(payload: PatrolConfigPayload, signal?: AbortSignal): Promise<void>;
  startRun(payload: PatrolConfigPayload, signal?: AbortSignal): Promise<PatrolRunCreatedResponse>;
  getRunStatus(runId: string, signal?: AbortSignal): Promise<BackendRunStatus>;
  getRunResult(runId: string, signal?: AbortSignal): Promise<unknown>;
  cancelRun(runId: string, signal?: AbortSignal): Promise<{ runId: string; cancelled: boolean; status: string }>;
  getPreviousRuns(signal?: AbortSignal): Promise<PatrolRun[]>;
}

export interface BackendRunSummary {
  runId: string;
  moduleId: string;
  status: string;
  stage: string;
  createdAt: string;
  updatedAt: string;
}

export interface BackendRunStatus extends BackendRunSummary {
  errorMessage?: string;
}

function mapBackendStatusToPatrolStatus(status: string): PatrolRun['status'] {
  switch (status) {
    case 'COMPLETED':
    case 'PARTIAL':
      return 'completed';
    case 'RUNNING':
      return 'running';
    case 'INTERRUPTED':
      return 'interrupted';
    case 'FAILED':
    case 'BLOCKED':
    case 'CANCELLED':
    default:
      return 'failed';
  }
}

function mapSummaryToPatrolRun(summary: BackendRunSummary): PatrolRun {
  return {
    id: summary.runId,
    runNumber: summary.runId.slice(0, 8),
    repository: summary.moduleId,
    date: summary.createdAt,
    runtime: '—',
    status: mapBackendStatusToPatrolStatus(summary.status),
    reportPath: `/reports/${encodeURIComponent(summary.runId)}`,
  };
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ?? '';
const SOURCE_REPO_URL =
  (import.meta.env.VITE_SOURCE_REPO_URL as string | undefined) ?? 'https://github.com';

export function getApiBaseUrl(): string {
  return API_BASE_URL;
}

export function getConfiguredSourceRepoUrl(): string {
  return SOURCE_REPO_URL;
}

export const SESSION_TOKEN_KEY = 'night_patrol_api_token';

export class UnauthorizedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

type AuthListener = (state: { hasToken: boolean; error: string | null }) => void;
const authListeners = new Set<AuthListener>();

function readSessionToken(): string {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem(SESSION_TOKEN_KEY)?.trim() ?? '';
    }
  } catch {
    // Ignore storage access errors.
  }
  return '';
}

let runtimeApiToken = readSessionToken();
let lastAuthError: string | null = null;

function emitAuthState(): void {
  const snapshot = { hasToken: runtimeApiToken.length > 0, error: lastAuthError };
  for (const listener of authListeners) {
    listener(snapshot);
  }
}

export function subscribeAuthChange(listener: AuthListener): () => void {
  authListeners.add(listener);
  return () => {
    authListeners.delete(listener);
  };
}

export function getRememberedSessionState(): boolean {
  return readSessionToken().length > 0;
}

export function setRuntimeApiToken(token: string, rememberForSession = false): void {
  runtimeApiToken = token.trim();
  lastAuthError = null;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      if (runtimeApiToken && rememberForSession) {
        window.sessionStorage.setItem(SESSION_TOKEN_KEY, runtimeApiToken);
      } else {
        window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
      }
    }
  } catch {
    // Ignore storage access errors.
  }
  emitAuthState();
}

export function clearRuntimeApiToken(errorMessage: string | null = null): void {
  runtimeApiToken = '';
  lastAuthError = errorMessage;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch {
    // Ignore storage access errors.
  }
  emitAuthState();
}

export function hasRuntimeApiToken(): boolean {
  return runtimeApiToken.length > 0;
}

class HttpPatrolApiService implements PatrolApiService {
  private ensureBaseUrl(): string {
    if (!API_BASE_URL) {
      throw new Error(
        'Backend API is not configured. Set VITE_API_BASE_URL to connect to the Night Patrol server.',
      );
    }
    return API_BASE_URL;
  }

  private getAuthHeaders(): Record<string, string> {
    if (!runtimeApiToken) {
      throw new UnauthorizedError('API access token is required. Enter your backend access token to continue.');
    }
    return {
      Authorization: `Bearer ${runtimeApiToken}`,
    };
  }

  private checkUnauthorized(res: Response): void {
    if (res.status === 401) {
      const msg = 'Authentication failed (401): invalid or expired API access token.';
      clearRuntimeApiToken(msg);
      throw new UnauthorizedError(msg);
    }
  }

  async getDefaults(): Promise<BackendDefaults> {
    if (!API_BASE_URL) {
      return {
        executionBudget: '8h',
        advanced: {},
        sourceRepositoryUrl: SOURCE_REPO_URL,
      };
    }

    const res = await fetch(`${API_BASE_URL}/api/config/defaults`);
    if (!res.ok) {
      throw new Error(`Failed to load defaults (${res.status}).`);
    }
    return res.json() as Promise<BackendDefaults>;
  }

  async fetchRepositoryMetadata(url: string, signal?: AbortSignal): Promise<RepositoryMetadata> {
    const base = this.ensureBaseUrl();
    const res = await fetch(`${base}/api/repositories/metadata?url=${encodeURIComponent(url)}`, {
      signal,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ message: 'Unable to fetch repository metadata.' }));
      throw new Error((body as { message?: string }).message ?? `Request failed (${res.status}).`);
    }
    return res.json() as Promise<RepositoryMetadata>;
  }

  async validateRepository(
    payload: PatrolConfigPayload,
    onEvent: (event: ValidationEvent) => void,
    signal?: AbortSignal,
  ): Promise<{ ready: boolean; error?: string }> {
    const base = this.ensureBaseUrl();
    const res = await fetch(`${base}/api/repositories/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({ message: `Validation failed (${res.status}).` }));
      return {
        ready: false,
        error: (body as { message?: string }).message ?? `Validation failed (${res.status}).`,
      };
    }

    // Stream Server-Sent Events (NDJSON or SSE) if supported by the backend
    if (res.headers.get('content-type')?.includes('text/event-stream') && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const event = JSON.parse(jsonStr) as ValidationEvent;
            onEvent(event);
            if (event.status === 'error') {
              return { ready: false, error: event.errorMessage ?? 'Validation failed.' };
            }
          } catch {
            // Ignore malformed SSE chunk
          }
        }
      }
      return { ready: true };
    }

    const data = (await res.json()) as {
      ready: boolean;
      error?: string;
      stages?: ValidationEvent[];
    };
    if (Array.isArray(data.stages)) {
      for (const stage of data.stages) {
        onEvent(stage);
      }
    }
    return { ready: data.ready, error: data.error };
  }

  async prepareRepository(payload: PatrolConfigPayload, signal?: AbortSignal): Promise<void> {
    const base = this.ensureBaseUrl();
    const res = await fetch(`${base}/api/repositories/prepare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.ok) {
      throw new Error(`Failed to prepare repository (${res.status}).`);
    }
  }

  async startRun(
    payload: PatrolConfigPayload,
    signal?: AbortSignal,
  ): Promise<PatrolRunCreatedResponse> {
    const base = this.ensureBaseUrl();
    const res = await fetch(`${base}/api/patrol/runs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...this.getAuthHeaders(),
      },
      body: JSON.stringify(payload),
      signal,
    });
    this.checkUnauthorized(res);
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: 'Failed to start patrol run.' }));
      const msg = (body as { error?: string; message?: string }).error
        ?? (body as { message?: string }).message
        ?? `Failed to start run (${res.status}).`;
      throw new Error(msg);
    }
    const data = (await res.json()) as { runId: string; status: string };
    return { runId: data.runId, reportRoute: `/reports/${encodeURIComponent(data.runId)}` };
  }

  async getRunStatus(runId: string, signal?: AbortSignal): Promise<BackendRunStatus> {
    const base = this.ensureBaseUrl();
    const res = await fetch(`${base}/api/patrol/runs/${encodeURIComponent(runId)}`, {
      headers: this.getAuthHeaders(),
      signal,
    });
    this.checkUnauthorized(res);
    if (!res.ok) {
      throw new Error(`Failed to fetch run status (${res.status}).`);
    }
    return res.json() as Promise<BackendRunStatus>;
  }

  async getRunResult(runId: string, signal?: AbortSignal): Promise<unknown> {
    const base = this.ensureBaseUrl();
    const res = await fetch(`${base}/api/patrol/runs/${encodeURIComponent(runId)}/result`, {
      headers: this.getAuthHeaders(),
      signal,
    });
    this.checkUnauthorized(res);
    if (!res.ok) {
      throw new Error(`Failed to fetch run result (${res.status}).`);
    }
    return res.json();
  }

  async cancelRun(
    runId: string,
    signal?: AbortSignal,
  ): Promise<{ runId: string; cancelled: boolean; status: string }> {
    const base = this.ensureBaseUrl();
    const res = await fetch(`${base}/api/patrol/runs/${encodeURIComponent(runId)}/cancel`, {
      method: 'POST',
      headers: this.getAuthHeaders(),
      signal,
    });
    this.checkUnauthorized(res);
    if (!res.ok) {
      throw new Error(`Failed to cancel run (${res.status}).`);
    }
    return res.json() as Promise<{ runId: string; cancelled: boolean; status: string }>;
  }

  async getPreviousRuns(signal?: AbortSignal): Promise<PatrolRun[]> {
    const base = this.ensureBaseUrl();
    const res = await fetch(`${base}/api/patrol/runs`, {
      headers: this.getAuthHeaders(),
      signal,
    });
    this.checkUnauthorized(res);
    if (!res.ok) {
      throw new Error(`Failed to load previous runs (${res.status}).`);
    }
    const data = (await res.json()) as { runs?: BackendRunSummary[] };
    if (!Array.isArray(data.runs)) {
      throw new Error('Malformed previous runs response from backend.');
    }
    return data.runs.map(mapSummaryToPatrolRun);
  }
}

export const patrolApi: PatrolApiService = new HttpPatrolApiService();
