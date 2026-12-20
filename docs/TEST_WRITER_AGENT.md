# Test Writer Agent

**Branch:** `feature/core-engine`  
**Module:** `src/agents/test-writer.ts`  
**Tests:** `test/test-writer.agent.test.ts`

## 1. Dependencies & Integration Status

- Consumes `MutationResult` and `Survivor` from `src/adapters/stryker.ts`.
- Consumes `generateTests` and `validateGeneratedTests` from `src/adapters/tirion.ts`.
- **Note:** Task 6 (Mutator Agent) is not yet implemented on `feature/core-engine`, so this agent binds directly to `MutationResult` from the Stryker adapter.

## 2. Public Functions

- `createTestGenerationTasks(input)` — selects only `Survived` mutants with valid source locations and non-empty `originalSource` context; records `skippedMutants` with reasons and enforces `maxMutants`.
- `buildGenerationRequest(task, config)` — constructs a focused `TestGenerationRequest` for Tirion with framework, approved test workspace, and mutant context.
- `validateCandidateCollection(candidates, config)` — validates paths, blocks production-file targeting and path traversal, and deduplicates duplicate candidates.
- `generateCandidateTests(input, deps?)` — runs candidate generation with configurable concurrency (default `1`), `maxGenerationAttempts` budget, transient-only retries, and `AbortSignal` cancellation.

## 3. Candidate Isolation Guarantees

- Every returned candidate is marked `isUntrustedCandidate: true`.
- Never writes to disk, never modifies production source files, and never overwrites existing test files.
- Preserves `rawStdout` for auditing and `mutantId` for Verifier traceability.
