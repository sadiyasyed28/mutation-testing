import { randomUUID, timingSafeEqual } from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { redactSecrets } from '../agents/verifier.js';
import {
  runNightPatrol,
  type PatrolDeps,
  type PatrolReport,
  type PatrolRequest,
} from '../orchestrator/patrol.js';
import { cleanupManagedWorkspace, GitRepositoryInspector } from './git-inspector.js';
import {
  buildPatrolRequestFromSubmission,
  RepositoryAdapterError,
  type FrontendPatrolSubmission,
  type RepositoryInspector,
} from './repo-adapter.js';
import { PatrolRunStore, type StoredPatrolRun, type StoredRunStatus } from './store.js';

export type ApiRunStatus = StoredRunStatus;
export type RunRegistryEntry = StoredPatrolRun;

export interface PatrolApiDeps {
  store?: PatrolRunStore;
  dbPath?: string;
  corsOrigin?: string;
  apiToken?: string;
  maxConcurrentRuns?: number;
  maxBodyBytes?: number;
  rateLimitMaxRequests?: number;
  rateLimitWindowMs?: number;
  heartbeatIntervalMs?: number;
  repositoryInspector?: RepositoryInspector;
  patrolDeps?: PatrolDeps;
  runPatrol?: (request: PatrolRequest, deps?: PatrolDeps) => Promise<PatrolReport>;
  generateRunId?: () => string;
  now?: () => string;
}

const DEFAULT_MAX_BODY_BYTES = 1 * 1024 * 1024; // 1 MB
const DEFAULT_MAX_CONCURRENT_RUNS = 1;
const DEFAULT_RATE_LIMIT_MAX = 10;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;

function isAuthorizedBearer(req: IncomingMessage, expectedToken?: string): boolean {
  if (!expectedToken) {
    return true;
  }
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return false;
  }
  const provided = auth.slice('Bearer '.length).trim();
  const a = Buffer.from(provided, 'utf-8');
  const b = Buffer.from(expectedToken, 'utf-8');
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

class PayloadTooLargeError extends Error {
  constructor() {
    super('Request body exceeds maximum allowed size');
    this.name = 'PayloadTooLargeError';
  }
}

function parseAllowedOrigins(raw?: string): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s !== '*')
  );
}

function applyCorsHeaders(
  req: IncomingMessage,
  res: ServerResponse,
  allowedOrigins: Set<string>
): void {
  const origin = req.headers.origin;
  if (!origin || !allowedOrigins.has(origin)) {
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage, maxBytes = DEFAULT_MAX_BODY_BYTES): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new PayloadTooLargeError();
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  if (raw.length === 0) {
    return null;
  }
  return JSON.parse(raw);
}

function validatePatrolRequestBody(
  body: unknown
): { ok: true; request: Omit<PatrolRequest, 'runId'> } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object' };
  }
  const r = body as Record<string, unknown>;
  if (!r.repository || typeof r.repository !== 'object') {
    return { ok: false, error: 'Missing required field: repository' };
  }
  if (typeof r.moduleId !== 'string' || r.moduleId.trim().length === 0) {
    return { ok: false, error: 'Missing required string field: moduleId' };
  }
  if (typeof r.modulePath !== 'string' || r.modulePath.trim().length === 0) {
    return { ok: false, error: 'Missing required string field: modulePath' };
  }
  if (!Array.isArray(r.modules)) {
    return { ok: false, error: 'Missing required array field: modules' };
  }
  if (!r.originalSources || typeof r.originalSources !== 'object') {
    return { ok: false, error: 'Missing required object field: originalSources' };
  }
  if (typeof r.strykerTimeBudgetMs !== 'number' || r.strykerTimeBudgetMs <= 0) {
    return { ok: false, error: 'strykerTimeBudgetMs must be a positive number' };
  }
  if (!r.plannerConfig || typeof r.plannerConfig !== 'object') {
    return { ok: false, error: 'Missing required object field: plannerConfig' };
  }
  if (!r.testWriterConfig || typeof r.testWriterConfig !== 'object') {
    return { ok: false, error: 'Missing required object field: testWriterConfig' };
  }
  if (!r.sandboxConfig || typeof r.sandboxConfig !== 'object') {
    return { ok: false, error: 'Missing required object field: sandboxConfig' };
  }
  return { ok: true, request: body as Omit<PatrolRequest, 'runId'> };
}

