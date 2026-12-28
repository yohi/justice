# Justice technical specification

This English document owns current repository-level technical contracts. It is not a tutorial or runtime authorization. Source schemas and exported interfaces define exact machine-readable fields. Prior requirements, approved decisions and measured evidence retain their identities; see [historical evidence](#historical-evidence-and-governance).

## Scope and invariants

OpenCode V1/V2 are host integration generations, distinct from Justice package versions and the historical Justice v2 Quality Control Plane. Daily Advisory, Strict Assurance, S4 and Model Manager have separate authority/state boundaries.

Core business rules must not import the V1 OpenCode SDK. Host and I/O adaptation belong at explicit boundaries; existing composition classes coordinate them. Host hooks/adapters fail open without granting authority, validating uncertain evidence or permitting unsafe writes. Evidence and write boundaries fail closed when prerequisites cannot be established. Public snapshots are immutable. Persistent records are bounded/redacted and use existing integrity and atomic mechanisms. Linux review artifact operations require the descriptor-relative provider capability; unavailable capability does not authorize unsafe fallback.

The package root and ./opencode export the V1 factory; ./server and ./tui the V2 host entries; ./core the library barrel. See [package.json](package.json). V2 targets SDK 2.3.2, and V1 event, command and throw-to-cancel semantics must not be assumed for V2.

## V1 workflow integration

[opencode-plugin.ts](src/opencode-plugin.ts) adapts chat, event, pre/post tool, command, compaction and text-completion callbacks through [OpenCodeAdapter](src/runtime/opencode-adapter.ts) to [JusticePlugin](src/core/justice-plugin.ts). [types.ts](src/core/types.ts) defines the shared typed boundary.

The command /justice-start requires a nonempty goal, optional --design and --plan with whitespace-separated relative paths. Flags may precede or follow goal words. Absolute paths, traversal and backslashes are rejected. Unreadable requested design takes precedence over plan readiness; otherwise the plan-required or plan-ready directive is produced. Readiness is not external PR approval.

Plan-ready sets active plan context only. `/justice-implement --plan <path> --approved` arms one eligible delegation, not an actual task invocation. The flag declares independently verified human approval, not proof by Justice of external PR state. Arm is bound to the active plan, consumed on use, and invalidated by plan changes or a new start. Unarmed/stale delegation receives advisory without plan context or added implementation skills. Common wire canonicalization applies independently and does not grant authorization. The factory does not overwrite user commands present in the V1 config command map; collisions with independently loaded Markdown commands are not guaranteed. The reserved fallback-marker parser is not wired to message handling.

See [trigger detector](src/core/trigger-detector.ts), [implementation command](src/core/implement-command.ts), [plan bridge](src/core/plan-bridge-core.ts), [authorization](src/core/plan-authorization.ts), [directives](src/core/workflow-directives.ts) and [task packager](src/core/task-packager.ts).

Plan parsing, task packaging, dependency/routing, feedback, progress, compaction, retries, loop guidance and wisdom are V1 integration components. Retry advice is bounded and distinguishes provider transient/configuration errors; no autonomous task dispatch or quota guarantee follows. Local/global wisdom uses local-priority retrieval and secret-like pattern screening on global promotion. Exact types, thresholds and classifications are in [core](src/core/).

## Quality Control Plane

[ObservationHandler](src/hooks/observation-handler.ts) records relevant V1 tool/message/review observations into per-writer JSONL shards at `.justice/events/<agentId>/<sessionId>/<writerId>.jsonl`. State projection folds the records. Cache does not substitute for event evidence, and missing/corrupt data must not become positive evidence. See [observation model](src/core/v2/observation-model.ts), [projection](src/core/v2/state-projection.ts), [log store](src/runtime/observation-log-store.ts) and [integrity](src/core/v2/integrity.ts).

Provenance distinguishes declared, observed and derived. Agent-declared claims cannot satisfy Gate PASS. Observed/derived evidence must still meet identity, scope, correlation and predicates. Tool-output interpretation is deterministic, distinguishing metadata errors, recognized output and unparsed/unknown results. Task success is not Feature success.

The V1 gate rules use .justice/gate.yaml; default required-tests, build-green and review-clean are advisory. Gate FAIL is not a global execution denial. Decision records require scope/call/attempt binding; dry-run diagnostics cannot be persisted as formal decisions. Review aggregation, artifact correlation, acceptance and finalization are separate from self-reported completion. Unrelated/stale reviews cannot establish current task acceptance. See [evidence engine](src/core/v2/evidence-engine.ts), [gate definition](src/core/v2/gate-definition.ts), [rule engine](src/core/v2/rule-evaluation-engine.ts), [task lifecycle](src/core/task-lifecycle.ts).

### Gate configuration resolution

The V1 [gate loader](src/runtime/gate-loader.ts) reads `.justice/gate.yaml` through its project file reader. The [built-in rules](src/core/v2/default-gates.ts) are enabled task gates on `task_complete`: `required-tests` and `build-green` check the respective test/build evidence outcome `pass`; `review-clean` checks open review items at severity `major` or higher. Each has `onViolation: warn` and `onMissingEvidence: warn`.

After successful parsing and validation, initialize the rule map with the built-ins and process custom definitions in declaration order by their parsed ID. An unknown ID adds a rule; a matching ID shallowly merges the existing rule with the validated custom rule (`{ ...existing, ...custom }`). Nested `trigger` and `check` objects are replaced, not deep-merged. Validation supplies required fields and defaults, including `enabled: true` when omitted; an omitted optional `description` retains the previous description. Later entries with the same ID therefore override earlier ones. After all entries are merged, exclude rules with `enabled: false`. Disabled entries must still pass schema validation.

A missing file (`ENOENT`, or a null result from the reader) yields enabled built-ins without a loader warning. Other read errors emit a warning and use the built-ins. YAML parsing or schema validation failure (including an empty file or one invalid entry) emits a warning and falls back to the enabled built-ins as a whole; no partially accepted custom configuration is used. A valid empty `gates` array leaves the built-ins unchanged.

### Gate schema and scope

The [YAML parser](src/core/v2/gate-yaml-parser.ts) requires `schemaVersion: 1`, `authority: human_approved`, and a `gates` array; `authorship` is optional and may only be `null`. The authority literal is a schema value, not independent proof of human approval. The [rule schema](src/core/v2/gate-definition.ts) requires a nonempty ID after trimming, `gateType`, `trigger`, `check`, `onViolation` and `onMissingEvidence`. `description` is optional and `enabled` defaults to `true`. Both action fields accept only `pass`, `warn` or `fail`.

Before validation the YAML parser inserts `trigger.scope: task` only for `gateType: task` when the trigger is an object and scope is omitted. The schema itself requires scope, and scope must equal gateType. Task scope permits `task_complete` or `tool_observed`; plan scope must be explicit and permits only `final_review_complete`. A mismatched or otherwise invalid scope/trigger is rejected.

The discriminated check schema accepts:

- `evidence_present`: `evidenceKind` (`test`, `build`, `lint`).
- `evidence_outcome`: the same `evidenceKind` values plus `requireOutcome` (`pass`, `fail`).
- `review_open_items`: `minimumSeverity` (`critical`, `major`, `minor`), default `major`.

The configuration, rule, trigger and check schemas reject unknown fields and invalid values; scope normalization does not relax those checks. Examples belong in the [configuration reference](docs/configuration.md#quality-gate-configuration).

### Gate evaluation boundary

Successful loading is not successful evaluation, and fallback is not acceptance of custom configuration. The rule engine selects only enabled rules matching the established scope and trigger; absence of matching rules yields `SKIP`, not PASS. Missing authoritative execution evidence for `evidence_present` or `evidence_outcome` maps a configured missing-evidence `pass` to WARN; review checks use their configured missing-evidence action for unobserved review scopes. The worst applicable rule verdict is returned (FAIL before WARN before PASS). A rule policy verdict does not establish that evidence exists.

Gate decisions remain L0 advisory, even when a rule returns FAIL (`reachableEnforcementLevel: L1`, `appliedEnforcementLevel: L0`). This does not bypass separate acceptance/finalization decisions. Existing evidence trust, authorization, scope, attempt and call-binding requirements remain mandatory; neither configured rules nor defaults establish these prerequisites. V1 gate configuration does not define V2 Daily Advisory or Strict Assurance behavior.

The default public tool justice_review accepts optional scope; V1 also accepts resolve with itemKeys/artifactRef through the trusted artifact and approval boundary (justice_review.resolve). V2 explicitly denies resolution because it has no compatible approval channel. See [tool contract](src/runtime/justice-tools.ts) and [V2 wrapper](src/opencode-v2-plugin.ts). Status/gate helpers are not additional public tools. Gate banner append is best effort and default OFF; it is not proof of headless observation.

## OpenCode V2 integration

[Server setup](src/opencode-v2-plugin.ts) registers justice_review, attempts separate Strict Assurance, Daily Advisory and S4 registrations. Optional component failure must not silently elevate another or crash the host. Cleanup releases registrations independently. V2 does not map all V1 hooks or implement V1 pre-delegation arm control.

[Native TUI](src/opencode-v2-tui.ts) owns slash/palette commands. Server-only hosts do not provide these commands. Server owns state; TUI owns display and transient drafts. Display RPCs do not call an LLM, synthetic message, prompt or session inbox. The single exception is `/justice-run`: its slash-command callback input is the canonical target. It must contain non-whitespace text, be at most 10,000 Unicode code points, and may contain line breaks and tabs; other control characters are rejected before session creation or RPCs. After validation, Justice passes that callback string unchanged as the text of at most one `session.prompt` to its fixed session. It never uses `session.command` and never retries; an unknown result is never resent. It attaches no skill and prescribes no stage or agent; the native agent chooses them, and Superpowers is not required. It never changes S4 Subagent Routing.

The callback input is not guaranteed to equal the original clipboard text. In the fixed OpenCode 2.5.1 TUI, paste processing strips ANSI sequences and normalizes CRLF to LF. With the default paste mode, pastes of at least three lines or more than 150 Host string-length units may use a paste-chip path that trims the chip content and adds a trailing separator. Setting `prompt.paste` to `full` bypasses that chip path, but not the initial ANSI stripping or line-ending normalization. Consequently, a 10,000-code-point clipboard payload can become an over-limit callback string and be rejected. The prior single-line launcher had bounded Host acceptance evidence on OpenCode 2.5.1; this multiline revision has not had real-TUI acceptance. Static Host-source inspection and callback tests do not establish that acceptance. The 2.5.1 paste implementation is pinned at [OpenCode commit `d98c6c183c72d0f9aa66108721b2a27c04936df2`](https://github.com/anomalyco/opencode/blob/d98c6c183c72d0f9aa66108721b2a27c04936df2/packages/tui/src/component/prompt/index.tsx).

`/justice-run` sends nothing when, immediately before sending, the TUI observes that the screen or the location differs from the fixed session and the start location. A Host-side session move that the TUI has not observed is not guaranteed to stop the send. RPC is not human authority. Validate service-specific request/session/location and reject stale/superseded results.

| RPC / method | Operations |
| --- | --- |
| justice-daily-advisory / execute | justice-on/off/status/review/report |
| justice-s4-advisory / execute | justice-s4-on/off/status, justice-s4-routing-on/off/status |
| justice-model-config / execute | read, preview, save (production save unavailable) |

`/justice-run` (uses the Daily and S4 rows, then `session.prompt`; no separate RPC row).

Exact contracts: [Daily RPC](src/runtime/advisory-rpc.ts), [S4 RPC](src/runtime/s4-rpc.ts), [Manager RPC](src/runtime/s4-model-config/manager-rpc.ts).

## Daily Advisory

Default OFF. Activation creates a session epoch and attempts a read-only Git baseline. OFF stops future observation; report generation does not mutate repository or session content. Home Daily ON alone may create an empty session and navigate before activation; other Daily and S4/Manager commands do not create sessions.

The Git port requires a stable snapshot and usable HEAD, rejects staged changes, and bounds change sets. No Git mutation. Snapshot failure, missing observations, changed HEAD, concurrent sessions and ambiguous attribution cannot establish an empty change set or completion. Candidate plan selection requires one observed changed plan or completed native read of `docs/superpowers/plans/<file>.md` in the epoch. Ambiguous/incomplete/unresolved selection cannot establish plan scope.

Report schema justice-daily-advisory-report-v3 fixes advisoryOnly=true, trustLevel=OBSERVED, formalVerdict=UNKNOWN, ownerAuthorityStatus=NOT_PROVEN, coverageCompleteness=NOT_ESTABLISHED and taskBoundary=UNKNOWN. Session attribution and independent GIT_WORKTREE comparison are separate. Worktree scope requires same-worktree delta and usable candidate scope; it never proves authorship. Scope distinguishes within/outside/no observed delta/unknown. Create evidence denotes observed change, not file existence or accepted deliverables.

Test results require structured evidence and runner-specific result lines, not exit code alone. Counts measure commands; sequence orders bounded invocation starts. RED, GREEN, EXECUTION_ERROR, UNKNOWN, NOT_OBSERVED are distinct. Cancellation and unfinished commands cannot establish completed results.

GAP-01 covers scope; GAP-02 declared Create evidence; GAP-03 AC/test declarations and observed evidence; GAP-04 remains NOT_EVALUATED at the task boundary, with optional declared task/step details; GAP-05 observes the Superpowers Task Reviewer's reported Spec Compliance non-conformance (`OBSERVED_GAP / REVIEWER_REPORTED_GAP`) from the read-only `session.inbox.enqueued` stream; it is an observation of the reviewer's report, not a Justice judgement, and a compliant report stays NOT_EVALUATED. Plan checkboxes/test links are declarations, not completion or AC satisfaction. No absence of findings establishes formal success. Exact semantics: [report](src/runtime/daily-advisory-report.ts), [commands](src/runtime/daily-advisory-commands.ts), [sessions](src/runtime/daily-advisory-session.ts), [classifiers](src/core/daily-advisory/).

Daily, S4 Advisory and S4 Routing state belongs to one plugin instance, which OpenCode creates per location; a moved Session starts OFF at the new location and nothing is transferred (the only exception is the opt-in [follow session move](#follow-session-move), which carries the owner's intent and no state). S4 STATUS appends a `record=` classification that keeps explicit OFF apart from no record and unavailable history. Daily subscribes to `session.moved` separately from the inbox stream and, for an active epoch only, reports `movement=` in STATUS and Report without changing the epoch, baseline or report schema. No observed move never establishes complete observation. See the [design](docs/superpowers/specs/2026-12-24-worktree-lifecycle-diagnostics-design.md).

### Session State Context

Opt-in through `options.sessionState.enabled: true` (strict object, read once at registration, default OFF); absent, false or invalid registers no hook. It is independent of Delegation, Model Presets, Daily, S4 and Routing. An independent [context hook](src/runtime/session-state-plugin.ts) adds one [fixed-vocabulary block](src/core/session-state/format.ts) to each request of a verified root session, so the parent agent can see the current Daily, S4 Advisory and S4 Routing state. State and reason codes come from the same sources as the STATUS commands; nothing is stored, copied, activated or carried between locations, and no tool, RPC, LLM call or move subscription is added.

The session must match id and project and have no parent or workspace; otherwise nothing is added. A root session whose current directory differs from the plugin's gets only `UNKNOWN (LOCATION_MISMATCH)`, without reading any state. After the session read, state is read and published in one synchronous section, so OFF, re-ON or dispose while waiting is respected; a Host-side move after that read is not seen. Failures add no block or show UNKNOWN, never ON, and do not affect the request. The block carries no identifiers, paths, models, configuration, times or counters, and an unchanged state yields identical text. It is an observation when the request was built, not authorization, a guarantee or proof that Routing was applied; whether an agent follows its wording is not guaranteed.

### Follow session move

Opt-in through `options.followSessionMove.enabled: true` (strict object, read once at registration, default OFF). Without it no hook, ledger, permission or shared property is created and output is unchanged; the only ledger access left is withdrawing an existing permission on an explicit owner OFF. The option alone turns nothing on.

With the option on at both instances, an accepted owner ON by a verified root session is a permission to turn the same feature on again after that session moves to another verified Worktree of the same repository (same project id and the same canonical main directory, so another clone is refused). Only the intent is carried: Daily starts a new epoch whose baseline is confirmed before it exists, S4 builds a new snapshot from the destination's configuration, and Routing sets its opt-in only if the owner had turned it ON. No epoch, baseline, snapshot or model is copied. A feature this instance already handled (any ON or OFF) is left alone. Activation runs in one [context hook](src/runtime/follow-session-move.ts) registered before S4's, so the first request at the destination sees it; the move is detected from the Host's current session location, not from move events.

The hook waits at most 5,000 ms (monotonic), which is also the commit limit: once a run is closed, its late success or failure changes no state, record, trace or ledger entry, and unfinished features stay OFF there (S4 records `ON_FAILED_IN_THIS_INSTANCE`). A request without a move costs no I/O and no extra LLM request is made.

The latest explicit owner OFF wins over an older ON still held by another instance: that instance turns the feature off as `OFF_BY_OWNER_ELSEWHERE` before its next request, and before a STATUS or report is built (also after the reads they wait for). This holds only while the OFF was attributed to the session, its ledger entry still exists and the older instance has the option enabled. If the entry is lost (24 h without use, a wall clock that went back, eviction past 128 sessions, or an ON from another clone rebuilding it), an instance that was not disposed keeps its older ON. A missing entry never turns anything on or off. An OFF whose session cannot be attributed withdraws the permission without turning off features elsewhere.

The [ledger](src/runtime/follow-ledger.ts) is one bounded in-memory object per server process (128 sessions, 24 h since last use, not persisted) holding intents, revisions, HMAC digests and a time, never raw ids, paths, prompts or configuration. The diagnostic journal is not its input and it does not read the journal. It is not an authorization boundary: another plugin in the same process could forge it, which could at most enable advisory features and a Routing opt-in within the owner's configuration. Strict Assurance, Native Permission, Routing conditions and model precedence are unchanged. Server restart, a rebuild at the same location, child sessions, other projects and Workspaces are not followed. See the [design](docs/superpowers/specs/2026-12-27-session-move-continuity-design.md).

### Diagnostic trace

Opt-in through `options.diagnostics.enabled: true` (strict object, read once at registration, default OFF). Absent or false records nothing and creates no shared state; an invalid value or an unusable location (Workspace, missing directory or project) records nothing and STATUS reports `trace: UNAVAILABLE`. It adds no tool, RPC, hook, subscription, command or Host read.

Instances in one server process share a bounded in-memory [journal](src/runtime/diagnostic-journal.ts) (32 sessions, 40 events per session, 64 instances, 400 characters per line); nothing is persisted. Events come from existing paths: Daily ON, OFF and failure, S4 and Routing transitions, `FOLLOW` outcomes of [follow session move](#follow-session-move), Session State Context addition or omission, the existing `session.moved` subscription and the native Worktree creation tool hook. An event is attributed to a session only after an existing session read confirms id, project, root status and the absence of a workspace; failures and moves out of the project revoke attribution. Stored values are a [fixed vocabulary](src/core/diagnostic-trace/events.ts), times, tokens and location digests, never session ids, paths, prompts, configuration or secrets.

The journal is display-only: only `/justice-status` reads it, appending the [trace](src/core/diagnostic-trace/format.ts) after the existing text. No product decision, authorization, state, routing or completion judgement may read it. It is not the current state or proof of provider delivery, and a missing event proves nothing. Failures are fail-open. See the [design](docs/superpowers/specs/2026-12-26-diagnostic-trace-design.md).

## Strict Assurance and offline diagnostics

Separate, default-OFF opt-in. Production supply requires fixed JUSTICE_DAILY_APPROVAL_SHA256, validated read-only Owner mount and bound approval/manifest/intent. Digest identifies input, not by itself human origin. Only ready path registers justice_task_begin/justice_task_finish and fixed skill transform. Coordinator is in-process, one approved task per setup; lifecycle ARMED/STARTING/ACTIVE/FINISHING/TERMINAL/DISPOSED. Revalidate binding and boundaries at defined transitions; invalid/stale inputs cannot produce positive assurance. Host fails open; assurance fails closed. No implicit promotion or fallback between Daily Advisory and Strict Assurance.

S1-a loads/validates selected artifacts from bounded read-only source; S1-b binds typed evidence and acceptance criteria to intent; S1-c evaluates scope/deviation; S1-d builds explanatory diagnostics. S2-b validates saved source and correlation, projects evidence into virtual read-only S1-d input and verifies snapshot identity. Rejected evidence never triggers S1-d; limited/unavailable is not success. Daily's additive diagnostics reuse these components without altering the offline contract.

See [S1-a](src/core/s1a/), [S1-b](src/core/s1b/), [S1-c](src/core/s1c/), [S1-d](src/core/s1d/), [offline adapter](src/runtime/s2b-offline-adapter.ts), [coordinator](src/runtime/daily-superpowers.ts), [intent](src/runtime/daily-intent.ts), [diagnostic](src/runtime/daily-advisory.ts), and [Daily design](docs/superpowers/specs/2026-11-24-justice-v6-daily-assurance-design.md).

## S4 model configuration and guidance

S4 is session-scoped, default OFF and independent of Daily and Strict Assurance. Matching session/project/directory required; workspace-scoped context unsupported. Modern configuration reader verifies non-global project, matching canonical roots (main worktree) or the linked-worktree conditions described next, session directory inside root and fixed global/project paths. The root is either the main worktree (actual .git directory) or a structurally verified Git linked worktree: the main worktree has a real .git directory; the linked root's .git is a regular gitfile pointing to an administrative directory directly under the main .git/worktrees; its commondir resolves to the main .git; its gitdir points back to the linked root's .git by string comparison; and the linked root is not inside the main .git. This proves structural consistency, not authenticity or authorization; a same-user writer can forge a consistent set and a TOCTOU gap remains. The Project layer of a linked worktree is that worktree's own .opencode/justice.jsonc, with no main-repository inheritance and no ancestor search. Bare-repository-derived, prunable or moved worktrees, workspace contexts, and unverifiable/unreadable/symlink paths are unavailable, not absent. Displayed root status is MAIN, LINKED_WORKTREE, UNVERIFIED or UNKNOWN, taken only from the read behind each output (S4 Snapshot/Current Project Root, ON failure projectRoot=, Model Manager Project Root, Daily delegation.projectRoot); UNKNOWN means no verification result. Model Manager Save remains unavailable. Missing Global base is unavailable; missing file below verified directory can be absent.

Each ON rereads layers. [Loader](src/runtime/s4-model-config/loader.ts) rejects invalid UTF-8, syntax, duplicate/reserved keys, schema/limit violations. [Schema](src/core/s4-model-config/schema.ts) defines exact fields. [Config resolver](src/core/s4-model-config/resolve-config.ts) merges whole definitions with project precedence, applies selected overlay once, expands aliases in order and rejects unknown/cyclic/duplicate/over-limit references. Global alone supplies policy; Project/Profile cannot expand permission or modify billing/availability. Inline legacy options only if both modern files verified absent; mixed formats rejected.

[Compiler](src/core/s4-model-config/compile.ts) validates references and uses global policy/native catalog to construct existing S4 input. Disabled/missing/non-chat/variant-mismatched candidates cannot be positively recommended. Declared agents must be native eligible agents. [Resolver](src/core/s4-resolution.ts) evaluates named Requests independently with exact candidate identity and binding. UNKNOWN stops; known UNAVAILABLE may advance only with permitted fallback. Explicit selection never falls back to another model. CANDIDATE_ONLY/UNAVAILABLE is not execution authorization. Configured billingRef/availability is not verified billing/quota.

ON fixes immutable snapshot/profile/revision; edits do not update it. Failed ON leaves OFF, not old snapshot. OFF stops future injection; prior history remains. Context injection checks current session identity/generation and supplies bounded guidance to parent agent. S4 Advisory performs no dispatch, native model overwrite, automatic retry, quota enforcement or native application; the sole model-completion path is S4 Subagent Routing below. The [authority boundary](src/runtime/s4-authority-boundary.ts) is unwired; no agent-resistant human authority is established.

### S4 Subagent Routing

A separate, Default-OFF, per-parent-Session opt-in (`/justice-s4-routing-on`, `/justice-s4-routing-off`, `/justice-s4-routing-status`), independent of S4 ON/OFF. It is the only S4 path that changes Native input. The parent agent omits `model` and prefixes `description` with `[justice:<Request ID>]` and one space; the Native `subagent` `execute.before` [Hook](src/runtime/s4-plugin.ts) then supplies the model and removes the marker. It does so only for a new child, with an active S4 snapshot that resolves that Request to `CANDIDATE_ONLY` for the called Agent, and with no tool-input or configured Agent model. The marker is a lookup key, not authorization.

The Hook pins the opt-in, the S4 activation and the Session/project/directory when it starts and re-validates them immediately before writing. OFF then ON, S4 re-ON, a mismatched or unreadable Session, dispose or any error leaves the whole input unchanged, marker included; there is no retry or fallback. Routing ON/OFF is ordered independently of Advisory: a validated newer command is never overwritten by an older one, which returns `SUPERSEDED`. If the Hook could not be registered, Routing ON and STATUS return `UNAVAILABLE reason=HOOK_UNAVAILABLE` and nothing is opted in; Advisory and Model Manager are unaffected.

While Routing is ON for the Session, the S4 context guidance ends with a fixed Routing ON notice, so the parent agent can use the marker without being told by the owner. The opt-in is read in the same synchronous section as the final Session/generation check. The notice is omitted, and the guidance left unchanged, when Routing is OFF, unreadable or unavailable, or when the total would exceed 8,192 characters; without S4 guidance there is no notice. It reports the opt-in only, not that Routing was applied or which model ran. The notice itself says that an owner statement that Routing is OFF or must not be used wins over it. That is guidance for the agent: Justice does not parse such statements, the opt-in stays ON, and `/justice-s4-routing-off` is the mechanical stop.

The parent Session's Agent, model and variant and all permissions are unchanged. Later plugin Hooks may change the input again, so the finally executed model is not guaranteed; real-LLM marker adherence is not established.

## Model Preset

Model Presets are opt-in (`options.presets`, default OFF, read once at registration) and independent of S4, Daily and Strict Assurance. [Core](src/core/model-preset/), [runtime](src/runtime/model-preset-plugin.ts). Details: [configuration](docs/configuration.md#model-preset-configuration), [model selection](docs/model-selection.md#model-presets), [Phase 0 spike](docs/spikes/2026-12-model-preset-context-hook.md).

- Eligibility: matching uses the model id only (case-sensitive, exact); the Host providerID is never a selection criterion. Exact (id and variant) beats Family (id, any variant); same-tier conflicts are rejected; a disabled preset never falls back. A matching id does not authenticate the model or provider. Workspace-scoped locations are excluded (Phase 1 permission `LIMITED_NO_WORKSPACE`).
- Marker: the first line is `[justice-model-preset id=<id> rev=<revision>]`. Changing a preset text requires a revision bump.
- Cap: marker line, newline and body total at most 1,500 characters, separate from the 8,192 S4 guidance characters.
- No authority effect: guidance only; no change to authority, permission, model or effort.
- Fail-open: configuration, matching or hook errors add no preset and never fail the session.
- Visibility: Model Manager shows preset state read-only; the observed model is labeled as last observed; the snapshot carries no preset text.
- Evidence: all built-in presets are `hypothesis`; quality and token effect is `NOT_MEASURED`.

## Model Manager

/justice-model requires a selected session; no home session creation or arbitrary path. Server validates identity and reads fixed files. Opening does not activate S4. Draft is transient, bounded and scoped to one layer. Structured JSONC range edits preserve unrelated bytes/comments; preview checks revision, parser, schema and resolver, and compiles only if native facts available. COMPILED and SKIPPED are distinct.

Tokens are bounded, short-lived and revision/session/order-bound, not human approval. Stale requests/disposed UI must not overwrite current results. Production store has no write port: hash comparison plus rename is not atomic compare-and-swap against external editors. Save returns NO_SAFE_CONDITIONAL_UPDATE. Native application not enabled.

Native catalog, Alias/Agent/Category/Request/Profile drafts, Global policy confirmation, Quick Setup for absent modern config, Preview and Manual Edit Guidance are supported. Global policy confirmation is not proof of human authority. billingRef is hidden; manual edits require user's actual value. Legacy only is read-only. Read-only screens are paginated; native selection menus retain search. Exact contracts: [store](src/runtime/s4-model-config/store.ts), [manager](src/runtime/s4-model-config/manager-rpc.ts), [TUI](src/runtime/s4-model-tui.ts), [registration](src/runtime/s4-plugin.ts).

## Historical evidence and governance

The complete earlier [README](https://github.com/yohi/justice/blob/846972d30fce9f2960056f64276f8e14285b1a3d/README.md) and [SPEC](https://github.com/yohi/justice/blob/846972d30fce9f2960056f64276f8e14285b1a3d/SPEC.md) remain accessible at the immutable pre-refactor commit, including the detailed earlier V1 contracts, decision identifiers, tables and measured limitations. They are historical records, not current onboarding. For historical detailed decisions not restated here, consult the fixed records and matching source/test contracts; this reorganization does not authorize behavior changes or cancel previously accepted requirements.

[Frozen requirements](REQUIREMENTS_2026-09-03.md), [designs](docs/superpowers/specs/), [plans](docs/superpowers/plans/), [reports](docs/reports/) and [release history](CHANGELOG.md) retain original identity and status. The 2026-08-04 V1 runtime evidence was bounded to execution paths; headless observation was not proven by loading. See [latency record](docs/reports/2026-07-31-v2-latency-measurement.json) and [runtime verification](docs/reports/2026-07-31-v2-runtime-verification.md). Later V2 mock and S4 pilot evidence does not establish general real-LLM compliance, provider-request correlation, quality/cost improvement or production authorization. Prior HOLD decisions remain historical decisions, not claims that implemented functionality is absent.

### 15.12 CODEOWNERS ratification ADR

English transcription of the ratified record, not a new decision. See [fixed original SPEC §15.12](https://github.com/yohi/justice/blob/846972d30fce9f2960056f64276f8e14285b1a3d/SPEC.md#1512-既知の未解決事項ガバナンス状況重要) for original wording and surrounding evidence limitations.

> **ADR: Justice V2 Charter Drift and Authorship Reduction**
>
> * **Status:** APPROVED
> * **Date:** 2026-06-26 (ratified 2026-08-02)
> * **Decided By:** @yohi (Repository Owner)
>
> **Context:** Phase 0 spikes and detailed design identified five charter departures:
>
> 1. Hook Bindings (D44): align observation with actual V1 SDK; message.part.updated and experimental.text.complete for assistant content, message.updated for role/lifecycle, session.error and tool.execute.
> 2. Storage Paths (§4.5): specify per-writer serialization at `events/<agentId>/<sessionId>/<writerId>.jsonl`.
> 3. Exit Code Degraded Verdict (D5): fallback exit-code logic is degraded observation, not a direct gate verdict.
> 4. Artifact Authorship Reduction (§8.3 / D54 / D63): omit authorship metadata from v2.0 event/state projection, retain authority, defer multi-agent handoff dynamics to v2.5.
> 5. Declared Evidence Limitation (INV-004 / §5.3 M4): declared claims are allowed for L0 advisory output, not authoritative Gate PASS or L1+ deny evidence; only observed/derived evidence is authoritative.
>
> **Decision:** Ratify updated hook matrix, per-writer event and archive layout (`.justice/events/<agentId>/<sessionId>/<writerId>.jsonl` and `.justice/archive/events/<agentId>/<sessionId>/<writerId>.<timestamp>.jsonl`), removal of authorship tracking from v2.0 envelope/projection and restriction of gate authority to observed/derived evidence.
>
> **Ratification (2026-08-02)**
>
> - Structural constraint: the sole collaborator/admin and CODEOWNER was @yohi; a self APPROVED review was structurally unachievable on GitHub.
> - Evidence: PR #116 APPROVED review decision came only from automated bot coderabbitai; the repository owner's submitted reviews were COMMENTED, verified 2026-07-06 using PR review metadata.
> - Re-definition of ratification evidence: a commit by the CODEOWNER documenting date, scope and basis replaces the structurally unattainable approval evidence. The 2026-08-02 commit ratified the five charter departures.
> - This redefines an attainable evidence mechanism, not deletion of requirements. All five departures remain ratification subjects.
> - Status change: PENDING HUMAN CODEOWNERS RATIFICATION to APPROVED.

## Documentation ownership

Follow the [shared documentation standard](https://github.com/yohi/.github/blob/926a5360f38a9daf9bcb59cfb60c5cf2a178428d/docs/documentation-architecture.md). README is onboarding, SPEC normative technical behavior, AGENTS agent instructions, docs human guidance. English is canonical and Japanese human-facing text is derived. Do not rewrite frozen evidence or approved designs/plans as a side effect of localization.
