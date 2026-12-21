# Workflow Launcher G1 (`/justice-run`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the Native TUI command `/justice-run <target>`. For a non-empty single-line target, it fixes one target session, turns on Daily Advisory and then S4 through the existing RPCs, and sends exactly one `session.prompt` with the `brainstorming` skill attached to that fixed session. It sends nothing when, immediately before sending, the TUI observes that the screen or the worktree location has changed (D1a (i)). A Host-side session move that the TUI has not yet observed is not guaranteed to stop the send. If the Owner chooses D1a (ii), G1 is on hold.

**Architecture:** Target validation, prompt-error classification and result text are pure functions in a new runtime module (`workflow-launch.ts`). The orchestration lives inside the existing `createAdvisoryTuiPlugin().setup` closure, because it must share the existing Daily (`inFlight`) and S4 (`s4InFlight`) exclusion sets and the Home session-creation step. That step is first extracted from `runHome` without any behavior change, and `/justice-on` then reuses it. The command is registered in its own fail-open keymap layer.

**Tech Stack:** TypeScript (strict, structural typing only, no runtime `@opencode/*` import in `src/runtime/`), Bun, Vitest, OpenCode 2.5.1 (isolated acceptance only), Superpowers 7.0.2 (isolated acceptance only).

**Spec:** `docs/superpowers/specs/2026-12-19-workflow-launcher-and-phase-routing-design.md`, revision 4 with the G3 §5.3 documentation fix. Only §5.1 (part ①), §2 "初版スコープ" row G1, §4 (the invariant change for the TUI prompt), §8 D1/D1a and §10 L1–L4 apply.

**Approval state (same as the spec's "承認状態" table):**

| Item | State |
| --- | --- |
| G1 (part ①) | Pre-adopted by the Owner (2026-12-20). The adopted version is "revision 4 with the G3 §5.3 documentation fix", spec SHA-256 `7a9c44bac95f7c33568a0a1b88a8a4e045fdd6b7d6cf91b85632c85e87acf00c`. Whether the adoption covers the later review remediation (SRG-001–006) is **NOT_VERIFIED**. |
| This plan | Creation authorized only (2026-12-20). |
| Task 0 and Tasks 1–6 | **Approved (initial adoption; kept as history)** by `HUMAN_OWNER_IMPLEMENTATION_DECISION` (2026-12-20), for G1 (part ①) only; G2, G3, V1 and Superpowers itself are out of scope. Adopted versions: spec SHA-256 `1471d5beb6993a7eaae50bda70852de39137370c6f2a4f482d16edb0dfa127de`, this plan SHA-256 `d9b35576c2203af66fd132a9c307dc5f922951d1edc39214a888a042c060f5d8`. Task 0 (A4a) runs first, and Task 1 starts only if A4a passes. |
| Revised plan (the version used for acceptance) | Adopted by the Owner (2026-12-21) for G1 only. See the spec's approval table: target commit `83c0d1804fce71396d27befa500ab8de28946cac`; the SHA-256 recorded there identifies the plan as of that commit, not this file after later documentation edits. |
| D1a (scope of the worktree-move guarantee) | **(i) adopted** (Owner decision, 2026-12-20). The send is stopped only when the TUI observes a mismatch with the fixed session or the start location immediately before sending. The residual risk that a Host-side session move not yet observed by the TUI still sends is accepted for the G1 first version; no Host-side guarantee is added. |

**Planning baseline (recorded, not a fixed start point):**

- The plan was written on branch `master` at HEAD `ea9b66a637aba9c641333ebb982be0c7ce51544b` (v6.11.0).
- At that HEAD the spec and this plan are **untracked** (`??`). Git cannot identify their versions.
- At the start of execution, the executor records:
  - their own branch and HEAD;
  - the SHA-256 of the spec and of this plan.
- The executor confirms with the Owner that this is the version the Owner approved. If the Owner has no record, the executor marks the version `NOT_VERIFIED` and stops.
- Neither the start HEAD nor a PR is fixed by this plan.

## Global Constraints

- Scope is G1 only. Out of scope: G2 (automatic switching and method A), G3 (ledger handling, `taskGap`, GAP injection, including the spec §5.3 default-ON for sessions started by `/justice-run`), V1 changes, and any Superpowers change.
- Target (spec §5.1): it must be non-empty and at most 2,000 characters (this plan counts Unicode code points). It must be a single line. Reject `\n` and `\r` before any session creation, RPC or send. Reject other control characters too. The content is not interpreted (it may be a URL or free text).
- Send route (spec §5.1, §10 L1), and the only one: `client.session.prompt({ sessionID: <fixed>, text: <target>, skills: [{ id: "brainstorming" }] }, { signal })`. Never call `session.command`. Never try another skill ID or route. Never pass `id` (this plan never resends, so it does not need an idempotency key).
- Fixed session (spec §5.1): Home → the session created and navigated to in step 1. In-session → the session that was current at invocation. All later operations target only this ID. It is never re-resolved from the screen.
- Order: (1) Home only: create and navigate; (2) Daily ON (existing `justice-daily-advisory` RPC); (3) S4 ON (existing `justice-s4-advisory` RPC); (4) send.
- Exclusion: hold `HOME_ON_KEY` (Home only) plus the fixed session ID in both `inFlight` and `s4InFlight` until step 4 has settled (spec §5.1: extended from "until Daily ON ends" to "until send ends").
  - From Home, both sets are claimed for the created session **before navigation** exposes it.
  - Each lock is released only if this invocation acquired it (track ownership per lock). A BUSY or failure exit never releases a lock that another command holds.
- Expected state immediately before step 4: not disposed, `router.current()` is `{ type: "session", sessionID: <fixed> }`, and `ctx.location.directory` equals the directory captured at invocation. On mismatch, send 0 times.
  - This check covers only a mismatch that the **TUI has observed** (spec §5.1 "期待状態の確認で保証できる範囲", D1a (i)).
  - The 2.5.1 Host accepts `session.prompt` at the session's current Host-side Location, with no expected-location condition. A Host-side move that the TUI has not yet observed is **not** guaranteed to stop the send.
  - No task adds a Host-side guarantee or a workaround for it (D1a (i) is adopted; (ii) is not adopted).
- Partial failure (spec §5.1): a step-1 failure sends nothing and ends. If step 2 or 3 is not established or unknown, show it and continue. A Host typed error at step 4, raised before acceptance, means "send failed": `ConflictError`, `InvalidRequestError`, `SessionNotFoundError`, `SkillLoadError`, `LocationNotFoundError`, `UnauthorizedError`. A transport error, timeout or any other error at step 4 means "unknown": never resend. Show the result in one final dialog.
- Fixed English texts only. They never contain absolute paths, raw error messages or credentials. The only error detail allowed is the Host `_tag` identifier.
- `/justice-on` and all other existing commands keep their exact behavior and texts.
- Invariants (AGENTS.md): pure core untouched; fail-open (nothing throws into the Host); `readonly` public types; one public tool unchanged.
- Commands run in the devcontainer as root (`docker exec -u root -w /workspaces/justice <container> bun run …`). Git runs on the host only. Commit steps run only if the Owner authorized commits for the execution session, and only on a non-`master` branch. Otherwise skip them and report the uncommitted diff.
- Isolated acceptance results are PASS / FAIL / BLOCKED / NOT_RUN per item. Unit tests never substitute for acceptance items. G1 is never reported as PASS while any item in "Acceptance status" below is not PASS.

## Review Focus

1. **Surrounding spaces or a space-only target**: the Host passes the raw argument after the command name (the Spike `run-start` log shows `input` without `/justice-run`). Leading and trailing U+0020 are trimmed, and a space-only target is `EMPTY`. Pinned in Task 1 (`trims surrounding spaces…`).
2. **Line breaks other than `\n`**: a lone `\r`, U+2028, U+2029 and U+0085 are rejected as `MULTILINE`, and a tab or NUL as `CONTROL_CHAR`. Pinned in Task 1 (`rejects every line-break form…`).
3. **Dispatch without an argument** (palette or programmatic `run()` with `input === undefined`): `EMPTY` rejection with zero create/RPC/prompt calls. The command is not added to the palette. Pinned in Task 3 (`rejects a missing argument…`).
4. **Plugin disposed while waiting for an RPC or the prompt**: no send after dispose, nothing displayed, and no resend when the prompt settles later. Pinned in Task 3 (`does not send after dispose…`) and Task 3 (`shows nothing and never resends when disposed while the prompt is pending`).
5. **Overlapping Justice commands on the fixed session** (`/justice-on`, `/justice-s4-on`, a second `/justice-run`; and `/justice-on` at Home during a Home `/justice-run`): BUSY with no second RPC or prompt. Also covers an S4 command typed at the moment Home navigation exposes the created session. Only the locks this invocation acquired are released, on every exit path. Pinned in Task 3 (`holds both exclusion sets until the send settles`, `never releases a lock another command holds`) and Task 4 (`shares the Home key with /justice-on`, `blocks an S4 command started during navigation`).

---

## File Structure

| File | Change | Responsibility |
| --- | --- | --- |
| `src/runtime/workflow-launch.ts` | Create | Pure launch vocabulary: constants, `validateLaunchTarget`, `classifyPromptError`, `stepOutcomeOf`, `renderLaunchReport`, `renderTargetRejection`. No Host access. |
| `tests/runtime/workflow-launch.test.ts` | Create | Unit tests for the pure module. |
| `src/runtime/advisory-tui.ts` | Modify | Context type additions (`session.prompt`, `slash.arguments`, `run(input)`); extract `openHomeSession` from `runHome` (lines 251–372); add `runLaunch`; register a third fail-open layer; update the header comment (lines 1–9). |
| `tests/runtime/workflow-launcher-tui.test.ts` | Create | Orchestration tests with a harness that separates the Daily and S4 RPCs, and `prompt`. |
| `tests/runtime/advisory-tui.test.ts` | Modify | Lines 183–195: the layer count becomes 3 and the name list gains `justice-run`. All `/justice-on` Home tests (lines 253–630) stay unchanged as the regression guard for Task 2. |
| `tests/unit/s4-model-config-tui.test.ts` | Modify | Line 165: `toHaveLength(10)` → `toHaveLength(11)`. |
| `src/opencode-v2-tui.ts` | Modify | Doc comment only (lines 5–12): list `/justice-run` and its single prompt exception. |
| `SPEC.md` | Modify | Line 67: state the single prompt exception. |
| `docs/usage.md`, `docs/usage.ja.md` | Modify | "Start a session and work" / "Session開始から実装まで": add `/justice-run` (English first, then Japanese). |

AGENTS.md: no edit. At `ea9b66a6` it contains no TUI-prompt invariant (spec §4 asks to update "該当記述"; there is none).

---

### Task 0: Pre-start check — skill ID `brainstorming` in the normal Superpowers install (A4a)

Run this only after the Owner has approved implementation, and before Task 1. It changes no repository file and builds no product code. The Justice plugin is **not** loaded, and nothing is sent to any session.

**Files:** none in the repository. The isolated Host and its configuration live in a temporary directory outside the repository.

- [ ] **Step 1: Prepare the isolated Host.**
  - Binary: `$HOME/.local/opt/opencode-v2-2.5.1/`. Confirm that `opencode --version` prints `opencode v2.5.1`.
  - Start it with `env -i`, temp `HOME`/`XDG_*` directories, `OPENCODE_DISABLE_PROJECT_CONFIG=1` and `--standalone`.
  - Use a disposable Git fixture.
  - Install Superpowers 7.0.2 in its **normal V2 form**: `"plugins": [<local copy of the 7.0.2 repository directory containing index.js>]`, as in its `.opencode/INSTALL.md`. Do **not** use `skills.paths` (the Spike used that).
  - Do not use any real credential, LLM or user configuration.
- [ ] **Step 2: Check resolution on the Host.**
  - Use the Host's own skill listing (the 2.5.1 `skill.list` operation, through the isolated Host's `api --standalone` interface).
  - Confirm that a skill whose ID is exactly `brainstorming` is listed for the fixture location.
  - Record only the result: present, absent, or the shape of the IDs (for example "namespaced"). Do not record paths or skill content.
