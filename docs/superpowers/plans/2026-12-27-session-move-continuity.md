# Follow Session Move Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (Native, proposed). One session implements the tasks in order. Per-task subagents and an independent review, including that skill's final review, are not required steps; run them only if the Owner asks. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Status (2026-12-27): approach B' and D-1 to D-7 are accepted; F-001 to F-003 and the final pre-implementation review (design §16) are applied. Task 1 is done and accepted: G-01 to G-04 `PASS` in both forms. Tasks 2 to 6, commits and any other Host run are NOT AUTHORIZED.** Each needs its own approval.

**Goal:** After an owner-permitted Session move to another verified Worktree, turn Daily / S4 / Routing on again at the destination before its first LLM request, without copying any state.

**Architecture:** A small process-wide ledger remembers, per root Session, which features the owner last turned ON and the last Worktree seen. An opt-in context hook, registered just before S4's, compares that Worktree with the Host's current one and, on a verified move, runs the existing ON paths as operation number 0, which every owner operation beats. The hook's wait limit is also the commit limit. An owner OFF given elsewhere is applied to the state an older instance still holds. No move event is read.

**Tech Stack:** TypeScript, Zod v4, Vitest, Bun, OpenCode SDK 2.5.1 (devcontainer).

**Spec:** `docs/superpowers/specs/2026-12-27-session-move-continuity-design.md`

## Global Constraints

- `options.followSessionMove: { enabled: true }`, strict object, default OFF, read once at registration. Without it: no hook, no ledger, no grant, no `globalThis` property, output identical to v6.17.0. The only ledger access allowed there is revoking an entry that already exists, on an explicit owner OFF.
- One limit for waiting and committing: 5,000 ms from the start of `session.get`, on a monotonic clock. A due limit refuses commits even if its timer has not fired. The limit is per run, not a total per instance and session: after a timeout that followed arrival, a return to the same instance through another Worktree may wait up to 5,000 ms again (design §9.3; F-492-02, `CONFIRMED` / `ACCEPTED_RESIDUAL_RISK`, not fixed). After a run is closed or its token is gone, no result of it, success, failure, throw or malformed value, changes state, records, the trace or the ledger.
- Other limits: ledger expiry 24 h since last use; 128 sessions, least recently used evicted; at most 3 attempts before arrival per instance and session, and none after a timeout before arrival.
- The ledger holds owner intents (`ON` / `OFF` / `NONE`), revisions, HMAC digests and a time. Never an epoch, baseline, snapshot, model, configuration, raw ID or path.
- Only owner operations write intents. Automatic activation never does. A grant is issued only for an attributed ON (design §7.3), using the Session value the command already read: no extra `session.get`.
- Acceptance, response text and order of owner ON/OFF stay as in v6.17.0, including `/justice-on` calling `turnOn` before its confirming snapshot.
- Automatic activation runs at most once per instance, session and feature, and only when that instance has handled no ON/OFF for it (`generations`, `activeGeneration`, `routingGeneration`; never `transitions`, activation records or the journal).
- Every automatic commit re-checks, synchronously and immediately before the state change: run open, within the limit, intent `ON` with the same revision, same Worktree.
- After every `await`, an automatic path checks that it is still valid before it looks at the result. `failOff()` and other failure handling run only for a failure of a still valid run; everything else is discarded without effect. Only closing the run tidies unfinished features, once.
- Four separate things: owner operation numbers (existing; order between owner operations), activation tokens (is this work still current), ledger revisions (permission), the limit. Voiding work never issues or changes an operation number.
- The latest explicit OFF wins over an older ON left in another instance, within the range of design §10.4: the OFF was attributed, its ledger entry still exists, and the older instance has the option enabled. This rule only turns features off. A missing entry neither turns anything on nor off.
- The diagnostic journal is never read by this feature, and the feature works the same with diagnostics off.
- No new tool, RPC, command, event subscription, dependency or LLM call. A request without a move costs no I/O.
- Do not change Routing conditions, model precedence, Strict Assurance, Native Permission, V1 or the existing session checks.
- `src/core/**` imports no `@opencode-ai/*`. Tests use mocks and no `any`. No failure reaches the Host.
- Run commands inside `.devcontainer/`; run Git on the host, never on `master`.

## Review Focus

- The owner runs `/justice-s4-on` at the destination before the first request there: S4 is left alone, and Daily and Routing still follow (Tasks 3, 5).
- After an OFF elsewhere, the owner returns and runs `/justice-on` whose Session read is malformed: the local ON stays on, although no grant is issued (Task 3).
- An owner operation has arrived but is still being validated when an automatic activation starts, or when an OFF from elsewhere is applied: the owner's operation decides the final state, however often work was voided before (Task 4).
- An OFF whose Session read fails arrives while an ON is being established: no permission appears afterwards (Tasks 2, 3).
- `session.get`, the root check, Git or an S4 read never settles: the request continues after the limit, later requests do not wait, and a late success or failure changes nothing (Tasks 3, 4).
- A second clone of the same repository, which has the same project ID: nothing is turned on (Tasks 2, 3).

## Dependencies

**Task 1 (Host Gate)** → Task 2 → Task 3 → Task 4 → Task 5 → Task 6.

Tasks 1 and 6 run a Host and each need an approval that names them (Task 1: given on 2026-12-27). Task 2 must not start before the Gate result is accepted.

## Start Conditions

