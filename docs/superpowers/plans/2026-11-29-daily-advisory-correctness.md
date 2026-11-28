# Daily Advisory Correctness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align Daily Advisory test detection and outcome handling with its contract, and implement report-time plan-scope lookup.

**Architecture:** Keep command classification and outcomes pure in core. Export touched-path computation from the report module, then let a dedicated command registration module select and read exactly one changed plan through an injected read-only port before building a report.

**Tech Stack:** TypeScript, Bun, Vitest, OpenCode V2 plugin API.

**Spec:** `docs/superpowers/specs/2026-11-29-daily-advisory-correctness-design.md`

## Global Constraints

- No shell chaining, piping, substitution, redirection, or quoting in accepted test commands.
- `status: "error"` is never treated as RED.
- Ambiguous/missing plan candidates or failed plan reads produce a null plan scope.
- Do not expose raw touched paths in public reports or formatted output.
- Preserve fail-open plugin setup and cleanup behavior.
- Final gate: `bun run test`, `bun run typecheck`, `bun run lint`, `bun run build`.

## Review Focus

- Direct runner names followed by extra arguments remain classified safely; package scripts and shell syntax are rejected.
- Hook-observed test outcomes remain UNKNOWN without verified execution proof, regardless of status or metadata exit code.
- Unavailable Git snapshots and zero/multiple matching plan paths do not trigger plan reads.
- A plan read failure or invalid path cannot produce an inferred scope.
- Existing V2 tool registration and Daily Assurance remain unaffected if Advisory registration fails.

---

### Task 1: Correct pure test classification and outcomes

**Files:**
- Modify: `src/core/daily-advisory/classify.ts`
- Test: `tests/core/daily-advisory/classify.test.ts`

**Interfaces:**
- `classifyTestCommand(commandText: unknown): boolean`
- `deriveOutcome(isTestCommand, status, exitCode, hasVerifiedExecutionProof?): TestOutcome`

- [ ] Add rejection tests for package scripts (`bun run test`, `npm test`, `npm run test`), and retain negative tests for shell chaining and command mentions.
- [ ] Run `bun test tests/core/daily-advisory/classify.test.ts`; confirm the new package-script rejection tests fail first.
- [ ] Keep package scripts out of the direct-runner allowlist. Require verified execution proof before mapping a completed test's integer exit code (0→GREEN, nonzero→RED); without proof, or for INVALID/ERROR status, non-test commands, and missing/noninteger exit codes, return UNKNOWN.
- [ ] Pin the hook observer contract: test candidates recorded from `execute.before`/`execute.after` have UNKNOWN outcomes because host hook metadata is not verified execution proof.
- [ ] Run `bun test tests/core/daily-advisory/classify.test.ts`; confirm all pass.

### Task 2: Expose safe touched-path computation

**Files:**
- Modify: `src/runtime/daily-advisory-report.ts`
- Test: `tests/runtime/daily-advisory-report.test.ts`

**Interfaces:**
- Export `computeTouchedPaths(baseline: GitSnapshot, now: GitSnapshot): readonly string[] | null`.
- Return null unless both snapshots are OK; otherwise return sorted changed/added/removed relative paths using the same logic as `buildAdvisoryReport`.
- Define/export `GitSnapshot` as either `{ state: "OK"; head: string; files: ReadonlyMap<string, string>; unsafeDropped: number }` or `{ state: "UNAVAILABLE"; reason?: "TOO_MANY_CHANGES" }`.
- Export `PLAN_PATH_REGEX` for the single-file `docs/superpowers/plans/*.md` path shape.
- Define `AdvisoryGitPort.snapshot(signal: AbortSignal): Promise<GitSnapshot>` and `readPlanFile(relPath: string, signal: AbortSignal): Promise<string | null>`; the reader must reject invalid paths, symlinks, non-files, oversized files, and I/O failures.

- [ ] Add tests for modified, added, and removed paths, stable sorting, and unavailable snapshots.
- [ ] Run `bun test tests/runtime/daily-advisory-report.test.ts`; confirm new tests fail first.
- [ ] Export the helper and reuse it from `buildAdvisoryReport` to avoid duplicate touched-path logic.
- [ ] Run `bun test tests/runtime/daily-advisory-report.test.ts`; confirm all pass and public report shape remains unchanged.

### Task 3: Register Advisory commands with report-time plan lookup

**Files:**
- Create: `src/runtime/daily-advisory-commands.ts`
- Modify: `src/opencode-v2-plugin.ts`
- Test: `tests/runtime/daily-advisory-commands.test.ts`
- Modify: `tests/integration/opencode-v2-daily-advisory.test.ts`

**Interfaces:**
- `AdvisoryCommandDefinition = { name: string; description: string; execute(input: { sessionID: string }): Promise<void> }`.
- `AdvisoryCommandDeps = { sessions: AdvisorySessions; git: AdvisoryGitPort; show(sessionID: string, text: string): Promise<void>; readPlan(relPath: string): Promise<string | null>; version: string; reviewSummary(sessionID: string): Promise<string>; strictState: "OFF" | "READY" | "UNAVAILABLE" }`.
- `AdvisoryCommandContext = { command: { list(): Promise<unknown>; transform(callback: (editor: { add(definition: AdvisoryCommandDefinition): void }) => void): Promise<{ dispose(): Promise<void> }> }; tool: { hook(name: "execute.before" | "execute.after", callback: (input: unknown) => void): Promise<{ dispose(): Promise<void> }> } }`.
- Use `AdvisoryGitPort.snapshot(signal)` and `readPlanFile(relPath, signal)` in the adapter. Task 2 defines `GitSnapshot`, `PLAN_PATH_REGEX`, and `AdvisoryGitPort.readPlanFile`.
- Handlers: `justice-on` captures a baseline then starts the session epoch; `justice-off` ends it; `justice-status` shows state and safe reason; `justice-report` reads the current snapshot and at most one matching changed plan before formatting the report; `justice-review` displays the existing review summary. Hook callbacks forward observations to the session store. Existing command names are not overwritten, and registration/disposal failures remain fail-open.
- `AdvisoryCommandContext` covers only the V2 command transform/list and tool hook APIs. The V2 plugin implements `deps.show` through `context.session.synthetic`; that session API is behind the injected display boundary, not part of the command context.

- [ ] Add command tests proving exactly one touched plan path is read, zero/multiple matching paths are not read, and a missing/invalid plan yields null scope.
- [ ] Add command tests for read failure, report generation, duplicate command names, hook observation, and disposal.
- [ ] Run `bun test tests/runtime/daily-advisory-commands.test.ts`; confirm new tests fail first.
- [ ] Implement the command registration module. Validate candidate paths with `PLAN_PATH_REGEX`; parse successful reads with `extractPlanScope`; pass the resulting scope to `buildAdvisoryReport`.
- [ ] Register Advisory commands independently in `createJusticeV2Plugin` with fail-open behavior, preserving existing tool registration and cleanup ordering.
- [ ] Run the command tests and V2 Daily Advisory integration test; confirm all pass.

### Task 4: Full verification and delivery

**Files:**
- No additional source files expected.

- [ ] Run `bun run test`.
- [ ] Run `bun run typecheck`.
- [ ] Run `bun run lint`.
- [ ] Run `bun run build`.
- [ ] Review the complete diff, commit the implementation, and push the current feature branch.
