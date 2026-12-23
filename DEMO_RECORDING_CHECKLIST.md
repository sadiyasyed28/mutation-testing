# Night Patrol — Demo Recording Checklist

Target length: **2:45–3:00**. Record the actual app and actual evidence. Do not fake progress, edit run records, or imply that the six-hour run has been completed.

## Before recording

- [ ] Start the backend and frontend; confirm the health endpoint responds.
- [ ] Open the Night Patrol dashboard and hide unrelated browser tabs/notifications.
- [ ] Prepare the completed patrol report:
  - Run: `d84028e7-5c53-4fd5-9104-dbbdf0307d3e`
  - 20 mutants; 15 killed; 5 survived; 75% mutation score.
  - 4 accepted candidates; 1 rejected candidate.
- [ ] Prepare the genuine recovery evidence:
  - Run: `172ac7f1-226c-4770-876e-be0f34c6dc59`
  - Backend restart → `INTERRUPTED` → same run resumed → `COMPLETED`.
  - Have the actual terminal logs or persisted run record available.
- [ ] Open the SonarQube main-branch dashboard and GitHub Actions run in separate tabs.
- [ ] Ensure no API tokens, provider keys, personal paths, or private repository data are visible.
- [ ] Close unrelated windows and silence desktop notifications.

## Recording timeline

| Time | Show | Explain |
|---|---|---|
| 0:00–0:20 | Night Patrol dashboard | Tests passing does not prove tests can catch bugs. Introduce mutation testing. |
| 0:20–0:50 | New Patrol / repository setup | Show how a repository is configured and a patrol is started. |
| 0:50–1:25 | Agent execution view | Explain Planner, Mutator, Test Writer, Verifier, and Tirion. |
| 1:25–1:55 | Completed real report | Show 20 mutants, 15 killed, 5 survived, 75% score, and accepted/rejected candidates. |
| 1:55–2:35 | Recovery evidence | Show the actual interrupted run, restart, same run ID resumed, and eventual completion. The UI may not expose a resume control; if so, show the real API/terminal evidence without exposing the token. |
| 2:35–2:55 | Quality Gate and close | Show the passing SonarQube main-branch gate and summarize the value. |

## Recovery proof: keep it honest

The recovery run is already completed. Present its real recorded evidence. Do not try to resume that completed run again, invent a new interruption, or edit timestamps. If you decide to perform another live recovery demonstration, record the actual run from start to finish and retain the generated logs.

If the resume request must be shown in a terminal, use an environment variable for the token and never show its value. Do not put credentials in the recording, command history, or a public file.

## Final quality check

- [ ] Runtime is three minutes or less.
- [ ] The screen shows the actual running product, not only slides.
- [ ] The result numbers match the persisted report.
- [ ] Recovery sequence is supported by real logs/records.
- [ ] No secrets or private data are visible.
- [ ] Audio is clear and the narration sounds like an explanation, not a readout.
- [ ] Upload the video and add only its public URL to the README's Demo section and `HACKATHON_EVIDENCE.md`.
