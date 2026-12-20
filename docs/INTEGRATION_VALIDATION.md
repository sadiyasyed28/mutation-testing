# Integration & Environment Validation

**Repository:** `https://github.com/sadiyasyed28/mutation-testing.git`  
**Branch:** `feature/core-engine` (note: repository was empty at clone time; `main` has not been modified)  
**Owner:** Developer 1 (Core backend, Stryker, Tirion, SonarQube, GitHub, AI agents, Omega orchestration)

---

## 1. Local Environment Inspection

| Component | Status | Observed Value | Requirement | Notes |
| --- | --- | --- | --- | --- |
| Node.js | Installed (not in shell `PATH`) | `v26.15.1` (`C:\Program Files\nodejs\node.exe`) | `>=22.18.0` | Compatible with both Stryker (`>=22.0.0`) and Omega (`>=22.18.0`). Add `C:\Program Files\nodejs` to `PATH`. |
| npm | Installed (not in shell `PATH`) | `11.21.3` (`C:\Program Files\nodejs\npm.cmd`) | Latest compatible | Available at full path; add to `PATH`. |
| Git | Available | Cloned repo, switched to `feature/core-engine` | — | Empty repo; no commits yet. |
| `tirion` CLI | **Missing** | Not found in `PATH` | Required for headless execution | Must be installed and authenticated before running `tirion --prompt`. |
| `gh` CLI | Not found | Not found in `PATH` | Optional | Not required if using `@octokit/rest`. |

---

## 2. Stryker Integration (`@stryker-mutator/core`)

- **Verified npm package:** `@stryker-mutator/core` `10.2.0` (`engines.node: ">=22.0.0"`)
- **Installation:**
  ```bash
  npm install --save-dev @stryker-mutator/core
  ```
  *(Plus a test-runner plugin matching the target repo, e.g., `@stryker-mutator/vitest-runner` or `@stryker-mutator/jest-runner`.)*
- **Authentication:** None required (local execution).
- **Exact commands:**
  ```bash
  npx stryker run
  ```
- **Available APIs / Outputs:**
  - CLI runner with `json` reporter writing structured results to `reports/mutation/mutation-report.json`.
- **Minimal working config (`stryker.config.json`):**
  ```json
  {
    "$schema": "./node_modules/@stryker-mutator/core/schema/stryker-schema.json",
    "reporters": ["clear-text", "progress", "json"],
    "jsonReporter": {
      "fileName": "reports/mutation/mutation-report.json"
    },
    "testRunner": "vitest",
    "mutate": ["src/**/*.ts", "!src/**/*.test.ts"]
  }
  ```
- **Compatibility issues:**
  - Requires Node.js `>=22.0.0` (satisfied by `v26.15.1`).
  - Test runner plugin must match the target repository's test framework.

---

## 3. Tirion CLI Integration

- **Local availability:** **Not found in `PATH`**.
- **Installation:** Install the Tirion CLI and verify `tirion --version` and `tirion --help`.
- **Authentication:** Configured locally via Tirion's own auth/provider settings (do not commit credentials).
- **Exact command for headless execution:**
  ```bash
  tirion --prompt "<task instructions>"
  ```
  Run inside the target repository directory so Tirion operates with the correct working directory context.
- **Available APIs:** Headless CLI execution via `--prompt`.
- **Minimal working example:**
  ```bash
  tirion --prompt "Add a unit test covering the uncovered branch in src/example.ts"
  ```
- **Compatibility issues:**
  - **Blocker:** `tirion` is not currently installed in this environment.
  - Because headless runs modify files in the working directory, execute in a clean branch/worktree and verify via test suite before committing.

---

## 4. Omega Orchestration (`@future-agi/omega`)

- **Verified npm package:** `@future-agi/omega` `1.8.3` (`engines.node: ">=22.18.0"`)
- **Installation:**
  ```bash
  npm install @future-agi/omega
  ```
- **Authentication:** Local cookbook recipes are designed to run keyless with mocked/scripted models. Live LLM providers require API keys via environment variables (never commit keys).
- **Exact commands (from Omega cookbook):**
  ```bash
  node --import tsx examples/cookbook/39-crash-safe-workflow/index.mjs
  node --test examples/cookbook/41-nightly-scheduled-agent/index.test.mjs
  ```
