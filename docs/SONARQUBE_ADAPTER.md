# SonarQube Cloud Adapter

**Branch:** `feature/core-engine`  
**Adapter:** `src/adapters/sonarqube.ts`  
**Tests:** `test/sonarqube.adapter.test.ts`

## 1. Verified API Endpoints

- **Project Measures:** `GET /api/measures/component`
  - Query params: `component`, `metricKeys`, optional `branch`.
- **Reliability Issues:** `GET /api/issues/search`
  - Query params: `componentKeys`, `types=BUG`, `p` (page index), `ps` (page size, max `500`), optional `branch`.

## 2. Authentication & Configuration

- Uses HTTP Bearer auth with `Authorization: Bearer <SONAR_TOKEN>`.
- Reads `SONAR_TOKEN` from the environment (or explicit `config.token` for DI/testing).
- Fails immediately with `SonarQubeError` when missing.
- Tokens are never logged and are redacted (`[REDACTED]`) from error messages.
- Configurable `baseUrl` (default: `https://sonarcloud.io`), `projectKey`, optional `branch`, `timeoutMs` (`15000`), `maxRetries` (`2`), `retryDelayMs` (`250`), `pageSize` (`100`), and `maxPages` (`20`).

## 3. Supported Metrics

`coverage`, `line_coverage`, `branch_coverage`, `complexity`, `cognitive_complexity`, `ncloc`, `duplicated_lines_density`, `reliability_rating`.

Unavailable metrics are explicitly returned as `null` and listed in `missingMetrics` — never fabricated as `0`.

## 4. Public Functions

- `getProjectMeasures(config, deps?)`
- `getReliabilityIssues(config, deps?)`
- `getProjectQualitySnapshot(config, deps?)`

All accept injectable `deps` (`fetch`, `sleep`, `now`) for deterministic unit testing.

## 5. Pagination, Retry & Timeout Behavior

- **Pagination:** Loops over `p=1..maxPages` until `issues.length >= totalIssues` or an empty page is returned. Sets `isPaginationComplete: false` with a warning if `maxPages` is reached early.
- **Retries:** Exponential backoff for HTTP `429` and transient HTTP `5xx` (and network errors). Never retries HTTP `401` or `403`.
- **Timeout:** Enforced via `AbortController`.

## 6. Shared Contract Note

`packages/types` is not yet present on `feature/core-engine`, so adapter-local interfaces (`QualityMetrics`, `ReliabilityIssue`, `ProjectQualitySnapshot`) are defined in `src/adapters/sonarqube.ts` until shared types are introduced.

## 7. Testing & Live Smoke Test

Run unit tests (no credentials needed):

```powershell
.\node_modules\.bin\vitest.cmd run
```

Live smoke test (when `SONAR_TOKEN` is set in your shell):

```powershell
$env:SONAR_TOKEN = "<your-token>"
node -e "import('./dist/adapters/sonarqube.js').then(m => m.getProjectQualitySnapshot({ projectKey: '<org_project>' }).then(console.log))"
```
