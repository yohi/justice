# S4 Authority Expiry and Revocation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bound S4 authority activations to 24 hours and make a failed authority re-read terminal for that activation.

**Architecture:** Keep the boundary API unchanged. Validate the policy's absolute expiry against the injected clock during activation and resolution, and conditionally remove the same active entry and advance its generation when a resolution discovers invalid or changed authority.

**Tech Stack:** TypeScript, Zod v4, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-s4-residual-orchestration-design.md` (R01).

## Global Constraints

- The S4 authority boundary remains unwired and must not be registered in production.
- Invalid, expired, revoked, unreadable, or changed authority fails closed as `UNAVAILABLE`.
- The port remains verification input, not proof of human origin.

## Review Focus

- An expiry exactly 24 hours from the injected clock is permitted; expiry beyond it is rejected. Test the exact limit at activation and over-limit rejection at resolution.
- A far-future expiry must not activate; test with a policy expiry beyond the cap.
- Revocation, expiration, read failure, and digest mismatch must latch the current activation; test that restoring the prior policy does not restore resolution.
- A stale in-flight resolution must not remove a newer activation; test with a deferred read and a generation change.

---

### Task 1: Bound and latch S4 authority

**Files:**
- Modify: `src/runtime/s4-authority-boundary.ts`
- Test: `tests/runtime/s4-authority-boundary.test.ts`
- Modify: `docs/superpowers/specs/2026-12-01-s4-residual-orchestration-design.md`
- Create: `docs/superpowers/plans/2026-12-01-s4-authority-expiry-revocation-plan.md`

**Interfaces:**
- Preserve `createS4AuthorityBoundary(port, clock)` and its returned API.
- Add a fixed maximum policy lifetime of 24 hours.

- [x] **Step 1: Add regression tests** for far-future policy expiry, expiry beyond 24 hours, reactivation after restoring a revoked/changed/unreadable policy, and stale-resolution safety.
- [x] **Step 2: Run the S4 boundary test** and confirm the new cases fail against the current implementation.
- [x] **Step 3: Implement the 24-hour maximum lifetime** and conditional latching of failed re-reads/digest mismatches. Only delete/advance when both the current generation and active entry still match the resolving activation.
- [x] **Step 4: Run `bun run test tests/runtime/s4-authority-boundary.test.ts`** and confirm all boundary tests pass.
- [x] **Step 5: Run project verification** (`bun run test`, `bun run typecheck`, `bun run lint`, `bun run build`), then commit and push the scoped changes.
