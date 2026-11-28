# Justice v6 Daily Advisory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per-session opt-in Daily Advisory for OpenCode V2 with `/justice-status|on|off|review|report`, observation separated from on-demand diagnosis, Strict Assurance untouched.

**Architecture:** New lightweight path (approach A): pure classification in `src/core/daily-advisory/`, in-memory per-session epoch state, report builder, Git snapshot port, and `command.transform` registration wired in `src/opencode-v2-plugin.ts` independently of the Daily Assurance runtime.

**Tech Stack:** TypeScript, Bun, Vitest, `@opencode/plugin` 2.3.2 (Promise API).

**Spec:** `docs/superpowers/specs/2026-11-29-justice-v6-daily-advisory-design.md`

## Global Constraints

- Default OFF; absent session = OFF. In-memory only; no persistence.
- `runDailyAdvisory`, `verifyDailyBinding`, `createProductionDailyPorts`, `registerDailyAssurance` and any Strict code are NOT modified. No fallback/promotion Advisory→Strict.
- `src/core/**` imports no `@opencode/*` / `@opencode-ai/*`. Hook/adapter boundaries fail open (never throw to the Host). Public state `readonly`.
- `OpenCodeAdapter.getTools()` still exposes only `justice_review`; no new tools.
- Every report carries `formalVerdict=UNKNOWN`, `ownerAuthorityStatus=NOT_PROVEN`, `coverageCompleteness=NOT_ESTABLISHED`, `trustLevel=OBSERVED`, `advisoryOnly=true`.
- No absolute host paths, secrets, or raw evidence in any output. Paths validated with `normalizeSafeRelativePath`.
- Existing same-name command is never overwritten. `execute` invocation is never treated as Owner/human authority.
- No git commit/push steps: git operations only on the user's explicit instruction, never on `master`.
- Run commands inside `.devcontainer/` with Bun; final gate: `bun run test`, `bun run typecheck`, `bun run lint`, `bun run build` all pass fresh.

## Review Focus

- Changes dirty before `/justice-on` appear in the report → must be reported as pre-ON, never as task changes.
- `/justice-off` then tool calls then `/justice-on` → old and OFF-period observations absent.
- Two sessions ON on one worktree, or a non-ON session writing during the epoch → attribution `UNKNOWN`.
- An exit code observed only in hook metadata, including for a test command, is unverified and remains UNKNOWN; a package script such as `bun run test` is not classified as a direct test runner.
- Buffer beyond cap → `TRUNCATED`, never complete.
- No scope observed → never `WITHIN_SCOPE`.
- Malformed hook input (missing ids, non-string tool) → ignored, no throw.

---

### Task 1: Spike (no production code)

**Files:** Create `docs/superpowers/specs/2026-11-29-daily-advisory-spike-findings.md` (findings only; temporary probe code is deleted).

Each item is independent; one failure does not stop the others unless its stop condition applies.

- [ ] **Step 1: Output path.** Inspect `@opencode/plugin` 2.3.2 types (`promise/session.d.ts`: `synthetic`, `prompt`, `command`; `CommandInvocation.delivery`) and, if a pinned 2.3.2 source/host is available, its behavior. Decide one safe display route that does not trigger an LLM turn or new task. Record the route as `showToSession(sessionID, text)`. No route and no alternative: STOP and report to the Owner.
- [ ] **Step 2: S1-d.** Read `runS1dDiagnostic` / `s1d-read-only-input.ts` / S1-a loader inputs. Record whether it runs without Owner Package inputs and without any Strict change. Not usable (expected): record "DEGRADE: S1-c + test-command candidate observation; hook outcomes UNKNOWN without verified execution proof" and continue.
- [ ] **Step 3: tool.hook.** From `ToolHooks` types and `observeHook` in `src/runtime/daily-superpowers.ts`, record the fields available for shell and write/edit tools (`tool` name strings, `input` shape for command text and target path, `status`, any exit-code field in `result`). If test-command text or write target path is unavailable and no safe existing route exists: STOP and report. If only the exit-code/write-target is missing, record the degradation (outcome `UNKNOWN` / scope `NOT_OBSERVED`) and continue.
- [ ] **Step 4:** Write the three decisions (route name, S1-d verdict, hook field map with tool-name strings) into the findings file. Later tasks use the field map verbatim.

