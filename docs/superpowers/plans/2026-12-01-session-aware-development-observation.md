# Justice Session-aware Development Observation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver P2 in PR-A, then P1/P3 in PR-B, to make SDD observation and S4 operation useful without execution control.

**Architecture:** Existing server-owned S4 and Daily state remain independent; reuse Native RPC/TUI infrastructure. Add bounded shared read-only observation and per-feature epochs in B, retaining existing R06 correlation and Daily diagnostics.

**Tech Stack:** TypeScript, Bun, Vitest, Zod, OpenCode public SDK 2.3.2, Superpowers 7.0.2.

**Spec:** `docs/superpowers/specs/2026-12-01-session-aware-development-observation-design.md`

## Global Constraints

- Baseline v6.1.0 fixed source; at authorized start read AGENTS/repository instructions, actual master and clean worktree; pin target HEAD, reconcile changed paths before editing. Do not assume this static baseline is latest.
- Native First / Superpowers First / Default OFF / Advisory Only. Strict E1/E2/E3 / Production Opt-in HOLD; no permission changes, new dispatch/override/retry, DB, scheduler, extra LLM, raw secrets, synthetic messages or private SDK/SQLite.
- S4 resolver default RESTRICT, explicit IGNORE, 16 requests/8192 guidance characters; preserve V1, justice_review, five Daily commands and guarantee boundary per spec.
- One design and one plan carried in PR-A, no document-only PR. PR-A `feature/s4-native-tui` from authorized master; PR-B `feature/session-aware-observation` only after A merged and Owner approves B. Do not auto-merge/release or start next PR. Proposed names; verify uniqueness.
- No separate review loop per step: TDD and local verification within PR, one review plus bounded correction as needed, Owner checkpoint. External real LLM/Host changes require separate authorization; use isolated Mock only when execution scope permits. No repeated Pilot merely to clear findings.

## Review Focus

- Stale ON completion after OFF/re-ON/dispose and wrong selected Session (Task A1/A2).
- Unknown server response / duplicate slash route / narrow terminal (A2).
- Child Tool Call AFTER arrives after child activity; old resumed child history excluded (B1/B2).
- Duplicate call IDs across sessions, conflicting parent, cycle/limits and independent ON overlap (B2/B3).
- Model ambiguity, delayed read after OFF and Daily-only/S4-only isolation (B2/B4).

## PR-A — P2, independently usable UX

### Task A1: Server S4 command/RPC operations

Files:
- Modify: `src/runtime/s4-plugin.ts`, `src/opencode-v2-plugin.ts` (only if registration wiring requires it)
- Create: `src/runtime/s4-rpc.ts`
- Test: `tests/runtime/s4-rpc.test.ts`
- Modify related existing S4 tests (locate by imports at pinned HEAD).

Interfaces: `S4CommandName = 'justice-s4-on'|'justice-s4-off'|'justice-s4-status'`; `S4RpcRequest = Readonly<{command:S4CommandName;sessionID:string;directory:string}>`; `S4RpcResponse = Readonly<{outcome:'OK'|'REJECTED'|'UNAVAILABLE';text:string}>`; `parseS4RpcRequest(value:unknown): S4RpcRequest|null`, `parseS4RpcResponse(value:unknown): S4RpcResponse|null`. Internal operation `executeS4Command(request:S4RpcRequest):Promise<S4RpcResponse>` bound to existing service and Native context. `S4_RPC_DEFINITION` uses namespace `justice-s4-advisory`, `execute`, exact fields. Keep Daily definition unchanged.

- [ ] Add regression tests for strict request/response, extra fields, invalid identifier, invalid config/location/project/workspace, real activation versus failure and zero-candidate valid ON, independent session, repeated OFF, STATUS read only, stale ON after OFF/re-ON/dispose. Assert no stale success and no raw error leakage.
- [ ] Run `bun run test tests/runtime/s4-rpc.test.ts`; verify RED for missing/incorrect operations (not dependency/setup failure).
- [ ] Extract single server operation path from `registerS4Plugin`; share existing generation/validation and service resolution. Add RPC lifecycle/cleanup, bounded fixed response text and actual state reporting. Verify fixed SDK route registration before choosing compatibility adapter; if duplicate route cannot be avoided, record blocker and stop affected route. Preserve non-TUI compatibility where publicly supported. Never add a synthetic/status prompt.
- [ ] Run same test and existing S4 tests; expect PASS. Commit only A1 files.

### Task A2: Native S4 TUI and PR-A delivery

Files:
- Modify: `src/runtime/advisory-tui.ts`, `src/opencode-v2-tui.ts` if needed, `README.md`
- Test: `tests/runtime/s4-native-tui.test.ts` (new; retain existing Daily TUI tests)
- Include the two approved documents under `docs/superpowers/specs/` and `docs/superpowers/plans/` in PR-A.

Interfaces: consume `S4_RPC_DEFINITION` / parsers from A1; reuse existing UI helpers and route/generation guards, use `client.rpc` only for S4 (no session creation). Existing Daily `AdvisoryTuiPlugin` contract and RPC unchanged. TUI has no server state.

