# Usage

[日本語](usage.ja.md) · [README](../README.md)

## V2 development workflow

This is a recommended human-governed, evidence-driven workflow, not a new Justice execution mode or a mandatory review gate. Use the smallest process that safely achieves the owner's goal.

### Responsibilities and authority

| Participant | Responsibility |
| --- | --- |
| Human Owner | Define the goal, authorized scope, acceptance and stop conditions; decide risk acceptance, merge, release and deployment |
| Superpowers | Provide the design, plan, TDD, delegation and review practices appropriate to the task |
| OpenCode native agents and tools | Execute work, manage sessions, invoke tools and apply native permissions |
| Justice | Observe changes and evidence through Daily Advisory; provide optional model recommendations and model-specific context |
| CI and runtime tests | Supply reproducible test, build, security and actual-operation evidence |

Prefer Native First and Superpowers First: do not duplicate the host's execution or replace Superpowers skills with Justice. Justice is Advisory Only, not an authorization boundary. Optional agent libraries can supply specialist roles without becoming a Justice dependency.

### Choose the process by risk

| Scope | Recommended workflow |
| --- | --- |
| Small, bounded change | Inspect, fix, run relevant regression checks, present the result. A separate design or independent review is not normally needed. |
| Ordinary feature or compatibility change | Agree on design/plan as needed, implement with TDD, review the relevant changes, run acceptance checks, then stop at the owner's decision. |
| High-risk change (permissions, credentials, data integrity, production) | Establish explicit authorization, isolation, rollback and evidence requirements; test the actual boundary before allowing the affected operation. |

These are process choices, not plugin modes. High-risk work does not authorize Strict Assurance or lift its existing operational restrictions.

### Start a session and work

1. Confirm the task's goal, deliverable, permitted actions, acceptance criteria and stop condition. Preserve existing user changes. An isolated Git linked worktree can be used: S4, the Delegation Map and Model Manager read `justice.jsonc` there when its structure is verified (see [configuration](configuration.md#files-and-precedence)). Workspace contexts are unsupported.
2. In a supported Git context with an initial commit and no staged changes, start Daily Advisory before the work. At Home, wait for ON to create and navigate to the session before entering the first prompt.

```text
/justice-on
/justice-status
```

   Confirm READY. A baseline failure is not successful observation. If the state is unknown, inspect it rather than repeatedly issuing ON or deleting existing changes. Daily observation can still be unavailable without preventing otherwise authorized native development.
3. Optionally activate S4 in the selected session:

```text
/justice-s4-on
/justice-s4-status
```

   Ask the parent agent to reference configured named Requests. Use `/justice-model` to inspect the effective configuration; do not treat a draft or a recommendation as applied native configuration.
   `/justice-run` is an optional launch helper, not a replacement for the owner decisions and checks in the other steps. It attempts Daily Advisory ON and then S4 ON; if either is not established, it reports that and continues. It sends the validated text received by the slash-command callback unchanged, at most once. It attaches no skill and prescribes no stage: the native agent chooses the stages, skills and delegation that fit the task, using what is installed. Superpowers is not required. To start with a design discussion, say so in the target. The command does not confirm Daily READY (check `/justice-status` when required), select a named Request, or approve anything. It never changes S4 Subagent Routing; see [below](#s4-subagent-routing) for turning it on.

```text
/justice-run <target>
```

   The target received by the callback may contain multiple lines and tabs, must contain non-whitespace text, and is limited to 10,000 Unicode code points. Other control characters are rejected before a session is created or anything is sent. This limit applies to the callback text, not the original clipboard contents.

   OpenCode 2.5.1 preprocesses pasted text before the callback: it strips ANSI sequences and normalizes CRLF to LF. In the default paste mode, pastes with at least three lines or more than 150 Host string-length units may go through a chip path that trims the chip text and adds a trailing separator. Setting `prompt.paste` to `full` bypasses the chip path, but not ANSI stripping or line-ending normalization. The original clipboard text is therefore not guaranteed to match the callback text; for example, a 10,000-code-point clipboard paste can produce an over-limit callback value and be rejected.

   The prior single-line launcher had bounded Host acceptance evidence on OpenCode 2.5.1. This multiline revision has not been accepted through the real TUI; the existing callback/unit tests do not prove the paste-through-slash path. OpenCode 2.3.2 behavior remains unverified. From Home, wait until the session opens. In an existing session the command starts a new Daily epoch. If a step is not established, the result says so and the command continues. If the send result is "unknown", it is never resent: check the session before running the command again. The result is advisory, not an approval or a completion verdict. The worktree check stops the send only when the TUI has observed the screen or worktree change; do not rely on it as protection against a Host-side session move that the TUI has not observed.
4. Use the relevant Superpowers skills. For a planned task, keep the plan in `docs/superpowers/plans/<file>.md` and have the native agent read it during the observation epoch when appropriate. Do not fabricate a plan or observation merely to make a report green. Use native tools and delegation for implementation and tests.
5. Inspect the change and evidence before the owner checkpoint:

```text
/justice-report
/justice-review
```

   Compare the read-only report with the actual diff, test output, CI, runtime observations and reviewer findings. TUI display does not automatically inject report contents into the agent's context. End the observation after collecting the evidence; stop S4 when its guidance is no longer needed.

```text
/justice-off
/justice-s4-off
```

### Delegate by role and choose models deliberately

Request names are user-defined, not built-in dispatch commands. A typical configuration can use `implementer`, `reviewer`, `architect` and `explorer` with distinct model candidates. A parent agent coordinates and delegates only when it adds value. Where installed and authorized, an optional native agent library such as [Freedom](https://github.com/yohi/freedom) can supply Kira (implementation), Andrew (read-only architecture/review) and Meyrin (read-only exploration). The parent handles external research, test execution and privileged operations when a specialist lacks those permissions. A primary-agent switch is not child-session isolation; an @ mention alone is not delegation. Respect the host's actual permission results and the agent library's limits; read-only is not an OS sandbox. Justice does not require Freedom, register its agents or prove their effective permissions.

S4 selects guidance from configured candidates, policy and native catalog facts. Choose sufficient capability for the role rather than the most expensive model for every task. Availability is user-configured, not measured subscription capacity; UNKNOWN stops recommendations/fallback and must not be promoted without evidence. If S4 is unavailable, continue only within the approved native model/provider policy, or stop the affected task if no authorized route exists. S4 neither grants permission, launches a subagent, retries a provider failure nor enforces quotas, and it applies a model only through the separately opted-in [S4 Subagent Routing](#s4-subagent-routing). Model Manager is read/draft/preview only. Optional [Model Presets](configuration.md#model-preset-configuration) add bounded model-specific guidance independently of Daily and S4; their effectiveness is not established by successful context insertion.

### Review, evidence and completion

Review to reduce material risk, not to accumulate approvals. Evaluate findings by actual impact, confidence, scope and urgency. Fix a demonstrated defect with a bounded regression check; record non-blocking risks or defer them for owner judgment. Keep unsafe operations fail-closed when authority, security or data integrity cannot be established, without mechanically blocking unrelated work. Do not automatically start another independent review whenever a finding or revision appears. After the initial review and necessary limited correction, stop at the Human Owner checkpoint; repeat only when there is a concrete reason and authorization.

An agent completion claim, a plan checkbox, a reviewer report, a successful command, and measured acceptance evidence are distinct. Justice's Daily report is not a formal verdict: UNKNOWN, NOT_EVALUATED and EVIDENCE_MISSING are not observed failures; an observed match does not prove completion, authorship or authorization. GAP-05 reports an observed reviewer claim, not Justice's own compliance judgement. See [Daily Advisory](#daily-advisory) for observation limits.

### Automate actual-operation acceptance when useful

For a host or plugin integration change, an authorized OpenCode agent can control a separate target OpenCode process through a PTY. Use a fixed host and identified artifact, isolated HOME/XDG/data/cache, a dedicated loopback service and disposable Git fixtures. Do not inherit real provider credentials or stop the controlling agent's service. Use a mock provider if model requests are needed; record the tested version, revision, artifact identity, actual UI state and relevant outputs. Compare independent sessions/projects and Standalone when those boundaries matter. Separate actual TUI operation, direct RPC and mock/test results; verify the displayed state rather than treating a string anywhere in a terminal log as success. Missing evidence is NOT_RUN or BLOCKED, not PASS or FAIL.

This is a validation technique, not a built-in Justice automation service. The v6.7.2 bounded acceptance report in [#456](https://github.com/yohi/justice/issues/456) demonstrates the technique on Daily Advisory with OpenCode 2.5.1; it does not establish every host/plugin combination.

### Stop at a Human Owner checkpoint

Report the actual deliverables and identity, checks run and results, observed failures, unverified items, residual risks and decisions requiring approval. A useful minimal record is:

```yaml
result: COMPLETED | PARTIAL | BLOCKED
deliverables: []
verification: []
observed_failures: []
not_verified: []
remaining_risks: []
unapproved_actions: []
checkpoint: HUMAN_OWNER_DECISION
stop_here: true
```

Do not automatically start another task, review, merge, release or environment change. If the approved goal is met and no blocking risk remains, stop; a separate handoff or further documentation is not a default completion requirement.

## Delegation

The optional [Delegation Map](configuration.md#delegation-map) tells a root session which registered native agents fit the roles `explorer`, `implementer`, `task-reviewer` and `final-reviewer`. The bundled `justice-delegation-policy` skill helps the parent decide when to delegate and which execution method to recommend. Both are guidance only: they do not authorize, enforce or start anything, and registration does not prove an agent is permitted to run.

### Execution method

Write one line in your task instruction to state the execution method for the `superpowers:writing-plans` handoff:

```text
実行方式: subagent-driven | native | auto
```

- `subagent-driven` or `native`: your explicit choice. The workflow keeps it as the pre-specified execution method and only confirms it at the handoff.
- `auto`, or no line: the parent recommends one using the skill's criteria and presents it in the normal handoff.
- Explicit owner instructions always win over the skill: review bans, round limits, approval scope and the execution method. The skill only fills in where you said nothing.
- No parser, hook or scheduler interprets this line; it is a convention the parent reads.

### Models for delegated work

Whether an agent can be delegated to and which model to dispatch with are separate questions. The Map never recommends a model, and "no model shown" does not mean delegation is impossible. The skill picks the model in this order: your explicit instruction, then a model that complies with the existing model/provider policy (for example an S4 candidate when S4 is ON). If neither decides it, the parent asks you instead of guessing or silently omitting `model`. Omitting `model` is acceptable only when you allowed it (turning [S4 Subagent Routing](#s4-subagent-routing) ON allows it for calls that carry a Request marker), and the effective model in that case is not verified.

The skill is registered only when the Delegation Map is enabled, and the Map carries only a skill pointer for delegation guidance (plus short owner-precedence and model-order header text). The vocabulary above is explained here and in the skill, not in the Map.

## Daily Advisory

Opt in before the work to observe in OpenCode V2 native TUI. The server retains state and reads Git snapshots; the TUI displays RPC results directly.

| Command | Purpose |
| --- | --- |
| /justice-on | Start a new observation epoch and capture a baseline |
| /justice-off | Stop observation |
| /justice-status | Show session, baseline and separate Strict Assurance status |
| /justice-review | Review digest of observations attributed to the current session |
| /justice-review-project | Review digest of all review observations in the project |
| /justice-review-raw | Existing aggregate review JSON (compatibility view) |
| /justice-report | Generate a read-only diagnostic report |

At home only Daily ON may create an empty session and navigate to it before activation. Wait for the transition/result before the first prompt. Other Daily commands require a session; S4 and Model Manager never create one.

Work normally during the epoch. Reports compare Git snapshots, recognize supported test commands and inspect a uniquely identifiable candidate plan. Candidates are changed plans or completed native read observations of `docs/superpowers/plans/<file>.md` during the epoch. Missing/ambiguous candidates remain unavailable, not an invitation to select the latest file.

Git collection uses `--untracked-files=all`, so an untracked directory expands into its individual paths. A snapshot is capped at 2,000 paths and hashes at most 8 MiB per file. When a limit or unreadable/non-file path prevents a complete snapshot, STATUS/Report may show bounded path counts and partial changes; these are not complete coverage. An exact count is shown only when the status list was fully parsed. Truncated output or timeout is not treated as a complete list. Partial observations never establish zero total changes, attribution, Scope agreement, or acceptance; those remain UNKNOWN/UNAVAILABLE when evidence is incomplete. Do not raise limits, move or delete files, add exclusions, or change `.gitignore` to obtain a favorable report.

| Diagnostic | Meaning |
| --- | --- |
| GAP-01 | Candidate scope deviation |
| GAP-02 | Missing observation of declared Create deliverable |
| GAP-03 | Acceptance criteria evidence and limited declared test links |
| GAP-04 | Task/step declaration details; task-boundary evaluation remains NOT_EVALUATED |
| GAP-05 | Observation of a Superpowers Task Reviewer's reported Spec Compliance non-conformance (`OBSERVED_GAP / REVIEWER_REPORTED_GAP`); a compliant report stays NOT_EVALUATED |

GAP-05 is an observation of the reviewer's report, not a Justice judgement. Known residual risks:

- Another plugin can forge synthetic metadata that looks like a subagent delivery.
- The reviewer itself can be wrong; Justice does not verify the report content.
- The association between a report and a Task is DECLARED by the review request, not observed.
- Extraction depends on the Superpowers review template format.
- When a reviewer leaves background work, the interim delivery (wrapper `state="running"`) closes the child binding. The later final report is treated as late/duplicate and is not adopted; this misses a report rather than adopting a wrong one.
- If a childID correlation conflict occurs (the Host contract says it should not), reviews already adopted are not withdrawn, and the Report marks the result incomplete as `correlation conflict`.
- If the event stream ends, observation stops and the Report marks it incomplete.
- It has not been verified in real operation.

### Read observation context and continuity

`/justice-on`, `/justice-status` and `/justice-report` print the same `observation:` line. `/justice-status` appends a `continuity=` block and a `delegation` block after the existing lines.

| Line | How to read it |
| --- | --- |
| `observation: instance= location= session= epoch=` | Short correlation tokens, not paths or session IDs. Compare them across ON, STATUS and Report. `epoch=NONE` means no active epoch |
| `continuity=ACTIVE` | This instance holds an active epoch and its baseline is READY |
| `continuity=ACTIVE_BASELINE_UNAVAILABLE` | Active epoch, but the baseline is not READY; the existing `reason=` line explains why |
| `continuity=OFF_EXPLICIT_IN_THIS_INSTANCE` | This instance recorded an explicit `/justice-off` (`offAt=`) |
| `continuity=OFF_HISTORY_UNAVAILABLE` | This instance issued an epoch (`lastEpoch=`) but its transition record is unavailable (evicted or not recorded). Whether it was turned off is UNKNOWN |
| `continuity=NO_EPOCH_IN_THIS_INSTANCE` | This instance never issued an epoch for the session. This is not evidence that ON never happened, nor of a restart or location change |
| `continuity=UNKNOWN` | The diagnostic itself failed; the existing STATUS lines remain valid |

- A missing record is never proof that the session was not turned on or off.
- `lastEpoch` means an epoch was issued, not that a baseline was confirmed.
- After moving to another worktree, compare `location=` with the earlier output. Unless [follow session move](#follow-session-move) already started an epoch there, run `/justice-on` at the new location. A new epoch does not restore earlier observations.
- Tokens are comparable only within the same process and module instance (they use a temporary in-memory key). Nothing is persisted or shared across instances.
- `delegation:` lines separate configuration, registration, Policy Skill addition and Map injection counts. Counts cover only verified root requests while the session record is retained, not a cumulative total. `delegation.provider=NOT_VERIFIABLE` and `subagent=NOT_OBSERVED` mean Justice does not observe provider delivery, Policy Skill loading or native subagent use; a context addition is not provider delivery.

The independent Git worktree comparison describes worktree changes, not agent authorship. UNKNOWN, NOT_EVALUATED and EVIDENCE_MISSING are limitations, not proof of failure; observed consistency does not establish formal PASS. See [technical semantics](../SPEC.md#daily-advisory) and [operations](operations.md).

### After a Session moves to another Worktree

OpenCode keeps one Justice instance per location. When a Session moves (for example when the agent creates a Worktree and calls `session.move`), the instance at the new location starts with Daily, S4 Advisory and S4 Subagent Routing all OFF. No state is carried over; only [follow session move](#follow-session-move), when enabled, can turn features back on there. The instance you left keeps its state, so moving back shows it again.

If follow session move is not enabled, or a feature did not turn on again, re-enable explicitly at the new location, as needed:

```text
/justice-on
/justice-s4-on
/justice-s4-routing-on
```

`/justice-on` starts a new epoch there, also when one was already started by [follow session move](#follow-session-move). Changes made before it are not attributed. Until then, model-omitted subagent calls are not completed by S4 Routing.

`/justice-s4-status` and `/justice-s4-routing-status` append `record=`, `scope=` and, when useful, `note=` and `next=` lines:

| `record=` | How to read it |
| --- | --- |
| `ON` | Active in this instance |
| `OFF_EXPLICIT_IN_THIS_INSTANCE` | This instance recorded an explicit OFF |
| `ON_FAILED_IN_THIS_INSTANCE` | The last ON here did not take effect |
| `ON_PENDING` | An ON is still in progress |
| `NO_RECORD_IN_THIS_INSTANCE priorState=UNKNOWN` | This instance never handled ON or OFF for the session. This says nothing about other instances |
| `HISTORY_UNAVAILABLE priorState=UNKNOWN` | Handled here, but the record was dropped (at most 256 sessions are kept) |

With an active Daily epoch, `/justice-status` and `/justice-report` also print `movement=` and `movement.note=`:

| `movement=` | How to read it |
| --- | --- |
| `OBSERVED` (`observationGap=POSSIBLE`) | A `session.moved` event was seen during this epoch. `continuity=ACTIVE` after a return does not mean observation was uninterrupted. It stays `OBSERVED` with `eventStream=ENDED` if the stream ends after an event; later moves are not counted |
| `NOT_OBSERVED` (`observationGap=NOT_ESTABLISHED`) | No move event was seen. This does not prove complete observation |
| `UNKNOWN` | No move event was received, and move events could not be subscribed to or the stream ended. Without `eventStream=`, reading the movement state itself failed |

`missedOperations=NOT_DETERMINED` always: Justice does not know what, how much or how long it missed. The epoch and baseline are not changed. If you need an uninterrupted record, move to the Worktree first and then run `/justice-run`, or start a new epoch with `/justice-on`.

### Follow session move

With [`options.followSessionMove`](configuration.md#follow-session-move) enabled both where you turned a feature on and where the session arrives, Justice turns back on, before the first request at the destination, the features you had ON when the session moved to another Worktree of the same repository.

| Follows | Does not follow |
| --- | --- |
| Daily Advisory, S4 Advisory and S4 Subagent Routing that **you** turned ON in this session | Anything you turned OFF last, or never turned ON. `/justice-run` turns on Daily and S4 only, so Routing follows only after `/justice-s4-routing-on` |
| Moves A to B to C, and back | A different session (including children and forks), another project or clone, a Workspace |
| Your intent only | Epochs, baselines, snapshots and observations. Daily starts at `epoch=1` with the destination's HEAD; S4 reads the destination's configuration |

- A feature you already turned ON or OFF at the destination is left as you set it.
- An OFF you give at one location also turns off an older ON still held at another (`OFF_BY_OWNER_ELSEWHERE`). This holds only while Justice still remembers the OFF: after 24 hours without use, a system clock that went back, more than 128 sessions, or an ON from another clone, an instance that is still alive may keep its older ON.
- Justice waits at most 5 seconds. What is not ready by then stays OFF at this location and is not turned on later. Run `/justice-on`, `/justice-s4-on` or `/justice-s4-routing-on` again. The same applies when a feature failed to start (for example an invalid S4 configuration), after a server restart and after the plugin was rebuilt at the same location.
- `/justice-status` shows `followSessionMove=ENABLED` or `UNAVAILABLE (CONFIG_INVALID | CONTEXT_UNAVAILABLE | ROOT_UNVERIFIED | SHARING_UNAVAILABLE | HOOK_FAILED)`. `ENABLED` is not the state of any feature: read the Daily, S4 and Routing STATUS lines for that.
- With [diagnostic trace](#diagnostic-trace) on, `FOLLOW` lines show what was decided: `FOLLOW ARRIVED daily=… s4=… routing=…` (`REACTIVATE` tried, `LOCAL_STATE` already handled here, `OWNER_OFF`, `NOT_PERMITTED`), `FOLLOW WAIT_LIMIT` (the 5 seconds passed) and `FOLLOW REFUSED reason=…` (`OTHER_REPOSITORY`, `ROOT_UNVERIFIED`, `SUPERSEDED`). Success and failure of each feature appear as the usual `DAILY ON`, `S4 ON`, `S4 ON_FAILED` and `ROUTING ON` lines.
- Being turned on again does not mean that the agent follows the guidance, that Routing was applied or that anything reached a provider.

### Session state for the agent

With [`options.sessionState`](configuration.md#session-state-context) enabled, each request of a root session carries a short block with the state of Daily Advisory, S4 Advisory and S4 Subagent Routing at the session's current location. The states and reason codes are the same as in `/justice-status`, `/justice-s4-status` and `/justice-s4-routing-status`. After a move, the block shows the state of the new location, usually OFF with `NO_EPOCH_IN_THIS_INSTANCE` or `NO_RECORD_IN_THIS_INSTANCE` unless [follow session move](#follow-session-move) turned features back on.

- If a feature that is not ON matters to the task, the block asks the agent to name the command to you once. Only you run it; nothing is turned on for you. The wording cannot guarantee that the agent follows it.
- After an explicit OFF, or when the record is known to be lost (`OFF_HISTORY_UNAVAILABLE`, `HISTORY_UNAVAILABLE`), no command is offered for that feature. This covers only what this instance can observe. An OFF you made at another location is seen only through [follow session move](#follow-session-move): a feature that was ON here is then turned off as `OFF_BY_OWNER_ELSEWHERE` and no command is offered. A feature that was not ON here is only not turned on again, so it can still show no record and its command can be offered. Without follow session move, or once the OFF is no longer remembered, an OFF made elsewhere cannot be seen here. A lost record of a Daily OFF made before any ON looks the same as no record.
- `UNKNOWN (LOCATION_MISMATCH)` means that the session is no longer at the location this instance serves. It is never a sign that a feature is ON.
- Routing `ON` is your opt-in only. It has no effect while S4 Advisory is not ON, and it does not prove that a model was filled in.
- Working in another Worktree without moving the session does not change the block.

### Diagnostic trace

With [`options.diagnostics`](configuration.md#diagnostic-trace) enabled, `/justice-status` ends with lines that start with `trace`. They are a record of past observations. They are not authorization, the current state, a completion judgement or proof that anything reached a provider. A synthetic example, read after a Session moved from one Worktree to another:

```text
trace: past events of this session, not current state. sharing=PROCESS events=4 dropped=0
trace.instance: 1111111111111111 loc=OTHER_1 started=2026-12-26T10:00:00Z ended=NOT_OBSERVED context=REGISTERED
trace.instance: 2222222222222222 loc=HERE started=2026-12-26T10:05:00Z ended=NOT_OBSERVED context=REGISTERED instanceUnattributed=NONE
trace.1: 2026-12-26T10:01:00Z 1111111111111111 OTHER_1 DAILY ON epoch=1 baseline=OK
trace.2: 2026-12-26T10:02:00Z 1111111111111111 OTHER_1 S4 ON
trace.3: 2026-12-26T10:05:00Z 1111111111111111 OTHER_1 MOVED AWAY to=HERE
trace.4: 2026-12-26T10:06:00Z 2222222222222222 HERE CONTEXT ADDED daily=OFF:NO_EPOCH_IN_THIS_INSTANCE s4=OFF:NO_RECORD_IN_THIS_INSTANCE routing=OFF:NO_RECORD_IN_THIS_INSTANCE
```

The output also has `trace.process`, `trace.coverage`, `trace.note` and `trace.location` lines.

| Line | Meaning |
| --- | --- |
| `trace` | Retained events of this session and how many older ones were dropped. `sharing=INSTANCE_ONLY` means only this instance's records are available. |
| `trace.process` | Values for every session in the server process: when recording began, evicted sessions and failed records. |
| `trace.instance` | An instance these events refer to: its location label, start, end if observed, and whether the Session State Context hook was registered. `instanceUnattributed` counts observations of this instance that could not be tied to a session. |
| `trace.N` | One event, in arrival order: time, instance, the location where it was recorded, and the event. `count=` marks repeats. |
| `trace.coverage` | What is never observed: launching, Worktree creation outside the native tool, provider delivery, LLM behaviour and native execution. |

- `HERE` and `OTHER_1` label where a record was made, not where the session is now. Only `MOVED` lines show an observed move.
- A missing event does not prove that nothing happened.
- `CONTEXT ADDED` means that the block was added to a request, not that it reached a provider or that the agent followed it.
- Records live in the memory of the OpenCode server process, hold at most 32 sessions and 40 events per session, and are not saved to disk. Closing the TUI may leave them; restarting the server removes them.
- Turning the option off stops recording and display in that instance but does not erase earlier records. Turning it on again restores no state.
- The trace can only report what was recorded at the time. It cannot reconstruct earlier events after the fact.

## S4 guidance

Prepare [model configuration](configuration.md#s4-model-configuration) or draft it with Model Manager. Run /justice-s4-on and /justice-s4-status in the selected session, then ask the parent agent to follow the applicable named Request. Request names are user-defined; Superpowers can use distinct implementer/reviewer requests without changing its skills.

Use /justice-s4-off to stop future guidance; delivered context is not removed. Run explicit ON again after editing files. Active snapshots do not update automatically; a failed reactivation does not restore the previous snapshot.

S4 Advisory does not dispatch agents, overwrite native models, retry failed provider calls or measure quota. The parent agent decides whether to follow guidance. In a Git linked worktree, S4, the Delegation Map and Model Manager read Global and Project `justice.jsonc` only if the worktree passes a structural check of the Git administrative files. The check shows structural consistency, not authenticity or authorization. The Project layer is the worktree's own `.opencode/justice.jsonc`, with no main-repository inheritance and no ancestor search; bare-repository-derived, prunable and moved worktrees (the old path after `git worktree move`) are unavailable, and anything else fails closed. Workspace contexts are unsupported, and Model Manager Save remains unavailable.

The root verification behind each value is shown as `MAIN`, `LINKED_WORKTREE`, `UNVERIFIED` or `UNKNOWN`: S4 `Snapshot Project Root` and `Current Project Root` (STATUS) lines, `projectRoot=` on an ON failure, the Model Manager `Project Root` line and Daily `delegation.projectRoot`. `UNKNOWN` means no verification result exists for that output. Only `CONTEXT_UNAVAILABLE` with `projectRoot=MAIN` or `LINKED_WORKTREE` indicates that the root was verified but a Global or Project configuration location could not be determined or a configuration file could not be read. For other failures, the tag reports only the root verification result.

### S4 Subagent Routing

Routing is a separate opt-in, OFF by default for every session. S4 ON does not enable it, and enabling it does not activate S4.

- `/justice-s4-routing-on` — opt in for the selected session.
- `/justice-s4-routing-off` — opt out.
- `/justice-s4-routing-status` — show the opt-in state and the marker format.

To use it, activate S4 and turn Routing ON. While both are ON, the S4 guidance supplied with each request tells the parent agent that Routing is ON, so you do not need to say so. The notice is left out if it would exceed the 8,192-character guidance limit; in that case, tell the agent yourself. The notice reports your opt-in only; it does not prove that Routing was applied to a call. If you tell the agent not to use Routing, the notice instructs it to follow you, but Justice does not read that statement and the opt-in stays ON; to stop Routing for certain, run `/justice-s4-routing-off`. The agent calls `subagent` without `model` and starts `description` with `[justice:<Request ID>]` and one space. Justice then fills in the S4 candidate and removes the marker.

Justice leaves the call exactly as the agent wrote it when anything does not match: an existing child `sessionID`, an explicit `model`, a configured Agent model, a missing, invalid or unknown marker, a different Agent, an unavailable S4 snapshot, or a change of opt-in, S4 activation or Session while the call was being checked. The child then runs on whatever model Native OpenCode selects, which Justice does not verify.

When `/justice-run` starts from Home, it creates the session and sends the target at once, so Routing cannot be ON for that first request. Turn it ON afterwards (later requests carry the notice), or open a session first, turn Routing ON there, and then run `/justice-run`.

`reason=HOOK_UNAVAILABLE` from ON or STATUS means routing cannot run on this host and nothing was opted in. Another plugin can still change the call after Justice, and a real model may not add the marker.

## Model Manager

Run /justice-model within an existing session. It works while S4 is OFF and does not activate S4.

1. Inspect Status / Effective Configuration. If both modern files are absent, Quick Setup can draft a new configuration without overwriting or automatically migrating legacy settings.
2. Choose the Global or Project save target. Changing targets discards the draft after confirmation. Global can affect other projects; only Global may contain policy.
3. Draft Model Aliases, Agents, Categories, Requests, Profiles and Global Policy. Select native provider/model/variant, an alias, or validated manual input. Candidate chains can be reordered. Requests are not profile overlay entries.
4. Preview Changes: inspect raw/effective changes, profile and compiler status (COMPILED or SKIPPED when native catalog unavailable). Preview does not write.
5. Apply Manual Edit Guidance yourself. See [configuration](configuration.md#manual-editing-and-revisions) for SET/REMOVE, file paths and hidden billing references.
6. Reload to observe saved revision. Explicitly activate S4 again if desired.

Direct Save is unavailable (NO_SAFE_CONDITIONAL_UPDATE). Native model application is not enabled. Read-only pages use Next/Close; native selection menus retain their search field. Discard Draft or Close if you do not want to apply changes. Home without a selected session displays guidance only.

## Strict Assurance

A separate, default-OFF, explicitly opted-in single-task diagnostic integration requires a fixed Owner-supplied package and validated read-only boundary. Daily Advisory cannot promote to it. See [contract](../SPEC.md#strict-assurance-and-offline-diagnostics). Do not fabricate an approval digest or use a writable input mount.

## V1 workflow

These commands are V1-specific and not provided by V2:

```text
/justice-start ship the feature --design docs/design.md --plan docs/plans/feature.md
/justice-implement --plan docs/plans/feature.md --approved
```

The first provides design/plan readiness guidance. Independently confirm human approval and merge before the second, which arms one eligible delegation without executing a task. Repeat for subsequent eligible delegations. The reserved chat fallback marker is not a working command.

V1 also supports task enrichment, feedback, retry/loop guidance and wisdom. Justice does not directly create or merge PRs. See [SPEC](../SPEC.md#v1-workflow-integration) for path and authority rules.

## Review summary

The public justice_review tool reads review information. V1 accepts an optional scoped resolution request through its approval boundary; V2 has no compatible approval channel and rejects it. The V2 TUI review commands are read-only.

| Command | Purpose |
| --- | --- |
| /justice-review | Digest of observations directly attributed to the current session (CURRENT_SESSION) |
| /justice-review-project | Digest of all review observations in the project (PROJECT_ALL), with per-scope open/resolved counts |
| /justice-review-raw | The existing aggregate JSON (Project All, machine-readable). It carries no finding descriptions |

The digest shows its state, open/resolved counts, `shown=` and the command list before any finding. Use Next in the dialog to reach the findings; the summary may span more than one page.

Reading the digest:

- Current Session attribution is the session of the last record that observed a review item. The digest does not cover the current Task or parent/child sessions. Zero findings does not mean there are no problems.
- `state` is one of the following.
  - NO_PROJECT_REVIEW_RECORDS: no review observation exists in the project; whether findings exist is unknown.
  - NO_SESSION_ATTRIBUTED_OBSERVATION: nothing is directly attributed to this session; attribution is unknown and the observation range is limited.
  - SESSION_OBSERVED_NO_OPEN: no open finding among the observations attributed to this session.
  - PROJECT_OBSERVED_NO_OPEN: no open finding among the observed project review records.
  - OPEN_FINDINGS_PRESENT: open findings are listed by severity.
- A log read failure shows LOG_READ_FAILED with fixed text; whether findings exist is then unknown. The log line shows records_returned, integrity=VIOLATION_OBSERVED, NO_VIOLATION_OBSERVED or UNKNOWN, and completeness=PARTIAL or UNKNOWN; read completeness is never confirmed, and zero returned records does not mean none exist. Integrity violations observed in the log snapshot are shown as PARTIAL.
- Limits: at most 100 findings and 20 scopes are shown (the rest are reported as `omitted=`). Summary and location text are truncated to 200 and 120 characters. Review scopes are shown as opaque per-digest labels (`Scope 1`, `Scope 2`, ...) so that internal Session, Call and Task identifiers never appear; labels are only consistent within one digest, are not stable across digests and are not an identity.
- /justice-review-raw is the compatibility path and has no descriptions.

The digest is a diagnostic of observed review logs, not a formal verdict or authorization. A finding does not by itself require a fix, a stop or another review.
