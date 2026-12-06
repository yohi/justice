# PR #447 Codecov Patch Coverage Review Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep PR #447 above its configured 84% patch-coverage target and ensure any coverage follow-up addresses reachable changed behavior.

**Architecture:** Inspect the latest PR-specific Codecov comparison first, then use the existing Model Manager UX tests as evidence for review-sensitive paths. Add tests only for reachable uncovered changed branches; do not change production interfaces or coverage configuration to force metric gains.

**Tech Stack:** TypeScript, Bun, Vitest, existing Model Manager test harness.

**Spec:** `docs/superpowers/specs/2026-12-06-pr447-codecov-coverage-design.md`

## Global Constraints

- Do not change production behavior solely to force coverage or alter Codecov thresholds. A correctness fix for an independently approved review finding is in scope only with a regression test.
- Preserve unrelated worktree changes.
- Use the latest PR-specific Codecov report rather than a stale percentage or whole-file coverage.
- Add tests only for reachable uncovered or partially covered PR-added paths.
- Preserve the existing Model Manager API and the 84% threshold.

## Current Codecov Evidence

**Pre-remediation baseline:** Immediately before this remediation was pushed, PR #447 was at head `182e3b296b225e49be3aab37e2f255d2cf674cb4`; GitHub reported `codecov/patch` passed: **86.82% of diff hit (target 84.00%)**. Use the [PR-specific Codecov comparison](https://app.codecov.io/gh/yohi/justice/pull/447) for the latest line-level data. The GitHub check summary does not include aggregate hit/miss/partial counts; record those from the Codecov comparison for the exact head being reviewed, and do not infer them from a prior comment.

