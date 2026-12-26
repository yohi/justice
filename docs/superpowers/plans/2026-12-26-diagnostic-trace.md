# Diagnostic Trace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (Native, chosen by the Human Owner). One session implements the tasks in order. Per-task subagents and an independent review, including that skill's final review, are not required steps; run them only if the Owner asks. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Status: design and plan accepted; implementation start is NOT AUTHORIZED.** Do not start any task, commit or Host run without a separate Human Owner approval.

**Goal:** Let the owner trace, from `/justice-status` at the current location, how Daily / S4 / Routing state and Session State Context changed across Worktree creation and Session moves.

**Architecture:** A bounded, display-only journal lives once per server process on `globalThis`. Existing handlers notify a per-instance recorder after their own work is done; `/justice-status` appends the formatted trace. No product decision reads the journal.

**Tech Stack:** TypeScript, Zod v4, Vitest, Bun, OpenCode SDK 2.5.1 (devcontainer).

**Spec:** `docs/superpowers/specs/2026-12-26-diagnostic-trace-design.md`

## Global Constraints

- `options.diagnostics: { enabled: true }`, strict object, default OFF, read once at registration. Without it all output is identical to v6.16.0, and that instance neither reads nor defines the `globalThis` property, even when another instance has created it.
- Share evidence, never state: no epoch, baseline, snapshot or opt-in is read from or restored from the journal.
- Limits: 32 sessions, 40 events per session, 64 instances, 400 characters per trace line.
- Store only values from the fixed lists of the design §6.3, compared by exact membership. A regular expression is never the vocabulary check.
- Record a Session event only after an existing `session.get` result proved id, project, no parent, a valid `location.directory` and no `location.workspaceID` (design §6.4). This check is for diagnostics only; do not change or reuse the existing top-level `workspaceID` checks.
- Show only instances referenced by the confirmed session's retained events, plus the current instance.
- Never infer a move or a session's whereabouts. A line's location is where the record was made.
- Never store or show raw Session / Project IDs, absolute paths, prompts, tool input or output, configuration or error messages.
- No new tool, RPC, command, hook, event subscription, dependency, `session.get`, Git or LLM call.
- Every recorder call is synchronous, runs after the existing operation, and never throws.
- `src/core/**` imports no `@opencode-ai/*`. Tests use mocks and no `any`.
- Run commands inside `.devcontainer/`; run Git on the host, never on `master`.

## Review Focus

- The same `session.moved` delivered twice, or to two instances at one location: one `MOVED` entry (Task 2).
- `/justice-on` superseded by a newer request: only the newer result is recorded, no failure entry (Task 5).
- A context request finishing after its instance ended: nothing is added and the end time is kept (Tasks 2 and 4).
- Something else already occupies the journal symbol, or it is malformed: fall back to `INSTANCE_ONLY`, never throw (Task 2).
- A slow positive `session.get` that began before a failure, a foreign result or a move to a workspace: it does not restore attribution (Task 2).
- Trace formatting fails: the existing STATUS text survives, followed by `trace: UNKNOWN` (Task 5).

## Dependencies

Task 1 → Task 2 → **Task 3 (Host sharing gate)** → Tasks 4, 5 and 6 (independent; done in this order) → Task 7 → Task 8.

Tasks 3 and 8 run a Host and each need an approval that names them. Task 4 must not start before Task 3 passed.

## Start Conditions

All must hold before Task 1; otherwise report and stop.

- [ ] The Human Owner explicitly approved the implementation start, and stated whether commits and Task 3 are included.
- [ ] `HEAD` is `c61e0e4153d7732be68cadb0d27e1c8e6f9c31ec`, or the difference was reported and accepted. The only untracked files are this plan and its spec.
- [ ] Work happens on a feature branch, not `master`.
- [ ] In the devcontainer, `node_modules/@opencode/plugin/package.json` has version `2.5.1` (the host copy was `2.3.2` on 2026-12-26), and `typecheck`, `lint`, `test` and `build` pass before any change.

## Stop Conditions

Stop, keep the evidence and ask the Human Owner when:

- any G-01 to G-04 result in Task 3 is `FAIL` or `NOT_RUN`;
- a task needs a changed existing assertion, an extra `session.get`, a new hook, subscription, tool, RPC or command, a private API, a file, or a different limit;
- journal data would have to reach a product decision, or a state, epoch or opt-in would have to be shared;
- the same step still fails after two corrected attempts, or a baseline check fails for a reason outside this plan.

---

### Task 1: Vocabulary, options and formatter

**Files:**

- Create: `src/core/diagnostic-trace/events.ts`, `src/core/diagnostic-trace/format.ts`
- Test: `tests/core/diagnostic-trace/events.test.ts`, `tests/core/diagnostic-trace/format.test.ts`

**Interfaces:**

- Consumes: `FeatureState` and `SessionStateView` from `src/core/session-state/format.ts`.
- Produces:

```ts
export type DiagnosticsOptions = "DISABLED" | "ENABLED" | "CONFIG_INVALID";
export function parseDiagnosticsOptions(raw: unknown): DiagnosticsOptions; // never throws

export type ContextOmission =
  | "DUPLICATE_MARKER" | "DISPOSED" | "BUILD_FAILED" | "ADD_FAILED"; // attribution was confirmed first
export type UnattributedReason = "SCOPE_MISMATCH" | "SESSION_READ_FAILED" | "EVENT";
export type ContextRegistration =
  | "REGISTERED" | "DISABLED" | "CONFIG_INVALID" | "CONTEXT_UNAVAILABLE" | "HOOK_FAILED" | "UNKNOWN";

/** Exact lists of the design §6.3. A reason outside its list becomes "UNKNOWN_REASON"; the original is discarded. */
export const TRACE_DAILY_BASELINES = [
  "OK", "GIT_UNAVAILABLE", "NOT_GIT_REPOSITORY", "UNBORN_HEAD", "STAGED_CHANGES_PRESENT",
  "GIT_TIMEOUT", "SNAPSHOT_UNSTABLE", "TOO_MANY_CHANGES",
] as const;
export const TRACE_S4_FAILURES = [
  "CONFIG_INVALID", "NATIVE_READ_FAILED", "ACTIVATION_FAILED", "SNAPSHOT_INVALID",
  "UNSUPPORTED_ENTRY", "DISPOSED", "CONTEXT_UNAVAILABLE",
] as const;
export const TRACE_DAILY_STATE_REASONS = [
  "OFF_EXPLICIT_IN_THIS_INSTANCE", "OFF_HISTORY_UNAVAILABLE", "NO_EPOCH_IN_THIS_INSTANCE",
  "BASELINE_UNAVAILABLE", "GIT_UNAVAILABLE", "NOT_GIT_REPOSITORY", "UNBORN_HEAD", "STAGED_CHANGES_PRESENT",
  "GIT_TIMEOUT", "SNAPSHOT_UNSTABLE", "TOO_MANY_CHANGES",
  "DISPOSED", "NOT_REGISTERED", "READ_FAILED", "STATE_INVALID",
] as const;
export const TRACE_S4_STATE_REASONS = [
  "OFF_EXPLICIT_IN_THIS_INSTANCE", "ON_FAILED_IN_THIS_INSTANCE", "ON_PENDING",
  "NO_RECORD_IN_THIS_INSTANCE", "HISTORY_UNAVAILABLE",
  "CONFIG_INVALID", "CONTEXT_UNAVAILABLE", "LOCATION_MISMATCH", "DISPOSED", "ACTIVATION_FAILED",
  "UNSUPPORTED_ENTRY", "SNAPSHOT_INVALID",
  "HOOK_UNAVAILABLE", "NOT_REGISTERED", "READ_FAILED", "STATE_INVALID",
] as const;
export type DailyBaseline = (typeof TRACE_DAILY_BASELINES)[number] | "UNKNOWN_REASON";
export type S4Failure = (typeof TRACE_S4_FAILURES)[number] | "UNKNOWN_REASON";
export type DailyStateReason = (typeof TRACE_DAILY_STATE_REASONS)[number] | "UNKNOWN_REASON";
export type S4StateReason = (typeof TRACE_S4_STATE_REASONS)[number] | "UNKNOWN_REASON";
export type TraceView = Readonly<{
  daily: "READY" | Readonly<{ state: "OFF" | "UNAVAILABLE" | "UNKNOWN"; reason: DailyStateReason }>;
  s4: "ON" | Readonly<{ state: "OFF" | "UNAVAILABLE" | "UNKNOWN"; reason: S4StateReason }>;
  routing: "ON" | Readonly<{ state: "OFF" | "UNAVAILABLE" | "UNKNOWN"; reason: S4StateReason }>;
}>;
/** Never returns text from the input except listed values. */
export function toTraceView(view: SessionStateView): TraceView;

export type TraceEvent =
  | Readonly<{ kind: "DAILY"; code: "ON"; epoch: number; baseline: DailyBaseline }>
  | Readonly<{ kind: "DAILY"; code: "ON_FAILED"; reason: "INTERNAL_ERROR" }>
  | Readonly<{ kind: "DAILY"; code: "OFF_EXPLICIT" }>
  | Readonly<{ kind: "S4" | "ROUTING"; code: "ON" | "OFF_EXPLICIT" }>
  | Readonly<{ kind: "S4"; code: "ON_FAILED"; reason: S4Failure }>
  | Readonly<{ kind: "ROUTING"; code: "ON_FAILED"; reason: "SESSION_CAPACITY" | "UNKNOWN_REASON" }>
  | Readonly<{ kind: "WORKTREE_CREATE"; code: "COMPLETED" | "FAILED" | "UNKNOWN" }>
  | Readonly<{ kind: "MOVED"; code: "AWAY"; to: string; seq: number }> // `to`: location digest, "OTHER_PROJECT" or "WORKSPACE"
  | Readonly<{ kind: "CONTEXT"; code: "ADDED"; view: TraceView | "LOCATION_MISMATCH" }>
  | Readonly<{ kind: "CONTEXT"; code: "OMITTED"; reason: ContextOmission }>;
/** Frozen copy with only the known fields. Unlisted reason → "UNKNOWN_REASON"; anything else unlisted → null. */
export function normalizeTraceEvent(value: unknown): TraceEvent | null;

export type TraceEntry = Readonly<{
  seq: number; at: string; lastAt: string; count: number; instance: string; loc: string; event: TraceEvent;
}>;
export type TraceInstance = Readonly<{
  instance: string; loc: string; started: string; ended: string | null; context: ContextRegistration;
}>;
export type TraceSnapshot = Readonly<{
  sharing: "PROCESS" | "INSTANCE_ONLY"; since: string; here: string;
  attributed: boolean; // false: no entries, and only the current instance
  current: string; // token of the instance that runs STATUS
  currentUnattributed: Readonly<Record<UnattributedReason, number>>;
  entries: readonly TraceEntry[]; instances: readonly TraceInstance[];
  dropped: number; // this session
  evictedSessions: number; recordFailures: number; // whole process
  moves: "ACTIVE" | "ENDED" | "UNAVAILABLE";
}>;
export const TRACE_LINE_PATTERNS: readonly RegExp[];
/** Never throws; any invalid value yields ["trace: UNKNOWN"]. */
export function formatTrace(snapshot: TraceSnapshot): readonly string[];
export function formatTraceUnavailable(reason: "CONFIG_INVALID" | "CONTEXT_UNAVAILABLE"): readonly string[];
```

