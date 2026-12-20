# Stryker Mutation Engine

**Branch:** `feature/core-engine`  
**Adapter:** `src/adapters/stryker.ts`  
**Fixture:** `fixtures/pricing/`  
**Tests:** `test/stryker.adapter.test.ts`

## 1. Execution Lifecycle

1. Generate a unique run ID (`randomUUID()`) and allocate an isolated report directory (`reports/mutation/run-<runId>/mutation-report.json`).
2. Execute Stryker inside `modulePath` with a configurable `timeBudget` (ms), capturing `stdout` and `stderr`.
3. Enforce timeout using `defaultTerminateProcess`:
   - **Windows:** `taskkill /pid <pid> /T /F` to terminate the entire process tree and avoid orphaned workers.
   - **Unix:** `SIGTERM`.
4. Read and validate the JSON report if present.
5. Return a structured `MutationResult` including `status`, `isComplete`, `durationMs`, `reportPath`, and any `errorMessage`.
6. Clean up the unique report directory if the executor throws before completing.

## 2. Execution Statuses

| Status | Meaning | `isComplete` |
| --- | --- | --- |
| `COMPLETED` | Process exited `0` and a valid JSON report was parsed. | `true` |
| `PARTIAL` | Process timed out or exited non-zero, **but** a valid JSON report was available on disk. | `false` |
| `TIMED_OUT` | Process timed out before a usable JSON report was written. | `false` |
| `FAILED` | Spawn error, missing/malformed report, or unexpected termination without a usable report. | `false` |

Missing reports are **never** classified as zero survivors.

## 3. Partial-Result Limitations (Honest Assessment)

- **Stryker's built-in `json` reporter does not write incremental reports during a run.** It writes `mutation-report.json` once when the run completes (`onMutationTestReportReady`).
- Therefore, if Stryker is terminated mid-run before that file is written, no partial JSON report exists on disk and the adapter honestly returns `TIMED_OUT` with `total: 0` and `errors: 1`.
- If a valid report **is** already present on disk when timeout or non-zero exit occurs, the adapter parses it and returns `PARTIAL` with `isComplete: false`.

## 4. Report Isolation & Stale-Report Prevention

- Each execution generates a unique directory: `reports/mutation/run-<runId>/mutation-report.json`.
- Concurrent runs do not overwrite one another's report paths.
- Stale reports from previous runs are never reused.

## 5. Mutation Score Calculation

```text
mutationScore = (killed + timeout) / validMutants * 100
```

- `Ignored` and `Equivalent` mutants are excluded from `validMutants`.
- Unknown/unclassified statuses are **not** silently treated as equivalent (they remain in `validMutants`).
- `RuntimeError` and `CompileError` are counted in `errors`.
- Division by zero safely returns `0`.

## 6. Verified Results

- **TypeScript build (`tsc -p tsconfig.json`):** passed (0 errors).
- **Vitest unit tests (`test/stryker.adapter.test.ts`):** 13 passed (13) in `22ms`.
- **Real Stryker fixture (`fixtures/pricing/src/discount.ts`):** 20 mutants instrumented, 15 killed, 5 survived, 0 timeout, 0 no coverage, 0 errors, **75.00%** mutation score.