- [ ] Tests: three S4 commands registered exactly once, actual OK ON/OFF toast, REJECTED/UNAVAILABLE/timeout warning or error without retry, status dialog including all named requests and pagination, no selected session rejection, stale route/location/dispose suppresses old response, no prompt/synthetic/model call, Daily home creation and five commands unaffected.
- [ ] Run `bun run test tests/runtime/s4-native-tui.test.ts`; verify expected RED.
- [ ] Implement S4 command registration via existing TUI keymap and presentation helpers, bounded sanitized server text, paged status, explicit no-target behavior. Add README operation/limits. Validate against fixed 2.3.2 public types; duplicate command ambiguity is a blocker, not a second dispatch.
- [ ] Run focused and existing Daily/TUI tests, `bun run typecheck`, `bun run test`, `bun run lint`, `bun run build`. If authorized, fixed native isolated Mock smoke: three commands, no model requests during UI operations, visible failures, narrow terminal and existing Daily commands. Record actual results versus NOT_VERIFIED. Commit A2/doc changes.
- [ ] Push/create PR-A only when authorized. Record HEAD/CI results and AC-05/06, A portions of 08/09. Owner checkpoint: do not begin B or Release. If CI pending report it honestly.

## PR-B — P1 + P3, only on separately authorized post-A base

### Task B1: Native capability and bounded contract fixture

Files:
- Read: `src/opencode-v2-plugin.ts`, `src/runtime/daily-advisory-commands.ts`, `src/runtime/daily-advisory-session.ts`, `src/core/s4-execution-identity.ts`, existing Native adapter/spike files and pinned SDK declarations.
- Create: `tests/runtime/session-observation-native-contract.test.ts`, `docs/reports/session-observation-native-contract.md` (same PR-B, compact evidence not separate review).

Interfaces: proposed normalized port; verify concrete public SDK access before binding. `NativeSession = {id:string;parentId?:string;projectId:string;directory:string}`; `NativeEdge = {parentId:string;callId:string;childId:string}` with observed provenance only; `NativeModel = {provider:string;model:string;variant?:string}`; `NativeObservationPort` reads validated session and bounded invocation messages, emits minimized typed events. Exact SDK method/field names must come from actual fixed contract, not this normalized abstraction.

- [ ] Confirm real public tool BEFORE/AFTER, parent result child ID, child parentID/location, message provider/model/variant, invocation boundary, ordering, canceled/continued child, pagination. Use existing isolated Mock harness only within authorization; no raw payload or credentials in report. Distinguish static, Mock, observed and unavailable.
- [ ] Fixture tests pin validated observations and reject malformed/declared/foreign/unbounded data, missing evidence -> UNKNOWN, especially late edge and reused child. Execute `bun run test tests/runtime/session-observation-native-contract.test.ts`; report actual outcome. No fabricated adapter APIs. If required signal absent, stop affected B2/B3/B4 integration and seek scoped decision; P2 remains valid. If all required bounded signals established proceed within approved B scope.

### Task B2: Shared epoch-aware correlation and collection

Files:
- Create: `src/runtime/session-observation.ts`, `src/runtime/session-observation-native.ts`
- Modify: `src/opencode-v2-plugin.ts`
- Test: `tests/runtime/session-observation.test.ts`, B1 contract tests
- Reuse: `src/core/s4-execution-identity.ts` (no authority wiring).

Interfaces (normalized, no claim of SDK names): `Feature = 'DAILY'|'S4'`; `EpochKey = {feature:Feature;rootId:string;generation:number}`; `ObservationEvent = {sessionId:string;callId:string;phase:'BEFORE'|'AFTER';sequence:number;kind:'TEST'|'WRITE'|'DELEGATION'|'OTHER';data:unknown}` where `data` is validated minimized internal union, never raw payload; `SessionObservation` provides `start(key:EpochKey):void`, `stop(key:EpochKey):void`, `observe(event:ObservationEvent):void`, `confirmEdge(edge:NativeEdge):void`, `snapshot(key:EpochKey):ObservationSnapshot|null`, `dispose():void`. `ObservationSnapshot` contains immutable correlated events with source IDs, pending/incomplete flags, foreign/overlap flags and per-invocation Native evidence. Native collector attaches generation and invocation provenance at capture; no caller-provided source flag trusted. Feature-specific projections select only needed event kinds. Constructor accepts injected Native port and bounded limits from spec (depth16/descendants128/pending512/pages8/messages256 plus existing caps).

- [ ] Write tests: direct + grandchild, late edge attaches already captured within epoch, unresolved pending remains incomplete, parentID alone rejected, cross-location/conflicting/cyclic edges, same call ID different Session distinct, duplicate delivery dedup, resumed old child excluded, limits mark incomplete, unrelated activity flag remains, all four ON/OFF combinations and staggered windows, stale async completion after stop/restart/dispose ignored. Assert no collection when both OFF and S4-only does not retain Daily evidence.
- [ ] `bun run test tests/runtime/session-observation.test.ts`; verify expected RED.
- [ ] Implement shared bounded collector and recursive verification of each edge. Bind root location/generation and invocation window; hold pending only during eligible windows; resolve immutable snapshot conservatively; no backfill, no causality assumption, no unrestricted async reads/polling. Wire one collector per verified plugin location, dispose on cleanup, degrade when port unavailable.
- [ ] Run B1/B2 tests and typecheck; expect PASS; commit scoped files.

