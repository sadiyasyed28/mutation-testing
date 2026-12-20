# Planner Agent

**Branch:** `feature/core-engine`  
**Module:** `src/agents/planner.ts`  
**Tests:** `test/planner.agent.test.ts`

## 1. Architecture

The Planner Agent is a pure, deterministic planning module that consumes:
- `ProjectQualitySnapshot` from `src/adapters/sonarqube.ts` (optional)
- Repository & module metadata (`ModuleMetadata[]`)
- Mutation-testing budget & limits (`PlannerConfig`)

It produces a bounded `ExecutionPlan` for the future Mutator Agent without executing Stryker, running shell commands, or modifying repository files.

## 2. Public Functions

- `calculateModulePriority(module, sonarSnapshot?)` — computes a transparent priority score, category (`CRITICAL` / `HIGH` / `MEDIUM` / `LOW`), supporting evidence, and `unknownMetrics`.
- `rankModules(modules, config, sonarSnapshot?)` — filters unsafe/excluded modules and sorts deterministically by score descending, then `id` and `sourcePath` ascending.
- `validateExecutionPlan(plan, config)` — verifies budget, module count, and path safety constraints.
- `createExecutionPlan(input, deps?)` — builds and validates the full `ExecutionPlan`.

## 3. Prioritization Formula

| Signal | Weight / Cap | Notes |
| --- | --- | --- |
| Coverage gap | `(100 - coverage) * 0.35` (max `35`) | Uses `coverage`, then `lineCoverage` |
| Branch coverage gap | `(100 - branchCoverage) * 0.20` (max `20`) | Only when known |
| Complexity | `min(complexity, 50) * 0.40` (max `20`) | Capped |
| Cognitive complexity | `min(cognitiveComplexity, 40) * 0.375` (max `15`) | Capped |
| Reliability issues | `min(issueCount, 5) * 3` (max `15`) | Matched by `sourcePath` |
| Previous mutation score gap | `(100 - previousMutationScore) * 0.15` (max `15`) | Only when known |
| Module size (LOC) | `min(log10(max(loc, 10)) * 2, 5)` (max `5`) | Logarithmic cap |

Missing metrics are treated as **unknown** (0 contribution, listed in `unknownMetrics`), never fabricated as `0%` coverage.

## 4. Safety & Budget Enforcement

- Rejects `totalMutationBudgetMs <= 0`, `maxModules <= 0`, and `minModuleBudgetMs > totalMutationBudgetMs`.
- Never exceeds `maxModules` or `totalMutationBudgetMs`.
- Rejects path traversal (`..`), absolute paths, and null bytes.
- Never executes mutations, shell commands, or file writes.
