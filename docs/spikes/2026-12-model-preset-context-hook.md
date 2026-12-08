# Phase 0 spike: Model Preset `context` hook on Host 2.3.2

- Issue: #451 (Model-Aware Prompt Presets)
- Design: `docs/superpowers/specs/2026-12-07-model-aware-prompt-presets-design.md` ("Phase 0",
  "Request path eligibility")
- Plan: `docs/superpowers/plans/2026-12-08-model-aware-prompt-presets.md` (Task 0)
- Observation date: 2026-12-08
- Approval: the Human Owner explicitly approved Phase 0 against an isolated Host and Mock Provider.
- Result: **`phase1Permission: HOLD`**, **`holdReason: NOT_PROVEN`** (see "Derived Phase 1 permission").
  This was the initial determination. The final determination is `LIMITED_NO_WORKSPACE`, set by Owner ruling R-002 (see "Owner rulings R-001 / R-002").

## Environment

- Host: OpenCode V2 `2.3.2` (`GET /api/info` reports `version: "2.3.2"`), the real binary, started with
  `--standalone` under `env -i`. `HOME` and `XDG_*` point to temporary directories under `<tmp>`, and
  `OPENCODE_DISABLE_PROJECT_CONFIG=1` is set. The managed background service was never used or touched.
- Project: a temporary `git init` directory with one commit (`<tmp>/r/proj`).
- Provider: one custom `openai-compatible` provider `mock` in the isolated `opencode.json`, using the
  V1-style shape (`provider.mock.npm = "@ai-sdk/openai-compatible"`, `options.baseURL =
  http://127.0.0.1:<port>/v1`, `options.apiKey` = a dummy string, `models.model-a`, `models.model-b`).
  The Host accepted the config. `opencode --standalone models` listed `mock/model-a` and `mock/model-b`.
- Mock Provider (throwaway Node script, `<tmp>/mock.mjs`): an OpenAI-compatible
  `/v1/chat/completions` (SSE streaming, which the Host used for every request). For each request it
  appends one JSONL line with a counter, the requested `model`, message roles, whether tools are
  present, the first line (max 80 characters) of each system message, every line that starts with
  `[justice-model-preset` in system messages, the count of such lines in non-system messages, whether the
  system text contains CRLF, a test tag, and the action taken. It does not log prompt text. A control file
  can inject HTTP 500/429 once, fail one model persistently, or answer with a scripted tool call
  (`shell`, `subagent`).
- Spike plugin (throwaway plain JS, `<tmp>/plugin`, `exports["./server"]`, `{ id, setup(context) }`):
  - `context.session.hook("context", ...)` pushes one text part. Its first line is
    `[justice-model-preset id=spike rev=1 model=<providerID>/<id> nonce=<k>]`, where `k` is a per-process
    call counter. The body contains a CRLF.
  - The hook logs `{sessionID, agent, model, variant presence, pre-existing Justice marker parts in
    event.system, message count}`.
  - `compaction`, `generate`, `title`, `experimental.model.resolve` and `retry` are registered for
    logging only. They never modify the event.
- No real LLM request, no credentials, no change to real config, and no change under `src/` or `tests/`.

## Procedure summary

Each `opencode --standalone run ...` or `opencode --standalone api ...` call starts a private Host
process and stops it when the call ends. The session data persists in the temporary
`XDG_DATA_HOME`, so continuing a session from a later call is a real Host restart.

| Step | Driver | Purpose |
| --- | --- | --- |
| R1 | `run --auto -m mock/model-a "<tag> hello"` | Root primary request plus title |
| R2 | `run` with the mock answering a `shell` tool call | Two primary requests in one turn (O2) |
| R3 | `run` with the mock answering `subagent {agent: general}` | Child request, same model |
| R4 | `run` with the mock answering `subagent {agent: general, model: mock/model-b}` | Child request, different model |
| R5 | `run` with one injected HTTP 500, then one injected HTTP 429 | Retry with the same model |
| R6 | `run` with model-a failing persistently (HTTP 500), 100 s time box | Natural fallback, if any |
| R7 | `run -s <R2 session>` in a new Host process | Session resume after restart |
| R8 | `run -s <R2 session> -m mock/model-b`, then `run -s <R2 session>` | Session model switch (supporting) |
| R9 | `api session.compact`, then `run -s <R2 session>` (the queued compaction ran on the next start) | Compaction |
| R10 | `api session.generate {prompt}` | Generate |
| R11 | `run -w <name>` (new git worktree) and the OpenAPI document | Workspace-scoped location |

