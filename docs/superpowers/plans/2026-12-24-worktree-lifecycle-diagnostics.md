# Worktree Lifecycle Diagnostics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Commits are NOT authorized; skip every commit step.

**Goal:** Make S4 / Routing STATUS and Daily STATUS / Report state what is and is not known after a Session moves between Locations.

**Architecture:** Additive text only. S4 keeps bounded per-Session records in the command controller; Daily keeps a move record inside the existing epoch state, fed by a `session.moved` subscription. One observation identity per plugin instance is shared by both.

**Tech Stack:** TypeScript, Vitest, Bun, OpenCode SDK 2.5.1 (devcontainer).

**Spec:** `docs/superpowers/specs/2026-12-24-worktree-lifecycle-diagnostics-design.md`

## Global Constraints

- Existing output lines, RPC definitions, report schema, epoch and baseline stay unchanged.
- No auto ON, no persistence, no state transfer, no private API, no new dependency.
- No raw Session ID or absolute path in any added line. Each added line is at most 320 characters.

## Review Focus

- A `session.moved` event older than the current epoch: ignored.
- Duplicate or out-of-order move events: counted once; last location follows `durable.seq`.
- Event stream unsupported or ended: `movement=UNKNOWN`, never `NOT_OBSERVED`.
- An ON still in flight while STATUS is requested: `ON_PENDING`, not `NO_RECORD`.
- More than 256 Sessions: evicted record shows `HISTORY_UNAVAILABLE`, never `NO_RECORD`.

## Tasks

### Task 1: B1 S4 / Routing STATUS

**Files:** create `src/runtime/s4-activation-record.ts`; modify `src/runtime/s4-rpc.ts`, `src/runtime/s4-plugin.ts`; test `tests/runtime/s4-status-record.test.ts`.

**Produces:**

- `createActivationRecords(cap = 256): { set(sessionID, kind: "ON_REQUESTED"|"ON"|"ON_FAILED"|"OFF_EXPLICIT"): void; get(sessionID): kind | undefined; clear(): void }`
- `formatActivationRecord(input: { subject: "ADVISORY"|"ROUTING"; on: boolean; kind; handled: boolean; scope: string }): readonly string[]`
- `S4CommandDeps.identity?: ObservationIdentity`, `S4PluginOptions.identity?: ObservationIdentity`

- [ ] Write failing tests for every `record=` value, per subject, per Session and per controller (location), eviction, independence of Advisory and Routing, and no raw ID / path.
- [ ] Run `bun run vitest run tests/runtime/s4-status-record.test.ts`; expect FAIL.
- [ ] Implement; append lines only on the two STATUS commands, after the existing text.
- [ ] Run the S4 tests; expect PASS. Update only assertions that require the old STATUS to end exactly there.

### Task 2: B2 Daily movement

**Files:** modify `src/runtime/daily-advisory-session.ts`, `src/runtime/daily-advisory-commands.ts`, `src/opencode-v2-plugin.ts`; test `tests/runtime/daily-advisory-movement.test.ts`.

**Produces:**

- `AdvisorySessions.setMoveObservation(mode: "ACTIVE"|"ENDED"): void`, `observeMoved(event: unknown): void`, `movement(sessionId): MovementSnapshot | null`
- `formatMovementBlock(movement: MovementSnapshot): readonly string[]`, `MOVEMENT_LINE_PATTERN`
- `createAdvisorySessions({ now?: () => number })`

- [ ] Write failing tests: OFF session, ON then away, return, repeated moves, new epoch, other Session, same-directory event, duplicate, late, older than epoch, limit, malformed, no event, stream ended / unsupported, STATUS and Report parity, epoch and baseline unchanged.
- [ ] Run the new file; expect FAIL.
- [ ] Implement; subscribe `session.moved` separately from the inbox subscription; append the block after the continuity block (STATUS) and after the report text.
- [ ] Run all Daily tests; expect PASS.

### Task 3: Shared identity, guides, verification

**Files:** modify `src/opencode-v2-plugin.ts`, `docs/usage.md`, `docs/usage.ja.md`, `docs/operations.md`, `SPEC.md`.

- [ ] Create one `createRegistrationIdentity()` in plugin setup and pass it to Daily and S4; cover with an integration test that both show the same `instance=`.
- [ ] Document the Worktree move limitation and the explicit re-enable commands (English first).
- [ ] `bun run test`, `bun run typecheck`, `bun run lint`, `bun run build`, `git diff --check`; expect all clean.
- [ ] Isolated OpenCode 2.5.1: MAIN → linked worktree → MAIN with a fixture where `/justice-s4-on` succeeds, plus another Session and another Project.
