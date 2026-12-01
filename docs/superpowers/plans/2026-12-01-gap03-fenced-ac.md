# GAP-03 Fenced AC Section Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ensure GAP-03 does not count acceptance criteria differently when a fenced code block contains a heading.

**Architecture:** Make `extractPlanStructure` ignore headings and AC-looking lines inside Markdown fences, matching the existing fence handling in `extractPlanTasks`. Verify both the AC count and the resulting GAP-03 diagnostic.

**Tech Stack:** TypeScript, Vitest, Bun.

**Spec:** `docs/superpowers/specs/2026-12-01-gap03-fenced-ac-design.md`

## Global Constraints

- Do not change the existing AC item syntax, task parsing, or GAP schema.
- Fenced code block contents must not alter AC section state or contribute AC lines.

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

- [ ] **Step 5: Commit**

Commit the design note, plan, parser change, and regression test with a conventional commit message.