## Native model catalog (2026-12-08)

Evidence: the isolated standalone Host with no credentials, `opencode --standalone models` (two calls)
and `GET /api/model`. Only `providerID`, `id`, `name`, `family` and variant IDs were read. Settings and key
fields were not printed.

Listed models:

- `opencode/subq-savant-1.4-free`, `opencode/tinsel-alpha-free`, `opencode/seaglass-alpha-free`,
  `opencode/tidepool-alpha-free`, `opencode/hy4-flash-free`, `opencode/iceman-free`,
  `opencode/flint-40b-free`
- `opencode/deepseek-v4.1-flash-free` (name `DeepSeek V4.1 Flash Free`, family `deepseek-flash-free`,
  variants `low`, `high`, `max`)
- `opencode/nemotron-3.5-super-vl-free`, `opencode/mimo-v2.6-flash-free`,
  `opencode/nemotron-3.5-lightning-free`, `opencode/big-pickle`
- `ollama/gemma4:26b`, `ollama/gemma4:e4b`

An earlier `models` call also listed `opencode/glm-5.3-flash-free`, `opencode/beam-free`,
`opencode/inkling-2-small-free` and `opencode/longcat-2.5-free`. A later call did not list them, so the
free catalog rotates.

| Target model | Status | Note |
| --- | --- | --- |
| GPT-6 Luna (high / max) | `NOT_LISTED` | The isolated catalog has no credentials, so user-configured providers are not visible |
| GPT-6.2 Sol | `NOT_LISTED` | Same reason |
| Claude Sonnet | `NOT_LISTED` | Same reason |
| Claude Opus | `NOT_LISTED` | Same reason |
| Kimi K2.7 Code | `NOT_LISTED` | Same reason |
| DeepSeek V4.1 Flash | `IDENTITY_UNVERIFIED` | `opencode/deepseek-v4.1-flash-free` is a Host-listed free gateway model. Its relation to the target model rests only on its name |
| GLM-5.3 Flash | `IDENTITY_UNVERIFIED` | `opencode/glm-5.3-flash-free` was listed once and absent in a later call |

No model is `CONFIRMED`. A catalog listing proves nothing about availability, billing or quota.

## Per-path observations

Safety criterion (from the design): a path is `PROVEN_SAFE` only if every observed final provider
request of that path contains either no Justice marker or exactly one marker whose model equals the
request's own model. A fired hook is supporting evidence only. The request numbers (`n=`) are the Mock
Provider counters of the run in question. The counter restarted when the mock restarted.

