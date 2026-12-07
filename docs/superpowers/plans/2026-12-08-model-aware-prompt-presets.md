# Model-Aware Prompt Presets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Append a short, deterministic, model-specific preset to each eligible OpenCode V2 `context` request after a persistent default-OFF opt-in, with read-only visibility in the Model Manager.

**Architecture:** Pure resolution, registry, formatting and config parsing live in `src/core/model-preset/`. An independent runtime plugin owns its own `session.hook("context")`, registered from `opencode-v2-plugin.ts` beside S4, and exposes a frozen snapshot that S4's Model Manager reads through one additive optional option. Phase 0 (real-Host evidence) gates all runtime wiring.

**Tech Stack:** TypeScript (strict), Bun, Vitest 4, zod, OpenCode V2.3.2 plugin API (`@opencode/plugin` 2.3.2, type imports only).

**Spec:** `docs/superpowers/specs/2026-12-07-model-aware-prompt-presets-design.md` (revision 2)

## Global Constraints

- HOLD: Task 0 runs only after explicit Human Owner approval. Tasks 6–8 (runtime hook, visibility, wiring) start only after Task 0 records `FULL` or `LIMITED_NO_WORKSPACE` and the Owner approves. Tasks 1–5 (pure core) may run after plan approval without Task 0.
- `src/core/**` never imports `@opencode-ai/*` or `@opencode/*` (enforced by `tests/arch/core-no-opencode-imports.test.ts`).
- Fail-open everywhere: no preset failure may throw into the Host, S4, Daily, or the Model Manager `read`.
- Immutable public state: `readonly` / `ReadonlyArray` / `Object.freeze` on every returned value.
- No new persistence, RPC, tool, slash command, dependency, runtime network access, or LLM request.
- No change to S4 schema (`src/core/s4-model-config/schema.ts`), S4 loader, S4 guidance cap (`S4_MAX_GUIDANCE_CHARS = 8192`), or legacy `options.s4` handling.
- `PRESET_MAX_CHARS = 1500` applies to marker line + body (the whole pushed text).
- Marker line format, verbatim: `[justice-model-preset id=<id> rev=<revision>]`.
- Identifier vocabulary: reuse `s4IdSchema` from `src/core/s4-registry.ts` (1–256 chars, `^[A-Za-z0-9][A-Za-z0-9._:/-]*$`).
- Identity comparison: exact, case-sensitive string equality; no normalization, alias, substring, or regex matching.
- Token counts are never estimated; the only measures are `addedChars` (JS `length`) and `addedBytes` (UTF-8).
- Never log or snapshot preset text, prompt content, raw exception text, absolute paths, or credentials.
- Tests mock all I/O; no real disk in unit tests. Inspect private fields via `unknown` casts, never `any`.
- Verification inside `.devcontainer/` as root: `docker exec -u root -w /workspaces/justice <container> bun run test|typecheck|lint|build`. Local `typecheck` has 8 known pre-existing errors in `opencode-v2-plugin.ts` / `s4-plugin.ts` (SDK type mismatch); compare the count with master instead of treating them as regressions.
- Commits: Conventional Commits in Japanese, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Git runs on the host, never inside the devcontainer. Never commit to `master`.
- Docs: English first, then existing Japanese translations (`README.ja.md`, `docs/usage.ja.md` where affected).

## Review Focus

1. Host calls `context` with `event.model` missing `variant` vs. an empty-string `variant` — expected: empty string is a distinct identity that fails the safe-id vocabulary → `IDENTITY_UNAVAILABLE`, never matched as "no variant". (Task 2 test `treats empty variant as unavailable identity`.)
2. `event.system` contains a non-text part or a text part whose text merely contains `[justice-model-preset` mid-line — expected: only a part whose text starts with a full marker line counts. (Task 3 test `ignores marker-like text not at start`.)
3. Same `sessionID` hook calls interleave across two models concurrently — expected: each call resolves from its own `event.model`; snapshot holds the last completed decision. (Task 6 test `concurrent calls resolve from their own model`.)
4. `options.presets.disabled` with 10,000 entries or non-string items — expected: `CONFIG_INVALID`, presets OFF, no throw. (Task 4 test `rejects oversized disabled list`.)
5. Snapshot provider returns a value whose `observedModel.id` is 300 characters — expected: field omitted, `read` still `OK`. (Task 7 test `omits identifiers outside vocabulary`.)

