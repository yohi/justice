# Advisory baseline validation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Correct advisory Git timeout classification and prevent invalid unavailable reasons from leaking into command output.

**Architecture:** Keep the current Git snapshot and command boundaries. Distinguish deadline expiry from signal aborts in snapshot checks, and validate untrusted unavailable reasons with the existing allowlist.

**Tech Stack:** TypeScript, Node.js test runner, existing runtime tests.

**Spec:** `docs/superpowers/specs/2026-11-29-advisory-baseline-validation-design.md`

## Global Constraints

- Preserve current valid timeout and valid unavailable-reason behavior.
- Manual aborts without a `TimeoutError` reason must not be reported as `GIT_TIMEOUT`.
- Unknown unavailable reasons must display as `GIT_UNAVAILABLE`.

## Review Focus

- Manual abort during the final hash pass: must remain unclassified rather than become `GIT_TIMEOUT`.
- Manual abort between files: must not become `GIT_TIMEOUT` unless the internal deadline elapsed.
- Missing, non-string, or unknown unavailable reason in a baseline: must display `GIT_UNAVAILABLE`.
- Malformed confirmation snapshot reason passed to `invalidateBaseline`: must not be emitted verbatim.
- Valid allowlisted reason and timeout abort: existing output must remain unchanged.

---

### Task 1: Snapshot abort classification

**Files:**
- Modify: `src/runtime/daily-advisory-report.ts`
- Test: `tests/runtime/daily-advisory-report.test.ts` (or the existing test file covering `createAdvisoryGitPort`)

**Interfaces:**
- Consumes: existing `timeoutReason(signal)` helper and `SNAPSHOT_DEADLINE_MS`.
- Produces: snapshot deadline checks return `GIT_TIMEOUT` only for elapsed deadline or timeout-caused abort.

- [x] **Step 1: Write the failing regression test**

Test a manually aborted signal during `reader.read()` after `git status` completes; assert `snapshot()` returns `UNAVAILABLE` without reason, not `GIT_TIMEOUT`. Also pin an already-expired internal deadline as `GIT_TIMEOUT`.

- [x] **Step 2: Run the focused test and confirm the manual-abort case fails**

Run the repository's focused test command for the report runtime tests.

- [x] **Step 3: Separate deadline expiry from abort classification**

At all four `overDeadline()` call sites, preserve `GIT_TIMEOUT` for elapsed deadline, but use `timeoutReason(signal)` when only the signal is aborted.

- [x] **Step 4: Run focused tests and confirm both cases pass**

Run the same focused test command; both the regression and timeout cases must pass.

### Task 2: Validate unavailable reasons at command boundaries

**Files:**
- Modify: `src/runtime/daily-advisory-commands.ts`
- Test: `tests/runtime/daily-advisory-commands.test.ts`

**Interfaces:**
- Consumes: `isGitUnavailableReason()` from `daily-advisory-report.ts`.
- Produces: baseline failure and status text use `GIT_UNAVAILABLE` for invalid unavailable reasons.

- [x] **Step 1: Write failing malformed-reason tests**

Cover a baseline with a non-string/unknown `reason` in `/justice-status`, and a malformed confirmation snapshot flowing through `invalidateBaseline` and `/justice-on`; assert neither output contains the untrusted value and both use `GIT_UNAVAILABLE`.

- [x] **Step 2: Run focused tests and confirm they fail**

Run `tests/runtime/daily-advisory-commands.test.ts` with the repository's test runner.

- [x] **Step 3: Validate reasons before display**

Use `isGitUnavailableReason()` in `baselineFailureReason()` and `/justice-status`; retain the fallback for absent or invalid reasons.

- [x] **Step 4: Run focused tests and confirm they pass**

Run the same test file.

### Task 3: Full verification and delivery

**Files:**
- Verify all changed source, tests, and design/plan documents.

- [x] **Step 1: Run relevant runtime tests and project checks**

Run the focused report and command tests, then the repository's prescribed typecheck/lint/test checks for the touched scope.

- [x] **Step 2: Review the final diff**

Confirm only the approved behavior and its regression tests/documentation are included.

- [ ] **Step 3: Commit and push**

Commit the verified changes and push the current branch to its configured upstream.