export function createPatrolServer(deps: PatrolApiDeps = {}) {
  const store = deps.store ?? new PatrolRunStore(deps.dbPath ?? ':memory:');
  const repositoryInspector = deps.repositoryInspector ?? new GitRepositoryInspector();
  const runPatrol = deps.runPatrol ?? runNightPatrol;
  const generateRunId = deps.generateRunId ?? randomUUID;
  const now = deps.now ?? (() => new Date().toISOString());

  const allowedOrigins = parseAllowedOrigins(deps.corsOrigin ?? process.env.CORS_ORIGIN);
  const apiToken = deps.apiToken ?? process.env.PATROL_API_TOKEN;
  const maxConcurrentRuns =
    deps.maxConcurrentRuns ??
    (Number(process.env.MAX_CONCURRENT_RUNS) || DEFAULT_MAX_CONCURRENT_RUNS);
  const maxBodyBytes = deps.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const rateLimitMax = deps.rateLimitMaxRequests ?? DEFAULT_RATE_LIMIT_MAX;
  const rateLimitWindowMs = deps.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS;
  const heartbeatIntervalMs = deps.heartbeatIntervalMs ?? 30_000;

  const activeControllers = new Map<string, AbortController>();
  const activeHeartbeats = new Map<string, ReturnType<typeof setInterval>>();
  const rateBuckets = new Map<string, number[]>();
  let activeReservations = 0;

  const startHeartbeat = (runId: string): void => {
    const existing = activeHeartbeats.get(runId);
    if (existing) clearInterval(existing);
    const timer = setInterval(() => {
      if (store.getRun(runId)?.status !== 'RUNNING') {
        clearInterval(timer);
        activeHeartbeats.delete(runId);
        return;
      }
      const ts = now();
      store.updateRun(runId, {
        status: 'RUNNING',
        stage: 'running',
        lastHeartbeatAt: ts,
        updatedAt: ts,
      });
    }, heartbeatIntervalMs);
    timer.unref?.();
    activeHeartbeats.set(runId, timer);
  };

  const stopHeartbeat = (runId: string): void => {
    const timer = activeHeartbeats.get(runId);
    if (timer) {
      clearInterval(timer);
      activeHeartbeats.delete(runId);
    }
  };

  const isRateLimited = (clientKey: string): boolean => {
    const ts = Date.now();
    const prev = (rateBuckets.get(clientKey) ?? []).filter((t) => ts - t < rateLimitWindowMs);
    if (prev.length >= rateLimitMax) {
      rateBuckets.set(clientKey, prev);
      return true;
    }
    prev.push(ts);
    rateBuckets.set(clientKey, prev);
    return false;
  };

  // Mark any previously RUNNING runs as INTERRUPTED on startup (never auto-rerun).
  store.markInterruptedRuns(now());

  const server = http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    applyCorsHeaders(req, res, allowedOrigins);

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // GET /health and GET /api/health (public)
    if (method === 'GET' && (pathname === '/health' || pathname === '/api/health')) {
      sendJson(res, 200, { status: 'ok', timestamp: now() });
      return;
    }

    // Require Bearer token on all /api/patrol/* endpoints when configured.
    if (pathname.startsWith('/api/patrol/') && !isAuthorizedBearer(req, apiToken)) {
      sendJson(res, 401, { error: 'Unauthorized: missing or invalid Bearer token' });
      return;
    }

    // POST /api/patrol/runs
    if (method === 'POST' && pathname === '/api/patrol/runs') {
      const clientKey = req.socket.remoteAddress ?? 'unknown';
      if (isRateLimited(clientKey)) {
        sendJson(res, 429, { error: 'Rate limit exceeded for patrol creation' });
        return;
      }

      if (activeReservations >= maxConcurrentRuns) {
        sendJson(res, 429, { error: `Maximum concurrent runs (${maxConcurrentRuns}) reached` });
        return;
      }

      // Reserve slot atomically before awaiting body read / repo preparation.
      activeReservations += 1;
      let reservationTransferred = false;

      try {
        let body: unknown;
        try {
          body = await readJsonBody(req, maxBodyBytes);
        } catch (err) {
          if (err instanceof PayloadTooLargeError) {
            sendJson(res, 413, { error: 'Request body exceeds 1 MB limit' });
            return;
          }
          sendJson(res, 400, { error: 'Malformed JSON request body' });
          return;
        }

        let preparedRequest: Omit<PatrolRequest, 'runId'>;
        let isManagedWorkspace = false;
        if (
          body &&
          typeof body === 'object' &&
          typeof (body as Record<string, unknown>).repositoryUrl === 'string'
        ) {
          try {
            preparedRequest = await buildPatrolRequestFromSubmission(
              body as FrontendPatrolSubmission,
              repositoryInspector
            );
            isManagedWorkspace = true;
          } catch (err) {
            const msg =
              err instanceof RepositoryAdapterError
                ? err.message
                : err instanceof Error
                  ? err.message
                  : String(err);
            sendJson(res, 400, { error: redactSecrets(msg) });
            return;
          }
        } else {
          const validation = validatePatrolRequestBody(body);
          if (!validation.ok) {
            sendJson(res, 400, { error: validation.error });
            return;
          }
          preparedRequest = validation.request;
        }

        let runId = generateRunId();
        if (store.hasRun(runId)) {
          runId = `${runId}-${randomUUID().slice(0, 8)}`;
        }
        const checkpointBaseDir =
          deps.dbPath && deps.dbPath !== ':memory:'
            ? path.join(path.dirname(deps.dbPath), 'checkpoints')
            : path.join(os.tmpdir(), 'night-patrol-checkpoints');
        preparedRequest = {
          ...preparedRequest,
          checkpointPath: preparedRequest.checkpointPath ?? path.join(checkpointBaseDir, `${runId}.json`),
        };

        const createdAt = now();
        const entry: StoredPatrolRun = {
          runId,
          moduleId: preparedRequest.moduleId,
          status: 'RUNNING',
          stage: 'running',
          createdAt,
          updatedAt: createdAt,
          request: preparedRequest,
        };

        try {
          store.createRun(entry);
        } catch (err) {
          sendJson(res, 500, {
            error: redactSecrets(
              `Failed to persist patrol run: ${err instanceof Error ? err.message : String(err)}`
            ),
          });
          return;
        }

        reservationTransferred = true;
        // Start asynchronously; do not block the HTTP response.
        const controller = new AbortController();
        activeControllers.set(runId, controller);
        startHeartbeat(runId);
        const fullRequest: PatrolRequest = { ...preparedRequest, runId };
        Promise.resolve()
          .then(() =>
            runPatrol(fullRequest, { ...deps.patrolDeps, signal: controller.signal })
          )
          .then((report) => {
            if (controller.signal.aborted || store.getRun(runId)?.status === 'CANCELLED') {
              return;
            }
            store.updateRun(runId, {
              status: report.status,
              stage: report.status === 'FAILED' ? 'failed' : 'completed',
              report,
              ...(report.checkpoint ? { checkpointJson: JSON.stringify(report.checkpoint) } : {}),
              lastHeartbeatAt: now(),
              updatedAt: now(),
            });
          })
          .catch((err) => {
            if (controller.signal.aborted || store.getRun(runId)?.status === 'CANCELLED') {
              return;
            }
            store.updateRun(runId, {
              status: 'FAILED',
              stage: 'failed',
              errorMessage: redactSecrets(err instanceof Error ? err.message : String(err)),
              updatedAt: now(),
            });
          })
          .finally(() => {
            stopHeartbeat(runId);
            activeControllers.delete(runId);
            activeReservations = Math.max(0, activeReservations - 1);
            if (isManagedWorkspace) {
              void cleanupManagedWorkspace(preparedRequest.modulePath).catch(() => undefined);
            }
          });

        sendJson(res, 202, {
          runId,
          status: entry.status,
          stage: entry.stage,
          createdAt: entry.createdAt,
        });
        return;
      } finally {
        if (!reservationTransferred) {
          activeReservations = Math.max(0, activeReservations - 1);
        }
      }
    }

    // GET /api/patrol/runs
    if (method === 'GET' && pathname === '/api/patrol/runs') {
      const list = store.listRuns().map((e) => ({
        runId: e.runId,
        moduleId: e.moduleId,
        status: e.status,
        stage: e.stage,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
      }));
      sendJson(res, 200, { runs: list });
      return;
    }

    // GET /api/patrol/runs/:runId/result
    const resultMatch = pathname.match(/^\/api\/patrol\/runs\/([^/]+)\/result$/);
    if (method === 'GET' && resultMatch) {
      const runId = decodeURIComponent(resultMatch[1]!);
      const entry = store.getRun(runId);
      if (!entry) {
        sendJson(res, 404, { error: `Unknown run ID: ${runId}` });
        return;
      }
      if (entry.status === 'RUNNING') {
        sendJson(res, 409, { error: 'Patrol run is still in progress', status: entry.status });
        return;
      }
      if (!entry.report) {
        sendJson(res, 500, {
          runId: entry.runId,
          status: entry.status,
          error: entry.errorMessage ?? 'Patrol run failed without a report',
        });
        return;
      }
      sendJson(res, 200, entry.report);
      return;
    }

    // POST /api/patrol/runs/:runId/resume
    const resumeMatch = pathname.match(/^\/api\/patrol\/runs\/([^/]+)\/resume$/);
    if (method === 'POST' && resumeMatch) {
      const runId = decodeURIComponent(resumeMatch[1]!);
      const entry = store.getRun(runId);
      if (!entry) {
        sendJson(res, 404, { error: `Unknown run ID: ${runId}` });
        return;
      }
      if (entry.status !== 'INTERRUPTED' || activeControllers.has(runId)) {
        sendJson(res, 409, {
          runId,
          resumed: false,
          status: entry.status,
          error: `Only INTERRUPTED runs can be resumed (current status: ${entry.status})`,
        });
        return;
      }
      if (!entry.request) {
        sendJson(res, 409, {
          runId,
          resumed: false,
          status: entry.status,
          error: 'Interrupted run has no persisted request to resume',
        });
        return;
      }
      if (activeReservations >= maxConcurrentRuns) {
        sendJson(res, 429, { error: `Maximum concurrent runs (${maxConcurrentRuns}) reached` });
        return;
      }

      activeReservations += 1;
      const controller = new AbortController();
      activeControllers.set(runId, controller);
      startHeartbeat(runId);
      const ts = now();
      store.updateRun(runId, {
        status: 'RUNNING',
        stage: 'running',
        lastHeartbeatAt: ts,
        updatedAt: ts,
      });

      const fullRequest: PatrolRequest = { ...entry.request, runId };
      Promise.resolve()
        .then(() => runPatrol(fullRequest, { ...deps.patrolDeps, signal: controller.signal }))
        .then((report) => {
          if (controller.signal.aborted || store.getRun(runId)?.status === 'CANCELLED') {
            return;
          }
          store.updateRun(runId, {
            status: report.status,
            stage: report.status === 'FAILED' ? 'failed' : 'completed',
            report,
            ...(report.checkpoint ? { checkpointJson: JSON.stringify(report.checkpoint) } : {}),
            lastHeartbeatAt: now(),
            updatedAt: now(),
          });
        })
        .catch((err) => {
          if (controller.signal.aborted || store.getRun(runId)?.status === 'CANCELLED') {
            return;
          }
          store.updateRun(runId, {
            status: 'FAILED',
            stage: 'failed',
            errorMessage: redactSecrets(err instanceof Error ? err.message : String(err)),
            updatedAt: now(),
          });
        })
        .finally(() => {
          stopHeartbeat(runId);
          activeControllers.delete(runId);
          activeReservations = Math.max(0, activeReservations - 1);
        });

      sendJson(res, 202, {
        runId,
        status: 'RUNNING',
        stage: 'running',
        resumed: true,
      });
      return;
    }

    // POST /api/patrol/runs/:runId/cancel
    const cancelMatch = pathname.match(/^\/api\/patrol\/runs\/([^/]+)\/cancel$/);
    if (method === 'POST' && cancelMatch) {
      const runId = decodeURIComponent(cancelMatch[1]!);
      const entry = store.getRun(runId);
      if (!entry) {
        sendJson(res, 404, { error: `Unknown run ID: ${runId}` });
        return;
      }
      if (entry.status === 'CANCELLED') {
        sendJson(res, 200, {
          runId,
          cancelled: true,
          alreadyCancelled: true,
          status: 'CANCELLED',
        });
        return;
      }
      if (entry.status !== 'RUNNING') {
        sendJson(res, 409, {
          runId,
          cancelled: false,
          status: entry.status,
          reason: `Cannot cancel run in terminal status: ${entry.status}`,
        });
        return;
      }

      const controller = activeControllers.get(runId);
      stopHeartbeat(runId);
      controller?.abort();
      activeControllers.delete(runId);
      store.updateRun(runId, {
        status: 'CANCELLED',
        stage: 'cancelled',
        updatedAt: now(),
        errorMessage: 'Patrol run cancelled by request',
      });
      sendJson(res, 200, {
        runId,
        cancelled: true,
        status: 'CANCELLED',
      });
      return;
    }

    // GET /api/patrol/runs/:runId
    const statusMatch = pathname.match(/^\/api\/patrol\/runs\/([^/]+)$/);
    if (method === 'GET' && statusMatch) {
      const runId = decodeURIComponent(statusMatch[1]!);
      const entry = store.getRun(runId);
      if (!entry) {
        sendJson(res, 404, { error: `Unknown run ID: ${runId}` });
        return;
      }
      sendJson(res, 200, {
        runId: entry.runId,
        moduleId: entry.moduleId,
        status: entry.status,
        stage: entry.stage,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        ...(entry.errorMessage ? { errorMessage: entry.errorMessage } : {}),
      });
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  });

  return { server, store };
}
