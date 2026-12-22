# S4 Subagent Model Routing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (or, if separately authorized, superpowers:subagent-driven-development) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apply an active S4 Request's structured model recommendation to an eligible new Native subagent invocation only after separate Session Routing opt-in.

**Architecture:** Add a bounded Session Routing state/control separate from S4 ON/OFF. A narrow runtime adapter validates the leading Request ID marker, resolves the exact active S4 Request through existing structured S4 state, checks Native Agent and explicit-model precedence, then mutates only eligible `subagent` input in `tool.execute.before`. Keep Native execution and existing Advisory output intact; correlate Hook, Tool Call, child Session, Provider request, and child Assistant Message in tests.

**Tech Stack:** TypeScript, Bun, Vitest, OpenCode Plugin API pinned at `2.5.1`.

**Spec:** `docs/superpowers/specs/2026-12-22-s4-subagent-model-routing-design.md`

## Global Constraints

- Routing is Default OFF and separately Owner-opted-in per Session; S4 ON does not enable it.
- Request ID is a lookup key, never authority, permission, or Owner-approval evidence.
- Reuse existing S4 structured Request resolution, Provider Policy, catalog, variant, and Availability checks; never parse formatted guidance.
- Preserve explicit tool models and configured Native Agent models; model omission alone is not approval.
- Only a new Native child is eligible; an existing `sessionID` continuation is unchanged.
- Unknown, invalid, stale, mismatched, UNKNOWN, and UNAVAILABLE inputs do not trigger guessed routing, fallback, retry, or permission changes.
- Never mutate parent Session Agent/model/variant or change existing S4 Advisory behavior when Routing is OFF.
- Diagnostics are bounded and redacted. Do not persist raw prompts, descriptions, tool payloads, credentials, or billing references.
- Do not change Freedom, Aegis, dotfiles-ai, Superpowers, or OpenCode.
- Mock Provider proves wiring only; real-LLM adherence/usefulness is a separate, separately authorized acceptance stage.
- Use the project’s required `.devcontainer/` verification environment for full checks.

## Review Focus

- Routing ON with stale/off/unavailable S4 snapshot: no input mutation; test in Tasks 1 and 3.
- Agent model or explicit tool model takes precedence even with a matching marker: assert exact model retention in Task 3.
- Marker/request/agent mismatch or duplicate/invalid marker: no model change and no unintended marker stripping in Task 3.
- Same Agent, different Request IDs: preserve exact Request-to-Tool-Call-to-child-to-model mapping in Tasks 4 and 5.
- Other plugin Hooks or non-2.5.1 Host behavior changes final input: compare Hook mutation with Provider and child Message evidence; record as incomplete in Task 5.

---

## File map

| Path | Responsibility |
| --- | --- |
| `src/runtime/s4-subagent-routing-session.ts` (new) | Bounded per-Session Routing ON/OFF lifecycle; no child propagation. |
| `src/runtime/s4-subagent-routing.ts` (new) | Marker parser, eligibility, fixed diagnostic reasons, and structured S4 candidate-to-Native model projection. |
| `src/runtime/s4-plugin.ts` | Compose Routing state with active S4 structured snapshot and register/dispose Hook safely. |
| `src/runtime/s4-rpc.ts` | Add narrowly scoped Routing ON/OFF/STATUS operations while preserving existing S4 methods and response semantics. |
| `src/runtime/advisory-tui.ts` | Present explicit independent Routing controls/status and marker-use guidance alongside existing S4 controls. |
| `skills/justice-delegation-policy/SKILL.md` | State the limited conditions under which session routing opt-in authorizes automatic model completion. |
| `tests/runtime/s4-subagent-routing-session.test.ts` (new) | Session state lifecycle, OFF/default, bounds, disposal, and no inheritance. |
| `tests/runtime/s4-subagent-routing.test.ts` (new) | Pure marker, precedence, mismatch, resolution, and diagnostic behavior. |
| `tests/runtime/s4-advisory.test.ts` and `tests/integration/opencode-v2-s4-boundaries.test.ts` | Native Hook registration and existing S4 Advisory non-regression, extending the nearest existing S4 seams. |
| `tests/runtime/s4-rpc.test.ts`, `tests/runtime/s4-native-tui.test.ts` | Routing RPC and S4 Native TUI control/status contracts. |
| `tests/integration/opencode-v2-s4-subagent-routing.test.ts` (new) | OpenCode 2.5.1 isolated Mock Provider end-to-end correlation. |

