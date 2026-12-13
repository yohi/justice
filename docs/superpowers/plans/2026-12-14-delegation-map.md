# Delegation Map / Delegation Policy Skill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Opt-in (default OFF) Justice guidance that tells the parent agent which Native agent fits each Superpowers role, plus a Justice-provided delegation policy skill, without touching S4 model guidance.

**Architecture:** A pure core module (`src/core/delegation-map/`) parses the `delegation` plugin option, maps four fixed roles to existing `justice.jsonc` Request IDs, classifies each target agent from `agent.list`, and renders a ≤1,200-char text block. A runtime module registers one `context` hook (root sessions only, only when the request exposes the `subagent` tool) and the `justice-delegation-policy` skill via `skill.transform`. Config is read through the existing S4 loader (`loadConfig` + `resolveConfig`), so Verified Root, Global/Project layering, Profile and Workspace rules are unchanged.

**Tech Stack:** TypeScript (strict), Bun, Vitest, zod v4, OpenCode V2 plugin API (`@opencode/plugin` 2.3.2 types; 2.5.1 runtime).

**Spec:** `docs/superpowers/specs/2026-12-14-delegation-map-design.md` (adopted 2026-12-14, L-1–L-5 applied)

## Global Constraints

- Default OFF: absent `delegation` or `enabled: false` registers no hook and no skill, and changes no existing output.
- The Map never shows model recommendations and never reads or writes S4 state; `src/core/s4-guidance.ts` and the S4 resolver are not modified.
- Map text ≤ 1,200 chars (`DELEGATION_MAP_MAX_CHARS = 1200`) for every accepted input, including 256-char Request and Agent IDs (`s4IdSchema` max). Omission follows spec §8 "Context 上限" (alt lines from the end, then whole primary lines from the last role; IDs are never cut or renamed).
- Role vocabulary is fixed: `explorer`, `implementer`, `task-reviewer`, `final-reviewer`.
- `roles` value: one Request ID or an array of 1–4 Request IDs (each must satisfy the existing `s4IdSchema`).
- Permission is always rendered `NOT_EVALUATED`; registration never claims runnability or permission.
- Not injected on: Child sessions, requests without `tools.subagent`, Workspace-scoped locations, `agent.list` failure, location mismatch, any failure of the spec §8 "Session / Location の検証" (record shape, session id, project id, workspace, directory, root), config read failure, `CONFIG_INVALID`, Verified Root rejection. A failed check never falls back to an existing snapshot.
- Runtime gate (spec §8 "Runtime 契約の成立条件"): D1 hook registration and wiring (T3 Step 3 hook part, T5, T7 D1 scenarios) proceed only when Task 1 records PASS for the root normal turn, the child turn, and each of compaction/title/generate. D2 skill registration (T4 registration part, T7 skill scenario) proceeds only when Task 1 records PASS for skill registration. Unobserved ≠ PASS. Work outside a held boundary (T2, T4 Steps 1–2 and the `parsePolicySkill`/`loadPolicySkill` code, T6 drafts that do not describe held features as available) may continue.
- Models: the Map never recommends a model. The Skill keeps SDD's explicit-model rule and the spec §8 priority (owner instruction → policy-compliant model → do not guess; ask the owner; omit `model` only with owner permission).
- Pure core (`src/core/**`) never imports `@opencode-ai/*` or `@opencode/*`. All runtime I/O is fail-open and never throws into the host.
- Public state is `readonly` / frozen. The only public tool remains `justice_review`. No persistence, RPC, TUI command, scheduler or ledger.
- Commands run in the devcontainer (`docker exec -u root -w /workspaces/justice <container> bun run …`). If the devcontainer fails for the known environment reason (no `@opencode/*` in the node_modules volume), run on the host after `bun install --frozen-lockfile` and report which environment was used. Git runs on the host only.

## Review Focus

