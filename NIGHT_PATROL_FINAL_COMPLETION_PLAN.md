# Night Patrol — Final Hackathon Completion Plan

## 1. Existing Architecture & Verified Status

- **Backend (`C:\mutation-testing`, branch `feature/core-engine`, HEAD `5b5d23e`):**
  - Core pipeline verified end-to-end (patrol `d84028e7-5c53-4fd5-9104-dbbdf0307d3e`):
    - Status: `COMPLETED` (`306,910 ms`)
    - Stryker mutation score: `75%` (`20` total | `15` killed | `5` survived)
    - Decisions: `4` `ACCEPTED` (`5`, `8`, `12`, `15`), `1` `REJECTED` (`7`, `REJECTED_BASELINE_FAILURE`)
    - Docker cleanup: `0` remaining containers, `0` remaining `night-patrol-nm-*` volumes.
  - Existing agents & adapters: Planner (`src/agents/planner.ts`), Mutator (`src/agents/mutator.ts`), Test Writer (`src/agents/test-writer.ts`), Verifier (`src/agents/verifier.ts`), PR Agent (`src/agents/pr.ts`), Stryker adapter (`src/adapters/stryker.ts`), SonarQube adapter (`src/adapters/sonarqube.ts`), Tirion CLI adapter (`src/adapters/tirion.ts` with Groq `openai/gpt-oss-120b`, `--no-subagents`, `--deny-tool "*"`, `session_id` capture), GitHub Checks adapter (`src/adapters/github.ts`).
  - Sandbox & API: `DockerSandboxRunner` (`src/sandbox/docker-sandbox.ts`), `repo-prep.ts`, `docker-stryker.ts`, SQLite `PatrolRunStore` (`src/api/store.ts`), Bearer auth + rate/concurrency limits (`src/api/server.ts`), structured startup/shutdown logs (`src/api/main.ts`).
  - **Existing Omega assets:** `@future-agi/omega` (`^1.9.0`) is already in `package.json`, and `src/orchestrator/omega-workflow.ts` already implements atomic JSON checkpointing and module-level resume (`test/omega.workflow.test.ts` passes `2/2`).
- **Frontend (`C:\mutation-testing-frontend`, `feat/frontend` / `C:\mutation-testing-main`, `fix/frontend-session-auth`):**
  - Connected to `/health` and `/api/patrol/*` with runtime Bearer auth, live polling, report mapping, and execution evidence views (`11/11` tests passing).

## 2. Exact Missing Omega Functionality

1. `src/orchestrator/omega-workflow.ts` is **not yet wired** into `runNightPatrol()` (`src/orchestrator/patrol.ts`).
2. Checkpoints currently use a standalone JSON file (`checkpointPath`) rather than persisting alongside `PatrolRunStore` (`data/patrol-runs.sqlite`).
3. No Omega-managed **nightly schedule** (recipe 41) or **heartbeat/long-run telemetry** persists into SQLite for the frontend Execution Evidence page.
4. No `POST /api/patrol/runs/:runId/resume` endpoint exists to resume an `INTERRUPTED` run from its last checkpoint.

## 3. Proposed Integration Architecture

Keep **one** orchestrator (`runNightPatrol`) and **all existing agents untouched**. Wrap module execution inside `runCheckpointedWorkflow()` (from `src/orchestrator/omega-workflow.ts`) using thin adapter handlers that delegate to:
- `mutate` → `runStrykerInDocker()` / `runStryker()`
- `writeTests` → `generateCandidateTests()` (Tirion CLI + Groq)
- `verify` → `verifyCandidateTest()` (`DockerSandboxRunner`, `--network=none`)
- `publishPr` → optional `pr.ts`

## 4. Exact Files to Modify / Create

- `src/orchestrator/patrol.ts` — wire `runCheckpointedWorkflow()` behind an optional `checkpointPath` / `resumeFromCheckpoint` option.
- `src/api/store.ts` — add optional `checkpoint_json` column (safe `ALTER TABLE` / backward-compatible) to track per-module checkpoints and heartbeat timestamps.
- `src/api/server.ts` — add `POST /api/patrol/runs/:runId/resume` to resume `INTERRUPTED` runs without re-running completed modules.
- `test/omega.integration.test.ts` *(new)* — verify crash/interrupt → resume skipping completed modules + SQLite persistence.

## 5. Checkpoint, Recovery & Long-Run Telemetry Design

- **Atomic writes:** preserve existing temp-file + `rename()` checkpointing in `omega-workflow.ts`.
- **Idempotency:** each module uses `${runId}:${moduleId}`; terminal states (`accepted`, `rejected`, `skipped`, `failed`) are never re-executed on resume.
- **Six-hour run logging:** record periodic structured JSON heartbeats (`{ event: "heartbeat", runId, stage, completedModules, timestamp }`) with no secrets.
- **No fabricated evidence:** only real execution timestamps and persisted checkpoint states are recorded.

## 6. Testing Strategy

1. Unit test `omega-workflow.ts` atomic resume (already passing `2/2`).
2. Integration test: abort mid-patrol → restart `PatrolRunStore` → resume → assert completed modules are skipped and remaining modules execute.
3. Verify existing backend regression suite remains green (`tsc -p tsconfig.json` + Vitest).

## 7. SonarQube Cloud Integration Requirements

- Existing `src/adapters/sonarqube.ts` already handles missing snapshots gracefully (`SonarQube snapshot unavailable; ranking relies on module metadata only`).
- Optional future enablement requires `SONARQUBE_URL`, `SONARQUBE_TOKEN`, and project key in backend env only (never frontend).

## 8. Risks & Compatibility

- `@future-agi/omega` `^1.9.0` is already installed; no new packages are needed.
- Groq free-tier TPM (`8,000`) is handled by existing `TIRION_NO_SUBAGENTS=true` and `TIRION_DENY_TOOLS=*`.
- Keep Vercel Root Directory as `frontend` with Ignored Build Step `git cat-file -e HEAD:frontend && exit 1 || exit 0` so backend pushes to `feature/core-engine` are skipped cleanly.