If the installed test layout differs, keep each responsibility in its existing nearest S4 test file; do not create duplicate harnesses.

## Task 1: Session-scoped Routing opt-in

**Files:** `src/runtime/s4-subagent-routing-session.ts` (new), `src/runtime/s4-rpc.ts`, `src/runtime/s4-plugin.ts`, `src/runtime/advisory-tui.ts`; focused S4 runtime/RPC/TUI tests.

**Interfaces:**

- Produce `S4SubagentRoutingSessions` with `isOn(sessionID): boolean`, `turnOn(sessionID): void`, `turnOff(sessionID): void`, and `dispose(): void`.
- Initial state is OFF. State is keyed only by parent Session ID, bounded, never inherited, and independent of S4 ON/OFF.
- RPC controls affect Routing state only; preserve existing `/justice-s4-on`, `/justice-s4-off`, and `/justice-s4-status` semantics.

- [ ] Add failing tests for default OFF, per-Session isolation, ON→OFF, disposal, capacity behavior, and S4 ON/OFF independence.
- [ ] Implement the bounded state object with deterministic safe behavior when capacity is reached; no eviction may turn an OFF Session ON.
- [ ] Add Routing ON/OFF/STATUS operation(s) to the existing S4 RPC boundary and validate Session identity using established patterns.
- [ ] Add a distinct TUI control/status label that does not conflate S4 Advisory activation with Routing opt-in.
- [ ] Run focused state, RPC, and TUI tests; assert all existing S4 RPC behavior is unchanged.

## Task 2: Structured Request and marker eligibility

**Files:** `src/runtime/s4-subagent-routing.ts` (new); `tests/runtime/s4-subagent-routing.test.ts` (new); existing S4 resolver/service tests only if the adapter requires a regression assertion.

**Interfaces:**

- Produce a pure parser for one exact leading `[justice:<Request ID>] ` marker using the existing S4 ID validation rule.
- Produce a pure eligibility/projection function consuming the marker, target Agent, `sessionID`/existing-child state, optional explicit model, effective Native Agent model, Routing state, and a validated active S4 Request projection.
- Produce either `APPLY` with the exact candidate identity and cleaned description or a fixed non-applying reason. `CANDIDATE_ONLY` is eligible only after all existing S4 allowed/catalog/variant/availability checks have succeeded; no new resolver is allowed.

- [ ] Add failing tests for valid marker, malformed/unknown ID, duplicate marker, exact Agent mismatch, explicit model, configured Agent model, existing child, OFF, stale/unavailable snapshot, UNKNOWN, UNAVAILABLE, and exact provider/model/variant preservation.
- [ ] Adapt active structured S4 resolution state into an immutable bounded routing projection. Do not use guidance text or a display-only status projection as the resolver input.
- [ ] Implement marker parsing and eligibility with exact Agent/request identity and no mutation on any ineligible result.
- [ ] Run the focused routing and existing resolver tests.

## Task 3: `tool.execute.before` integration and bounded diagnostics

**Files:** `src/runtime/s4-plugin.ts`, `src/runtime/s4-subagent-routing.ts`, `tests/runtime/s4-advisory.test.ts`, `tests/integration/opencode-v2-s4-boundaries.test.ts`, `tests/runtime/s4-subagent-routing.test.ts`.

**Interfaces:**

- Hook input is the OpenCode 2.5.1 `tool.execute.before` event. Use its `sessionID`, `agent`, `id`, `messageID`, `tool`, and `input`; mutate only Native `subagent` input when Task 2 returns `APPLY`.
- Hook result/diagnostics distinguish configured recommendation, model applied by Justice, and ineligible reason; do not log raw input or `billingRef`.
- Register only through the existing READY S4 plugin lifecycle and dispose Hook/state independently without disrupting existing Advisory behavior.

