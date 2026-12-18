# Linked Worktree Configuration Read Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let S4, the Delegation Map and the Model Manager read `justice.jsonc` (Global + Project) from a structurally verified Git linked worktree, fail closed otherwise, and show which root verification each displayed value comes from.

**Architecture:** `verifyProjectRoot()` keeps the existing main-worktree path unchanged and adds a linked path that cross-checks the worktree `.git` file, the admin directory, `commondir` and the `gitdir` back-link with the existing bounded no-follow reader. The Node read port attaches the verification outcome to each `ReadResult`. New loader functions return the root status together with the same read. S4 (snapshot + current), the S4 ON failure response, the Model Manager and the Delegation diagnostics render it without any extra verification.

**Tech Stack:** TypeScript (strict), Bun, Vitest, Node `fs/promises`, Git 2.53 (tests only), OpenCode 2.5.1 (isolated acceptance only).

**Spec:** `docs/superpowers/specs/2026-12-18-linked-worktree-config-read-design.md` (Owner approved 2026-12-18: method A + Project layer (i), Q1 = `UNKNOWN`)

## Global Constraints

- Normal repository path (`realpath(project.directory) === realpath(project.canonical)`): decisions, order and failure conditions identical to current `verifyProjectRoot()`. Existing tests keep every expected `kind`, `reason` and state. The only edits allowed are: the root-tag additions listed in Task 2 Step 2 (Table E); the line-count updates listed in Task 6 Step 1 (Table D); and the case labels named in Task 2 and Task 7.
- Linked path accepts only the seven conditions of spec §5.3; bare-repository-derived and prunable worktrees are `UNVERIFIED`.
- Fail closed, per scope (spec §6.1): each `read(scope)` verifies the root independently. A scope whose verification fails reads no config file and returns `unavailable` / `ROOT_UNVERIFIED`. A pair with any `unavailable` layer is never adopted. There is no implicit Global fallback, no main-repository Project inheritance and no ancestor search. A config file already read by an earlier scope of the same pair is discarded, not adopted. Per the Owner decision of 2026-12-18, a pair-wide read prohibition is not required and the port is not redesigned.
- Root tag ≠ reason (spec §6.1 table): the tag is the outcome of root verification only. Existing reasons are unchanged; in particular, a verified root with an undeterminable Global directory stays `ROOT_UNVERIFIED` with tag `MAIN`/`LINKED_WORKTREE`. An exception before any verification outcome stays `READ_UNAVAILABLE` with no tag.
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
- A Host started without a usable HOME/XDG base in a valid repository: S4 ON fails as today. The response must say `projectRoot=MAIN` (the root was verified) and must not claim `UNVERIFIED`. The Model Manager must not say "The project root could not be verified." → Task 2 test `verified root with undeterminable Global directory keeps ROOT_UNVERIFIED and tags MAIN`, Task 4 test `ON failure from an undeterminable Global directory says projectRoot=MAIN`, Task 5 test `ROOT_UNVERIFIED with a verified tag shows the Global directory message`.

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
- Test: `tests/real-fs/s4-model-config-activation.test.ts` (the Table E tag additions only; labels change in Task 7)

**Interfaces:**

- Consumes: Task 1 `parseGitPointer`, `GITFILE_MAX_BYTES`, `ADMIN_MAX_BYTES`, `ProjectRootKind`, `VerifiedRootTag`.
- Produces:
  - `type RootVerification = Readonly<{ ok: true; root: string; kind: ProjectRootKind }> | Readonly<{ ok: false }>`
  - `ReadResult` variants each accept an optional `root?: VerifiedRootTag` (readonly). Existing producers that omit it stay valid.
  - Node port tags results exactly as in spec §6.1. The tag is the verification outcome and is independent of the reason:

    | Case | Result | `root` |
    | --- | --- | --- |
    | verification failed | `unavailable` / `ROOT_UNVERIFIED` | `"UNVERIFIED"` |
    | verified, Global directory undeterminable (`scope === "global"`) | `unavailable` / `ROOT_UNVERIFIED` (unchanged) | verified `kind` |
    | verified, then `absent` / `present` / `READ_UNAVAILABLE` / `LIMIT_EXCEEDED` | unchanged | verified `kind` |
    | exception before a verification outcome exists | `unavailable` / `READ_UNAVAILABLE` (unchanged) | omitted |

    The outer catch in `read()` attaches the kind only if verification already completed.