### Task 2: Pure classification

**Files:**
- Create: `src/core/daily-advisory/classify.ts`
- Test: `tests/core/daily-advisory/classify.test.ts`

**Interfaces:**
- Produces:
  - `type TestOutcome = "RED" | "GREEN" | "UNKNOWN"`
  - `classifyTestCommand(commandText: unknown): boolean` — true only for a conservative allowlist of directly identifiable test runners (`bun test`, `vitest`, `pytest`, `cargo test`, `go test`); package scripts such as `bun run test`, `npm test`, and `npm run test`, chained/piped commands, mentions, and non-strings are rejected.
  - `deriveOutcome(isTestCommand: boolean, status: "COMPLETED" | "ERROR" | "INVALID", exitCode: number | null, hasVerifiedExecutionProof?: boolean): TestOutcome` — `UNKNOWN` unless the command is a test, status is `COMPLETED`, the exit code is an integer, and execution proof is verified; then `0`→`GREEN`, non-zero→`RED`. `ERROR`, `INVALID`, and unverified execution always yield `UNKNOWN`.
  - `extractPlanScope(planText: unknown): readonly string[] | null` — relative paths from `Create:`/`Modify:`/`Test:` lines (backticked, `:line` suffix stripped), each through `normalizeSafeRelativePath`; `null` when none or any invalid.

- [ ] **Step 1: Write failing tests** — direct runner `classifyTestCommand("bun test")===true`; package scripts such as `("bun run test")===false`; `("echo bun run test")===false`; `("bun run test && rm -rf x")===false`; `(42)===false`; `deriveOutcome(true,"COMPLETED",0)==="UNKNOWN"` without proof and `"GREEN"` with verified proof; nonzero exit maps to `"RED"` only with verified proof; ERROR/INVALID, non-test, and missing exit code remain `"UNKNOWN"`; `extractPlanScope` with a Files block returns paths, `"../x"` and empty scope return `null`.
- [ ] **Step 2: Run** `bun run test tests/core/daily-advisory/classify.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the three functions exactly as signed above (pure; reuse `normalizeSafeRelativePath` from its existing module).
- [ ] **Step 4: Run** the same test — Expected: PASS.

### Task 3: Session state (epochs, isolation, buffer)

**Files:**
- Create: `src/runtime/daily-advisory-session.ts`
- Test: `tests/runtime/daily-advisory-session.test.ts`

**Interfaces:**
- Consumes: `classify.ts` from Task 2; hook field map from Task 1.
- Produces:
  - `const ADVISORY_BUFFER_CAP = 512`
  - `type AdvisoryEvent = Readonly<{ callId: string; tool: string; kind: "TEST" | "WRITE" | "OTHER"; outcome: TestOutcome | null; writePath: string | null }>`
  - `type EpochSnapshot = Readonly<{ sessionId: string; epoch: number; events: ReadonlyArray<AdvisoryEvent>; truncated: boolean; planScope: ReadonlyArray<string> | null; foreignActivity: boolean; otherOnSessions: boolean; baseline: unknown }>`
  - `interface AdvisorySessions { isOn(sessionId: string): boolean; turnOn(sessionId: string, baseline: unknown): void; turnOff(sessionId: string): void; observe(input: unknown, phase: "BEFORE" | "AFTER"): void; snapshot(sessionId: string): EpochSnapshot | null; }`
  - `createAdvisorySessions(): AdvisorySessions`

Behavior: `observe` records into an ON session's epoch only (keyed by the hook's `sessionID`), using Task 1's field map; events from non-ON sessions set `foreignActivity=true` on every ON epoch only when their kind is `WRITE`, content never stored. When more than one session is ON, every ON epoch has `otherOnSessions=true`. `turnOff` deletes the state; `turnOn` after OFF starts `epoch+1` with an empty buffer. Overflow keeps the first `ADVISORY_BUFFER_CAP` events and sets `truncated=true`. Malformed input is ignored; `observe` never throws.

- [ ] **Step 1: Write failing tests** — default `isOn===false`; ON/OFF; two sessions isolated (`snapshot("a")` never contains `b` events); OFF-period events absent after re-ON and `epoch` incremented; `ADVISORY_BUFFER_CAP+1` events → `events.length===ADVISORY_BUFFER_CAP` and `truncated===true`; non-ON session write sets `foreignActivity`; two ON sessions set `otherOnSessions`; `observe(undefined)` and `observe({tool: 1})` do not throw and record nothing; a plan write sets `planScope` via `extractPlanScope`.
- [ ] **Step 2: Run** `bun run test tests/runtime/daily-advisory-session.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `createAdvisorySessions` with a private `Map`, returning frozen snapshots.
- [ ] **Step 4: Run** — Expected: PASS.

