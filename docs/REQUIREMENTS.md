# Requirement checklist

**Done** means implemented and exercised. **Written** means implemented but not exercised. **Open** means not done. Status is the author tool's own assessment, not a mark.

| Criterion (marks) | Status | Evidence |
|---|---|---|
| Responsive console and navigation (14) | Done | results/screens, browser journeys at 390 and 1366 px |
| Interactive state and evidence views (16) | Done | accepted, pending, rejected, disconnected and expired states |
| Inspection planning (20) | Done | results/policy-comparison.json, results/patch-case.json |
| Seam modelling (12) | Done | data/model.json, results/evaluation.json |
| Reconstruction and proof (14) | Done | independent reconstruction and package verifier |
| API, security and integrity (20) | Done | 12 API cases, 7 PostgreSQL and Redis cases, results/restore.json, results/query-plan.txt |
| Distributed service (14) | Done | results/load-*.json, results/drill.log, results/cache-*.json, results/screens/grafana.png |
| Testing and release (14) | Partly done | 61 automated cases, results/rollback*.txt. Pipeline runs 1 to 7 failed, see docs/RELEASE-RECORD.md |
| Individual practice (6) | Student | docs/WORK-RECORD.md |
| Practical defence (20) | Student | |

## Not completed or not exercised

| Item | State |
|---|---|
| GitHub Actions run | All of GitHub runs 1 to 7 failed. Run 7 passed the tests and stack build, then the container scan found a critical vulnerability with a fix available and blocked publishing. The runtime image was then patched and npm removed from it. The result of that run was not known when this was written. |
| Staging and examination environments | Written. They need a self-hosted runner and approvals |
| Container scan | Run 7 found a critical vulnerability and stopped the release. Image patched since, result not known |
| ReadersDegraded alert | Written, never triggered. ReplicaLost was triggered |
| Agile board, reviewed pull request | Open |
| Independent usability observation | Open |

Dependency audit: three moderate advisories in `minimatch`, reached through TypeORM's file globs. The fix is a breaking TypeORM upgrade. This application passes classes, not globs, so no user input reaches it. Accepted for now.