| ID / path | Result | Evidence (Mock Provider log; hook log) |
| --- | --- | --- |
| O1 root primary | `PROVEN_SAFE` | In R1, request `n=2` has `model=model-a` and exactly one marker, `model=mock/model-a nonce=1`. The `context` event saw `{providerID: mock, id: model-a, variant: default}` and agent `build`. Every primary request in R1 to R8 matched in the same way |
| O2 rebuilt per request | `PROVEN_SAFE` | In R2, `n=2` carries `nonce=1` and `n=3` (after the tool result) carries only `nonce=2`. Every `context` call (more than 25 across all runs) saw 0 pre-existing Justice marker parts in `event.system`. No request had more than one marker. Non-system messages had 0 markers, including resumed histories |
| 1. Root primary request | `PROVEN_SAFE` | Same as O1 and O2 |
| 2. Child (subagent) primary request | `PROVEN_SAFE` | In R3 the child session (agent `general`) request `n=6` is `model-a` with one marker for `mock/model-a`. In R4 the child request `n=11` is `model-b` with one marker for `mock/model-b`, while the parent requests `n=10`, `n=12` and `n=13` are `model-a` with one marker for `mock/model-a`. No request carried a marker for another model |
| 3. Retry with same model | `PROVEN_SAFE` | In R5 the `retry` hook fired (`attempt=2`; `provider.internal` for the 500, `provider.rate-limit` for the 429), and `context` fired again before the retried request. The failed and retried requests (`n=2` and `n=3`; `n=5` and `n=6`) are each `model-a` with exactly one `mock/model-a` marker, with a new nonce |
| 4. Fallback / model replacement | `NOT_PROVEN` | No natural fallback exists or could be triggered. In R6, persistent failure on `model-a` produced 11 attempts, all `model-a`, each with one `mock/model-a` marker, and no request to any other model before the time box ended. No fallback-model option was found in the Host schema. Per-request replacement through `experimental.model.resolve` needs a plugin that changes `model`, which the spike authorization excluded, so it was not exercised. The session-level switch (R8) and the child with another model (R4) were safe, but they are not this path (see "Supporting observations") |
| 5. Session resume (after Host restart) | `PROVEN_SAFE` | In R7, a new Host process continued the R2 session. Request `n=19` (history `system,user,assistant,tool,assistant,user`) is `model-a` with exactly one marker, `nonce=1` of the new process. History messages carried 0 markers |
| 6. Compaction | `PROVEN_SAFE` | In R9, `experimental.model.resolve` fired with `kind=compaction` and the `compaction` hook fired. `context` did not fire. The two requests before the next primary request (`n=22`, `n=23`, `model-b`, tools present) contain 0 markers. The following primary request `n=24` has exactly one `mock/model-b` marker |
| 7. Title | `PROVEN_SAFE` | In every new session (R1 to R6, R11) the title request (`n=1`-style, system first line "You name conversations ...", no tools) contains 0 markers. The `title` hook fired (with `model`, no `agent`), `experimental.model.resolve` fired with `kind=title`, and `context` did not fire |
| 8. Generate | `PROVEN_SAFE` | In R10, `session.generate` returned text. Request `n=25` (`model-b`, full history, tools present) contains 0 markers. `experimental.model.resolve` fired with `kind=generate` and the `generate` hook fired. `context` did not fire |
| 9. Workspace-scoped location | `NOT_PROVEN` | No `workspaceID` location could be created on 2.3.2 without external setup. In R11, `run -w` created a git worktree, and plugin `setup` ran with a `location` for the worktree directory with no `workspaceID`. The OpenAPI document has `Location.Ref.workspaceID` (`^wrk`) but no route that creates a workspace |

The compaction requests `n=22` and `n=23` are attributed to compaction by order alone: they are the only
requests between the `kind=compaction` resolve and the next `context` call, and no `context` call
preceded them. The Mock Provider log has no `kind` field. Either way, neither request carries a marker.

## Supporting observations

- `event.model.variant` was always present and equal to `"default"` when no variant was configured or
  selected (`mock/model-a#default`, `mock/model-b#default`). A missing, `null` or empty `variant` was never
  observed. A missing or empty variant is therefore unobserved, not impossible.
- CRLF is not normalized. The pushed text contains `\r\n`, and the provider request system text still
  contained CRLF (`crlfInSystem: true` on every marker-bearing request).
- The Host merges all system parts, including the pushed part, into one `system` message
  (`sysCount: 1`). On the wire the marker line is a line inside that message, not a separate message and
  not necessarily its first line.
- `experimental.model.resolve` fires once per model resolution with `kind` set to `primary`, `title`,
  `compaction` or `generate`. Child sessions resolve with the child's agent (`general`) and their own model.
- Session model switch (R8, supporting only): after `run -s <session> -m mock/model-b`, requests `n=20`
  and `n=21` are `model-b` with exactly one `mock/model-b` marker. No `mock/model-a` marker carried over
  from earlier turns.
- Plugin `setup` ran twice per `run` process. Each run was observed in isolation, and this did not
  affect the marker counts.

## Derived Phase 1 permission

The design's ordered determination rules:

1. Phase 0 ran, so the result is not `NOT_EVALUATED`.
2. O1 and O2 are both `PROVEN_SAFE`, so this rule does not apply.
3. Non-identifiable paths: child, retry, resume, compaction, title and generate are `PROVEN_SAFE`.
   **Fallback / model replacement is `NOT_PROVEN`, so the result is `HOLD`.** No path is `PROVEN_UNSAFE`,
   so the reason is `NOT_PROVEN`.
4. Not reached. The workspace path is also `NOT_PROVEN`, which alone would have produced
   `LIMITED_NO_WORKSPACE`.
5. Not reached.

```text
phase1Permission: HOLD
holdReason: NOT_PROVEN
```

Tasks 6 to 9 stay blocked. Per the design, the Owner decides the next step after `HOLD`: accept an
observed behavior, limit scope by another approved means, or stop.