- [ ] **Step 3: Decide.**
  - **A4a PASS**: the ID `brainstorming` is present. Continue with Task 1.
  - **A4a FAIL**: the ID is absent, including when only a namespaced or otherwise different ID exists. Stop and return to the Owner. Do **not** change the skill ID or the route, and do not add a fallback (spec §5.1).
  - **A4a BLOCKED**: the listing operation cannot be identified or run. Stop and return to the Owner. Do not substitute a prompt send or any other probe.

A4a proves only that the Host registers `brainstorming`. That the product's actual send resolves it stays with A1 in Task 6.

---

### Task 1: Pure launch vocabulary

**Files:**
- Create: `src/runtime/workflow-launch.ts`
- Test: `tests/runtime/workflow-launch.test.ts`

**Interfaces:**
- Consumes: `AdvisoryRpcResponse` (`src/runtime/advisory-rpc.ts`), `S4RpcResponse` (`src/runtime/s4-rpc.ts`). Both are `{ outcome: "OK" | "REJECTED" | "UNAVAILABLE"; text }`.
- Produces:

```ts
export const WORKFLOW_LAUNCH_COMMAND = "justice-run";
export const WORKFLOW_LAUNCH_SKILL_ID = "brainstorming";
export const WORKFLOW_LAUNCH_TARGET_MAX = 2000; // Unicode code points
export const WORKFLOW_LAUNCH_TITLE = "Justice: Workflow launch";
export type LaunchTargetRejection = "EMPTY" | "MULTILINE" | "CONTROL_CHAR" | "TOO_LONG";
export type LaunchTargetResult =
  | Readonly<{ ok: true; target: string }>
  | Readonly<{ ok: false; reason: LaunchTargetRejection }>;
export function validateLaunchTarget(raw: unknown): LaunchTargetResult;
export type PromptErrorClass = Readonly<{ kind: "FAILED"; tag: string }> | Readonly<{ kind: "UNKNOWN" }>;
export function classifyPromptError(error: unknown): PromptErrorClass;
export type StepOutcome = "ESTABLISHED" | "NOT_ESTABLISHED" | "UNKNOWN";
export function stepOutcomeOf(response: Readonly<{ outcome: string }> | null): StepOutcome;
export type SendOutcome =
  | Readonly<{ kind: "SENT" }>
  | Readonly<{ kind: "NOT_SENT_STATE_CHANGED" }>
  | Readonly<{ kind: "FAILED"; tag: string }>
  | Readonly<{ kind: "UNKNOWN" }>;
export type LaunchReport = Readonly<{ sessionID: string; daily: StepOutcome; s4: StepOutcome; send: SendOutcome }>;
export function renderLaunchReport(report: LaunchReport): string;
export function renderTargetRejection(reason: LaunchTargetRejection): string;
```

Rules the tests pin:

- `validateLaunchTarget` checks in this order:
  1. A non-string is `EMPTY`.
  2. If the **raw** string contains `\n`, `\r`, U+0085, U+2028 or U+2029, it is `MULTILINE`.
  3. Trim leading and trailing U+0020 only. An empty result is `EMPTY`.
  4. Any remaining code point in U+0000–U+001F, U+007F or U+0080–U+009F is `CONTROL_CHAR`.
  5. More than `WORKFLOW_LAUNCH_TARGET_MAX` code points is `TOO_LONG`.
  6. Otherwise the result is `ok` with the trimmed text.

  Rejecting U+0085/U+2028/U+2029 is this plan's reading of "対象は 1 行に限る".
- `classifyPromptError` returns `FAILED` only when `error` is a non-null object whose `_tag` is one of `InvalidRequestError`, `SessionNotFoundError`, `SkillLoadError`, `ConflictError`, `LocationNotFoundError` or `UnauthorizedError`. These are the typed errors that 2.5.1 `session.prompt` can return before acceptance:
  - the protocol declares `ConflictError`, `InvalidRequestError`, `SessionNotFoundError` and `SkillLoadError` (`protocol/src/groups/session.ts`);
  - the server maps `Session.SkillNotFoundError` to `InvalidRequestError` and `Skill.LoadError` to `SkillLoadError` (`server/src/handlers/session.ts`);
  - the session-location middleware adds `LocationNotFoundError`;
  - §10 L4 observed `InvalidRequestError: Skill not found`. Everything else is `UNKNOWN`: `ClientError` (any `reason`), `AbortError`/`TimeoutError`, `SchemaError`, other tags, non-objects and thrown strings.
- `stepOutcomeOf`: `null` → `UNKNOWN`; `"OK"` → `ESTABLISHED`; anything else → `NOT_ESTABLISHED`.
- `renderLaunchReport` returns exactly these lines:
  1. `Justice workflow launch (advisory only; not an approval or a completion verdict)`
  2. `Session: <sessionID>`
  3. `Daily Advisory ON: <step text>`
  4. `S4 Advisory ON: <step text>`
  5. `brainstorming: <send text>`

  Step text: `established` / `not established (continued)` / `unknown, not confirmed (continued)`.

  Send text:
  - SENT: `sent once to this session`
  - NOT_SENT_STATE_CHANGED: `not sent (the TUI saw the screen or the worktree location change before sending)`
  - FAILED: `send failed (<tag>); not retried and no other route was tried`
  - UNKNOWN: `result unknown (the request may or may not have been processed); not resent`
- `renderTargetRejection` returns `Justice: /justice-run accepts one non-empty line of at most 2000 characters without control characters. Nothing was created or sent.` followed by ` (reason: <REASON>)`.

- [ ] **Step 1: Write the failing tests** in `tests/runtime/workflow-launch.test.ts`:

```ts
describe("validateLaunchTarget", () => {
  it("accepts one line verbatim, including URL query, quotes, Japanese, $HOME and backticks", () => {
    const s = 'https://github.com/o/r/issues/42?x=1&y=2#frag "引用" 日本語 $HOME `tick`';
    expect(validateLaunchTarget(s)).toEqual({ ok: true, target: s });
  });
  it("trims surrounding spaces and treats a space-only target as EMPTY", () => {
    expect(validateLaunchTarget("  a b  ")).toEqual({ ok: true, target: "a b" });
    expect(validateLaunchTarget("   ")).toEqual({ ok: false, reason: "EMPTY" });
    expect(validateLaunchTarget("")).toEqual({ ok: false, reason: "EMPTY" });
    expect(validateLaunchTarget(undefined)).toEqual({ ok: false, reason: "EMPTY" });
  });
  it.each(["a\nb", "a\rb", "a\r\nb", "a\n", "\na", "a\u0085b", "a\u2028b", "a\u2029b"])(
    "rejects every line-break form as MULTILINE: %j", (s) => {
      expect(validateLaunchTarget(s)).toEqual({ ok: false, reason: "MULTILINE" });
    });
  it.each(["a\tb", "a\u0000b", "a\u001bb", "a\u007fb", "a\u009fb"])("rejects control characters: %j", (s) => {
    expect(validateLaunchTarget(s)).toEqual({ ok: false, reason: "CONTROL_CHAR" });
  });
  it("counts code points: 2000 accepted, 2001 rejected", () => {
    expect(validateLaunchTarget("😀".repeat(2000)).ok).toBe(true);
    expect(validateLaunchTarget("a".repeat(2001))).toEqual({ ok: false, reason: "TOO_LONG" });
  });
});
describe("classifyPromptError", () => {
  it.each(["InvalidRequestError", "SessionNotFoundError", "SkillLoadError", "LocationNotFoundError", "ConflictError", "UnauthorizedError"])(
    "%s is a definite failure", (tag) => {
      expect(classifyPromptError({ _tag: tag, message: "Skill not found: brainstorming" })).toEqual({ kind: "FAILED", tag });
    });
  it("treats transport, timeout, schema, unknown tags and non-objects as UNKNOWN", () => {
    const transport = Object.assign(new Error("Transport: The operation timed out."), { name: "ClientError", reason: "Transport" });
    for (const e of [transport, new DOMException("t", "TimeoutError"), { _tag: "SchemaError" }, { _tag: "SessionBusyError" }, "boom", null, undefined])
      expect(classifyPromptError(e)).toEqual({ kind: "UNKNOWN" });
  });
});
describe("renderLaunchReport", () => {
  it("names the session, both ON steps and the send result", () => {
    const text = renderLaunchReport({ sessionID: "ses_1", daily: "ESTABLISHED", s4: "UNKNOWN", send: { kind: "FAILED", tag: "InvalidRequestError" } });
    expect(text.split("\n")).toEqual([
      "Justice workflow launch (advisory only; not an approval or a completion verdict)",
      "Session: ses_1",
      "Daily Advisory ON: established",
      "S4 Advisory ON: unknown, not confirmed (continued)",
      "brainstorming: send failed (InvalidRequestError); not retried and no other route was tried",
    ]);
  });
  it("never contains a raw error message or a path", () => {
    expect(renderLaunchReport({ sessionID: "ses_1", daily: "NOT_ESTABLISHED", s4: "ESTABLISHED", send: { kind: "UNKNOWN" } })).not.toMatch(/\/|Transport/u);
  });
});
```

Also add one `it` per `SendOutcome` kind, asserting the exact send-text line listed above. Add one `it` asserting that `renderTargetRejection("MULTILINE")` ends with `(reason: MULTILINE)` and contains `Nothing was created or sent.`

- [ ] **Step 2: Run and confirm RED** — `docker exec -u root -w /workspaces/justice <container> bun run vitest run tests/runtime/workflow-launch.test.ts`. Expected: FAIL with a module resolution error for `../../src/runtime/workflow-launch`.
- [ ] **Step 3: Implement** `src/runtime/workflow-launch.ts` with the exports and rules above. Use frozen constants. Count code points with `[...s].length`. Use regular expressions with the `u` flag.
- [ ] **Step 4: Confirm GREEN** — same command. Expected: all tests in the file pass.
- [ ] **Step 5: Commit** (only if authorized) — `git add src/runtime/workflow-launch.ts tests/runtime/workflow-launch.test.ts && git commit -m "feat: /justice-run の対象検証と結果表示の語彙を追加"`.

---

### Task 2: Extract the Home session-opening step (no behavior change)

**Files:**
- Modify: `src/runtime/advisory-tui.ts:251-372`
- Test: `tests/runtime/advisory-tui.test.ts` (unchanged; it is the regression guard)