- [x] The Owner accepted approach B' and answered D-1 to D-7 (2026-12-27).
- [x] The Owner accepted the Gate result.
- [ ] The Owner approved Task 2 and the later tasks in scope, stating whether commits are included.
- [ ] The branch is `feat/follow-session-move`. Its merge base with `master` is `6074c2369134c87ff686c9504182076b97b88525`, and `HEAD` is `f53acb3a6b8505927979bbac85a69038917c9fbb` or a descendant that differs from it only in this plan and its spec. Any other difference, including a newer `master`, was reported and accepted.
- [ ] Both documents are tracked on that branch and have the content the Owner accepted (compare the SHA-256 values named in the approval). There is no other change in the working tree.
- [ ] In the devcontainer, `node_modules/@opencode/plugin/package.json` has version `2.5.1` (the host copy was `2.3.2` on 2026-12-27), and `typecheck`, `lint`, `test` and `build` pass before any change.

## Stop Conditions

Stop, keep the evidence and ask the Owner when:

- G-01, G-02 or G-03 is not `PASS` in both plugin forms (fall back to approach C), or G-04 exceeds 5 s;
- a task needs a changed existing assertion, a new RPC, command, subscription or private Host API, or a different limit;
- owner ON/OFF would have to be accepted, rejected or ordered differently from v6.17.0;
- a decision would need the journal, an activation record, or a copied epoch, baseline or snapshot;
- an automatic path would have to write an intent, or beat an owner operation;
- voiding work would have to change an owner operation number;
- the same step still fails after two corrected attempts, or a baseline check fails for a reason outside this plan.

## File Structure

| File | Responsibility |
| --- | --- |
| Create `src/core/follow-session-move/options.ts` | Parse the option |
| Create `src/runtime/follow-ledger.ts` | Bounded ledger, `globalThis` sharing, look-up without creation |
| Create `src/runtime/follow-session-move.ts` | Attribution, eligibility, arrival, limit, commit condition, OFF from elsewhere, hook |
| Modify `src/runtime/daily-advisory-commands.ts` | Automatic Daily entry, owner notification, STATUS line |
| Modify `src/runtime/s4-rpc.ts`, `src/runtime/s4-plugin.ts` | Automatic S4 / Routing entries, owner notification |
| Modify `src/runtime/daily-advisory-session.ts`, `src/runtime/s4-activation-record.ts`, `src/core/session-state/format.ts` | Reason code `OFF_BY_OWNER_ELSEWHERE` |
| Modify `src/core/diagnostic-trace/{events,format}.ts`, `src/runtime/diagnostic-journal.ts` | `FOLLOW` and OFF vocabulary |
| Modify `src/opencode-v2-plugin.ts` | Wiring |

Expected size: about 800 product lines, 80 documentation lines and 1,250 test lines.

---

### Task 1: Host Gate (authorized 2026-12-27)

No product file changes. The fixture plugin, synthetic repository and Mock Provider live outside the repository; evidence is copied to the Git-excluded `.superpowers/sdd/2026-12-27-session-move-continuity/gate-evidence/`; nothing is committed. Reuse the isolation method of `.superpowers/sdd/2026-12-26-diagnostic-trace/gate-evidence/`: pinned 2.5.1, isolated HOME/XDG directories, no shared service, no real provider.

**Fixture:** two `context` hooks. Setup is delayed by 1.5 s before they are registered. The first calls `session.get`, the current `verifyProjectRoot`, `agent.list` and `model.list`, runs `git rev-parse HEAD` and `git status --porcelain` twice, waits 1 s, stores a random mark in an instance variable and pushes it to `event.system`. The second pushes `seen=<mark>`. Both log durations and the compared identities.

- [x] **Step 1: Build the fixture** as a local directory and as a package (`file:<tgz>`).
- [x] **Step 2: G-01.** The Mock Provider makes the agent create a worktree and call the session move tool in one turn. Pass: the first request built at the destination contains the destination's mark and `seen=<mark>`.
- [x] **Step 3: G-02.** Move an idle session over the HTTP API, then send a prompt. Pass: same as G-01.
- [x] **Step 4: G-03.** Pass: `session.get` in the hook returns the destination directory; `projectID` and `location.project.canonical` equal the source's; a second clone with the same remote has the same `projectID` and a different `canonical`.
- [x] **Step 5: G-04.** Repeat G-02 ten times. Pass: no call hangs and the maximum duration, without the 1 s wait, is below 5,000 ms. Report minimum, median and maximum.
- [x] **Step 6: Report** each ID per form as `PASS`, `FAIL` or `NOT_RUN`, stop the Host, remove the temporary directories, and wait for the Owner.

**Result (2026-12-27):** all four `PASS` in both forms; hook time without the wait 14 to 26 ms. Figures and limits: design §14. A Session in a real Workspace: `NOT_RUN`. The 5,000 ms limit stays.

### Task 2: Option and ledger

**Files:**

- Create: `src/core/follow-session-move/options.ts`, `src/runtime/follow-ledger.ts`
- Test: `tests/core/follow-session-move/options.test.ts`, `tests/runtime/follow-ledger.test.ts`

**Interfaces:**

- Consumes: nothing.
- Produces:

```ts
export type FollowOptions = "DISABLED" | "ENABLED" | "CONFIG_INVALID";
export function parseFollowSessionMoveOptions(raw: unknown): FollowOptions; // never throws

export const FOLLOW_LEDGER_SYMBOL: symbol; // Symbol.for("@yohi/justice/follow-session-move/1")
export const FOLLOW_LIMITS: Readonly<{ sessions: 128; idleMs: 86_400_000 }>;
export type FollowFeature = "daily" | "s4" | "routing";
export type FollowIntent = "ON" | "OFF" | "NONE";
/** Raw values are hashed inside the ledger and never kept. */
export type FollowSite = Readonly<{ projectID: string; worktree: string; repository: string }>;
export type FollowGrant = Readonly<{ intent: FollowIntent; rev: number }>;
export type FollowArrival =
  | Readonly<{ kind: "ARRIVED"; grants: Readonly<Record<FollowFeature, FollowGrant>> }>
  | Readonly<{ kind: "OTHER_REPOSITORY" }> // the entry was removed
  | Readonly<{ kind: "NONE" }>; // no entry, expired, or already here
export type FollowLedger = Readonly<{
  rev: 1;
  /** Highest revision given so far. */
  mark(): number;
  /** Attributed ON accepted: writes NONE and returns its revision. Creates the entry; never moves its worktree. */
  begin(sessionID: string, site: FollowSite, feature: FollowFeature): number;
  /** That ON is established: NONE at exactly `rev` becomes ON at the same `rev`; anything else is left alone. */
  establish(sessionID: string, projectID: string, feature: FollowFeature, rev: number): void;
  /** Attributed OFF in an enabled instance. Creates the entry when needed; returns the revision. */
  off(sessionID: string, site: FollowSite, feature: FollowFeature): number;
  /** Existing entry only. "OFF": attributed OFF of an instance that cannot issue. "NONE": unattributed OFF; ON and NONE become
   *  NONE at a new revision, so a pending `establish` fails; OFF is left alone. */
  revoke(sessionID: string, projectID: string, feature: FollowFeature, to: "OFF" | "NONE"): void;
  /** Revision of the feature's OFF when it is the current intent and newer than `mark`. */
  offAfter(sessionID: string, projectID: string, feature: FollowFeature, mark: number): number | undefined;
  /** True when a live entry was last seen in another worktree. Refreshes the entry otherwise. */
  arriving(sessionID: string, site: FollowSite): boolean;
  /** Atomic: compares and advances the worktree, so one move yields one ARRIVED. */
  arrive(sessionID: string, site: FollowSite): FollowArrival;
  /** Intent is ON with exactly `rev`, and the last seen worktree is this one. */
  holds(sessionID: string, site: FollowSite, feature: FollowFeature, rev: number): boolean;
}>;
export function createFollowLedger(now?: () => number): FollowLedger;
/** Undefined when the property is occupied by something else or cannot be defined; there is no private fallback. */
export function acquireFollowLedger(host?: object): FollowLedger | undefined;
/** The ledger another instance created, or undefined. Never defines the property. */
export function findFollowLedger(host?: object): FollowLedger | undefined;
```

- [ ] **Step 1: Write the failing tests.** `options.test.ts` uses the same table as `parseDiagnosticsOptions` (`undefined`, `{ enabled: false }`, `{ enabled: true }`, `{ enabled: "yes" }`, an extra key, `null`). `follow-ledger.test.ts`:

```ts
const A = { projectID: "p", worktree: "/r/main", repository: "/r/main" };
const B = { ...A, worktree: "/r/tree" };
const C = { ...A, worktree: "/r/tree2" };
const CLONE = { projectID: "p", worktree: "/clone", repository: "/clone" };
const on = (l: FollowLedger, site: FollowSite, f: FollowFeature): number => {
  const rev = l.begin("s", site, f);
  l.establish("s", site.projectID, f, rev);
  return rev;
};

it("yields one arrival per move and keeps the permission", () => {
  const l = createFollowLedger();
  on(l, A, "daily");
  expect(l.arriving("s", A)).toBe(false);
  expect(l.arriving("s", B)).toBe(true);
  expect(l.arrive("s", B)).toMatchObject({ kind: "ARRIVED", grants: { daily: { intent: "ON" }, s4: { intent: "NONE" }, routing: { intent: "NONE" } } });
  expect(l.arrive("s", B)).toEqual({ kind: "NONE" });
  expect(l.arrive("s", C)).toMatchObject({ kind: "ARRIVED", grants: { daily: { intent: "ON" } } });
});
it("lets an owner operation at the destination update one feature without hiding the move", () => {
  const l = createFollowLedger();
  on(l, A, "daily");
  on(l, A, "s4");
  l.off("s", B, "daily");
  expect(l.arrive("s", B)).toMatchObject({ kind: "ARRIVED", grants: { daily: { intent: "OFF" }, s4: { intent: "ON" } } });
});
it("does not let a late establishment bring a revoked permission back", () => {
  const l = createFollowLedger();
  const rev = l.begin("s", A, "daily");
  l.revoke("s", "p", "daily", "OFF");
  l.establish("s", "p", "daily", rev);
  expect(l.arrive("s", B)).toMatchObject({ grants: { daily: { intent: "OFF" } } });
});
it("cancels a pending establishment by an unattributed OFF, and lets a new ON through", () => {
  const l = createFollowLedger();
  const rev = l.begin("s", A, "daily");
  l.begin("s", A, "s4");
  l.revoke("s", "p", "daily", "NONE");
  l.establish("s", "p", "daily", rev);
  on(l, A, "routing");
  expect(l.arrive("s", B)).toMatchObject({ grants: { daily: { intent: "NONE" }, routing: { intent: "ON" } } });
  on(l, B, "daily");
  expect(l.arrive("s", C)).toMatchObject({ grants: { daily: { intent: "ON" } } });
});
it("reports only an OFF newer than the mark", () => {
  const l = createFollowLedger();
  const mark = on(l, A, "s4");
  expect(l.offAfter("s", "p", "s4", mark)).toBeUndefined();
  const off = l.off("s", B, "s4");
  expect(l.offAfter("s", "p", "s4", mark)).toBe(off);
  expect(l.offAfter("s", "p", "s4", off)).toBeUndefined();
  on(l, C, "s4");
  expect(l.offAfter("s", "p", "s4", mark)).toBeUndefined();
});
it("refuses another clone and forgets the entry", () => {
  const l = createFollowLedger();
  on(l, A, "s4");
  expect(l.arrive("s", CLONE)).toEqual({ kind: "OTHER_REPOSITORY" });
  expect(l.arrive("s", B)).toEqual({ kind: "NONE" });
});
```

