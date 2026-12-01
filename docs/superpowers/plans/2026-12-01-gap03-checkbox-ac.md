# GAP-03 Checkbox AC Parsing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prevent AC details from being extracted from checkbox-only lines that the existing AC classifier does not recognize.

**Architecture:** Keep `classify.ts` as the source of AC recognition rules. In `extractPlanTasks`, only remove a checkbox after confirming a Markdown list marker, then use the existing list-item and bare-item patterns.

**Tech Stack:** TypeScript, Vitest, Bun.

**Spec:** `docs/superpowers/specs/2026-12-01-gap03-checkbox-ac-design.md`

## Global Constraints

- Do not change the existing AC classifier's accepted syntax or GAP output/schema.
- Maintain existing extraction for valid bulleted ACs, including checkbox list items.

## Review Focus

- A bare checkbox line `[ ] AC-1: ...` inside an AC section must not be extracted when the classifier does not count it; test it alongside a valid checkbox bullet.

---

### Task 1: Align AC checkbox extraction with classification

**Files:**
- Modify: `src/core/daily-advisory/plan-tasks.ts`
- Test: `tests/core/daily-advisory/plan-tasks.test.ts`

**Interfaces:**
- Consumes: `AC_HEADING`, `AC_ITEM_ID`, and `BARE_AC_ITEM_ID` in `plan-tasks.ts`.
- Produces: `extractPlanTasks` only records checkbox-prefixed AC IDs when the line is a recognized `-`/`*` list item.

- [x] **Step 1: Add a failing regression test**

Add a test with an AC section containing a bare `[ ] AC-1: ...` line and a valid `- [ ] AC-2: ...` line. Assert that only `AC-2` appears in `result?.acs`.

- [x] **Step 2: Run the focused test and confirm the regression**

Run: `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory/plan-tasks.test.ts`
Expected: the new bare-checkbox assertion fails because `AC-1` is currently extracted.

- [x] **Step 3: Restrict checkbox stripping to list items**

In `extractPlanTasks`, only strip the checkbox when `bullet !== null`; retain the current bare AC matching behavior for non-list lines.

- [x] **Step 4: Run focused regression tests**

Run: `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory/plan-tasks.test.ts tests/core/daily-advisory/gap.test.ts`
Expected: both test files pass, including the new regression and existing GAP behavior.

- [x] **Step 5: Commit**

Commit the design note, plan, implementation, and regression test with a conventional commit message.
