# Justice v6 S4 — Residual Orchestration (R01–R07) Design and Disposition

- Date: 2026-12-01 JST
- Status: IMPLEMENTED_BOUNDED / DRAFT_PR / MERGE_RELEASE_HOLD
- Decision: [#357](https://github.com/yohi/justice/issues/357), [#388](https://github.com/yohi/justice/issues/388)
- Base: master (S4 Advisory MVP, PR #430). PR #432 (GAP-04/GAP-03) was still open; the Owner allowed work to proceed unmerged. The change set does not touch the files #432 changes.
- Fixed host: OpenCode v2.3.2 / Superpowers v7.0.2.

This is the minimal design for the residual S4 items. It adds no orchestrator, task ledger, classification LLM, review engine, public tool, dispatch, model override or Native permission change. Default OFF, Advisory-only behaviour and `formalVerdict=UNKNOWN` / `ownerAuthorityStatus=NOT_PROVEN` / `coverageCompleteness=NOT_ESTABLISHED` / `trustLevel=OBSERVED` are unchanged.

## Approaches considered

| Approach | Outcome |
| --- | --- |
| A. Wire every item into the Plugin | Rejected. No authentic Owner authority source and no public Native contract for controlled dispatch exist. |
| B. Pure, unwired, fail-closed building blocks plus one opt-in resolver option | **Chosen.** Delivers testable value without widening authority. |
| C. Record dispositions only | Rejected for R01/R03/R04/R06, where a safe bounded implementation exists. |

## Disposition

| Item | Disposition | What exists | Why not more |
| --- | --- | --- | --- |
| R04 Profile responsibility | **Implemented** (default-preserving) | `categoryAgentProfile` (`RESTRICT` default, `IGNORE` opt-in) on the resolver and Plugin config. Agent-only uses the Agent Profile; with `IGNORE`, Category-only and Agent+Category use the Category Profile alone, still bounded by Agent.allowed, Owner allowed, catalog, binding and exact Provider/Model/Variant for an explicit model. `AGENT_PROFILE_DISABLED` is distinct from `DISABLED` (category, binding, worker or category profile). | The default stays `RESTRICT` so an existing configuration never gains candidates silently (a compatibility policy rather than a behaviour change). Disabled-agent-profile reason code changes from `DISABLED` to `AGENT_PROFILE_DISABLED` (intended, visible in Guidance). |
| R01 Protected Authority | **Limited (pure core + verification port, unwired)** | `src/runtime/s4-authority-boundary.ts`: injected port, session/location/policy/revision/activation binding, one-shot activation identity, generation checks against OFF/dispose races, mandatory expiry no more than 24 hours from the injected clock, revocation flag, Owner-approved `billingRef` filtering, per-resolution re-read, policy digest stability, and latching of unreadable/expired/revoked/changed authority until a fresh activation. The earlier non-authoritative transition model is not adopted (redundant). | No authentic authority source exists: an agent-mutable file, chat, an ON command, a hash or a mock cannot be authority. A port response is not proof of human origin. Not registered in the Plugin; never enabled in production. |
| R02 Native Routing | **Native sufficient; execution control disabled (Advisory kept)** | Existing Guidance already names the Native Agent bound to the resolved Category (worker/binding) and the recommended model; delegation stays a Native `task` call chosen by the parent. | Controlled dispatch needs authority (R01) and a public Native contract for permissions, parent/child session, continuation, background, completion and cancel. The static review found no such public API (NC-13 `NOT_VERIFIED`). Pseudo-delegation, synthetic messages, model override, global Agent edits and double dispatch are prohibited. |
| R03 Runtime Fallback | **Limited (manual re-delegation guidance only)** | `src/core/s4-fallback-plan.ts`: eligible failures (rate limit, quota exhaustion, provider error); requires `NOT_STARTED` or proven side-effect-free execution, confirmed cancellation, settled Native Retry, no explicit model pin, Owner `allowFallback`, attempt cap (3), no repeated candidate. Always `autoDispatch: false` with a stop reason otherwise. | Side effects, execution state, cancellation and continuation identity cannot be established through public APIs, so automatic re-execution is not offered. Not wired to runtime signals. |
| R06 Execution Identity | **Limited (pure core)** | `src/core/s4-execution-identity.ts`: Requested/Configured/Recommended/Selected/Observed kept separate; `DIRECT` correlation only from observed parent tool call → child session → child `parentID`, observed messages in that child session; conflicting models stay unknown; declared evidence ignored. | Provider-request-level correlation remains `UNKNOWN`; a runtime collector reusing the existing Native reads is not added in this PR. |
| R05 Workspace | **Blocked (unchanged boundary)** | None. Workspace-scoped locations are still refused. | The public server-side session info does not expose a workspace id; inability to read it is not proof of absence. Isolation stays `NOT_VERIFIED`. |
| R07 Quota | **Deferred** | None. | Public data is per-message token usage, not remaining quota. Inferring remaining quota, scraping, polling or a scheduler are prohibited, so there is no safe practical value. |

## Safety properties

- `src/core/**` imports no `@opencode-ai/*`; all new core state is immutable and frozen; failures degrade to `UNAVAILABLE`/`STOP`/`UNCORRELATED`.
- No new persisted data, secret, raw prompt or Authorization header. Reason codes and identifiers only.
- No new public tool; `justice_review` and Daily opt-in tools are unchanged.

## Verification

Local host run (not the devcontainer; frozen lockfile): `bun run test` 3,952 passed / 7 skipped (221 files), `bun run typecheck` pass, `bun run lint` 0 errors (636 pre-existing warnings), `bun run build` pass. The Linux review-artifact suites require the native addon, so `bun run build:native:review-artifact` was run first; without it 15 tests in two suites fail for that unrelated reason. This does not replace the AGENTS.md devcontainer verification, and CI results are reported separately. Nothing here claims real-runtime behaviour: all new behaviour is verified with mocks only.

## Residual risks and follow-ups

- Authority source (R01) is the blocking decision for any controlled execution; needs an Owner-protected channel that an agent cannot write.
- A runtime collector for R06 and Native-signal wiring for R03 depend on a stable public contract; revisit after an authority source exists.
- Decide whether to flip the `categoryAgentProfile` default after reviewing real configurations.