Also assert:

- `holds` is true right after `ARRIVED` for its `rev`; false after OFF, after a new ON (new `rev`), after arrival at another worktree, and after eviction and re-creation of the entry;
- entries are separate per session and per `projectID`; an operation on one feature leaves the other two unchanged;
- `off` without an entry creates one with intent `OFF`; `revoke` without an entry creates none; `revoke(…, "NONE")` changes `ON` to `NONE`, gives a pending `NONE` a new revision, and leaves an `OFF` with its revision alone, so `offAfter` still reports it;
- `revoke` with either target leaves the other features (including a pending one, whose `establish` still works), other sessions and the same session ID under another `projectID` unchanged;
- `holds`, `offAfter` and `mark` change nothing, not even the time of last use;
- `begin` from another repository, or on an expired entry, replaces the whole entry; `off` from another repository changes only that feature of the existing entry;
- expiry: at 86,400,000 ms after the last use the entry is still live, 1 ms later it is not, and a clock that went back also expires it; `arriving` at the same worktree refreshes it;
- the 129th session evicts the least recently used one;
- sharing: two `acquireFollowLedger(host)` calls and `findFollowLedger(host)` return the same ledger; the property is non-enumerable, non-writable and non-configurable; a foreign value or a frozen host returns `undefined` and leaves the host unchanged; `findFollowLedger({})` returns `undefined` and defines nothing;
- no reachable property of the shared object contains the session IDs or directories used by the test (use distinctive values).

- [ ] **Step 2: Run** `bun run vitest run tests/core/follow-session-move tests/runtime/follow-ledger.test.ts`. Expected: FAIL (modules not found).
- [ ] **Step 3: Implement.** Follow `acquireJournal` for the property and its shape check. The key is `digest("session\0" + projectID + "\0" + sessionID)` with an HMAC-SHA256 key held in the closure; `rev` comes from one counter for the whole ledger.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** (only if authorized): `feat: 移動後の再有効化に使う Owner 意思の台帳を追加`

### Task 3: Follow controller

**Files:**

- Create: `src/runtime/follow-session-move.ts`
- Test: `tests/runtime/follow-session-move.test.ts`

**Interfaces:**

- Consumes: Task 2; `verifyProjectRoot(location)` and `RootVerification` from `src/runtime/s4-model-config/service.ts`; `SessionReadTicket` from `src/runtime/diagnostic-journal.ts`.
- Produces:

```ts
export const FOLLOW_LIMIT_MS = 5_000; // waiting and committing
export const FOLLOW_ATTEMPTS = 3; // before arrival, per instance and session
export type FollowUnavailable =
  | "CONFIG_INVALID" | "CONTEXT_UNAVAILABLE" | "ROOT_UNVERIFIED" | "SHARING_UNAVAILABLE" | "HOOK_FAILED";
export type FollowDecision = "REACTIVATE" | "LOCAL_STATE" | "OWNER_OFF" | "NOT_PERMITTED";
export type FollowTraceEvent =
  | Readonly<{ kind: "FOLLOW"; code: "ARRIVED"; daily: FollowDecision; s4: FollowDecision; routing: FollowDecision }>
  | Readonly<{ kind: "FOLLOW"; code: "WAIT_LIMIT" }>
  | Readonly<{ kind: "FOLLOW"; code: "REFUSED"; reason: "OTHER_REPOSITORY" | "ROOT_UNVERIFIED" | "SUPERSEDED" }>;

/** Design §7.3. `session` is an untrusted `session.get` value. Used for issuing, revoking and arrival. */
export function isAttributed(session: unknown, sessionID: string, projectID: string, directory: string): boolean;

export type FollowRun = Readonly<{
  signal: AbortSignal; // aborted when the run closes; for releasing resources only
  confirm(): Promise<boolean>; // a fresh session.get is still attributed; false on error
  /** Synchronous. False once closed, due, revoked or moved. Check after every await, before looking at the result. */
  holds(): boolean;
}>;
/** SETTLED: committed, or a genuine failure was handled. DISCARDED: no longer valid; nothing was changed. */
export type FollowOutcome = "SETTLED" | "DISCARDED";
/** One feature of one instance. */
export type FollowTarget = Readonly<{
  handled(sessionID: string): boolean; // any ON/OFF, owner or automatic, was accepted here
  /** Marks the session handled, then activates. */
  activate(sessionID: string, run: FollowRun): Promise<FollowOutcome>;
  /** Synchronous, idempotent. Voids and tidies an unfinished automatic activation; no effect once it settled or an owner operation took over. */
  abandon(sessionID: string): void;
  /** Synchronous, idempotent. Turns the feature off here as OFF_BY_OWNER_ELSEWHERE and voids work in progress; nothing when it is off and idle. */
  retire(sessionID: string): void;
}>;
export type FollowTargets = Readonly<Partial<Record<FollowFeature, FollowTarget>>>;

/** What Daily and S4 report. Never throws. `session` is the value the command already read; undefined if that read failed. */
export type FollowOwner = Readonly<{
  /** An ON was accepted. Call `established` once it is; not calling it leaves no permission. */
  on(sessionID: string, feature: FollowFeature, session: unknown): Readonly<{ established(): void }>;
  /** An OFF was applied, or could not be accepted for a reason other than a later operation. */
  off(sessionID: string, feature: FollowFeature, session: unknown): void;
  /** Applies a newer OFF from elsewhere. Call before a STATUS or report is built. */
  reflect(sessionID: string): void;
}>;

export type FollowDeps = Readonly<{
  verifyRoot?: (location: unknown) => Promise<RootVerification>;
  ledgerHost?: object;
  monotonic?: () => number; // defaults to performance.now
  observer?: Readonly<{ beginSessionRead(id: string): SessionReadTicket; record(id: string, event: FollowTraceEvent): void }>;
}>;
export type FollowSessionMove = Readonly<{
  /** Undefined unless the option was given. */
  statusLine(): string | undefined;
  owner: FollowOwner;
  /** Registers the context hook. `targets` is read on each use. No-op unless ENABLED. */
  register(targets: () => FollowTargets): Promise<void>;
  dispose(): Promise<void>;
}>;
export async function createFollowSessionMove(context: FollowContext, deps?: FollowDeps): Promise<FollowSessionMove>;
```

