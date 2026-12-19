import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerDelegationMapPlugin, type DelegationContextEvent, type DelegationPluginContext } from "../../src/runtime/delegation-map-plugin";
import { readConfigRevisionWithRoot, type ConfigReadPort } from "../../src/runtime/s4-model-config/loader";
import { parseConcreteRefBounded } from "../../src/runtime/s4-model-config/model-ref";
import {
  createNodeConfigReadPort,
  loadActivationInput,
  nativeSnapshotFromLists,
  readCurrentRevision,
  type ActivationDeps,
} from "../../src/runtime/s4-model-config/service";
import { createModelConfigStore } from "../../src/runtime/s4-model-config/store";
import { createS4Advisory } from "../../src/runtime/s4-advisory";
import { createS4CommandController } from "../../src/runtime/s4-rpc";

// Real filesystem and real `git worktree add` (designated real-fs exception, spec §9.2).
// Every repository and worktree lives in a dedicated temp dir; git never runs against this repository.
// Git runs with a sanitized environment (temp HOME, no global/system config), so user config cannot leak in.
// Location objects are hand-built in the shape observed for OpenCode 2.5.1 (spec §2.2):
// project.directory = worktree top, project.canonical = main repo top (or `<bare>.git` for a bare repo).
// Native lists are injected mocks.

const GLOBAL = `{
  // global layer
  "schemaVersion": 1,
  "modelAliases": { "coding": { "models": ["provider-a/model-a", "provider-b/model-b"] }, "fast": { "model": "provider-b/model-b" } },
  "agents": { "worker": { "model": "@coding", "categories": ["implementation"] } },
  "categories": { "implementation": { "model": "@coding", "agent": "worker" } },
  "requests": { "implementer": { "category": "implementation" } },
  "profiles": {
    "economy": { "modelAliases": { "coding": { "model": "@fast" } } },
    "mainonly": { "modelAliases": { "coding": { "model": "@fast" } } }
  },
  "policy": {
    "models": {
      "provider-a/model-a": { "billingRef": "subscription-a", "availability": "AVAILABLE" },
      "provider-b/model-b": { "billingRef": "subscription-b", "availability": "AVAILABLE" },
    },
    "agents": { "worker": { "models": ["provider-a/model-a", "provider-b/model-b"], "categories": ["implementation"] } }
  }
}`;
/** Worktree Project layer. */
const PROJECT_WT = `{ "schemaVersion": 1, /* worktree project layer */ "activeProfile": "economy", }`;
/** Main repo Project layer; a distinct profile so that inheritance would be visible. */
const PROJECT_MAIN = `{ "schemaVersion": 1, /* main project layer */ "activeProfile": "mainonly", }`;

const DIRECTORY_KEY = "/fixture-session";
const PROJECT_ID = "project";

let base: string;
let home: string;
let xdg: string;
let repo: string;

function git(cwd: string, args: readonly string[]): string {
  return execFileSync("git", [...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH ?? "", HOME: home, GIT_CONFIG_NOGLOBAL: "1", GIT_CONFIG_NOSYSTEM: "1" },
  });
}

async function initRepo(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.name", "Fixture"]);
  git(dir, ["config", "user.email", "fixture@example.invalid"]);
  git(dir, ["commit", "-q", "--allow-empty", "-m", "init"]);
}

async function writeProject(root: string, text: string): Promise<void> {
  await mkdir(join(root, ".opencode"), { recursive: true });
  await writeFile(join(root, ".opencode", "justice.jsonc"), text);
}

beforeAll(() => {
  try {
    execFileSync("git", ["--version"], { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH ?? "" } });
  } catch {
    throw new Error("git is required for the linked worktree real-fs suite");
  }
});

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "s4-linked-worktree-")));
  home = join(base, "home");
  xdg = join(base, "xdg");
  repo = join(base, "repo");
  await mkdir(home, { recursive: true });
  await mkdir(join(xdg, "opencode"), { recursive: true });
  await writeFile(join(xdg, "opencode", "justice.jsonc"), GLOBAL);
  await initRepo(repo);
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

/** Location in the §2.2 shape; the session directory defaults to the project directory. */
const locationOf = (directory: string, canonical: string, session: string = directory): Record<string, unknown> => ({
  directory: session,
  project: { id: PROJECT_ID, directory, canonical },
});
const portFor = (loc: Record<string, unknown>): ConfigReadPort => createNodeConfigReadPort({ location: loc, env: { home, xdgConfigHome: xdg } });
const listed = <T>(data: T) => ({ location: { directory: DIRECTORY_KEY }, data });
const deps = (port: ConfigReadPort): ActivationDeps => ({
  configPort: port,
  legacy: { kind: "unspecified" },
  parseConcrete: parseConcreteRefBounded,
  readNative: async () => nativeSnapshotFromLists(
    listed([{ id: "worker", mode: "subagent", model: { providerID: "provider-a", id: "model-a" } }]),
    listed([
      { providerID: "provider-a", id: "model-a", enabled: true, variants: [] },
      { providerID: "provider-b", id: "model-b", enabled: true, variants: [] },
    ]),
    DIRECTORY_KEY,
  ),
});

