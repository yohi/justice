# Codecov Patch Coverage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cover the changed RPC/TUI code paths flagged by Codecov without weakening coverage thresholds.

**Architecture:** Add focused tests to the existing Vitest runtime and integration suites. Keep production behavior and Codecov configuration unchanged; verify actual changed-line coverage after running the targeted tests and full suite.

**Tech Stack:** TypeScript, Bun, Vitest, existing coverage configuration.

**Spec:** Approved approach in conversation: add regression tests for uncovered RPC/TUI boundary behavior and wiring; do not change implementation or coverage thresholds.

## Global Constraints

- Preserve the fixed RPC request/response contract and fixed unavailable/rejected messages.
- Preserve the TUI's no-LLM fallback, toast/dialog split, and fail-open behavior.
- Do not change production code, dependencies, or coverage thresholds unless a new root cause requires a scope discussion.

## Review Focus

- RPC rejects malformed payloads (wrong keys/types, invalid command, empty/oversized session or directory, NUL directory) and accepts valid requests; tests must pin both.
- RPC response parsing rejects non-records, invalid outcomes, and non-string text; tests must pin each invalid class and valid outcomes.
- TUI handles missing session/location and invalid/throwing RPC results with fixed safe output; tests must ensure raw errors are not shown.
- TUI routes successful ON/OFF results to toast and non-OK outcomes to dialog; tests must verify exact display channel.
- Public TUI entry loads the runtime plugin factory; integration wiring validates RPC registration and cleanup without synthetic output.

---

### Task 1: RPC contract validation tests

**Files:**
- Create or modify: `tests/runtime/advisory-rpc.test.ts`
- Test: `src/runtime/advisory-rpc.ts`

**Interfaces:**
- Consumes: `parseAdvisoryRpcRequest(value: unknown)` and `parseAdvisoryRpcResponse(value: unknown)`.
- Produces: focused coverage for valid requests/responses and the rejected request/response input classes listed in Review Focus.

- [ ] **Step 1: Write failing tests** for valid parsing, strict key validation, invalid command/session/directory values, and invalid response shape/outcome/text.
- [ ] **Step 2: Run the focused test** with `bun run vitest run tests/runtime/advisory-rpc.test.ts`; expected: tests execute against the existing contract, with any newly discovered contract discrepancy reported rather than silently changing expected behavior.
- [ ] **Step 3: Keep production code unchanged** unless a test exposes an actual contract defect; if so, pause and report the evidence before expanding scope.
- [ ] **Step 4: Verify focused RPC tests** pass with `bun run vitest run tests/runtime/advisory-rpc.test.ts`.

### Task 2: TUI fallback and presentation coverage

**Files:**
- Modify: `tests/runtime/advisory-tui.test.ts`
- Test: `src/runtime/advisory-tui.ts`

**Interfaces:**
- Consumes: existing test context/factory for `createAdvisoryTuiPlugin()`.
- Produces: assertions for missing session, missing location, transport/invalid response, successful toast, non-OK dialog, display failures, and cleanup behavior as needed to cover changed lines.

- [ ] **Step 1: Add tests** for currently uncovered fallback/presentation branches, including that RPC error details never reach UI output.
- [ ] **Step 2: Run the focused test** with `bun run vitest run tests/runtime/advisory-tui.test.ts`; expected: focused cases pass and no regression is introduced.
- [ ] **Step 3: Inspect coverage** for `src/runtime/advisory-tui.ts` using the repository's configured coverage command; add only cases that correspond to changed uncovered lines.

### Task 3: Entry and Server wiring coverage

**Files:**
- Modify: `tests/integration/opencode-v2-advisory-wiring.test.ts`
- Modify: `tests/integration/opencode-v2-daily-advisory.test.ts` only if its existing fixture owns the missing Server RPC branches.
- Test: `src/opencode-v2-tui.ts`, `src/opencode-v2-plugin.ts`, `src/runtime/daily-advisory-commands.ts`

**Interfaces:**
- Consumes: existing Server plugin setup harness and RPC installer.
- Produces: checks for TUI entry export/factory wiring and the untested RPC rejection/failure/cleanup paths on the Server side.

- [ ] **Step 1: Add failing integration tests** for the uncovered changed wiring branches: rejected directory/session, RPC registration failure or disposal, and TUI default entry registration.
- [ ] **Step 2: Run the relevant integration test files** with `bun run vitest run tests/integration/opencode-v2-advisory-wiring.test.ts tests/integration/opencode-v2-daily-advisory.test.ts`; expected: tests pass without session synthetic/prompt output.
- [ ] **Step 3: Check changed-line coverage** for `src/opencode-v2-tui.ts`, `src/opencode-v2-plugin.ts`, and `src/runtime/daily-advisory-commands.ts`; avoid tests unrelated to reported changed lines.

### Task 4: Verify patch coverage and full suite

**Files:**
- No production/configuration changes expected.

- [ ] **Step 1: Run the project test suite** with `bun run test`; expected: all tests pass.
- [ ] **Step 2: Run coverage using the repository's configured coverage command** and verify the changed-line report for PR #420's files; expected: the eight previously uncovered/partial changed lines are covered and Patch coverage clears the repository's existing gate.
- [ ] **Step 3: Report any remaining Codecov partial-branch gaps explicitly** rather than lowering or bypassing the gate.