### Task 4: Git snapshot + report builder

**Files:**
- Create: `src/runtime/daily-advisory-report.ts`
- Test: `tests/runtime/daily-advisory-report.test.ts`

**Interfaces:**
- Consumes: `EpochSnapshot` (Task 3); `inspectChangeSet` from `src/core/s1c/path-rules.ts` for path safety.
- Produces:
  - `type GitSnapshot = Readonly<{ state: "OK"; head: string; files: ReadonlyMap<string, string>; unsafeDropped: number }> | Readonly<{ state: "UNAVAILABLE" }>` (relative path → content hash of dirty/untracked files; `unsafeDropped` counts paths excluded because they could not be safely represented)
  - `interface AdvisoryGitPort { snapshot(signal: AbortSignal): Promise<GitSnapshot>; readPlanFile(relPath: string, signal: AbortSignal): Promise<string | null> }` — plan reads are read-only and return `null` for invalid paths, non-regular files, oversized files, or I/O failures.
  - `createAdvisoryGitPort(directory: string): AdvisoryGitPort` — read-only `git` via `execFile`, fixed args, bounded output; any snapshot failure → `UNAVAILABLE`; plan reads are constrained to safe plan paths.
  - `computeTouchedPaths(baseline: GitSnapshot, nowGit: GitSnapshot): ReadonlyArray<string> | null` — exported helper returning changed paths only when both snapshots are available.
  - `type AdvisoryReport = Readonly<{ schemaVersion: "justice-daily-advisory-report-v1"; state: "NOT_OBSERVED" | "LIMITED"; advisoryOnly: true; trustLevel: "OBSERVED"; formalVerdict: "UNKNOWN"; ownerAuthorityStatus: "NOT_PROVEN"; coverageCompleteness: "NOT_ESTABLISHED"; taskBoundary: "UNKNOWN"; redGreen: { red: number; green: number; state: "OBSERVED" | "NOT_OBSERVED" | "UNKNOWN" }; scope: "WITHIN_SCOPE" | "OUTSIDE_SCOPE" | "UNKNOWN"; changeSet: { attribution: "ATTRIBUTED" | "UNKNOWN"; touchedCount: number; preOnDirtyCount: number }; reasons: ReadonlyArray<string> }>`
  - `buildAdvisoryReport(snapshot: EpochSnapshot | null, nowGit: GitSnapshot, planScope: ReadonlyArray<string> | null): AdvisoryReport` (pure) and `formatAdvisoryReport(report: AdvisoryReport): string`.

Rules: `null` snapshot → `NOT_OBSERVED`, reason `NOT_ENABLED_OR_NO_EPOCH`. Touched = paths in `nowGit.files` whose hash differs from `snapshot.baseline` file map (a `GitSnapshot`) or absent there; paths already dirty at baseline with the same hash count only in `preOnDirtyCount`. `attribution` is `UNKNOWN` when `foreignActivity`, `otherOnSessions`, either git snapshot is `UNAVAILABLE`, or `head` differs. `scope` is `UNKNOWN` unless `planScope!==null` **and** attribution is `ATTRIBUTED`; then `OUTSIDE_SCOPE` if any touched path is not in `planScope`, else `WITHIN_SCOPE`. `redGreen.state`: `UNKNOWN` if any TEST event has outcome `UNKNOWN`; `NOT_OBSERVED` if no TEST events; otherwise `OBSERVED`. `truncated` adds reason `BUFFER_TRUNCATED` and forces `state=LIMITED`. Output never contains command text, raw paths outside `planScope`/touched counts, or absolute paths.

