# Night Patrol — Hackathon Submission Checklist

- [x] **Public GitHub repository:** `https://github.com/sadiyasyed28/mutation-testing`
- [x] **README & open-source license:** [README.md](README.md) and [LICENSE](LICENSE) (MIT, `2026 sadiyasyed28`) created.
- [x] **Tirion integration:** Verified live with Groq `openai/gpt-oss-120b` using `--no-subagents --deny-tool "*"` (`session_id` captured and persisted).
- [x] **At least two Omega-managed agents:** Planner, Mutator, Test Writer, and Verifier integrated via `runNightPatrol()` + `runCheckpointedWorkflow()`.
- [ ] **Six-hour unattended execution evidence:** *Incomplete* — requires a genuine 6-hour wall-clock run (checkpointing and live heartbeats are implemented and tested, not backdated or fabricated).
- [x] **Pull-the-plug recovery evidence:** Automated tests verified (`omega.integration.test.ts` `2/2`, `patrol.lifecycle.integration.test.ts` `3/3`, `patrol.heartbeat.test.ts` `1/1`); `POST /api/patrol/runs/:runId/resume` implemented.
- [x] **SonarQube Cloud Quality Gate on `main`:** **`OK`** on `4d70c280594ba0b8a89ba848f43aa980111f00f0` (`bugs: 0`, `vulnerabilities: 2`, `code_smells: 5`, `security_hotspots: 0`, `duplicated_lines_density: 2.0%`, `coverage: 0.0%`).
- [ ] **Three-minute demo video:** [DEMO_SCRIPT.md](DEMO_SCRIPT.md) ready; recording pending.
- [ ] **Feedback form:** Pending manual submission.
- [ ] **Final hackathon submission confirmation:** Pending manual submission.