- [ ] **Step 1: Extend the `memFs` test helper.**
  - `readFile(root, rel)` returns per-path content from an optional `contents: Record<string, string>` map (keyed by `${root}/${rel}`), and falls back to the current `{ "schemaVersion": 1 }` bytes.
  - Add `configReads(reads: string[]): string[]`, which returns the entries ending in `/justice.jsonc`. Git metadata reads (`.git`, `commondir`, `gitdir`) are part of verification; they are never counted as config reads.
  - Add a fixture builder `linkedNodes({ relative?: boolean, nested?: boolean })`. It produces the main repo `/repo` (`/repo/.git` dir, `/repo/.git/worktrees/wt` dir) and the worktree `/wt` (or `/repo/.worktrees/wt` when `nested`), with the `.git` file, `commondir` (`../..`) and `gitdir` contents in absolute or relative form.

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
it("an unverified linked worktree reads no configuration file", async () => {
  // forged case: both scopes return ROOT_UNVERIFIED / UNVERIFIED; configReads(reads) === [];
  // Git metadata reads are allowed and asserted separately (reads contains "/forged/.git")
});
it("verified root with undeterminable Global directory keeps ROOT_UNVERIFIED and tags MAIN", async () => {
  const port = createNodeConfigReadPort({ location: location(), env: {}, ops: memFs(verifiedNodes, {}, reads) });
  expect(await port.read("global")).toEqual({ kind: "unavailable", reason: "ROOT_UNVERIFIED", root: "MAIN" });
  expect(await port.read("project")).toEqual({ kind: "absent", root: "MAIN" });
  expect(configReads(reads)).toEqual([]);
  // the same with linkedNodes({}) → root: "LINKED_WORKTREE"
});
it("an exception before any verification outcome is READ_UNAVAILABLE without a tag", async () => {
  const throwing = { get workspaceID(): never { throw new Error("boom"); }, directory: "/repo", project: { id: "p", directory: "/repo", canonical: "/repo" } };
  const port = createNodeConfigReadPort({ location: throwing, env: { home: "/home/u", xdgConfigHome: "/cfg" }, ops: memFs(verifiedNodes) });
  expect(await port.read("global")).toEqual({ kind: "unavailable", reason: "READ_UNAVAILABLE" });
});
```

**Table E — existing exact-equality assertions that get the tag appended** (line numbers at master `76cec634`). Keep each expected `kind`/`reason`/`ok`/`root` path exactly as it is; only add the tag field:

| File:line | Existing expectation | Append |
| --- | --- | --- |
| `tests/unit/s4-model-config-runtime.test.ts:317`, `:318` | `{ ok: true, root: "/repo" }` | `kind: "MAIN"` |
| `…runtime.test.ts:343`, `:344` | `{ kind: "unavailable", reason: "ROOT_UNVERIFIED" }` | `root: "UNVERIFIED"` |
| `…runtime.test.ts:366`, `:367`, `:369`, `:399`, `:427` | `{ kind: "absent" }` | `root: "MAIN"` |
| `…runtime.test.ts:378` | `LIMIT_EXCEEDED` | `root: "MAIN"` |
| `…runtime.test.ts:381`, `:383`, `:386` | `READ_UNAVAILABLE` | `root: "MAIN"` |
| `…runtime.test.ts:394` (constant `UNAVAILABLE`, used at `:403`, `:408`, `:413`, `:415`) | `READ_UNAVAILABLE` | `root: "MAIN"` |
| `tests/real-fs/s4-model-config-activation.test.ts:122`, `:123`, `:133`, `:134`, `:160`, `:176` | `absent` / `READ_UNAVAILABLE` / `LIMIT_EXCEEDED` | `root: "MAIN"` |

The existing `reads` assertions (`…runtime.test.ts:364`, `:379`, `:387`) stay unchanged, because the main path reads no Git metadata. Also rename the `rejects_unverified_project_root` case label `"separate worktree (directory != canonical)"` → `"worktree without admin metadata"`. If another exact-equality assertion on a Node-port result fails, append only the tag the spec §6.1 table defines and list the line in the task report. Change nothing else.

- [ ] **Step 3: Run to verify they fail**
Run: `bun run vitest run tests/unit/s4-model-config-runtime.test.ts` and `bun run test:integration tests/real-fs/s4-model-config-activation.test.ts`
Expected: FAIL on the new tests and on the Table E rows, whose expectations now include the tag the current code does not produce.

- [ ] **Step 4: Implement.** In `verifyProjectRoot`, keep the current body as the `root === canonicalRoot` branch, returning `kind: "MAIN"`. For `root !== canonicalRoot`, add `verifyLinkedWorktree(P, C, S, ops): Promise<boolean>` implementing spec §5.3 steps 1–7 in order:
  - Read the files with `ops.readFile(P, ".git", GITFILE_MAX_BYTES)`, `ops.readFile(A, "commondir", ADMIN_MAX_BYTES)` and `ops.readFile(A, "gitdir", ADMIN_MAX_BYTES)`. Resolve relative pointers with `path.resolve(base, pointer)`, where the base is `P` for `.git` and `A` for the admin files.
  - Check the admin location with `dirname(A) === join(G, "worktrees")`.
  - Check the back-link with `resolve(A, gitdirLine) === join(P, ".git")`.
  - Any exception inside the verification returns `false`, which produces the `ROOT_UNVERIFIED` / `UNVERIFIED` result.
  - Update the doc comment to state that the check is structural consistency, not authenticity.
  - In `createNodeConfigReadPort`, attach `root` per the Interfaces table: keep the verification result in a local variable before the Global-directory check, and attach it in every later return and in the outer catch.

- [ ] **Step 5: Run to verify they pass**
Run: `bun run vitest run tests/unit/s4-model-config-runtime.test.ts tests/unit/s4-model-config-loader.test.ts` and `bun run test:integration tests/real-fs/s4-model-config-activation.test.ts`
Expected: PASS (the Table E rows included)

- [ ] **Step 6: Commit**
`git commit -m "feat(s4): linked Worktree を Git 管理ファイルの相互照合で検証"` (stage `service.ts`, `loader.ts`, `tests/unit/s4-model-config-runtime.test.ts` and `tests/real-fs/s4-model-config-activation.test.ts`)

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
- [ ] **Step 5: Commit** — `git add src/runtime/s4-model-config/loader.ts tests/unit/s4-model-config-loader.test.ts && git commit -m "feat(s4): 設定読込と同じ読取の Project root 状態を返す"`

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
  - `renderS4Status(snapshot, version, current?: S4ConfigRevisionView, context: "ON" | "STATUS" = "ON")`. Call sites:
    - the STATUS path in `statusResponse` passes `"STATUS"`;
    - the ON success response and the OFF response keep the default `"ON"`;
    - `formatS4Status` keeps the default `"ON"`, so its output changes only by the Snapshot line, and only for new-format snapshots.
  - Config block line order (spec §7.1), for new-format snapshots only. Existing lines keep their exact text:
    1. existing `Configuration` / `Profile` / `Profile Source` / `Active Snapshot Revision` / `Definition Sources`
    2. **new** `Snapshot Project Root: <toProjectRootStatus(meta.projectRoot)>` (indented 2 spaces), in both contexts
    3. existing `Current File Revision` / `Revision State` / `Note`, only when `current` is supplied (unchanged condition)
    4. **new** `Current Project Root: <toProjectRootStatus(current?.projectRoot)>` (indented 2 spaces), only in context `"STATUS"` and always there. It is `UNKNOWN` when `current` is `undefined` (no revision dependency), or when the read threw (`readRevision` returns no `projectRoot`), or when the value is invalid.
  - `statusResponse` performs no read besides the existing `currentConfigRevision` call.
  - Byte-identical to master: OFF and UNAVAILABLE STATUS, legacy STATUS, the OFF response, the legacy ON success response, and every ON failure **not** produced by `loadInput` (session recheck, commit, snapshot, REJECTED, `createS4FixedResponder`). The single explicit exception is an ON failure produced by `loadInput` (a returned failure or a throw, new-format or legacy). It carries the `projectRoot=` annotation below.
  - ON failure from `loadInput` (returned failure or thrown): the text becomes `Justice S4 Advisory: UNAVAILABLE reason=<R> state=OFF projectRoot=<V> (advisory only, not authorization)`. `V` is the carried value, or `UNKNOWN` when it is absent or `loadInput` threw. Failures not produced by `loadInput` (session recheck, commit, snapshot) are unchanged.

- [ ] **Step 1: Write the failing tests**

Each case below is a separate RED. The expected config-block lines are written as **fixed string literals** in the test (for example, an array of the exact lines between `Configuration:` and the first request entry). They are never produced by calling the renderer under test.

```ts
it("ON success response shows only the Snapshot line", async () => {
  // fixed literal block: [..existing 5 lines.., "  Snapshot Project Root: LINKED_WORKTREE"]; no "Current " line
});
it("STATUS with a revision dependency shows Snapshot, current revision lines, then Current", async () => {
  // fixed literal block: [..existing 5.., "  Snapshot Project Root: LINKED_WORKTREE",
  //   "  Current File Revision: <rev>", "  Revision State: CURRENT", "  Current Project Root: LINKED_WORKTREE"]
});
it("STATUS without a revision dependency shows Current Project Root: UNKNOWN and no current revision lines", async () => {});
it("STATUS whose revision read throws shows Current File Revision: UNKNOWN and Current Project Root: UNKNOWN", async () => {});
it("STATUS separates the activation snapshot root from the current read root", async () => {
  // snapshot LINKED_WORKTREE, current read UNVERIFIED → "  Snapshot Project Root: LINKED_WORKTREE",
  // "  Current File Revision: UNKNOWN", "  Current Project Root: UNVERIFIED"
});
it("current and snapshot statuses come from their own reads", async () => {
  // deferred port: STATUS resolves with MAIN while a re-ON is pending with LINKED_WORKTREE → Current MAIN, Snapshot = committed value
});
it("missing or invalid values render UNKNOWN, never UNVERIFIED", () => {
  // configMeta without projectRoot; current with projectRoot "bogus" → both lines UNKNOWN
});
it("STATUS performs no read beyond the existing current revision read", async () => { /* port read counter: exactly 2 reads (global+project) per STATUS; 0 without the dependency */ });
it("ON failure carries the activation read's root", async () => {
  expect(onText).toBe("Justice S4 Advisory: UNAVAILABLE reason=CONTEXT_UNAVAILABLE state=OFF projectRoot=UNVERIFIED (advisory only, not authorization)");
  expect(thrownText).toBe("Justice S4 Advisory: UNAVAILABLE reason=NATIVE_READ_FAILED state=OFF projectRoot=UNKNOWN (advisory only, not authorization)");
});
it("ON failure from an undeterminable Global directory says projectRoot=MAIN", async () => {
  expect(text).toBe("Justice S4 Advisory: UNAVAILABLE reason=CONTEXT_UNAVAILABLE state=OFF projectRoot=MAIN (advisory only, not authorization)");
});
it("OFF STATUS, UNAVAILABLE STATUS, OFF response and legacy STATUS / ON success output are byte-identical to master", () => {
  // separate expectations per output, each a fixed literal copied from master behavior
});
it("ON failures not produced by loadInput are byte-identical to master", async () => {
  // session recheck failure, commit failure (onMulti false), SNAPSHOT_INVALID, REJECTED SESSION_MISMATCH, fixed responder CONTEXT_UNAVAILABLE:
  // each a fixed literal without "projectRoot="
});
it("a legacy ON failure produced by loadInput carries projectRoot", async () => {
  // after a MAIN-tagged read where both layers are verified absent, a valid legacy source whose builder throws →
  // "Justice S4 Advisory: UNAVAILABLE reason=NATIVE_READ_FAILED state=OFF projectRoot=MAIN (advisory only, not authorization)"
  // (existing reason mapping in activateLegacy is unchanged)
});
```

- [ ] **Step 2: Run to verify it fails** — `bun run vitest run tests/runtime/s4-rpc.test.ts tests/unit/s4-model-config-runtime.test.ts` → FAIL on the new tests
- [ ] **Step 3: Implement** per Interfaces. `renderConfigMeta(meta, current, context)` receives the context from `renderS4Status`. `unavailable(reason, state, projectRoot?)` appends `projectRoot=<V>` (preceded by one space) before the `(advisory only…` suffix only when `projectRoot` is passed. `failOff` forwards it only from the two `loadInput` failure sites.
- [ ] **Step 4: Run to verify it passes** — same command plus `tests/runtime/s4-advisory.test.ts` → PASS
- [ ] **Step 5: Commit** — `git add src/core/s4-guidance.ts src/runtime/s4-advisory.ts src/runtime/s4-model-config/service.ts src/runtime/s4-rpc.ts tests/unit/s4-model-config-runtime.test.ts tests/runtime/s4-rpc.test.ts tests/runtime/s4-advisory.test.ts && git commit -m "feat(s4): STATUS に有効化時と現在の Project root を分けて表示"`

---

### Task 5: Model Manager — observation root

**Files:**

- Modify: `src/runtime/s4-model-config/store.ts` (`Observation.projectRoot`, `observe`)
- Modify: `src/runtime/s4-model-config/manager-rpc.ts` (`ManagerProjection` read variant gains `projectRoot: ProjectRootStatus`)
- Modify: `src/runtime/s4-model-tui.ts` (`renderStatus`)
- Test: `tests/unit/s4-model-config-store.test.ts`, `tests/unit/s4-model-config-manager-rpc.test.ts`, `tests/unit/s4-model-config-tui.test.ts`

**Interfaces:**

- Consumes: Task 3 `rootStatusOf`; Task 1 `toProjectRootStatus`.
- Produces:
  - `Observation.projectRoot: ProjectRootStatus`, computed by `rootStatusOf` over the same `readBoth` reads; `UNKNOWN` when `readBoth` throws. Preview is unchanged.
  - `renderStatus` adds `Project Root: <toProjectRootStatus(read.projectRoot)>` (indented 2 spaces) right after the `Global file / Project file` line.
  - Reason text (`s4-model-tui.ts` reason map, currently `ROOT_UNVERIFIED: "The project root could not be verified."`): when the reason is `ROOT_UNVERIFIED` and `read.projectRoot` is `MAIN` or `LINKED_WORKTREE`, show `The Global configuration directory could not be determined.`. In every other case, show the existing text unchanged.

- [ ] **Step 1: Write the failing tests**:
  - `observe` over a port tagged `LINKED_WORKTREE` → `projectRoot: "LINKED_WORKTREE"`.
  - Over `ROOT_UNVERIFIED` → `"UNVERIFIED"` with `format: "UNAVAILABLE"`.
  - Over a throwing port → `"UNKNOWN"`.
  - The projection passes the value through.
  - `renderStatus` shows the line, and shows `UNKNOWN` for an absent or invalid value.
  - `capability` stays `{ save: false, reason: "NO_SAFE_CONDITIONAL_UPDATE" }` in the linked case.
  - `ROOT_UNVERIFIED with a verified tag shows the Global directory message`: reason `ROOT_UNVERIFIED` with `projectRoot: "MAIN"` → the rendered text contains `The Global configuration directory could not be determined.` and not `The project root could not be verified.`. With `projectRoot: "UNVERIFIED"` → the existing text.
- [ ] **Step 2: Run to verify it fails** — `bun run vitest run tests/unit/s4-model-config-store.test.ts tests/unit/s4-model-config-manager-rpc.test.ts tests/unit/s4-model-config-tui.test.ts` → FAIL
- [ ] **Step 3: Implement** per Interfaces.
- [ ] **Step 4: Run to verify it passes** — same command → PASS
- [ ] **Step 5: Commit** — `git add src/runtime/s4-model-config/store.ts src/runtime/s4-model-config/manager-rpc.ts src/runtime/s4-model-tui.ts tests/unit/s4-model-config-store.test.ts tests/unit/s4-model-config-manager-rpc.test.ts tests/unit/s4-model-config-tui.test.ts && git commit -m "feat(model-manager): 読取に対応する Project root を表示"`

---

### Task 6: Delegation Map — per-session root record and Daily STATUS line

**Files:**

- Modify: `src/runtime/delegation-map-plugin.ts` (`DELEGATION_LINE_PATTERNS`, `injectVerified`, `handle`, `record`, `MutableCounts`, `DelegationMapCounts`, `diagnostics`, `formatDelegationDiagnostics`)
- Test: `tests/runtime/delegation-map-plugin.test.ts`, `tests/runtime/daily-advisory-commands.test.ts`

**Interfaces:**

- Consumes: Task 3 `loadConfigWithRoot`; Task 1 `toProjectRootStatus`, `PROJECT_ROOT_STATUSES`.
- Produces:
  - `delegation.projectRoot` is the result of the session's **latest configuration read** (spec §7.2, Owner decision 2026-12-18). `record(sessionID, outcome, root?: ProjectRootStatus)`:
    - with a `root`, it sets `entry.projectRoot = root`;
    - without a `root`, it leaves an existing entry's `projectRoot` unchanged (a later pre-read error never overwrites the latest read), and a new entry starts with `"UNKNOWN"`.
  - `injectVerified(sessionID, system, onLoaded: (root: ProjectRootStatus) => void)`: right after `loadConfigWithRoot` returns, it calls `onLoaded(root)`, then passes `root` to every `record` call it makes.
  - `handle` keeps the root reported by `onLoaded` for that call (`undefined` if the load was never reached). Its catch records `record(sessionID, "ERROR", loadedRoot)`. An exception after the config load therefore records that load's tag. An exception before the load passes no root, so it keeps the previous latest-read value (or `UNKNOWN` when the session has no read record yet).
  - `DelegationMapCounts` gains `projectRoot: ProjectRootStatus`.
  - Output (spec §7.2): exactly 6 lines in this order:
    1. `delegation: config=… registration=…`
    2. `delegation.policySkill: …`
    3. `delegation.map: …`
    4. **new** `delegation.projectRoot: <V>`
    5. `NOTE_LINE`
    6. `PROVIDER_LINE`

    Lines 1–3, 5 and 6 are byte-identical to master.
    - `V = toProjectRootStatus(map.projectRoot)` when `aggregation === "OK"` and `map !== null`; otherwise `UNKNOWN`.
    - `DELEGATION_LINE_PATTERNS` becomes 6 entries, with the new entry at index 3: `new RegExp(\`^delegation\\.projectRoot: (?:${PROJECT_ROOT_STATUSES.join("|")})$\`)`. NOTE and PROVIDER move to indices 4 and 5.
    - The positional check `DELEGATION_LINE_PATTERNS[i].test(lines[i])` and the 320-character limit stay.
    - An invalid or missing root value never triggers the fallback. It is normalized to `UNKNOWN` before the lines are built, so line 4 reads `delegation.projectRoot: UNKNOWN` and lines 1–3, 5 and 6 are emitted as usual.
    - A failure of the whole-diagnostics shape check (the existing state, aggregation, count and map checks, or any line failing its positional pattern or the 320-character limit) still returns the single line `delegation: UNKNOWN`.

- [ ] **Step 1: Write the failing tests.** In each case, the expected 6 lines are a **fixed string array literal**. Never build the expected value with `formatDelegationDiagnostics`.
  - `formats all six lines in order`: a frozen diagnostics object with `map.projectRoot: "LINKED_WORKTREE"` gives exactly `["delegation: config=ENABLED registration=REGISTERED", "delegation.policySkill: add=ADDED transform=COMPLETED load=NOT_OBSERVED", "delegation.map: since=2026-12-18T00:00:00Z injected=1 suppressed=NONE evictedSessions=0", "delegation.projectRoot: LINKED_WORKTREE", "<NOTE_LINE literal copied from master>", "delegation.provider=NOT_VERIFIABLE subagent=NOT_OBSERVED"]`.
  - A linked-worktree port: `injected=1` and `delegation.projectRoot: LINKED_WORKTREE`.
  - A `ROOT_UNVERIFIED` port: `suppressed=CONFIG_UNAVAILABLE:1` and `delegation.projectRoot: UNVERIFIED`.
  - No processing yet: `map=NOT_OBSERVED_IN_THIS_INSTANCE` and `delegation.projectRoot: UNKNOWN`.
  - `projectRoot is UNKNOWN after eviction and after NOT_VERIFIABLE`.
  - `an exception after the config load records ERROR with that load's tag`: `agent.list` throws after a `LINKED_WORKTREE` load → `suppressed=ERROR:1` and `delegation.projectRoot: LINKED_WORKTREE`. An exception before the load, after an earlier `MAIN` read → still `delegation.projectRoot: MAIN` (not overwritten). An exception before the load in a session with no read record → `UNKNOWN`.
  - `an invalid projectRoot value keeps six lines with line 4 UNKNOWN`: with `map.projectRoot: "bogus"` (and, separately, with the field missing), the output is the fixed six-line literal of `formats all six lines in order`, except that line 4 is `delegation.projectRoot: UNKNOWN`.
  - `a shape check failure falls back to the single UNKNOWN line`: `evictedSessions: -1`, an invalid `config` state, and an invalid `map.since` each give exactly `["delegation: UNKNOWN"]`.
  - STATUS rendering causes zero port reads (read counter unchanged across `diagnostics()` + `formatDelegationDiagnostics()`).

  **Table D — existing assertions that assume 5 Delegation lines** (line numbers at master `76cec634`). Change only the count, from 5 to 6:

  | File:line | Change |
  | --- | --- |
  | `tests/runtime/daily-advisory-commands.test.ts:1714` | `expect(expected).toHaveLength(5)` → `toHaveLength(6)` |
  | `…daily-advisory-commands.test.ts:1715`, `:1719`, `:1760`, `:1764`, `:1767` | `slice(-5)` → `slice(-6)` |
  | `…daily-advisory-commands.test.ts:1718` | `lines.length - 5` → `lines.length - 6` |
  | `…daily-advisory-commands.test.ts:1739` | `slice(0, -5)` → `slice(0, -6)` |
  | `tests/runtime/delegation-map-plugin.test.ts:760` | `expect(lines).toHaveLength(5)` → `toHaveLength(6)` |
  | test titles `appends the five Delegation lines after the Daily block` (`daily-advisory-commands.test.ts:1707`) and `every line matches the allow-list, <=5 lines, …` (`delegation-map-plugin.test.ts:756`) | `five` → `six`, `<=5` → `<=6` (title text only) |

  The single-line fallback assertions (`:1725`, `:1744`, `:1753`: `slice(-1)` equal to `["delegation: UNKNOWN"]`) stay. The `[2]` index assertions in `tests/runtime/delegation-map-plugin.test.ts` (`:732`, `:737`, `:754`) stay, because the map line remains at index 2. Add a fixed-literal assertion that the Daily STATUS text ends with the 6 expected lines.
- [ ] **Step 2: Run to verify it fails** — `bun run vitest run tests/runtime/delegation-map-plugin.test.ts tests/runtime/daily-advisory-commands.test.ts` → FAIL
- [ ] **Step 3: Implement** per Interfaces.
- [ ] **Step 4: Run to verify it passes** — same command → PASS
- [ ] **Step 5: Commit** — `git commit -m "feat(delegation): Map 処理の Project root 検証結果を STATUS に表示"`

---

### Task 7: Real-filesystem suite with real `git worktree add`

**Files:**

- Create: `tests/real-fs/s4-linked-worktree.test.ts`
- Modify: `tests/real-fs/s4-model-config-activation.test.ts` (case labels only: `"separate worktree"` → `"worktree without admin metadata"`; the expectation tags were added in Task 2; do not change any expectation)

**Interfaces:**

- Consumes: the real `createNodeConfigReadPort`, `loadActivationInput`, `readCurrentRevision`, `createModelConfigStore`, `registerDelegationMap`, the same as the existing real-fs suites.

- [ ] **Step 1: Write the tests.**
  - `beforeAll` asserts that `git --version` succeeds. If it does not, the suite fails with `"git is required for the linked worktree real-fs suite"`; it never skips.
  - Run each repository through `execFileSync("git", [...], { env: { PATH, HOME: <temp>, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Justice Test", GIT_AUTHOR_EMAIL: "justice-test@example.invalid", GIT_COMMITTER_NAME: "Justice Test", GIT_COMMITTER_EMAIL: "justice-test@example.invalid" } })`, so user/system Git config cannot leak in and fixture commits have an explicit identity. The `env` object replaces the process environment; include every variable the child commands need.
  - Build the Location objects by hand in the shape observed in spec §2.2.
  - Cases:
    - `absolute-path worktree next to the repo is LINKED_WORKTREE` — Project present: activation OK, `Snapshot Project Root: LINKED_WORKTREE`, and the Project layer comes from the worktree file.
    - `relative-path worktree (worktree.useRelativePaths=true)`. Before asserting the outcome, read the generated `<wt>/.git` and `<G>/worktrees/<name>/gitdir`, and assert that both pointers are relative (`.git` content does not match `/^gitdir: \//`; the admin `gitdir` does not start with `/`). If Git produced absolute pointers, fail with `"git did not produce relative worktree pointers (requires git >= 2.48)"`. Never let the case pass as an absolute-form worktree.
    - `nested .worktrees/<name> worktree` — activation OK, `Snapshot Project Root: LINKED_WORKTREE`, and the Project layer comes from `<wt>/.opencode/justice.jsonc`.
    - `detached HEAD worktree` — activation OK, `Snapshot Project Root: LINKED_WORKTREE`, and the Project layer comes from `<wt>/.opencode/justice.jsonc`.
    - `worktree created through a symlinked path` — resolve the opened path with `realpath`; expect activation OK, `Snapshot Project Root: LINKED_WORKTREE`, and the Project layer from the canonical worktree's `.opencode/justice.jsonc`. This case must verify as `LINKED_WORKTREE` after realpath canonicalization.
    - `verified-absent worktree Project uses Global only while the main repo has an untracked Project file`. This pins non-inheritance.
    - `main root session next to a nested worktree is MAIN`.
    - `Delegation Map reads the worktree config` — config read OK, no `CONFIG_UNAVAILABLE`.
    - `Model Manager observe is LINKED_WORKTREE and Save stays unavailable`.
  - Rejected cases. Each one expects:
    - activation `CONTEXT_UNAVAILABLE` with `projectRoot: "UNVERIFIED"`;
    - `readConfigRevisionWithRoot(port)` returning `{ revision: { state: "UNKNOWN" }, root: "UNVERIFIED" }`;
    - both port reads returning `ROOT_UNVERIFIED` with `root: "UNVERIFIED"`.

    The counts of configuration-file reads versus Git-metadata reads are pinned by the Task 2 unit tests; this suite asserts the outcomes. The cases:
    - a worktree directory relocated with plain `mv` (not `git worktree move`), leaving its `.git` file pointing at the existing admin directory whose `gitdir` still names the old path; assert both scope reads return `ROOT_UNVERIFIED` and no `justice.jsonc` is read;
    - a prunable-style fixture with the worktree directory still present and its `.git` file intact, but the admin `gitdir` back-reference removed or changed to another path; assert both scope reads return `ROOT_UNVERIFIED` and no `justice.jsonc` is read;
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
  - A1: In a linked worktree created with `git worktree add`, the Plugin `context.location` has the spec §2.2 shape (`project.directory` ≠ `project.canonical`, no `workspaceID`). Record only the shape and comparison results. If the shape differs from the spec's premise, record FAIL, stop Task 9 and return to the Owner. Do not adapt the method on your own.
  - A2: In that worktree:
    - the `/justice-s4-on` response contains `Snapshot Project Root: LINKED_WORKTREE` and no `Current Project Root` line, and the recommendations are present;
    - `/justice-s4-status` contains `Snapshot Project Root: LINKED_WORKTREE` and `Current Project Root: LINKED_WORKTREE`.
  - A3: A directory with a forged `.git` file: the ON response contains `projectRoot=UNVERIFIED`, and `/justice-s4-status` shows `state=OFF` with no Project Root line.
  - A4: A normal repository: the ON response and STATUS contain `Snapshot Project Root: MAIN`, and STATUS contains `Current Project Root: MAIN`.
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
| §6.1 tag ≠ reason table, per-scope read guarantee (F-001) | 2 (Interfaces table, Table E), 3 |
| §6.2 root-tagged `ReadResult`, `loadConfigWithRoot` | 2, 3 |
| §7 / §7.1 S4 `context` ON vs STATUS, line order, ON failure `projectRoot=` (F-004) | 4 |
| §7 / §7.2 Daily six lines, patterns, fallback, ERROR-path tag (F-002, Q1 = UNKNOWN) | 6 (Table D) |
| §7 Model Manager line, verified-tag reason text, Save unchanged | 5 |
| §9.1 existing exact assertions, config vs Git-metadata reads (F-003) | 2 (Table E), 6 (Table D) |
| §9.2 relative pointers actually generated (F-003) | 7 |
| §7 docs | 8 |
| §9.1 / §9.2 / §9.3 / §9.4 | 1–6 / 7 / 9 / 9 |