**Interfaces:**
- Produces (inside the `setup` closure; not exported):

```ts
type HomeOpenResult =
  | Readonly<{ kind: "OPENED"; sessionID: string }>            // every lock requested in `claim` is held; caller must release them
  | Readonly<{ kind: "CREATE_FAILED" }>
  | Readonly<{ kind: "UNIDENTIFIED" }>
  | Readonly<{ kind: "LOCATION_MISMATCH"; sessionID: string }>
  | Readonly<{ kind: "MOVED"; sessionID: string }>              // screen or location changed during create
  | Readonly<{ kind: "BUSY"; sessionID: string }>              // a requested lock was already held; nothing acquired
  | Readonly<{ kind: "NAVIGATE_FAILED"; sessionID: string }>    // locks acquired here are released before returning
  | Readonly<{ kind: "DISPOSED" }>;
const openHomeSession: (directory: string, claim: Readonly<{ s4: boolean }>) => Promise<HomeOpenResult>;
```

`openHomeSession` performs exactly the current steps 1–2b of `runHome`: create (with the same `session === undefined` / non-function guard), id validation with `SESSION_ID_RE`, location equality, the dispose check, the "moved during creation" guard, claiming locks for the new ID, and navigate. It shows nothing.

Locks are claimed **before** `navigate`:

1. If `inFlight` has the new ID, or `claim.s4` is true and `s4InFlight` has it, return `BUSY` and acquire nothing.
2. Otherwise add the ID to `inFlight`, and also to `s4InFlight` if `claim.s4` is true.

On `NAVIGATE_FAILED`, it removes exactly the locks it added. `/justice-on` calls it with `{ s4: false }`, so its exclusion and texts stay as today. `/justice-run` (Task 4) calls it with `{ s4: true }`, so an S4 command typed when navigation exposes the session finds the lock already held. `runHome` keeps `HOME_ON_KEY`, the RPC, every text and every display condition (`!disposed && isHome()` for CREATE_FAILED/UNIDENTIFIED/LOCATION_MISMATCH, toast for MOVED and BUSY, dialog for NAVIGATE_FAILED). It maps each `kind` to the same text as today. It releases `HOME_ON_KEY` and the owned session in `finally` as today.

- [ ] **Step 1: Baseline** — `docker exec -u root -w /workspaces/justice <container> bun run vitest run tests/runtime/advisory-tui.test.ts`. Expected: PASS. Record the passed-test count.
- [ ] **Step 2: Refactor** `runHome` onto `openHomeSession(directory, { s4: false })` as described. Do not edit any test. The `{ s4: true }` path is tested in Task 4.
- [ ] **Step 3: Confirm no behavior change** — same command. Expected: PASS with the same count as Step 1, including `pre-prompt opt-in from the home screen` and `session exclusion after the home /justice-on navigated (F-001)`.
- [ ] **Step 4: Commit** (only if authorized) — `git commit -am "refactor: Homeのセッション作成と遷移をopenHomeSessionへ抽出"`.

---

### Task 3: `/justice-run` registration and in-session launch

**Files:**
- Modify: `src/runtime/advisory-tui.ts` (context type at lines 33–74, header comment at lines 1–9, a new `runLaunch`, a third layer after the S4 layer at lines 560–580)
- Modify: `src/opencode-v2-tui.ts:5-12` (doc comment only)
- Create: `tests/runtime/workflow-launcher-tui.test.ts`
- Modify: `tests/runtime/advisory-tui.test.ts:183-195`, `tests/unit/s4-model-config-tui.test.ts:165`

**Interfaces:**
- Consumes: everything from Task 1; `ADVISORY_RPC_DEFINITION`, `parseAdvisoryRpcResponse`, `S4_RPC_DEFINITION`, `parseS4RpcRequest`, `parseS4RpcResponse`; `RPC_TIMEOUT_MS` (45 s).
- Produces:
  - `AdvisoryTuiContext.client.session` gains `prompt?(input: { readonly sessionID: string; readonly text: string; readonly skills: ReadonlyArray<{ readonly id: string }> }, requestOptions?: { readonly signal?: AbortSignal }): Promise<unknown>`.
  - The keymap command type gains `slash.arguments?: true`, and `run` becomes `(input?: string) => void | false | Promise<void>`.
  - Layer 3: `{ mode: "global", commands: [{ id: "justice.launcher.justice-run", title: "Justice: Run workflow (brainstorming)", description: "Turn Daily Advisory and S4 ON, then start brainstorming once with the given one-line target (advisory only)", group: "Justice", slash: { name: "justice-run", arguments: true }, run: (input) => runLaunch(input) }] }`. It has **no** `palette` (it is useless without an argument). It is registered in its own `try/catch`, like the S4 layer.
  - Constant `PROMPT_TIMEOUT_MS = 30_000`. The spec does not fix this value. Timeout means UNKNOWN.

`runLaunch(input?: string): Promise<void>` flow. Never throws: the outer `try/catch` is fail-open.

1. `validateLaunchTarget(input)`. If it is not ok, show `renderTargetRejection(reason)` in a dialog and return. **Do this before reading the route, creating a session or calling any RPC.**
2. Read the route and `ctx.location.directory` (a string of length ≥ 1, else the `ADVISORY_RPC_UNAVAILABLE_TEXT` dialog). If the route is Home, go to Task 4. If it is a session route with a valid ID, the fixed ID is `route.sessionID`. Otherwise show `NO_SESSION_TEXT` as a toast.
3. If `inFlight` or `s4InFlight` has the fixed ID, show a `BUSY_TEXT` toast and return without touching either set. Otherwise add it to both, and record ownership of each lock (`ownsDaily`, `ownsS4`).
4. Daily ON: `rpc(ADVISORY_RPC_DEFINITION).execute({ command: "justice-on", sessionID, directory }, { signal: AbortSignal.timeout(RPC_TIMEOUT_MS), location: { directory } })`, then `stepOutcomeOf(parseAdvisoryRpcResponse(raw))`. A throw means `UNKNOWN`.
5. S4 ON: `parseS4RpcRequest({ command: "justice-s4-on", sessionID, directory })`. If that returns `null`, the outcome is `NOT_ESTABLISHED` and no call is made. Otherwise run the same execute pattern with `S4_RPC_DEFINITION`, then `stepOutcomeOf(parseS4RpcResponse(raw))`. A throw means `UNKNOWN`.
6. Expected state (Global Constraints). On mismatch, the send outcome is `NOT_SENT_STATE_CHANGED`.
7. If `ctx.client.session?.prompt` is not a function, the outcome is `{ kind: "FAILED", tag: "PROMPT_UNAVAILABLE" }` and no call is made. Otherwise call it **once**: `prompt({ sessionID, text: target, skills: [{ id: WORKFLOW_LAUNCH_SKILL_ID }] }, { signal: AbortSignal.timeout(PROMPT_TIMEOUT_MS) })`. Resolve means `SENT`. Reject means `classifyPromptError(e)` mapped to `FAILED`/`UNKNOWN`. There is no retry path in the code.
8. `finally`: remove the fixed ID only from the sets this invocation owns (`ownsDaily` / `ownsS4`). Never remove a lock that another command holds.
9. If not disposed, show `renderLaunchReport(...)` in one dialog via `showPagedDialog(WORKFLOW_LAUNCH_TITLE, text, () => !disposed, text)`, whatever the current screen is (as with the Home `/justice-on` result).

