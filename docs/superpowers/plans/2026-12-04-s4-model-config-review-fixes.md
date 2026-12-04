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
- Stage only files named by the task being committed; leave unrelated working-tree changes untouched. This plan must not depend on workstation-local or untracked files.

## Review Focus

- An unavailable layer must remain distinct from absent. Task 1 asserts the exact runtime `TypeError` and caller behavior.
- Incomplete drafts and JavaScript-only `undefined` values must not become deletions or malformed JSONC. Task 2 covers parser, direct application, digest, serialization, insertion, and removal.
- RPC responses are limited to 262,144 UTF-8 bytes. An oversized preview invalidates earlier tokens for that session without issuing a replacement; only validated requests affect ordering, and active store I/O must not lose its session entry. Task 3 covers each condition.
- Profile overlays use whole-definition replacement and the established Global/Project precedence. Draft removals must be visible/undoable, aliases must be in scope, and canceled Policy prompts must be atomic. Task 4 tests each behavior.
- Manager registration depends on verified Host location, not legacy S4 validity. Task 5 asserts the full fixed/live decision matrix and exact fixed payload.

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
- [x] **Step 2: Run it and verify the unavailable result is currently hashed as absent.** Expected before the fix: the test fails because no `TypeError` is thrown.
- [x] **Step 3: Narrow the parameter to `Exclude<ReadResult, { kind: "unavailable" }>` and explicitly handle only `present` and `absent`.**
- [x] **Step 4: Run the focused runtime test file and verify the regression test passes.** Assert `TypeError("Cannot compute a revision for an unavailable config layer")`; `loadConfig` returns `READ_UNAVAILABLE` (or the supplied unavailable reason), and `readConfigRevision` returns `UNKNOWN` without hashing.
- [x] **Step 5: Commit this task with the approved design/plan documents.**

Focused command (from the repository root inside the devcontainer):

```sh
bun run vitest run tests/unit/s4-model-config-runtime.test.ts
```

### Task 2: Draft and JSONC safety

**Files:**
- Modify: `src/runtime/s4-model-config/store.ts`
- Test: `tests/unit/s4-model-config-store.test.ts`

**Interfaces:**
- Consumes: `ConfigEdit`, `ModelConfigDraft`, `editSchema`, `parseDraft`, `stableStringify`, `oneLine`, `render`, `insertProperty`, `removeAt`, and `applyDraftText` in `src/runtime/s4-model-config/store.ts`.
- Produces: `put.def` is an own, defined value; only explicit remove operations delete; stable digest preserves special own keys; object `undefined` members are omitted and array `undefined` entries become `null`; range edits preserve unrelated JSONC comments and remain valid.

- [ ] **Step 1: Add failing tests** named `parseDraft rejects a put with undefined def`, `draft application rejects a direct undefined put`, `stable digest preserves an own __proto__ key`, `undefined values serialize as omitted object members and null array entries`, `insertion before a closing brace produces valid JSONC`, and `removal preserves comments around separators`.
- [ ] **Step 2: Run the focused store test file and verify each new test fails for its intended assertion.** Expected: parser/application assertions reject the invalid put; digest/render assertions differ; insertion/removal output either fails to parse or changes an unrelated comment.
- [ ] **Step 3: Implement the narrow fixes in `editSchema`/`parseDraft`, `stableStringify`, `oneLine`/`render`, `insertProperty`, `removeAt`, and `applyDraftText`.** Preserve reserved-key rejection in config parsing; do not treat `undefined` as a remove operation.
- [ ] **Step 4: Run the focused store test file and verify all regression tests pass.**
- [ ] **Step 5: Commit only the store source and its test.**

Focused command:

```sh
bun run vitest run tests/unit/s4-model-config-store.test.ts
```

### Task 3: RPC response bounds and session ordering

**Files:**
- Modify: `src/runtime/s4-model-config/manager-rpc.ts`
- Test: `tests/unit/s4-model-config-manager-rpc.test.ts`

**Interfaces:**
- Consumes: `catalogView`, `safe`, `modelLabel`, `latest`, `pendingValidations`, `pruneLatest`, `arrive`, `finishValidation`, `bounded`, `preview`, and `handle` in `src/runtime/s4-model-config/manager-rpc.ts`.
- Produces: all configured `agent`/`provider`/`model`/optional `variant` identifiers pass `safe` before formatting; responses are at most 262,144 UTF-8 bytes; oversized Preview returns `UNAVAILABLE / RESPONSE_TOO_LARGE`, invalidates earlier session tokens, and issues no replacement; session protection lasts through store I/O; only validated requests update ordering and the newest validated request wins.