## Unresolved items

- Fallback / model replacement: Host 2.3.2 showed no native fallback (persistent failure retries the
  same model). The only replacement mechanism found is `experimental.model.resolve`. Observing it needs
  a spike plugin that changes `model`, which needs separate Owner approval. The design lists a
  correlation hook only as an option after `HOLD`.
- O1 "after `experimental.model.resolve` replaces it" was not tested, for the same reason.
- Workspace-scoped location: there was no way to obtain a `workspaceID` location locally. It may need
  an external or Console workspace that was out of scope.
- Missing, `null` or empty `variant` in `event.model` was not observed. Only `"default"` was seen.
- Why compaction produced two provider requests (`n=22`, `n=23`) was not investigated. Both were
  marker-free.
- The catalog statuses reflect an isolated Host with no credentials. User-configured providers were not
  inspected.

## Addendum (2026-12-08): model replacement, native fallback and the real Host catalog

This addendum adds evidence. It does not change or re-run any earlier observation.

### Model replacement via `experimental.model.resolve` (isolated Host 2.3.2, Mock Provider)

An observation-only spike plugin (outside the repository, never product code) replaced `mock/model-a`
with `mock/model-b` for `kind: "primary"` requests inside `experimental.model.resolve`, and the same plugin
pushed a marker naming the model it saw in `context`.

| Run | model.resolve | `context` model | Final provider request | Markers in the request |
| --- | --- | --- | --- | --- |
| R9: one turn | `model-a` → `model-b` | `mock/model-b` | `model-b` | exactly 1, naming `mock/model-b` |
| R10: turn 1 unreplaced, turn 2 replaced, same session | turn 2 `model-a` → `model-b` | `mock/model-a`, then `mock/model-b` | `model-a`, then `model-b` | turn 1: 1 for `model-a`; turn 2: 1 for `model-b`, none for `model-a` |

- The title request (`kind: "title"`) was left unreplaced and carried no marker.
- Replacement runs before `context`, so `context` always saw the replaced model. No marker for the
  pre-replacement model reached any final provider request, including the turn that followed an earlier
  `model-a` turn in the same session.
- Result for the replacement mechanism: `PROVEN_SAFE` (2 runs, 3 final requests with markers).

### Native fallback

- The public plugin contract in `@opencode/plugin` 2.3.2 has no fallback hook or option. `SessionRetry`
  only decides `retry` and `delay`; it cannot change the model.
- Persistent failure (R6) retried the same model and never switched. A search of the 2.3.2 CLI binary
  found no model-fallback option for the Session loop. The only matches concern the `claude-agent`
  provider's own SDK (`model_refusal_fallback`), which is not a Host Session path and was not observed.
- Conclusion: no native provider fallback exists in Host 2.3.2 to observe. A plugin that implements its
  own fallback can only do so through `experimental.model.resolve` (the replacement path above) or by
  other hooks not observed here. This is recorded as "path absent", not as `PROVEN_SAFE`.

### Real Host catalog (read-only `models` CLI, model IDs only)

`opencode2 models` against the running Host listed provider/model IDs only. No credentials, settings or
tokens were read or printed. The `/api/model` route returned no data for this client, so variant IDs
could not be obtained. A catalog listing is not evidence of family equivalence, billing route or
availability.

| Target | Host-listed identities (provider/id) | Status |
| --- | --- | --- |
| GPT-6.2 Sol | `openai/gpt-6.2-sol` (also `-fast`, `-ultrafast`) | `CONFIRMED` identity; registered |
| GPT-6 Luna | `openai/gpt-6-luna` (also `-fast`) | `CONFIRMED` identity; not registered (high/max variants unverified) |
| Kimi K2.7 Code | `ollama-cloud/kimi-k2.7-code`, `opencode-go/kimi-k2.7-code` | `CONFIRMED` identity; not registered |
| GLM-5.3 Flash | `ollama-cloud/glm-5.3-flash`, `opencode-go/glm-5.3-flash` | `CONFIRMED` identity; not registered |
| DeepSeek V4.1 Flash | `ollama-cloud/deepseek-v4.1-flash`, `opencode-go/deepseek-v4.1-flash` | `CONFIRMED` identity; not registered |
| Claude Sonnet / Opus | `claude-agent/sonnet`, `claude-agent/opus` (aliases of the Claude agent provider) | `IDENTITY_UNVERIFIED`; not registered |

