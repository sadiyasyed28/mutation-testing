# Night Patrol — Hackathon Evidence

This page collects links and recorded results that can be checked independently. It distinguishes completed evidence from work that is still outstanding.

## Repository and source

- **Public repository:** https://github.com/sadiyasyed28/mutation-testing
- **Verified main commit:** `aaf22fabcb80b679a93e6dd9069d6bfa04084ad8`
- **Merged quality-gate fix:** [PR #6](https://github.com/sadiyasyed28/mutation-testing/pull/6)
- **Post-merge CI:** [GitHub Actions run](https://github.com/sadiyasyed28/mutation-testing/actions/runs/51383075722) — completed successfully. Backend Build & Tests and Frontend Build & Tests both passed.

## SonarQube Cloud

- **Project dashboard:** https://sonarcloud.io/dashboard?id=sadiyasyed28_mutation-testing&branch=main
- **Branch:** `main`
- **Analyzed commit:** `aaf22fabcb80b679a93e6dd9069d6bfa04084ad8`
- **Analysis task:** `AaKjyEmA6ICUxEU1w9zr`
- **Quality Gate:** **OK / PASSED**

| New-code condition | Result | Gate |
|---|---:|---:|
| Coverage | 86.8% | At least 80% |
| Duplicated lines | 0.0% | At most 3% |
| Reliability rating | A | A |
| Security rating | A | A |
| Maintainability rating | A | A |
| Security hotspots reviewed | 100% | 100% |

The analysis used a freshly generated LCOV report. The reported backend test run passed 239/239 tests; line coverage was 86.35%. Overall project coverage and new-code coverage are different measures.

## Completed end-to-end patrol

- **Run ID:** `d84028e7-5c53-4fd5-9104-dbbdf0307d3e`
- **Status:** `COMPLETED`
- **Runtime:** approximately 306.9 seconds
- **Mutation score:** 75% (15 killed / 20 total; 5 survived)
- **Candidate decisions:** 4 accepted, 1 rejected after baseline verification failed
- **Cleanup recorded:** zero remaining Docker containers and zero remaining `night-patrol-nm-*` volumes.

## Pull-the-plug recovery exercise

- **Run ID:** `172ac7f1-226c-4770-876e-be0f34c6dc59`
- The backend was stopped during a live patrol and restarted.
- The original run was marked `INTERRUPTED` with a server-restart reason.
- The same run ID was resumed through the resume API (HTTP 202); a duplicate resume attempt was rejected (HTTP 409).
- The resumed run reached `COMPLETED` with no recorded errors.
- The persisted result reported a 75% mutation score (15 killed / 20 total).
- Docker container cleanup was verified after completion.

These are recorded run results, not a claim that the six-hour unattended requirement has been met.

## Demo

- **Demo script:** [DEMO_SCRIPT.md](DEMO_SCRIPT.md)
- **Recording checklist:** [DEMO_RECORDING_CHECKLIST.md](DEMO_RECORDING_CHECKLIST.md)
- **Public demo video:** _Not recorded / link pending._

## Still outstanding

- [ ] Complete and preserve evidence of a genuine six-hour uninterrupted unattended run.
- [ ] Record and publish the three-minute demo video; add its public URL to the README and this page.
- [ ] Submit the hackathon feedback form.
- [ ] Complete the organizer's final submission flow and retain its confirmation.

Do not mark these items complete until the corresponding real evidence exists.
