# S4 Model Config Review Remediations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apply the approved Model Config review feedback, make compiler-validation coverage and manual edits explicit, correct stale-revision guidance, and strengthen regression tests.

**Architecture:** Preserve Preview when the Native snapshot is unavailable, but expose a required `compilerValidation: "COMPILED" | "SKIPPED"` state through the server preview and Manager RPC. Keep behavior changes local to the existing store, RPC, TUI and README paths; extract alias selection as a pure exported helper without changing scope/profile behavior.

**Tech Stack:** TypeScript, Bun, Vitest, JSONC.

**Spec:** User-approved inline review findings and implementation direction from the 2026-12-04 conversation.

## Global Constraints

- Keep development and verification commands inside `.devcontainer/`, using Bun.
- Preserve read-only production Save capability, Native execution behavior, and existing configuration semantics.
- Preserve Global/Project scope, draft edits, profile overlay selection, and `billingRef` redaction.
- Leave all pre-existing user files untouched; stage only files belonging to these remediations.
- Before completion, run `bun run test`, `bun run typecheck`, `bun run lint` (zero errors), and `bun run build`.

## Review Focus

- Native snapshot unavailable: Preview still succeeds after other checks, identifies Compiler validation as `SKIPPED`, and does not claim the configuration was compiled.
- Native snapshot available: Preview identifies Compiler validation as `COMPILED`; the state survives the Manager RPC projection and client parser.
- Missing config file: manual instructions initialize both Global and Project files with `{"schemaVersion":1}` before applying `SET`; existing-file guidance still preserves comments and unrelated content.
- Stale revisions: reload failure, draft retention, and draft discard produce guidance that matches the actual state in both Preview and Save flows.
- Host/test environment differences: locale-aware sort expectations use the runtime comparator; RPC timeout tests verify 45,000 ms and signal identity; filesystem coverage names only what it tests.

---

### Task 1: Surface Compiler validation state

**Files:**
- Modify: `src/runtime/s4-model-config/store.ts`
- Modify: `src/runtime/s4-model-config/manager-rpc.ts`
- Modify: `src/runtime/s4-model-tui.ts`
- Test: `tests/unit/s4-model-config-store.test.ts`
- Test: `tests/unit/s4-model-config-manager-rpc.test.ts`
- Test: `tests/unit/s4-model-config-tui.test.ts`

**Interfaces:**
- Consumes: `nativeOrUndefined()` and the existing `compileConfig` branch.
- Produces: `SavePreview.compilerValidation` and preview RPC `compilerValidation`, each `"COMPILED" | "SKIPPED"`. The TUI displays the state in Preview and Manual Edit Guidance.

- [x] Add failing store and RPC tests for both Native-available and Native-unavailable previews.
- [x] Run the focused store and Manager RPC tests; confirm the new assertions fail.
- [x] Set `"COMPILED"` only after `compileConfig` succeeds and `"SKIPPED"` when Native is unavailable; include and validate the field in the RPC projection.
- [x] Display the state in TUI Preview and Manual Edit Guidance, then run focused tests.
- [x] Commit this task.

### Task 2: Correct README Preview and manual-edit guidance

**Files:**
- Modify: `README.md`

**Interfaces:**
- Consumes: the `compilerValidation` behavior from Task 1 and the actual `ManualStep` / `renderManual` output.
- Produces: accurate conditional Compiler-validation text, missing-file initialization steps for both scopes, explicit `billingRef` insertion guidance, and response-time-only Session/directory mismatch wording.

- [x] Update the Preview, Global Policy, Manual Edit, and stale-response paragraphs without weakening existing-file preservation guidance.
- [x] Review the edited paragraphs against the store/TUI output and verify Markdown formatting.
- [x] Commit this task.

### Task 3: Correct stale-revision guidance and extract `aliasIds`

**Files:**
- Modify: `src/runtime/s4-model-tui.ts`
- Test: `tests/unit/s4-model-config-tui.test.ts`

**Interfaces:**
- Consumes: `reload(): Promise<boolean>`, current `draft.edits`, `ReadData`, and `Draft`.
- Produces: exported pure `aliasIds(read: ReadData, draft: Draft, profile: string | undefined): readonly string[]`; stale Preview/Save guidance distinguishes reload failure, retained draft, and discarded draft.

- [x] Add or update tests for each stale-revision outcome and for global/project scope, draft edits, and profile overlay alias selection.
- [x] Run the focused TUI test file and verify the assertions fail where appropriate.
- [x] Extract the helper without changing its existing scope/profile precedence; make stale messages conditional on reload outcome and draft state.
- [x] Run the focused TUI test file.
- [x] Commit this task.

### Task 4: Strengthen TUI and filesystem test assertions

**Files:**
- Modify: `tests/unit/s4-model-config-tui.test.ts`
- Modify: `tests/real-fs/s4-model-config-save.test.ts`

**Interfaces:**
- Consumes: existing scripted TUI harness and hard-link filesystem test.
- Produces: explicit Save-confirmation consumption, exact timeout duration/signal forwarding, runtime `localeCompare` expectations for the three assertions, valid removal/cancel-removal action order, and a hard-link-accurate test name.

- [ ] Add the missing confirmation, timeout-duration, and timeout-signal identity assertions; compute all three sort expectations using the runtime comparator; correct the scripted removal sequence.
- [ ] Rename the real-filesystem test to match its hard-link-only coverage.
- [ ] Run the focused TUI and real-filesystem tests.
- [ ] Commit this task.

### Final verification

- [ ] Run `bun run test` in `.devcontainer/`.
- [ ] Run `bun run typecheck` in `.devcontainer/`.
- [ ] Run `bun run lint` in `.devcontainer/` and confirm zero errors.
- [ ] Run `bun run build` in `.devcontainer/`.
- [ ] Review the final diff and stage only task files; commit and push the current branch normally, without force-push or PR creation.