`FollowContext` is a structural type like `SessionStatePluginContext`, with `location.project` holding `id`, `directory` and `canonical`. Status copy, exactly:

```text
followSessionMove=ENABLED (owner opt-in; not the current state of any feature)
followSessionMove=UNAVAILABLE (<FollowUnavailable>)
```

Behavior of `owner`; `mark` is per instance, session and feature:

| Call | ENABLED | Not ENABLED (absent, `false`, UNAVAILABLE) |
| --- | --- | --- |
| `on`, attributed | `mark = begin(…)`; `established` calls `establish` | nothing |
| `on`, not attributed | `mark = ledger.mark()`; no write | nothing |
| `off`, attributed | `mark = off(…)` | `findFollowLedger()?.revoke(…, "OFF")` |
| `off`, not attributed | `revoke(…, "NONE")`; `mark = ledger.mark()` | `findFollowLedger()?.revoke(…, "NONE")` |
| `reflect` | for each handled target whose `offAfter(mark)` is a revision: `retire`, then `mark` = that revision | nothing |

- [ ] **Step 1: Write the failing tests** with a fake context, fake targets that log calls, and fake timers. Setup:

- option absent or `false` → `statusLine()` is `undefined`, `register` adds no hook, `ledgerHost` has no symbol, also after `owner.on` and `owner.off`;
- invalid option, `workspaceID` set or missing project fields, `verifyRoot` not ok, occupied symbol, `session.hook` rejecting → the five reasons in the order of the type, and no hook.

`isAttributed`: true for a matching root session; false for another `id`, another `projectID`, `parentID` set, another `location.directory`, `location.workspaceID` set, top-level `workspaceID` set; true when either key exists with the value `undefined`; false for a missing `location`, `null`, `undefined` and a throwing getter.

Owner (every row of the table, with instances A and B on one `ledgerHost`):

- an unattributed ON → B activates nothing; an unattributed OFF → B activates nothing, and A's running feature is not retired;
- `established` after an OFF in another instance → nothing is activated anywhere; the same after an unattributed OFF in the same instance, in another enabled instance and in one without the option; a later attributed ON is followed again;
- an unattributed OFF after an attributed OFF elsewhere → the OFF still retires the older ON;
- an instance without the option: an attributed OFF revokes the existing grant, an ON does nothing, and with an empty `ledgerHost` no property appears;
- A ON → B OFF → `reflect` in A retires only that feature, once; a later owner ON in A, attributed or not, is not retired; A ON → B OFF → B ON → nothing is retired;
- none of these calls uses `session.get`.

Arrival (instance B, ON given through instance A):

- same worktree, or no entry → `session.get` is not called and the hook returns;
- after a move → the targets with intent `ON` and `handled` false are activated once; a second hook call neither reads nor activates;
- decisions: `ON` + handled → `LOCAL_STATE`; `OFF` → `OWNER_OFF`; `NONE` → `NOT_PERMITTED`; one `ARRIVED` event carries all three;
- `session.get` rejects or is not attributed → nothing changes and the worktree is not advanced; the next call tries again; after 3 such calls there is no further read;
- `verifyRoot` fails at arrival → `REFUSED ROOT_UNVERIFIED`, no activation, no retry; other `canonical` → `REFUSED OTHER_REPOSITORY`;
- the hook runs `reflect` before anything else, also when there is no arrival;
- Routing is activated before Daily and S4 start; Daily and S4 run concurrently (two unresolved targets are both entered); a target that throws does not stop the others or the hook.

Limit:

```ts
it("closes the run at the limit and waits only once", async () => {
  const h = await arrivedWithHangingS4(); // Daily and Routing finish, S4 never settles
  const first = h.request();
  const second = h.request(); // same session, joins the run
  await vi.advanceTimersByTimeAsync(4_999);
  expect(await settled(first)).toBe(false);
  expect(await settled(second)).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await Promise.all([first, second]);
  expect(h.run("s4").holds()).toBe(false);
  expect(h.run("s4").signal.aborted).toBe(true);
  expect(h.abandoned).toEqual(["s4"]); // once; Daily and Routing stay
  expect(h.events.at(-1)).toEqual({ kind: "FOLLOW", code: "WAIT_LIMIT" });
  await h.request(); // resolves without advancing time
});
```