- [ ] **Step 1: Write the failing tests.** `events.test.ts`:

```ts
it.each([[undefined, "DISABLED"], [{ enabled: false }, "DISABLED"], [{ enabled: true }, "ENABLED"],
  [{ enabled: "yes" }, "CONFIG_INVALID"], [{ enabled: true, x: 1 }, "CONFIG_INVALID"], [null, "CONFIG_INVALID"]])(
  "parses %j as %s", (raw, expected) => expect(parseDiagnosticsOptions(raw)).toBe(expected));
// Matches /^[A-Z][A-Z0-9_]{0,63}$/, so a format check alone would let it through.
const LOOKALIKE = "AKIAIOSFODNN7EXAMPLE";
const off = (reason: string) => ({ state: "OFF" as const, reason });
it.each([
  { kind: "S4", code: "ON_FAILED", reason: LOOKALIKE },
  { kind: "ROUTING", code: "ON_FAILED", reason: LOOKALIKE },
  { kind: "DAILY", code: "ON", epoch: 1, baseline: LOOKALIKE },
  { kind: "CONTEXT", code: "ADDED", view: { daily: off(LOOKALIKE), s4: off(LOOKALIKE), routing: off(LOOKALIKE) } },
])("replaces an unlisted reason in %j", (event) => {
  const text = JSON.stringify(normalizeTraceEvent(event));
  expect(text).toContain("UNKNOWN_REASON");
  expect(text).not.toContain(LOOKALIKE);
});
it("rejects an unlisted kind, code or value and strips unknown fields", () => {
  expect(normalizeTraceEvent({ kind: LOOKALIKE, code: "ON" })).toBeNull();
  expect(normalizeTraceEvent({ kind: "S4", code: LOOKALIKE })).toBeNull();
  expect(normalizeTraceEvent({ kind: "CONTEXT", code: "OMITTED", reason: "SCOPE_MISMATCH" })).toBeNull();
  expect(normalizeTraceEvent({ kind: "S4", code: "ON", path: "/home/x" })).toEqual({ kind: "S4", code: "ON" });
});
```

`events.test.ts` also checks that `toTraceView` keeps every listed reason unchanged, and that a lookalike in one feature does not change the other two.

`format.test.ts` asserts, with a fixture that mirrors the design §8 example:

- the output equals the §8 example text line by line (UTC times, labels `HERE` / `OTHER_1`);
- no entries → contains `trace.events: NOT_OBSERVED (no retained record)`;
- no inference (design §6.1), each with the entries in the given order and exactly one `trace.N` line per entry, no other event line:
  - A `S4 ON`, A `MOVED` to B, B `CONTEXT ADDED`, A `S4 ON_FAILED` → the last line shows A's location and `S4 ON_FAILED`; there is one `MOVED` line, and none to A;
  - B `CONTEXT ADDED`, then a late A `MOVED` to B → order kept, not sorted by meaning;
  - A entry, then B entry without `MOVED` → no `MOVED`, `gap` or `move=` text;
  - several results at one location → all shown;