**Historical, pre-remediation evidence only:** At head `5a809db38282ef32a4061e7434e78486410f13ea`, Codecov reported 86.81% (520 hits, 1 miss, 78 partials). Its `src/runtime/s4-model-tui.ts` comparison had 575 changed executable lines: 501 hits, 73 partials, and one miss at line 151 (`savedHas`'s `activeProfile` case). These counts must not be presented as the current baseline.

The current source still reaches `savedHas` from `addEdit` only for `isRemoveEdit(edit)`, and `activeProfile` is not a remove edit. Confirm the current Codecov line-level entry before acting on it; do not expose the private helper or change runtime behavior solely for coverage.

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
- Reference: `tests/unit/s4-model-config-store.test.ts`
- Reference: `src/runtime/s4-model-tui.ts`

**Interfaces:**
- Consumes: `createTuiHarness`, existing fixtures, and the `open` helper already used by the test file.
- Produces: a current evidence-based disposition for changed coverage paths; no forced tests for unreachable branches.

- [ ] **Step 1: Refresh the PR-specific coverage report**

From the repository root, record the local and remote PR heads and the check result:

```sh
git rev-parse HEAD
gh pr view 447 --repo yohi/justice --json headRefOid,headRefName,updatedAt
gh pr checks 447 --repo yohi/justice
```

Open the [Codecov PR comparison](https://app.codecov.io/gh/yohi/justice/pull/447), confirm it is showing the same PR head, and record its patch percentage, hit/miss/partial counts, and changed-line disposition for `src/runtime/s4-model-tui.ts`. The expected gate is a passing `codecov/patch` check and at least 84.00%. If the GitHub check summary omits the detailed counts, obtain them from this Codecov page; do not reuse historical counts.

- [ ] **Step 2: Check reachability and existing UX tests**

The comparison for `5a809db`, post-remediation code head `7eee93ed`, and pre-remediation PR tip `182e3b296b225e49be3aab37e2f255d2cf674cb4` are historical snapshots. Use Step 1 to inspect the latest PR head's Codecov comparison for current line-level status. The source call path still excludes `activeProfile` from `addEdit`'s remove-only `savedHas` call. Preserve the existing UX tests:

- `makes no draft when the user declines the confirmation` — enters `budget-2`, answers `false`, scripts Policy model-add through Preview, and verifies only the read RPC ran and Preview is disabled.
- `Quick Setup: declining the final confirmation adds nothing and the Draft stays as it was` — scripts the shared `QUICK` setup followed by Policy selection, answers `true` then `false`, and verifies no Policy edit was added.
- `explains that Policy editing needs confirm and prompt dialogs` — uses `noConfirm: true`, scripts `policy → close`, and verifies unavailable-capability guidance.
- `does not edit Policy for the Project target and says why` — scripts `scope → project → policy → close` and verifies the Global-only explanation.

Do not export/change production APIs or add duplicate tests to force the unreachable line. If the current comparison is already above 84%, no coverage-only test is needed.

- [ ] **Step 3: Run the focused UX suite**

Resolve the repository root instead of leaving a placeholder, then run both focused suites:

```sh
REPO_ROOT="$(git rev-parse --show-toplevel)"
devcontainer exec --workspace-folder "$REPO_ROOT" bun run vitest run tests/unit/s4-model-tui-ux.test.ts
devcontainer exec --workspace-folder "$REPO_ROOT" bun run vitest run tests/unit/s4-model-config-store.test.ts
```

Expected: exit code 0 and zero failed tests.

- [ ] **Step 4: Verify required checks**

```sh
REPO_ROOT="$(git rev-parse --show-toplevel)"
devcontainer exec --workspace-folder "$REPO_ROOT" bun run test
devcontainer exec --workspace-folder "$REPO_ROOT" bun run typecheck
devcontainer exec --workspace-folder "$REPO_ROOT" bun run lint
devcontainer exec --workspace-folder "$REPO_ROOT" bun run build
git diff --check
```

Expected: each command exits 0; tests have zero failures, lint has zero errors, and `git diff --check` prints no problems.

### Task 2: Reject non-JSON draft payloads

**Files:**
- Modify: `src/runtime/s4-model-config/store.ts` — `isJsonValue` and `parseDraft`
- Test: `tests/unit/s4-model-config-store.test.ts` — `describe("parseDraft")`
- Reference: `docs/superpowers/specs/2026-12-06-pr447-codecov-coverage-design.md` — Draft parsing acceptance criteria

**Interfaces:**
- Consumes: `parseDraft(value: unknown): ModelConfigDraft | null` and the existing strict `draftSchema`.
- Produces: rejection (`null`) for non-JSON put/request definitions without mutating input or config state; preserves valid JSON and existing payload byte limits.

- [ ] **Step 1: Add rejection cases** for non-finite numbers, undefined object values, undefined array values, sparse arrays, BigInt, cyclic objects, accessors, symbol-keyed properties, and non-plain objects. Keep existing function/symbol/missing-definition cases and valid JSON acceptance cases.
- [ ] **Step 2: Run the focused test and confirm the new lossy/non-JSON cases fail** while existing cases pass:

```sh
bun run vitest run tests/unit/s4-model-config-store.test.ts
```

- [ ] **Step 3: Implement recursive JSON-value validation in `isJsonValue`** and call it for put definitions in `parseDraft` before measuring serialized bytes. Keep parsing failure as `null`; do not alter the store's direct typed `preview` behavior.
- [ ] **Step 4: Run `tests/unit/s4-model-config-store.test.ts` and confirm all acceptance cases pass.**

```sh
bun run vitest run tests/unit/s4-model-config-store.test.ts
```

### Task 3: Verify PR-specific coverage before push

- [ ] **Step 1: Check the already-pushed PR baseline**

Run `gh pr view 447 --repo yohi/justice --json headRefOid,headRefName,updatedAt` and `gh pr checks 447 --repo yohi/justice`, then open the Codecov URL above. Record the baseline SHA, status, and percentage. This is informational only, does not verify any new local test or commit, and may be below 84.00% while remediation is in progress.

- [ ] **Step 2: Add coverage tests only when justified**

If the latest current-head comparison is below 84%, inspect its changed lines and add tests only for reachable changed behavior. For coverage-only tests of already-correct production behavior, verify the reachable branch is uncovered and add a focused test that passes against unchanged production code; do not alter production code. For an independently approved defect fix, add a regression test, confirm it fails before the fix, make the smallest correction, then rerun to green. Any production file changed for a defect fix must be explicitly included in the allowlist at Step 3. If any test is added, resolve `REPO_ROOT` as in Task 1 Step 3 and rerun:

```sh
devcontainer exec --workspace-folder "$REPO_ROOT" bun run vitest run tests/unit/s4-model-tui-ux.test.ts
devcontainer exec --workspace-folder "$REPO_ROOT" bun run vitest run tests/unit/s4-model-config-store.test.ts
```

Always rerun both focused suites from Task 1 Step 3, whether or not this coverage step added tests. Then rerun all commands from Task 1 Step 4; require exit code 0, zero test failures, and zero lint errors before Step 3. If the remaining miss is unreachable, document the evidence and request a product decision; do not lower the threshold, expose internals, or retry blindly.

- [ ] **Step 3: Stage only approved files, commit, and push**

The allowlist for this review remediation is:

- `docs/superpowers/plans/2026-12-06-pr447-codecov-patch-coverage.md`
- `docs/superpowers/specs/2026-12-06-pr447-codecov-coverage-design.md`
- `src/runtime/s4-model-config/store.ts`
- `tests/unit/s4-model-config-store.test.ts`
- `tests/unit/s4-model-tui-ux.test.ts` only when Step 2 justifies a reachable coverage regression test.

Before committing, inspect `git status --short`, `git diff --name-only`, and `git diff --cached --name-only`. Stage only:

```sh
git add docs/superpowers/plans/2026-12-06-pr447-codecov-patch-coverage.md \
  docs/superpowers/specs/2026-12-06-pr447-codecov-coverage-design.md \
  src/runtime/s4-model-config/store.ts \
  tests/unit/s4-model-config-store.test.ts
# Only if Step 2 justifies the UX coverage test:
git add tests/unit/s4-model-tui-ux.test.ts
```

Verify the cached file list is a subset of the allowlist and contains no unrelated or untracked work. Require `git diff --cached --check` to be clean. Commit with a Japanese Conventional Commit message, then push to `origin/feature/s4-model-manager-ux` without force-pushing.

After push, compare `git rev-parse HEAD` with `gh pr view 447 --repo yohi/justice --json headRefOid,headRefName,updatedAt`. Open the Codecov URL and verify it shows that exact SHA, then run `gh pr checks 447 --repo yohi/justice`; require `codecov/patch` to be terminal and passing at **84.00% or higher**. If it is pending, wait and recheck. If it remains pending 15 minutes after the coverage-upload job completes, or the upload/check fails, treat the result as unverified: inspect the workflow and Codecov details, do not retry blindly, and leave the pushed commit intact. If the new head is below 84%, inspect its latest line-level comparison and use Task 3 Step 2 for reachable gaps; if only an unreachable miss remains, document and escalate rather than changing the threshold or production API.
