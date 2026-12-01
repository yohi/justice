# GAP-03 Fenced AC Section Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep plan structure and task extraction consistent around Markdown fences, including inline backtick runs.

**Architecture:** Share one fence-state transition helper between `extractPlanStructure` and `extractPlanTasks`. It rejects invalid backtick openers, applies the same closing rule to both parsers, and reports whether a line belongs to a fence. Verify both extraction paths and the resulting GAP-03 diagnostic.

**Tech Stack:** TypeScript, Vitest, Bun.

**Spec:** `docs/superpowers/specs/2026-12-01-gap03-fenced-ac-design.md`

## Global Constraints

- Do not change the existing AC item syntax, task parsing, or GAP schema.
- Fenced code block contents must not alter AC section state or contribute AC lines.
- A backtick run with additional backticks in its info string must not open a fence.
- Both plan parsers must use the same opening and closing fence-state transition.

## Review Focus

- A non-AC heading inside an AC section's fenced code block must not close the section; an AC afterward must count and its detail must agree with GAP-03's reason code.

---

### Task 1: Align AC section scanning with fenced-code handling

**Files:**
- Modify: `src/core/daily-advisory/classify.ts`
- Test: `tests/core/daily-advisory/gap.test.ts`

**Interfaces:**
- Consumes: `AC_HEADING`, `AC_ITEM`, `parseScopeEntries`, and `extractPlanTasks`.
- Produces: `extractPlanStructure` ignores fenced code content while counting AC items; `buildGapAnalysis` yields a consistent GAP-03 reason and detail list.

- [x] **Step 1: Add a failing end-to-end regression**

Add a Plan with a Task `Test:` declaration, an `#### Acceptance Criteria` section, a fenced `## Notes` heading, and `- AC-1: Users can log in` after the closing fence. Assert `extractPlanStructure(plan)?.acCount` is `1`; build GAP analysis with both extracted structure and task data and assert GAP-03 has `NO_TEST_COMMAND_OBSERVED` and an `AC-1` detail.

- [x] **Step 2: Run the focused test and confirm the regression**

Run: `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory/gap.test.ts`
Expected: the test fails because the classifier returns `acCount: 0` and GAP-03 reports `NO_ACCEPTANCE_CRITERIA_IDENTIFIED`.

- [x] **Step 3: Make AC counting fence-aware**

In `extractPlanStructure`, track backtick and tilde fences while scanning for AC headings/items. Ignore lines inside an open fence, using the same matching closing-fence rules as `extractPlanTasks`.

- [x] **Step 4: Run focused parser and GAP tests**

Run: `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory/classify.test.ts tests/core/daily-advisory/plan-tasks.test.ts tests/core/daily-advisory/gap.test.ts`
Expected: all three files pass; the new case reports one AC and consistent GAP-03 details.

- [x] **Step 5: Commit**

Commit the design note, plan, parser change, and regression test with a conventional commit message.

### Task 2: Do not open fences from inline backtick runs

**Files:**
- Modify: `src/core/daily-advisory/classify.ts`
- Modify: `src/core/daily-advisory/plan-tasks.ts`
- Test: `tests/core/daily-advisory/gap.test.ts`
- Test: `tests/core/daily-advisory/plan-tasks.test.ts`

**Interfaces:**
- Consumes: the existing `FENCE` matching behavior in both plan parsers.
- Produces: a shared fence-marker helper used by both parsers; inline backtick runs do not suppress subsequent real ACs; GAP-03 remains consistent.

- [x] **Step 1: Add failing regressions**

Add a regression in `plan-tasks.test.ts` where `` ```example``` `` precedes an AC heading; assert that `AC-1` is extracted. Extend the GAP regression with the same inline-code line and assert the structure count and AC detail remain consistent.

- [x] **Step 2: Run regressions and confirm the failure**

Run: `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory/gap.test.ts tests/core/daily-advisory/plan-tasks.test.ts`
Expected: the new assertions fail because each parser treats the inline code run as an opening fence.

- [x] **Step 3: Share and correct fence opener parsing**

Export a helper from `classify.ts` that returns a fence marker only when the line starts with a valid opener. For backtick markers, reject an opener if the remaining info string contains any backtick. Use this helper in both parsers; preserve the existing closing-fence logic.

- [x] **Step 4: Verify parser and GAP tests**

Run: `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory/classify.test.ts tests/core/daily-advisory/plan-tasks.test.ts tests/core/daily-advisory/gap.test.ts`
Expected: all tests pass and both parsers observe the AC following the inline code span.

- [x] **Step 5: Commit and push**

Commit only the relevant design/plan, parser, and regression-test files with a conventional commit message, then push to `feat/gap04-task-diagnostics`.

### Task 3: Share opening and closing fence-state transitions

**Files:**
- Modify: `src/core/daily-advisory/classify.ts`
- Modify: `src/core/daily-advisory/plan-tasks.ts`
- Test: `tests/core/daily-advisory/classify.test.ts`

**Interfaces:**
- Consumes: the duplicated opening/closing fence logic in both extraction loops.
- Produces: exported `advancePlanFence(fence, line)` from `classify.ts`, returning `{ fence, isFenceLine }`; both parsers consume it and `plan-tasks.ts` no longer defines a local fence regex.

- [x] **Step 1: Add a failing state-transition test**

Test `advancePlanFence` on a valid opener, ordinary content, a matching closer, and the line after closing. Assert the exact fence state and `isFenceLine` result at each step.

- [x] **Step 2: Run the focused test and confirm failure**

Run: `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory/classify.test.ts`
Expected: the new import/test fails because `advancePlanFence` is not exported yet.

- [x] **Step 3: Centralize fence state advancement**

Implement `advancePlanFence` in `classify.ts` using the existing valid-opener rule and current closer rule. Replace both parser loops' local transition logic with this helper and remove `FENCE` from `plan-tasks.ts`.

- [x] **Step 4: Verify focused parser and GAP tests**

Run: `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory/classify.test.ts tests/core/daily-advisory/plan-tasks.test.ts tests/core/daily-advisory/gap.test.ts`
Expected: all tests pass, including existing fence cases and GAP-03 consistency coverage.

- [ ] **Step 5: Commit and push**

Commit the docs correction, shared fence-state helper, and its tests with a Japanese Conventional Commit message; push to `feat/gap04-task-diagnostics`.