**Test harness** (`launcherHarness(opts)` in the new test file). It follows the `harness()` pattern of `tests/runtime/advisory-tui.test.ts:28-158`, with these differences:
- `client.rpc(def)` dispatches on `def.id`: `ADVISORY_RPC_DEFINITION.id` → `daily`, `S4_RPC_DEFINITION.id` → `s4`.
- It exposes `daily`, `s4`, `prompt`, `create` and `navigate` as `vi.fn`.
- It has a shared `order: string[]` that receives `"create" | "navigate" | "daily" | "s4" | "prompt"`.
- Each of `daily`, `s4`, `prompt` and `create` can be overridden with a function or a deferred promise.
- `setRoute`, `setLocation`, `dialogs` and `toasts` work as in the existing harness.
- `navigate` accepts an optional `onNavigate(sessionID)` callback. The callback runs synchronously inside `navigate`, after the route has changed, so that a test can start another command at the moment the session is exposed.
- The command is found by `slash.name === "justice-run"`.

- [ ] **Step 1: Write the failing tests** (`describe("/justice-run in an existing session")`):

```ts
it("registers justice-run with arguments, in its own global layer, without a palette entry", ...);
  // expect(cmd.slash).toEqual({ name: "justice-run", arguments: true }); expect(cmd.palette).toBeUndefined()
it("turns Daily then S4 ON for the current session and sends exactly one brainstorming prompt to it", async () => {
  await h.command("justice-run").run("https://github.com/o/r/issues/1");
  expect(h.order).toEqual(["daily", "s4", "prompt"]);
  expect(h.daily.mock.calls[0]?.[0]).toEqual({ command: "justice-on", sessionID: SID, directory: DIR });
  expect(h.s4.mock.calls[0]?.[0]).toEqual({ command: "justice-s4-on", sessionID: SID, directory: DIR });
  expect(h.prompt).toHaveBeenCalledTimes(1);
  expect(h.prompt.mock.calls[0]?.[0]).toEqual({ sessionID: SID, text: "https://github.com/o/r/issues/1", skills: [{ id: "brainstorming" }] });
  expect(h.prompt.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  expect(h.create).not.toHaveBeenCalled();
  expect(h.dialogs.at(-1)?.message).toContain("brainstorming: sent once to this session");
});
it.each(["a\nb", "a\r\nb", "a\rb"])("rejects a multi-line target with zero create, RPC and prompt calls: %j", ...);
  // order === []; one dialog containing "Nothing was created or sent."; also from a Home route
it("rejects a missing argument (palette or programmatic dispatch) with zero calls", ...); // run(undefined)
it("sends nothing when the user moved to another session before sending", ...);
  // s4 deferred; setRoute({type:"session",sessionID:"ses_other456"}); release → prompt not called; report "not sent (the TUI saw the screen or the worktree location change before sending)"
it("sends nothing when the worktree location changed before sending, even on the same session screen", ...);
  // s4 deferred; setLocation({directory:"/work/other-worktree"}); route unchanged → prompt not called
it("sends nothing when the user went Home before sending", ...);
it("continues to send when Daily or S4 is REJECTED, UNAVAILABLE or throws, and reports each step", ...);
  // daily → {outcome:"REJECTED",text:"x"}, s4 throws → prompt called once; lines "not established (continued)" / "unknown, not confirmed (continued)"
it("reports a typed Host error as send failed and never retries or uses session.command", ...);
  // prompt rejects {_tag:"InvalidRequestError",message:"Skill not found: brainstorming"}; prompt called 1; client has no `command` access; report contains "send failed (InvalidRequestError)"
it("reports a transport timeout as unknown and never resends", ...);
  // prompt rejects ClientError Transport → called 1; "result unknown"
it("holds both exclusion sets until the send settles", ...);
  // prompt deferred; run /justice-on and /justice-s4-on and a second /justice-run in SID → each BUSY toast, daily/s4/prompt counts unchanged; release → after settle, /justice-on runs its RPC
it("never releases a lock another command holds", ...);
  // s4 deferred for a pending /justice-s4-on in SID; /justice-run → BUSY; a second /justice-s4-on → still BUSY (lock kept); release → lock freed by its owner
it("reports SkillLoadError as send failed without retry", ...);
  // prompt rejects {_tag:"SkillLoadError"} → prompt called 1, no command access, report "send failed (SkillLoadError)", no raw message
it("does not send after dispose while an ON RPC is pending, and shows nothing", ...);
it("shows nothing and never resends when disposed while the prompt is pending", ...);
it("uses only client.rpc and client.session.prompt in an existing session", ...); // accessed ⊆ {"rpc","session"}; session props accessed ⊆ {"prompt"}
```

Update the existing assertions:
- `tests/runtime/advisory-tui.test.ts:186`: `toHaveLength(3)`.
- Lines 188–190: add `"justice-run"` to the expected names.
- `tests/unit/s4-model-config-tui.test.ts:165`: `toHaveLength(11)`.

- [ ] **Step 2: Run and confirm RED** — `docker exec -u root -w /workspaces/justice <container> bun run vitest run tests/runtime/workflow-launcher-tui.test.ts tests/runtime/advisory-tui.test.ts tests/unit/s4-model-config-tui.test.ts`. Expected: FAIL with `command justice-run not registered` in the new file, and failures on the length/name assertions in the other two files.
- [ ] **Step 3: Implement** the context type changes, `runLaunch` (in-session path; the Home branch shows `ADVISORY_RPC_UNAVAILABLE_TEXT` until Task 4) and layer 3. Rewrite the header comment of `advisory-tui.ts` so that "never uses prompt" carries the single exception: one `client.session.prompt` with the `brainstorming` skill per `/justice-run`, to the fixed session, never retried, never `session.command`. Make the same addition to the `opencode-v2-tui.ts` doc comment.
- [ ] **Step 4: Confirm GREEN** — same command. Expected: all pass. The existing test `only ever uses client.rpc (never prompt…)` still passes, because it iterates only `ADVISORY_COMMAND_NAMES`.
- [ ] **Step 5: Commit** (only if authorized) — `git commit -m "feat: セッション内から/justice-runでbrainstormingを1回起動"`.

---

### Task 4: `/justice-run` from Home

**Files:**
- Modify: `src/runtime/advisory-tui.ts` (`runLaunch` Home branch)
- Test: `tests/runtime/workflow-launcher-tui.test.ts`

**Interfaces:**
- Consumes: `openHomeSession` (Task 2), `HOME_ON_KEY`, `runLaunch` steps 4–9 (Task 3).
- Produces: no new names.

Home branch:
1. If `inFlight` has `HOME_ON_KEY`, show a `BUSY_TEXT` toast and return. Otherwise add it.
2. Call `openHomeSession(directory, { s4: true })`, so that both locks for the created session are held before navigation.
3. If the result is not `OPENED`, show one dialog with the matching text below and return. Nothing is sent and there is no Daily/S4 RPC.
   - `CREATE_FAILED`: `Justice: /justice-run did not send anything. Creating an empty session failed; whether a session was created is unknown.`
   - `UNIDENTIFIED`: `Justice: /justice-run did not send anything. The created session could not be identified (left untouched).`
   - `LOCATION_MISMATCH`, `MOVED`, `BUSY`, `NAVIGATE_FAILED`: `Justice: /justice-run did not send anything. Session <id> was created but <reason>; it was left untouched (no ON, no send).` The reasons are `its location does not match the current location` / `the screen or location changed meanwhile` / `a Justice command is already running for it` / `navigation failed`.
   - `DISPOSED`: show nothing.