Registration rule used: a Host-listed provider/id pair is a confirmed identity. The same model name under
different providers is a different identity and is registered only when the Owner approves it.

### Variant finding

Host 2.3.2 always reported `variant: "default"` (earlier observation). Under the design's variant
semantics an exact entry without `variant` matches only a request with no variant, so it would never match
a real request. The built-in `gpt-6.2-sol` preset is therefore a family entry (`providerID` + `id`, any
variant).

### Derived Phase 1 permission after the addendum

- Fallback / model replacement: replacement is `PROVEN_SAFE`; native fallback does not exist in 2.3.2.
  Applying rule 3 literally, an unobserved path is `NOT_PROVEN`, so the literal result stays `HOLD`
  with reason `NOT_PROVEN`. If the Owner rules that a path absent from the Host is not `NOT_PROVEN`, rule 4
  applies and the result is `LIMITED_NO_WORKSPACE`. The determination rules were not changed.
- Workspace-scoped location: still `NOT_PROVEN` (not observed, by Owner instruction).

```text
phase1Permission: HOLD   # literal rule 3; LIMITED_NO_WORKSPACE if the Owner accepts "path absent"
holdReason: NOT_PROVEN
```

### Matching contract update (Owner decision, 2026-12-08)

The registry rows above were written with provider/id pairs. The Owner later removed `providerID` from the
selection criteria: matching is by model `id` only, and the built-in Registry is five family mappings
(`gpt-6-luna`, `gpt-6.2-sol`, `kimi-k2.7-code`, `glm-5.3-flash`, `deepseek-v4.1-flash`). The Phase 0
observations are unchanged and are not re-run for this change.

### Owner rulings R-001 / R-002 (2026-12-08)

- R-001: for fixed Host OpenCode 2.3.2, the native Session has no fallback path, so "native fallback" is
  `NOT_APPLICABLE`. This is not `PROVEN_SAFE`. Model replacement keeps its `PROVEN_SAFE` evidence (R9, R10).
  The ruling does not extend to other Host versions or to third-party plugins that implement their own
  fallback.
- R-002: Phase 1 Permission is changed to `LIMITED_NO_WORKSPACE`. The Preset hook must not be registered in
  a Workspace-scoped location.

```text
phase1Permission: LIMITED_NO_WORKSPACE
```

## Product verification on isolated Host (2026-12-08)

Scope: the implemented product (`src/opencode-v2-plugin.ts` with the Model Preset plugin, repository HEAD
`1bcbb5d8`) on the real OpenCode 2.3.2 Host, isolated (`env -i`, temporary HOME/XDG directories,
`OPENCODE_DISABLE_PROJECT_CONFIG=1`, `--standalone`), against a local Mock Provider only (an
OpenAI-compatible server on the loopback interface). No real LLM request, no credentials, no persistent
configuration change. The real services were not touched.

### Method

- The bundle was produced from the working tree with the same `bun build` options as `package.json`
  (`--target node --format esm`, `effect`, `@opencode/*` and `jsonc-parser` external), written outside the
  repository, with a minimal `package.json` (`exports` `./server` and `./tui`) and a copied
  `node_modules/jsonc-parser`. The existing `dist/` was stale and was not used.
- Plugin entry: `["<plugin dir>", { "presets": ... }]` (tuple `[path, options]`); options reach
  `context.options` of the server plugin.
- The Mock Provider defines the five registry model ids under provider `mock`, plus `gpt-6.2-sol` under a
  second provider `mock2`, and `model-a` (unregistered). It logs, per request, the model, the roles, the
  system text and every line that starts with `[justice-model-preset`, with the lines that follow it.
- Each scenario used a fresh isolated directory set and a temporary `git init` project with commits.
- "Body" below means the text after the marker line inside the same system message, compared byte-for-byte
  with the registry text read from the source (`BUILTIN_PRESETS`).
- Every `run` that creates a session produced two Mock requests: an auxiliary title request (no tools, its own system prompt) and
  the main request (tools, the agent system prompt). Markers are expected on, and appear only on, the main
  request. The auxiliary title request never carried a marker in any scenario.

### Results

