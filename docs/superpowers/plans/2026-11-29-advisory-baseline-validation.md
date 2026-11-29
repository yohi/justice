# Advisory baseline validation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Correct advisory Git timeout classification and prevent invalid unavailable reasons from leaking into command output.

**Architecture:** Keep the current Git snapshot and command boundaries. Distinguish deadline expiry from signal aborts in snapshot checks, and validate untrusted unavailable reasons with the existing allowlist.

**Tech Stack:** TypeScript, Bun, Vitest, existing runtime tests.

**Spec:** `docs/superpowers/specs/2026-11-29-advisory-baseline-validation-design.md`

## Global Constraints

- Preserve current valid timeout and valid unavailable-reason behavior.
- Manual aborts without a `TimeoutError` reason must not be reported as `GIT_TIMEOUT`.
- Unknown unavailable reasons must display as `GIT_UNAVAILABLE`.

## Review Focus

- Manual abort during the final hash pass: must remain unclassified rather than become `GIT_TIMEOUT`.
- Manual abort between files: must not become `GIT_TIMEOUT` unless the internal deadline elapsed.
- Missing, non-string, or unknown unavailable reason in either baseline or current Git snapshot: must display only `GIT_UNAVAILABLE`.
- Malformed initial or confirmation snapshot reason: must be omitted from the stored baseline and never emitted verbatim.
- Valid allowlisted reason and timeout abort: existing output must remain unchanged.

---

### Task 1: Snapshot abort classification

**Files:**
- Modify: `src/runtime/daily-advisory-report.ts`
- Test: `tests/runtime/daily-advisory-report.test.ts`

**Interfaces:**
- Consumes: existing `interrupted()`, `interruptionReason()`, and `hashFile()` helpers.
- Produces: interrupted snapshot work returns before hash or Git-state comparisons can misclassify it as `SNAPSHOT_UNSTABLE`.

- [x] **Step 1: Write the failing regression test**

Test a manually aborted signal during `reader.read()` in the final hash pass; assert `snapshot()` returns `{ state: "UNAVAILABLE" }` without a reason. Retain the first-pass manual-abort and elapsed-deadline tests.

- [x] **Step 2: Run the focused test and confirm the manual-abort case fails**

Run `devcontainer exec --workspace-folder . bun run vitest run tests/runtime/daily-advisory-report.test.ts`; confirm the final-pass abort fails with `SNAPSHOT_UNSTABLE` before the fix.

- [x] **Step 3: Separate deadline expiry from abort classification**

Use `interrupted()` immediately after `await hashFile(...)` in both hash passes and after the `statusAfter`/`headAfter` reads, before returning `SNAPSHOT_UNSTABLE`. Use `interruptionReason()` so elapsed deadlines remain `GIT_TIMEOUT` while manual aborts without a timeout reason stay unclassified.

- [x] **Step 4: Run focused tests and confirm both cases pass**

Run `devcontainer exec --workspace-folder . bun run vitest run tests/runtime/daily-advisory-report.test.ts`; the final-pass manual abort must be unclassified and the elapsed-deadline test must remain `GIT_TIMEOUT`.

### Task 2: Validate unavailable reasons at command boundaries

**Files:**
- Modify: `src/runtime/daily-advisory-report.ts`
- Modify: `src/runtime/daily-advisory-session.ts`
- Test: `tests/runtime/daily-advisory-report.test.ts`
- Test: `tests/runtime/daily-advisory-session.test.ts`
- Test: `tests/runtime/daily-advisory-commands.test.ts`

**Interfaces:**
- Consumes: `isGitUnavailableReason()` from `daily-advisory-report.ts`.
- Produces: report reasons, stored invalidated baselines, and command output never expose a reason outside the allowlist.

- [x] **Step 1: Write failing malformed-reason tests**

Cover an unknown `nowGit.reason` in `buildAdvisoryReport()` and `/justice-report`, and unknown reasons passed to both `turnOn()` and `invalidateBaseline()`; assert the report uses `GIT_UNAVAILABLE` and the session stores unavailable baselines without invalid reasons. Retain existing malformed baseline and `/justice-status` coverage.

- [x] **Step 2: Run focused tests and confirm they fail**

Run `devcontainer exec --workspace-folder . bun run vitest run tests/runtime/daily-advisory-report.test.ts tests/runtime/daily-advisory-session.test.ts tests/runtime/daily-advisory-commands.test.ts`; confirm the new report and session cases fail before the fix.

- [x] **Step 3: Validate reasons before display**

Use `isGitUnavailableReason()` for unavailable reasons from both `baseline` and `nowGit` in `buildAdvisoryReport()`. Normalize invalid values to unavailable baselines without a reason in `turnOn()` and `invalidateBaseline()`. Preserve the existing safe fallbacks in `baselineFailureReason()` and `/justice-status`.

- [x] **Step 4: Run focused tests and confirm they pass**

Run the same focused command from Step 2; the report, session, and command tests must pass.

### Task 3: Full verification and delivery

**Files:**
- Verify all changed source, tests, and design/plan documents.

- [x] **Step 1: Run relevant runtime tests and project checks**

Run the focused tests, then run `devcontainer exec --workspace-folder . bun run test`, `devcontainer exec --workspace-folder . bun run typecheck`, `devcontainer exec --workspace-folder . bun run lint`, and `devcontainer exec --workspace-folder . bun run build`. Full tests pass (207 files, 3483 tests; 2 files and 7 tests skipped); lint exits 0 with existing warnings. Typecheck and build are blocked by the devcontainer's missing `@opencode/plugin` dependency.

- [x] **Step 2: Review the final diff**

Confirm only the approved behavior and its regression tests/documentation are included.

- [ ] **Step 3: Commit and push**

Commit the verified changes and push the current branch to its configured upstream.