- `to` equal to `here` → `to=HERE`; `"OTHER_PROJECT"` → `to=OTHER_PROJECT`; `"WORKSPACE"` → `to=WORKSPACE`, never `HERE` or `OTHER_n`;
- `attributed: false` → `trace.events: UNAVAILABLE (SESSION_NOT_ATTRIBUTED)`, a head line with `events=UNAVAILABLE dropped=UNAVAILABLE`, one instance line and no `trace.1`; `instanceUnattributed=` appears on the current instance's line only: all 0 → `NONE`, otherwise `REASON:n` joined by `,` in the type's order;
- an `instances` item that is neither `current` nor referenced by an entry → `["trace: UNKNOWN"]`; `evictedSessions` and `recordFailures` appear only on the `trace.process` line;
- `dropped: 3` → `dropped=3`; an instance that is referenced but missing from `instances` → `started=UNKNOWN ended=UNKNOWN context=UNKNOWN`;
- every line matches one of `TRACE_LINE_PATTERNS` and is ≤ 400 characters, including a `CONTEXT` line with the longest listed reason in all three places and `count=9007199254740991`; no line contains a `loc` digest;
- `{ ...snapshot, since: "/home/x" }` → `["trace: UNKNOWN"]`.

- [ ] **Step 2: Run** `bun run vitest run tests/core/diagnostic-trace`. Expected: FAIL (modules not found).
- [ ] **Step 3: Implement both files.** Fixed copy (`trace:` head, `trace.process`, `trace.coverage`, `trace.note`, `trace.location`) is verbatim from the design §8. Number `OTHER_n` by first appearance in instances, then entries.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** (only if authorized): `feat: 診断トレースの語彙と表示を追加`

### Task 2: Bounded journal and process sharing

**Files:**

- Create: `src/runtime/diagnostic-journal.ts`
- Test: `tests/runtime/diagnostic-journal.test.ts`

**Interfaces:**

- Consumes: Task 1 types.
- Produces:

```ts
export const JOURNAL_SYMBOL: symbol; // Symbol.for("@yohi/justice/diagnostic-journal/1")
export const JOURNAL_LIMITS: Readonly<{ sessions: 32; eventsPerSession: 40; instances: 64 }>;

/** Settled once; later calls are ignored. Keeps no raw value. */
export type SessionReadTicket = Readonly<{ done(session: unknown): void; failed(): void }>;
export type DiagnosticRecorder = Readonly<{
  /** Call right before an existing `session.get`; settle with its result or failure (design §6.4). */
  beginSessionRead(sessionID: string): SessionReadTicket;
  /** Dropped and counted as `EVENT` unless attribution is confirmed. */
  record(sessionID: string, event: Exclude<TraceEvent, { kind: "MOVED" }>): void;
  /** Takes a raw `session.moved` event; ignores it when the destination is this directory without a workspace. */
  moved(event: unknown): void;
  setMoves(mode: "ACTIVE" | "ENDED" | "UNAVAILABLE"): void;
  setContextRegistration(value: ContextRegistration): void;
  lines(sessionID: string): readonly string[]; // no events for an unconfirmed session
  end(): void; // nothing is added afterwards
}>;
export type RecorderInput = Readonly<{
  instance: string; // identity.instanceToken()
  directory: string; projectID: string;
  now?: () => number;
  host?: object; // defaults to globalThis; tests pass their own object
}>;
export function createDiagnosticRecorder(input: RecorderInput): DiagnosticRecorder; // never throws
```

The journal object is `{ rev: 1, ... }`, frozen, closes over a `randomBytes(32)` key, and is defined with `enumerable`, `writable` and `configurable` all `false`. Its method names are internal; the recorder is the only caller.

- [ ] **Step 1: Write the failing tests.** Each uses `host = {}` and first confirms the session with `beginSessionRead(id).done({ id, projectID, location: { directory } })` unless noted:

- sharing: recorders for `/a` and `/b` with the same project and host; `/a` records S4 ON; `/b.lines("s1")` contains `OTHER_1 S4 ON` and `sharing=PROCESS`;
- module copies: import the module, `vi.resetModules()`, import it again; both copies on one host see each other's events (this pins the local-plugin loader case);
- isolation: another session, or another `projectID` with the same session ID, shows `NOT_OBSERVED`;
- attribution, `it.each`: never read; `null`; a non-object; another `id`; another `projectID`; no `location`; `directory` missing, empty or relative; `location.workspaceID` set to `"w"` or `null`; top-level `workspaceID`; `failed()` → `record` and `moved` add no entry and count `EVENT`; the read itself counts `SCOPE_MISMATCH`, or `SESSION_READ_FAILED` for `failed()`; `parentID` → no entry and no read count;
- revocation: confirm, record, then each negative result above → later events are only counted, and `lines()` shows `SESSION_NOT_ATTRIBUTED` without the earlier event; a new positive read shows the earlier event again;
- late results: read 1 begins, read 2 begins and fails, read 1 settles positive → still unconfirmed; read 3 begun afterwards confirms. The same with a move to a workspace instead of read 2. A late negative from an older read revokes a newer confirmation;
- revocation numbers: after 33 other sessions were revoked, a positive read that began before the first revocation is rejected, and a new read confirms;
- a ticket settled twice or never settled → only the first call counts; no throw;
- workspace moves: destination `{ directory: "/a", workspaceID: "w" }` seen by the recorder at `/a` → one `to=WORKSPACE` entry, then revoked; the same for another directory; after a new positive read the entry is visible and no `HERE` / `OTHER_n` is shown for it; a move back to `/a` without a workspace adds no entry and does not confirm by itself;
- a `MOVED` to another project is recorded once and then revokes; an event with a readable session but a malformed destination adds no entry and revokes;
- instance scope: sessions `s1` (at `/a`) and `s2` (at `/b`), plus an instance with no events, all in one project, and one instance in another project → `s1` STATUS from `/a` contains only `/a`'s token; from `/b` it contains `/a`'s and `/b`'s; the other tokens, start and end times, locations and context values are absent from the output and from the snapshot passed to the formatter; an unconfirmed session gets only the current instance;
- cross-project mix: recorder P records for `s1`; recorder Q (another project) reads P's `s1` result and records → Q shows `SESSION_NOT_ATTRIBUTED`, P's trace is unchanged;
- counts appear on the current instance's line only; a past instance referenced by the session shows none;
- the confirmed set keeps 32 sessions; the 33rd evicts the oldest confirmation, whose next event is only counted;
- opt-in lifetime: recorder 1 records and ends; a new recorder on the same host reads the old event with its old time and the same `journalSince`, under a new instance token; on a fresh host (process restart) → `NOT_OBSERVED` and a new `journalSince`;
- vocabulary drift: a type-level check that every `S4UnavailableReason`, `S4StatusReason` and non-`ON` `ActivationRecordCode` is listed, and a runtime check that every `GIT_UNAVAILABLE_REASONS` value is listed;
- 41 S4/OFF alternating events → 40 kept, `dropped=1`, oldest gone, order preserved;
- 33 sessions → the least recently updated one shows `NOT_OBSERVED` and `evictedSessions=1`;
- 65 instances → an ended instance is evicted before a live one;
- identical consecutive `CONTEXT` events of one instance → one entry with `count=2`; a different event in between starts a new entry; `DAILY` events are never merged;
- `moved`: destination = own directory → nothing; same `data.sessionID` and `durable.seq` twice, also from two recorders at one directory → one entry; `data.projectID` different → `to=OTHER_PROJECT`; no readable session → nothing and no throw;
- fallback: `host` with `{ rev: 9 }` at the symbol, or a frozen host → works with `sharing=INSTANCE_ONLY`;
- an event rejected by `normalizeTraceEvent` → `recordFailures=1` and no entry; `AKIAIOSFODNN7EXAMPLE` as a reason → `UNKNOWN_REASON`, and the text is in neither the output nor the journal;
- a throwing `now` → no throw, time shown as `UNKNOWN`;
- `end()` → `ended=` time; later `end()` calls keep the first time; a later `record`, `moved` or ticket changes nothing; events remain readable;
- secrecy: record with session `ses_SECRET`, project `prj_SECRET`, directory `/home/secret`; neither `lines()` output nor an inspection of the journal (`util.inspect(journal, { depth: 9, showHidden: true })`) contains `SECRET` or `secret`.