4. On `OPENED`, the fixed ID is the returned `sessionID`, already held in `inFlight` and `s4InFlight` by this invocation (`ownsDaily = ownsS4 = true`). Continue with Task 3 steps 4–9.
5. `finally`: release `HOME_ON_KEY`, and the fixed ID only from the sets this invocation owns.

- [ ] **Step 1: Write the failing tests** (`describe("/justice-run from Home")`):

```ts
it("creates, navigates, then Daily ON, S4 ON and one prompt, all to the created session", async () => {
  // route Home
  await h.command("justice-run").run("target");
  expect(h.order).toEqual(["create", "navigate", "daily", "s4", "prompt"]);
  for (const call of [h.daily, h.s4]) expect(call.mock.calls[0]?.[0]).toMatchObject({ sessionID: "ses_new1", directory: DIR });
  expect(h.prompt.mock.calls[0]?.[0]).toEqual({ sessionID: "ses_new1", text: "target", skills: [{ id: "brainstorming" }] });
  expect(h.dialogs.at(-1)?.message).toContain("Session: ses_new1");
});
it("sends nothing and calls no RPC when creation fails", ...);              // order === ["create"]
it("sends nothing when navigation fails", ...);                             // order === ["create","navigate"]
it("sends nothing when the screen changed during creation", ...);           // create deferred; setRoute(session other) → navigate 0, prompt 0
it("sends nothing when the user left the created session before sending", ...); // s4 deferred; setRoute(Home) → prompt 0
it("sends nothing when the location changed after navigation, before sending", ...); // s4 deferred; setLocation(other) → prompt 0
it("never re-resolves the target from the screen", ...);
  // daily deferred; setRoute(session "ses_other456") then setRoute back to "ses_new1" before release → prompt sessionID === "ses_new1", called 1
it("shares the Home key with /justice-on", ...);
  // create deferred; /justice-on at Home → BUSY toast, create called 1
it("holds the created session in both exclusion sets until the send settles", ...);
  // prompt deferred; /justice-s4-on in ses_new1 → BUSY; release → lock released
it("blocks an S4 command started during navigation", ...);
  // the harness navigate() runs /justice-s4-on for the new session synchronously inside navigate → BUSY toast; s4 execute called only once (by the launcher)
it("releases exactly the acquired locks when navigation fails", ...);
  // navigateError → afterwards /justice-s4-on and /justice-on in ses_new1 both run their RPC (no stale lock)
```

- [ ] **Step 2: Run and confirm RED** — `docker exec -u root -w /workspaces/justice <container> bun run vitest run tests/runtime/workflow-launcher-tui.test.ts`. Expected: the new Home tests FAIL (create is not called; the dialog shows `ADVISORY_RPC_UNAVAILABLE_TEXT`), and the Task 3 tests still PASS.
- [ ] **Step 3: Implement** the Home branch as specified.
- [ ] **Step 4: Confirm GREEN** — `docker exec -u root -w /workspaces/justice <container> bun run vitest run tests/runtime/workflow-launcher-tui.test.ts tests/runtime/advisory-tui.test.ts`. Expected: all pass, and the `/justice-on` Home suite is unchanged.
- [ ] **Step 5: Commit** (only if authorized) — `git commit -m "feat: Homeから/justice-runでセッション作成後にbrainstormingを1回起動"`.

---

### Task 5: Documentation

**Files:**
- Modify: `SPEC.md:67`, `docs/usage.md` ("Start a session and work", lines 31–64), `docs/usage.ja.md` ("Session開始から実装まで")

- [ ] **Step 1: SPEC.md** — after "Display RPCs do not call an LLM, synthetic message, prompt or session inbox." add one sentence. It says that `/justice-run` is the single exception: per invocation it sends at most one `session.prompt` with the `brainstorming` skill attached to the fixed session. The target is one line. It never uses `session.command` and never retries. It sends nothing when, immediately before sending, the TUI observes that the screen or the location differs from the fixed session and the start location. A Host-side session move that the TUI has not observed is not guaranteed to stop the send. This wording applies under D1a (i); if the Owner chooses (ii), do not implement Task 5, because G1 is on hold. Add `/justice-run (uses the Daily and S4 rows, then session.prompt)` as a note under the RPC table. Do not add a new RPC row.
- [ ] **Step 2: docs/usage.md** — add `/justice-run <one-line target>` as an alternative to steps 2–4 (`/justice-on` + `/justice-s4-on` + starting brainstorming). State:
  - it is one line only;
  - from Home, wait until the session opens;
  - it starts a new Daily epoch in an existing session;
  - "unknown" is never resent, so check the session before running it again;
  - the result is advisory, not an approval;
  - the worktree check stops the send only when the TUI has observed the move (D1a (i)). Do not claim protection against a Host-side session move;
  - the command was accepted only on OpenCode 2.5.1. On 2.3.2 its behavior is `NOT_VERIFIED`. Do not claim support there.

  Then mirror this in `docs/usage.ja.md`.
- [ ] **Step 3: Check** — `docker exec -u root -w /workspaces/justice <container> bunx markdownlint-cli2 SPEC.md docs/usage.md docs/usage.ja.md docs/superpowers/plans/2026-12-20-workflow-launcher-g1.md`. Expected: 0 errors. If markdownlint is not installed in the container, record NOT_RUN. Do not install it.
- [ ] **Step 4: Commit** (only if authorized) — `git commit -m "docs: /justice-run の使い方とTUI prompt例外を記載"`.

---

### Task 6: Full verification and isolated OpenCode 2.5.1 acceptance

**Files:** none in the repository. Acceptance scripts, the wrapper plugin, the Mock Provider and the logs live in a temporary directory outside the repository and are never committed.

- [ ] **Step 1: Fresh full checks** in the devcontainer: `bun run test`, `bun run typecheck`, `bun run lint`, `bun run build`. Expected: all pass, lint 0 errors.
  - Record each command and result.
  - If local `typecheck`/`build` fails with the known SDK-type errors in `opencode-v2-plugin.ts`/`s4-plugin.ts` that also exist on `master`, compare the error count with `master` and report both. Never report a failure as a pass.
