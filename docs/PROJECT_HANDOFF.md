# Mutation Testing Night Patrol — Project Handoff

## 1. Repository & Branch Layout

- **Backend:** `C:\mutation-testing` — branch `feature/core-engine` (`https://github.com/sadiyasyed28/mutation-testing.git`)
- **Frontend:** `C:\mutation-testing-frontend` — branch `feat/frontend` (`https://github.com/sadiyasyed28/mutation-testing.git`)

Do **not** merge branches directly into `main` without review.

## 2. Architecture & Completed Milestones

- **Adapters:**
  - `src/adapters/stryker.ts` — Stryker mutation runner, JSON report parser, PRD mutation score formula, `location` + `replacement` preservation.
  - `src/adapters/sonarqube.ts` — SonarQube Cloud REST client (`/api/measures/component`, `/api/issues/search`, pagination, 429/5xx retry).
  - `src/adapters/tirion.ts` — Tirion CLI adapter (`--build-provider-profile`, `--build-base-model`, `--mode`, `--access`, `--prompt-permission-mode`, `--max-model-requests`, `--timeout`, `--format result-json`, `--no-memory-auto-save`, `--ephemeral`, Markdown code extraction, secret redaction).
  - `src/adapters/github.ts` — GitHub Checks API adapter (50-annotation batching, rate-limit retry, idempotency).
- **Agents & Sandbox:**
  - `src/agents/planner.ts` — Deterministic module prioritization & budget enforcement.
  - `src/agents/mutator.ts` — Budget-aware sequential mutator with fail-closed source integrity.
  - `src/agents/test-writer.ts` — Isolated candidate test generation.
  - `src/agents/verifier.ts` — Four-stage verification, secret redaction, exact `reconstructMutatedSource()`.
  - `src/sandbox/docker-sandbox.ts` — Concrete `DockerSandboxRunner` (`node:22-alpine`, `--network=none`, `--cap-drop=ALL`, sanitized env, CPU/memory/PID limits).
  - `src/agents/pr.ts` — PR Agent with diff guard and idempotency.
- **Orchestration, API & Persistence:**
  - `src/orchestrator/handoff.ts` — Exact mutation-to-verification handoff.
  - `src/orchestrator/patrol.ts` — Consolidated `runNightPatrol()` returning `PatrolReport`.
  - `src/orchestrator/omega-workflow.ts` — Atomic checkpointed workflow with crash/resume.
  - `src/api/store.ts` — SQLite persistence (`node:sqlite`, `patrol_runs` table, `INTERRUPTED` recovery).
  - `src/api/repo-adapter.ts` & `src/api/git-inspector.ts` — HTTPS-only shallow clone + symlink/SSRF guards + managed workspace cleanup.
  - `src/api/server.ts` & `src/api/main.ts` — HTTP API (`GET /health`, `GET /api/health`, `POST /api/patrol/runs`, `GET /api/patrol/runs`, `GET /api/patrol/runs/:runId`, `GET /api/patrol/runs/:runId/result`, `POST /api/patrol/runs/:runId/cancel`).
- **Frontend (`feat/frontend`):**
  - `src/hooks/useBackendHealth.ts`, `src/hooks/usePatrolRun.ts`, `src/services/patrolApi.ts`, `src/services/reportMapper.ts`, `src/components/NewPatrolPage.tsx`, `src/App.tsx`.

## 3. Environment Variables (Names Only)

- **Backend:** `PORT` (default `4100`), `HOST` (`127.0.0.1`), `DB_PATH` (`data/patrol-runs.sqlite`), `CORS_ORIGIN` (`http://localhost:5173`), `SONAR_TOKEN`, `GITHUB_TOKEN`, `TIRION_EXECUTABLE`.
- **Frontend:** `VITE_API_BASE_URL` (e.g. `http://127.0.0.1:4100`), `VITE_SOURCE_REPO_URL`.

## 4. Running Locally

```powershell
# Backend (C:\mutation-testing)
npm.cmd run build
node dist/api/main.js

# Frontend (C:\mutation-testing-frontend)
$env:VITE_API_BASE_URL = "http://127.0.0.1:4100"
npm.cmd run dev -- --port 5173
```

## 5. Known Limitations & Remaining Real-E2E Blockers

- **Cloned-repo dependency install & Stryker config:** `GitRepositoryInspector` intentionally does **not** run `npm install` or generate `stryker.config.json` during inspection for security; a freshly cloned public repo without pre-installed dependencies/config cannot run Stryker directly yet.
- **Cancellation:** `POST /api/patrol/runs/:runId/cancel` returns `501` until safe subprocess cancellation is wired across Stryker/Docker.
- **Local DB:** `data/` SQLite database files and `.env*` must never be committed.
- **Consolidated `main` frontend:** Latest frontend is already pushed to `origin/main` (`5f65438`) and deployed on Vercel (set `VITE_API_BASE_URL` to the public backend HTTPS URL and `CORS_ORIGIN` on the backend to the Vercel origin).
- **Exact next task:** Add isolated, container-only dependency preparation + `stryker.config.json` generation (never running arbitrary install scripts on the host), then execute a live end-to-end patrol on a small public TypeScript repository.
