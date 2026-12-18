# Linked Worktree Configuration Read Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let S4, the Delegation Map and the Model Manager read `justice.jsonc` (Global + Project) from a structurally verified Git linked worktree, fail closed otherwise, and show which root verification each displayed value comes from.

**Architecture:** `verifyProjectRoot()` keeps the existing main-worktree path unchanged and adds a linked path that cross-checks the worktree `.git` file, the admin directory, `commondir` and the `gitdir` back-link with the existing bounded no-follow reader. The Node read port attaches the verification outcome to each `ReadResult`. New loader functions return the root status together with the same read. S4 (snapshot + current), the S4 ON failure response, the Model Manager and the Delegation diagnostics render it without any extra verification.

**Tech Stack:** TypeScript (strict), Bun, Vitest, Node `fs/promises`, Git 2.53 (tests only), OpenCode 2.5.1 (isolated acceptance only).

**Spec:** `docs/superpowers/specs/2026-12-18-linked-worktree-config-read-design.md` (Owner approved 2026-12-18: method A + Project layer (i), Q1 = `UNKNOWN`)

## Global Constraints

- Normal repository path (`realpath(project.directory) === realpath(project.canonical)`): decisions, order and failure conditions identical to current `verifyProjectRoot()`; every existing test passes unmodified except the case labels named in Task 2/Task 7.
- Linked path accepts only the seven conditions of spec §5.3; bare-repository-derived and prunable worktrees are `UNVERIFIED`.
- Fail closed: on any verification failure both layers return `unavailable` / `ROOT_UNVERIFIED`; no read of either config file happens; no implicit Global fallback; no main-repository Project inheritance; no ancestor search.
- Project layer of a linked worktree = `<realpath(project.directory)>/.opencode/justice.jsonc`. Verified absence there means Global-only (existing contract).
- Display vocabulary (spec §6.1): `MAIN`, `LINKED_WORKTREE`, `UNVERIFIED` = verification performed with that result; `UNKNOWN` = no attributable result. Never derive a value from anything but the read the output is based on. No STATUS-only verification.
- Pair rule for one Global+Project read: any `UNVERIFIED` → `UNVERIFIED`; both carry the same kind → that kind; otherwise → `UNKNOWN`.
- `GITFILE_MAX_BYTES = 4096`, `ADMIN_MAX_BYTES = 4096`. Gitfile grammar `gitdir: <path>` with at most one trailing `\n`; admin files are one path line with at most one trailing `\n`; reject `\r`, NUL, extra lines, empty path.
- Back-link comparison is a string comparison of the `path.resolve`d (normalized, not realpath'd) `gitdir` content against `<P>/.git`.
- No new `ConfigReason` values; failure sub-reasons never appear in any output. Output never contains paths, worktree names, branch names or file content.
- Model Manager Save stays `UNAVAILABLE` (`NO_SAFE_CONDITIONAL_UPDATE`). Daily Epoch behavior, Report schema v3, Workspace handling and Strict Assurance are unchanged.
- Pure core (`src/core/**`) never imports `@opencode-ai/*` or `@opencode/*`. All runtime I/O is fail-open toward the Host and never throws into it.
- Structural consistency is not authenticity: docs and comments must not call the check an authenticity guarantee or authorization.
- Commands run in the devcontainer (`docker exec -u root -w /workspaces/justice <container> bun run …`; `-u root` is required). Git commands for version control run on the host only. Commits happen only on a non-master branch and only when the Owner has authorized commits for the execution session; otherwise skip the Commit steps and report the uncommitted diff.
- Isolated Native TUI acceptance (Task 9) that cannot run is recorded `BLOCKED` or `NOT_RUN` with the reason; it is never reported as PASS and never replaced by unit/real-fs results.

## Review Focus

- A normal repository opened from a subdirectory, through a symlinked path, or with a `.git` *file* at the root of a non-worktree (submodule-style gitfile pointing to `.git/modules/x`): must stay on the existing path or be `UNVERIFIED`; never `LINKED_WORKTREE` → Task 2 test `rejects a submodule-style gitfile whose admin dir is not under worktrees/`.
- A worktree whose admin `gitdir` spells the worktree's `.git` differently (`/wt/../wt/.git`, `/wt/.git/`): `path.resolve` normalization makes these equal and they are accepted; a back-link that resolves to any other path (`/wt/.git.bak`, `/wt2/.git`) is rejected → Task 2 tests `accepts a back-link that resolves to the same path` / `rejects every linked-path violation`.
- Two concurrent reads on the shared S4 port (STATUS while ON is loading): each output shows its own read's status, never the other's → Task 4 test `current and snapshot statuses come from their own reads`.
- A worktree nested inside the main repository (`.worktrees/x`) while the session directory is the main repository root: the session belongs to the main repository and must resolve `MAIN`, not inherit the nested worktree → Task 7 real-fs test `main root session next to a nested worktree is MAIN`.
- Delegation diagnostics after the aggregation turns `NOT_VERIFIABLE` or the session is evicted: `delegation.projectRoot` must become `UNKNOWN`, not keep a stale value → Task 6 test `projectRoot is UNKNOWN after eviction and after NOT_VERIFIABLE`.

---

### Task 1: Pure core — root status vocabulary and pointer grammar

**Files:**

- Create: `src/core/s4-model-config/project-root.ts`
- Test: `tests/unit/s4-model-config-project-root.test.ts`

**Interfaces:**

- Produces:
  - `type ProjectRootKind = "MAIN" | "LINKED_WORKTREE"`
  - `type VerifiedRootTag = ProjectRootKind | "UNVERIFIED"`
  - `type ProjectRootStatus = VerifiedRootTag | "UNKNOWN"`
  - `const PROJECT_ROOT_STATUSES: readonly ProjectRootStatus[]` (frozen, in the order above)
  - `function toProjectRootStatus(value: unknown): ProjectRootStatus` — returns the value if it is one of the four, else `"UNKNOWN"`.
  - `function combineRootTags(a: VerifiedRootTag | undefined, b: VerifiedRootTag | undefined): ProjectRootStatus` — Global Constraints pair rule.
  - `function parseGitPointer(bytes: Uint8Array, form: "gitfile" | "line"): string | undefined` — UTF-8 fatal decode; `gitfile` requires the exact prefix `gitdir:` followed by one space; returns the path text or `undefined` on any grammar violation.
  - `const GITFILE_MAX_BYTES = 4096`, `const ADMIN_MAX_BYTES = 4096`

- [ ] **Step 1: Write the failing tests**

```ts
it("combineRootTags follows the pair rule", () => {
  expect(combineRootTags("UNVERIFIED", "MAIN")).toBe("UNVERIFIED");
  expect(combineRootTags("LINKED_WORKTREE", "UNVERIFIED")).toBe("UNVERIFIED");
  expect(combineRootTags("MAIN", "MAIN")).toBe("MAIN");
  expect(combineRootTags("LINKED_WORKTREE", "LINKED_WORKTREE")).toBe("LINKED_WORKTREE");
  expect(combineRootTags("MAIN", "LINKED_WORKTREE")).toBe("UNKNOWN");
  expect(combineRootTags(undefined, "MAIN")).toBe("UNKNOWN");
  expect(combineRootTags(undefined, undefined)).toBe("UNKNOWN");
});
it("toProjectRootStatus never invents a verified value", () => {
  for (const v of PROJECT_ROOT_STATUSES) expect(toProjectRootStatus(v)).toBe(v);
  for (const v of [undefined, null, "main", "ROOT_UNVERIFIED", 1, {}]) expect(toProjectRootStatus(v)).toBe("UNKNOWN");
});
it("parseGitPointer accepts only the exact grammar", () => {
  const b = (s: string) => new TextEncoder().encode(s);
  expect(parseGitPointer(b("gitdir: /r/.git/worktrees/wt\n"), "gitfile")).toBe("/r/.git/worktrees/wt");
  expect(parseGitPointer(b("gitdir: ../r/.git/worktrees/wt"), "gitfile")).toBe("../r/.git/worktrees/wt");
  expect(parseGitPointer(b("../../wt/.git\n"), "line")).toBe("../../wt/.git");
  for (const bad of ["gitdir:/x\n", "GITDIR: /x", "gitdir: \n", "gitdir: /x\r\n", "gitdir: /x\n\n", "gitdir: /x\nmore", "gitdir: /x\0", ""])
    expect([bad, parseGitPointer(b(bad), "gitfile")]).toEqual([bad, undefined]);
  for (const bad of ["", "\n", "/x\r\n", "/x\n/y", "/x\0"]) expect([bad, parseGitPointer(b(bad), "line")]).toEqual([bad, undefined]);
  expect(parseGitPointer(new Uint8Array([0xff, 0xfe]), "line")).toBeUndefined();
});
```

- [ ] **Step 2: Run to verify it fails**
Run: `bun run vitest run tests/unit/s4-model-config-project-root.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement `src/core/s4-model-config/project-root.ts`** with the Interfaces above. Every exported value is frozen. The module has no imports outside `src/core/`.

- [ ] **Step 4: Run to verify it passes**
Run: `bun run vitest run tests/unit/s4-model-config-project-root.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**
`git add src/core/s4-model-config/project-root.ts tests/unit/s4-model-config-project-root.test.ts && git commit -m "feat(s4): Project root 状態の語彙と gitdir 文法を追加"`

---

### Task 2: Runtime — linked worktree verification and root-tagged reads

**Files:**

- Modify: `src/runtime/s4-model-config/service.ts` (`RootVerification`, `verifyProjectRoot`, `createNodeConfigReadPort`, doc comments at the verification block)
- Modify: `src/runtime/s4-model-config/loader.ts` (`ReadResult` gains `root?`)
- Test: `tests/unit/s4-model-config-runtime.test.ts`

**Interfaces:**

- Consumes: Task 1 `parseGitPointer`, `GITFILE_MAX_BYTES`, `ADMIN_MAX_BYTES`, `ProjectRootKind`, `VerifiedRootTag`.
- Produces:
  - `type RootVerification = Readonly<{ ok: true; root: string; kind: ProjectRootKind }> | Readonly<{ ok: false }>`
  - `ReadResult` variants each accept an optional `root?: VerifiedRootTag` (readonly). Existing producers that omit it stay valid.
  - Node port: every result of `read()` carries `root`. `ROOT_UNVERIFIED` results carry `"UNVERIFIED"`. Results after a successful verification carry its `kind`, including `absent`, `present`, `READ_UNAVAILABLE` and `LIMIT_EXCEEDED`. The outer catch in `read()` attaches the kind if verification already completed, and omits `root` otherwise.

- [ ] **Step 1: Extend the `memFs` test helper** so that `readFile(root, rel)` returns per-path content from an optional `contents: Record<string, string>` map (keyed by `${root}/${rel}`), and falls back to the current `{ "schemaVersion": 1 }` bytes. Add a fixture builder `linkedNodes({ relative?: boolean, nested?: boolean })` producing main repo `/repo` (`/repo/.git` dir, `/repo/.git/worktrees/wt` dir) and worktree `/wt` (or `/repo/.worktrees/wt` when `nested`) with `.git` file, `commondir` (`../..`) and `gitdir` contents in absolute or relative form.

- [ ] **Step 2: Write the failing tests** (in `describe("Location / project root verification")`)

```ts
it("main path is unchanged and tagged MAIN", async () => {
  expect(await verifyProjectRoot(location(), memFs(verifiedNodes))).toEqual({ ok: true, root: "/repo", kind: "MAIN" });
  expect(await verifyProjectRoot(location({ directory: "/repo/sub" }), memFs(verifiedNodes))).toEqual({ ok: true, root: "/repo", kind: "MAIN" });
});
it("accepts a linked worktree (absolute, relative, nested, session subdirectory)", async () => {
  for (const opts of [{}, { relative: true }, { nested: true }]) {
    const { nodes, contents, wt } = linkedNodes(opts);
    expect(await verifyProjectRoot(location({ directory: wt }, { directory: wt, canonical: "/repo" }), memFs(nodes, {}, [], contents)))
      .toEqual({ ok: true, root: wt, kind: "LINKED_WORKTREE" });
  }
});
it("accepts a back-link that resolves to the same path", async () => { /* gitdir content "/wt/../wt/.git" and "/wt/.git/" → LINKED_WORKTREE */ });
it("rejects every linked-path violation", async () => {
  // each case mutates linkedNodes() and expects { ok: false }:
  // forged gitfile (back-link points at another worktree), back-link "/wt/.git.bak", gitfile is symlink / directory /
  // over GITFILE_MAX_BYTES / grammar violation, admin dir outside <G>/worktrees, submodule-style admin dir <G>/modules/x,
  // commondir resolving elsewhere, admin dir missing (prunable), admin gitdir missing, <C>/.git missing / symlink / file,
  // bare-style canonical (<C> itself is the common dir), session directory outside the worktree, worktree inside <G>,
  // workspaceID present, realpath throwing.
});
it("node port tags every result with its own verification", async () => {
  const { nodes, contents, wt } = linkedNodes({});
  const port = createNodeConfigReadPort({ location: location({ directory: wt }, { directory: wt, canonical: "/repo" }), env: { home: "/home/u", xdgConfigHome: "/cfg" }, ops: memFs({ ...nodes, "/cfg": "dir", "/cfg/opencode": "dir" }, {}, [], contents) });
  expect((await port.read("global")).root).toBe("LINKED_WORKTREE");
  expect(await port.read("project")).toMatchObject({ kind: "absent", root: "LINKED_WORKTREE" });
  const bad = createNodeConfigReadPort({ location: location({ directory: "/other" }), env: { home: "/home/u", xdgConfigHome: "/cfg" }, ops: memFs(verifiedNodes) });
  expect(await bad.read("global")).toEqual({ kind: "unavailable", reason: "ROOT_UNVERIFIED", root: "UNVERIFIED" });
});
it("an unverified linked worktree reads no file at all", async () => { /* forged case; reads === [] for both scopes */ });
```

Also update the existing `rejects_unverified_project_root` case labels `"separate worktree (directory != canonical)"` → `"worktree without admin metadata"`. Update the existing `toEqual({ kind: "unavailable", reason: "ROOT_UNVERIFIED" })` expectations to include `root: "UNVERIFIED"`. Do not change any other existing assertion.

- [ ] **Step 3: Run to verify they fail**
Run: `bun run vitest run tests/unit/s4-model-config-runtime.test.ts`
Expected: FAIL on the new tests only.

- [ ] **Step 4: Implement.** In `verifyProjectRoot`, keep the current body as the `root === canonicalRoot` branch, returning `kind: "MAIN"`. For `root !== canonicalRoot`, add `verifyLinkedWorktree(P, C, S, ops): Promise<boolean>` implementing spec §5.3 steps 1–7 in order:
  - Read the files with `ops.readFile(P, ".git", GITFILE_MAX_BYTES)`, `ops.readFile(A, "commondir", ADMIN_MAX_BYTES)` and `ops.readFile(A, "gitdir", ADMIN_MAX_BYTES)`. Resolve relative pointers with `path.resolve(base, pointer)`, where the base is `P` for `.git` and `A` for the admin files.
  - Check the admin location with `dirname(A) === join(G, "worktrees")`.
  - Check the back-link with `resolve(A, gitdirLine) === join(P, ".git")`.
  - Any exception returns `false`.
  - Update the doc comment to state that the check is structural consistency, not authenticity.
  - In `createNodeConfigReadPort`, attach `root` as specified in Interfaces.

- [ ] **Step 5: Run to verify they pass**
Run: `bun run vitest run tests/unit/s4-model-config-runtime.test.ts tests/unit/s4-model-config-loader.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**
`git commit -m "feat(s4): linked Worktree を Git 管理ファイルの相互照合で検証"` (stage the three files)

---

### Task 3: Loader — load and revision with the same read's root status

**Files:**

- Modify: `src/runtime/s4-model-config/loader.ts`
- Test: `tests/unit/s4-model-config-loader.test.ts`

**Interfaces:**

- Consumes: Task 1 `combineRootTags`, `ProjectRootStatus`; Task 2 `ReadResult.root`.
- Produces:
  - `function rootStatusOf(global: ReadResult, project: ReadResult): ProjectRootStatus` (= `combineRootTags(global.root, project.root)`)
  - `function loadConfigWithRoot(port: ConfigReadPort, legacySpecified: boolean): Promise<Readonly<{ result: ConfigResult<LoadedConfig>; root: ProjectRootStatus }>>` — reads once; `root` is `UNKNOWN` when a read throws.
  - `function readConfigRevisionWithRoot(port: ConfigReadPort): Promise<Readonly<{ revision: FileRevision; root: ProjectRootStatus }>>`
  - `loadConfig` and `readConfigRevision` become wrappers that return `.result` / `.revision`. Their behavior is unchanged.

- [ ] **Step 1: Write the failing tests**

```ts
const port = (g: ReadResult, p: ReadResult): ConfigReadPort => ({ read: async (s) => (s === "global" ? g : p) });
const present = (root?: VerifiedRootTag): ReadResult => ({ kind: "present", bytes: enc('{ "schemaVersion": 1 }'), ...(root ? { root } : {}) });
it("linked worktree with an unavailable project never loads Global alone", async () => {
  const r = await loadConfigWithRoot(port(present("LINKED_WORKTREE"), { kind: "unavailable", reason: "READ_UNAVAILABLE", root: "LINKED_WORKTREE" }), false);
  expect(r.result).toMatchObject({ ok: false, reason: "READ_UNAVAILABLE" });
  expect(r.root).toBe("LINKED_WORKTREE");
});
it("linked worktree with a verified-absent project loads Global only", async () => {
  const r = await loadConfigWithRoot(port(present("LINKED_WORKTREE"), { kind: "absent", root: "LINKED_WORKTREE" }), false);
  expect(r.result.ok).toBe(true);
  expect(r.root).toBe("LINKED_WORKTREE");
});
it("root unverified is UNVERIFIED and fails as before", async () => {
  const u: ReadResult = { kind: "unavailable", reason: "ROOT_UNVERIFIED", root: "UNVERIFIED" };
  expect(await loadConfigWithRoot(port(u, u), false)).toMatchObject({ result: { ok: false, reason: "ROOT_UNVERIFIED" }, root: "UNVERIFIED" });
});
it("untagged ports and thrown reads are UNKNOWN, never UNVERIFIED", async () => {
  expect((await loadConfigWithRoot(port(present(), { kind: "absent" }), false)).root).toBe("UNKNOWN");
  expect((await loadConfigWithRoot({ read: async () => { throw new Error("x"); } }, false)).root).toBe("UNKNOWN");
  expect((await readConfigRevisionWithRoot({ read: async () => { throw new Error("x"); } })).root).toBe("UNKNOWN");
});
it("wrappers are unchanged", async () => { /* loadConfig(...) deep-equals loadConfigWithRoot(...).result for the cases above */ });
```

- [ ] **Step 2: Run to verify it fails** — `bun run vitest run tests/unit/s4-model-config-loader.test.ts` → FAIL (functions not exported)
- [ ] **Step 3: Implement** per Interfaces.
- [ ] **Step 4: Run to verify it passes** — same command → PASS
- [ ] **Step 5: Commit** — `git commit -m "feat(s4): 設定読込と同じ読取の Project root 状態を返す"`

---

### Task 4: S4 — snapshot root, current root and ON failure annotation

**Files:**

- Modify: `src/core/s4-guidance.ts` (`ModelConfigMeta` gains `projectRoot?: ProjectRootStatus`)
- Modify: `src/runtime/s4-advisory.ts` (`copyMeta` copies `projectRoot`)
- Modify: `src/runtime/s4-model-config/service.ts` (`loadActivationInput`, `readCurrentRevision`)
- Modify: `src/runtime/s4-rpc.ts` (`ActivationResult`, `S4ConfigRevisionView`, `renderConfigMeta`, `unavailable`, `activate`)
- Test: `tests/unit/s4-model-config-runtime.test.ts`, `tests/runtime/s4-rpc.test.ts`

**Interfaces:**

- Consumes: Task 3 `loadConfigWithRoot`, `readConfigRevisionWithRoot`; Task 1 `toProjectRootStatus`.
- Produces:
  - `ActivationResult = { ok: true; value: S4MultiInput } | { ok: false; reason: ActivationFailure; projectRoot?: ProjectRootStatus }`
  - `loadActivationInput` sets `configMeta.projectRoot` to the activation read's status. Every failure after the load step carries that `projectRoot`. A thrown load returns `CONTEXT_UNAVAILABLE` with `projectRoot: "UNKNOWN"`.
  - `S4ConfigRevisionView` variants accept `projectRoot?: ProjectRootStatus`; `readCurrentRevision` fills it from the same read.
  - STATUS config block (new-format ON only): `Snapshot Project Root: <toProjectRootStatus(meta.projectRoot)>` (indented 2 spaces like the existing lines) after `Active Snapshot Revision`. When `current` is supplied: `Current Project Root: <toProjectRootStatus(current.projectRoot)>` (indented 2 spaces) immediately after `Current File Revision`.
  - ON failure from `loadInput` (returned failure or thrown): the text becomes `Justice S4 Advisory: UNAVAILABLE reason=<R> state=OFF projectRoot=<V> (advisory only, not authorization)`. `V` is the carried value, or `UNKNOWN` when it is absent or `loadInput` threw. Failures not produced by `loadInput` (session recheck, commit, snapshot) are unchanged.

- [ ] **Step 1: Write the failing tests**

```ts
it("STATUS separates the activation snapshot root from the current read root", async () => {
  // activation through a port tagged LINKED_WORKTREE, STATUS through a currentConfigRevision returning UNVERIFIED
  expect(text).toContain("  Snapshot Project Root: LINKED_WORKTREE");
  expect(text).toContain("  Current Project Root: UNVERIFIED");
  expect(text).toContain("  Current File Revision: UNKNOWN");
});
it("current and snapshot statuses come from their own reads", async () => {
  // a deferred port: STATUS resolves with MAIN while a re-ON is pending with LINKED_WORKTREE → STATUS shows Current MAIN and the committed Snapshot value
});
it("missing or invalid values render UNKNOWN, never UNVERIFIED", () => {
  // renderS4Status with configMeta lacking projectRoot and current lacking projectRoot / projectRoot: "bogus"
  expect(text).toContain("  Snapshot Project Root: UNKNOWN");
  expect(text).toContain("  Current Project Root: UNKNOWN");
});
it("STATUS performs no read beyond the existing current revision read", async () => { /* port read counter: exactly 2 reads (global+project) per STATUS */ });
it("ON failure carries the activation read's root", async () => {
  expect(onText).toBe("Justice S4 Advisory: UNAVAILABLE reason=CONTEXT_UNAVAILABLE state=OFF projectRoot=UNVERIFIED (advisory only, not authorization)");
  expect(thrownText).toContain("reason=NATIVE_READ_FAILED state=OFF projectRoot=UNKNOWN");
});
it("OFF, UNAVAILABLE and legacy STATUS output is byte-identical to before", () => { /* golden strings from the existing tests */ });
```

- [ ] **Step 2: Run to verify it fails** — `bun run vitest run tests/runtime/s4-rpc.test.ts tests/unit/s4-model-config-runtime.test.ts` → FAIL on the new tests
- [ ] **Step 3: Implement** per Interfaces. `unavailable(reason, state, projectRoot?)` appends `projectRoot=<V>` (preceded by one space) before the `(advisory only…` suffix only when `projectRoot` is passed. `failOff` forwards it only from the two `loadInput` failure sites.
- [ ] **Step 4: Run to verify it passes** — same command plus `tests/runtime/s4-advisory.test.ts` → PASS
- [ ] **Step 5: Commit** — `git commit -m "feat(s4): STATUS に有効化時と現在の Project root を分けて表示"`

---

### Task 5: Model Manager — observation root

**Files:**

- Modify: `src/runtime/s4-model-config/store.ts` (`Observation.projectRoot`, `observe`)
- Modify: `src/runtime/s4-model-config/manager-rpc.ts` (`ManagerProjection` read variant gains `projectRoot: ProjectRootStatus`)
- Modify: `src/runtime/s4-model-tui.ts` (`renderStatus`)
- Test: `tests/unit/s4-model-config-store.test.ts`, `tests/unit/s4-model-config-manager-rpc.test.ts`, `tests/unit/s4-model-config-tui.test.ts`

**Interfaces:**

- Consumes: Task 3 `rootStatusOf`; Task 1 `toProjectRootStatus`.
- Produces: `Observation.projectRoot: ProjectRootStatus` (from the same `readBoth` reads; `UNKNOWN` when `readBoth` throws). Preview is unchanged. `renderStatus` adds `Project Root: <toProjectRootStatus(read.projectRoot)>` (indented 2 spaces) right after the `Global file / Project file` line.

- [ ] **Step 1: Write the failing tests**:
  - `observe` over a port tagged `LINKED_WORKTREE` → `projectRoot: "LINKED_WORKTREE"`.
  - Over `ROOT_UNVERIFIED` → `"UNVERIFIED"` with `format: "UNAVAILABLE"`.
  - Over a throwing port → `"UNKNOWN"`.
  - The projection passes the value through.
  - `renderStatus` shows the line, and shows `UNKNOWN` for an absent or invalid value.
  - `capability` stays `{ save: false, reason: "NO_SAFE_CONDITIONAL_UPDATE" }` in the linked case.
- [ ] **Step 2: Run to verify it fails** — `bun run vitest run tests/unit/s4-model-config-store.test.ts tests/unit/s4-model-config-manager-rpc.test.ts tests/unit/s4-model-config-tui.test.ts` → FAIL
- [ ] **Step 3: Implement** per Interfaces.
- [ ] **Step 4: Run to verify it passes** — same command → PASS
- [ ] **Step 5: Commit** — `git commit -m "feat(model-manager): 読取に対応する Project root を表示"`

---

### Task 6: Delegation Map — per-session root record and Daily STATUS line

**Files:**

- Modify: `src/runtime/delegation-map-plugin.ts` (`injectVerified`, `record`, `MutableCounts`, `DelegationMapCounts`, `diagnostics`, `formatDelegationDiagnostics`)
- Test: `tests/runtime/delegation-map-plugin.test.ts`, `tests/runtime/daily-advisory-commands.test.ts`

**Interfaces:**

- Consumes: Task 3 `loadConfigWithRoot`; Task 1 `toProjectRootStatus`.
- Produces:
  - `record(sessionID, outcome, root?: ProjectRootStatus)`. Every call made after the config load passes the load's root. A call with `root` sets `entry.projectRoot`. A new entry without `root` starts as `"UNKNOWN"`.
  - `DelegationMapCounts` gains `projectRoot: ProjectRootStatus`.
  - `formatDelegationDiagnostics` appends a fourth line `delegation.projectRoot: <V>`:
    - `V = toProjectRootStatus(map.projectRoot)` when `aggregation === "OK"` and `map !== null`.
    - Otherwise `V = UNKNOWN`. The `delegation: UNKNOWN` fallback output stays a single line.
  - The three existing lines are byte-identical.

- [ ] **Step 1: Write the failing tests**
  - A linked-worktree port: `injected=1` and `delegation.projectRoot: LINKED_WORKTREE`.
  - A `ROOT_UNVERIFIED` port: `suppressed=CONFIG_UNAVAILABLE:1` and `delegation.projectRoot: UNVERIFIED`.
  - No processing yet: `map=NOT_OBSERVED_IN_THIS_INSTANCE` and `delegation.projectRoot: UNKNOWN`.
  - `projectRoot is UNKNOWN after eviction and after NOT_VERIFIABLE`.
  - STATUS rendering causes zero port reads (read counter unchanged across `diagnostics()` + `formatDelegationDiagnostics()`).
  - In `daily-advisory-commands.test.ts`, the existing assertions built from `formatDelegationDiagnostics(d)` keep passing. Add one assertion that the STATUS text contains `delegation.projectRoot:` followed by one of the four values.
- [ ] **Step 2: Run to verify it fails** — `bun run vitest run tests/runtime/delegation-map-plugin.test.ts tests/runtime/daily-advisory-commands.test.ts` → FAIL
- [ ] **Step 3: Implement** per Interfaces.
- [ ] **Step 4: Run to verify it passes** — same command → PASS
- [ ] **Step 5: Commit** — `git commit -m "feat(delegation): Map 処理の Project root 検証結果を STATUS に表示"`

---

### Task 7: Real-filesystem suite with real `git worktree add`

**Files:**

- Create: `tests/real-fs/s4-linked-worktree.test.ts`
- Modify: `tests/real-fs/s4-model-config-activation.test.ts` (case labels only: `"separate worktree"` → `"worktree without admin metadata"`; expectations unchanged)

**Interfaces:**

- Consumes: the real `createNodeConfigReadPort`, `loadActivationInput`, `readCurrentRevision`, `createModelConfigStore`, `registerDelegationMap`, the same as the existing real-fs suites.

- [ ] **Step 1: Write the tests.**
  - `beforeAll` asserts that `git --version` succeeds. If it does not, the suite fails with `"git is required for the linked worktree real-fs suite"`; it never skips.
  - Run each repository through `execFileSync("git", [...], { env: { PATH, HOME: <temp>, GIT_CONFIG_NOGLOBAL: "1", GIT_CONFIG_NOSYSTEM: "1" } })`, so that user Git config cannot leak in.
  - Build the Location objects by hand in the shape observed in spec §2.2.
  - Cases:
    - `absolute-path worktree next to the repo is LINKED_WORKTREE` — Project present: activation OK, `Snapshot Project Root: LINKED_WORKTREE`, and the Project layer comes from the worktree file.
    - `relative-path worktree (worktree.useRelativePaths=true)`.
    - `nested .worktrees/<name> worktree`.
    - `detached HEAD worktree`.
    - `worktree created through a symlinked path`.
    - `verified-absent worktree Project uses Global only while the main repo has an untracked Project file`. This pins non-inheritance.
    - `main root session next to a nested worktree is MAIN`.
    - `Delegation Map reads the worktree config` — config read OK, no `CONFIG_UNAVAILABLE`.
    - `Model Manager observe is LINKED_WORKTREE and Save stays unavailable`.
  - Rejected cases. Each one expects `CONTEXT_UNAVAILABLE`, `Current Project Root: UNVERIFIED` (via `readConfigRevisionWithRoot`) and no Global read:
    - the old path after `git worktree move`;
    - a worktree directory deleted by hand (prunable);
    - a hand-written forged `.git` file pointing to another worktree's admin dir;
    - a bare-repository-derived worktree;
    - an admin `gitdir` file edited to another path;
    - a `commondir` edited to another repository.
- [ ] **Step 2: Run** — `bun run test:integration` (devcontainer) → new suite PASS, existing real-fs suites PASS. If it fails, return to the owning task (2–6). Do not weaken a real-fs assertion.
- [ ] **Step 3: Commit** — `git commit -m "test(s4): 実 git worktree による linked Worktree 読取の real-fs 検証"`

---

### Task 8: Documentation

**Files:**

- Modify: `SPEC.md` (S4 paragraph at the "Modern configuration reader verifies…" sentence)
- Modify: `docs/configuration.md` (Project row and the "Workspace, linked worktree, …" sentence)
- Modify: `docs/usage.md` (task-flow item 1 and the S4 paragraph "Workspace and linked-worktree contexts are outside…")
- Modify: `docs/usage.ja.md` (corresponding lines, after English)
- Modify: `docs/operations.md` (`CONTEXT_UNAVAILABLE` row)

- [ ] **Step 1: Update the English docs.**
  - State the linked-worktree conditions (spec §5.3 in one sentence).
  - State that the Project layer is the worktree's own `.opencode/justice.jsonc`, with no main-repository inheritance and no ancestor search; and that bare-derived and prunable worktrees are unavailable.
  - Include the phrase "structural consistency, not authenticity or authorization".
  - Describe the four display values and where they appear (S4 `Snapshot/Current Project Root`, the ON failure `projectRoot=`, the Model Manager `Project Root`, Daily `delegation.projectRoot`).
  - Keep "Workspace contexts are unsupported".
  - Do not touch the S4 example markers in `docs/configuration.md`.
- [ ] **Step 2: Update `docs/usage.ja.md`** with the same meaning.
- [ ] **Step 3: Check** — `npx --no-install markdownlint-cli2 SPEC.md docs/configuration.md docs/usage.md docs/usage.ja.md docs/operations.md`: no new non-MD013 errors compared with master. Run `bun run vitest run` on the test that reads the S4 examples (`grep -rl "configuration.md" tests`) → PASS.
- [ ] **Step 4: Commit** — `git commit -m "docs(s4): linked Worktree 設定読取と Project root 表示を記載"`

---

### Task 9: Full verification and isolated Native TUI acceptance

**Files:** none. The result is reported to the Owner (and to the PR body, if a PR is later authorized).

- [ ] **Step 1: Fresh full checks in the devcontainer** — `bun run test`, `bun run test:integration`, `bun run typecheck`, `bun run lint`, `bun run build`. Expected: all pass, lint 0 errors. Record each command and its result. A failing check means the work is not done; never report it as passing.
- [ ] **Step 2: Prepare the isolated Host.**
  - Use the OpenCode 2.5.1 binary under `$HOME/.local/opt/opencode-v2-2.5.1/`, started via `env -i` with temp `HOME` and `XDG_*` directories, `--standalone`, `OPENCODE_DISABLE_PROJECT_CONFIG=1`, and with external network access cut off.
  - Plugin directory: `dist/` plus a minimal `package.json` (`exports` `./server`, `./tui`) plus `node_modules/jsonc-parser`.
  - Use only a synthetic `justice.jsonc` (no credentials) and a Mock Provider; no real LLM or provider.
  - If any prerequisite is missing, mark every Step 3 item `BLOCKED` with the reason, and stop Task 9 there.
- [ ] **Step 3: Acceptance items.** Record each as PASS / FAIL / BLOCKED / NOT_RUN, with a one-line non-sensitive note: no paths, session IDs or prompts.
  - A1: In a linked worktree created with `git worktree add`, the Plugin `context.location` has the spec §2.2 shape (`project.directory` ≠ `project.canonical`, no `workspaceID`). Record only the shape and comparison results.
  - A2: `/justice-s4-on` then `/justice-s4-status` in that worktree: ON applied, `Snapshot Project Root: LINKED_WORKTREE`, `Current Project Root: LINKED_WORKTREE`, recommendations present.
  - A3: A directory with a forged `.git` file: the ON response contains `projectRoot=UNVERIFIED` and S4 stays OFF.
  - A4: A normal repository: `Snapshot Project Root: MAIN`.
  - A5: `/justice-model` in the worktree shows `Project Root: LINKED_WORKTREE` and Save unavailable.
  - A6: Delegation enabled, one Root turn through the Mock Provider: Daily `/justice-status` shows `delegation.projectRoot: LINKED_WORKTREE` and the Map injected. If the Mock Provider path is unavailable, record `NOT_RUN`.
- [ ] **Step 4: Report and stop.**
  - Summarize Steps 1 and 3 for the Owner. Unit and real-fs results are not substitutes for A1–A6.
  - Stop for the Owner's decision on review, PR, merge and Issue update; this plan does not start any of them.

## Spec Traceability

| Spec | Task |
| --- | --- |
| §5.2 main path unchanged | 2 (regression), 7 |
| §5.3 / §5.4 linked verification, grammar, limits | 1, 2, 7 |
| §5.5 structural consistency wording | 2 (comment), 8 |
| §6.1 vocabulary, attribution, pair rule, no STATUS-only verification | 1, 3, 4, 5, 6 |
| §6.2 root-tagged `ReadResult`, `loadConfigWithRoot` | 2, 3 |
| §7 S4 STATUS Snapshot/Current, ON failure `projectRoot=` | 4 |
| §7 Daily `delegation.projectRoot` (Q1 = UNKNOWN) | 6 |
| §7 Model Manager line, Save unchanged | 5 |
| §7 docs | 8 |
| §9.1 / §9.2 / §9.3 / §9.4 | 1–6 / 7 / 9 / 9 |
