# Tirion CLI Adapter

**Branch:** `feature/core-engine`  
**Adapter:** `src/adapters/tirion.ts`  
**Tests:** `test/tirion.adapter.test.ts`

## 1. CLI Availability (Honest Status)

- `tirion` is **not installed** in `PATH` on this development machine.
- Therefore, all verification in Task 4 is **mock-based** using an injectable `TirionExecutor`.
- No live Tirion execution was claimed or performed.

## 2. Documented Invocation & Headless Flags

```text
tirion --prompt "<prompt>" --format result-json [--provider <name>] [--model <name>]
```

- Passed via `spawn(executable, args, { shell: false })` so prompts are never interpolated into a shell command string.
- Provider credentials are never stored in config or code; configure them locally via Tirion's own environment/setup.

## 3. Public Functions

- `buildTestGenerationPrompt(request)` — builds structured mutation-killing prompt with strict rules against modifying production files.
- `defaultTirionExecutor(args, config, terminateProcess?)` — spawns Tirion headlessly, captures `stdout` and `stderr`, enforces timeout, and reuses `defaultTerminateProcess` from `src/adapters/stryker.ts`.
- `parseTirionResult(stdout, format)` — safely parses `result-json` or `text` output.
- `validateGeneratedTests(candidate, config, productionFile?)` — rejects empty code, path traversal, out-of-workspace paths, paths outside `approvedTestRoot`, and paths targeting production source files.
- `generateTests(request, config, deps?)` — end-to-end adapter returning `TestGenerationResult` without writing files to disk.

## 4. Isolation & Process Safety

- Generated test code is returned as an **untrusted candidate** for a future Verifier stage; the adapter never overwrites production files or existing test files.
- Reuses `defaultTerminateProcess` from `src/adapters/stryker.ts` (`taskkill /pid <pid> /T /F` on Windows, `SIGTERM` on Unix) to prevent orphan processes.

## 5. Testing

Run all unit tests (no credentials or local `tirion` binary required):

```powershell
.\node_modules\.bin\vitest.cmd run
```

Live smoke test (once `tirion` is installed and authenticated):

```powershell
tirion --version
tirion doctor
```