- The session's location switches mid-session (OpenCode records `location-switched`): the next request must not reuse the old Map → T3 test `does not inject after the session location changes`.
- `justice.jsonc` is edited between two requests of one session: the second request must rebuild (re-read `agent.list`), never reuse the stale snapshot → T3 test `rebuilds the snapshot when the config revision changes`.
- A role points to a Request whose agent is neither set on the request nor on its category: render a line and do not throw → T2 test `renders a request without a configured agent`.
- `event.tools` is missing or not an object (older or unusual host payloads): no injection, no throw → T3 test `skips when tools is missing or malformed`.
- The skill file is missing from the installed package: the plugin still injects the Map, without the skill line → T4 test `omits the skill line when the policy skill is unavailable`.

---

### Task 1: Confirm the OpenCode 2.5.1 runtime contract (no product code)

**Files:**

- Create (throwaway, outside the repo): `/tmp/delegation-spike/` — a probe plugin and a run script adapted from `/tmp/gap05-spike/run.sh` (mock OpenAI-compatible provider `mock.mjs`, isolated `HOME`/`XDG_*`, `OPENCODE_DISABLE_PROJECT_CONFIG=1`, `--standalone`).
- Modify: `docs/superpowers/specs/2026-12-14-delegation-map-design.md` — add `## 15. 2.5.1 実機確認結果` (facts only).

**Interfaces:**

- Produces for T3/T4: a PASS / FAIL / INCONCLUSIVE verdict per path (spec §8 table) plus two decisions: (a) the identifier T3 uses for a root normal turn; (b) how often `agent.list` is re-read (cost per call). Unobserved is INCONCLUSIVE, never PASS.

- [ ] **Step 1: Write a probe plugin** (`/tmp/delegation-spike/plugin/index.js`, V2 `{ id, setup }` shape) that:
  - registers `session.hook("context", …)`, appending `{ sessionID, agent, toolNames: Object.keys(event.tools ?? {}), systemParts: event.system.length }` to a JSONL file;
  - registers `session.hook("compaction" | "title" | "generate", …)` and logs only the hook name;
  - on every context event calls `session.get({ sessionID })` and logs `parentID`, `projectID` and `location.directory`;
  - times 20 sequential `agent.list()` calls and logs the median in ms;
  - calls `skill.transform(d => d.add({ id: "probe-skill", name: "probe-skill", description: "probe", path: <absolute path of a real file>, content: "probe body" }))`.
- [ ] **Step 2: Run against the fixed 2.5.1 binary** (`~/.local/opt/opencode-v2-2.5.1/node_modules/.bin/opencode run --standalone --auto -m mock/m "go"`). The mock answers turn 1 with one `subagent` tool call (`agent: "general"`) and plain text afterwards. Define `general` as `mode: subagent` in the isolated config.
  Expected: JSONL lines for the root and child contexts; `mock.log` holds the request bodies.
- [ ] **Step 3: Check `probe-skill`.** Confirm the skill appears in the `skill` tool description or schema of the captured root request body, and that a `skill` call for it returns `probe body` (second mock scenario: the model calls `skill` with `id: "probe-skill"`).
- [ ] **Step 3a: Exercise the non-turn paths.**
  - Title: let the isolated config keep title generation on, so the first turn triggers a title request; check whether the probe's `context` log gains an entry without a matching root/child turn while the `title` hook fires.
  - Compaction: trigger one compaction in the isolated session (a session compaction command or API call available in 2.5.1). If no compaction can be triggered, mark it INCONCLUSIVE for observation.
  - Generate: call `session.generate` from the probe plugin if the 2.5.1 plugin API exposes it. Otherwise mark it INCONCLUSIVE for observation.
  - Source inspection is an accepted alternative for any INCONCLUSIVE observation: cite the OpenCode source at the tag matching 2.5.1 (file and line) showing that the path dispatches only its own hook (`compaction` / `title` / `generate`) and not `context`, or that the `context` event carries a field that identifies the path. Without such a citation the path stays INCONCLUSIVE.
