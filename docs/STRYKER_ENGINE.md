# Stryker Mutation Engine

**Branch:** `feature/core-engine`  
**Adapter:** `src/adapters/stryker.ts`  
**Fixture:** `fixtures/pricing/`  
**Tests:** `test/stryker.adapter.test.ts`

## 1. Installation

Dev dependencies installed in root `package.json`:

- `@stryker-mutator/core`
- `@stryker-mutator/typescript-checker`
- `@stryker-mutator/vitest-runner`
- `typescript`
- `vitest`
- `@types/node`

> Note: On Windows PowerShell where `npm.ps1` is blocked by execution policy, use `npm.cmd` and `npx.cmd` with `C:\Program Files\nodejs` on `PATH`.

## 2. Configuration

Fixture configuration lives in `fixtures/pricing/stryker.config.json`:

```json
{
  "$schema": "../../node_modules/@stryker-mutator/core/schema/stryker-schema.json",
  "reporters": ["clear-text", "json"],
  "jsonReporter": {
    "fileName": "reports/mutation/mutation-report.json"
  },
  "testRunner": "vitest",
  "mutate": ["src/**/*.ts"],
  "timeoutMS": 10000
}
```

## 3. Execution

Run Stryker directly on the fixture:

```powershell
Set-Location fixtures/pricing
..\..\node_modules\.bin\stryker.cmd run
```

Programmatic adapter usage:

```ts
import { runMutation } from './src/adapters/stryker.js';

const result = await runMutation('./fixtures/pricing', 60_000);
```

`runMutation` accepts an optional `deps` parameter (`execute`, `readReport`, `reportRelativePath`) for dependency injection and unit testing.

## 4. JSON Report Structure

Stryker's `json` reporter outputs `reports/mutation/mutation-report.json` with a `files` map where each entry contains a `mutants` array:

- `id`: unique mutant identifier
- `mutatorName`: mutation operator name (e.g., `EqualityOperator`, `ConditionalExpression`)
- `status`: `Killed`, `Survived`, `Timeout`, `NoCoverage`, `Ignored`, `Equivalent`, `RuntimeError`, or `CompileError`
- `location.start.line`: 1-based line number in the mutated source file

## 5. Mutation Score Calculation

Implements the PRD formula:

```text
mutationScore = (killed + timeout) / validMutants * 100
```

- `Ignored` and `Equivalent` mutants are excluded from `validMutants`.
- Unclassified mutants are **not** silently treated as equivalent.
- `RuntimeError` and `CompileError` are counted in `errors`.
- Division by zero safely returns `0`.

## 6. Error Handling

- Execution failures or missing JSON reports increment `errors` and never produce fake surviving mutants.
- Malformed JSON reports return `emptyMutationResult(1)`.
- Timeouts send `SIGTERM` to the Stryker process, preserve any partial JSON report written to disk, and increment `errors`.

## 7. Smoke-Test Results (`fixtures/pricing`)

Executed Stryker against `fixtures/pricing/src/discount.ts`:

- **Mutants instrumented:** 20
- **Killed:** 15
- **Timeout:** 0
- **Survived:** 5
- **No Coverage:** 0
- **Errors:** 0
- **Mutation Score:** **75.00%**
- **Report generated:** `fixtures/pricing/reports/mutation/mutation-report.json`
- **Duration:** 11 seconds

Surviving mutants:
1. `src/discount.ts:2` — `EqualityOperator` (`price < 0` → `price <= 0`)
2. `src/discount.ts:2` — `ConditionalExpression` (`percentage < 0` → `false`)
3. `src/discount.ts:2` — `EqualityOperator` (`percentage < 0` → `percentage <= 0`)
4. `src/discount.ts:3` — `StringLiteral` (error message replaced with `""`)
5. `src/discount.ts:5` — `EqualityOperator` (`percentage > 100` → `percentage >= 100`)

## 8. Unit Test Results

```text
 RUN  v5.1.2 C:/mutation-testing

 ✓ test/stryker.adapter.test.ts (10 tests) 11ms

 Test Files  1 passed (1)
      Tests  10 passed (10)
```