- when `session.get` or `verifyRoot` hangs, the same limit applies; nothing arrives when it settles later, and later requests neither read nor wait;
- the timer has not fired but `monotonic` is at 5,000: `holds()` is false, `session.get` or `verifyRoot` settling now does not arrive or remove an entry, and Routing is not turned on;
- two calls that joined at 0 ms and 3,000 ms both return at 5,000 ms;
- a read of the run that settles after closing does not reach its `SessionReadTicket`;
- closing at the limit, then `dispose()`, then a late result → `abandon` once per unfinished target and one `WAIT_LIMIT`;
- `holds()` is false after `dispose()`, after an owner OFF or re-ON of that feature, and after arrival elsewhere; an owner operation on another feature leaves it true;
- `confirm()` is false when `session.get` rejects or shows another location;
- a target that returns `DISCARDED` or throws before the limit is unfinished: when the others have settled the run closes, `abandon` runs once for it, and one `REFUSED SUPERSEDED` is recorded; a `SETTLED` target is never abandoned; throwing observers change nothing;
- the wait timer is cleared when activation finishes early (`vi.getTimerCount()` is 0).

- [ ] **Step 2: Run** `bun run vitest run tests/runtime/follow-session-move.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** in the order of the design §9.1. `verifyRoot` also runs once in `createFollowSessionMove`. Between `arrive`, reading `handled` and starting the targets there is no `await`. Closing a run is one synchronous step: mark it closed (a second close does nothing), abort its signal, call `abandon` on each target that did not return `SETTLED`, record `WAIT_LIMIT` if the limit is due or `REFUSED SUPERSEDED` otherwise when there was one (nothing on dispose), then let the waiting hooks return. Check that the run is open and not due before `arrive` and before each trace event. Keep one run per session; concurrent hook calls await it.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** (only if authorized): `feat: Worktree 移動の判定と再有効化の制御を追加`

### Task 4: Automatic entries in Daily, S4 and Routing

**Files:**

- Modify: `src/runtime/daily-advisory-commands.ts:58-75,195-199,441-499,746-753`, `src/runtime/s4-rpc.ts:318-380,526-613,703-727`, `src/runtime/s4-plugin.ts:100-121,310-325,451-459`, `src/runtime/daily-advisory-session.ts:76,114,737`, `src/runtime/s4-activation-record.ts`, `src/core/session-state/format.ts:19`, `src/opencode-v2-plugin.ts:350`
- Test: create `tests/runtime/daily-advisory-follow.test.ts`, `tests/runtime/s4-follow.test.ts`

**Interfaces:**

- Consumes: `FollowTarget`, `FollowRun`, `FollowOwner`, `FollowFeature`.
- Produces:
  - `AdvisoryCommandDeps.sessionExists: (sessionId: string, seen?: (session: unknown) => void) => Promise<boolean>`; the implementation passes the value it already reads
  - `AdvisoryCommandDeps.follow?: Readonly<{ owner: FollowOwner; statusLine(): string | undefined }>`
  - `AdvisoryRegistration.follow?: FollowTarget`
  - `AdvisorySessions.turnOff(sessionId: string, by?: "OWNER_ELSEWHERE"): void`
  - `S4CommandDeps.followOwner?` and `S4PluginOptions.followOwner?: FollowOwner`
  - `S4CommandController.follow` and `S4Plugin.follow?: Readonly<{ s4: FollowTarget; routing: FollowTarget }>` (absent from the fixed-responder plugin)
  - `OFF_BY_OWNER_ELSEWHERE` as `ActivationRecordKind`, `ActivationRecordCode`, Daily continuity code and Session State reason; it is followed by the same `next=` line as an explicit OFF

When the owner callbacks are called:

| Operation | Call |
| --- | --- |
| Daily / S4 ON promoted | `owner.on`; `established()` right after `turnOn` / the S4 commit |
| Routing ON promoted | `owner.on`, and `established()` when the opt-in is set |
| OFF applied | `owner.off` with the Session value |
| OFF not accepted because the Session read failed or did not match | `owner.off` with that value, or `undefined` |
| Superseded request, wrong directory, invalid request, any automatic activation | none |
| Daily STATUS and REPORT, S4 and Routing STATUS, after validation | `owner.reflect` |

- [ ] **Step 1: Write the failing Daily tests** with the harness style of `daily-advisory-trace.test.ts`:

- the table above, including an ON superseded by an OFF → `established` is not called; a throwing callback changes neither the state nor the response;
- `sessionExists` is called exactly once per command, as before; an ON whose session is in another directory still answers as in v6.17.0;
- `handled` is false at first, and true after ON, OFF or `activate`; a rejected request leaves it false;
- `activate`: two `git.snapshot` calls, then `confirm`, then `holds` and `turnOn` in one synchronous section; epoch 1 with `baseline=OK`; `sessionState` never shows READY before that point; differing snapshots → epoch 1 with `SNAPSHOT_UNSTABLE`; `run.signal` reaches both `git.snapshot` calls;
- `confirm` false, or `holds` false after any `await` → no epoch, no record, returns `DISCARDED`; the same when the awaited call rejects or returns a malformed value while `holds` is false; with `holds` true a rejected snapshot gives the `UNAVAILABLE` epoch and `SETTLED`;
- `abandon` during either snapshot or `confirm` → no epoch when they settle, reject or return a malformed value later, and no trace event; the same after a following owner ON or OFF, whose epoch, baseline and records stay as they are;
- owner OFF during the first snapshot, during `confirm` and during the confirming snapshot → OFF each time;
- an owner OFF or ON whose `sessionExists` was pending before `activate`, `abandon` or `retire` ran → the owner's result stands;
- order: `retire` three times, each after a new OFF elsewhere and with the owner's ON in between, then `abandon` twice; an owner ON and an owner OFF that were pending all along, and ones that arrive afterwards, are accepted; two pending owner operations still end as in v6.17.0, whichever validation finishes first;
- owner ON during `activate` → exactly one active epoch, the owner's;
- `retire`: an active epoch, or an ON still in progress, ends OFF with `continuity=OFF_BY_OWNER_ELSEWHERE`; a following owner ON gets the next epoch; a second `retire`, or one while OFF and idle, changes no state and adds no record;
- `activate` after dispose → no epoch;
- STATUS: `follow` undefined → text unchanged; otherwise its line appears once, before the trace lines; a throwing getter → text unchanged.

- [ ] **Step 2: Write the failing S4 tests** with the harness style of `s4-rpc.test.ts`:

- the table above; an ON whose load fails → `established` is not called; the number of `getSession` calls per command is unchanged;
- `s4.activate` builds a new snapshot through `loadInput` and returns `SETTLED`; STATUS then shows `record=ON`;
- load failure while valid → OFF with `ON_FAILED_IN_THIS_INSTANCE`, `handled` true, `SETTLED`;
- `holds` false after the load, for each of success, `ok: false`, a malformed value and a rejection → `onMulti`, `off`, the activation record and `onTransition` are not touched, returns `DISCARDED`; the same when `confirm` is false; the following `abandon` gives `ON_FAILED_IN_THIS_INSTANCE` and one `ON_FAILED` event;
- `abandon` during the load → that result at once and only once, also when called twice; each of the four late results then changes no state, record or event; the same after a following owner ON or OFF, whose result stays; `abandon` after the commit → still ON;
- order, for S4 and for Routing: the same sequence as in the Daily order test; `retire` and `abandon` of S4 do not affect a pending Routing operation, and the reverse;
- an owner ON that fails behaves and records as in v6.17.0;
- owner OFF or ON during the load, or pending in validation before `activate`, `abandon` or `retire` ran → the owner's result stands;
- a load that settles after dispose → no activation;
- `retire` → STATUS, `sessionState`, `supplyContextGuidance` and `openRoutingLease` all show OFF, with `record=OFF_BY_OWNER_ELSEWHERE`; S4 and Routing are retired independently; an open lease does not commit;
- `routing.activate` sets the opt-in with S4 OFF, and `openRoutingLease` still returns `SNAPSHOT_UNAVAILABLE`; at capacity or with `routingAvailable() === false` it stays OFF; `holds` false → OFF, `DISCARDED`, nothing recorded.

- [ ] **Step 3: Run** `bun run vitest run tests/runtime/daily-advisory-follow.test.ts tests/runtime/s4-follow.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement.** Do not route the automatic Daily path through `justice-on`; it shares `isGitSnapshot`, `sameGitSnapshot`, the reason mapping and the trace call, but confirms before `turnOn`. The operation numbers (`requestOrders`, `sequence`, `generations`, `activeGeneration`, `routingGeneration`) keep their code and meaning; automatic work stores `0` there, only to be `handled` and to lose against any owner number.

