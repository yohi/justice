# Operations and troubleshooting

[README](../README.md) · [Usage](usage.md)

## V2 status checks

If commands are missing, check the fixed host version and both package exports (./server and ./tui). A server-only host does not expose native commands. There is no synthetic or alternate CLI fallback for these management operations.

In an existing session use /justice-status, /justice-s4-status or /justice-model as appropriate. They report distinct states. A timeout or disconnect is not successful ON/OFF; inspect status rather than automatically retry. S4 and Manager RPC timeout is 45 seconds. Daily reports are read-only; ON/OFF change the observation epoch.

State is per location. After a Session moves to another Worktree, check `record=` in the S4 STATUS output and `continuity=` / `movement=` in Daily STATUS; see [After a Session moves to another Worktree](usage.md#after-a-session-moves-to-another-worktree).

To look back at what an instance observed, for example after a move, enable the [diagnostic trace](usage.md#diagnostic-trace) before the work starts; it cannot record the past.

## Follow session move

[Follow session move](usage.md#follow-session-move) relies on Host behaviour that is not a public contract: a context hook is awaited before the request is sent, the destination waits for plugin setup, and `session.get` inside that hook returns the new location. Check these three again (gates G-01 to G-03 of the [design](superpowers/specs/2026-12-27-session-move-continuity-design.md)) whenever the OpenCode version changes. If they no longer hold, the result is not guaranteed: the first request at the destination can be sent without the features, and a feature can still turn on later. Justice does not detect this change. Check the STATUS commands after a move, and run the ON command for any feature that is not ON.

## Daily Git baseline

| Reason | Meaning / action |
| --- | --- |
| NOT_GIT_REPOSITORY | Select a Git worktree |
| UNBORN_HEAD | Baseline requires an initial commit |
| STAGED_CHANGES_PRESENT | Index changes are outside supported baseline; preserve them and resolve intentionally |
| GIT_TIMEOUT | Git observation timed out |
| SNAPSHOT_UNSTABLE | Concurrent changes prevented stable snapshot |
| TOO_MANY_CHANGES | 2,000-path snapshot cap exceeded; STATUS/Report show a count only when it is trustworthy |
| GIT_UNAVAILABLE | Cause not classified; do not invent one |

Git status uses `--untracked-files=all`, so untracked directories expand to individual paths. The snapshot cap is 2,000 paths and the content-hash cap is 8 MiB per file. Partial counts do not prove complete coverage or a complete zero-change result; truncated output/timeouts are not exact counts. Justice does not stage, reset, clean, commit or change Git settings. Do not raise limits, add exclusions, or change `.gitignore` to obtain a favorable report. Use a stable worktree and a fresh epoch if appropriate. Ignored files are not covered; untracked generated files may appear outside scope. Concurrent sessions, changed HEAD or missing observation can make attribution unknown even when worktree comparison remains possible.

Test counts are command invocations, not individual tests. Python unittest/pytest have result-line classifiers; other recognized runners may remain UNKNOWN. Exit code alone is insufficient. Cancel, command execution error and unfinished background tests are distinct from completed RED. A red-green sequence does not prove TDD causality.

## Model configuration

| Symptom | Action |
| --- | --- |
| CONFIG_INVALID | Check schema, alias expansion, profile, policy and mixed formats |
| CONTEXT_UNAVAILABLE | Check server XDG/home, existing Global base, canonical root (main worktree or structurally verified linked worktree; bare-derived and prunable worktrees are unavailable) and fixed-path readability. Read `projectRoot=` (`MAIN`, `LINKED_WORKTREE`, `UNVERIFIED`, `UNKNOWN`): `UNVERIFIED` means the root check failed; `MAIN` or `LINKED_WORKTREE` means the root was verified and the failure lies in determining the Global configuration location or reading a configuration file (check XDG/HOME and the Global base, and symlinked or unreadable files) |
| WORKSPACE_UNSUPPORTED | Use a supported session context |
| UNKNOWN_AVAILABILITY | Establish availability independently or leave UNKNOWN |
| CHANGED_REQUIRES_REON | Review file changes and explicitly reactivate S4 |
| NO_SAFE_CONDITIONAL_UPDATE | Use Manual Edit Guidance; Save unavailable by design |
| SKIPPED compiler status | Restore native catalog access if compilation is required |

Failed reactivation does not restore an older snapshot. Do not expose billing references, credentials, internal paths or raw server errors. See [configuration](configuration.md).

## Doctor

For V1:

```bash
bunx @yohi/justice doctor
# local build
./dist/runtime/doctor-cli.js doctor
```

Doctor inspects configured Justice entries, resolution and loader compatibility, logs, observation data and gate configuration. Failed checks may return nonzero. Controller diagnostics specifically target OpenCode 1.18.29; host-resolved configuration, not local file scan, is the authority.

The four pinned controller commands are justice-implement-brainstorming, justice-implement-writing-plans, justice-implement-subagent-driven-development and justice-implement-executing-plans. Doctor distinguishes configured/missing/misconfigured/unsupported. Configured is not applied or observed execution. Unsupported is not inferred from local files.

## Evidence and maintenance

Preserve original logs and artifacts. Distinguish implementation, tests, observed host behavior and production authority. See [Linux provider verification](agents/review-artifact-linux-provider.md), [upstream drift](agents/upstream-drift.md), [release runbook](release/rc-runbook.md), [release history](../CHANGELOG.md) and [historical evidence](../SPEC.md#historical-evidence-and-governance).
