# 🌙 Night Patrol

**Your tests pass. But would they catch a bug?**

Night Patrol is an AI-assisted mutation-testing workbench that checks whether a project's tests actually detect defects. It introduces small, controlled code changes, finds mutations that survive, helps generate targeted tests with AI agents, and verifies every candidate in an isolated Docker sandbox.

It also saves run state and checkpoints, so interrupted work can be identified and resumed instead of silently starting over.

> **The idea:** don't just ask whether your tests pass. Ask whether they would notice when your code is wrong.

<p align="center">
  <strong>Mutation testing · AI agents · Verified tests · Crash recovery</strong>
</p>

---

## 🎬 Demo

**3-minute demo video:** _Recording in progress — the link will be added here._

The demo will show a real patrol report, the agent workflow, and the recorded interruption/recovery evidence. No simulated success screens or fabricated run data.

## Why Night Patrol?

A passing test suite can still miss important bugs. Mutation testing checks the strength of those tests by making tiny changes—called *mutants*—and running the tests against the changed code.

- **Killed mutant:** a test fails on the changed code. Good: the suite detected the change.
- **Survived mutant:** the tests still pass. The suite may have missed a defect.
- **Verified candidate:** an AI-generated test is accepted only after it passes on the original code, fails on the mutant, and passes again during regression verification.

Night Patrol connects that loop to specialized agents, Tirion, Stryker, Docker isolation, persistent run history, and checkpoint-based recovery.

## The workflow

```mermaid
flowchart TD
    A["Choose a repository"] --> B["Prepare dependencies in Docker"]
    B --> C["Stryker creates controlled mutants"]
    C --> D["Planner prioritizes the work"]
    D --> E["Test Writer + Tirion propose a test"]
    E --> F["Verifier runs baseline → mutant → regression"]
    F --> G{"Does the candidate prove the mutant is caught?"}
    G -->|Yes| H["Accept candidate"]
    G -->|No| I["Reject candidate"]
    H --> J["Persist evidence and checkpoint"]
    I --> J
    J --> K["Report results / resume after interruption"]
```

### Meet the agents

| Agent / component | Responsibility |
|---|---|
| **Planner** | Selects and ranks modules for focused testing. |
| **Mutator** | Coordinates mutation testing through Stryker. |
| **Test Writer** | Uses Tirion to propose a focused test for a surviving mutant. |
| **Verifier** | Checks the candidate against original code, mutated code, and original code again. |
| **Omega workflow** | Coordinates checkpointed execution so completed work is not blindly repeated. |

**Tirion** provides the agent execution layer. **Stryker** supplies mutation testing. **Docker** isolates dependency preparation and candidate-test execution. **SQLite** stores run state and evidence.

## A real result

A verified end-to-end patrol completed with the following results:

| Measure | Recorded result |
|---|---:|
| Mutants examined | 20 |
| Mutants killed | 15 |
| Mutants survived | 5 |
| Mutation score | **75%** |
| Candidate tests accepted | 4 |
| Candidate tests rejected | 1 |

The rejected candidate failed baseline verification. Night Patrol did not mark it as a success.

**Run ID:** `d84028e7-5c53-4fd5-9104-d4dbdf0307d3e`

## Recovery is part of the product

Long-running automation should not lose its place when a process stops.

Night Patrol records checkpoints and heartbeats. If the backend restarts during an active run, the run is marked `INTERRUPTED`. The resume endpoint continues the same run from its saved checkpoint.

A real recovery exercise was completed:

- Run ID: `172ac7f1-226c-4770-876e-be0f34c6dc59`
- The backend was stopped during execution and restarted.
- The original run was marked `INTERRUPTED`.
- The same run was resumed; a duplicate resume request was rejected.
- The run subsequently reached `COMPLETED`, with no recorded errors.
- The persisted run reported a 75% mutation score (15 killed out of 20).

See [HACKATHON_EVIDENCE.md](HACKATHON_EVIDENCE.md) for the evidence summary and verification links.

## Quick start

### Requirements

- Node.js **22.18 or newer**
- Docker Engine running
- Git
- Tirion CLI installed and authenticated with a supported provider
- A backend API token you create locally (at least 16 characters)

### 1. Get the code

```bash
git clone https://github.com/sadiyasyed28/mutation-testing.git
cd mutation-testing
```

### 2. Install and build the backend

```bash
npm ci
npm run build
```

### 3. Configure and start the backend

In **PowerShell**, set the runtime configuration. Choose your own token; do not paste it into source code or commit it.

```powershell
$env:PATROL_API_TOKEN = Read-Host "Create a PATROL_API_TOKEN (16+ characters)" -MaskInput
$env:PORT = "4100"
$env:CORS_ORIGIN = "http://localhost:5173"
$env:MAX_CONCURRENT_RUNS = "1"
$env:TIRION_PROVIDER = "groq"
$env:TIRION_MODEL = "openai/gpt-oss-120b"
$env:TIRION_NO_SUBAGENTS = "true"
$env:TIRION_DENY_TOOLS = "*"

node dist/api/main.js
```