Daily and S4 each add one `Map<string, object>` of activation tokens, per session. Promoting an owner ON or OFF, in the same synchronous step that stores its number, and starting automatic work set a fresh `{}`; `abandon` (only when the entry is its own automatic token and that work has not settled) and `retire` delete the entry. `isCurrent` / `current` compare the token instead of the number, in the owner ON path, its `catch` and the automatic path. The comparison that rejects a superseded owner request still uses the numbers. Routing has no work in progress and needs no token: `retire` is `turnOff` plus the record.

Pass the optional run into the existing S4 `activate`. With a run, after each `await`, in the `catch` included, first test token and `holds()`; when either fails, return `DISCARDED` before any `failOff`, record or event. `run.confirm()` replaces the final `validateSession` there, so that a late read cannot reach the diagnostics; false is `DISCARDED` too. Then `holds()`, `onMulti` and the record form one synchronous section. A failure or throw while valid uses the existing `failOff`. `abandon` for S4 is the one place that calls `failOff(sessionID, "ACTIVATION_FAILED")` for unfinished automatic work, after deleting the token; for Daily it only deletes the token. Without a run the code path is the existing one.
- [ ] **Step 5: Run** the new files and `tests/runtime/daily-advisory-*.test.ts tests/runtime/s4-*.test.ts`. Expected: PASS with no existing assertion changed.
- [ ] **Step 6: Commit** (only if authorized): `feat: 既存の ON 処理に自動再有効化の入口を追加`

### Task 5: Trace, wiring, documents and full verification

**Files:**

- Modify: `src/core/diagnostic-trace/events.ts`, `src/core/diagnostic-trace/format.ts`, `src/runtime/diagnostic-journal.ts:33`, `src/opencode-v2-plugin.ts`, `SPEC.md`, `docs/configuration.md`, `docs/usage.md`, `docs/usage.ja.md`, `docs/operations.md`
- Modify (helper only): `tests/integration/diagnostic-trace-host.ts`
- Test: create `tests/integration/opencode-v2-follow-session-move.test.ts`; extend `tests/core/diagnostic-trace/events.test.ts` and `format.test.ts`

**Interfaces:**

- Consumes: everything above.
- Produces: `FollowTraceEvent` as a member of `TraceEvent` (move the type to `events.ts`; `follow-session-move.ts` imports it); `JOURNAL_SYMBOL` ending in `/2`; `JusticeV2PluginDeps.verifyProjectRoot?` as an internal test seam.

