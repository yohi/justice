# PR #447 Codecov Patch Coverage Review Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep PR #447 above its configured 84% patch-coverage target and ensure any coverage follow-up addresses reachable changed behavior.

**Architecture:** Inspect the latest PR-specific Codecov comparison first, then use the existing Model Manager UX tests as evidence for review-sensitive paths. Add tests only for reachable uncovered changed branches; do not change production interfaces or coverage configuration to force metric gains.

**Tech Stack:** TypeScript, Bun, Vitest, existing Model Manager test harness.

**Spec:** `docs/superpowers/specs/2026-12-06-pr447-codecov-coverage-design.md`

## Global Constraints

- Do not change production behavior or Codecov thresholds.
- Preserve unrelated worktree changes.
- Use the latest PR-specific Codecov report rather than a stale percentage or whole-file coverage.
- Add tests only for reachable uncovered or partially covered PR-added paths.
- Preserve the existing Model Manager API and the 84% threshold.

## Current Codecov Evidence

At PR head `5a809db38282ef32a4061e7434e78486410f13ea`, Codecov reports patch coverage of **86.81%** (520 hits, 1 miss, 78 partials); the `codecov/patch` check passed. The `src/runtime/s4-model-tui.ts` comparison has 575 changed executable lines: 501 hits, 73 partials, and one miss at line 151 (`savedHas`'s `activeProfile` case).

That missed branch is unreachable through the production call path: `savedHas` is called by `addEdit` only when `isRemoveEdit(edit)` is true, and `activeProfile` is not a remove edit. Do not expose the private helper or change runtime behavior solely for coverage.

## Review Focus

- User cancellation must leave no pending draft edit.
- Optional host dialogs must report unavailable behavior instead of throwing.
- Existing scope restrictions must remain intact.
- Added tests must exercise PR-added paths, not merely increase unrelated overall coverage.
- Full test suite and lint must remain clean.

---

### Task 1: Reconfirm reachable coverage targets

**Files:**
- Reference: Codecov's PR-specific compare report for the current head
- Reference: `tests/unit/s4-model-tui-ux.test.ts`
- Reference: `src/runtime/s4-model-tui.ts`

**Interfaces:**
- Consumes: `createTuiHarness`, existing fixtures, and the `open` helper already used by the test file.
- Produces: a current evidence-based disposition for changed coverage paths; no forced tests for unreachable branches.

- [ ] **Step 1: Refresh the PR-specific coverage report**

Record the PR head, patch percentage and hit/miss/partial counts. Inspect line-level compare data for `src/runtime/s4-model-tui.ts`; do not infer targets from an old comment or whole-file coverage.

- [ ] **Step 2: Check reachability and existing UX tests**

The pre-remediation comparison for head `5a809db` reported 86.81% patch coverage and one miss at `savedHas`'s `activeProfile` case. The post-remediation comparison for head `7eee93ed` passed `codecov/patch` at 86.82043%, above the 84% target; consult that head's Codecov line-level comparison for current misses. The `activeProfile` case is excluded from `addEdit`'s remove-only `savedHas` call. Preserve the existing UX tests:

- `makes no draft when the user declines the confirmation` — enters `budget-2`, answers `false`, scripts Policy model-add through Preview, and verifies only the read RPC ran and Preview is disabled.
- `Quick Setup: declining the final confirmation adds nothing and the Draft stays as it was` — scripts the shared `QUICK` setup followed by Policy selection, answers `true` then `false`, and verifies no Policy edit was added.
- `explains that Policy editing needs confirm and prompt dialogs` — uses `noConfirm: true`, scripts `policy → close`, and verifies unavailable-capability guidance.
- `does not edit Policy for the Project target and says why` — scripts `scope → project → policy → close` and verifies the Global-only explanation.

Do not export/change production APIs or add duplicate tests to force the unreachable line. If the current comparison is already above 84%, no coverage-only test is needed.

- [ ] **Step 3: Run the focused UX suite**

Run: `devcontainer exec --workspace-folder <repo-root> bun run vitest run tests/unit/s4-model-tui-ux.test.ts`

- [ ] **Step 4: Verify required checks**

Run through `devcontainer exec`: `bun run test`, `bun run typecheck`, `bun run lint`, and `bun run build`. Also run `git diff --check`.

### Task 2: Verify PR-specific coverage before push

- [ ] **Step 1: Inspect the current PR head**, `codecov/patch` result, and patch percentage; require a passing check and at least 84%.
- [ ] **Step 2: If the threshold is missed, inspect the newest line-level comparison** and add tests only for reachable changed behavior. If the remaining miss is unreachable, document it and request a product decision; do not lower the threshold, expose internals, or retry blindly.
- [ ] **Step 3: Commit only the approved review-remediation files**, preserve unrelated untracked files, push to the existing PR branch, and inspect the resulting Codecov status.
