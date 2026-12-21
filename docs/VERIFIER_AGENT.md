# Verifier Agent

**Branch:** `feature/core-engine`  
**Module:** `src/agents/verifier.ts`  
**Tests:** `test/verifier.agent.test.ts`

## 1. Four-Stage Verification Flow

1. **Candidate & Traceability Validation:** Validates `mutantId`, `code`, path safety, non-overwrite, and `expectedMutant` (`mutantId`, `file`, `line`) before any execution.
2. **Sandbox Isolation Gate:** Requires all four `SandboxIsolationCapabilities` (`filesystemBounded`, `processRestricted`, `envSanitized`, `networkRestricted`). If unavailable, returns `BLOCKED` without executing untrusted code.
3. **Mutant Reproducibility:** Uses `mutatedSource` or exact `reconstructMutatedSource(originalSource, mutantPatch)` (never approximated from mutator name). Missing/invalid patches return `NEEDS_YOU_MUTANT_NOT_REPRODUCIBLE`.
4. **Four Execution Stages:**
   - **Stage A (Existing Project Baseline):** Runs `runProjectBaseline()` before introducing the candidate; failures return `NEEDS_YOU_PROJECT_BASELINE_FAILURE` so pre-existing failures are not blamed on the candidate.
   - **Stage B (Candidate Baseline):** Candidate must **PASS** against `originalSource` (`REJECTED_BASELINE_FAILURE`).
   - **Stage C (Mutant Verification):** Candidate must **FAIL** behaviorally against `mutatedSource` (`REJECTED_MUTANT_UNDETECTED` or `NEEDS_YOU_AMBIGUOUS_FAILURE`).
   - **Stage D (Regression Suite):** Restores `originalSource` and runs regression tests (`REJECTED_REGRESSION_FAILURE`).

## 2. Evidence Secret Redaction

`redactSecrets(text, sensitiveValues?)` redacts Bearer tokens, Authorization headers, common provider prefixes (`squ_`, `ghp_`, `sk-`, `AIza`), env assignments, and explicit `sensitiveValues` from `TestRunOutcome.summary`, `TestRunOutcome.errorMessage`, `VerificationEvidence.summary`, and `VerificationEvidence.errorMessage`.

## 3. Sandbox Limitations & Runtime Assessment

- A temporary directory or `git worktree` alone is **not** a security sandbox.
- `SandboxRunner` is an abstract interface; no concrete OS-level container/sandbox is implemented in this repository yet.
- **Host Runtime Probe (Task 8.2):** `docker` and `podman` are not installed on this Windows host (`wsl.exe` is present, but WSL alone does not enforce network-disabled, capability-dropped, CPU/memory-limited isolation).
- Per fail-closed policy, no pretend sandbox was implemented: `verifyCandidateTest()` returns `BLOCKED` (`BLOCKED_SANDBOX_UNAVAILABLE`) unless a concrete `SandboxRunner` independently verifies all four `SandboxIsolationCapabilities`.

## 4. Verification States

- `ACCEPTED`: Stages A–D and integrity checks pass.
- `REJECTED`: Invalid candidate, baseline failure, undetected mutant, or regression failure.
- `NEEDS_YOU`: Project baseline failure, mutant not reproducible, or ambiguous failure (compile/import/timeout/crash).
- `BLOCKED`: Sandbox unavailable, incomplete isolation capabilities, or integrity violation.