- [ ] Add failing Hook tests proving Routing OFF and S4 OFF/unavailable preserve the complete Native input.
- [ ] Add failing Hook tests for eligible new-child mutation, marker removal, existing child, explicit/configured model preservation, unknown/mismatched Request, and call/session identity isolation.
- [ ] Register the Hook at the existing S4 runtime boundary and connect it to active structured S4 state; fail open to unchanged Native input on Hook errors.
- [ ] Add fixed bounded counters/reason codes and verify diagnostics exclude prompt, description, raw payload, credential, and billing data.
- [ ] Run focused Hook tests plus the full S4 plugin and resolver regression set.

## Task 4: Delegation policy and focused contract coverage

**Files:** `skills/justice-delegation-policy/SKILL.md`; policy-related tests if present; relevant routing and S4 regression tests.

- [ ] Update policy text to say model omission alone is not consent; only a matching marker, separate Routing ON, valid S4 snapshot, and unconfigured Native Agent can permit narrow automatic completion.
- [ ] State that explicit model/Agent configuration wins; unknown S4 state is not permission; the marker is not authorization; real-LLM instruction adherence is not guaranteed.
- [ ] Add or update assertions for policy marker examples/contract if the repository validates skill content.
- [ ] Run policy validation and the focused S4/routing test set.

## Task 5: Isolated OpenCode 2.5.1 acceptance

**Files:** `tests/integration/opencode-v2-s4-subagent-routing.test.ts` (new) and any test-only isolated fixtures it requires. Do not use production credentials, real providers, or persistent normal configuration.

**Evidence schema:** Each case retains a redacted in-memory row with parent Session ID, Request ID, Native Tool Call ID, returned child Session ID, Agent, Hook-selected model, Mock Provider-requested model, child Assistant Message model, and fixed verdict/reason. If any link is missing or ambiguous, mark correlation UNKNOWN.

- [ ] Build a disposable HOME/XDG + pinned OpenCode 2.5.1 + Mock Provider harness using existing project patterns; assert the exact Host version before starting cases.
- [ ] Drive two different Request IDs to the same Agent and assert distinct correct models with one complete correlation row per call.
- [ ] Exercise real S4 activation/resolution and the actual active S4 snapshot; reject fixture-only mapping as acceptance evidence.
- [ ] Exercise Routing OFF, S4 OFF/unavailable, invalid/unknown/mismatched Request, explicit model, configured Agent model, parent invariance, and existing child continuation.
- [ ] Verify final Provider request and child Assistant Message model separately from Justice's Hook mutation; do not infer either from configuration.
- [ ] Exercise Freedom/Aegis co-installation where verified fixtures are available; otherwise mark this coexistence case NOT_VERIFIED and retain later-Hook mutation/order as a risk.
- [ ] Label all Mock Provider outcomes as deterministic wiring evidence, not real-LLM instruction compliance or usefulness.
- [ ] Run the isolated acceptance test on OpenCode 2.5.1 and retain only bounded/redacted evidence; clean up only the newly created temporary fixture.

## Final verification (later implementation task only)

- [ ] Run focused routing, S4 resolver, plugin, RPC, TUI, and policy validation tests.
- [ ] Run the full project test, typecheck, lint, and build commands in `.devcontainer/`.
- [ ] Run the isolated pinned OpenCode 2.5.1 acceptance and report every UNKNOWN/NOT_VERIFIED condition explicitly.
- [ ] Verify existing S4 Advisory contract and parent Session Agent/model/variant are unchanged.
- [ ] Do not claim implementation acceptance if any required correlation or existing-S4 integration condition remains UNKNOWN.

## Handoff boundary

This plan is documentation only. It does not authorize implementation, additional Spike work, real-LLM execution, independent review, commit, push, Issue/PR activity, or changes outside the listed scope. A separate Owner implementation decision is required before any task is executed.