- [ ] **Step 2: Prepare the isolated Host.**
  - Binary `$HOME/.local/opt/opencode-v2-2.5.1/`. Confirm that `opencode --version` prints `opencode v2.5.1`.
  - Start it with `env -i`, temp `HOME`/`XDG_*`, `OPENCODE_DISABLE_PROJECT_CONFIG=1` and `--standalone`, inside tmux (PTY).
  - OpenAI-compatible Mock Provider on 127.0.0.1 with a dummy key, with request logging.
  - Disposable Git fixture: `git init` plus one commit, with **one linked worktree** (`git worktree add`) for A2-wt.
  - Justice plugin directory: `dist/`, a minimal `package.json` (`./server`, `./tui`) and `node_modules/jsonc-parser`.
  - **Superpowers 7.0.2 in the same normal V2 install form as Task 0.** Do **not** use `skills.paths`.
  - **Synthetic S4 configuration.** Without it, S4 ON returns `CONFIG_INVALID`: a missing config falls back to the legacy source (`src/runtime/s4-model-config/loader.ts:183-189`, `service.ts:54-55,79-82`).
    - Write a Global `$XDG_CONFIG_HOME/opencode/justice.jsonc` inside the temporary XDG directory.
    - Do **not** copy the two-model `s4-model-config-example:global` example in `docs/configuration.md` and replace its IDs with one Mock ID. That would duplicate the `coding` chain candidates and the `policy.models` keys, which the loader and resolver reject.
    - Use this single-model, single-candidate configuration. It uses only shapes from that example (a single-`model` alias like `fast`, and `@alias` references). Replace `MOCK` with the Mock Provider's model ID as registered in the isolated `opencode.json`, and nothing else:

      ```jsonc
      {
        "schemaVersion": 1,
        "modelAliases": { "main": { "model": "MOCK" } },
        "agents": { "general": { "model": "@main", "categories": ["implementation"] } },
        "categories": { "implementation": { "model": "@main", "agent": "general" } },
        "requests": { "implementer": { "category": "implementation" } },
        "policy": {
          "models": { "MOCK": { "billingRef": "acceptance-dummy", "availability": "AVAILABLE" } },
          "agents": { "general": { "models": ["MOCK"], "categories": ["implementation"] } }
        }
      }
      ```

    - `general` is a native agent of the isolated Host with `mode: subagent`. S4 admits only agents whose mode is `subagent` or `all` (`nativeSnapshotFromLists`, `src/runtime/s4-model-config/service.ts`); `build` is `primary` and yields `CONFIG_INVALID`. Confirm in the isolated Host's agent list that the chosen agent exists with such a mode (Owner decision, 2026-12-21). The file contains no credential.
  - **S4 pre-check.** In a scratch session, before any `/justice-run`, `/justice-s4-on` must return `OK`. If it does not, mark A1 BLOCKED (S4 prerequisite), not FAIL, and record the outcome kind. Do not edit the configuration beyond the `MOCK` substitution in order to pass the check; return to the Owner instead. The pre-check judges only the environment. A1 judges the product.
  - No real credential, LLM or user configuration.
  - If any prerequisite is missing, mark every Step 4 item BLOCKED with the reason and go to Step 5.
- [ ] **Step 3: Acceptance wrapper (outside the repository).** It is a TUI plugin that imports the built `dist/opencode-v2-tui.js` default export and calls its `setup` with a proxy of the Host context. The proxy only observes. It returns exactly the values the Host returned to every product read and call, and it never changes a product decision.
  1. **Counts.** It counts every call to `client.session.create|prompt|command` and `client.rpc(def).execute` (per definition ID).
  2. **Booleans for A2-wt.** It keeps raw values in memory only, for comparison:
     - the `location.directory` value the product read when `/justice-run` started;
     - the `sessionID` the product passed to its Daily ON `execute` (the fixed ID).

     When the product's step 4 decision is reached, it takes the **last** `ui.router.current()` and `location.directory` values the product read before that point, and logs two booleans:
     - `fixedSessionUnchanged`: the last route was `type: "session"` with the fixed ID;
     - `directoryChanged`: the last directory differs from the start directory.

     Step 4 has been reached when `prompt` is called, or when the result dialog opens without a `prompt` call.

     At the same point it logs a third boolean, `hostSessionMoved`. The wrapper computes it with its own `client.session.get({ sessionID: <fixed> })` call; this call is not part of the product and is not counted as a product call. It is true when the Host-side location of the fixed session differs from the start directory.
  3. **What is logged.** Only these booleans and the counts. Never IDs, paths or target text.
  4. **Optional delay.** It can delay the resolution of the real S4 `execute` by N seconds after the real call returns, to open a window before step 4.
  5. **Optional forced timeout.** It can replace only the `signal` given to `prompt` with `AbortSignal.timeout(15)`, to force a transport timeout.
  6. **Callback commands.** It registers the test slash command `/accept-run-newline`, which calls the product `justice-run` command's `run` callback directly with a fixed multi-line string. It is used only for A3-callback.

  Without options the wrapper only observes. Run the product through the wrapper only for the items that need it. A1 also runs once without the wrapper.
- [ ] **Step 4: Acceptance items.** Record each as PASS / FAIL / BLOCKED / NOT_RUN, with a one-line non-sensitive note (no paths, session IDs or target text).
  - **A1-home**: At Home, `/justice-run SPIKE_A1 https://example.invalid/i/1`. Mock: exactly 1 parent request containing `<skill_content name="brainstorming">` and the target. Host DB: 1 user inbox entry, in the created session only. Dialog: Daily and S4 `established`, `sent once`. A1 requires both Daily and S4 to be `established`. A run in which S4 is not established is never an A1 PASS, even if the send succeeded.
  - **A1-session**: The same from an existing session: 1 request, in that session only, and no session created.
  - **A1-s4-not-established** (separate from A1): Temporarily make the synthetic `justice.jsonc` invalid. Then run `/justice-run` from an existing session. Dialog: `S4 Advisory ON: not established (continued)` and `sent once`; Mock 1 request. This shows that the launcher continues after a failed S4 step (spec §5.1). It is not evidence for A1.
  - **A2-screen**: Wrapper delay of 5 s. During the window, run `/new` (to Home) or open another session. Mock: 0 requests. Dialog: `not sent (…changed before sending)`. This is a re-check on product code: the Spike's L3 PASS came from a probe.
  - **A2-wt** (first time, spec §5.1 / D1, claim limited to D1a (i)): Wrapper delay of 5 s. During the window, use a 2.5.1 TUI operation that changes `location.directory` to the linked worktree.
    - The first operation to try is `/worktrees` (TUI command `session.move`, "Manage workspaces"). Pick the linked worktree with the `move` action; it calls `session.move({ sessionID, directory })` for the **same** session (OpenCode 2.5.1 `packages/tui/src/component/prompt/index.tsx:713-722` and `dialog-workspaces.tsx:313-318,373-378`).
    - Record the three booleans together with the counts.
    - **PASS** requires all of the following:
      - the wrapper logs `fixedSessionUnchanged: true` and `directoryChanged: true` for the step 4 decision;
      - the wrapper counts 0 `prompt` calls;
      - the Mock has 0 requests;
      - no new inbox entry exists in any session in the Host DB. Compare entry counts before and after.
    - **FAIL**: both booleans are true and any of the three counts is not 0.
    - **NOT_RUN**: these conditions cannot be produced, for example when no 2.5.1 operation changes the location while the screen stays on the fixed session, or when `fixedSessionUnchanged` is false. Record the operations tried.
    - An A2-screen result never counts as A2-wt.
    - **A2-host (observation only; it never makes A2-wt PASS):** if `hostSessionMoved` is true while `directoryChanged` is false, record whether a `prompt` was sent. That case (Host moved, TUI not yet updated) is outside D1a (i). A send in it is reported to the Owner as evidence for D1a. It is not a FAIL under (i), and it never counts as a PASS under (ii). If the Owner chooses D1a (ii), the worktree row stays not established until a Host-side guarantee exists.
  - **A3-input** (real TUI input; this is the evidence for acceptance criterion 3):
    - Paste `LINE_A⏎LINE_B` after `/justice-run ` with a tmux bracketed paste (`paste-buffer -p`), once from Home and once from a session.
    - **PASS**: the rejection dialog is shown, and the wrapper counts 0 `create`, 0 `rpc.execute` and 0 `prompt`. The Host DB has no new session and no new inbox entry, and the Mock has 0 requests.
    - **FAIL**: the Host truncated the input to its first line and processing started, or any create, RPC or prompt occurred after the paste.
    - **NOT_RUN**: the real input path could not be confirmed, for example when the paste never invokes `/justice-run` and no calls occur. Record what the TUI did.
  - **A3-callback** (direct callback call; evidence for the input validation only):
    - Run `/accept-run-newline` from Home and from a session.
    - **PASS**: the rejection dialog is shown, and the wrapper counts 0 `create`, 0 `rpc.execute` and 0 `prompt`. The DB has no new session, and the Mock has 0 requests.
    - This proves only that the product's validation rejects a multi-line string before any call. It never makes A3-input, criterion 3 or G1 PASS.
  - **A4**:
    - **A4a**: done in Task 0, before implementation. Copy its result here. Do not re-run it in place of A1. A1-home is the evidence that the product's actual send resolves `brainstorming`.
    - **A4b**: In a second isolated Host without Superpowers, run `/justice-run`. Dialog: `send failed (InvalidRequestError)`. Wrapper: `prompt` 1, `command` 0. Mock 0.
    - **A4c**: Use the wrapper's forced 15 ms timeout. Dialog: `result unknown … not resent`. Wrapper: `prompt` exactly 1, `command` 0. Record the Mock count as observed (0 or 1).
    - If A1-home shows `send failed` although A4a passed, record **FAIL** and stop. Do **not** change the skill ID or the route; return to the Owner (spec §5.1).
  - **A5 (exclusion)**: In the wrapper's delay window, type `/justice-s4-on` in the fixed session. Expected: a BUSY toast, and the wrapper shows no second S4 `execute`.
    - The gap at navigation time (an S4 command typed as soon as Home navigation exposes the session) cannot be timed by hand in the PTY. It is covered by the Task 4 unit test `blocks an S4 command started during navigation`. Record it as unit evidence only, never as A5.
