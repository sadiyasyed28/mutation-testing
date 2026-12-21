import { randomUUID } from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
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
  repositoryInspector?: RepositoryInspector;
  patrolDeps?: PatrolDeps;
  runPatrol?: (request: PatrolRequest, deps?: PatrolDeps) => Promise<PatrolReport>;
  generateRunId?: () => string;
  now?: () => string;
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
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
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

    // GET /health and GET /api/health
    if (method === 'GET' && (pathname === '/health' || pathname === '/api/health')) {
      sendJson(res, 200, { status: 'ok', timestamp: now() });
      return;
    }

    // POST /api/patrol/runs
    if (method === 'POST' && pathname === '/api/patrol/runs') {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch {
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

      // Start asynchronously; do not block the HTTP response.
      const fullRequest: PatrolRequest = { ...preparedRequest, runId };
      Promise.resolve()
        .then(() => runPatrol(fullRequest, deps.patrolDeps))
        .then((report) => {
          store.updateRun(runId, {
            status: report.status,
            stage: report.status === 'FAILED' ? 'failed' : 'completed',
            report,
            updatedAt: now(),
          });
        })
        .catch((err) => {
          store.updateRun(runId, {
            status: 'FAILED',
            stage: 'failed',
            errorMessage: redactSecrets(err instanceof Error ? err.message : String(err)),
            updatedAt: now(),
          });
        })
        .finally(() => {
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

    // POST /api/patrol/runs/:runId/cancel
    const cancelMatch = pathname.match(/^\/api\/patrol\/runs\/([^/]+)\/cancel$/);
    if (method === 'POST' && cancelMatch) {
      const runId = decodeURIComponent(cancelMatch[1]!);
      if (!store.hasRun(runId)) {
        sendJson(res, 404, { error: `Unknown run ID: ${runId}` });
        return;
      }
      sendJson(res, 501, {
        runId,
        cancelled: false,
        supported: false,
        reason: 'Safe cancellation is not yet supported across all underlying patrol stages',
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