### Task B3: Daily Advisory integration

Files:
- Modify: `src/runtime/daily-advisory-session.ts`, `src/runtime/daily-advisory-commands.ts`, `src/runtime/daily-advisory-report.ts`, `src/opencode-v2-plugin.ts` as needed
- Test: `tests/runtime/daily-advisory-session.test.ts`, `tests/runtime/daily-advisory-commands.test.ts`, `tests/runtime/daily-advisory-report.test.ts`, `tests/runtime/session-aware-daily.test.ts` (new).

Interfaces: retain existing `AdvisorySessions` public internal lifecycle, add injected observation dependency; root `EpochSnapshot` may gain optional provenance/incomplete fields, event source session identity; `buildAdvisoryReport` retains v3 and existing guarantee fields. Consume B2 snapshot for exact Daily generation. Root Plan/Git ownership stays in Daily.

- [ ] Tests: verified descendant writes with valid Git delta -> bounded attribution/scope, child RED+GREEN/root GREEN -> red=1 green=2 counted once, child Plan cannot replace root Plan, report before/after delayed proof, genuinely foreign/unproven activity -> UNKNOWN, independent overlapping ON -> conservative UNKNOWN, changed HEAD/truncation/baseline failure remain UNKNOWN, root-only behavior and GAP-03/04/05 unchanged. Verify no S4 enablement.
- [ ] Run `bun run test tests/runtime/session-aware-daily.test.ts tests/runtime/daily-advisory-session.test.ts tests/runtime/daily-advisory-report.test.ts`; expected RED for new behavior.
- [ ] Adapt normalized observations into existing test classifier/write/Git/Plan logic, keep source identity and conservative flags. Do not suppress coarse foreign flags without replacement evidence; retain unknown reasons and provenance. Root baseline and independent lifecycle unchanged. No formal guarantee escalation.
- [ ] Run same plus commands regression; expect PASS; commit scoped files.

### Task B4: S4 execution identity and integrated delivery

Files:
- Modify: `src/runtime/s4-plugin.ts`, `src/runtime/s4-advisory.ts` if necessary, `src/core/s4-execution-identity.ts` only if needed for proven invocation context, `README.md`
- Test: `tests/core/s4-execution-identity.test.ts`, `tests/runtime/s4-rpc.test.ts`, `tests/runtime/session-aware-s4.test.ts` (new), B1–B3 tests.

Interfaces: consume B2 per-invocation evidence; reuse `correlateExecution(evidence:ExecutionEvidence):ExecutionIdentity` with observed native fields. Preserve requested/configured/recommended/selected/observed distinction. Extend PR-A status bounded text, not RPC envelope; Provider correlation always UNKNOWN absent direct proof.

- [ ] Tests: exact observed native parent call/child parentID and matching model -> DIRECT + MATCHING; mismatch -> visible nonmatch; missing/conflicting messages or ambiguous Request association -> UNKNOWN, declared models ignored, old resumed child metadata excluded. S4-only/Daily-only/both states, OFF/re-ON stale reads, no guidance to descendant via observation, no provider/LLM request from status. Existing resolver and R06 tests preserved.
- [ ] `bun run test tests/runtime/session-aware-s4.test.ts tests/core/s4-execution-identity.test.ts`; expected RED for new integration.
- [ ] Connect observation lifecycle on actual S4 state transition; project unambiguous named requests and invocation identities via R06; display bounded status extension. Preserve resolver behavior, permission/authority boundaries and no provider proof claim. Update README.
- [ ] Run focused tests then `bun run typecheck`, `bun run test`, `bun run lint`, `bun run build`; fixed SDK isolated Mock integration (authorized only) exercises A/B commands, root+child+grandchild, unrelated/ambiguous case, delayed evidence, independent OFF, no model calls from status. Capture results by exact tested HEAD. Real LLM representative use needs separate Owner authorization; no mandatory repeat of clamp, mark unrun NOT_VERIFIED. Commit scoped files.
- [ ] Push/create PR-B only within explicit authorization; document AC-01–10 and unresolved evidence, CI outcome; one bounded review/correction if authorized, then Owner checkpoint. Release/Merge not authorized by this plan.

## Coverage and execution checkpoint

A1/A2 implement AC-05/06 and A portion of 08/09; B1/B2 establish capability and AC-01/04/08/09; B3 implements AC-02/03/04; B4 implements AC-07/08/09/10 and integrated verification. All original guarantee limits and explicit non-goals remain. New Native capability remains a conditional gate, not an assumption. No tests or code executed by document author. Verify proposed new filenames and actual existing tests before edits; exact private SDK paths intentionally not invented. Stop upon authorized PR deliverable or blocker, report evidence and remaining risk; no next PR, release, Issue mutation, independent review loop or runtime changes without Owner approval.