- [ ] **Step 1: Write the failing trace tests:** `OFF_BY_OWNER_ELSEWHERE` is accepted for `DAILY`, `S4` and `ROUTING` events and as a state reason; each `FOLLOW` event is normalized and rendered as `FOLLOW ARRIVED daily=REACTIVATE s4=LOCAL_STATE routing=NOT_PERMITTED`, `FOLLOW WAIT_LIMIT` and `FOLLOW REFUSED reason=SUPERSEDED`; an unlisted decision, code or reason → `null`; every line matches `TRACE_LINE_PATTERNS`.
- [ ] **Step 2: Write the failing integration tests.** Extend the fake host with `project.directory` / `canonical`, a baseline from a mocked Git port, and a mode in which `session.moved` is never delivered. Default helper behavior stays the same.

- option absent: the hook count, tools, RPCs, STATUS and context text equal those without this feature, and `globalThis` lacks `FOLLOW_LEDGER_SYMBOL` also after ON and OFF of each feature (own file or `ledgerHost`, because the property cannot be deleted);
- main: Daily, S4 and Routing ON → move → first request in tree: one `system` array holds the S4 guidance with the Routing notice and a block with READY / ON / ON; Daily shows epoch 1;
- the same with `session.moved` never delivered, and with diagnostics off;
- Daily and S4 only (what `/justice-run` does) → Routing stays OFF; owner OFF of one feature before the move → that feature stays OFF;
- Worktree creation without a move → nothing changes;
- the owner turns S4 ON in tree before the first request → S4 is not activated again, Daily and Routing follow;
- main → tree → tree2 follows twice; main → tree → main keeps main's epoch; with main disposed and set up again it gets a new epoch 1;
- main ON (all three) → tree → S4 OFF there → main: the first request in main has no S4 guidance, the block shows S4 `OFF_BY_OWNER_ELSEWHERE` with Daily READY and Routing ON, and a subagent call keeps its input; the same with `/justice-s4-status` as the first action in main, and once each for Daily and Routing;
- the same with a tree instance that lacks the option; then main → tree2 leaves S4 OFF as well;
- Daily ON sent to main while the session is in tree → main answers as in v6.17.0, and nothing is turned on in tree;
- dispose and set up tree again while the session is there → all OFF;
- child session, other project, other clone (`canonical` differs) and `location.workspaceID` → all OFF in the destination;
- a subagent call right after the first request gets the destination's recommended model; with S4 OFF its input is unchanged;
- S4 load hanging → after the limit the request has no S4 guidance and its block shows S4 `ON_FAILED_IN_THIS_INSTANCE` with Daily READY; when the load then settles, successfully or not, the next request, STATUS and the trace show the same;
- main's ledger entry is evicted after an OFF in tree → main keeps its older ON and nothing is turned on anywhere (accepted limitation, design §10.4);
- two concurrent requests at the destination contain the same guidance and the same block;
- a tree instance without the option → all OFF;
- neither STATUS, the trace nor the ledger contains a session ID, project ID or directory.

- [ ] **Step 3: Run** `bun run vitest run tests/core/diagnostic-trace tests/integration/opencode-v2-follow-session-move.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement the wiring.** Create the controller before Daily. Pass its `owner` and `statusLine` to Daily and its `owner` to S4, also when the option is absent, because that is how an OFF revokes an existing grant. Call `register` after Model Preset and before `registerS4Plugin`, with a getter over the later assigned `advisory` and `s4`. Dispose it first in the cleanup. Each step has its own try, like the neighboring features.
- [ ] **Step 5: Run** the same command. Expected: PASS.
- [ ] **Step 6: Update the documents**, English first, then `usage.ja.md`:
  - `SPEC.md`: the exception to "a moved Session starts OFF", the precedence of the latest explicit OFF and its range (design §10.4), the revoke-only access without the option, the ledger and its trust boundary, the limits, and that the journal is not an input;
  - `configuration.md`: the option, and that it turns nothing on by itself;
  - `usage.md`: what follows and what does not, how to read the STATUS and `FOLLOW` lines, when to run the ON commands again (also after the limit was reached), and that `/justice-run` does not include Routing;
  - `operations.md`: check G-01 to G-03 again when the OpenCode version changes.
- [ ] **Step 7: Run the full checks**; typecheck, lint and test in parallel, then build:

```bash
bun run typecheck
bun run lint
bun run test
bun run build
```

Expected: all four succeed with zero errors. `git diff --check` on the host prints nothing.

- [ ] **Step 8: Commit** (only if authorized): `feat: Worktree 移動後の自動再有効化を opt-in で配線`

### Task 6: Host acceptance and normal use (separate approval)

No product file changes. Same isolation as Task 1. Count provider requests and compare the captured `system` text, not only STATUS.

- [ ] **Step 1: Run AC-02, AC-08 and AC-11** in both plugin forms. On failure, stop and report.
- [ ] **Step 2: Run the Host part of AC-01, AC-03 to AC-07, AC-09, AC-12 and AC-14** in one form. Isolated Hosts with separate directories and ports may run in parallel.
- [ ] **Step 3: Record** the hook duration at the first request (minimum, median, maximum of ten moves).
- [ ] **Step 4: Report** each AC as `PASS`, `FAIL` or `NOT_RUN` with its evidence and stop.
- [ ] **Step 5: AC-15 is the Owner's**, in a real environment after enabling the option there: `/justice-run` → worktree → move → implementation. Record what `/justice-status` shows; do not infer that the LLM followed the guidance.

## Completion Criteria

- Task 1: G-01 to G-04 are `PASS` in both forms and accepted (done, 2026-12-27). They prove Host prerequisites, not the product's reactivation.
- Tasks 2 to 5: the listed tests and the four full checks pass, and no existing assertion was changed.
- Task 6: every AC with Host evidence is `PASS`. Any `NOT_RUN` is reported, and the feature is not called verified on a Host.
- Merge, release and enabling the option remain Owner decisions.