- [ ] **Step 4: Record facts in spec §15:**
  - context fields present;
  - whether `tools` contains `subagent` for `build` (root) and for the child;
  - whether `parentID` distinguishes root from child;
  - which other hooks fired;
  - the median `agent.list` latency;
  - the skill-list and skill-load result;
  - the verdict table (spec §8): root normal turn, child turn, compaction, title, generate, skill registration — each PASS / FAIL / INCONCLUSIVE, with the evidence (observation or source citation);
  - decision (a): if `context` fired only for root and child agent turns, the hook name plus the §8 session checks is the identifier. Otherwise record the extra discriminator (e.g. an event field) that T3 must apply, and treat anything unidentifiable as no-inject;
  - decision (b): re-read `agent.list` on every injected request if the median is ≤ 20 ms; otherwise only on session start and on config-revision change (spec R-7 stays as residual).

  No absolute host paths or credentials go into the spec.
- [ ] **Step 4a: Apply the gate.** If any D1 path is not PASS, mark D1 runtime work (T3 hook registration, T5, T7 D1 scenarios) as HOLD. If skill registration is not PASS, mark D2 registration (T4 Steps 3–5 registration part, T7 Step 2 (iii)) as HOLD. Continue only with work outside the held boundaries, then stop at a Human Owner checkpoint that reports the verdicts. Do not weaken a check to get past the gate.
- [ ] **Step 5: Commit**

```bash
git add docs/superpowers/specs/2026-12-14-delegation-map-design.md
git commit -m "docs: Delegation Map の 2.5.1 実機契約確認結果を記録"
```

### Task 2: Pure core — options, entries, rendering

**Files:**

- Create: `src/core/delegation-map/options.ts`, `src/core/delegation-map/map.ts`
- Test: `tests/core/delegation-map/options.test.ts`, `tests/core/delegation-map/map.test.ts`

**Interfaces:**

- Produces:
  - `DELEGATION_ROLES: readonly ["explorer", "implementer", "task-reviewer", "final-reviewer"]`; `type DelegationRole`
  - `type DelegationOptions = Readonly<{ state: "DISABLED" }> | Readonly<{ state: "CONFIG_INVALID" }> | Readonly<{ state: "ENABLED"; roles: ReadonlyMap<DelegationRole, readonly string[]> }>`
  - `parseDelegationOptions(raw: unknown): DelegationOptions` (never throws)
  - `type AgentMode = "subagent" | "all" | "primary"`; `type AgentListing = ReadonlyMap<string, AgentMode>`
  - `type Registration = "REGISTERED_ELIGIBLE" | "REGISTERED_PRIMARY_ONLY" | "NOT_REGISTERED"`
  - `type DelegationCandidate = Readonly<{ requestId: string; agent?: string; registration?: Registration }>` (`agent`/`registration` absent ⇔ no agent configured)
  - `type DelegationEntry = Readonly<{ role: DelegationRole; candidates: readonly DelegationCandidate[] }>` (empty ⇔ `NO_MAPPING`)
  - `type MapRequest = Readonly<{ agent?: string; category?: string }>`
  - `buildDelegationEntries(input: Readonly<{ roles: ReadonlyMap<DelegationRole, readonly string[]>; requests: ReadonlyMap<string, MapRequest>; categoryAgents: ReadonlyMap<string, string | undefined>; agents: AgentListing }>): Readonly<{ ok: true; entries: readonly DelegationEntry[] }> | Readonly<{ ok: false; reason: "CONFIG_INVALID" }>`
  - `DELEGATION_MAP_MAX_CHARS = 1200`; `DELEGATION_MARKER = "[justice-delegation-map rev=1]"`
  - `renderDelegationMap(entries: readonly DelegationEntry[], opts: Readonly<{ skillAvailable: boolean }>): string`
  - `hasDelegationMarker(system: ReadonlyArray<unknown>): boolean`

- [ ] **Step 1: Write failing tests** in `options.test.ts`:
  - `undefined → DISABLED`; `{ enabled: false } → DISABLED`; `{ enabled: true } → ENABLED` with an empty `roles` map.
  - `{ enabled: true, roles: { "task-reviewer": "reviewer", implementer: ["implementer", "mechanical"] } }` → roles map `task-reviewer → ["reviewer"]`, `implementer → ["implementer","mechanical"]`.
  - `CONFIG_INVALID` for: `enabled: "yes"`; extra key `{ enabled: true, foo: 1 }`; unknown role `{ roles: { planner: "x" } }`; empty array; array of 5; an ID failing `s4IdSchema`.
