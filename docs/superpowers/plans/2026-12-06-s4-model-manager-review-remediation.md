# S4 Model Manager Review Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix all verified S4 Model Manager review findings and strengthen the named regression tests.

**Architecture:** Keep existing RPC and TUI boundaries. Add only the projection metadata and retained source-reference data needed by editors and views, then test each behavior in its existing unit-test file.

**Tech Stack:** TypeScript, Bun, Vitest, OpenCode TUI test harness.

**Spec:** `docs/superpowers/specs/2026-12-06-s4-model-manager-review-remediation-design.md`

## Global Constraints

- Do not change schema limits, add pagination, or alter Policy confirmation requirements.
- Do not change model-chain resolution or silently copy Project Requests into Global.
- Preserve existing untracked files.
- Run repository verification commands inside `.devcontainer/` using Bun.

## Review Focus

- Global Policy Agent entries beyond 64 must remain visible and editable; test with more than `CONFIG_LIMITS.maxMapEntries` entries.
- Ref objects containing a variant must survive a non-model edit; test both a link/category edit and a Request allowFallback-only edit.
- Profile Agent category candidates include base and selected-profile definitions while model chains remain target-layer sourced; test both sources.
- Project-only Requests may appear in the effective list but must not seed a Global edit; test that no Project fields enter the Global Draft.
- Native Variant counts must report per-model truncation, not only overall model-catalog truncation; test one model with over 16 variants.

---

### Task 1: Complete Agent Policy projection

**Files:**
- Modify: `src/runtime/s4-model-config/manager-rpc.ts:301-306`
- Test: `tests/unit/s4-model-config-tui-rpc.test.ts` (or the existing manager-RPC test file covering `policyAgents`)

**Interfaces:**
- Produces: `LayerView.policyAgents` contains every valid `policy.agents` definition.

- [ ] **Step 1: Add a failing regression test** with more than `CONFIG_LIMITS.maxMapEntries` Global Policy Agent definitions and assert the RPC read projection contains all IDs.
- [ ] **Step 2: Run the focused test** and verify it fails because the current projection omits entries after the limit.
- [ ] **Step 3: Remove only the inappropriate `maxMapEntries` slice** from the `policyAgents` projection; retain the response byte-size guard.
- [ ] **Step 4: Run the focused test** and verify every definition is projected.

### Task 2: Preserve model-reference objects in edit projections

**Files:**
- Modify: `src/runtime/s4-model-config/manager-rpc.ts` projection types/helpers and `src/runtime/s4-model-tui.ts` definition/Request edit initialization
- Test: `tests/unit/s4-model-tui-ux.test.ts`

**Interfaces:**
- Produces: editable projection data carries the saved `ModelRef` (`string | { model: string; variant?: string }`) separately from display labels.

- [ ] **Step 1: Add failing TUI tests** where an object model reference with a variant survives category/link-only editing and a Request allowFallback-only edit.
- [ ] **Step 2: Run those tests** and verify the Draft currently contains label strings instead of the original object reference.
- [ ] **Step 3: Add source-reference fields to the RPC projection and use them when initializing edit Drafts**; keep labels for display and preserve both single and chain shapes.
- [ ] **Step 4: Run the focused tests** and verify references are unchanged while only the requested non-model field changes.

### Task 3: Compose Profile Agent Category candidates

**Files:**
- Modify: `src/runtime/s4-model-tui.ts:857-869` and the Agent category-picker call site
- Test: `tests/unit/s4-model-tui-ux.test.ts`

**Interfaces:**
- Produces: Profile Agent Category candidates include base-layer and selected-profile definitions; Agent model chains still initialize from the selected target layer.

- [ ] **Step 1: Add a failing test** with distinct base and selected-profile Categories and verify both are offered when editing an Agent in that Profile.
- [ ] **Step 2: Run the focused test** and verify the base Category is missing.
- [ ] **Step 3: Compose the Category choice list from base plus selected-profile candidates** without changing Agent model-chain source selection.
- [ ] **Step 4: Run the focused test** and verify the union is offered and model-chain behavior is unchanged.

### Task 4: Keep Global Request edits scoped to Global definitions

**Files:**
- Modify: `src/runtime/s4-model-tui.ts:1158-1182`
- Test: `tests/unit/s4-model-tui-ux.test.ts`