- [ ] **Step 1: Write failing tests** — null snapshot; pre-ON dirty file excluded from `touchedCount`; foreign activity → `UNKNOWN` attribution and `scope==="UNKNOWN"`; no `planScope` → never `WITHIN_SCOPE`; `planScope` + out-of-plan touched file → `OUTSIDE_SCOPE`; truncated → `LIMITED` + `BUFFER_TRUNCATED`; no TEST events → `redGreen.state==="NOT_OBSERVED"`; fixed boundary fields present; `formatAdvisoryReport` output contains `formalVerdict=UNKNOWN` and no `/home/`; calling `buildAdvisoryReport` twice with equal input returns deep-equal results and mutates nothing.
- [ ] **Step 2: Run** `bun run test tests/runtime/daily-advisory-report.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `buildAdvisoryReport` and `formatAdvisoryReport` (pure), and `createAdvisoryGitPort`.
- [ ] **Step 4: Run** — Expected: PASS.

### Task 5: Commands and V2 wiring

**Files:**
- Create: `src/runtime/daily-advisory-commands.ts`
- Modify: `src/opencode-v2-plugin.ts` (setup: register after the `justice_review` tool, in its own try/catch, independent of the Daily Assurance runtime; dispose in the returned cleanup)
- Test: `tests/runtime/daily-advisory-commands.test.ts`, extend `tests/integration/opencode-v2-daily-advisory.test.ts` only for non-regression

**Interfaces:**
- Consumes: `AdvisorySessions`, `buildAdvisoryReport`, `formatAdvisoryReport`, `AdvisoryGitPort`; display route `showToSession(sessionID, text)` from Task 1; `executeJusticeReviewTool` summary for `/justice-review` (read-only call).
- Produces:
  - `type AdvisoryCommandDeps = Readonly<{ sessions: AdvisorySessions; git: AdvisoryGitPort; readPlan: (relPath: string) => Promise<string | null>; show: (sessionId: string, text: string) => Promise<void>; version: string; reviewSummary: (sessionId: string) => Promise<string>; strictState: "OFF" | "READY" | "UNAVAILABLE" }>` — the V2 adapter binds `readPlan` to `git.readPlanFile(relPath, new AbortController().signal)`.
  - `registerAdvisoryCommands(context: AdvisoryCommandContext, deps: AdvisoryCommandDeps): Promise<{ dispose: () => Promise<void> }>` with a narrow structural `AdvisoryCommandContext` (`command.transform`, `command.list`, `tool.hook`). Session display is implemented behind `deps.show`; the V2 plugin wires it to `context.session.synthetic`. Skip any name already present in `command.list()`.

Behavior: `/justice-on` takes a Git baseline via `deps.git.snapshot` then `sessions.turnOn`; if baseline is `UNAVAILABLE`, still turns on but report attribution will be `UNKNOWN`. `/justice-off` calls `turnOff`. `/justice-status` prints `OFF` with reason `NOT_ENABLED_OR_NO_EPOCH`, `READY` for an ON session with an available baseline, or `UNAVAILABLE` with a safe reason code (`GIT_UNAVAILABLE` or `BASELINE_UNAVAILABLE`); it also prints version, available features, Strict state separately, and "Advisory only; not Strict Assurance". `/justice-report` only reads: `snapshot` + `git.snapshot` → get touched paths with `computeTouchedPaths`; only when exactly one touched path matches `docs/superpowers/plans/*.md`, read it with `deps.readPlan` and pass it to `extractPlanScope`; otherwise use `null`. A rejected or unsuccessful plan read also yields `null` scope and does not suppress the report. Then format and show the report; repeated runs start nothing. `/justice-review` shows `reviewSummary`. Hooks `execute.before/after` call `sessions.observe`. Other handler errors are caught and shown as a fixed `UNAVAILABLE` text; nothing throws to the Host.

- [ ] **Step 1: Write failing tests** (fake `context`, fake `show`) — five commands registered; a pre-existing `justice-on` is not overwritten and others still register; `/justice-on` then `/justice-report` shows `trustLevel=OBSERVED`; report before ON shows `NOT_OBSERVED`; `/justice-report` twice leaves `sessions.snapshot` unchanged; `/justice-off` → later hook events not recorded; `/justice-status` output has no secret/absolute path and distinguishes Strict state; a throwing git port yields `UNAVAILABLE` text without throwing; `execute` of a command from session B never changes session A.
- [ ] **Step 2: Run** `bun run test tests/runtime/daily-advisory-commands.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `registerAdvisoryCommands`; wire into `createJusticeV2Plugin.setup` (fail-open; cleanup disposes advisory registration before `registration.dispose()`).
- [ ] **Step 4: Run** the new test file and the integration test — Expected: PASS.

### Task 6: Regression, README, final gate

**Files:**
- Modify: `README.md` (V2 plugin add, the five commands, opt-in/out, difference from Strict, limits, simple verification steps; state that real-LLM pilot and real-host install are not verified)
- Test: `tests/runtime/command-registration.test.ts`, `tests/runtime/opencode-adapter-v2.test.ts`, `tests/integration/opencode-v2-daily-advisory.test.ts` run unmodified

- [ ] **Step 1:** Add a test asserting `OpenCodeAdapter.getTools()` still exposes only `justice_review`, and that `JUSTICE_COMMAND_DEFINITIONS` (V1) is unchanged.
- [ ] **Step 2:** Update `README.md` per the file list above, in the project's existing README style (markdownlint-clean).
- [ ] **Step 3:** Run fresh: `bun run test`, `bun run typecheck`, `bun run lint`, `bun run build`. Expected: all pass with zero errors. Report exactly what ran; list unverified items (real Host 2.3.2 behavior, real-LLM small-task pilot, S1-d reuse verdict) without claiming them verified.

---

## Spike Rulings (override earlier task text where they differ)

Source: `docs/superpowers/specs/2026-11-29-daily-advisory-spike-findings.md`. Decisions: `OUTPUT_ROUTE=context.session.synthetic({sessionID,text,description,metadata,delivery:"queue",resume:false})` (real-host behavior UNVERIFIED), `S1D=DEGRADE`, `HOOK=DEGRADED`.

- **Hook fields:** shell tool name is `"shell"`, `input` is `{command, workdir, timeout, background}`; `execute.after` has `status: "completed"|"error"`; no typed exit code. Write/edit tool names are not verifiable, so the hook never classifies `WRITE` (Task 3 `kind` is `"TEST" | "OTHER"` only).
- **Outcome:** `Tool.Result` metadata is untyped and provides no verified execution proof. Hook observations therefore record test candidates with `outcome="UNKNOWN"` regardless of `status`, `result.metadata.exitCode`, or `result.metadata.exit`; do not extract host metadata exit codes in the session observer. `deriveOutcome` may produce GREEN/RED only for callers that independently supply verified execution proof. `status:"error"` is never treated as RED. Report: test command observed through the hook stays `redGreen.state="UNKNOWN"`.
- **Foreign activity:** because writes cannot be classified, `foreignActivity=true` on every ON epoch when ANY hook event arrives from a non-ON session during the epoch.
- **Plan scope:** not taken from the hook. Task 3 drops `planScope` from `EpochSnapshot`. Task 4 `buildAdvisoryReport(snapshot, nowGit, planScope: ReadonlyArray<string> | null)`. Task 5 computes `planScope` at report time: if exactly one touched path matches `docs/superpowers/plans/*.md`, read it read-only from the worktree through an injected `readPlan(relPath: string): Promise<string | null>` and pass it to `extractPlanScope`; otherwise `null`.
- **Output:** `deps.show` is implemented with `context.session.synthetic`; the text enters the transcript (the model sees it on its next turn) — documented in README as a limitation. `AdvisoryPluginContext` additionally needs `session.synthetic`.
- **S1-d:** not used; no S1-d import anywhere in the new modules.