- [ ] **Step 2: Run** `bun run vitest run tests/runtime/diagnostic-journal.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Digest inputs are domain-separated: `session\0<project>\0<session>`, `location\0<directory>`. Reuse the envelope checks of `observeMoved` in `daily-advisory-session.ts` (type, `durable.aggregateID`, `durable.version === 1`, integer `seq`), without its epoch condition. Allow the time value `UNKNOWN` in the Task 1 patterns. Attribution state lives in the recorder: one counter, confirmed digests (32) and last revocation numbers (32). A positive result counts only if its ticket number is greater than both the session's last revocation and the floor; evicting a revocation raises the floor to its number.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** (only if authorized): `feat: プロセス内の有界診断ジャーナルを追加`

### Task 3: Host sharing gate (separate approval)

Proves the premise of the design before any product wiring. No product or test file changes; nothing here is committed.

**Files:** only in a temporary directory outside the repository.

**Minimal fixture:** one plugin with id `justice-journal-gate`, bundled with Task 2's `diagnostic-journal.ts`. Its `setup`:

- creates one recorder from `location.directory`, `location.project.id` and a random instance token;
- keeps one closure variable `localOn = false`, never put in the journal;
- subscribes `session.moved` → `recorder.moved`;
- registers one RPC, `execute({ op: "record" | "lines", sessionID })`. Both call `beginSessionRead`, then `session.get`, and settle the ticket. `record` sets `localOn = true` and records `{ kind: "S4", code: "ON" }`. Both return `{ lines, localOn }`.

It has no UI, no LLM call and no further operation. The same Host also loads the unmodified Justice 6.16.0 build, for G-04 only.

- [ ] **Step 1: Prepare** a pinned OpenCode 2.5.1 with isolated HOME/XDG and its own port, two synthetic repositories (P with one Worktree, Q), and no provider. Drive it over HTTP: create a session, `POST /api/session/{id}/move`, `POST /api/rpc/{id}/execute`.
- [ ] **Step 2: Run G-01 to G-04 with the fixture as a local directory.**

| ID | Action | Pass |
| --- | --- | --- |
| G-01 | `record` at P; move the session to the Worktree; `lines` there | `sharing=PROCESS`, `OTHER_1 S4 ON`, `MOVED AWAY to=HERE`; same server process ID throughout |
| G-02 | change a fixture option so that the plugin is set up again; `lines` at the same location | the old event is present, with a new current instance token |
| G-03 | `lines` for a second session (created at P, called at the Worktree after moving it there without `record`), and for a session in Q | neither shows the first session's event; Q shows only its own instance token, and the second session shows P's token only if its own `MOVED` references it |
| G-03 | `lines` at the Worktree for a third session created there | only the Worktree's instance token; P's token, times and context are absent |
| G-04 | Daily ON at P through Justice's own RPC; after the move, Daily STATUS and fixture `lines` at the Worktree | `continuity=NO_EPOCH_IN_THIS_INSTANCE`; `localOn` is `false` |

- [ ] **Step 3: Repeat with the fixture as an installed package**, served from a loopback registry or a package spec that Host 2.5.1 accepts. Confirm from the plugin list that its source type is `package`. If this form cannot be set up, record `NOT_RUN`; do not infer it from the local result.
- [ ] **Step 4: Decide.** All eight results `PASS` → report them and continue to Task 4 if that is within the approval. Otherwise stop before Task 4 and report the evidence and options. A harness defect may be fixed and rerun; the journal design, the sharing mechanism and the limits may not be changed without the Human Owner.
- [ ] **Step 5: Stop the Host** started here and remove the temporary directory.

### Task 4: Session State Context outcomes

**Files:**

- Modify: `src/runtime/session-state-plugin.ts`
- Test: `tests/runtime/session-state-plugin.test.ts`

**Interfaces:**

- Consumes: `ContextOmission`, `ContextRegistration`. `SessionReadTicket` as a type from Task 2. The wiring maps the view with `toTraceView`.
- Produces: an optional third parameter; the first two are unchanged.

```ts
export type SessionStateObserver = Readonly<{
  registration(value: ContextRegistration): void;
  /** Around the `session.get` this hook already makes. */
  beginSessionRead(sessionID: string): SessionReadTicket;
  added(sessionID: string, view: SessionStateView | "LOCATION_MISMATCH"): void;
  omitted(sessionID: string, reason: ContextOmission): void;
}>;
export async function registerSessionStatePlugin(
  context: SessionStatePluginContext,
  read: (sessionID: string) => SessionStateView,
  observer?: SessionStateObserver,
): Promise<SessionStatePlugin>;
```

- [ ] **Step 1: Write the failing tests** with a recording observer:

| Input | Observer call |
| --- | --- |
| verified root, `HERE` | `added` with the view returned by `read`, after the push |
| root at another directory | `added` with `"LOCATION_MISMATCH"` |
| `parentID` set | ticket `done` only |
| wrong id or project, top-level `workspaceID`, no directory | ticket `done`; never `added` or `omitted` |
| root whose `location.workspaceID` is set | ticket `done`, then the same calls and the same block as today; the recorder, not this hook, refuses attribution |
| marker already present | `omitted DUPLICATE_MARKER` |
| dispose while `session.get` is pending | verified root: `omitted DISPOSED`; otherwise no `omitted` |
| `session.get` rejects | ticket `failed`; never `added` or `omitted` |
| `read` throws | `omitted BUILD_FAILED` |
| `system.push` throws | `omitted ADD_FAILED` |
| option absent / invalid / workspace location / hook rejects / success | `registration` `DISABLED` / `CONFIG_INVALID` / `CONTEXT_UNAVAILABLE` / `HOOK_FAILED` / `REGISTERED` |

Every `session.get` has one ticket, begun before the call and settled before `added` or `omitted`. Also: an observer whose methods all throw leaves the added block identical to the one without an observer, and `session.get` is called exactly once per request.

- [ ] **Step 2: Run** `bun run vitest run tests/runtime/session-state-plugin.test.ts`. Expected: new tests FAIL, existing ones PASS.
- [ ] **Step 3: Implement.** Keep the no-await section from the final `disposed` check to `push`; call `read` once and pass the same view to the formatter and the observer. Notify only after the push, each call in its own try.
- [ ] **Step 4: Run** the same command plus `tests/integration/opencode-v2-session-state.test.ts`. Expected: PASS with no existing assertion changed.
- [ ] **Step 5: Commit** (only if authorized): `feat: 状態 Context の追加・省略を通知`

### Task 5: Daily events, moves, Worktree creation and STATUS

**Files:**

- Modify: `src/runtime/daily-advisory-commands.ts`
- Test: create `tests/runtime/daily-advisory-trace.test.ts`

**Interfaces:**

- Consumes: `DiagnosticRecorder`.
- Produces: `AdvisoryCommandDeps.diagnostics?: DiagnosticTracePort`, exported from `diagnostic-journal.ts`:

```ts
export type DiagnosticTracePort =
  | Readonly<{ state: "ENABLED"; recorder: DiagnosticRecorder }>
  | Readonly<{ state: "UNAVAILABLE"; reason: "CONFIG_INVALID" | "CONTEXT_UNAVAILABLE" }>;