- **Cookbook Recipe Verification:**
  - **Recipe 39 (`39-crash-safe-workflow`):** Durable, checkpointed workflow that resumes after crashes/restarts.
  - **Recipe 41 (`41-nightly-scheduled-agent`):** Scheduled maintenance agent using cron-like triggers with `omega durable-task`.
  - **Recipe 46 (`46-planner-solver-verifier-team`):** Multi-agent crew with Planner, Solver, and Verifier roles and tool access scoping.
  - **Recipe 52:** Multi-agent delegation and governance pattern (exact directory name in `examples/cookbook/` was not confirmed from npm metadata alone; inspect the `@future-agi/omega` repository/package before importing).
- **Compatibility issues:**
  - Requires Node.js `>=22.18.0` (satisfied by `v26.15.1`).
  - Verify exact exported APIs of `@future-agi/omega@1.8.3` after installing locally.

---

## 5. SonarQube Cloud REST API Integration

- **Installation:** No SDK required; standard Node.js `fetch` works on Node 22+.
- **Authentication:** Bearer token in HTTP header:
  ```http
  Authorization: Bearer <SONAR_TOKEN>
  ```
  Requires **Browse** permission on the target organization/project. Store in environment variables only.
- **Available Endpoints:**
  - `GET https://sonarcloud.io/api/measures/component?component=<project_key>&metricKeys=ncloc,code_smells,bugs,vulnerabilities,coverage`
  - `GET https://sonarcloud.io/api/issues/search?componentKeys=<project_key>&types=BUG,VULNERABILITY,CODE_SMELL`
- **Minimal working example:**
  ```js
  const res = await fetch(
    `https://sonarcloud.io/api/measures/component?component=${encodeURIComponent(projectKey)}&metricKeys=bugs,code_smells,coverage`,
    { headers: { Authorization: `Bearer ${process.env.SONAR_TOKEN}` } }
  );
  if (!res.ok) throw new Error(`SonarQube API error: ${res.status}`);
  const data = await res.json();
  ```
- **Compatibility issues:**
  - Rate limits return `429 Too Many Requests`; implement backoff/retry.
  - Requires valid `SONAR_TOKEN` and project key.

---

## 6. GitHub REST API Integration

- **Installation:**
  ```bash
  npm install @octokit/rest
  ```
- **Authentication & Permissions:**
  - For PR **check runs and annotations**: requires a **GitHub App installation token** or **GitHub Actions `GITHUB_TOKEN`** with `checks: write`.
  - Standard Personal Access Tokens (PATs) cannot create check runs and will return `403 Forbidden`.
  - For GitHub Actions workflows:
    ```yaml
    permissions:
      checks: write
      pull-requests: read
    ```
- **Available APIs:**
  - `octokit.rest.checks.create(...)`
  - `octokit.rest.checks.update(...)`
- **Minimal working example:**
  ```js
  import { Octokit } from "@octokit/rest";

  const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
  await octokit.rest.checks.create({
    owner: "sadiyasyed28",
    repo: "mutation-testing",
    name: "Mutation Testing Night Patrol",
    head_sha: process.env.HEAD_SHA,
    status: "completed",
    conclusion: "success",
    output: {
      title: "Mutation Report",
      summary: "Smoke check complete.",
      annotations: [],
    },
  });
  ```
- **Compatibility issues:**
  - Maximum **50 annotations per request**; batch larger sets with `checks.update`.
  - PATs cannot write check runs (`403 Forbidden`).

---

## 7. Minimal Smoke-Test Plan

1. **Environment:** Add `C:\Program Files\nodejs` to `PATH`; confirm `node -v` (`v26.15.1`) and `npm -v` (`11.21.3`).
2. **Stryker:** Run `npx stryker run` against a tiny sample module and verify `reports/mutation/mutation-report.json` is generated.
3. **Tirion:** Install `tirion`, run `tirion --version`, then test a harmless `tirion --prompt "Explain the files in this directory"` in a scratch directory.
4. **Omega:** Install `@future-agi/omega@1.8.3`, run a keyless workflow sanity script based on recipe 39 (`39-crash-safe-workflow`).
5. **SonarQube Cloud:** Call `/api/measures/component` with `SONAR_TOKEN` set in env and assert HTTP 200 with `component.measures`.
6. **GitHub API:** Using a GitHub App or Actions `GITHUB_TOKEN` (`checks: write`), call `octokit.rest.checks.create` on a test commit SHA and verify the check appears.
