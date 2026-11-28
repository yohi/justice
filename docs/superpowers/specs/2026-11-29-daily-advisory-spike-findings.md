# Daily Advisory Spike Findings (Task 1)

Scope: investigation only, against `@opencode/*` 2.3.2 type declarations (`node_modules/@opencode/{plugin,client,schema}/dist`) and existing repo code. No host binary or host source was available, so runtime behaviour is UNVERIFIED unless stated.

## Item 1: Output path

Candidates inspected:

- `CommandDefinition.execute(input: CommandInvocation): Promise<void>` where `CommandInvocation = { sessionID, prompt, delivery: SessionInbox.Delivery }` (`plugin/dist/promise/command.d.ts`). `execute` returns `void`, so there is no return-value display channel.
- `SessionDomain` (`plugin/dist/promise/session.d.ts`) exposes `prompt`, `command`, `generate`, `synthetic`, `compact`, `interrupt`, ...
  - `session.prompt` and `session.command` create a user message / run a command, which starts an LLM turn. Rejected.
  - `session.generate` calls the model. Rejected.
  - `session.synthetic` (`SessionSyntheticInput`, `client/dist/promise/generated/types.d.ts` L4424): `{ sessionID: string; id?; text: string; description?; metadata?: Record<string, JsonValue>; delivery?: "steer" | "queue"; resume?: boolean }`, returns `SessionInboxSynthetic` (`type: "synthetic"`, `payload: { text, description?, metadata? }`).
  - `SessionHooks["experimental.idle"]` docs say "Input admitted by the hook, such as a synthetic message, runs in the same execution instead of the Session going idle", which implies a synthetic message admitted with default `resume` wakes the session (LLM turn). `resume` has no doc comment in the types; `resume: false` is the only no-wake switch.
- No toast / notify / UI display API exists in `plugin/dist/promise/*.d.ts` (grep for show/toast/notify/display found none usable for text). `plugin/dist/gui` is GUI-only icon/menu typing.

Chosen route (the only candidate that is non-LLM by type):

```ts
showToSession(sessionID, text) =
  context.session.synthetic({
    sessionID,
    text,                         // fixed-vocabulary, no absolute paths/secrets
    description: 'justice-advisory',
    metadata: { justice: 'advisory-display' },
    delivery: 'queue',
    resume: false,                // admit without waking the Session: no LLM turn, no new task
  })
```

Caveats (must be reported, not hidden):

- UNVERIFIED on a real host: that `resume: false` really suppresses a model turn, and that the host UI renders a synthetic message. Types alone cannot prove either.
- The synthetic message becomes part of the Session transcript and the model WILL see it on the user's next turn. The text is therefore advisory content visible to the model; it must be the fixed, redacted vocabulary only.
- `execute` and this call are not authority; no Strict state is touched.

This is a route with a residual unverified behaviour, not a missing route. Fail-open: wrap in try/catch and degrade to no display (state change still applies).

Stop condition for item 1 ("no route and no alternative"): NOT triggered.

## Item 2: S1-d reuse

`runS1dDiagnostic(request: DiagnosticRequest, source: S1aReadOnlySource)` (`src/runtime/s1d-diagnostic.ts`):

- `DiagnosticRequest = { loaderInput: LoaderInput; evidencePath; changesetPath }`, with `LoaderInput = { manifestPath; expectedManifestSha256?; intentPath; artifactsRoot }` (`src/core/s1a/contract.ts` L36). These are Owner Package inputs (manifest, task-intent, artifact root).
- It unconditionally calls `loadS1aArtifacts(request.loaderInput, ...)` to build the S1-a baseline, then `bindEvidence` (S1-b) and `evaluateS1c` need that baseline plus a plan snapshot from the Owner artifacts. Without an Owner Package the baseline cannot be loaded, S1-b/S1-c become `NOT_EVALUATED`, and `computeScopeFallback(baseline, planSnapshot, changeSet)` also depends on the baseline.
- Feeding it a synthetic/virtual Owner Package would require fabricating Owner-derived artifacts, which is an Anti-goal (loosening a Strict boundary / implying Owner authority). The Daily Strict path does exactly this inside `daily-advisory.ts` with a Daily-only virtual source bound to an Owner-derived `DailyBinding`; that must not be reused.
- Reusable without Owner inputs: `inspectChangeSet` (`src/core/s1c/path-rules.js`) and the Git ChangeSet collection port.

Verdict: S1-d is NOT usable without Owner Package inputs. DEGRADE: S1-c + test-command candidate observation. (ChangeSet/scope comparison via `inspectChangeSet`; hook observations identify test-command candidates, but their outcomes remain `UNKNOWN` because no verified execution proof is available. Scope never `WITHIN_SCOPE` without an observably obtained scope.) No Strict change needed.

