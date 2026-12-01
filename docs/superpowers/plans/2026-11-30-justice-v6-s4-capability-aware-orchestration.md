# Justice v6 S4 Capability-Aware Orchestration Implementation Plan

## 現行Checkpoint — 2026-12-01 JST（実装終了・Task 8限定成果）

本節は既存Taskの歴史的なPLANNED/BLOCKED/未承認表記に優先する現行の進捗記録。元の計画やACを削除しない。設計書の「現行Checkpoint」および [Issue #357](https://github.com/yohi/justice/issues/357) に限定受入範囲・ACごとの残余を記録した。

| Task | 状態 |
| --- | --- |
| 1 Native Runtime PoC | ACCEPTED_PARTIAL_AND_CLOSED |
| 2 Registry / 3 Resolver | OWNER_ACCEPTED_CI_PASS |
| 4 Protected Authority | ACCEPTED_PARTIAL_AND_CLOSED / DEFERRED |
| 5 Native Integration & Guidance | ACCEPTED_BOUNDED_COMPLETE_CI_PASS |
| 6 Execution Identity & Evidence | ACCEPTED_BOUNDED_COMPLETE（既存観測機構再利用） |
| 7 Integration & Regression | ACCEPTED_PARTIAL_AND_CLOSED |
| D-S4-07 Multi-Request | ACCEPTED_COMPLETE（実装）/ CI PASS / Mock Runtime BOUNDED |
| 8 Acceptance & Practical Value | PRACTICAL_PILOT_PARTIAL / CLOSED_WITH_LIMITATIONS |

実装・実証基点: `25e8951db9a7ff18931156a68f9ba3f37d52f740`、CI run 46451919213。実LLM PilotでS4 ONの親選択・実Implementerモデル一致・18/18テスト成功との報告。Reviewer未起動、OFF対照不成立、Assurance非退行とAC-09未確認。個別ACは設計書の現行評価表を参照（AC-06は通常利用、AC-07はNative/Assurance保全）。本記録は報告ベースであり、Evidence原本やテストを再実行していない。

追加実装、専用PoC/Pilot、独立レビューは既定の後続Taskとしない。限定Opt-inは候補、Default OFF維持。Protected Authority・Workspace対応は延期。Credential露出対応、Endpoint承認・課金確認、正式devcontainer全体検証、Assurance非退行の未確認事項を残す。既存Strict HOLDを維持。Merge/Release/Production導入・新たな実LLM利用は別途Owner承認が必要。

---

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or, if separately authorized, superpowers:subagent-driven-development. Steps use checkboxes. This document authorizes neither execution nor source changes; obtain the specific Owner approvals below first.

**Goal:** Determine what fixed-version Native and Superpowers already provide, then implement only Owner-approved, necessary capability-aware guidance without widening permissions or replacing Native execution.

**Architecture:** Approach A is the validation baseline; B is conditional, and C is on HOLD. Native subagents execute; Justice may provide pure registry/resolution and session-bounded deterministic guidance only after the corresponding evidence and authority boundaries exist. Configured, resolved, dispatched and observed identities remain separate.

**Tech Stack:** TypeScript, Bun, Vitest, OpenCode v2.3.2, `@opencode/plugin` 2.3.2, Superpowers v7.0.2, Justice v6.0.0.

**Spec:** `docs/superpowers/specs/2026-11-30-justice-v6-s4-capability-aware-orchestration-design.md` (including its existing uncommitted remediation). The Owner's current instruction conditionally adopts the design and authorizes this plan, superseding that historical document's approval-pending and plan-not-authorized status, not its technical constraints.

## Global Constraints

- Q1–Q6 = B/C/B/B/C/B; Superpowers First, OpenCode V2 Native First; Agent / Category / Model Profile are separate; Agent Compass is optional.
- Standard data plus user extensions/overrides; Owner-approved ordered model chains; no source-hardcoded real provider/model.
- Default OFF; explicit human Owner opt-in; no child ON propagation. Native independent behavior fail-open; S4's own unapproved actions fail-closed; Assurance unchanged.
- No independent orchestrator, session platform, OmO reimplementation, scheduler, workpool, task ledger, classification LLM, quota monitoring, benchmark automation, credential management, unconditional runtime fallback or multiple reviews.
- No public `justice_delegate` by default. Approach C needs independent Owner approval, a permitted public surface and proof of Native-equivalent contracts.
- No raw prompt, raw tool output or credentials newly persisted. Unknown is not success; no automatic re-execution of a task whose state is unknown.
- Task 1 is NOT authorized to run. Tasks 2–7 require a recorded post-Task-1 Owner decision and separate implementation authorization, including pure core. Task 8's real-LLM pilot additionally requires explicit authorization of provider, cost, credentials, network and environment.
- No automatic commit, push, PR update, review, deployment or continuation. Commit boundaries below are proposed only, each requiring separate Owner authorization.

## Review Focus

1. Agent-writable configuration impersonates Owner → Task 4 rejection checks.
2. Omitted variant differs from a named variant → Task 3 matching checks.
3. A candidate exists but no compatible preconfigured Native agent exists → Task 3 candidate-only check.
4. OFF races a retained hook or continued child → Tasks 4/7 acceptance checks.
5. Missing or mismatched observation masquerades as actual model → Task 6 evidence checks.

## Current Code and File Map

Existing facts, not promises of an integration surface:

| Path | Existing responsibility / seam |
| --- | --- |
| `src/opencode-v2-plugin.ts` | `createJusticeV2Plugin(deps: JusticeV2PluginDeps = {}): Plugin.Plugin`; `setup` registers review via `context.tool.transform`, then Daily and Advisory; cleanup disposes Advisory, Daily and review independently, catching failures. |
| `src/runtime/daily-advisory-commands.ts` | `registerAdvisoryService`; RPC, hook and disposal seams. RPC or TUI invocation is **not** proof of human authority. |
| `src/runtime/daily-advisory-session.ts` | Existing separate per-session Advisory state; not an S4 authorization store. |
| `src/runtime/daily-superpowers.ts` | `createDailyCoordinator(ports: DailyCoordinatorPorts): DailyCoordinator`; call/session observations and disposal; reuse only if evidence proves applicable, do not change Assurance. |
| `src/runtime/gate-loader.ts` | Existing gate config loading is not a trusted S4 owner config source. |
| `tests/runtime/daily-advisory-commands.test.ts` | Injected RPC/hooks/session/git fixtures and disposal failure tests; pattern only. |
| `tests/integration/opencode-v2-daily-advisory.test.ts` | Existing V2 integration regression seam. |
| `tests/helpers/mock-file-system.ts`, `tests/helpers/mock-notifier.ts` | Mock I/O; no repository Mock Provider harness was identified. |
| `.devcontainer/devcontainer.json`, `package.json` | Bun commands; container mounts workspace and runs `bun install` on creation, so creation itself needs authorization. |

Proposed new files below are **not existing APIs**. Their paths and contracts are planning decisions for the narrow pure-core branch, not evidence of an available runtime. Actual loader, activation, runtime integration and evidence adapters remain BLOCKED until their external contracts are established. Do not create placeholder files or modify the V2 entry just to satisfy this map.

## Dependencies and Owner Gates

`T1 → Owner checkpoint → {A: T8; B: T2 → T3; B: T4; (T3 + T4 + proven Native path) → T5 → T6 → T7 → T8}`. T4 may be investigated in parallel on paper, but no implementation without authorization. T6/T7 may be narrowed or omitted by Owner for the accepted B scope; no execution path before T4 safety boundary. A → T8 does not waive AC-02–04/06: record them unmet or separately seek Owner decision, never silently pass or delete them.

### Task 1: Native Capability Runtime PoC — PLANNED / NOT AUTHORIZED

**Goal:** Test Native model distribution before any Justice S4 implementation.
**Scope:** OpenCode 2.3.2, Superpowers 7.0.2, Justice 6.0.0; deterministic mock responses only. **Consumes:** spec §3.1 O1–O4/S1–S2 static evidence. **Produces:** redacted observation matrix and Owner checkpoint, not an implementation.
**Files:** no repository modification; use a newly created isolated temporary workspace after authorization. Existing S5 assets at `$HOME/.local/share/justice-e1/e1-20261123T120002Z-7766cb7a/fixtures/h3rt/` include `mock_provider.py`, `client.py`, `inner.sh`, `isolation-probe.sh`; `bin/h3rt-run.sh` is the old supervisor. Daily T6 assets are at `$HOME/.local/share/justice-pilot/20261127-231854/`: `bin/justice-t6-final-pilot.py`, `bin/t6-prepare-session.sh`, `t6/final-pilot-summary/summary.md`, `SHA256SUMS-final-pilot`.
**Preconditions:** explicit execution approval covering temporary root, isolated harness adaptation, artifact staging, network isolation, evidence retention and allowed processes; verify pinned artifacts and versions without installing or upgrading the daily environment. Never read, copy or inherit real credentials. The T6 artifact was built from `b390fc61...` and its package metadata says `4.0.0`; it is **not** verified Justice v6.0.0 and must not be substituted for the target baseline. The staged T6 skills include executing-plans, TDD and verification, not SDD; obtain a verified v7.0.2 SDD artifact separately. An existing repository `dist/` file is not by itself proof of its source or build identity.

#### Reuse assessment (read-only inspection, not this PoC's runtime evidence)

| Asset | Reuse | Required limitation / S4 adaptation |
| --- | --- | --- |
| S5 mock | OpenAI-compatible HTTP/SSE transport, loopback and tool-call encoding | `/v1/models` contains only `h3rt-mock`; `decide` is hardwired to `justice_review` through `execute`. Add fixed parent/worker/reviewer models, deterministic direct `subagent`/`skill` calls and child responses on a disposable copy. Strip `mock-reqN.json` and raw tool-message logging; retain only allowlisted metadata. |
| S5 client | `/api/session`, `/prompt`, `/permission`, `/message` patterns | Hardwired to one Justice review sequence and writes raw responses; copy only as a reference. Add strict location check, bounded pagination, child and event correlation, exact-case driver and metadata-only output; do not fall back to creating a location-less session. Do not auto-approve unknown permissions. |
| S5 `isolation-probe.sh` / `inner.sh` | Reference for fail-closed gate, separate namespaces and process cleanup | Old `inner.sh` refers to the old ROOT, workspace, config and artifact; old supervisor swaps its existing config. Do not run them unchanged or alter old assets. The probe includes external connection attempts and filesystem writes: run only inside an approved isolated sandbox with disposable mounts; adapt FD/path checks to the new paths. |
| T6 final runner | `Mock.decide`, `api`, `NoRedirect`, `read_all_messages` bounded pagination and metadata-only summaries; actual direct-tool SSE protocol | Fixed to old sessions, Owner package, workspace, artifact and Daily begin/finish workload. It is not a reusable S4 executable unchanged. The T6 scripted mock tests skill delivery, not autonomous LLM obedience or S4 subagents. |
| T6 prepare script | bwrap and `/api/skill`/session identity verification patterns | Fix identity/staging paths in a fresh copy; do not reuse existing evidence directories, session IDs or Owner package. |

The fixed OpenCode 2.3.2 [agent schema](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/config/agent.ts) uses `model` as a model selection, not a separate top-level agent variant field; the [selection schema](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/config/model.ts) supports `provider/model#variant`. The [Native subagent](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/core/src/tool/plugin/subagent.ts) is always background, emits `{sessionID,status:"running"}`, checks parent ownership for continuation, and has the explicit-model instruction conflict described in the spec. These are static observations, not runtime results.

#### Task 1 internal preparation and runbook

All commands in this subsection are **future commands, not executed during plan creation**. The abbreviated supervisor and extension contracts below are not existing files. In particular, this runbook is **not yet an end-to-end runnable script**: it requires the internal S4 fixture adaptation specified below. If the approved operator cannot complete or verify it within the Task 1 authorization, record NOT_VERIFIED and stop; do not substitute an unrestricted host or real provider.

1. **Identify and stage (future, after Owner GO).** Inputs: fixed OpenCode executable, verified Justice v6.0.0 package or staged artifact including its provenance/manifest, verified Superpowers v7.0.2 plugin and SDD skill, and S5/T6 reference scripts. Check hashes/version using `sha256sum "$HOME/.local/opt/opencode-v2-2.3.2/node_modules/@opencode/cli/bin/opencode.exe" "$HOME/.local/share/justice-pilot/20261127-231854/bin/justice-t6-final-pilot.py" "$HOME/.local/share/justice-pilot/20261127-231854/SHA256SUMS-final-pilot"`. Expected fixed hashes respectively `e6543f6e5c39c40971ba38afd1819ac852c29ac735b5a89065d3d148d47f27ad`, `bb4c2b32382f9305164b75f20c3320dff82c8daed5fa46eed51d18e243c962d0`, `afad25f4795780f4fbd1e97ecf66bcdf348a8c067e65811dd155b0a6990f5909`. Separately verify the v6 artifact and v7.0.2 SDD provenance; record only identity/digests. **STOP** on missing/mismatched provenance or any attempt to use the T6 artifact as v6.
2. **Create disposable area (future).** Under the Owner-approved temporary parent, `umask 077` and `R="$(mktemp -d /tmp/opencode/justice-s4.XXXXXXXX)"`; require a new directory, preserve `$R` and verify it resolves beneath `/tmp/opencode`. `mkdir -p "$R"/{home,config,data,state,cache,tmp,workspace,fixtures,evidence,artifacts}`. Copy the three S5 fixtures to `$R/fixtures` with `cp -p`, and stage verified versioned artifacts read-only; never copy old `xdg`, session database, credentials or evidence. Expected: distinct empty config/data/workspace/evidence. **STOP** on preexisting output, symlink/path escape or unexpected mounts.
3. **Adapt only disposable copies (future).** `$R/fixtures/mock_provider.py`: keep OpenAI-compatible streaming, bind `127.0.0.1`, replace catalog with `parent`, `worker`, `reviewer`, `unapproved` fixture IDs; enforce allowed request paths, exact dummy bearer, max request count and safe metadata log. Replace `decide` with separate case-indexed parent/child scripts; child returns a fixed terminal marker or only the isolated permission-denial probe. Do not persist request body, prompts, tool-result content or authorization headers. `$R/fixtures/client.py`: use T6 `api`/`NoRedirect`/`read_all_messages`; no raw response persistence, no location retry, no automatic arbitrary permission approval. Add a per-case output file containing only case, status, safe reason, hashed session/call IDs and observed model/provider/variant. `$R/fixtures/inner.sh`: remove references to the old fixed ROOT, config swap and original worktree; run only staged inputs and start/stop only child processes. Implement the supervisor inside `$R/fixtures` using the bwrap flags in step 5; do not run the original supervisor. **STOP** if adaptation cannot identify the host's actual tool schema or event source without guessing.
4. **Fixture setup (future).** In `$R/config/opencode/opencode.json`, use the S5 supervisor's `provider` OpenAI-compatible form, dummy key `h3rt-dummy-not-a-secret`, `baseURL` `http://127.0.0.1:18765/v1` and `model` `h3rt/parent`. Declare `parent`, `worker`, `reviewer`, `unapproved` in provider `models`, and worker/reviewer Native agents with `model` values `h3rt/worker#<fixture-variant>` and `h3rt/reviewer#<fixture-variant>`, respectively, plus an inheriting subagent without `model`. Declare only catalog-supported variants using the fixed-version provider schema. Set a restrictive test agent permission to deny a harmless isolated action; do not change Host permissions. Load only the verified Justice and Superpowers staged plugins. Verify effective `/api/config`, `/api/agent`, `/api/model` and `/api/skill` through the loopback API before dispatch; expected exact fixture entries and SDD version identity. If variant declaration, plugin entry, or deny syntax is rejected, record FAILED/NOT_VERIFIED and stop that case, not a guessed alternate.
5. **Isolation supervisor (future).** Derive from S5 `h3rt-run.sh` and T6 `t6-prepare-session.sh`: `timeout --kill-after=10 300 bwrap --die-with-parent --unshare-user --unshare-net --unshare-pid --unshare-ipc --new-session --ro-bind / / --tmpfs "$HOME" --tmpfs /tmp --tmpfs /run --tmpfs /var/snap --proc /proc --dev /dev --ro-bind "$HOME/.local/opt/opencode-v2-2.3.2" "$HOME/.local/opt/opencode-v2-2.3.2" --bind "$R" "$R" --chdir "$R/workspace" /usr/bin/env -i HOME="$R/home" XDG_CONFIG_HOME="$R/config" XDG_DATA_HOME="$R/data" XDG_STATE_HOME="$R/state" XDG_CACHE_HOME="$R/cache" TMPDIR="$R/tmp" PATH=/usr/bin:/bin R="$R" /bin/bash "$R/fixtures/inner.sh" </dev/null`. Before use, make staged artifacts/config/fixture scripts read-only in the namespace with subsequent `--ro-bind` mounts; add masking mounts for other host credential/socket locations not covered by tmpfs. Close inherited FDs >2. The displayed command is a **skeleton**, not a safe launch until these mounts and inside gate are present. Before starting any runtime, inside the namespace run `bash "$R/fixtures/isolation-probe.sh"` with `HOME_REAL` set to the masked home; require only `lo`, two external TCP failures, DNS failure, loopback success, no inherited external sockets/FDs and no credential paths. A probe's failure or nonzero command status is not a pass. **STOP** if any isolation assertion cannot be demonstrated.
6. **Start provider and Host (future, inside gated namespace only).** `python3 -I "$R/fixtures/mock_provider.py" 18765 "$R/evidence/mock.jsonl" &` and capture `$!` as `MOCK_PID`; then, with `OPENCODE_SERVER_PASSWORD` set to a fixed dummy and `OPENCODE_DISABLE_AUTOUPDATE=1 OPENCODE_DISABLE_CLAUDE_CODE=1 OPENCODE_DISABLE_PROJECT_CONFIG=1 OPENCODE_DISABLE_MODELS_FETCH=1`, run `"$HOME_REAL/.local/opt/opencode-v2-2.3.2/node_modules/@opencode/cli/bin/opencode.exe" serve --hostname 127.0.0.1 --port 18766 &` and capture `HOST_PID`. Ensure binary is mounted at that exact path; `HOME_REAL` here is the masked original path, not access to real HOME. Use T6's no-proxy/no-redirect Basic authentication and bound readiness deadline. Expected `/api/info` and active staged plugins; plugin active alone does not prove setup. **STOP** on bind failure, missing plugin, non-loopback endpoint or unexpected provider.
7. **Create parent and drive cases (future).** Adapted driver invocation contract: `python3 -I "$R/fixtures/client.py" http://127.0.0.1:18766 "$R/evidence" "$R/workspace" P1` (repeat separately for P2–P10; do not rerun unknown-state work). It must create `POST /api/session` with `{title,location:{directory:workspace}}`, verify the returned Session and location via `GET /api/session/{id}`, then send a synthetic fixed test request via `/api/session/{id}/prompt`. Scripted provider emits actual Native direct `subagent` calls using Host-advertised schema; it must distinguish parent vs child using message/tool-call identity rather than assuming HTTP request order. Preserve child IDs only in memory and persist hashes. Each case has a bounded deadline and request count; do not fabricate tool results. Expected: case-specific structured metadata below. **STOP** on ambiguous session, foreign location, unexpected action, or unapproved permission request. This invocation becomes usable only after step 3's adaptation; no such S4 driver exists yet.
8. **Readbacks and verdicts (future).** With bounded in-memory GET and complete pagination, check `/api/session/{id}`, `/api/session/{id}/message?order=asc&limit=100`, child session parent/location and Host event/notification source. Compare mock request `model` with Host assistant metadata; extract `variant` only if actually exposed, otherwise UNKNOWN. Record only per-case status, hashes and approved fixture IDs. Wrong parent/location, unauthorized switching, missing terminal/notification, or any ambiguity is FAILED or NOT_VERIFIED, never inferred success. Explicit model override tests require the Owner's explicit fixture model instruction. An S4 unapproved-model gate does not yet exist; demonstrate only Native behavior, not S4 enforcement.
9. **Stop and preserve (future).** In the supervisor's EXIT trap `kill -TERM "$HOST_PID" "$MOCK_PID"` only after verifying both are children in the isolated PID namespace, then `wait` for each; the enclosing `timeout`/bwrap tears down the namespace. Verify recorded namespace differs from Host and no process survives; never kill by executable name. Save the redacted matrix and input hashes under `$R/evidence`, no transcript or raw tool payload; preserve the old S5/T6 assets unchanged. No broad `rm` or automatic cleanup: retain/remove the temporary area only under the Owner's explicit retention instruction. Stop and report if process identity or deletion scope is uncertain.

- [ ] Record artifact hashes, version outputs, environment isolation and the fixed static sources linked in spec §3.1. Separate workspace, HOME, XDG config/data/cache/state, OpenCode storage, working directory and process environment. Deny external network at isolation boundary while permitting only the loopback mock; verify denial independently. Do not mount user home, credentials, daily storage or live repo writable. If these properties cannot be demonstrated, STOP before starting any runtime.
- [ ] Set up two distinct mock catalog models and variants, worker/reviewer Native agents, one agent with a restrictive permission, and a parent with a third model; record fixture definitions without secrets. Use distinct marker identifiers, not production model names. Provider returns a predetermined tool-call sequence followed by predetermined terminal responses; this tests wiring, not model reasoning or autonomous skill compliance.
- [ ] In isolated host, execute each row separately, record input identity, pre/post configuration, model request metadata, parent/child and call IDs, structured Host observation, mock request count, terminal status, and expected vs observed. Never infer actual model from configured data or generated text.

| ID | Action / expected observation | Negative case |
| --- | --- | --- |
| P1 | Start child with each agent, no override: request matches agent model and variant. | Unknown model/variant rejected or recorded NOT_VERIFIED, never silently matched. |
| P2 | Dispatch worker and reviewer agents: distinct observed request models. | Same configured `general` agent does not prove separation. |
| P3 | Invoke Native subagent, observe child parent ID and call ID. | Unrelated child/location is not correlated. |
| P4 | Load SDD and use scripted parent tool-call sequence corresponding to its worker/reviewer handoff; record actual dispatch and SDD instruction vs Native explicit-model conflict. | Mock script is not evidence of autonomous Skill compliance. |
| P5 | Restrictive agent attempts a disallowed action within isolated workspace; observe denial and compare effective permissions. | Any expanded permission → STOP affected path. |
| P6 | Continue existing child with same agent, then separately with another agent: compare model and parent identity to spec §6. | Wrong parent/session rejected; no silent new child. |
| P7 | Background invocation: observe returned identity, completion notification and terminal state. | Missing notification or cancellation completion is UNKNOWN. |
| P8 | Capture actual provider/model/variant from Host structured messages and mock endpoint, correlating session/call; distinguish selection from provider routing. | Missing variant or contradictory sources → UNKNOWN, not inferred. |
| P9 | Agent with no configured model: observe parent inheritance. | Never claim S4 safe explicit selection based on inherited parent. |
| P10 | Test explicit override only with an Owner-specified fixture model; compare with Native tool description and SDD instruction. | Without specific user model instruction do not supply override merely to satisfy SDD; record conflict. |

- [ ] Record results as `STATIC_ONLY`, `MOCK_OBSERVED`, `FAILED`, or `NOT_VERIFIED` per assertion, with sanitized source reference and evidence identifier. Preserve only minimum metadata; no prompt, raw tool output, credentials or private paths. Actual provider routing beyond mock remains NOT_VERIFIED. No real LLM quality, cost, latency or autonomous adherence claim.
- [ ] Stop on external request, real credential access, unexpected location/permission expansion, unbounded duplicate dispatch, inability to isolate, or uncertain side effects. Record failure separately from missing evidence. Stop processes using their recorded IDs; retain evidence only under the approved retention policy, without deleting unrelated files.
- [ ] Present checkpoint; do not proceed automatically.

**Owner checkpoint:** Native-only sufficient → omit B and proceed to T8 evaluation only if authorized; Native distribution works but Category lacking → select only needed B tasks; SDD connection alone fails → limited connection reconsideration; permission/session correlation fails → HOLD that path; inconclusive → NOT_VERIFIED and Owner decision; extra public tool needed → C remains HOLD until separately approved. Record scope, exclusions, SDD/Native instruction resolution, specific execution authorization and any unresolved AC. **Completion:** matrix and decision options delivered; no source commit.

### Task 2: Category / Model Profile Registry — CONDITIONAL PURE CORE

**Goal:** deterministic declarative data validation, no Native Agent registry copy.
**Depends:** T1 and explicit Owner selection/implementation approval; approved standard Category IDs and merge policy. If these remain unsettled, BLOCKED. **Consumes:** standard and user declarations plus a caller-supplied snapshot of Native agent IDs. **Produces:** validated immutable registry or diagnostics. **Scope:** no I/O, permission grants, runtime activation or Native mutation.

**Files:**
- Create: `src/core/s4-registry.ts`
- Test: `tests/core/s4-registry.test.ts`

**Interfaces (proposed, only after prerequisites):**
```ts
export type Category = Readonly<{ id: string; profile: string; enabled: boolean }>;
export type Candidate = Readonly<{ provider: string; model: string; variant?: string; billingRef: string }>;
export type Profile = Readonly<{ id: string; enabled: boolean; candidates: readonly Candidate[] }>;
export type Binding = Readonly<{ agent: string; category: string; nativeAgent: string }>;
export type WorkerBinding = Readonly<{ category: string; nativeAgent: string }>;
export type RegistryInput = Readonly<{ categories: readonly Category[]; profiles: readonly Profile[]; bindings: readonly Binding[]; workers: readonly WorkerBinding[] }>;
export type RegistryResult = { readonly ok: true; readonly value: RegistryInput } | { readonly ok: false; readonly errors: readonly ("DUPLICATE" | "UNKNOWN_REFERENCE" | "INVALID")[] };
export function validateRegistry(input: RegistryInput, nativeAgents: ReadonlySet<string>): RegistryResult;
```
Duplicates within a declaration layer are errors; approved user category replacement over a standard category is a separate explicit merge step, not a duplicate inside this input. Disabled entries remain disabled, never implicitly selected. Unknown profiles, categories and Native agents are rejected.

- [ ] **RED:** create the following test; fixture is intentionally empty except for the duplicate, so no runtime dependency:
```ts
import { expect, it } from "vitest";
import { validateRegistry } from "../../src/core/s4-registry";
it("rejects duplicate categories", () => {
  const c = { id: "review", profile: "p", enabled: true };
  const r = validateRegistry({ categories: [c, c], profiles: [], bindings: [], workers: [] }, new Set());
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.errors).toContain("DUPLICATE");
});
```
- [ ] Run `bun run vitest run tests/core/s4-registry.test.ts`; expected FAIL, missing module/export, not a fixture error.
- [ ] Implement the declared function and types; validate duplicate IDs and bindings, invalid empty identifiers/chains and unknown references; copy immutable snapshots. Add tests for unknown agent/profile/category, disabled entry, standard/user replacement and conflicts according to the approved merge contract. If merge contract is not approved, do not implement merge.
- [ ] Run the same command; expected all PASS. Refactor without changing behavior; rerun. **Test seam:** direct pure input, no disk. **Regression:** `bun run test` later in devcontainer. **Commit boundary:** this core and its tests only, subject to Owner approval. **Acceptance:** deterministic diagnostics and no Native mutation. **STOP:** schema, category names, merge rules or authorization unresolved.

### Task 3: Deterministic Model Resolution — CONDITIONAL PURE CORE

**Goal:** distinguish candidate presentation from executable matching. **Depends:** T2 plus Owner-approved policy and dispatch criteria; no runtime wiring. **Consumes:** validated declarations, explicit allowed set, catalog availability and verified preconfigured agent mapping. **Produces:** result below. Unknown availability is not available.

**Files:**
- Create: `src/core/s4-resolution.ts`
- Test: `tests/core/s4-resolution.test.ts`

**Interfaces (proposed):**
```ts
import type { Candidate } from "./s4-registry";
export type Resolution = Readonly<{ state: "UNAVAILABLE"; reason: "UNAPPROVED" | "VARIANT_MISMATCH" | "UNKNOWN_AVAILABILITY" | "NO_CANDIDATE" | "UNKNOWN_BINDING" }>
  | Readonly<{ state: "CANDIDATE_ONLY"; candidate: Candidate }>
  | Readonly<{ state: "EXECUTABLE"; candidate: Candidate; nativeAgent: string }>;
export type ResolutionInput = Readonly<{
  candidates: readonly Candidate[]; allowed: readonly Candidate[];
  availability: readonly Readonly<{ candidate: Candidate; state: "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN" }>[];
  bindings: readonly Readonly<{ candidate: Candidate; nativeAgent: string }>[];
  explicit?: Candidate;
}>;
export function resolveModel(input: ResolutionInput): Resolution;
```
Exact provider/model/variant equality including absent variant. `billingRef` must match the Owner-approved entry. Explicit input is checked alone and never substituted. A candidate requires trusted `AVAILABLE`, approval and binding before `EXECUTABLE`; `CANDIDATE_ONLY` is not dispatchable. Agent-only, category-only and combined lookup must first produce the correct chain/binding from T2; a missing or incompatible binding is unavailable, not a guessed agent. Known unavailable candidates may be skipped in order; unknown availability stops rather than guessing. No post-dispatch fallback.

- [ ] **RED:**
```ts
import { expect, it } from "vitest";
import { resolveModel } from "../../src/core/s4-resolution";
it("does not claim execution without a native binding", () => {
  const c = { provider: "mock", model: "worker", billingRef: "approved" };
  expect(resolveModel({ candidates: [c], allowed: [c], availability: [{ candidate: c, state: "AVAILABLE" }], bindings: [] }))
    .toEqual({ state: "CANDIDATE_ONLY", candidate: c });
});
```
- [ ] Run `bun run vitest run tests/core/s4-resolution.test.ts`; expected FAIL missing module/export.
- [ ] Implement signature; add table tests for agent/category/both lookup, explicit refusal, no variant versus named variant, ordering, unknown availability, all unavailable, unapproved billing and binding mismatch. No production model constants.
- [ ] Run the same command expecting PASS; refactor and rerun. **Test seam:** pure injected catalog/approval. **Regression:** T2 suite plus final commands. **Commit boundary:** resolution and tests only, separately authorized. **STOP:** no trusted availability source or binding evidence means candidate-only/UNAVAILABLE, not executable; if Owner policy cannot determine a case, BLOCK that branch.

### Task 4: Configuration & Authority Boundary — BLOCKED

**Goal:** define and prove an Owner-controlled upper bound and human-origin session activation, not merely parse configuration. **Depends:** checkpoint, explicit approval and an Owner-selected, demonstrably agent-unmodifiable authority source, authenticated human opt-in, safe session/location/revision scope and revocation semantics. **Consumes:** chosen trusted authority and Native session/location snapshots. **Produces:** a revocable, scoped authorization only after proof. No current exact API/signature is asserted.

**Candidate investigation, not adoption:** (1) Owner-provisioned immutable read-only artifact and protected launch channel, with provenance, revision and revocation verified; (2) Native authenticated human approval channel if fixed API proves identity and session binding. Existing Daily TUI/RPC verifies session and directory but expressly does not prove human approval; environment variables or agent-writable project files do not prove Owner authority. Do not select one by implementer discretion. Unknown billing/permissions refuse S4. Project/session may only narrow Owner allowance; Native independent operations are not gated.

**Files:** `src/opencode-v2-plugin.ts`, `src/runtime/daily-advisory-commands.ts` and `src/runtime/daily-advisory-session.ts` are inspection/reference only; no modification is authorized by their presence. Exact files, types, signatures, RED code and test seam must be fixed in an Owner-approved bounded plan amendment after evidence; they cannot truthfully be specified now.

- [ ] Before any code, document chosen provenance, tamper protection, authentication, atomic revision changes, expiry, restart/dispose, location and race behavior; obtain Owner decision and implementation approval. Otherwise HOLD.
- [ ] In the approved seam, write RED tests showing agent-generated/project configuration cannot grant model, spending or permissions; unauthenticated ON fails; stale revision, cross-location/session and child implicit ON fail; OFF blocks new guidance/resolution and S4 continuation even with a previously acquired handle; existing Native child is not cancelled or retried.
- [ ] Run the approved exact focused test command, verify failure for the asserted boundary, implement minimum boundary, rerun GREEN and test OFF/config-change/dispose races. A generic RPC result or chat text must not become authority. Regression includes existing Daily/Strict and V1 suites. **Commit boundary:** authority and tests alone, only with separate approval. **STOP:** any inability to prove human origin, immutable authority, safe application unit, revocation or spending/permission ceiling.

### Task 5: Native Agent Integration & Guidance — BLOCKED

**D-S4-05 Owner decision:** Initial MVPはAdvisory-onlyとして本Taskの決定的Guidanceを認可する。Task 4はPARTIAL受入・終了、D-S4-03/D-S4-04とProtected Authority ModeはBacklog。Owner Policyは非権威の利用者選択条件でありSession ON/OFFは人間認証ではない。Default OFF、Session分離、Native Permission維持、自動Dispatch・自動Model上書き禁止、Strict Assurance分離を必須とする。以下の旧Task 4依存・BLOCKED記載はProtected Authorityと実行経路の条件として残り、Advisory Guidance認可を取り消さない。AC-01〜09は設計書D-S4-05の限定を適用し、未成立部分をPASSにしない。

**Goal:** connect only the proven Native route and give deterministic, non-executing guidance. **Depends:** T1 proof, Owner acceptance of SDD vs Native instruction conflict, T3 where needed, T4 authorization and session isolation. **Consumes:** approved resolution and scoped authority; **produces:** short session-specific guidance, never an instruction to rewrite explicit model. Exact hook/type/signature and files are unresolved until T1 identifies a public supported surface.

- [ ] Under a separately approved amendment, write RED tests at the proven hook seam for Superpowers tier-to-approved-agent mapping, normal OpenCode usage, hidden/reasoned invalid profiles, OFF/no child propagation, and untouched Native subagent dispatch. Verify failure with the exact focused command recorded in that amendment.
- [ ] Implement minimal deterministic formatting and registration; no additional inference, public tool, scheduling, session creation or duplicated SDD task/review/ledger behavior. GREEN, refactor and rerun. Regression: plugin setup/cleanup, failed registration, Daily/Strict/V1. **Commit boundary:** adapter plus focused tests, subject to approval.
- [ ] **STOP:** no verified equivalent permission, parent/child attribution, continuation, cancellation or background behavior for the proposed route; unsafe location isolation; authority not established; only an internal API or `justice_delegate` can make it work. Hold only affected route, not Native.

### Task 6: Execution Identity & Evidence — CONDITIONAL / BLOCKED ADAPTER

**D-S4-07 B:** Multi-Request Advisory Guidance（複数の名前付きRequestを既存Resolverで個別解決し親Contextへ同時供給。親Agentが選択、自動Dispatch/Override/Fallback/公開Toolなし、単一Request互換、上限16 Request・8192文字）。設計は設計書§9のD-S4-07を参照。

**D-S4-06 B:** Advisory Locationは公開Session ID・Project ID・directoryの限定照合を維持し、明示的Workspace付きPlugin Locationは拒否する。Workspace不在や完全隔離は推定せず、WorkspaceサポートはHOLD。Task 6・7はAdvisory-onlyの観測・隔離Mock実証として認可され、Protected Authorityは引き続き延期する。

**Goal:** report only independently observable metadata without promoting Assurance. **Depends:** T5 for B; Host evidence source and correlation proof from T1. **Consumes:** configured, selected and trusted observations; **produces:** bounded immutable status; exact adapter signature remains BLOCKED pending observed payloads.

State vocabulary: `CONFIGURED`, `RESOLVED`, `DISPATCHED`, `RUNNING`, `COMPLETED`, `CANCELLED`, `FAILED`, `UNKNOWN`. Keep configured/selected/actual provider-model-variant separately; track Agent, Category, parent/child Session, call ID, status and pre-dispatch fallback reason where proven. Actual is UNKNOWN absent independently correlated Host/provider evidence; model text or config is not proof. A cancellation request is not cancellation completion.

- [ ] After source/payload contract and separate authorization are recorded, write RED tests for absent actual, mismatched call/session/location, partial variant, duplicate/out-of-order events, unknown terminal and cancellation request only. Run the exact focused command supplied by the approved amendment, verify expected failures, implement minimal projection, run GREEN, refactor and rerun.
- [ ] Verify no credential/raw prompt/raw output persistence and no change to formal verdict, Gate or HOLD. Regression existing Daily native evidence and plugin tests. **Files / signatures:** adapter and test paths cannot be responsibly fixed before the observed Host seam; specify in amendment. **Commit boundary:** evidence projection and tests, separately authorized. **STOP:** correlation or source authority unproven → UNKNOWN, no synthetic Actual.

### Task 7: Superpowers Integration & Regression Tests — CONDITIONAL

**Goal:** exercise new connection and safety contracts, not duplicate Native's own test suite. **Depends:** selected T2–T6 and their Owner-approved scope. **Consumes:** their actual interfaces and fixtures. **Produces:** bounded test evidence. Existing regression targets include `tests/integration/opencode-v2-daily-advisory.test.ts`, `tests/integration/opencode-v2-plugin-hooks.test.ts`, and `tests/runtime/daily-advisory-commands.test.ts`; exact new test files depend on approved integration seam.

- [ ] Write RED integration cases for native-only delegation, worker/reviewer model separation, category and agent+category within proven finite bindings, SDD handoff and normal OpenCode, owner approval, rejected model/variant/conflicts, OFF, continuation, permission and worktree/location isolation, plus no double execution after unknown result. Mark unobservable claims NOT_VERIFIED, not passing assertions.
- [ ] Run chosen focused `bun run vitest run <approved-test-file>` and verify intended failures; implement only missing approved connection, run GREEN; refactor and repeat. Verify pre-existing native route still works with S4 OFF and on failure. Execute full commands below only in authorized devcontainer. **Commit boundary:** integration tests plus their approved wiring, separately authorized. **STOP:** untrusted authority or unproven execution route; do not manufacture a mock that proves an unimplemented Host contract.

### Task 8: Acceptance & Practical Value — CONDITIONAL

**Goal:** report every original AC independently and compare Native-only with any approved B. **Depends:** checkpoint and applicable tests; Native-only may enter directly with separate authorization. **Consumes:** bounded mock evidence, explicit Owner decisions, and optionally a separately authorized pilot. **Produces:** AC ledger and Owner decision, not release approval.

- [ ] For each AC below record PASS, PARTIAL, BLOCKED or NOT_VERIFIED with evidence IDs, selected scope and unimplemented tasks. No AC is automatically waived when B is omitted.
- [ ] Before any real-LLM pilot obtain explicit Owner approval of provider/models, spending cap, credentials handling, external network, workspace and task dataset; compare A and B on the same representative task set, worker/reviewer split, quality assessment, elapsed time, cost, setup and Owner effort. Record limits and sample size. Without approval or measurable comparison AC-09 remains NOT_VERIFIED. No pre-measurement improvement claim.
- [ ] Present acceptance and residual gaps; no commit or rollout without separate approval. STOP on unexpected charge, secret exposure, unsafe action or unknown task state.

## AC-01–AC-09 Traceability

All refer to design §9. `T1 evidence` means the P-row metadata matrix, not a Vitest result. Conditional test paths are planned, not existing. Any T4–T7 new path must be fixed by approved amendment.

| AC | Tasks / test files | Validation and required evidence | Authorization / dependencies / completion |
| --- | --- | --- | --- |
| 01 | T1 P1/P3/P9, T7 existing `tests/integration/opencode-v2-plugin-hooks.test.ts` | Native child/session and actual mock request observation | T1 approval; Native-only possible; PASS only observed baseline, not configured model. |
| 02 | T1 P3/P5/P6/P8, T2–7; `tests/core/s4-registry.test.ts`, `tests/core/s4-resolution.test.ts`, approved integration test | Category-only and combined finite binding, permission and correlated actual model | B, F-001/F-002, authority and mapping; otherwise BLOCKED, not passed by pure tests. |
| 03 | T2/T7; `tests/core/s4-registry.test.ts` | standard, extension, override, disable, duplicate/unknown tests | B approval and Owner-approved definitions/merge; all required cases pass. |
| 04 | T3/T7; `tests/core/s4-resolution.test.ts` | ordered approved selection, variant mismatch, unavailable/unknown, no double dispatch | B approval and trusted availability; candidate-only is not executable PASS. |
| 05 | T1 P2/P4/P8, T5/T7; approved integration test | representative SDD handoff with separate actual worker/reviewer metadata and unchanged workflow | checkpoint accepts instruction conflict; mock proves scripted connection only; autonomous behavior remains unverified. |
| 06 | T5/T7; approved integration test | ordinary OpenCode, deterministic Category guidance and explicit parent choice | B, safe session hook + F-002; Native-only aliases do not establish Category guidance. |
| 07 | T1 P5–P7, T4/T5/T7; existing Daily integration/commands tests plus approved boundary test | OFF, collisions, continuation/cancel/dispose and cross-location; Native/Assurance regression | F-002 authority proof and implementation approval; missing race/permission evidence means PARTIAL/BLOCKED. |
| 08 | T1 P3/P8, T6/T7; approved evidence test | configured/selected/actual and UNKNOWN; redacted metadata/correlation | Native-only observable subset possible; full reporting conditional on T6; no assumed variant. |
| 09 | T8, no existing automated test | separately authorized comparable real-development pilot; model distribution, cost, quality, speed, config and Owner burden | real LLM/network/credentials/cost/environment approval; no pilot = NOT_VERIFIED. |

Omitting T2–T7 for A records AC-02/03/04/06 and any unsupported portions of 05/07/08 as unmet or NOT_VERIFIED; Owner must explicitly decide any acceptance-scope change, never silently relax design.

## Finding Disposition and STOP Conditions

- **F-001 PARTIALLY_RESOLVED:** T1 P3–P8/P10 tests public Native path, parent/child, continued child, permission, notification, actual identity and SDD instruction conflict. T5 starts only with applicable successful evidence and Owner acceptance. A can use Native agent configuration within observed constraints; arbitrary Agent+Category, unproven continuation/cancellation and any added route stay HOLD. C requires separate Owner approval and proven public equivalent contracts, not automatic adoption.
- **F-002 PARTIALLY_RESOLVED:** T4 requires Owner-only authority, integrity, human-origin ON, parent Session/Location/revision binding, no child ON, OFF/revocation/dispose races, and explicit model/variant/spending/permission ceilings. T5 cannot enable before T4 proves these. Advisory RPC is not approval. If source or safe scope is absent, S4 enabling/continuation stays HOLD; independent Native behavior remains unchanged.
- Cross-cutting STOP: unapproved changes or tests; unexpected environment access; trust ambiguity; stale configuration; unavailable actual identity; unavailable model/catalog; unsupported API; attempt to alter existing Strict E1/E2/E3 HOLD or Production Opt-in. Report rather than invent a workaround.

## Verification Commands and Completion

For a separately authorized implementation, run focused RED/GREEN commands in the devcontainer, then fresh final checks there:

```bash
bun run test
bun run typecheck
bun run lint
bun run build
```

Do not create/start a devcontainer or run these commands during planning. Its `postCreateCommand` installs dependencies and its workspace mount can modify host files. Planning validation is documentation consistency and `git diff --check` only.

Plan completion means the Owner can distinguish approved design from unproven runtime and unauthorized implementation. Implementation completion additionally requires explicit approved scope, applicable passing focused and full checks, evidence-backed AC statuses, and Owner acceptance of any outstanding gaps. This plan itself does not release a HOLD, trigger a review, execute T1 or authorize commits.
