# S4 Model Config Review Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the approved S4 Model Config review findings with regression tests and push the verified commits to the current feature branch.

**Architecture:** Keep changes within the existing loader, store, RPC manager, TUI, and plugin-registration modules. Add regression tests to their current unit-test files, make the smallest local fixes, then run the repository's full verification commands in `.devcontainer`.

**Tech Stack:** TypeScript, Bun, Vitest, Zod, jsonc-parser.

**Spec:** `docs/superpowers/specs/2026-12-04-s4-model-config-review-fixes-design.md`

## Global Constraints

- Keep `src/core/**` free of `@opencode-ai/*` imports.
- Preserve immutable public projections and mutate only private draft/manager state.
- Run development commands inside `.devcontainer/`.
- Before completion, run `bun run test`, `bun run typecheck`, `bun run lint` (zero errors), and `bun run build`.
- Do not change production Save capability, Native execution, authorization, or activation behavior.
- Do not modify or stage the pre-existing untracked `docs/superpowers/plans/2026-12-04-pr443-ci-failures.md`.

## Review Focus

- An unavailable layer must remain distinct from absent, including accidental direct calls to `layerRevision` — Task 1 adds a runtime guard test.
- Incomplete drafts and JavaScript-only `undefined` values must not become deletions or malformed JSONC — Task 2 tests parsing, application, and rendering.
- Byte limits and token/session ordering must remain correct on oversized and concurrent requests — Task 3 tests UTF-8 sizing, token retention, and validation races.
- Profile overlay and draft state must be scoped to the selected target, and canceled prompts must not leave partial edits — Task 4 tests each UI flow.
- Invalid legacy options must not mask missing Host location for the Manager RPC — Task 5 tests the fixed responder separately from S4.

---

### Task 1: Fail-closed layer revisions

**Files:**
- Modify: `src/runtime/s4-model-config/loader.ts`
- Test: `tests/unit/s4-model-config-runtime.test.ts`
- Create: `docs/superpowers/specs/2026-12-04-s4-model-config-review-fixes-design.md`
- Create: `docs/superpowers/plans/2026-12-04-s4-model-config-review-fixes.md`

**Interfaces:**
- Consumes: `ReadResult` from `loader.ts`.
- Produces: `layerRevision(scope, readableResult)` accepts only absent/present reads and rejects an unavailable value if reached at runtime.

- [x] **Step 1: Write the failing test** `layerRevision rejects an unavailable read result`.
- [x] **Step 2: Run it and verify the unavailable result is currently hashed as absent.**
- [x] **Step 3: Narrow the parameter to `Exclude<ReadResult, { kind: "unavailable" }>` and explicitly handle only `present` and `absent`.**
- [x] **Step 4: Run the focused runtime test file and verify the regression test passes.**
- [x] **Step 5: Commit this task with the approved design/plan documents.**

### Task 2: Draft and JSONC safety

**Files:**
- Modify: `src/runtime/s4-model-config/store.ts`
- Test: `tests/unit/s4-model-config-store.test.ts`

**Interfaces:**
- Consumes: `ConfigEdit`, `ModelConfigDraft`, and the current JSONC range-edit helpers.
- Produces: `parseDraft` rejects missing/undefined `put.def`; application dispatches deletion explicitly; serialization preserves own `__proto__`, omits undefined object members, writes undefined array members as `null`, and keeps insert/remove edits within valid JSONC.

- [ ] **Step 1: Add failing tests** for omitted `put.def`, direct undefined `put` application, stable `__proto__` digests, undefined JSON rendering, closing-brace-safe insertion, and comment-aware comma removal.
- [ ] **Step 2: Run the focused store test file and verify each new test fails on the current behavior.**
- [ ] **Step 3: Implement the narrow schema, dispatch, stable serialization, render, insertion, and removal fixes.**
- [ ] **Step 4: Run the focused store test file and verify all regression tests pass.**
- [ ] **Step 5: Commit only the store source and its test.**

### Task 3: RPC response bounds and session ordering

**Files:**
- Modify: `src/runtime/s4-model-config/manager-rpc.ts`
- Test: `tests/unit/s4-model-config-manager-rpc.test.ts`

**Interfaces:**
- Consumes: manager response projection, token map, session validation, and the monotonic sequence.
- Produces: response bounds measured in UTF-8 bytes; no token eviction/storage until a token-bearing response fits; only validated sessions update `latest`, while older validated requests still become `SUPERSEDED` if a newer valid request wins.

- [ ] **Step 1: Add failing tests** for multi-byte response bounds, oversized preview token retention, invalid-session capacity eviction, and a failed later validation superseding an in-flight valid request.
- [ ] **Step 2: Run the focused manager RPC test file and verify the new assertions fail for the reported reasons.**
- [ ] **Step 3: Use `Buffer.byteLength(..., "utf8")`, validate the complete response before pruning/storing tokens, and separate sequence capture from post-validation tracking.**
- [ ] **Step 4: Run the focused manager RPC test file and verify all regression tests pass.**
- [ ] **Step 5: Commit only the manager source and its test.**

### Task 4: Profile-aware TUI draft state

**Files:**
- Modify: `src/runtime/s4-model-tui.ts`
- Test: `tests/unit/s4-model-config-tui.test.ts`

**Interfaces:**
- Consumes: saved layer definitions, `Draft.edits`, and scripted TUI dialogs.
- Produces: profile views inspect the selected overlay; drafted profile IDs and removals are visible/actionable; alias choices match the relevant profile/scope and draft operations; Global Policy edits are committed to the draft only after all prompts validate.

- [ ] **Step 1: Add failing TUI tests** for profile overlay viewing, draft profile listing/selection, pending-removal status/cancellation, profile-scoped alias options, and cancellation during a multi-reference Policy prompt.
- [ ] **Step 2: Run the focused TUI test file and verify the new tests fail on current behavior.**
- [ ] **Step 3: Implement profile-aware display and alias collection, explicit pending-removal handling, and staged Policy edits.**
- [ ] **Step 4: Run the focused TUI test file and verify all regression tests pass.**
- [ ] **Step 5: Commit only the TUI source and its test.**

### Task 5: Manager fixed responder for unavailable context

**Files:**
- Modify: `src/runtime/s4-plugin.ts`
- Test: `tests/unit/s4-model-config-runtime.test.ts`

**Interfaces:**
- Consumes: Host workspace, directory, project ID, and independent legacy S4 option validity.
- Produces: Model Manager fixed state derived directly from workspace and required location context, independent of the S4 responder's `CONFIG_INVALID` state.

- [ ] **Step 1: Add a failing registration test** for malformed legacy options combined with missing directory/project context.
- [ ] **Step 2: Run the focused runtime test file and verify the Manager RPC is currently live instead of fixed.**
- [ ] **Step 3: Compute the Manager fixed state directly from workspace and location context and use it in `registerManager`.**
- [ ] **Step 4: Run the focused runtime test file and verify the regression test passes.**
- [ ] **Step 5: Commit only the plugin source and its test.**

### Final verification

- [ ] Run `bun run test` inside `.devcontainer/`.
- [ ] Run `bun run typecheck` inside `.devcontainer/`.
- [ ] Run `bun run lint` inside `.devcontainer/` and confirm zero errors.
- [ ] Run `bun run build` inside `.devcontainer/`.
- [ ] Review the complete diff, ensure the unrelated untracked plan is untouched, then push the current branch normally (no force-push, no PR creation).