```

- [ ] **Step 1: Write the failing tests:**

- no `diagnostics` → STATUS and Report text equal those of the same scenario before the change (existing suites unchanged);
- ON with a stable baseline → `DAILY ON epoch=1 baseline=OK`; second ON → `epoch=2`; unavailable baseline → the existing reason code;
- an ON superseded by a later OFF → only `OFF_EXPLICIT`; no `ON_FAILED`;
- a handler that throws for a current ON → `ON_FAILED reason=INTERNAL_ERROR`, RPC still `UNAVAILABLE`;
- rejected RPC (other directory, unknown session) → nothing recorded;
- an accepted RPC for a session that was never confirmed → same response as today, no entry, `instanceUnattributed=EVENT:1`, and STATUS shows `SESSION_NOT_ATTRIBUTED`;
- `session.moved` without an active epoch → `MOVED AWAY`, while `movement=` stays absent; stream end → `moves=ENDED`; no event domain → `moves=UNAVAILABLE`;
- `execute.after` with tool `opencode_worktree_create` and status `completed` / `error` / absent → `COMPLETED` / `FAILED` / `UNKNOWN`; `execute.before`, `shell` and `my_opencode_worktree_create` → nothing; the output directory is absent from the trace;
- trace lines are last in STATUS; Report has none; a recorder whose `lines` throws → old text plus `trace: UNKNOWN`; `UNAVAILABLE` port → the single line of the design §8;
- `event.subscribe` and `tool.hook` are called as many times as without diagnostics.

- [ ] **Step 2: Run** `bun run vitest run tests/runtime/daily-advisory-trace.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Record at the end of the ON / OFF handlers and in the `execute` catch (only when the request's generation is current). Call `recorder.moved(ev)` and the Worktree check in their own try, next to `sessions.observeMoved(ev)` and `sessions.observe(input, phase)`.
- [ ] **Step 4: Run** all of `tests/runtime/daily-advisory-*.test.ts`. Expected: PASS with no existing assertion changed.
- [ ] **Step 5: Commit** (only if authorized): `feat: STATUS に診断トレースを追加`

### Task 6: S4 Advisory and Routing events

**Files:**

- Modify: `src/runtime/s4-rpc.ts`, `src/runtime/s4-plugin.ts`
- Test: create `tests/runtime/s4-trace.test.ts`

**Interfaces:**

- Produces: `S4CommandDeps.onTransition?` and `S4PluginOptions.onTransition?`, both `(sessionID: string, event: Extract<TraceEvent, { kind: "S4" | "ROUTING" }>) => void`; and `S4PluginOptions.beginSessionRead?: (sessionID: string) => SessionReadTicket`, used around the command controller's existing `getSession` in `s4-plugin.ts`. The fetched value or the original error is passed on unchanged.

- [ ] **Step 1: Write the failing tests:** S4 ON → `ON`; load failure → `ON_FAILED` with the same reason as the response; OFF → `OFF_EXPLICIT`; superseded ON, rejected request and STATUS → no event; Routing ON / OFF / capacity → `ON` / `OFF_EXPLICIT` / `ON_FAILED SESSION_CAPACITY`; a ticket is settled with the value before `onTransition`, or `failed` when `session.get` rejects (response reason unchanged), and `session.get` is called as often as without it; throwing callbacks and tickets leave response and state identical.
- [ ] **Step 2: Run** `bun run vitest run tests/runtime/s4-trace.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** beside each existing `activationRecords.set` / `routingRecords.set`, except `ON_REQUESTED`. The callback runs after the state change and inside its own try.
- [ ] **Step 4: Run** the new file, `tests/runtime/s4-rpc.test.ts` and `tests/runtime/s4-status-record.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** (only if authorized): `feat: S4 と Routing の遷移を通知`

### Task 7: Wiring, documents and full verification

**Files:**

- Modify: `src/opencode-v2-plugin.ts`, `SPEC.md`, `docs/configuration.md`, `docs/usage.md`, `docs/usage.ja.md`, `docs/operations.md`
- Test: create `tests/integration/opencode-v2-diagnostic-trace.test.ts`

**Interfaces:**

- Consumes: everything above. One recorder per `ENABLED` plugin instance, using the existing `identity` token and passed to Daily, S4 and Session State. Daily's `sessionExists` wraps its existing `session.get` in a ticket: a value, `null` or `undefined` → `done`; any error, including not-found → `failed`, then today's handling. A `DISABLED` instance never calls `createDiagnosticRecorder`.

- [ ] **Step 1: Write the failing integration tests** using the two-instance pattern of `opencode-v2-session-state.test.ts` (main and tree directories):

- default OFF: `Object.getOwnPropertySymbols(globalThis)` lacks `JOURNAL_SYMBOL` and STATUS has no `trace`. Because the property cannot be deleted, run this in its own test file (`opencode-v2-diagnostic-trace-off.test.ts`; Vitest isolates files);
- ON in main → move → STATUS in tree shows main's `DAILY ON`, `S4 ON`, `MOVED AWAY to=HERE`, then tree's `CONTEXT ADDED daily=OFF:NO_EPOCH_IN_THIS_INSTANCE …`; tree's own state lines remain OFF;
- move back → `to=HERE` seen from main and the same `instance`; dispose and set up main again → two `HERE` instances, the first with an `ended` time;
- ON instance and OFF instance side by side: commands, moves and requests in the OFF one add nothing, and its STATUS has no `trace` line;
- ON → dispose → set up OFF → set up ON: the OFF STATUS equals the no-option STATUS and leaves the journal unchanged; the second ON shows the old events with their old times while its Daily / S4 / Routing are OFF;
- a session whose `projectID` differs from the instance: no entry in either project's trace;
- instance scope: with a second session in tree and an instance of another project, STATUS of the first session in main contains neither of their instance tokens;
- a session whose `session.get` starts to return `location.workspaceID`, `null` or an error: today's RPC outcome, Context block and feature states are unchanged, while the trace adds nothing and STATUS shows `SESSION_NOT_ATTRIBUTED` when it still answers;
- S4 ON pending in main, move to tree, Context in tree, then the load fails: main's `S4 ON_FAILED` is shown with its own location, and no line says that the session returned;
- `sessionState` disabled → `context=DISABLED` and no `CONTEXT` entry;
- `diagnostics` invalid, or no project ID, or `workspaceID` set → the matching `trace: UNAVAILABLE (...)` line and no other effect;
- no trace line contains a session ID, project ID or directory.

- [ ] **Step 2: Run** `bun run vitest run tests/integration/opencode-v2-diagnostic-trace.test.ts tests/integration/opencode-v2-diagnostic-trace-off.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the wiring.** Create the recorder before Daily registration in its own try; call `recorder.end()` last in the cleanup, in its own try.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Update the documents**, English first, then the existing Japanese guide: option, how to read each `trace` line, lifetime (server process, not TUI), that turning the option off stops recording and display but does not erase earlier records, that a line's location is not the session's current place, which values are not specific to the session, and that missing events prove nothing. State in `SPEC.md` that the journal is display-only and never an input to a decision.
- [ ] **Step 6: Run the full checks**; the commands are independent, so run typecheck, lint and test in parallel, then build:

```bash
bun run typecheck
bun run lint
bun run test
bun run build
```

Expected: all four succeed with zero errors. `git diff --check` on the host prints nothing.

- [ ] **Step 7: Commit** (only if authorized): `feat: 診断トレースを opt-in で配線`

### Task 8: Final Host acceptance (separate approval)

No product files change. Use a pinned OpenCode 2.5.1, isolated HOME/XDG directories, synthetic repositories and a Mock Provider. Never use the shared service or real configuration.

- [ ] **Step 1: Run AC-03 and AC-04** with the wired product, once as a package and once as a local directory. Set up the isolated Host the same way as in Task 3. On failure, stop and report.
- [ ] **Step 2: Run AC-01, AC-02 and AC-05 to AC-11** of the design §12.2. Isolated Hosts with separate directories and ports may run in parallel.
- [ ] **Step 3: Record the two open observations**: the tool name seen for Worktree creation, natively and through code mode; and whether Location shutdown records `ended`. Either result is acceptable if the trace shows it as observed or `NOT_OBSERVED` correctly.
- [ ] **Step 4: Report** each AC as `PASS`, `FAIL` or `NOT_RUN` with its evidence. Do not repeat AC-01 to AC-10 of PR #486.

## Completion Criteria

- Task 3: G-01 to G-04 are `PASS` in both plugin forms, before Task 4 started.
- Tasks 1, 2 and 4 to 7: all listed tests and the four full checks pass, and no existing assertion was changed.
- Task 8: AC-01 to AC-11 are `PASS`. Any `NOT_RUN` is reported, and the feature is not called verified on a Host.
- Merge, release and enabling the option in a real environment remain Human Owner decisions.