/** Activates S4 through the controller and returns the ON response and STATUS text. */
async function activate(port: ConfigReadPort): Promise<{ outcome: string; on: string; status: string }> {
  const controller = createS4CommandController({
    service: createS4Advisory(), directory: DIRECTORY_KEY, projectID: PROJECT_ID, version: "6.3.0",
    getSession: async (id: string) => ({ id, projectID: PROJECT_ID, location: { directory: DIRECTORY_KEY } }),
    loadInput: () => loadActivationInput(deps(port)),
    currentConfigRevision: () => readCurrentRevision(port),
  });
  const on = await controller.handle({ command: "justice-s4-on", sessionID: "A", directory: DIRECTORY_KEY });
  const status = await controller.handle({ command: "justice-s4-status", sessionID: "A", directory: DIRECTORY_KEY });
  return { outcome: on.outcome, on: on.text, status: status.text };
}

/** Accepted worktree: activation OK with the worktree's own Project layer, tagged LINKED_WORKTREE. */
async function expectLinkedWorktree(wt: string, canonical: string, session: string = wt): Promise<void> {
  const port = portFor(locationOf(wt, canonical, session));
  expect(await port.read("project")).toMatchObject({ kind: "present", root: "LINKED_WORKTREE" });
  expect(await port.read("global")).toMatchObject({ kind: "present", root: "LINKED_WORKTREE" });
  const input = await loadActivationInput(deps(port));
  if (!input.ok) throw new Error(`expected ok, got ${input.reason} projectRoot=${input.projectRoot}`);
  // The Project layer comes from the worktree file (main repo would select "mainonly").
  expect(input.value.configMeta).toMatchObject({ profile: "economy", projectRoot: "LINKED_WORKTREE" });
  const { outcome, on, status } = await activate(port);
  expect(outcome).toBe("OK");
  expect(on).toContain("Snapshot Project Root: LINKED_WORKTREE");
  expect(status).toContain("Snapshot Project Root: LINKED_WORKTREE");
  expect(status).toContain("Current Project Root: LINKED_WORKTREE");
  for (const text of [on, status]) expect(text).not.toContain(base);
}

/** Rejected worktree: fail-closed for every reader, never a Global-only fallback. */
async function expectRejected(loc: Record<string, unknown>): Promise<void> {
  const port = portFor(loc);
  expect(await port.read("global")).toEqual({ kind: "unavailable", reason: "ROOT_UNVERIFIED", root: "UNVERIFIED" });
  expect(await port.read("project")).toEqual({ kind: "unavailable", reason: "ROOT_UNVERIFIED", root: "UNVERIFIED" });
  expect(await loadActivationInput(deps(port))).toEqual({ ok: false, reason: "CONTEXT_UNAVAILABLE", projectRoot: "UNVERIFIED" });
  expect(await readConfigRevisionWithRoot(port)).toEqual({ revision: { state: "UNKNOWN" }, root: "UNVERIFIED" });
}