---

### Task 0: Phase 0 Host contract spike (Owner-approved only)

**Files:**

- Create: `docs/spikes/2026-12-model-preset-context-hook.md`
- Temporary only (not committed): a throwaway spike plugin outside the repo.

**Interfaces:**

- Produces: a recorded `phase1Permission: "FULL" | "LIMITED_NO_WORKSPACE" | "HOLD"` consumed by Task 6 as the constant `MODEL_PRESET_PATH_PERMISSION`.

- [ ] **Step 1: Confirm Owner approval for Phase 0 is recorded in the conversation or issue #451. If absent, stop.**
- [ ] **Step 2: Start the isolated Host 2.3.2 with a mock provider** using the existing procedure (`env -i … --standalone`, temp XDG dirs, `OPENCODE_DISABLE_PROJECT_CONFIG=1`, plugin dir with `dist/` + minimal `package.json`). The spike plugin registers `session.hook("context")` and pushes a part with a unique per-call nonce, and logs `{ sessionID, model, agent, systemMarkerCount }` to a temp file (no prompt text).
- [ ] **Step 3: Record O1, O2 and each row of the spec's "Request path eligibility" table** as `PROVEN_SAFE` / `PROVEN_UNSAFE` / `NOT_PROVEN`, comparing the hook log with the mock provider access log (model in request, nonce present once, no prior nonce present).
- [ ] **Step 4: Derive `phase1Permission` by the spec's Phase 1 permission table** and write the spike document: environment, procedure summary, per-row result with evidence pointers (no absolute host paths), derived permission.
- [ ] **Step 5: Commit the spike document; if `HOLD`, stop and report to the Owner.**

```bash
git add docs/spikes/2026-12-model-preset-context-hook.md
git commit -m "docs: Model Preset 向け context hook の Phase 0 検証結果を記録"
```

---

### Task 1: Core types and registry validation

**Files:**

- Create: `src/core/model-preset/types.ts`
- Create: `src/core/model-preset/registry-validate.ts`
- Create: `src/core/model-preset/format.ts`
- Test: `tests/core/model-preset-registry-validate.test.ts`

**Interfaces:**

- Produces (`types.ts`):

```ts
export const PRESET_MAX_CHARS = 1500;
export type Identity = Readonly<{ providerID: string; id: string; variant?: string }>;
export type FamilyIdentity = Readonly<{ providerID: string; id: string }>;
export type PresetSource = Readonly<{ url: string; referencedAt: string; revision?: string }>;
export type PresetDefinition = Readonly<{
  id: string; revision: string;
  match: Readonly<{ exact?: ReadonlyArray<Identity>; family?: ReadonlyArray<FamilyIdentity> }>;
  text: string; sources: ReadonlyArray<PresetSource>;
  evidence: "model-specific" | "family" | "hypothesis";
}>;
export type PresetRegistry = ReadonlyArray<PresetDefinition>;
export type RegistryValidation = Readonly<{ ok: true } | { ok: false; error: "DUPLICATE_ID" | "DUPLICATE_EXACT" | "DUPLICATE_FAMILY" | "TEXT_TOO_LONG" | "INVALID_ID" | "EMPTY_MATCH" }>;
```

- Produces (`format.ts`, created here and extended in Task 3): `markerLine(def: Pick<PresetDefinition, "id" | "revision">): string` and `formatPresetText(def: Pick<PresetDefinition, "id" | "revision" | "text">): string` (marker line + `"\n"` + text).
- Produces (`registry-validate.ts`): `validateRegistry(registry: PresetRegistry): RegistryValidation`; `TEXT_TOO_LONG` is checked on `formatPresetText(def).length > PRESET_MAX_CHARS`.

