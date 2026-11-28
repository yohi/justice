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

- Runner names followed by extra arguments remain classified safely; shell syntax is rejected.
- An ERROR hook status with a nonzero exit remains UNKNOWN, while completed tests use their integer exit code.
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
- `deriveOutcome(isTestCommand, status, exitCode): TestOutcome`

- [ ] Add tests for `bun run test`, `npm test`, and `npm run test`, and retain negative tests for shell chaining and command mentions.
- [ ] Run `bun test tests/core/daily-advisory/classify.test.ts`; confirm the new positive tests fail first.
- [ ] Add the three command prefixes and remove the unused `executionVerified` gate. Return UNKNOWN for INVALID status, non-test commands, missing/noninteger exit codes, and ERROR status; otherwise map 0 to GREEN and nonzero to RED.
- [ ] Run `bun test tests/core/daily-advisory/classify.test.ts`; confirm all pass.

### Task 2: Expose safe touched-path computation

**Files:**
- Modify: `src/runtime/daily-advisory-report.ts`
- Test: `tests/runtime/daily-advisory-report.test.ts`

**Interfaces:**
- Export `computeTouchedPaths(baseline: GitSnapshot, now: GitSnapshot): readonly string[] | null`.
- Return null unless both snapshots are OK; otherwise return sorted changed/added/removed relative paths using the same logic as `buildAdvisoryReport`.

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
- Add `readPlan(relPath: string): Promise<string | null>` to `AdvisoryCommandDeps`.
- Use `AdvisoryGitPort.snapshot(signal)` and `readPlanFile(relPath, signal)` in the adapter. Keep the injected reader seam narrow and permit host-free unit tests.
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