- [ ] **Step 5: Report and stop.**
  - Summarize Step 1 and Step 4 for the Owner. Unit results are not substitutes for A1–A5.
  - G1 is reported as PASS only if the rule under "Acceptance status" holds: every required row has passed **by its own required verification**, and the Owner has decided D1a. Otherwise report "G1 not PASS" with the open items.
  - Report any A2-host observation as evidence for the D1a decision.
  - Stop at the Human Owner checkpoint. Review, PR, merge and Issue updates are not started by this plan.

---

## Acceptance status (what the Spike confirmed vs what this plan confirms first)

| Condition | Spike (§10, probe plugin, not product code) | This plan |
| --- | --- | --- |
| `session.prompt` with skill attachment loads brainstorming and carries the target (L1) | PASS (probe, skills copied via `skills.paths`) | Unit: Task 3. Host: A1 (first run of product code) |
| One-line target verbatim (L2) | PASS | Unit: Task 1. Host: A1 |
| Normal path sends once to the fixed session (acceptance criterion 1) | PASS (probe) | A1-home, A1-session — **first confirmation on product code** |
| Screen change before send → 0 (criterion 2, screen) | PASS (probe) | A2-screen — re-confirmation on product code |
| Worktree change before send → 0 (criterion 2, worktree), D1a (i): a move the TUI observed | **NOT_RUN** | Unit: Task 3/4. Host: **A2-wt** (`fixedSessionUnchanged` and `directoryChanged` both true, 0 prompt, 0 Mock, 0 new inbox; `/worktrees` move tried first) — **first confirmation; may remain NOT_RUN** |
| Worktree change before send → 0, D1a (ii): a Host-side move the TUI has not observed | Not checked | **Not guaranteed by the current route** (2.5.1 `session.prompt` has no expected-location condition). A2-host only records evidence. The row is required only if the Owner chooses D1a (ii); it then stays not established |
| S4 ON established in the flow (A1 prerequisite) | Not checked | S4 pre-check in Task 6 Step 2 (synthetic `justice.jsonc`); A1-s4-not-established kept separate |
| `SkillLoadError` reported as send failed, no resend | Not checked | Unit: Task 1/3 only (no Host acceptance item) |
| No S4 overlap at Home navigation time | Not checked | Unit: Task 4 only (cannot be timed in the PTY; never counted as A5) |
| Newline rejected before create/RPC/send (criterion 3) | **UNKNOWN** (could not type a newline) | Unit: Task 1/3. Host: **A3-input only — first confirmation; may remain NOT_RUN**. A3-callback is validation evidence only and never fills this row |
| `brainstorming` registered on the Host in the normal Superpowers install (criterion 4) | Not checked (only via `skills.paths`) | **A4a in Task 0, before implementation — first confirmation** |
| The product's actual send resolves `brainstorming` (criterion 4) | Not checked (probe only) | A1-home, after implementation |
| Unresolved skill → send failed, no other route (criterion 4) | PASS (probe, `no-such-skill`) | Unit: Task 1/3. Host: A4b |
| Unknown result → not resent (criterion 4) | PASS (probe) | Unit: Task 1/3. Host: A4c |
| Exclusion held until send | Not checked | Unit: Task 3/4. Host: A5 — first confirmation |
| Daily ON + S4 ON + send in one flow | Not checked | A1 — first confirmation |

Each row passes only by the verification named for it in the "This plan" column:

- **Host-required rows** (every row that names a Host item: A1, A2-screen, A2-wt, A3-input, A4a, A4b, A4c, A5) pass only when that item is PASS on the isolated 2.5.1 Host. Unit tests never substitute for them. A3-callback never substitutes for A3-input. A2-host never substitutes for A2-wt.
- **Unit-only rows** (`SkillLoadError` reported as send failed; no S4 overlap at Home navigation time) pass when the named Task 1/3/4 unit tests pass in the fresh full `bun run test` of Task 6 Step 1. They need no Host item, and no Host test is defined for them.
- Where a row names both unit tests and a Host item, the Host item decides. The unit tests must also pass in Task 6 Step 1.

G1 stays **not PASS** until all of the following hold (spec §5.1, §8 D1/D1a):

- D1a is decided by the Owner ((i) adopted, 2026-12-20);
- every row required under that decision has passed by its own verification. Under (i), the D1a (ii) row is not required. Under (ii), that row has no defined verification and G1 is on hold.

## Spec Traceability

| Spec | Task |
| --- | --- |
| §5.1 command with `arguments: true` | 3 |
| §5.1 target validation (empty, 2,000, single line, control characters, no interpretation) | 1, 3 (call order) |
| §5.1 fixed session (Home / in-session), no re-resolution | 3, 4 |
| §5.1 send route `session.prompt` + `skills: [{ id: "brainstorming" }]`, no `session.command`, no fallback | 1, 3; A1, A4b, A4c |
| §5.1 initial condition: `brainstorming` resolvable in the target environment | 0 (A4a, before implementation); A1 |
| §5.1 initial condition: newline rejected before creation and send | 1, 3; A3-input (A3-callback: validation only) |
| §5.1 initial condition: no send after a move to another worktree (TUI-observed scope; Host-side scope = D1a) | 3, 4; A2-wt (A2-host: evidence only) |
| §5.1 typed pre-acceptance errors incl. `SkillLoadError` → send failed | 1, 3 |
| §5.1 exclusion claimed before Home navigation, release only owned locks | 2, 3, 4 |
| Approval state and adopted version (spec "承認状態") | Header |
| §5.1 steps 1–4 and exclusion until send | 2, 3, 4; A5 |
| §5.1 expected state before step 4 (screen + location) | 3, 4; A2 |
| §5.1 partial failure (step 1 / steps 2–3 / step 4 typed / unknown, no resend), one final dialog | 1, 3, 4; A4 |
| §5.1 existing commands kept | 2 (regression), 3 (layer tests) |
| §4 invariant change (TUI prompt exception), SPEC/AGENTS update | 3 (comments), 5 |
| §9 wording without paths or credentials | 1 |
| §7 step 3 / §8 D1 initial acceptance conditions; G1 not PASS until confirmed | 0, 6 |
| §5.2 / §5.3 (G2, G3; including the G3 marker re-check added by SRG-006) | Out of scope |
