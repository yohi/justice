# Model-Aware Prompt Presets — Design

- Date: 2026-12-07
- Issue: [#451](https://github.com/yohi/justice/issues/451)
- Baseline: Justice v6.5.0, OpenCode V2.3.2 (`@opencode/plugin` 2.3.2), master `b312a9f8`
- Status: DRAFT (awaiting Human Owner approval)

## Intent

Users run Justice on finite subscription quotas (ChatGPT Plus, Claude Pro, Ollama Cloud Pro legacy).
Different models respond best to differently shaped instructions: principle-driven for GPT-6, structured
for Claude, tightly bounded for Kimi / GLM Flash / DeepSeek Flash. Justice should, once opted in, append a
short model-specific instruction preset to each primary request based on the model actually serving that
request, so that the total cost to a finished deliverable (quality, time, tokens, retries) improves without
the user picking prompts by hand when switching models.

## Goals

- G1: Deterministic, local preset resolution from the request's `Model.Ref` (`providerID`, `id`, `variant?`).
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

- C1: Subagent child sessions get presets on the same terms as primary sessions if Phase 0 proves the
  child's `context.model` matches its provider request; otherwise that path HOLDs. No per-request
  classifier or extra Host call is added.
- C2: Visibility is delivered by passing an optional `presetSnapshot` provider into `registerS4Plugin`
  (additive option; existing behavior unchanged). If S4 or RPC is unavailable, only visibility is lost.
- C3: When presets are OFF or config is invalid, no hook is registered, but a lightweight state object
  still reports `DISABLED` / `CONFIG_INVALID` to the manager.
- C4: Config is read once at plugin registration; changes apply on Host restart.
- C5: Per-preset text cap 1,500 characters, separate from S4's 8,192-character guidance cap.

## Design

### Phase 0 — Host contract spike (gate for Phase 1 wiring)

Before wiring, verify on the isolated real Host 2.3.2 with a mock provider (see existing isolated-host
procedure in the project knowledge) and record the result under `docs/spikes/`:

1. `context` hook fires for primary requests and the `model` it receives matches the provider request
   (including after `experimental.model.resolve` changes it, if testable).
2. Whether `context` fires for subagent child sessions, and with which `model` / `agent`.
3. Behavior on retry / fallback: is `context` re-invoked with a fresh `system` array, and with which model?
4. Whether `system` is rebuilt per request (so re-push each call is correct and does not accumulate).
5. `compaction`, `generate`, `title` do not go through the `context` hook.
6. Model switch mid-session: the next `context` call carries the new model.

Paths not proven are left disabled (no-op) in Phase 1; if (1) or (4) fails, the feature HOLDs and the
Owner decides. The spike is throwaway evidence, not product code.

### Phase 1 — Components

**Core (pure), `src/core/model-preset/`:**

- `registry.ts` — frozen built-in registry. Each preset:
  `{ id, revision, family, match: { exact?: ReadonlyArray<{ providerID?, id, variant? }>, familyIds?: ReadonlyArray<string> }, text, sources: ReadonlyArray<{ url, referencedAt, revision? }>, evidence: "model-specific" | "family" | "hypothesis" }`.
  Initial presets: GPT-6 family (Luna high/max), GPT-6.2 Sol, Claude Sonnet/Opus, Kimi K2.7 Code,
  GLM-5.3 Flash, DeepSeek V4.1 Flash. Each `text` ≤ `PRESET_MAX_CHARS` (1,500 chars; enforced by a test).
  Text is Justice-authored; no third-party prompt is copied.
- `resolve.ts` — `resolvePreset(ref, registry, config) → { state: "APPLIED", preset } | { state: "SKIPPED", reason }`.
  Order: exact model/variant match → explicit family id match → no-op. Matching is on exact normalized
  identifiers only (no substring/fuzzy matching, no guessing from unknown gateway aliases). Registry
  validation at module load (test-enforced) forbids two presets matching the same identity; at runtime an
  ambiguous result yields `SKIPPED: AMBIGUOUS`. Reasons: `DISABLED`, `NO_MATCH`, `AMBIGUOUS`,
  `PRESET_DISABLED`, `UNSUPPORTED_PATH`, `ERROR`.
- `format.ts` — wraps text with a fixed marker line, e.g.
  `[justice-model-preset id=<id> rev=<revision>]`, so duplicates in the same `system` array are detectable.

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
  try/catch, independent of S4 and Daily. Returns `{ dispose }`.
- If config is OFF or invalid, register no hook; keep only the state object for visibility (C3).
- Workspace-scoped locations: the hook does not depend on S4's `WORKSPACE_UNSUPPORTED` rule; whether the
  `context` model is trustworthy there is covered by Phase 0 like other paths.
- `context` hook handler: read `event.model`; skip paths not proven in Phase 0; resolve; if `APPLIED` and
  the marker is not already present in `event.system`, push one text part. Any exception is swallowed
  (fail-open) and recorded as `ERROR`.
- After `dispose`, a `disposed` flag makes the handler a no-op even if the Host calls it late.
- Keeps an in-memory, bounded (e.g. last 64 sessions, LRU) map `sessionID → last decision`
  `{ model ref, presetId?, revision?, reason, addedChars }`. No persistence, no prompt text stored.

**Coexistence with other plugins (MP-03):** if `event.system` already contains a Justice marker, skip.
Other plugins' presets are not identifiable via public contract, so users disable per preset or globally.
No rewriting or deletion of Host or other-plugin system parts.

**Visibility (MP-05):** extend the Model Manager `read` response with a `presets` section for the
requesting session: enabled flag, last observed model identity, preset id/revision, reason, added chars.
The plugin exposes a read-only `snapshotOf(sessionID)`; `opencode-v2-plugin.ts` registers the preset
plugin before S4 and passes it as the optional `presetSnapshot` option (C2). The `presets` field in the
read response is optional so server/TUI from different builds tolerate its absence; the TUI shows
"unavailable" when it is missing. No new RPC, tool, or slash command. Exact wire field names are the
builder's call, following the existing manager response style.

### Error handling

All registration, config load, resolution, and push paths are fail-open: on failure, presets are disabled
for that call/plugin and OpenCode proceeds unchanged. Nothing is logged that contains preset text, prompt
content, absolute paths, or credentials.

### Testing

- Unit (core): resolution order, exact vs family, variant handling, no fuzzy match, ambiguity, disabled
  list, per-preset char cap, registry uniqueness, marker format.
- Unit (runtime, mocked context): OFF registers nothing; APPLIED pushes exactly one part; duplicate marker
  is not re-pushed; model switch between calls yields the new preset; concurrent sessions do not leak
  decisions; dispose stops injection; thrown errors do not propagate; S4 hook registration unaffected.
- Config tests: valid/invalid `options.presets`; S4 tests and the S4 examples in `docs/configuration.md`
  pass unchanged (no S4 schema change).
- Real-Host evidence: Phase 0 spike record; after Phase 1, one isolated-Host run showing the preset in the
  mock provider request for a primary call and absence where unproven.

### Evaluation method (AC-06)

Define in `docs/model-selection.md` a manual OFF/ON comparison on a fixed small Justice task per model:
record quality outcome, wall time, total tokens / quota usage where obtainable; unobtainable metrics are
`NOT_MEASURED`. Running the evaluation is not a completion gate for the feature.

### Documentation

- `docs/configuration.md`: `options.presets` plugin option, defaults, restart requirement.
- `docs/model-selection.md`: supported models, rationale dates, revision process, evaluation method, limits.
- SPEC.md: short normative section on the preset contract and safety boundaries.
- English first, then existing Japanese translations.

## Left to the builder

- Exact preset wording (within the per-family principles in issue #451 MP-02 and the cap).
- Exact identifier lists for each family after checking the provider IDs OpenCode actually reports.
- Manager wire field names and TUI layout of the presets section.

## Acceptance mapping

AC-01 → core resolution tests. AC-02 → Phase 0 + post-implementation isolated-Host evidence.
AC-03 → runtime tests (switch, concurrency, dispose, duplicates). AC-04 → fail-open tests and no changes
to S4/Daily/Strict paths. AC-05 → no LLM/network calls, cap, visibility section, default OFF.
AC-06 → evaluation method doc. AC-07 → documentation updates and the four verification commands.
