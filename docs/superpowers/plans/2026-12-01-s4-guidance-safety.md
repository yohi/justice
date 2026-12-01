# S4 Guidance Safety Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prevent unsafe request identifiers from entering guidance and clarify the two limits.

**Architecture:** Validate displayed request identifiers with the existing `safe` helper; preserve per-request resolution behavior and leave profile semantics untouched.

**Tech Stack:** TypeScript, Bun, Zod, Markdown.

**Spec:** `docs/superpowers/specs/2026-12-01-s4-guidance-safety-design.md`

## Global Constraints

- Do not change Agent Profile resolution or normal valid guidance.
- Do not turn an individually invalid request into a whole-input failure.

## Review Focus

- Unsafe agent and category must not enter text or structured entries.
- Newline injection must not create fake guidance lines.
- Valid neighboring requests must remain visible.
- Safe identifiers must remain visible.
- Request count and output-length limits must be documented separately.

### Task 1: Guidance and documentation

**Files:** Modify `src/core/s4-guidance.ts`, `tests/core/s4-guidance-multi.test.ts`, and `README.md`.

**Interfaces:** Preserve `formatS4MultiGuidance(input: S4MultiInput): S4MultiGuidance`.

- [x] Add regression tests covering unsafe agent and category, newline injection, safe values, and valid neighboring requests.
- [x] Run the targeted tests and verify the new regression fails.
- [x] Filter unsafe displayed identifiers using the existing `safe` helper.
- [x] Clarify README behavior for more than 16 requests and for the 8192-character output budget.
- [x] Run targeted tests and relevant project checks; report results.