- [ ] **Step 1: Write failing tests** in `tests/core/model-preset-registry-validate.test.ts`:
  - `accepts a valid two-preset registry` → `{ ok: true }`.
  - `rejects duplicate preset id` → `DUPLICATE_ID`.
  - `rejects the same exact identity in two presets` (same providerID/id/variant) → `DUPLICATE_EXACT`; same providerID/id with different variants → `{ ok: true }`.
  - `rejects the same family identity in two presets` → `DUPLICATE_FAMILY`.
  - `rejects text whose marker+body exceeds 1500 chars` (body length chosen so `markerLine(def).length + 1 + body.length === 1501`) → `TEXT_TOO_LONG`; `=== 1500` → ok.
  - `rejects ids outside s4IdSchema` (`" bad"`, 257 chars, `""` providerID, `""` variant) → `INVALID_ID`.
  - `rejects a preset with neither exact nor family entries` → `EMPTY_MATCH`.
- [ ] **Step 2: Run `bun run vitest run tests/core/model-preset-registry-validate.test.ts`** — expected FAIL (module not found).
- [ ] **Step 3: Implement `types.ts`, `markerLine` / `formatPresetText` in `format.ts`, and `validateRegistry`.** Validate every identifier field (`id`, `revision`, `providerID`, model `id`, `variant` when present) with `s4IdSchema.safeParse`.
- [ ] **Step 4: Run the test file** — expected PASS. Run `tests/arch/core-no-opencode-imports.test.ts` — PASS.
- [ ] **Step 5: Commit** — `feat: Model Preset の型と Registry 検証を追加`.

---

### Task 2: Resolver

**Files:**

- Create: `src/core/model-preset/resolve.ts`
- Test: `tests/core/model-preset-resolve.test.ts`

**Interfaces:**

- Consumes: `Identity`, `PresetDefinition`, `PresetRegistry` (Task 1).
- Produces:

```ts
export type ResolveConfig = Readonly<{ disabled: ReadonlySet<string> }>;
export type Resolution =
  | Readonly<{ state: "CANDIDATE"; preset: PresetDefinition; matchBasis: "EXACT" | "FAMILY" }>
  | Readonly<{ state: "NO_MATCH" | "AMBIGUOUS" | "IDENTITY_UNAVAILABLE" }>
  | Readonly<{ state: "PRESET_DISABLED"; presetId: string; matchBasis: "EXACT" | "FAMILY" }>;
export function resolvePreset(ref: unknown, registry: PresetRegistry, config: ResolveConfig): Resolution;
```

`ref` is `unknown` because the Host value is untrusted; the resolver validates it into an `Identity` (each field via `s4IdSchema`; `variant` absent or valid) or returns `IDENTITY_UNAVAILABLE`.

