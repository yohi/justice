# PR #447 Codecov Patch Coverage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Raise PR #447 patch coverage to the configured 84% target by covering newly added Model Manager paths.

**Architecture:** Add focused interaction tests to the existing Model Manager UX test suite. Use the existing harness and fixtures; do not change runtime code or coverage configuration.

**Tech Stack:** TypeScript, Bun, Vitest, existing Model Manager test harness.

**Spec:** `docs/superpowers/specs/2026-12-06-pr447-codecov-coverage-design.md`

## Global Constraints

- Do not change production behavior or Codecov thresholds.
- Preserve unrelated worktree changes.
- Add tests only for uncovered or partially covered PR-added Model Manager paths.

## Review Focus

- User cancellation must leave no pending draft edit.
- Optional host dialogs must report unavailable behavior instead of throwing.
- Existing scope restrictions must remain intact.
- Added tests must exercise PR-added paths, not merely increase unrelated overall coverage.
- Full test suite and lint must remain clean.

---

### Task 1: Cover remaining Model Manager patch paths

**Files:**
- Modify: `tests/unit/s4-model-tui-ux.test.ts`
- Reference: `src/runtime/s4-model-tui.ts`
- Reference: `tests/helpers/model-tui-harness.ts`

**Interfaces:**
- Consumes: `createTuiHarness`, existing fixtures, and the `open` helper already used by the test file.
- Produces: focused UX tests that cover uncovered/partially covered PR-added paths without changing production interfaces.

- [ ] **Step 1: Identify PR-added uncovered branches**

Compare the Codecov file list for PR #447 with `src/runtime/s4-model-tui.ts`; use the harness and current UX tests to select concrete missing interaction branches. Do not infer targets solely from whole-file Sonar coverage.

- [ ] **Step 2: Add focused coverage tests for selected interactions**

Add tests to `tests/unit/s4-model-tui-ux.test.ts` using existing fixture and scripted-dialog patterns. Assert the user-visible result and draft state for each selected branch; these are coverage additions, so the current implementation may already pass them.

- [ ] **Step 3: Run the focused suite**

Run: `bun run vitest run tests/unit/s4-model-tui-ux.test.ts`
Expected: all tests pass, including each new test.

- [ ] **Step 4: Verify lint, diff, and full suite**

Run: `bun run lint`
Run: `git diff --check`
Run: `bun run test`
Expected: lint has no errors, diff check is clean, and the full test suite passes.

- [ ] **Step 5: Commit and push only the test change**

Stage only `tests/unit/s4-model-tui-ux.test.ts` and the approved plan/spec documents; do not stage unrelated files. Push the PR branch, then inspect the new Codecov check and report its patch percentage.
