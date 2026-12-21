# Mutator Agent

**Branch:** `feature/core-engine`  
**Module:** `src/agents/mutator.ts`  
**Tests:** `test/mutator.agent.test.ts`

## 1. Architecture

The Mutator Agent connects the Planner Agent (`src/agents/planner.ts`) to the Stryker Adapter (`src/adapters/stryker.ts`):

- `validateMutationTask(plan, config)` — validates `ExecutionPlan` status, module count, duplicate/excluded modules, path safety, per-module budgets, and total budget before any execution.
- `executeModuleMutation(module, config, remainingBudgetMs, deps?)` — executes Stryker for a single module within budget, checks source integrity on non-`COMPLETED` runs, and preserves mutant reproduction metadata.
- `executeMutationPlan(plan, config, deps?)` — executes validated plans **sequentially**, enforces total remaining budget, and applies `STOP` / `CONTINUE` failure policies.
- `aggregateMutationResults(planId, moduleResults, warnings?)` — calculates overall mutation score as `(totalKilled + totalTimedOut) / totalValidMutants * 100` (never averaging module percentages).

## 2. Source Integrity & Failure Policies

- `STOP` (default): halts sequential execution on the first non-`COMPLETED` module.
- `CONTINUE`: continues only when `sourceIntegrity === 'VERIFIED'`. If restoration is `UNCERTAIN` or `COMPROMISED`, execution halts immediately and sets `requiresManualInspection: true`.
