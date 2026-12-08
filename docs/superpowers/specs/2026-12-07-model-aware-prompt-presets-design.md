# Model-Aware Prompt Presets — Design

- Date: 2026-12-07
- Issue: [#451](https://github.com/yohi/justice/issues/451)
- Baseline: Justice v6.5.0, OpenCode V2.3.2 (`@opencode/plugin` 2.3.2), master `b312a9f8`
- Status: DRAFT, revision 3 (revision 2: review findings F-001 to F-004; revision 3: plan-review
  findings F-001, F-002, F-004, F-005).
- Implementation HOLD: approval of this design or of the implementation plan does not authorize any
  implementation. Pure-core work requires a separate explicit Human Owner approval. Phase 0 requires its
  own Owner approval. Runtime wiring and activation require a Phase 0 permission of `FULL` or
  `LIMITED_NO_WORKSPACE` and an explicit Owner approval.

## Intent

Users run Justice on finite subscription quotas (ChatGPT Plus, Claude Pro, Ollama Cloud Pro legacy).
Different models respond best to differently shaped instructions: principle-driven for GPT-6, structured
for Claude, tightly bounded for Kimi / GLM Flash / DeepSeek Flash. Justice should, once opted in, append a
short model-specific instruction preset to each primary request based on the model actually serving that
request, so that the total cost to a finished deliverable (quality, time, tokens, retries) improves without
the user picking prompts by hand when switching models.

## Goals

- G1: Deterministic, local preset resolution from the request's `Model.Ref` (`id`, `variant?`; `providerID` is observed but never a selection criterion).
- G2: Automatic application on the primary `context` hook after a single persistent opt-in.
- G3: Short, versioned, built-in presets with traceable rationale (source URL, reference date, revision).
- G4: Bounded added context, observable selection/non-application reason, default OFF.

## Non-goals

- OmO port, agent runtime, subagent dispatch, native model change, provider retry/fallback control.
- Any authority effect: Gate PASS, Strict Assurance, Human Owner authority, execution authorization.
- Quota retrieval, billing changes, external network access at runtime, additional LLM requests.
- User-defined preset text loaded from files (v1). Only enable/disable and per-preset disable are configurable.
- Covering every model; claims of token savings or quality improvement without measurement.

## Anti-goals (failure even if it "works")

- Applying a preset derived from S4 recommendations, native agent defaults, or profiles instead of the
  request's own model.
- Replacing, weakening, or contradicting Host prompt, AGENTS.md, Superpowers requirements, Human Owner
  instructions, or safety contracts. Presets only add guidance.
- Encouraging extra review/remediation loops or high-effort modes by default.
- Duplicated or stale preset text accumulating in a context.
- Any preset failure affecting normal OpenCode execution.

## Constraints

- AGENTS.md invariants: pure core (no `@opencode-ai/*` / `@opencode/*` imports in `src/core/**`),
  fail-open, immutable public state, JSON-only persistence (no new persistence is introduced here),
  one public tool (no new tool), redaction (no prompt text, absolute paths, or credentials in logs).
- Only public OpenCode V2.3.2 contracts. Type evidence (`SessionContext.model`, `.agent`) is not proof of
  Host call order, child-session behavior, retry/fallback behavior, or final provider request content.
- `SessionContext` (V2.3.2 `packages/plugin/src/promise/session.ts`) exposes `sessionID`, `model`,
  `system`, `messages`, `options`, `agent`, `tools`. It has no `kind` and no parent/child indicator, so the
  `context` hook cannot tell request paths apart at runtime from public fields.
- S4 model-config files (`justice.jsonc`) are validated as one strict layer and interact with legacy
  `options.s4` (`MIXED_FORMAT`). Preset configuration must therefore not live in those files, so neither
  feature's configuration can break the other.

## Approaches considered

1. **Independent hook (CHOSEN).** New `src/runtime/model-preset-plugin.ts` registered from
   `opencode-v2-plugin.ts` next to S4, with its own `session.hook("context")`. Independent of S4 ON/OFF
   and failure. Trade-off: no shared total budget with S4 guidance and Host-defined ordering between the
   two hooks; mitigated by a separate small preset cap. Chosen because presets are a few hundred
   characters, S4 behavior stays untouched (easier proof of AC-04), and migrating to approach 2 later is
   cheap.
2. **Single coordinated `context` hook.** Replace S4's hook registration with a coordinator pushing
   preset then S4 guidance under one combined cap. Guarantees order and total budget, but modifies S4
   registration and couples failure domains. Deferred unless the combined budget becomes a real problem.
3. **Piggyback on S4 per-session ON** (activation option A). Rejected by the Owner: requires per-session
   manual ON, conflicting with "no manual step after opt-in", and excludes non-S4 users.

## Decisions (Owner)

- Activation: independent persistent opt-in (option B), default OFF.
- Architecture: approach 1 (independent hook).
- Configuration location: plugin options (`opencode.json` Justice entry, `options.presets`), not the S4
  `justice.jsonc` files. Alternatives rejected: a dedicated `justice-presets.jsonc` (needs loader change)
  and co-location in `justice.jsonc` with separate lenient validation (touches S4 loader and legacy
  detection, weakening the AC-04 proof).

## Calls made by the designer (check while reading)

- C1: No runtime path classifier is added. Eligibility is decided per hook, not per request: the
  `context` hook is enabled only if Phase 0 shows every required path `PROVEN_SAFE` under the single
  safety criterion (see "Request path eligibility"). Child sessions are treated like any other path.
- C2: Visibility is delivered by passing an optional `presetSnapshot` provider into `registerS4Plugin`
  (additive option; existing behavior unchanged). If S4 or RPC is unavailable, only visibility is lost.
- C3: When presets are OFF or config is invalid, no hook is registered, but a lightweight state object
  still reports `DISABLED` / `CONFIG_INVALID` to the manager.
- C4: Config is read once at plugin registration; changes apply on Host restart.
- C5: The whole pushed text (marker line plus body) is capped at 1,500 characters, separate from and in
  addition to S4's 8,192-character guidance cap.

## Design

### Phase 0 — Host contract spike (gate for Phase 1 wiring)

Before wiring, observe on the isolated real Host 2.3.2 with a mock provider, using the existing
isolated-host procedure (no new verification infrastructure), and record the result under
`docs/spikes/`. Each observation is recorded as `PROVEN_SAFE`, `PROVEN_UNSAFE`, or `NOT_PROVEN`.
`NOT_PROVEN` means not observed, not that it is impossible. The spike is throwaway evidence, not product
code, and runs only after separate Owner approval.

Safety criterion (single definition used for every path): a path is `PROVEN_SAFE` only if, in every
observed final provider request of that path, the request contains either no Justice preset or exactly
one Justice preset that matches that request's own model. Whether the path reaches the `context` hook is
recorded as supporting evidence but is never sufficient on its own: a path that skips `context` can still
forward a previously built request carrying a preset for a different model (for example a fallback that
reuses the original request). A path whose behavior was not observed is `NOT_PROVEN`, never
`PROVEN_SAFE`.

Observations:

- O1: For a root primary request, `context` fires and its `model` equals the model in the provider request
  (including after `experimental.model.resolve` replaces it, if testable).
- O2: `system` is rebuilt for every request: a part pushed in one call is absent from the next call's
  `system`, so re-pushing per call does not accumulate.
- O3: For each path in the table below, the safety criterion above. For retry, fallback and model
  replacement, the observation explicitly checks that no preset for a different model reaches the final
  provider request.

Phase 0 observations are evidence for an enablement decision. They are not runtime conditions: the
runtime does not and cannot re-check them per request.

### Request path eligibility

| Path | Class | Required result |
| --- | --- | --- |
| Root primary request | Mandatory (O1/O2) | `PROVEN_SAFE` |
| Child (subagent) primary request | Non-identifiable | `PROVEN_SAFE` |
| Retry with same model | Non-identifiable | `PROVEN_SAFE` |
| Fallback / model replacement | Non-identifiable | `PROVEN_SAFE` |
| Session resume (after Host restart) | Non-identifiable | `PROVEN_SAFE` |
| Compaction | Non-identifiable (separate hook in the type map, but if it reaches `context` it cannot be told apart) | `PROVEN_SAFE` |
| Title | Non-identifiable (separate hook; `SessionTitle` lacks `agent`) | `PROVEN_SAFE` |
| Generate | Non-identifiable (separate hook in the type map) | `PROVEN_SAFE` |
| Workspace-scoped location | Identifiable at registration (`context.location.workspaceID`) | If not `PROVEN_SAFE`: no hook in that location, plugin state `UNSUPPORTED_PATH` |

Rules:

- Paths are never inferred from agent names, session ID formats, message content, or timing.
- No additional hook, path classifier, or verification infrastructure is introduced. A correlation hook
  (for example via `experimental.model.resolve`, which has `kind`) may be offered to the Owner as one
  option only after a HOLD; it is never the default.

Phase 1 permission values: `NOT_EVALUATED` (Phase 0 not run), `HOLD`, `LIMITED_NO_WORKSPACE`, `FULL`.
`NOT_EVALUATED` is not a failure; it blocks runtime wiring exactly like `HOLD` but is reported
separately. `HOLD` carries a reason: `UNSAFE` (some required result is `PROVEN_UNSAFE`) or `NOT_PROVEN`
(none unsafe, some `NOT_PROVEN`).

Determination, applied in this order (first matching rule wins):

1. Phase 0 not run → `NOT_EVALUATED`.
2. O1 or O2 is not `PROVEN_SAFE` → `HOLD`.
3. Any non-identifiable path is not `PROVEN_SAFE` → `HOLD`.
4. All of the above hold and the workspace path is not `PROVEN_SAFE` → `LIMITED_NO_WORKSPACE`.
5. Otherwise → `FULL`.

Owner rulings (2026-12-08): R-001 treats the native fallback path of fixed Host 2.3.2, which does not exist, as
`NOT_APPLICABLE` (not `PROVEN_SAFE`; not generalized to other Host versions or third-party fallbacks);
model replacement stays `PROVEN_SAFE`. R-002 sets the Phase 1 Permission to `LIMITED_NO_WORKSPACE`, so the
hook is never registered in a Workspace-scoped location. See `docs/spikes/2026-12-model-preset-context-hook.md`.

After `HOLD`, the Owner decides whether to accept an observed behavior, limit scope by another approved
means, or stop.

### Existing marker handling

Every pushed text starts with a marker line `[justice-model-preset id=<id> rev=<revision>]`. The hook
scans `event.system` text parts for Justice markers on every call, whether or not a candidate preset was
resolved.

With a candidate preset (resolution produced a winner that is not disabled):

| Found | Action | Decision state |
| --- | --- | --- |
| No marker | Push resolved preset | `APPLIED` |
| Only markers with the same id and revision as the candidate | Do not push | `DUPLICATE_SKIPPED` |
| Any marker with a different id or revision (stale preset) | Do not push; do not remove | `STALE_PRESET_DETECTED` |

Without a candidate (`NO_MATCH`, `PRESET_DISABLED`, `AMBIGUOUS`, `IDENTITY_UNAVAILABLE`):

| Found | Action | Decision state |
| --- | --- | --- |
| No marker | Nothing | The resolution state, `residualMarker` absent |
| Any Justice marker | Nothing pushed or removed | The resolution state, with `residualMarker: true` |

`STALE_PRESET_DETECTED` and `residualMarker: true` are anomalies, not safe outcomes. They mean context
reuse that O2 claimed does not happen. They are surfaced in the snapshot and are a reason to revisit the
Phase 0 evidence, and are never presented as a normal non-application. Host or other-plugin system parts
are never removed or replaced, including stale Justice markers.

### Phase 1 — Components

**Core (pure), `src/core/model-preset/`:**

- `registry.ts` — frozen built-in registry. Each preset:
  `{ id, revision, match: { exact?: ReadonlyArray<Identity>, family?: ReadonlyArray<FamilyIdentity> }, text, sources: ReadonlyArray<{ url, referencedAt, revision? }>, evidence: "model-specific" | "family" | "hypothesis" }`.
  Initial presets: GPT-6 family (Luna high/max), GPT-6.2 Sol, Claude Sonnet/Opus, Kimi K2.7 Code,
  GLM-5.3 Flash, DeepSeek V4.1 Flash. Text is Justice-authored; no third-party prompt is copied.
- `resolve.ts` — `resolvePreset(ref, registry, config) → Resolution` (see "Identity matching").
- `format.ts` — builds marker line plus body and measures `addedChars` (UTF-16 code units, as
  JavaScript `length`) and `addedBytes` (UTF-8).

#### Identity matching

Types:

- `Identity = { id: string; variant?: string }`. Matching is by model `id` only (Owner decision,
  2026-12-08): the Host-reported `providerID` is kept for observation and diagnostics, is never a selection
  criterion, and its absence never blocks resolution of a valid `id`.
- `FamilyIdentity = { id: string }`. A family is an explicit enumeration of model ids,
  not a pattern.

Comparison:

- Input is the request's public `Model.Ref` (`id`, `variant?`; any `providerID` is ignored).
- Strings are compared by exact, case-sensitive equality. No normalization (no trimming, case folding,
  alias expansion, prefix/suffix stripping, substring, or regular expression matching).
- Product or display names are not identities. Only provider/model IDs that OpenCode actually reports and
  that were confirmed during implementation planning are registered. Unconfirmed provider aliases are not
  registered.

Variant semantics:

- Exact entry with `variant`: matches only a request with that exact variant.
- Exact entry without `variant`: matches only a request with no variant.
  Host 2.3.2 always reports `variant: "default"`, so such an entry never matches a real request. Built-in
  presets therefore do not use it (they use Family entries). The resolver and `validateRegistry` still accept
  it as a defined, deliberately inert form; it is never treated as "any variant".
- Family entry: matches the listed `id` with any variant or none. Different providers that offer the same
  `id` receive the same preset. Ids that differ per provider are enumerated explicitly.
- Constraint: a provider can serve a different model under an identical `id`. A matching `id` does not
  authenticate the model or its provider; the `disabled` option is the mitigation.

Resolution order (first applicable step wins):

1. If config is not enabled → `DISABLED` (the hook is not registered in this case; shown for completeness).
2. Collect exact-tier matches over the full registry (disabled presets included).
   One → that preset is the winner (`matchBasis: "EXACT"`). More than one → `AMBIGUOUS`.
3. Only if no exact-tier match: collect family-tier matches the same way.
   One → winner (`matchBasis: "FAMILY"`). More than one → `AMBIGUOUS`.
4. No match in either tier → `NO_MATCH`.
5. If the winner is listed in `options.presets.disabled` → `PRESET_DISABLED`. No fallback to another
   preset or tier.
6. Otherwise → `APPLIED` candidate (then marker handling decides the final state).

An exact-tier match on preset A and a family-tier match on preset B is not ambiguous: A wins.

Registry validation and runtime ambiguity:

- Primary guarantee: registry validation (run at module load and enforced by unit tests) rejects two
  presets sharing an exact identity, two presets sharing a family identity, duplicate preset ids, any text
  over the cap, and identifiers outside the safe-id vocabulary. If validation fails at load, the plugin
  state is `ERROR` and no hook is registered.
- Defense in depth: the resolver still returns `AMBIGUOUS` when more than one same-tier match exists. With
  a valid registry this is unreachable; it is covered by a unit test with a deliberately invalid fixture.
  Both layers produce the same outcome (no-op), so their responsibilities do not conflict.

Every input identity therefore resolves to exactly one of `APPLIED` candidate, `NO_MATCH`, `AMBIGUOUS`, or
`PRESET_DISABLED`.

**Config** — plugin options, read from `context.options?.presets` in the V2 server plugin:

```jsonc
// opencode.json, Justice plugin entry options
"presets": { "enabled": true, "disabled": ["kimi-k2.7-code"] }
```

- Schema lives in core (`src/core/model-preset/config.ts`): `enabled: boolean`, `disabled: string[]`
  (bounded length, ids validated against the safe-id pattern; unknown ids are ignored and reported).
- Absent ⇒ OFF. Invalid block ⇒ presets OFF with reason `CONFIG_INVALID`. S4, its files, its loader and
  legacy `options.s4` handling are not read or modified by this feature.
- Host-level options precedence (global vs project `opencode.json`) is whatever OpenCode applies; Justice
  does not merge layers itself.
- Read once at plugin registration; changes apply on Host restart.

**Runtime, `src/runtime/model-preset-plugin.ts`:**

- `registerModelPresetPlugin(context, options)` registered from `opencode-v2-plugin.ts` in its own
  try/catch, independent of S4 and Daily. Returns `{ dispose, snapshotOf }`.
- Hook registration happens only when config is enabled, the registry is valid, and the location is not
  excluded by the Phase 1 permission (workspace, if limited). Otherwise only the state object exists (C3).
- `context` hook handler: read `event.model`; if it is missing or its fields fail the safe-id vocabulary
  → `IDENTITY_UNAVAILABLE`; otherwise resolve, apply marker handling, and push at most one text part.
  Any exception is swallowed (fail-open) and recorded as `ERROR`.
- After `dispose`, a `disposed` flag makes the handler a no-op even if the Host calls it late.
- Keeps an in-memory, bounded (last 64 sessions, LRU) map `sessionID → last decision`. No persistence,
  no prompt text stored.

**Coexistence with other plugins (MP-03):** Justice markers are handled as above. Other plugins' presets
are not identifiable via public contract, so users disable per preset or globally. No rewriting or
deletion of Host or other-plugin system parts.

#### Visibility (MP-05)

Snapshot types (exact helper names and TUI layout are left to the implementation plan):

```ts
type PresetPluginState =
  | "ENABLED" | "DISABLED" | "CONFIG_INVALID" | "UNSUPPORTED_PATH" | "ERROR";

type PresetDecisionState =
  | "NOT_OBSERVED"          // no context call observed for this session since registration
  | "APPLIED" | "DUPLICATE_SKIPPED" | "STALE_PRESET_DETECTED"
  | "NO_MATCH" | "AMBIGUOUS" | "PRESET_DISABLED"
  | "IDENTITY_UNAVAILABLE" | "ERROR";

type PresetSnapshot = Readonly<{
  plugin: PresetPluginState;
  enabled: boolean;
  lastDecision: Readonly<{
    state: PresetDecisionState;
    observedModel?: Readonly<{ providerID: string; id: string; variant?: string }>;
    presetId?: string;
    presetRevision?: string;
    matchBasis?: "EXACT" | "FAMILY";
    residualMarker?: true; // a Justice marker was present although no candidate was resolved
    addedChars: number;   // 0 unless APPLIED
    addedBytes: number;   // UTF-8, 0 unless APPLIED
  }>;
}>;

// Model Manager read response, optional field:
type PresetsView =
  | Readonly<{ status: "AVAILABLE"; snapshot: PresetSnapshot }>
  | Readonly<{ status: "UNAVAILABLE" }>;
```

Invariants:

- When the plugin is not `ENABLED`, `lastDecision.state` is `NOT_OBSERVED` and no model identity is
  reported. OFF does not guarantee any observation.
- Unobserved identity is never filled in from native agent configuration, S4 recommendations, or profiles.
- `lastDecision` is the last observed decision, labeled as such. It is not presented as the model
  currently executing.
- The snapshot is read-only and frozen. Identifiers follow the existing safe-id vocabulary and length
  limits (`s4IdSchema`: 1–256 chars, `^[A-Za-z0-9][A-Za-z0-9._:/-]*$`); a value that fails is omitted.
- No raw exception text, prompt or preset body, credentials, or absolute paths appear in the snapshot.
- The snapshot is fetched only after the manager's existing session/location validation succeeds, for the
  validated `sessionID`. It does not bypass that validation.
- Snapshot fetch or validation failure yields `PresetsView.status = "UNAVAILABLE"` and never fails the
  existing Model Manager `read` response.
- Size limit: if the read response with the `AVAILABLE` projection exceeds the existing manager bound,
  degrade to the `UNAVAILABLE` projection; if that still exceeds the bound, omit the `presets` field. A
  read response that was valid without presets never fails because of presets. If the read response
  fails the bound even without presets, the existing manager contract applies unchanged.
- The TUI shows the observed information: `providerID`, model `id`, `variant` (when present), preset id and
  revision, match basis, last decision state, `residualMarker` (when present), `addedChars` and
  `addedBytes`, labeled as the last observed decision. It is never presented as the currently executing
  model, the S4-recommended model, or the native configured model.
- The `presets` field is optional on the wire, so older server or TUI builds tolerate its absence; the TUI
  shows "unavailable" when it is missing.
- Where the manager already serves a fixed non-supported answer (for example `WORKSPACE_UNSUPPORTED`),
  preset visibility may be unavailable.
- No new RPC, tool, or slash command.

### Error handling

All registration, config load, resolution, and push paths are fail-open: on failure, presets are disabled
for that call/plugin and OpenCode proceeds unchanged. Nothing is logged that contains preset text, prompt
content, absolute paths, or credentials.

### Context budget

- `PRESET_MAX_CHARS = 1500` applies to the entire pushed text, marker line included. Registry validation
  enforces it; `addedChars` and `addedBytes` (UTF-8) are reported for each applied decision.
- Token counts are not obtainable from the public `context` hook; they are `NOT_MEASURED`. Token counts are
  never estimated from characters or bytes and reported as measured.
- S4's existing 8,192-character guidance cap is unchanged. The preset cap is a separate, additional
  allowance: the worst-case added context per request is up to 1,500 characters from presets plus S4's own
  limit. The S4 cap is not described as a combined cap.

### Testing

- Unit (core): resolution order; exact vs family; exact-over-family across presets; variant semantics
  (with, without, family any-variant); no normalization or fuzzy match; same id across different, unregistered and missing providers; same-tier
  ambiguity via invalid fixture; registry validation failures; `PRESET_DISABLED` without fallback; cap on
  whole text including marker; `addedChars` / `addedBytes` with multi-byte text; marker format.
- Unit (runtime, mocked context): OFF registers no hook but reports `DISABLED`; invalid config reports
  `CONFIG_INVALID`; `APPLIED` pushes exactly one part; same marker → `DUPLICATE_SKIPPED`; different
  marker → `STALE_PRESET_DETECTED` with nothing pushed or removed; a Justice marker with `NO_MATCH`,
  `PRESET_DISABLED`, `AMBIGUOUS` or `IDENTITY_UNAVAILABLE` → that state with `residualMarker: true`;
  missing/invalid `model` → `IDENTITY_UNAVAILABLE`; model switch between calls yields the new preset; context model differing from
  the S4-recommended or native agent model uses the context model; concurrent sessions do not leak
  decisions; dispose stops injection; thrown errors do not propagate; S4 hook registration unaffected;
  workspace location under limited permission registers no hook (`UNSUPPORTED_PATH`).
- Unit (lifecycle): OFF → ON → OFF across re-registration with changed options (emulating Host restart);
  resumed session (same `sessionID`, fresh registration) starts at `NOT_OBSERVED` and resolves from the
  new call's model.
- Unit (manager): snapshot provider throwing, returning oversized or invalid data, or absent → `read`
  still succeeds with `presets.status = "UNAVAILABLE"`; snapshot is not fetched when session validation
  fails; size-limit degradation order AVAILABLE → UNAVAILABLE → field omitted at the bound boundary.
- Config tests: valid/invalid `options.presets`; S4 tests and the S4 examples in `docs/configuration.md`
  pass unchanged (no S4 schema change).
- Real-Host evidence: Phase 0 spike record (paths per the eligibility table); after Phase 1, one
  isolated-Host run showing the preset in the mock provider request for a root primary call, and no preset
  where Phase 1 permission excludes the path.

### Evaluation method (AC-06)

Define in `docs/model-selection.md` a manual OFF/ON comparison on a fixed small Justice task per model:
record quality outcome, wall time, total tokens / quota usage where obtainable; unobtainable metrics are
`NOT_MEASURED`. Running the evaluation is not a completion gate for the feature, and no new benchmark
infrastructure is built.

### Documentation

- `docs/configuration.md`: `options.presets` plugin option, defaults, restart requirement.
- `docs/model-selection.md`: supported models, rationale dates, revision process, evaluation method, limits.
- SPEC.md: short normative section on the preset contract and safety boundaries.
- English first, then existing Japanese translations.

## Left to the builder

- Exact preset wording (within the per-family principles in issue #451 MP-02 and the cap).
- Exact identity lists for each preset, using only IDs confirmed during implementation planning.
- Manager wire field names, internal helper names, and TUI layout of the presets section.

## Acceptance mapping

| AC | Covered by |
| --- | --- |
| AC-01 | Identity matching rules; core resolution and registry validation tests |
| AC-02 | Phase 0 observations and eligibility table; post-implementation isolated-Host run; runtime test that the context model wins over S4/native models |
| AC-03 | Runtime and lifecycle tests: model switch, concurrency, OFF→ON→OFF, resume, dispose, duplicate and stale markers, unproven-path exclusion |
| AC-04 | Fail-open tests; manager `UNAVAILABLE` tests; no changes to S4/Daily/Strict paths; HOLD rules |
| AC-05 | No LLM/network calls; whole-text cap; `addedChars`/`addedBytes`; tokens `NOT_MEASURED`; decision states; default OFF |
| AC-06 | Evaluation method in `docs/model-selection.md` |
| AC-07 | Documentation updates and the four AGENTS.md verification commands at implementation time, with no unconditional exemption |

### Verification policy

The AGENTS.md rule applies unchanged: `bun run test`, `bun run typecheck`, `bun run lint` and
`bun run build` run fresh and pass with zero errors before completion. No pre-existing failure is
exempted by default. If an environment-caused failure blocks a command, only a task-scoped explicit
Human Owner exception may permit proceeding; even then, diagnostics are compared by identity (file, line,
code) against the base, not by count. Results are reported separately as `NOT_RUN`,
`PRE_EXISTING_FAILURE`, `NEW_FAILURE`, and `APPROVED_EXCEPTION`. Whether GitHub CI results may serve as the
verification venue is an Owner decision.

## Open items for the Owner

- After Phase 0: if HOLD is reached, choose between accepting an observed path behavior, limiting scope by
  another approved means (for example a correlation hook), or stopping.
- Approval to run Phase 0 itself (separate from this design approval).
- Approval to start pure-core work (plan Tasks 1–5), separate from plan approval.
- Whether GitHub CI results may serve as the verification venue, and any task-scoped verification
  exception.