describe("linked Git worktree configuration read (real FS, real git worktree)", () => {
  it("absolute-path worktree next to the repo is LINKED_WORKTREE", async () => {
    await writeProject(repo, PROJECT_MAIN);
    const wt = join(base, "wt-abs");
    git(repo, ["worktree", "add", "-q", "-b", "feature-abs", wt]);
    expect(await readFile(join(wt, ".git"), "utf8")).toMatch(/^gitdir: \//u);
    await writeProject(wt, PROJECT_WT);
    await expectLinkedWorktree(wt, repo);
  });

  it("relative-path worktree (worktree.useRelativePaths=true)", async () => {
    await writeProject(repo, PROJECT_MAIN);
    const wt = join(base, "wt-rel");
    git(repo, ["-c", "worktree.useRelativePaths=true", "worktree", "add", "-q", "-b", "feature-rel", wt]);
    const gitfile = await readFile(join(wt, ".git"), "utf8");
    const pointer = /^gitdir: (.+)\n?$/u.exec(gitfile)?.[1] ?? "";
    const adminGitdir = await readFile(join(repo, ".git", "worktrees", "wt-rel", "gitdir"), "utf8");
    if (/^gitdir: \//u.test(gitfile) || adminGitdir.startsWith("/")) {
      throw new Error("git did not produce relative worktree pointers (requires git >= 2.48)");
    }
    expect(pointer).not.toBe("");
    await writeProject(wt, PROJECT_WT);
    await expectLinkedWorktree(wt, repo);
  });

  it("nested .worktrees/<name> worktree", async () => {
    await writeProject(repo, PROJECT_MAIN);
    const wt = join(repo, ".worktrees", "nested");
    git(repo, ["worktree", "add", "-q", "-b", "feature-nested", wt]);
    await writeProject(wt, PROJECT_WT);
    await expectLinkedWorktree(wt, repo);
    // A session in a subdirectory of the worktree is inside P.
    await mkdir(join(wt, "sub"));
    await expectLinkedWorktree(wt, repo, join(wt, "sub"));
  });

  it("detached HEAD worktree", async () => {
    await writeProject(repo, PROJECT_MAIN);
    const wt = join(base, "wt-detached");
    git(repo, ["worktree", "add", "-q", "--detach", wt]);
    await writeProject(wt, PROJECT_WT);
    await expectLinkedWorktree(wt, repo);
  });

  it("worktree created through a symlinked path", async () => {
    await writeProject(repo, PROJECT_MAIN);
    const realParent = join(base, "real-parent");
    await mkdir(realParent);
    const linkParent = join(base, "link-parent");
    await symlink(realParent, linkParent);
    git(repo, ["worktree", "add", "-q", "-b", "feature-symlink", join(linkParent, "wt-sym")]);
    const wt = join(realParent, "wt-sym");
    await writeProject(wt, PROJECT_WT);
    // §2.2: project.directory is the real worktree top; the session may still be reached through the symlink.
    await expectLinkedWorktree(wt, repo);
    await expectLinkedWorktree(wt, repo, join(linkParent, "wt-sym"));
  });

  it("verified-absent worktree Project uses Global only while the main repo has an untracked Project file", async () => {
    await writeProject(repo, PROJECT_MAIN);
    const wt = join(base, "wt-absent");
    git(repo, ["worktree", "add", "-q", "-b", "feature-absent", wt]);
    const port = portFor(locationOf(wt, repo));
    expect(await port.read("project")).toEqual({ kind: "absent", root: "LINKED_WORKTREE" });
    const input = await loadActivationInput(deps(port));
    if (!input.ok) throw new Error(`expected ok, got ${input.reason}`);
    // Non-inheritance: the main repo's "mainonly" Project layer is not used.
    expect(input.value.configMeta).toMatchObject({ profile: "standard", projectRoot: "LINKED_WORKTREE" });
    const { outcome, on, status } = await activate(port);
    expect(outcome).toBe("OK");
    expect(on).toContain("Snapshot Project Root: LINKED_WORKTREE");
    expect(status).toContain("Current Project Root: LINKED_WORKTREE");
  });

  it("main root session next to a nested worktree is MAIN", async () => {
    await writeProject(repo, PROJECT_MAIN);
    const wt = join(repo, ".worktrees", "beside");
    git(repo, ["worktree", "add", "-q", "-b", "feature-beside", wt]);
    await writeProject(wt, PROJECT_WT);
    const port = portFor(locationOf(repo, repo));
    expect(await port.read("project")).toMatchObject({ kind: "present", root: "MAIN" });
    const input = await loadActivationInput(deps(port));
    if (!input.ok) throw new Error(`expected ok, got ${input.reason}`);
    expect(input.value.configMeta).toMatchObject({ profile: "mainonly", projectRoot: "MAIN" });
    const { on, status } = await activate(port);
    expect(on).toContain("Snapshot Project Root: MAIN");
    expect(status).toContain("Current Project Root: MAIN");
  });

  it("Delegation Map reads the worktree config", async () => {
    const wt = join(base, "wt-map");
    git(repo, ["worktree", "add", "-q", "-b", "feature-map", wt]);
    await writeProject(wt, PROJECT_WT);
    const loc = locationOf(wt, repo);
    const hooks: Array<(e: DelegationContextEvent) => Promise<void>> = [];
    const context: DelegationPluginContext = {
      options: { delegation: { enabled: true } },
      location: { directory: wt, project: { id: PROJECT_ID } },
      session: {
        get: async () => ({ id: "s1", projectID: PROJECT_ID, location: { directory: wt } }),
        hook: async (_name, cb) => {
          hooks.push(cb);
          return { dispose: (): void => undefined };
        },
      },
      agent: { list: async () => ({ location: { directory: wt }, data: [{ id: "worker", mode: "subagent" }] }) },
    };
    const plugin = await registerDelegationMapPlugin(context, {
      configReadPort: portFor(loc),
      parseConcrete: parseConcreteRefBounded,
      policySkill: async () => undefined,
    });
    expect(plugin.state()).toBe("ENABLED");
    expect(hooks).toHaveLength(1);
    await hooks[0]!({ sessionID: "s1", agent: "build", tools: { subagent: {} }, system: [] });
    const map = plugin.diagnostics("s1").map;
    expect(map).not.toBeNull();
    expect(map?.suppressed.CONFIG_UNAVAILABLE).toBeUndefined();
    expect(map?.suppressed.MODEL_CONFIG_INVALID).toBeUndefined();
    expect(map?.projectRoot).toBe("LINKED_WORKTREE");
    expect(map).toMatchObject({ injected: 1, suppressed: {} });
    await plugin.dispose();
  });

  it("Model Manager observe is LINKED_WORKTREE and Save stays unavailable", async () => {
    await writeProject(repo, PROJECT_MAIN);
    const wt = join(base, "wt-mm");
    git(repo, ["worktree", "add", "-q", "-b", "feature-mm", wt]);
    await writeProject(wt, PROJECT_WT);
    const store = createModelConfigStore({
      configPort: portFor(locationOf(wt, repo)),
      parseConcrete: async () => parseConcreteRefBounded,
      readNative: async () => undefined,
    });
    const observed = await store.observe(false);
    expect(observed.format).toBe("MODERN");
    expect(observed.files).toEqual({ global: "PRESENT", project: "PRESENT" });
    expect(observed.projectRoot).toBe("LINKED_WORKTREE");
    expect(store.capability).toEqual({ save: false, reason: "NO_SAFE_CONDITIONAL_UPDATE" });
  });

  describe("rejected worktrees are UNVERIFIED for every reader", () => {
    it("the old path after git worktree move", async () => {
      const oldPath = join(base, "wt-old");
      const newPath = join(base, "wt-new");
      git(repo, ["worktree", "add", "-q", "-b", "feature-move", oldPath]);
      const staleGitfile = await readFile(join(oldPath, ".git"), "utf8");
      git(repo, ["worktree", "move", oldPath, newPath]);
      await expectRejected(locationOf(oldPath, repo));
      // A stale copy of the old gitfile at the old path: the admin back-link now points at the new path.
      await mkdir(oldPath);
      await writeFile(join(oldPath, ".git"), staleGitfile);
      await writeProject(oldPath, PROJECT_WT);
      await expectRejected(locationOf(oldPath, repo));
    });

    it("a worktree directory deleted by hand (prunable)", async () => {
      const wt = join(base, "wt-prunable");
      git(repo, ["worktree", "add", "-q", "-b", "feature-prunable", wt]);
      const gitfile = await readFile(join(wt, ".git"), "utf8");
      await rm(wt, { recursive: true, force: true });
      expect(git(repo, ["worktree", "list", "--porcelain"])).toContain("prunable");
      await expectRejected(locationOf(wt, repo));
      // Recreated after `git worktree prune` removed the admin directory: the pointer target is gone.
      git(repo, ["worktree", "prune"]);
      await mkdir(wt);
      await writeFile(join(wt, ".git"), gitfile);
      await writeProject(wt, PROJECT_WT);
      await expectRejected(locationOf(wt, repo));
    });

    it("a hand-written forged .git file pointing to another worktree's admin dir", async () => {
      const real = join(base, "wt-real");
      git(repo, ["worktree", "add", "-q", "-b", "feature-real", real]);
      const forged = join(base, "forged");
      await mkdir(forged);
      await writeFile(join(forged, ".git"), `gitdir: ${join(repo, ".git", "worktrees", "wt-real")}\n`);
      await writeProject(forged, PROJECT_WT);
      await expectRejected(locationOf(forged, repo));
    });

    it("a bare-repository-derived worktree", async () => {
      const bare = join(base, "bare.git");
      git(base, ["clone", "-q", "--bare", repo, bare]);
      const wt = join(base, "wt-bare");
      git(bare, ["worktree", "add", "-q", "-b", "feature-bare", wt]);
      await writeProject(wt, PROJECT_WT);
      await expectRejected(locationOf(wt, bare));
    });

    it("an admin gitdir file edited to another path", async () => {
      const wt = join(base, "wt-gitdir");
      git(repo, ["worktree", "add", "-q", "-b", "feature-gitdir", wt]);
      await writeProject(wt, PROJECT_WT);
      await mkdir(join(base, "elsewhere"));
      await writeFile(join(repo, ".git", "worktrees", "wt-gitdir", "gitdir"), `${join(base, "elsewhere", ".git")}\n`);
      await expectRejected(locationOf(wt, repo));
    });

    it("a commondir edited to another repository", async () => {
      const other = join(base, "other");
      await initRepo(other);
      const wt = join(base, "wt-commondir");
      git(repo, ["worktree", "add", "-q", "-b", "feature-commondir", wt]);
      await writeProject(wt, PROJECT_WT);
      await writeFile(join(repo, ".git", "worktrees", "wt-commondir", "commondir"), `${join(other, ".git")}\n`);
      await expectRejected(locationOf(wt, repo));
    });
  });
});
