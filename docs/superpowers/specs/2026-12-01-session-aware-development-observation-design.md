# Justice — Session-aware Development Observation

Status: Owner-approved direction (D-01–D-06 and two-PR split); detailed design for acceptance before implementation. Baseline: v6.1.0 (`9ab4e80d60e5ca273f5696d4341b519adff79386`). Issues #357, #413, #388. Target OpenCode 2.3.2, Superpowers 7.0.2. Version/release decision separate.

## 1. Intent and evidence

Improve everyday SDD without adding another orchestrator. The 2026-12-01 clamp Pilot reported successful implementation, review and 6/6 final tests. Report showed `FOREIGN_ACTIVITY`, `OTHER_SESSION_ON`, `touched=3`, ChangeSet/Scope UNKNOWN and RED=0/GREEN=1. Child RED/GREEN was reported but not independently correlated. GAP-03/04 declaration display was observed; no AC or Task completion proof. S4 guidance reported two matching candidates, but explicit state and runtime model were not independently observed.

Fixed sources: [daily-advisory-session](https://github.com/yohi/justice/blob/v6.1.0/src/runtime/daily-advisory-session.ts), [daily-advisory-report](https://github.com/yohi/justice/blob/v6.1.0/src/runtime/daily-advisory-report.ts), [s4-plugin](https://github.com/yohi/justice/blob/v6.1.0/src/runtime/s4-plugin.ts), [R06](https://github.com/yohi/justice/blob/v6.1.0/src/core/s4-execution-identity.ts), [advisory-rpc](https://github.com/yohi/justice/blob/v6.1.0/src/runtime/advisory-rpc.ts), [advisory-tui](https://github.com/yohi/justice/blob/v6.1.0/src/runtime/advisory-tui.ts). Static inspection establishes existing coarse attribution and command/context behavior, not the precise real-host event order or availability of all required public Native fields.

## 2. Decisions and approaches

- D-01: P1 activity attribution, P2 S4 UX and P3 Native execution identity all in scope.
- D-02: All verified descendants, not only direct children; each edge must be independently established.
- D-03: Aggregate into root observation epoch, not auto-enable descendants.
- D-04: Shared read-only evidence collector and correlation; separate policy, baseline, resolution and lifecycle for Daily and S4. Separate duplicated collectors rejected due to inconsistent identity and maintenance. Always-on collection rejected (D-05); collect only for relevant active subscriptions.
- D-05: Independent opt-in windows; memory only, no new persistent storage.
- D-06: Adopt the integrated design direction; no execution or authority expansion.
- D-07: Two PRs: A delivers P2 and both documents; B delivers P1+P3, after A merges. One PR rejected due to breadth; three rejected because a standalone unconnected core has insufficient immediate user value. No separate documentation PR.

## 3. Invariants

Native First / Superpowers First / Default OFF / Advisory Only. Preserve Strict E1/E2/E3 and Production Opt-in HOLD, existing Native permissions, justice_review, V1 and existing Daily commands, S4 resolver/default RESTRICT/explicit IGNORE and multi-request limits (16 requests, 8192 guidance characters). No model override, dispatch, automatic retry/fallback, scheduler, DB, extra LLM, synthetic messages, private SDK/SQLite access, quota inference or new authority. S4 state is not authenticated authorization. Preserve formalVerdict UNKNOWN, ownerAuthorityStatus NOT_PROVEN, coverageCompleteness NOT_ESTABLISHED, trustLevel OBSERVED, taskBoundary UNKNOWN. GAP-03/04 declarative only; GAP-05 deferred. No new workspace isolation claim; explicit workspace-scoped location remains unsupported for new observation. Unknown/partial evidence must never authorize actions or promote coverage.

## 4. PR-A — S4 native TUI (P2)

Reuse existing server/TUI separation, RPC validation, route/location/dispose guards and paging, not another TUI package. Design choice: separate S4 RPC namespace `justice-s4-advisory`, method `execute`, existing RPC request shape `{command, sessionID, directory}`, strict allowlist of three S4 commands, result `{outcome: OK|REJECTED|UNAVAILABLE, text: string}`. Existing Daily RPC contract remains unchanged. Server owns state; TUI only displays it. Validate request shape, exact session ID, Native project and directory, unsupported workspace and generation before applying or showing results. No selected session -> reject without creating a session; Daily home `/justice-on` behavior unchanged. Invalid configuration or unreachable RPC -> honest UNAVAILABLE; no silent fallback or success toast. Preserve existing non-TUI command compatibility where the host exposes a distinct non-TUI route, using same server operations; do not register duplicate slash handlers or trigger both routes. If fixed public contract cannot separate routes, stop for Owner decision rather than silently breaking compatibility.

- `/justice-s4-on`: resolve existing S4 requests, commit activation only on valid current generation, return actual ON plus candidate counts (including unavailable), otherwise fixed reason. All unavailable requests may still be ON if valid activation; not an execution entitlement. Re-ON creates a new S4 generation. Failure cannot masquerade as success or revive stale activation.
- `/justice-s4-off`: idempotent OFF for verified session, no future guidance; reject/UNKNOWN on stale or unavailable response. `/justice-s4-status`: read-only bounded paged dialog, actual ON/OFF/UNAVAILABLE, version, advisory-only, per request status/reason, configured/recommended binding (provider/model/variant); no new LLM call and no queued status message on TUI path. PR-B adds observed execution identity; A must not imply observed models.
- Redact raw exceptions, prompts, tokens, absolute paths, environment variables; bound displayed identifiers, escape/control-character handling, reuse existing page budgeting. Failed/late response after navigation/dispose must not affect another Session. No automatic retry of mutations on ambiguous timeout.

## 5. PR-B — common observation (P1/P3)

Server-local collector, injected into separate Daily/S4 services; only subscribe if at least one feature has an active root. Each feature owns independent `(rootSessionId, generation)` and activation boundary, including concurrent opt-ins. S4 OFF cannot stop Daily, nor vice versa. Re-ON resets that feature's epoch; dispose clears observations. No backfill of activity before opt-in. No additions after OFF even if asynchronous reads finish later. Root Git baseline stays in Daily. New collector unavailable -> existing single-session observations where safe and UNKNOWN/LIMITED for descendant attribution, never a false positive. No fresh model calls.

### Native evidence and delayed correlation

First verify fixed public 2.3.2 SDK types and a bounded isolated Mock trace for hook lifecycle, parent delegation Tool Call child ID, child `parentID`, session location, message identity/model, ordering, terminal/cancel and continuation, and whether IDs refer to a fresh invocation or a resumed child. Existing R06 `correlateExecution` requires observed parent call naming child and observed matching child parent; model equality/Agent claims/time proximity are insufficient. Older spikes are historical, not proof of current contract. Only native structured fields can qualify. No text scraping. If SDK lacks the needed signals, record exact unavailable subset, stop affected feature and keep unrelated work eligible; do not invent fields.

An edge requires both Native observations plus exact project/directory and observed root/epoch membership, valid generation and unique nonconflicting invocation. Recursively verify every edge; reject cycles, conflicting/multiple owners, unresolved continuation or stale location. ParentID alone is insufficient. Tool BEFORE/AFTER use `(sourceSessionId, callId)` and generation; do not conflate identical call IDs in different sessions. Buffer only minimized typed events during relevant active windows, because parent task AFTER may expose child ID late. Pending evidence is not attributed; after verified edge attach only events captured inside that feature's epoch with proven invocation boundary. No attribution of old child history, no resurrecting expired epoch. Preserve capture ordering as observation order, not causal proof; parallel events may be unordered causally. Report while pending is incomplete; later report may improve if evidence arrives. Unknown/overflow/conflict remains conservative; no clearing an unrelated sticky foreign-activity or incomplete-evidence flag on unrelated correlation.

Proposed conservative implementation defaults (assistant decisions, adjustable in implementation only with documented Owner agreement if changed materially): maximum depth 16, descendants 128 per root epoch, pending normalized events 512 per epoch, native message reads at most 8 pages/256 messages per invocation; cap outstanding reads, no polling, use existing bounded hook/event capacities and existing RPC timeout. Overflow marks incomplete and prevents full attribution; no silent eviction used as evidence of absence. Keep root Plan selection under existing rules; child plan reads do not replace the root-selected Plan. Child independently ON overlapping same work area remains conservative UNKNOWN for ChangeSet (no implicit owner selection); per-root test display must not count same event twice. Unrelated or unproven activity retains existing conservative foreign/other-on semantics. Other-location evidence never becomes local attribution; incomplete workspace identity is not isolation proof.

### Daily projection

Root and verified descendant normalized TEST/WRITE events with source identity feed existing classification and Git comparison. Preserve baseline invalidation, HEAD change, buffer truncation, concurrent activity and all existing uncertainty checks. Git touched files are not proof of individual actor or exact authorship; attribute only within existing bounded semantics and proven scope. Keep report schema v3 compatibility using optional bounded provenance summaries; no raw logs. Show origin/coverage limitations; known RED/GREEN counts are observations, never TDD causal proof or AC satisfaction. GAP-01/02 may compare only with valid attribution; GAP-03/04 remain declarative. Unknown evidence must not erase unrelated root observations.

### S4 projection

Use R06 `correlateExecution` for requested/configured/recommended/selected/observed distinctions. Associate named request only when exact observed agent/call binding is unambiguous; ambiguous matches remain UNKNOWN (not guessed from equal model names). For each verified invocation show Native observed provider/model/variant only from observed messages in invocation window. Conflicting/missing evidence stays UNKNOWN; no claiming provider request correlation. Status read is nonmutating and does not invoke models. S4-only activation collects only identity/correlation evidence, no Daily Git/test content. Daily-only activity may carry source identity but must not enable S4 or generate guidance.

## 6. Acceptance and stop conditions

| AC | Evidence required | PR |
|---|---|---|
| AC-01 | Root opt-in observes verified child and grandchild; unrelated/ambiguous excluded | B |
| AC-02 | Valid root/descendant writes and Git delta yield bounded attribution; foreign/overlap/HEAD change retains UNKNOWN | B |
| AC-03 | Root/child/grandchild RED/GREEN counted once; delayed proof and identical cross-session call IDs exercised | B |
| AC-04 | Missing, conflicting, cross-location, cycle, limit, reuse, stale generation and canceled/incomplete invocation handled safely | B |
| AC-05 | Actual S4 ON/OFF Toast; invalid config/location, failure/race visible | A |
| AC-06 | S4 STATUS dialog, paging, no LLM/synthetic mutation | A |
| AC-07 | Observed Native model for exact correlated invocation; mismatch and ambiguity visible; Provider UNKNOWN | B |
| AC-08 | Four ON/OFF combinations, staggered opt-in, independent re-ON, dispose, no prior/after activity | A/B |
| AC-09 | Default OFF, permissions/Strict/V1/justice_review, existing commands/resolver preserved | A/B |
| AC-10 | Fixed 2.3.2 bounded isolated integration, including delayed child evidence, and SDD representative acceptance; distinguish Mock/real/NOT_VERIFIED | B (A native UX smoke) |

Run existing relevant tests, full test/typecheck/lint/build and CI for each authorized PR; evidence tied to tested HEAD, environment limitations explicit. No unapproved external model usage; credential exposure must be remediated/approved before affected Gateway use. Real LLM Pilot separate Owner authorization, no mandatory repeat of clamp. If required public signal is missing or ambiguity is unsafe, stop affected operation, document actual evidence and request decision (bounded advance/backlog/stop). No automatic repeated reviews or subsequent Task/PR/Merge/Release. One review and necessary bounded correction at each PR checkpoint if authorized. Completion is practical scoped functionality, not all legacy ACs or all findings cleared. Both PRs remain under explicit Owner execution approval; docs do not authorize execution.
