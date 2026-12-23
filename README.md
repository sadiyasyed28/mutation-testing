# Night Patrol

Night Patrol is an automated **mutation testing** system.

Normal tests check whether your code runs without failing. **Mutation testing** goes one step further: it intentionally introduces tiny bugs (called **mutants**), such as changing `<` to `<=`, and checks whether your tests catch them.

- If a test **fails** on the mutated code, the mutant is **killed** (good — your test caught the bug).
- If all tests **pass** on the mutated code, the mutant **survived** (your test suite missed the bug).

Night Patrol finds surviving mutants automatically, asks an AI model (via the **Tirion CLI**) to write a new test for each survivor, verifies that test inside a locked-down **Docker sandbox**, and saves the full evidence to **SQLite**.

---

## How a Run Works (Step by Step)

```mermaid
flowchart LR
  User["User / Frontend"] --> API["HTTP API (server.ts)"]
  API --> Prep["Docker Repo Prep (npm ci)"]
  Prep --> Stryker["Stryker in Docker"]
  Stryker --> Planner["Planner Agent"]
  Planner --> Writer["Test Writer + Tirion (Groq)"]
  Writer --> Verifier["Verifier + Docker Sandbox"]
  Verifier --> DB["SQLite Store + Checkpoints"]
```

1. **Start a run:** You send a repository URL, branch, and execution budget to `POST /api/patrol/runs`.
2. **Prepare dependencies:** Night Patrol clones the repo and runs `npm ci --ignore-scripts` inside a Docker container using a named volume (`node_modules` never touches your host OS).
3. **Run Stryker:** Stryker mutates the target file inside Docker and records which mutants were **killed** and which **survived**.
4. **Plan & prioritize:** The **Planner** chooses which module to focus on using repository metadata (and an optional SonarQube snapshot if available).
5. **Generate candidate tests:** For each surviving mutant, the **Test Writer** calls the **Tirion CLI** (configured for Groq `openai/gpt-oss-120b`) to generate a targeted Vitest test.
6. **Verify in isolation:** The **Verifier** runs every generated test inside a Docker container with `--network=none` in three stages:
   - **Baseline** (original code) — must **pass**.
   - **Mutant** (mutated code) — must **fail** (proving the test kills the mutant).
   - **Regression** (original code) — must **pass**.
7. **Save results:** Every candidate test, Tirion session ID, stdout, stderr, test count, and final decision is stored in SQLite.

---

## What Each Component Does