- [ ] **Step 1: Add tests** named `omits native configured models with an unsafe variant`, `keeps an in-flight session tracked during store I/O`, `bounds responses by UTF-8 bytes`, `invalidates earlier tokens when an oversized preview response is not delivered`, and `a failed later validation does not supersede a valid request`. The last test asserts an existing invariant and is expected to pass before the fix; it is a guardrail, not an artificial RED test.
- [ ] **Step 2: Run `bun run vitest run tests/unit/s4-model-config-manager-rpc.test.ts` and verify each test fails for its named invariant.** Expected: unsafe variant is projected; after 256 other distinct valid sessions the held request becomes `SUPERSEDED`; multibyte response crosses the byte limit; oversized Preview leaves the previous token usable; invalid later session must not change the valid request result. The last two are tests of current behavior boundaries and should pass before implementation if the regression is already absent; do not invert their expected contract merely to force RED.
- [ ] **Step 3: In `catalogView`, require `m.variant === undefined || safe(m.variant)` before `modelLabel(m)`. In `handle`, keep `pendingValidations` until the operation's `finally`; do not call `releaseValidation()` before `read`, `preview`, or `save`. `arrive()` must remain after successful `validateSession()` only, so rejected validation never updates `latest`. Preserve `MODEL_CONFIG_MAX_RESPONSE_BYTES = 256 * 1024`, measure `bounded()` with UTF-8 byte length, and when `preview()` returns `RESPONSE_TOO_LARGE`, call `dropTokens(request.sessionID)` before returning: the newer preview supersedes earlier tokens but must not issue a token of its own.**
- [ ] **Step 4: Run the focused manager RPC test file and verify all regression tests pass.**
- [ ] **Step 5: Commit only the manager source and its test.**

Focused command:

```sh
bun run vitest run tests/unit/s4-model-config-manager-rpc.test.ts
```

### Task 4: Profile-aware TUI draft state

**Files:**
- Modify: `src/runtime/s4-model-tui.ts`
- Test: `tests/unit/s4-model-config-tui.test.ts`

**Interfaces:**
- Consumes: `layerDefs`, `aliasIds`, `addEdit`, `Draft.edits`, the profile resolver contract in the spec, and scripted TUI dialogs.
- Produces: profile viewing follows Global → Project whole-definition replacement and applies the selected profile once; target-scope Draft edits overlay saved values; pending removals are marked and undoable; Alias choices follow the target/profile eligibility rules; Policy prompt changes stage locally and commit only after all prompts validate.

- [ ] **Step 1: Add failing TUI tests** named `shows the selected profile after project-over-global replacement`, `lists and selects a profile introduced in the draft`, `marks a pending removal and restores it when undone`, `limits aliases to the target scope and selected profile`, and `cancelling a later policy prompt leaves the draft unchanged`. Also strengthen `cancelling the confirmation sends no save` to assert one confirmation titled `Save changes`, consumption of the queued `false` answer, and no Save RPC.
- [ ] **Step 2: Run the focused TUI test file and verify the new assertions fail for the intended state/display behavior.**
- [ ] **Step 3: Implement profile-aware display and Alias collection using `layerDefs`/`aliasIds`, explicit pending-removal status and undo using `addEdit`, and staged Policy edits. Do not mutate `Draft.edits` until every prompt has returned a valid value.**
- [ ] **Step 4: Run the focused TUI test file and verify all regression tests pass.**
- [ ] **Step 5: Commit only the TUI source and its test.**

Focused command:

```sh
bun run vitest run tests/unit/s4-model-config-tui.test.ts
```

### Task 5: Manager fixed responder for unavailable context

**Files:**
- Modify: `src/runtime/s4-plugin.ts`
- Test: `tests/unit/s4-model-config-runtime.test.ts`

**Interfaces:**
- Consumes: `context.location.workspaceID`, `context.location.directory`, `context.location.project.id`, `legacySpecified`, `parsed.success`, and `registerManager` in `src/runtime/s4-plugin.ts`.
- Produces: the decision matrix is independent: workspace present → `WORKSPACE_UNSUPPORTED`; otherwise missing/empty directory or project ID → `CONTEXT_UNAVAILABLE`; otherwise the Manager is live even when legacy S4 options are invalid. Fixed responses have exactly `{ outcome: "UNAVAILABLE", reason }`.

- [ ] **Step 1: Add failing registration tests** named `registers a WORKSPACE_UNSUPPORTED Manager responder for workspace locations`, `registers a CONTEXT_UNAVAILABLE Manager responder when directory is missing`, `registers a CONTEXT_UNAVAILABLE Manager responder when project ID is missing`, and `keeps Manager live for a valid location with invalid legacy S4 options`.
- [ ] **Step 2: Run the focused runtime test file and verify exact state/payload assertions fail for the intended matrix rows.**
- [ ] **Step 3: Derive `managerFixed` only from workspace and required location context; keep S4 `fixed` (including `CONFIG_INVALID`) separate and register the exact fixed responder payload when `managerFixed` is set.**
- [ ] **Step 4: Run the focused runtime test file and verify all matrix cases pass.**
- [ ] **Step 5: Commit only the plugin source and its test.**

Focused command:

```sh
bun run vitest run tests/unit/s4-model-config-runtime.test.ts
```

### Final verification

- [ ] Run `bun run test` inside `.devcontainer/`.
- [ ] Run `bun run typecheck` inside `.devcontainer/`.
- [ ] Run `bun run lint` inside `.devcontainer/` and confirm zero errors.
- [ ] Run `bun run build` inside `.devcontainer/`.
- [ ] Review the complete diff and stage only files in the approved scope; leave all unrelated working-tree changes untouched.
- [ ] Push the current branch normally (no force-push, no PR creation).