## Item 3: tool.hook field map

Source: `ToolHooks` in `plugin/dist/promise/tool.d.ts`, `observeHook` in `src/runtime/daily-superpowers.ts` (L860), `matchRuleInput` in `src/runtime/daily-intent.ts` (L350), `Tool.Result`/`Tool.Error` in `schema/dist/tool.d.ts`.

Registration: `context.tool.hook('execute.before', (input: unknown) => void)` and `context.tool.hook('execute.after', ...)`. Callbacks return void (no cancel).

`execute.before` payload: `{ tool: string; sessionID: Session.ID; agent: Agent.ID; messageID: SessionMessage.ID; id: Tool.CallID; input: unknown }` (`tool` and `input` mutable).

`execute.after` payload: `{ tool; sessionID; agent; messageID; id; input: unknown }` plus a discriminated union:

- `{ status: "completed"; result: Tool.Result }` where `Tool.Result = { output?: ...; content?: string | ReadonlyArray<Content>; metadata?: Metadata }` (`Content` is text or file).
- `{ status: "error"; error: Tool.Error }` where `Tool.Error = { _tag: "Tool.Error"; message: string; error?: Defect; metadata?: Record<string, unknown> }`.

Tool name strings:

| Purpose | `tool` string | Evidence |
| --- | --- | --- |
| Shell | `'shell'` | `observeHook` L873 and `matchRuleInput` (`tool !== 'shell'` returns null); `daily-native-evidence.ts` L597 uses `p.name === 'shell'`. Verified in repo code against 2.3.2 usage. |
| Skill | `'skill'` | `SKILL_TOOL` in `daily-superpowers.ts`. |
| File write / edit / patch | UNVERIFIED | No built-in tool name string for write/edit/patch exists in the 2.3.2 SDK types (grep of schema/plugin/protocol finds none). Repo tests use V1 names `"write"`/`"bash"` only for the V1 plugin, which are not V2 evidence. |

`input` shape:

- Shell: `input` is `unknown` at the type level. The existing Strict-side `matchRuleInput` accepts only a plain-prototype object with exactly the own keys `command`, `workdir`, `timeout`, and `background`, whose values are respectively `string`, `string`, `number`, and `false`. This is the Strict-side acceptance condition, not a verified description of the shape the host always supplies. The actual host input shape remains UNVERIFIED. Command text = `input.command`. Read via own-property data descriptors, accept only plain-prototype objects, never retain raw input beyond pattern matching.
- Write/edit target path: UNVERIFIED. Type is `unknown`; no schema in the SDK. Do not rely on it.

Exit code: NO exit-code field. `Tool.Result` exposes only `output`, `content`, `metadata`; `status` is only `completed`/`error` (tool-execution status, not process exit code). `metadata` is `Record<string, unknown>` with host-specific content that is not typed or verified. `completed` for shell does not imply the test command passed.

Verdict: DEGRADED.

- Available (sufficient for the design): session id, message id, call id, before/after phase, `tool`, shell command text (`input.command`), `completed`/`error` status.
- Degrades 1: no exit code, so RED/GREEN cannot come from the hook. Per the design, RED/GREEN is recognised only from identifiable test-command calls, and the outcome is `UNKNOWN` (test command observed and completed/error status only; never claim pass/fail from `completed`). `status: "error"` may be reported as "tool error observed", not as RED.
- Degrades 2: write/edit target path and tool name strings are not verified, so hook-based write-target observation is `NOT_OBSERVED`. Scope/ChangeSet comes from the baseline-relative Git snapshot (`inspectChangeSet`) instead.

Stop condition for item 3 (test-command text or write target path unavailable AND no safe existing route): NOT triggered. Test-command text is available; the write target has a safe existing route (Git ChangeSet); only exit code and hook write-target are missing, which is the documented continue-with-degradation case.

## Decisions

OUTPUT_ROUTE=showToSession(sessionID, text) via context.session.synthetic({sessionID, text, description, metadata, delivery:'queue', resume:false}) [real-host behaviour UNVERIFIED]
S1D=DEGRADE
HOOK=DEGRADED(no verified execution proof is available from Tool.Result, so RED/GREEN outcome is UNKNOWN; write/edit tool-name strings and target path unverified so write scope is NOT_OBSERVED from the hook and taken from Git ChangeSet; shell tool string is 'shell'; the Strict-side matchRuleInput accepts a plain-prototype input with exactly {command: string, workdir: string, timeout: number, background: false}, but the actual host input shape remains UNVERIFIED)
Stop?: NO