- [ ] **Step 1: Write failing tests** using a fixture registry `A` (exact `{p,"m1","high"}`, family `{p,"m2"}`) and `B` (exact `{p,"m2"}` without variant):
  - `exact variant match` → `{p,m1,high}` → CANDIDATE A, EXACT.
  - `exact entry without variant does not match a variant request` → `{p,m1}` → NO_MATCH; `{p,m2,"x"}` → CANDIDATE A, FAMILY (B's no-variant exact does not match variant `x`).
  - `exact beats family across presets` → `{p,m2}` → CANDIDATE B, EXACT.
  - `case-sensitive, no normalization` → `{p,"M1","high"}`, `{p," m1","high"}` → NO_MATCH / IDENTITY_UNAVAILABLE respectively.
  - `provider mismatch never matches` → `{q,m1,high}` → NO_MATCH.
  - `treats empty variant as unavailable identity` → `{p,m1,""}` → IDENTITY_UNAVAILABLE.
  - `missing or malformed ref` → `undefined`, `{}`, `{providerID:1,id:"m1"}` → IDENTITY_UNAVAILABLE.
  - `disabled winner does not fall back` → disabled `{"B"}`, `{p,m2}` → PRESET_DISABLED B EXACT (not A FAMILY).
  - `same-tier ambiguity via invalid fixture` → two presets with the same exact identity → AMBIGUOUS.
- [ ] **Step 2: Run the file** — expected FAIL.
- [ ] **Step 3: Implement `resolvePreset`** following the spec's "Resolution order" steps 2–6 exactly (collect exact-tier matches over the full registry including disabled presets; family tier only if exact tier empty; disabled check after winner selection).
- [ ] **Step 4: Run the file** — expected PASS.
- [ ] **Step 5: Commit** — `feat: Model Preset の決定論的 Resolver を追加`.

---

### Task 3: Marker scan and measurement

**Files:**

- Modify: `src/core/model-preset/format.ts` (created in Task 1)
- Test: `tests/core/model-preset-format.test.ts`

**Interfaces:**

- Consumes: `markerLine`, `formatPresetText` (Task 1).
- Produces:

```ts
export type MarkerScan = Readonly<{ kind: "NONE" } | { kind: "SAME" } | { kind: "STALE" }>;
export function scanMarkers(system: ReadonlyArray<unknown>, preset: Pick<PresetDefinition, "id" | "revision">): MarkerScan;
export function measure(text: string): Readonly<{ addedChars: number; addedBytes: number }>;
```

- [ ] **Step 1: Write failing tests:**
  - `formatPresetText starts with the exact marker line` → `"[justice-model-preset id=a rev=1]\nbody"`.
  - `scan NONE on empty or foreign parts` → `[]`, `[{type:"text",text:"hello"}]`, `[{type:"image"}]`, `[null]` → NONE.
  - `scan SAME for identical id and revision` → SAME.
  - `scan STALE for different revision or id` → STALE; when both SAME and a STALE part are present → STALE.
  - `ignores marker-like text not at start` → `"note [justice-model-preset id=a rev=1]"` → NONE.
  - `measure multi-byte` → `measure("é日")` → `{ addedChars: 2, addedBytes: 5 }`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** A part counts only if it is an object with `type === "text"`, string `text`, and the first line matches `^\[justice-model-preset id=([^ \]]+) rev=([^ \]]+)\]$`. Bytes via `new TextEncoder().encode(text).length`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat: Model Preset の Marker 判定と追加量計測を追加`.

---

### Task 4: Plugin option parsing

**Files:**

- Create: `src/core/model-preset/config.ts`
- Test: `tests/core/model-preset-config.test.ts`

**Interfaces:**

- Produces:

```ts
export const PRESET_DISABLED_MAX = 64;
export type PresetConfig =
  | Readonly<{ state: "DISABLED" }>
  | Readonly<{ state: "CONFIG_INVALID" }>
  | Readonly<{ state: "ENABLED"; disabled: ReadonlySet<string>; unknownDisabled: ReadonlyArray<string> }>;
export function parsePresetConfig(raw: unknown, knownIds: ReadonlySet<string>): PresetConfig;
```

- [ ] **Step 1: Write failing tests:**
  - `absent → DISABLED` (`undefined`).
  - `enabled false → DISABLED`; `{ enabled: true }` → ENABLED with empty sets.
  - `strict keys` → `{ enabled: true, extra: 1 }` → CONFIG_INVALID; `{ enabled: "yes" }` → CONFIG_INVALID; `null`, `[]` → CONFIG_INVALID.
  - `rejects oversized disabled list` → 65 entries → CONFIG_INVALID; non-string item → CONFIG_INVALID; id outside `s4IdSchema` → CONFIG_INVALID.
  - `unknown disabled ids are reported, not fatal` → `disabled: ["nope"]` → ENABLED, `unknownDisabled: ["nope"]`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement with `z.strictObject({ enabled: z.boolean(), disabled: z.array(s4IdSchema).max(PRESET_DISABLED_MAX).optional() })`** wrapped in `safeParse`; never throws.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat: Model Preset の plugin option 解析を追加`.

---

### Task 5: Built-in registry content

**Files:**

- Create: `src/core/model-preset/registry.ts`
- Test: `tests/core/model-preset-registry.test.ts`

**Interfaces:**

- Consumes: `PresetRegistry`, `validateRegistry` (Task 1).
- Produces: `export const BUILTIN_PRESETS: PresetRegistry` (deep-frozen) and `export const BUILTIN_PRESET_IDS: ReadonlySet<string>`.

Preset ids: `gpt-6`, `gpt-6.2-sol`, `claude`, `kimi-k2.7-code`, `glm-5.3-flash`, `deepseek-v4.1-flash`; each `revision: "1"`.

- [ ] **Step 1: Confirm identities.** For each family, list the provider/model IDs OpenCode actually reports (from the Host model catalog `context.model.list()` output or the OpenCode/models.dev catalog pinned to V2.3.2) and record them with the source in the commit message body. Register only confirmed IDs; omit a family whose IDs cannot be confirmed (note it in the Task 9 docs) rather than guessing.
- [ ] **Step 2: Write failing tests:** `builtin registry validates` (`validateRegistry(BUILTIN_PRESETS)` → ok); `every preset has at least one source with referencedAt "2026-12-07" or later`; `registry is deep-frozen` (`Object.isFrozen` on array, each preset, each `match` array); `ids match BUILTIN_PRESET_IDS`.
- [ ] **Step 3: Run** — FAIL.
- [ ] **Step 4: Author the six texts** (Justice-authored, no copied third-party prompt) following issue #451 MP-02 per-family principles and the spec anti-goals: add guidance only; never contradict Host/AGENTS.md/Superpowers/Owner instructions; never push extra review loops or high effort. Sources: the official URLs listed in issue #451 for that family, `referencedAt: "2026-12-07"`; `evidence: "hypothesis"` where no model-specific guide exists (GPT-6 Luna, Kimi K2.7, GLM-5.3 Flash, DeepSeek V4.1 Flash), `"model-specific"` for Claude Sonnet/Opus 5.5.
- [ ] **Step 5: Run** — PASS.
- [ ] **Step 6: Commit** — `feat: 組み込み Model Preset Registry を追加`.

---

### Task 6: Runtime plugin and context hook (requires Task 0 = FULL or LIMITED_NO_WORKSPACE)

**Files:**

- Create: `src/runtime/model-preset-plugin.ts`
- Test: `tests/runtime/model-preset-plugin.test.ts`

**Interfaces:**

- Consumes: Tasks 1–5.
- Produces:

```ts
export const MODEL_PRESET_PATH_PERMISSION: "FULL" | "LIMITED_NO_WORKSPACE"; // value from Task 0
export type PresetPluginState = "ENABLED" | "DISABLED" | "CONFIG_INVALID" | "UNSUPPORTED_PATH" | "ERROR";
export type PresetDecisionState = "NOT_OBSERVED" | "APPLIED" | "DUPLICATE_SKIPPED" | "STALE_PRESET_DETECTED"
  | "NO_MATCH" | "AMBIGUOUS" | "PRESET_DISABLED" | "IDENTITY_UNAVAILABLE" | "ERROR";
// PresetSnapshot: copy verbatim from the spec's "Visibility (MP-05)" type block.
export type PresetContextEvent = { readonly sessionID: string; readonly model: unknown; system: unknown[] };
export type ModelPresetPluginContext = Readonly<{
  options?: Readonly<Record<string, unknown>>;
  location: Readonly<{ workspaceID?: string }>;
  session: Readonly<{ hook(name: "context", cb: (event: PresetContextEvent) => Promise<void>): Promise<{ dispose(): Promise<void> | void }> }>;
}>;
export type ModelPresetPluginOptions = Readonly<{ registry?: PresetRegistry; permission?: "FULL" | "LIMITED_NO_WORKSPACE"; maxSessions?: number }>;
export type ModelPresetPlugin = Readonly<{ snapshotOf(sessionID: string): PresetSnapshot; dispose(): Promise<void> }>;
export function registerModelPresetPlugin(context: ModelPresetPluginContext, options?: ModelPresetPluginOptions): Promise<ModelPresetPlugin>;
```

Never rejects: any registration failure returns a plugin whose state is `ERROR` and whose `snapshotOf` works.

- [ ] **Step 1: Write failing tests** with a mock context capturing the hook callback:
  - `OFF registers no hook and reports DISABLED/NOT_OBSERVED`; invalid options → `CONFIG_INVALID`, no hook; registry failing validation (via `options.registry`) → `ERROR`, no hook.
  - `LIMITED_NO_WORKSPACE with workspaceID registers no hook` → `UNSUPPORTED_PATH`; `FULL` with workspaceID → hook registered.
  - `APPLIED pushes exactly one text part` whose text equals `formatPresetText(preset)`; snapshot has `presetId`, `presetRevision`, `matchBasis`, `addedChars`, `addedBytes` from `measure`.
  - `same marker → DUPLICATE_SKIPPED, nothing pushed`; `stale marker → STALE_PRESET_DETECTED, nothing pushed, system array length and contents unchanged`.
  - `missing model → IDENTITY_UNAVAILABLE`; `NO_MATCH` / `AMBIGUOUS` / `PRESET_DISABLED` recorded with `addedChars: 0`.
  - `context model wins over S4/native` → event model `{p,m1,high}` while context options also carry an `s4` block naming another model → preset for `m1`.
  - `model switch between calls yields the new preset`.
  - `concurrent calls resolve from their own model` (two sessions and two models via `Promise.all`; no cross-session leakage).
  - `LRU keeps at most maxSessions` (maxSessions 2, three sessions → oldest returns `NOT_OBSERVED`).
  - `throwing system.push is swallowed and recorded ERROR` (system array with a throwing `push`).
  - `dispose stops injection and disposes the hook registration` (late callback after dispose → no push).
  - `re-registration emulates restart OFF→ON→OFF` and `resume: same sessionID in fresh registration starts NOT_OBSERVED`.
  - `snapshot is deep-frozen and contains no preset text`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Parse config with `parsePresetConfig(context.options?.presets, BUILTIN_PRESET_IDS)`; map `Resolution` + `MarkerScan` to `PresetDecisionState` per the spec tables; LRU via a `Map` with delete-and-reinsert; `maxSessions` default 64; wrap the whole callback in `try/catch`.
- [ ] **Step 4: Run** — PASS. Run `tests/arch` — PASS.
- [ ] **Step 5: Commit** — `feat: 独立 context hook による Model Preset 適用を追加`.

---

### Task 7: Model Manager visibility

**Files:**

- Modify: `src/runtime/s4-model-config/manager-rpc.ts` (types near `ManagerProjection` ~L116; `ManagerDeps` ~L240; `read()` ~L503)
- Modify: `src/runtime/s4-plugin.ts` (`S4PluginOptions` ~L94; `createModelConfigManager` call ~L177)
- Modify: `src/runtime/s4-model-tui.ts` (`renderStatus` ~L459)
- Test: `tests/unit/s4-model-config-manager-rpc.test.ts`, `tests/runtime/s4-native-tui.test.ts` (or the existing `renderStatus` test file found via `grep -rn renderStatus tests`)

**Interfaces:**

- Consumes: `PresetSnapshot` (Task 6) — import the type only.
- Produces:
  - `ManagerProjection` read variant gains optional `presets?: PresetsView` with `type PresetsView = Readonly<{ status: "AVAILABLE"; snapshot: PresetSnapshot }> | Readonly<{ status: "UNAVAILABLE" }>`.
  - `ManagerDeps.presetSnapshot?: (sessionID: string) => unknown`.
  - `S4PluginOptions.presetSnapshot?: (sessionID: string) => unknown`, passed through to `createModelConfigManager`.
  - `sanitizePresetSnapshot(value: unknown): PresetSnapshot | undefined` in `manager-rpc.ts` (validates enums, identifiers via `s4IdSchema`, non-negative integer counts; drops invalid optional identifier fields; returns `undefined` if required fields are invalid).

- [ ] **Step 1: Write failing tests (manager):**
  - `read without presetSnapshot dep omits presets` (field absent; existing read assertions unchanged).
  - `read includes AVAILABLE snapshot` for a valid snapshot.
  - `throwing presetSnapshot yields UNAVAILABLE and read OK`; `non-object or invalid enum yields UNAVAILABLE`.
  - `omits identifiers outside vocabulary` (300-char `observedModel.id` → `observedModel` dropped, status AVAILABLE).
  - `presetSnapshot not called when session validation fails` (spy call count 0 on a rejected session).
  - `parseManagerResponse accepts read with and without presets`.
- [ ] **Step 2: Write failing tests (TUI):** `renderStatus shows Model Preset lines`: AVAILABLE → line `Model Preset: ENABLED last decision=APPLIED preset=claude rev=1 (EXACT) +<chars> chars/<bytes> bytes (last observed, not current execution)`; UNAVAILABLE or absent → `Model Preset: UNAVAILABLE`; DISABLED → `Model Preset: DISABLED`.
- [ ] **Step 3: Run both** — FAIL.
- [ ] **Step 4: Implement.** In `read()`, call `deps.presetSnapshot` only after the existing session validation and stale check, inside `try/catch`, then `sanitizePresetSnapshot`; include `presets` only when the dep exists. Keep the response under the existing `bounded()` limit (if the bounded check fails with presets, retry without presets as UNAVAILABLE).
- [ ] **Step 5: Run** the two files plus `tests/unit/s4-model-config-*.test.ts` and `tests/integration/opencode-v2-s4-*.test.ts` — PASS (S4 behavior unchanged).
- [ ] **Step 6: Commit** — `feat: Model Manager に Model Preset の read-only 表示を追加`.

---

### Task 8: V2 plugin wiring

**Files:**

- Modify: `src/opencode-v2-plugin.ts` (setup block ~L346–L382)
- Test: `tests/integration/opencode-v2-model-preset.test.ts`

**Interfaces:**

- Consumes: `registerModelPresetPlugin` (Task 6), `S4PluginOptions.presetSnapshot` (Task 7).

- [ ] **Step 1: Write failing integration tests** with the same mock-context style as `tests/integration/opencode-v2-s4-advisory.test.ts` (capture hooks by name; there will be two `context` callbacks when both S4 and presets are active):
  - `presets OFF by default: only S4's context hook is registered` (no `options.presets`).
  - `presets ON: a context call with a registered model receives exactly one preset part`, and S4 guidance publication still works in the same call when S4 is ON.
  - `preset registration failure leaves S4, Daily and justice_review registered` (force throw via a `session.hook` that throws only on the first call).
  - `cleanup disposes the preset plugin before S4` and tolerates its dispose throwing.
  - `Model Manager read exposes presets via the wired snapshot`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Register the preset plugin in its own `try/catch` before S4; pass `presetSnapshot: preset?.snapshotOf` into `registerS4Plugin` options; add its dispose to the cleanup chain in its own `try/catch`.
- [ ] **Step 4: Run** the new file and `tests/integration/opencode-v2-*.test.ts` — PASS.
- [ ] **Step 5: Commit** — `feat: V2 plugin に Model Preset を配線`.

---

### Task 9: Documentation and final verification

**Files:**

- Modify: `docs/configuration.md` (new section after "S4 model configuration": `options.presets`, default OFF, restart requirement, strict keys, `disabled` limit 64)
- Modify: `docs/model-selection.md` (supported presets with confirmed IDs and omitted families, rationale sources and reference dates, revision process, Phase 0 permission and excluded paths, evaluation method with `NOT_MEASURED`, limits)
- Modify: `SPEC.md` (short normative section: eligibility, marker, cap 1,500 separate from S4 8,192, no authority effects, fail-open, visibility invariants)
- Modify: Japanese counterparts only where they already exist (`README.ja.md` link line if `docs/model-selection.md` is referenced there).

- [ ] **Step 1: Write the docs** per the spec's Documentation and Evaluation sections. Preserve the S4 example markers in `docs/configuration.md` (`<!-- s4-model-config-example:* -->`).
- [ ] **Step 2: Run docs regression** — `bun run vitest run` filtered to tests that parse `docs/configuration.md` (`grep -rln "configuration.md" tests`) — PASS.
- [ ] **Step 3: Full verification in the devcontainer:** `bun run test`, `bun run typecheck` (error count equal to master's), `bun run lint` (0 errors), `bun run build` — record each result; report anything not runnable as NOT_RUN.
- [ ] **Step 4: Isolated-Host evidence (AC-02):** one run showing the preset in the mock provider request for a root primary call and absence for any path excluded by `MODEL_PRESET_PATH_PERMISSION`; append the result to the Task 0 spike document.
- [ ] **Step 5: Commit** — `docs: Model Preset の設定・適用範囲・評価方法を記載`.