**Interfaces:**
- Produces: `requestBase(id)` in Global scope uses Draft values or Global saved values only; `effectiveRequests` remains usable for listing and provenance.

- [ ] **Step 1: Add failing tests** for a Project-only Request selected for Global editing and a Global Request shadowed by a Project Request; assert Global initialization never uses Project-only fields.
- [ ] **Step 2: Run the tests** and verify current `effectiveRequests` fallback leaks Project values into the Global Draft.
- [ ] **Step 3: Restrict Request edit initialization to `savedRequests(read, draft.scope)` after Draft lookup**; keep effective rows distinguishable and do not auto-copy Project-only Requests.
- [ ] **Step 4: Run the focused tests** and verify Global Drafts contain only Global values.

### Task 5: Correct invalid Requests guidance

**Files:**
- Modify: `src/runtime/s4-model-tui.ts:340-347`
- Test: `tests/unit/s4-model-tui-ux.test.ts`

**Interfaces:**
- Produces: `problemHint("INVALID_SCHEMA", "requests")` explains that Requests is an object keyed by Request ID and distinguishes invalid type from empty configuration.

- [ ] **Step 1: Add failing assertions** for the `requests` hint covering object keyed by Request ID, invalid type correction, and adding a Request when empty.
- [ ] **Step 2: Run the focused test** and verify the current “No named Request is defined” text fails these assertions.
- [ ] **Step 3: Update the fixed guidance** to cover the two remediation cases without assuming which one occurred.
- [ ] **Step 4: Run the focused test** and verify the guidance is accurate and actionable.

### Task 6: Expose per-model Variant truncation

**Files:**
- Modify: `src/runtime/s4-model-config/manager-rpc.ts:94-96,368-389` and `src/runtime/s4-model-tui.ts:525-541`
- Test: manager-RPC projection tests and `tests/unit/s4-model-tui-ux.test.ts`

**Interfaces:**
- Produces: each projected Native model reports shown and actual Variant counts (or an equivalent per-model truncation flag); detail rendering distinguishes them.

- [ ] **Step 1: Add failing projection and rendering tests** for a model with more than `MAX_CATALOG_VARIANTS` variants.
- [ ] **Step 2: Run the focused tests** and verify the detail view currently reports only the projected count.
- [ ] **Step 3: Track actual variant count or a per-model truncation flag during `catalogView` projection**, and render shown versus actual counts in `renderCatalogModel`.
- [ ] **Step 4: Run the focused tests** and verify the model-level omission is visible even when `catalog.truncated` is false.

### Task 7: Assert declined Policy edits leave no Draft changes

**Files:**
- Modify: `tests/unit/s4-model-tui-ux.test.ts:1010-1038`

**Interfaces:**
- Produces: refusal tests verify the final main-menu Preview item is disabled after refusal; affirmative application tests remain intact.

- [ ] **Step 1: Update each refusal-case assertion** to inspect the final main-menu Preview item and assert `disabled: true`.
- [ ] **Step 2: Run the focused refusal tests** and verify all declined operations leave no Preview-able Draft.

### Task 8: Exercise declined follow-up Policy proposal

**Files:**
- Modify: `tests/unit/s4-model-tui-ux.test.ts:764-771`

**Interfaces:**
- Produces: test covers `POLICY_REFERENCE_MISSING`, refusal of the follow-up Policy proposal, and a subsequent Preview that retains prior confirmed Policy edits only.

- [ ] **Step 1: Rewrite the test input path** to add an unregistered model to a Draft, trigger `POLICY_REFERENCE_MISSING`, and decline the final Policy confirmation.
- [ ] **Step 2: Select the Preview RPC after refusal explicitly** (not `previewOf(h)`, which returns the first Preview).
- [ ] **Step 3: Assert** the subsequent Preview keeps the existing Policy edit and `policyConfirmed`, but contains no newly proposed Policy edit.
- [ ] **Step 4: Run the focused test** and verify the full refusal path and retained state.

### Task 9: Full verification and delivery

**Files:**
- Verify changed source and tests; do not include unrelated workspace files.

- [ ] Run focused tests for RPC projection and TUI UX.
- [ ] Run `bun run test`, `bun run typecheck`, `bun run lint`, and `bun run build` inside `.devcontainer/`.
- [ ] Review the final diff and stage only the design, plan, source, and test files for this remediation.
- [ ] Commit the changes and push the current branch.
