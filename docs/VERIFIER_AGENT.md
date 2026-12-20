# Verifier Agent

**Branch:** `feature/core-engine`  
**Module:** `src/agents/verifier.ts`  
**Tests:** `test/verifier.agent.test.ts`

## 1. Verification Architecture

The Verifier Agent independently evaluates untrusted `CandidateTest` objects produced by `src/agents/test-writer.ts`. It never trusts Tirion's explanation or claimed success.

Public functions:
- `verifyCandidateTest(input, deps?)`
- `runOriginalBaseline(sandbox, input, runner)`
- `runMutantVerification(sandbox, input, runner)`
- `runRegressionSuite(sandbox, input, runner)`
- `evaluateVerificationResult(params)`
- `aggregateVerificationResults(results)`

## 2. Verification Procedure

1. **Input & Path Validation:** Rejects missing mutant IDs, empty code, path traversal (`..`), production-file targets, and existing test-file overwrites (`REJECTED_INVALID_CANDIDATE`).
2. **Sandbox Isolation Check:** Requires `sandboxConfig.isolationVerified === true` and an injected `SandboxRunner`; otherwise returns `BLOCKED` (`BLOCKED_SANDBOX_UNAVAILABLE`).
3. **Mutant Reproducibility Check:** If `mutatedSource` is missing or identical to `originalSource`, returns `NEEDS_YOU` (`NEEDS_YOU_MUTANT_NOT_REPRODUCIBLE`).
4. **Original Baseline:** Candidate must **PASS** against `originalSource` (`REJECTED_BASELINE_FAILURE` if it fails).
5. **Mutant Verification:** Candidate must **FAIL** against `mutatedSource` for an assertion/behavioral reason. Compile errors, import errors, timeouts, and crashes return `NEEDS_YOU` (`NEEDS_YOU_AMBIGUOUS_FAILURE`). Passing against the mutant returns `REJECTED` (`REJECTED_MUTANT_UNDETECTED`).
6. **Regression Suite:** Runs existing tests with the candidate included; distinguishes `targeted` vs `full` scope.
7. **Cleanup:** Always cleans up the sandbox in `finally`.

## 3. Verification States

- `ACCEPTED`: Baseline passed, mutant failed behaviorally, regression passed, integrity intact.
- `REJECTED`: Invalid candidate, baseline failure, mutant undetected, or regression failure.
- `NEEDS_YOU`: Mutant not reproducible or ambiguous failure (compile/import/timeout/crash).
- `BLOCKED`: Sandbox unavailable, isolation unverified, or integrity violation.

## 4. Future Mutator Agent Integration

When Task 6 (Mutator Agent) is implemented, it should supply `originalSource` and the exact `mutatedSource` (or reproducible mutant patch) for each surviving mutant.