Keep this terminal running. The API listens on `http://127.0.0.1:4100`.

Tirion must already be installed and authenticated in your environment. Provider credentials stay in your local Tirion configuration; never commit them.

### 4. Install and start the frontend

Open a **second terminal** from the repository root:

```powershell
cd frontend
npm ci
$env:VITE_API_BASE_URL = "http://127.0.0.1:4100"
npm run dev -- --host 127.0.0.1 --port 5173
```

Open **http://127.0.0.1:5173**. When prompted, enter the same backend token you configured in the first terminal.

The frontend keeps the token in memory by default. If you explicitly choose to remember it for the session, it uses session storage—not local storage or cookies.

### 5. Check the backend

In a third terminal:

```powershell
Invoke-RestMethod http://127.0.0.1:4100/health
```

You should receive a healthy status response. Then use the frontend to configure a repository and start a patrol.

> **Important:** A real patrol needs Docker and a working Tirion provider configuration. If either is unavailable, fix that prerequisite rather than treating a UI preview or fixture as a real backend run.

## Run the tests

The same non-live test scope used by the repository's GitHub Actions backend job:

```bash
npm ci
npm run build
npx vitest run --exclude "frontend/**" --exclude test/tirion.adapter.integration.test.ts --exclude test/docker-sandbox.integration.test.ts --exclude test/patrol.e2e.integration.test.ts
```

Frontend checks:

```bash
cd frontend
npm ci
npm test
npx tsc -p tsconfig.app.json --noEmit
npm run build
```

The live Tirion, Docker sandbox, and end-to-end integration tests are excluded from the standard backend CI job because they require their corresponding local services and configuration.

## Security and reliability

- Candidate tests run in Docker with network access disabled and restricted container capabilities.
- The API protects patrol routes with Bearer-token authentication.
- The backend applies CORS allowlisting, request-size limits, rate limiting, and a single-run concurrency limit by default.
- Secrets and local environment files are excluded from version control.
- Run history and checkpoints are persisted locally in SQLite and checkpoint files.

Do not expose your API token in screenshots, terminal recordings, browser URLs, commits, or public logs.

## Project map

```text
src/
  adapters/       Stryker, Tirion, SonarQube, and GitHub integrations
  agents/         Planner, Mutator, Test Writer, Verifier, and PR agents
  api/            HTTP API, request contracts, Git inspection, SQLite store
  orchestrator/   Patrol orchestration, handoff, Omega checkpoint workflow
  sandbox/        Docker dependency preparation and isolated test execution
frontend/
  src/components/ Dashboard, run setup, execution evidence, Morning Report
  src/services/   Backend API client and report mapping
test/             Unit, API, agent, adapter, and integration tests
fixtures/         Small deterministic pricing fixture
docs/             API contract and component/integration documentation
```

## Current verification status

- **Latest main commit:** `aaf22fabcb80b679a93e6dd9069d6bfa04084ad8`
- **GitHub Actions:** backend build/tests and frontend build/tests passed on that commit.
- **SonarQube Cloud Quality Gate:** **PASSED** on `main` at the same commit.
  - New-code coverage: **86.8%** (80% required)
  - New-code duplication: **0.0%** (3% maximum)
  - Reliability, security, and maintainability ratings: **A**
  - Security hotspots reviewed: **100%**
- **Backend coverage run reported for the analysis:** 239/239 tests passed; line coverage 86.35%.

The Quality Gate is a SonarQube Cloud result, not a GitHub Actions artifact. See the [SonarQube main-branch dashboard](https://sonarcloud.io/dashboard?id=sadiyasyed28_mutation-testing&branch=main).

### Honest remaining work

- The official **six-hour unattended run** has not yet been completed. Checkpointing and recovery have been implemented and exercised, but that is not a substitute for six continuous hours of unattended execution.
- The **three-minute demo video** is being recorded; its link will be added above.
- Hackathon feedback and final submission steps must be completed through the organizer's submission flow.

We prefer a clearly stated limitation over a claim we cannot prove.

## Useful links

- [Source code](https://github.com/sadiyasyed28/mutation-testing)
- [Issues](https://github.com/sadiyasyed28/mutation-testing/issues)
- [SonarQube Cloud — main branch](https://sonarcloud.io/dashboard?id=sadiyasyed28_mutation-testing&branch=main)
- [Hackathon evidence](HACKATHON_EVIDENCE.md)
- [Three-minute demo script](DEMO_SCRIPT.md)
- [Submission checklist](SUBMISSION_CHECKLIST.md)

## License

MIT — see [LICENSE](LICENSE).