| # | Check | Result | Evidence (main requests; Mock requests per run = 2) |
| --- | --- | --- | --- |
| 1 | `enabled: true`, each of the 5 ids | PASS | `gpt-6-luna` -> `id=gpt-6 rev=2`; `gpt-6.2-sol` -> `id=gpt-6.2-sol rev=2`; `kimi-k2.7-code`, `glm-5.3-flash`, `deepseek-v4.1-flash` -> `id=<same> rev=2`. Exactly one marker per request, body identical to the registry, bodies differ per model, no marker in non-system messages |
| 2 | Same id under another provider (`mock2/gpt-6.2-sol`) | PASS | Same marker `id=gpt-6.2-sol rev=2` and identical body: matching is provider-independent |
| 3 | Model switch inside one session (same session id): `gpt-6.2-sol`, `glm-5.3-flash`, `model-a`, `gpt-6.2-sol` via `run --continue --model` | PASS | Turn 2 carries only the `glm-5.3-flash` marker (no `gpt-6.2-sol` marker); turn 3 (`model-a`, not registered) carries no marker; turn 4 carries only `gpt-6.2-sol`. No stale marker (the hook output is not persisted in history) |
| 4a | No `options.presets` (default OFF), models `gpt-6.2-sol`, `glm-5.3-flash`, `model-a` | PASS | 6 requests, 0 markers |
| 4b | `presets: { enabled: false }` | PASS | 2 requests, 0 markers |
| 4c | `presets: { enabled: true, disabled: ["gpt-6.2-sol"] }` | PASS | `gpt-6.2-sol`: 0 markers; `glm-5.3-flash` in the same configuration: marker applied |
| 4d | `disabled: ["nope"]` (unknown id) | PASS | Ignored, presets stay ON (`gpt-6.2-sol` marker applied), consistent with the design ("unknown ids are ignored and reported") |
| 4e | Invalid block (`{ enabled: true, bogus: 1 }`) | PASS | 0 markers, the run completes normally (fail-open, presets OFF) |
| 5 | System text join / CRLF | PASS (record) | The Host joins all system parts into ONE system message. The preset is the last part: the marker sits on line 222 of 227 (`gpt-6.2-sol`), 222 of 228 (`gpt-6-luna`), 277 of 282 (`kimi-k2.7-code`), 200 of 205 (`glm-5.3-flash`, `deepseek-v4.1-flash`), i.e. it is not the first line but always starts a line, and the Mock's line-start detection finds it. `crlfInSystem` was false in every request |
| 6 | Workspace-scoped location | NOT_RUN | Not observable by Owner instruction (R-002). Stays unverified on the Host; the refusal (`UNSUPPORTED_PATH`) is enforced only by the unit test |
| 7 | Model Manager display | PARTIAL | TUI via tmux, `/justice-on` created an empty session without any LLM request (Mock count unchanged), `/justice-model` -> "Status / Effective Configuration" page 2/2 shows `Preset: ENABLED (last observed decision; not the current execution, S4 recommendation, or native model)` and `Decision: NOT_OBSERVED`. The `APPLIED` display after a real turn was not exercised (it would need model selection and a prompt inside the TUI; judged not worth the cost) |

Mock request totals: 35 requests across 18 `run` invocations (2 per fresh-session run: one auxiliary title
request and one main request; check 3 produced 5 requests for its 4 turns because only the first turn creates a
title). All requests went to the loopback Mock.

### Observations

- The auxiliary title request (same model, no tools) is not affected by the preset. This is not a product
  defect: the preset is an agent system-prompt guidance. It is recorded because the same model receives two
  different system prompts per run.
- Host options are delivered as the tuple second element; `presets` absent means OFF.
- Remaining unverified here: Workspace-scoped registration, the `APPLIED` Model Manager display on the
  real Host, other Host versions, and any model quality or token effect (`NOT_MEASURED`).

### Plugin entry forms (PR preparation, 2026-12-08)

The product verification above used the legacy tuple form under the `plugin` key. The fixed Host 2.3.2 config
schema (`@opencode/schema`) defines `plugins` as an array of a package string or an object
`{ package, options? }`, which is the form used in the user documentation. One extra run on the isolated Host
with `plugins: [{ package, options: { presets: { enabled: true } } }]` and `mock/gpt-6.2-sol` produced the
`gpt-6.2-sol` marker (rev 2) in the final provider request, so `options.presets` reaches the server plugin
through the object form too. No real LLM request was made.