- [ ] **Step 2: Write failing tests** in `map.test.ts` (fixtures: requests `explorer→{agent:"freedom/meyrin"}`, `implementer→{category:"implementation"}`, `reviewer→{agent:"freedom/andrew"}`, `orphan→{category:"none"}`; categoryAgents `implementation→"freedom/kira"`, `none→undefined`):
  - `defaults each role to the same-named request`: with no `roles`, `explorer` → candidate `{requestId:"explorer", agent:"freedom/meyrin"}`, `implementer` → agent resolved through its category to `freedom/kira`, `task-reviewer` and `final-reviewer` → empty candidates.
  - `classifies registration`: agents `{freedom/meyrin: subagent, freedom/kira: all, freedom/andrew: primary}` → `REGISTERED_ELIGIBLE`, `REGISTERED_ELIGIBLE`, `REGISTERED_PRIMARY_ONLY`; an absent agent → `NOT_REGISTERED`.
  - `explicit roles referencing an unknown request → CONFIG_INVALID`.
  - `renders a request without a configured agent`: roles `{explorer:"orphan"}` → candidate with no `agent`; the rendered text contains `explorer` and `no agent configured`.
  - Rendering, using the spec §8 header (exact copy; the skill line only when `skillAvailable`):
    - The first line equals `DELEGATION_MARKER`.
    - The text contains `NOT_EVALUATED`, `does not mean delegation is impossible`, `by owner instructions, then model/provider policy`, `never bypass`, `ask the owner`, and `Owner instructions take precedence`.
    - It does not contain `実行方式` (the D3 vocabulary lives in the Skill and user docs; spec §10).
    - It contains `justice-delegation-policy` iff `skillAvailable`.
    - It never contains `Recommended Model` or a provider/model string.
  - Line format, one line per candidate, first candidate `<role padded to 14> -> <agent> [<status>] (request: <id>)`, further ones `alt -> …` indented by two spaces:
    - `[registered, subagent-eligible]`
    - `[registered, primary-only: not a subagent target]`
    - `[NOT registered]`
  - NO_MAPPING line: `<role> -> (no mapping)`.
  - When any `NOT registered`, `no agent configured` or `no mapping` line exists, one closing line: `For unmapped or NOT registered roles, choose from the subagent tool's listed agents within native permissions and policy, or work inline.`
  - `fixed part stays within 900 chars`: header + skill line + closing line + omission line with a 2-digit N → `length ≤ 900`.
  - `drops alt lines first`: 4 roles × 4 candidates with 60-char IDs → `length ≤ 1200`; every primary line present; the last role's last `alt` line is the first to go; ends with `(N line(s) omitted: output limit; see the subagent tool's agent list)` where N equals the number of dropped lines.
  - `drops whole primary lines when alt removal is not enough`: 4 roles × 1 candidate, every Request ID and Agent ID exactly 256 chars → `length ≤ 1200`; lines are dropped from `final-reviewer` backwards; header sentences (`NOT_EVALUATED`, `never bypass`, `Owner instructions take precedence`) still present.
  - `maximum input`: 4 roles × 4 candidates, all IDs 256 chars → `length ≤ 1200`.
  - `never cuts an ID`: for each of the three limit tests, every 256-char (or 60-char) ID either appears whole in the text or not at all (assert per ID: `text.includes(id)` or no prefix of length ≥ 8 appears).
  - `hasDelegationMarker` is true for `[{type:"text", text: DELEGATION_MARKER + "\n…"}]` and false for preset markers and non-text parts.
- [ ] **Step 3: Run** `bun run vitest run tests/core/delegation-map` → FAIL (modules missing).
- [ ] **Step 4: Implement** `options.ts` (zod `strictObject`, `roles` as a partial strict object keyed by role, value `s4IdSchema | array(s4IdSchema).min(1).max(4)`, normalized to arrays) and `map.ts` (agent resolution: `request.agent ?? categoryAgents.get(request.category)`). Freeze all outputs. Import nothing from `@opencode*`.
- [ ] **Step 5: Run** `bun run vitest run tests/core/delegation-map` → PASS
- [ ] **Step 6: Commit**

```bash
git add src/core/delegation-map tests/core/delegation-map
git commit -m "feat(delegation): 役割と Native Agent の対応を描画する純粋コアを追加"
```

### Task 3: Runtime — context hook, snapshot, failure contract

**Files:**

- Create: `src/runtime/delegation-map-plugin.ts`
- Modify: `src/runtime/s4-plugin.ts:104` — `export` the existing `safeHome` (no other change)
- Test: `tests/runtime/delegation-map-plugin.test.ts`

**Interfaces:**

- Consumes:
  - T2 exports;
  - `loadConfig(port, legacySpecified)` (`src/runtime/s4-model-config/loader.ts`);
  - `resolveConfig(loaded, parseConcrete)` (`src/core/s4-model-config/resolve-config.ts`; `EffectiveConfig.requests` / `.categories` / `.revision`);
  - `loadParseConcrete()`;
  - `createNodeConfigReadPort`, `ConfigReadPort`;
  - T1 decisions (a) and (b).
- Produces:
  - `type DelegationContextEvent = { readonly sessionID: string; readonly agent?: unknown; readonly tools?: unknown; system: unknown[] }`
  - `type DelegationPluginContext` (structural: `options?`, `location: { directory?: string; workspaceID?: string; project?: { id?: string } }`, `session.get`, `session.hook("context", cb)`, `agent.list()`, optional `skill.transform`)
  - `type DelegationPluginOptions = Readonly<{ configReadPort?: ConfigReadPort; parseConcrete?: ParseConcrete; policySkill?: () => Promise<PolicySkillSource | undefined>; maxSessions?: number }>` (`PolicySkillSource` from T4; default `maxSessions` = 64)
  - `type DelegationPluginState = "DISABLED" | "CONFIG_INVALID" | "UNSUPPORTED_PATH" | "CONTEXT_UNAVAILABLE" | "ENABLED" | "ERROR"` (`UNSUPPORTED_PATH`: `location.workspaceID` present; `CONTEXT_UNAVAILABLE`: `location.directory` or `location.project.id` not a non-empty string)
  - `registerDelegationMapPlugin(context, options?): Promise<Readonly<{ state(): DelegationPluginState; skillRegistered(): boolean; dispose(): Promise<void> }>>`
  - `agentListingFromList(list: unknown, directory: string): AgentListing | undefined` (undefined on a malformed list or a `location.directory` mismatch)

- [ ] **Step 1: Write failing tests.** Use a harness modeled on `tests/runtime/model-preset-plugin.test.ts`, with an in-memory `ConfigReadPort` and the `GLOBAL` fixture style of `tests/unit/s4-model-config-runtime.test.ts`. The fixture has requests `explorer`, `implementer`, `reviewer`. `session.get` returns `{ id, projectID: "project", location: { directory: "/fixture" } }`, and adds `parentID` for child sessions.
  - `OFF registers no hook and no skill` (state `DISABLED`); `invalid options → CONFIG_INVALID, no hook`; `workspace location → UNSUPPORTED_PATH, no hook`; `missing or empty location.directory / location.project.id → CONTEXT_UNAVAILABLE, no hook, no skill`.
  - `injects once into a root request that exposes subagent`: `tools: { subagent: {...}, read: {...} }` → `system` gains exactly one part whose text starts with `DELEGATION_MARKER`; calling the hook again with the same `system` array adds nothing.
  - `supplies again on the next request`: a fresh `system` array on a second event in the same session → injected again.
  - `skips when tools is missing or malformed` (`undefined`, `[]`, `"subagent"`, `{}` without `subagent`).
  - `skips child sessions`, and skips when `session.get` throws or returns a mismatched `id`.
  - `rejects every session/location check failure` (spec §8 table; one case each, all → not injected): `sessionID` empty; record `null`, a string, or an array; `id` mismatch; `projectID` mismatch or missing; `workspaceID` present on the session; `location` missing; `location.directory` missing or different; `parentID` a non-empty string (child); `parentID` malformed (`""`, `0`, `{}`) → not injected.
  - `no snapshot reuse after a failed check`: inject once, then one event fails a session check → not injected and `buildDelegationEntries` / the cached text is not used; the next valid event re-validates before reuse.
  - `does not inject after the session location changes`: the first event is injected; then `session.get` returns `location.directory: "/other"` → not injected.
  - `agent.list failure or location mismatch → no inject`; `an agent missing from a good list → NOT registered line`.
  - `rebuilds the snapshot when the config revision changes`: inject, mutate the port's global text (rename the `explorer` agent), next event → new agent shown and `agent.list` called again.
  - `no stale reuse on rebuild failure`: inject, then make the port return `unavailable` → next event not injected.
  - `Verified Root rejection → no inject`: port returns `{ kind: "unavailable", reason: "ROOT_UNVERIFIED" }` → not injected (AC-12).
  - `CONFIG_INVALID from resolveConfig → no inject`; `mixed legacy options.s4 + justice.jsonc → no inject`; `justice.jsonc absent (legacy) → all roles "(no mapping)"`.
  - `never reads or writes S4`: the plugin receives no S4 service, and the injected text contains no `Justice S4`.
  - `hook callback never throws` when every dependency throws.
- [ ] **Step 2: Run** `bun run vitest run tests/runtime/delegation-map-plugin.test.ts` → FAIL
- [ ] **Step 3: Implement `registerDelegationMapPlugin`.** Check order per request, from cheapest to costliest. Each failure returns silently.
  1. `tools` has `subagent`
  2. no marker
  3. non-empty `sessionID`, then `session.get` and every check of spec §8 "Session / Location の検証" (object record, `id`, `projectID`, no `workspaceID`, `location.directory`, root = `parentID` absent; malformed `parentID` → skip). The root result is not cached.
  4. `loadConfig` → `resolveConfig` (the legacy kind maps to empty requests with revision `"legacy"`)
  5. snapshot reuse only when the revision is equal, else re-read `agent.list` (and per decision (b))
  6. `buildDelegationEntries`
  7. `renderDelegationMap`
  8. `system.push({ type: "text", text })`

  `categoryAgents` comes from `EffectiveConfig.categories`. `legacySpecified = options.s4 !== undefined`. The default port is `createNodeConfigReadPort({ location, env: { home: safeHome(), xdgConfigHome: process.env.XDG_CONFIG_HOME } })`. The session map is bounded by evicting the oldest entry. Register only the `context` hook (plus the discriminator from decision (a), if any).
- [ ] **Step 4: Run** the test file → PASS; `bun run typecheck` → 0 errors
- [ ] **Step 5: Commit**

```bash
git add src/runtime/delegation-map-plugin.ts src/runtime/s4-plugin.ts tests/runtime/delegation-map-plugin.test.ts
git commit -m "feat(delegation): Root Session に Delegation Map を注入する context hook を追加"
```

### Task 4: Delegation Policy Skill — asset and registration

**Files:**

- Create: `skills/justice-delegation-policy/SKILL.md`, `src/runtime/delegation-policy-skill.ts`
- Modify: `src/runtime/delegation-map-plugin.ts` (register the skill when enabled; pass `skillAvailable` to the renderer), `package.json` (`files` gains `"skills"`)
- Test: `tests/runtime/delegation-policy-skill.test.ts`, extend `tests/runtime/delegation-map-plugin.test.ts`

**Interfaces:**

- Consumes: T3 `registerDelegationMapPlugin`, T2 `renderDelegationMap`.
- Produces:
  - `type PolicySkillSource = Readonly<{ id: "justice-delegation-policy"; name: string; description: string; path: string; content: string }>`
  - `parsePolicySkill(markdown: string, absolutePath: string): PolicySkillSource | undefined` (front matter `name` and `description` required; `content` = body without front matter)
  - `loadPolicySkill(moduleUrl?: string): Promise<PolicySkillSource | undefined>` — tries `../skills/justice-delegation-policy/SKILL.md`, then `../../skills/…`, relative to the module URL; first readable wins; undefined on any failure.

- [ ] **Step 1: Write `SKILL.md`** from spec §9 (all sections: Owner instructions come first, Prefer subagent-driven, Prefer native, Reviews belong to the approved task, Models and permissions, Subagents). Front matter `name: justice-delegation-policy`, plus `description` as in spec §9.
- [ ] **Step 2: Write failing tests:**
  - The `SKILL.md` content test reads the real file and asserts it contains:
    - `Owner instructions come first`
    - `override this skill`
    - `"実行方式: subagent-driven"`, `"native"`, `"実行方式: auto"`
    - both `Spec compliance review` and `code quality review` with `separate purposes and verdicts`
    - `no NEW review after`
    - `Do not repeat review just because a new finding appeared`
    - `Do not escalate to a higher-tier model`
    - `does not mean delegation is impossible`
    - `model on every dispatch`
    - `providerID/modelID`
    - `does not lift that rule`
    - `do not guess`
    - `do not silently omit`
    - `ask the owner`
    - ``Omit `model` only when the owner allowed it``
    - `re-delegation`
    - `not an enforced permission`
  - `parsePolicySkill` returns undefined without front matter.
  - `loadPolicySkill(import.meta.url of src/runtime file)` resolves the repo file with an absolute `path`.
  - Plugin tests:
    - `registers the skill once when enabled` (a fake `skill.transform` records `add`);
    - `does not register the skill when OFF`;
    - `skill transform failure keeps the Map without the skill line`;
    - `omits the skill line when the policy skill is unavailable` (`policySkill: async () => undefined`);
    - `a throwing draft.add is contained`.
  Steps 1–2 and the `parsePolicySkill`/`loadPolicySkill` code are outside the D2 gate. The registration part (plugin tests above, `skill.transform` wiring) proceeds only if Task 1 recorded skill registration as PASS; otherwise leave it HOLD and keep `skillAvailable: false`.
- [ ] **Step 3: Run** both test files → FAIL
- [ ] **Step 4: Implement.** `loadPolicySkill` uses `node:fs/promises` `readFile` and `fileURLToPath`. Registration wraps `draft.add` in try/catch, per the Superpowers note that a throw inside the callback disables the plugin. `skillRegistered()` is true only after a successful `add`.
- [ ] **Step 5: Run** the tests → PASS
- [ ] **Step 6: Commit**

```bash
git add skills src/runtime/delegation-policy-skill.ts src/runtime/delegation-map-plugin.ts package.json tests/runtime
git commit -m "feat(delegation): Delegation Policy Skill を同梱し opt-in 時に登録"
```

### Task 5: Wire into the V2 server plugin

**Files:**

- Modify: `src/opencode-v2-plugin.ts` (after the S4 registration at ~line 365; add to the cleanup)
- Test: `tests/integration/opencode-v2-delegation-map.test.ts`

**Interfaces:**

- Consumes: T3 `registerDelegationMapPlugin` (pass `configReadPort: deps.s4ConfigReadPort` when provided).

- [ ] **Step 1: Write failing integration tests.** Copy the harness of `tests/integration/opencode-v2-model-preset.test.ts`. Add `skill.transform` to the context and record hook names. Use a `justice.jsonc` fixture via `s4ConfigReadPort`.
  - `default OFF: hook count and S4/preset behaviour unchanged` (AC-01): with no `delegation` option, the registered hooks equal the current set.
  - `S4 OFF + delegation on → Map injected, S4 RPC status still OFF` (AC-02).
  - `S4 ON + delegation on → S4 guidance text identical to the delegation-off run, Map present once with its own marker` (AC-03).
  - `Freedom absent → NOT registered lines; no "general"/"explore" fallback claim` (AC-04).
  - `delegation registration throwing → S4, preset and justice_review still registered` (fail-open).
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement the wiring** inside its own `try/catch`, registered after S4. Dispose it in the cleanup, before S4.
- [ ] **Step 4: Run** the new file plus `tests/integration/opencode-v2-model-preset.test.ts`, `tests/integration/opencode-v2-s4-*.test.ts` → PASS
- [ ] **Step 5: Commit**

```bash
git add src/opencode-v2-plugin.ts tests/integration/opencode-v2-delegation-map.test.ts
git commit -m "feat(delegation): V2 Server Plugin に Delegation Map を配線"
```

### Task 6: User documentation

**Files:**

- Modify: `docs/configuration.md` (new section after "Model Presets"), `docs/usage.md`, `docs/usage.ja.md`

- [ ] **Step 1: Write `docs/configuration.md` § "Delegation Map":**
  - the `delegation` option table (`enabled`, `roles`);
  - the role vocabulary;
  - the default same-name mapping;
  - the relation to S4 (no model guidance; independent of `/justice-s4-on`);
  - the not-injected conditions;
  - that registration ≠ permission;
  - that the Freedom permission topic is out of scope.

  Example config as in spec §7.
- [ ] **Step 2: Add to `docs/usage.md`, then `docs/usage.ja.md`:** a short "Delegation" subsection covering the `実行方式: subagent-driven | native | auto` line and its meaning, that explicit owner instructions win, and the `justice-delegation-policy` skill. These docs and the Skill are the only places that explain the vocabulary (spec §10); the Map carries only the skill pointer. If Task 1 left D1 or D2 on HOLD, describe the held part as not yet available rather than as a working feature.
- [ ] **Step 3: Run** `npx --no-install markdownlint-cli2 docs/configuration.md docs/usage.md docs/usage.ja.md` → no new non-MD013 errors versus `master`.
- [ ] **Step 4: Commit**

```bash
git add docs/configuration.md docs/usage.md docs/usage.ja.md
git commit -m "docs: Delegation Map と実行方式指定の利用方法を追加"
```

### Task 7: Isolated host verification and full checks

**Files:**

- Create (throwaway, outside the repo): `/tmp/delegation-spike/verify/` (reuse the T1 harness)
- Modify: `docs/superpowers/specs/2026-12-14-delegation-map-design.md` § 15 (append the verification result)

- [ ] **Step 1: Build and stage.**
  - Run `bun run build`.
  - Stage the plugin per the isolated-host recipe: `dist/`, the minimal `package.json` with `exports`, `skills/`, and `node_modules/jsonc-parser`.
  - In the isolated 2.5.1 config:
    - enable `delegation`;
    - add a `justice.jsonc` fixture whose requests `explorer`/`implementer`/`reviewer` target agents `probe-explorer` (`mode: subagent`), `probe-implementer` (`mode: subagent`) and an unregistered `freedom/andrew`;
    - set `roles: { "task-reviewer": "reviewer" }`.
- [ ] **Step 2: Run three scenarios with the mock provider** and assert on `mock.log` request bodies:
  - (i) the root request `system` contains the Map once, with `[registered, subagent-eligible]` for the probes and `[NOT registered]` for `freedom/andrew`;
  - (ii) the child request (after the mock's `subagent` call) contains no Map;
  - (iii) the root request's skill listing contains `justice-delegation-policy`, and a mock `skill` call for it returns content containing `Owner instructions come first`.

  Then rerun (i) with `delegation` removed: no Map, no skill (AC-01).
- [ ] **Step 3: Full checks:** `bun run test`, `bun run typecheck`, `bun run lint`, `bun run build`, all fresh.
  Expected: tests pass, typecheck 0 errors, lint 0 errors, build OK. Report counts and the environment used.
- [ ] **Step 4: Record** the scenario results (pass/fail per AC, no host paths) in spec §15 and commit.

```bash
git add docs/superpowers/specs/2026-12-14-delegation-map-design.md
git commit -m "docs: Delegation Map の隔離 Host 検証結果を記録"
```

- [ ] **Step 5: Stop at the Human Owner Checkpoint.** Report the results, AC coverage and residual risks. Do not push, open a PR, merge or release.

## AC Traceability

| AC | Task |
| --- | --- |
| AC-01 | T3, T5, T7 |
| AC-02, AC-03 | T5 |
| AC-04 | T2, T5, T7 |
| AC-05, AC-09 | T3 |
| AC-06 | T2, T4 |
| AC-07 | T1, T3, T7 |
| AC-08 | T2, T3 |
| AC-10 | T1, T4, T7 |
| AC-11 | T2 (no vocabulary in the Map), T4, T6 |
| AC-14 | T4 |
| AC-12 | T3 (via the shared loader; existing real-fs suites unchanged) |
| AC-13 | T3 |
| AC-15 | T7 |