| Component | File | Job |
|---|---|---|
| **Planner Agent** | `src/agents/planner.ts` | Picks and ranks target modules for testing. |
| **Mutator Agent / Stryker** | `src/agents/mutator.ts`, `src/adapters/stryker.ts`, `src/sandbox/docker-stryker.ts` | Creates controlled code mutations and measures killed vs. survived mutants. |
| **Test Writer Agent** | `src/agents/test-writer.ts` | Builds the request for each surviving mutant and validates the returned test candidate. |
| **Tirion Adapter** | `src/adapters/tirion.ts` | Runs the `tirion` CLI (using `--no-subagents --deny-tool "*"` to fit Groq's free-tier 8,000 TPM limit), extracts code, captures `session_id`, and redacts secrets. |
| **Verifier Agent** | `src/agents/verifier.ts` | Enforces the strict baseline → mutant → regression check. Undetected mutants are marked `MUTANT_NOT_KILLED` (`REJECTED`), never `ACCEPTED`. |
| **Docker Sandbox** | `src/sandbox/docker-sandbox.ts` | Runs tests inside `node:22-alpine` with `--network=none`, `--cap-drop=ALL`, and read-only `node_modules`. |
| **Omega Workflow** | `src/orchestrator/omega-workflow.ts` | Writes atomic checkpoints so completed modules are never repeated after a crash or restart. |

---

## Checkpoints, Heartbeats, and Crash Recovery

- **Checkpoints:** Every run gets its own checkpoint file (`data/checkpoints/<runId>.json`) and a `checkpoint_json` column in SQLite (`data/patrol-runs.sqlite`).
- **Heartbeats:** While a run is `RUNNING`, the server updates `last_heartbeat_at` in SQLite every 30 seconds by default and stops as soon as the run completes, fails, or is cancelled.
- **Interruption detection:** If the backend restarts while a run was `RUNNING`, that run is automatically marked `INTERRUPTED` (it is never silently rerun).
- **Resume:** Calling `POST /api/patrol/runs/:runId/resume` restarts the same `runId` from its saved checkpoint without repeating completed modules.

---

## Prerequisites

- **Node.js** `>=22.18.0`
- **Docker Engine** (with `node:22-alpine` available)
- **Git**
- **Tirion CLI** (`tirion`) with a configured provider key (for example: `tirion auth set groq`)

---

## Environment Variables

Set these in your terminal before starting the server. Never commit tokens or `.env` files.

| Variable | Example | Description |
|---|---|---|
| `PORT` | `4100` | Port for the HTTP API (`1–65535`). |
| `PATROL_API_TOKEN` | *(secret, 16+ chars)* | Bearer token required for all `/api/patrol/*` routes. |
| `CORS_ORIGIN` | `http://localhost:5173` | Comma-separated allowed browser origins. |
| `MAX_CONCURRENT_RUNS` | `1` | Maximum active patrols at one time. |
| `TIRION_PROVIDER` | `groq` | Tirion provider profile name. |
| `TIRION_MODEL` | `openai/gpt-oss-120b` | Model ID to use with Tirion. |
| `TIRION_NO_SUBAGENTS` | `true` | Disables subagent tools to reduce prompt size. |
| `TIRION_DENY_TOOLS` | `*` | Disables tool schemas so requests stay under Groq's 8,000 TPM limit. |

---

## Setup & Running Locally

### Start the Backend (Windows PowerShell)

```powershell
npm ci
npm run build

$env:PATROL_API_TOKEN = Read-Host "Enter PATROL_API_TOKEN (16+ chars)" -MaskInput
$env:CORS_ORIGIN = "http://localhost:5173"
$env:MAX_CONCURRENT_RUNS = "1"
$env:TIRION_PROVIDER = "groq"
$env:TIRION_MODEL = "openai/gpt-oss-120b"
$env:TIRION_NO_SUBAGENTS = "true"
$env:TIRION_DENY_TOOLS = "*"

node dist/api/main.js
```

The API listens on `http://127.0.0.1:4100`.

### Start the Frontend (separate branch `feat/frontend` / `main/frontend`)

```powershell
cd frontend
npm ci
$env:VITE_API_BASE_URL = "http://127.0.0.1:4100"
npm run dev -- --port 5173
```

Open `http://localhost:5173` and enter your `PATROL_API_TOKEN` when prompted (the token is kept in memory, or `sessionStorage` only if you opt in — never `localStorage` or cookies).

---

## API Endpoints

All `/api/patrol/*` routes require `Authorization: Bearer <PATROL_API_TOKEN>`. Health routes are public.

| Method & Path | Purpose |
|---|---|
| `GET /health` | Public health check (`200 { "status": "ok", "timestamp": "..." }`). |
| `GET /api/health` | Same public health check. |
| `POST /api/patrol/runs` | Start a new patrol (`202 Accepted` with `runId`). |
| `GET /api/patrol/runs` | List persisted runs. |
| `GET /api/patrol/runs/:runId` | Get run status, stage, and error message (if any). |
| `GET /api/patrol/runs/:runId/result` | Get the full `PatrolReport` with per-mutant evidence. |
| `POST /api/patrol/runs/:runId/cancel` | Cancel an active run (`CANCELLED`). |
| `POST /api/patrol/runs/:runId/resume` | Resume an `INTERRUPTED` run from its saved checkpoint. |

### Example Request: Start a Patrol

```powershell
$headers = @{
  Authorization = "Bearer $env:PATROL_API_TOKEN"
  "Content-Type" = "application/json"
}
$body = @{
  repositoryUrl = "https://github.com/sadiyasyed28/mutation-testing.git"
  branch = "feature/core-engine"
  executionBudget = "30m"
} | ConvertTo-Json

Invoke-RestMethod -Uri "http://127.0.0.1:4100/api/patrol/runs" -Method Post -Headers $headers -Body $body
```

---

## Running Tests

```powershell
# Compile TypeScript
npm run build

# Run unit and integration tests (excluding the live Tirion API test)
npx vitest run --exclude test/tirion.adapter.integration.test.ts
```

---

## Repository Structure

```text
src/
  adapters/       # Stryker, Tirion CLI, SonarQube, and GitHub adapters
  agents/         # Planner, Mutator, Test Writer, Verifier, and PR agents
  api/            # HTTP server, contracts, SQLite store, Git inspector, repo adapter
  orchestrator/   # runNightPatrol(), handoff pipeline, Omega checkpoint workflow
  sandbox/        # Docker repo prep, containerized Stryker, DockerSandboxRunner
test/             # Unit, integration, and E2E tests
fixtures/         # Small pricing fixture used for deterministic verification
docs/             # Additional adapter and API contract documentation
```

---

## Verified Status & Known Limitations

- **Verified Real End-to-End Patrol (`d84028e7-5c53-4fd5-9104-dbbdf0307d3e`):**
  - Status: `COMPLETED` (`306.9s`), API and SQLite records match.
  - Stryker mutation score: **`75%`** (`20` total, `15` killed, `5` survived).
  - Candidates: **`4` `ACCEPTED`** (`5`, `8`, `12`, `15`), **`1` `REJECTED`** (`7`, `REJECTED_BASELINE_FAILURE`).
  - Docker cleanup: `0` remaining containers, `0` remaining `night-patrol-nm-*` volumes.
- **SonarQube Cloud (`main` @ `4d70c28`):** Quality Gate **`OK`** (`bugs: 0`, `vulnerabilities: 2`, `code_smells: 5`, `security_hotspots: 0`, `duplicated_lines_density: 2.0%`, `coverage: 0.0%`).
- **Six-hour unattended run:** **Not yet completed** as a genuine 6-hour wall-clock run. Checkpointing, live heartbeats, and resume are implemented and covered by automated tests.
- **LLM non-determinism:** Generated tests can occasionally fail baseline assertions and are correctly rejected by the verifier.
- **SonarQube snapshot:** Optional in the planner; when unavailable, ranking falls back to module metadata with a warning.

---

## License

MIT License — see [LICENSE](LICENSE).
