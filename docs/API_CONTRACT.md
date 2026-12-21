# Patrol HTTP API Contract

**Source of Truth:** `src/api/server.ts`, `src/api/store.ts`, `src/api/contracts.ts`  
**Branch:** `feature/core-engine`

## Run Statuses (`StoredRunStatus`)

| Status | Meaning |
| --- | --- |
| `RUNNING` | Patrol run is currently executing asynchronously. |
| `COMPLETED` | Mutation & handoff completed with no failed/blocked/unverifiable items. |
| `PARTIAL` | Run completed with one or more failed, blocked, unverifiable, or partial items. |
| `FAILED` | Stryker failed/timed out or the patrol threw an unhandled error. |
| `BLOCKED` | Sandbox isolation unavailable and no candidates were accepted. |
| `INTERRUPTED` | Server restarted while the run was `RUNNING` (never auto-rerun). |

## Endpoints

### 1. `GET /health` & `GET /api/health`
- **Response (`200 OK`, immediate):**
  ```json
  { "status": "ok", "timestamp": "2026-12-21T16:00:00.000Z" }
  ```
- **CORS:** Configured via `CORS_ORIGIN` (comma-separated origins; wildcards ignored). Allowed origins receive `Access-Control-Allow-Origin`, `Vary: Origin`, `Access-Control-Allow-Methods: GET, POST, OPTIONS`, and `Access-Control-Allow-Headers: Content-Type`. `OPTIONS` preflight returns `204 No Content`.

### 2. `POST /api/patrol/runs`
- **Mode:** Asynchronous (persists run and returns immediately).
- **Request Body (`StartPatrolRequest`):** `Omit<PatrolRequest, 'runId'>` — requires `repository`, `moduleId`, `modulePath`, `modules`, `originalSources`, `strykerTimeBudgetMs` (`> 0`), `plannerConfig`, `testWriterConfig`, `sandboxConfig`.
- **Success (`202 Accepted`):**
  ```json
  { "runId": "uuid", "status": "RUNNING", "stage": "running", "createdAt": "ISO-8601" }
  ```
- **Errors:** `400` malformed JSON / validation error; `500` persistence failure.

### 3. `GET /api/patrol/runs`
- **Success (`200 OK`, immediate):** `{ "runs": PatrolRunSummary[] }` ordered by `created_at DESC`.

### 4. `GET /api/patrol/runs/:runId`
- **Success (`200 OK`, immediate):** `PatrolRunStatusResponse` (`runId`, `moduleId`, `status`, `stage`, `createdAt`, `updatedAt`, optional `errorMessage`).
- **Errors:** `404` unknown run ID.

### 5. `GET /api/patrol/runs/:runId/result`
- **Success (`200 OK`, immediate):** Consolidated `PatrolReport`.
- **Errors:** `404` unknown run ID; `409` run still `RUNNING`; `500` run failed without a report.

### 6. `POST /api/patrol/runs/:runId/cancel`
- **Response (`501 Not Implemented`, immediate):**
  ```json
  {
    "runId": "uuid",
    "cancelled": false,
    "supported": false,
    "reason": "Safe cancellation is not yet supported across all underlying patrol stages"
  }
  ```
- **Errors:** `404` unknown run ID.
