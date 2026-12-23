# Night Patrol — 3-Minute Hackathon Demo

## 0:00–0:20 — Introduction

**Show:** Night Patrol frontend landing page or dashboard.

**Say:**

"Imagine you have a software project with hundreds of tests. You want to know whether those tests can actually detect bugs, but manually checking every possible change takes time.

That's where Night Patrol comes in.

Night Patrol is an AI-assisted mutation testing system. It uses specialized agents to generate, test, and verify code mutations, while keeping track of its progress so interrupted work can be resumed."

## 0:20–0:45 — Start a mutation-testing run

**Show:** Navigate to the run creation screen.

**Do:**
1. Show the repository configuration.
2. Show the branch selection.
3. Show the run settings.
4. Start the run.

**Say:**

"Let's start a run against our GitHub repository.

Night Patrol takes the project, prepares the testing workflow, and begins checking whether our tests can detect intentionally introduced changes."

## 0:45–1:20 — Show the agents and workflow

**Show:** Run details, agent activity, and available execution logs.

**Do:**
1. Open the running task.
2. Show the Planner's execution plan.
3. Show the Mutator and Test Writer activity.
4. Show the Verifier's results.
5. Point out the Tirion integration.

**Say:**

"Each part of the workflow has a responsibility.

The Planner decides what needs to be tested. The Mutator introduces controlled code changes. The Test Writer helps create tests. The Verifier checks whether those tests actually detect the changes.

Tirion provides the agent execution layer, while Night Patrol coordinates the overall workflow."

## 1:20–1:50 — Show the results

**Show:** A completed run's actual report.

**Do:**
1. Open the verified run (`d84028e7-5c53-4fd5-9104-dbbdf0307d3e`).
2. Show the mutation score (`75%`).
3. Show killed (`15`) and survived (`5`) mutations out of `20`.
4. Show accepted (`4`) and rejected (`1`) candidates.
5. Show the recorded execution evidence.

**Say:**

"Here is a real completed run.

It tested 20 mutations. Fifteen were killed and five survived, giving us a mutation score of 75 percent.

It also accepted four candidates and rejected one candidate that failed verification.

The important part is that we don't just generate changes. We verify the results."

## 1:50–2:35 — Demonstrate crash recovery

**Show:** The actual interruption and recovery workflow.

**Do:**
1. Start a separate test run specifically for the recovery demonstration.
2. Wait until it has saved a checkpoint.
3. Record the run ID and current progress.
4. Stop the backend process while the run is active.
5. Restart the backend.
6. Open the same run and show that it is marked `INTERRUPTED`.
7. Trigger resume using the documented API (`POST /api/patrol/runs/:runId/resume`).
8. Show that the same run ID continues from saved progress.

**Say:**

"Now comes one of the most important parts of Night Patrol.

What happens if the process stops halfway through?

Night Patrol saves workflow checkpoints and heartbeats. When the backend restarts, it identifies work that was interrupted. We can resume that same run using its saved checkpoint instead of blindly starting the entire workflow again.

This is especially useful for long-running automated tasks."

**Important:** Only show this sequence if the real restart-and-resume demonstration works. Do not simulate a successful recovery with edited logs or fabricated results.

## 2:35–2:50 — Closing

**Show:** Final dashboard or completed run report.

**Say:**

"Night Patrol brings together mutation testing, specialized AI agents, verification, and checkpoint-based recovery.

The goal is simple: make automated software testing more intelligent, more reliable, and more resilient.

Thank you!"
