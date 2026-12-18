import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, realpath, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../src/runtime/s4-model-config/loader";
import { parseConcreteRefBounded } from "../../src/runtime/s4-model-config/model-ref";
import {
  createNodeConfigReadPort,
  loadActivationInput,
  nativeSnapshotFromLists,
  readCurrentRevision,
  type ActivationDeps,
} from "../../src/runtime/s4-model-config/service";
import { createS4Advisory } from "../../src/runtime/s4-advisory";
import { createS4CommandController } from "../../src/runtime/s4-rpc";

// Real filesystem (dedicated temp dirs) with the real loader. Native lists are injected mocks,
// not fixed-Host observation.

const GLOBAL = `{
  // global layer
  "schemaVersion": 1,
  "modelAliases": { "coding": { "models": ["provider-a/model-a", "provider-b/model-b"] }, "fast": { "model": "provider-b/model-b" } },
  "agents": { "worker": { "model": "@coding", "categories": ["implementation"] } },
  "categories": { "implementation": { "model": "@coding", "agent": "worker" } },
  "requests": { "implementer": { "category": "implementation" } },
  "profiles": { "economy": { "modelAliases": { "coding": { "model": "@fast" } } } },
  "policy": {
    "models": {
      "provider-a/model-a": { "billingRef": "subscription-a", "availability": "AVAILABLE" },
      "provider-b/model-b": { "billingRef": "subscription-b", "availability": "AVAILABLE" },
    },
    "agents": { "worker": { "models": ["provider-a/model-a", "provider-b/model-b"], "categories": ["implementation"] } }
  }
}`;
const PROJECT = `{ "schemaVersion": 1, /* project layer */ "activeProfile": "economy", }`;

const DIRECTORY_KEY = "/fixture-session";
let base: string;
let repo: string;
let xdg: string;

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "s4-model-config-")));
  repo = join(base, "repo");
  xdg = join(base, "xdg");
  await mkdir(join(repo, ".git"), { recursive: true });
  await mkdir(join(repo, ".opencode"), { recursive: true });
  await mkdir(join(xdg, "opencode"), { recursive: true });
  await writeFile(join(xdg, "opencode", "justice.jsonc"), GLOBAL);
  await writeFile(join(repo, ".opencode", "justice.jsonc"), PROJECT);
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const location = (over: Record<string, unknown> = {}, project: Record<string, unknown> = {}): Record<string, unknown> => ({
  directory: repo,
  project: { id: "project", directory: repo, canonical: repo, ...project },
  ...over,
});
const portFor = (loc: Record<string, unknown> = location()) => createNodeConfigReadPort({ location: loc, env: { home: join(base, "home"), xdgConfigHome: xdg } });
const listed = <T>(data: T) => ({ location: { directory: DIRECTORY_KEY }, data });
const deps = (port: ActivationDeps["configPort"]): ActivationDeps => ({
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
const reason = (r: Awaited<ReturnType<typeof loadActivationInput>>): string => (r.ok ? "OK" : r.reason);

describe("S4 model configuration activation (real FS)", () => {
  it("reads both JSONC layers; a changed file changes the revision but not the existing session snapshot", async () => {
    const port = portFor();
    const first = await loadActivationInput(deps(port));
    if (!first.ok) throw new Error(`expected ok, got ${first.reason}`);
    const rev1 = first.value.configMeta?.revision;
    expect(rev1).toMatch(/^[0-9a-f]{64}$/u);
    expect(first.value.configMeta?.profile).toBe("economy");
    const loaded = await loadConfig(port, false);
    expect(loaded.ok && loaded.value.kind === "modern" ? loaded.value.revision : undefined).toBe(rev1);

    const service = createS4Advisory();
    const controller = createS4CommandController({
      service, directory: DIRECTORY_KEY, projectID: "project", version: "6.3.0",
      getSession: async (id: string) => ({ id, projectID: "project", location: { directory: DIRECTORY_KEY } }),
      loadInput: () => loadActivationInput(deps(port)),
      currentConfigRevision: () => readCurrentRevision(port),
    });
    expect((await controller.handle({ command: "justice-s4-on", sessionID: "A", directory: DIRECTORY_KEY })).outcome).toBe("OK");

    await writeFile(join(repo, ".opencode", "justice.jsonc"), `{ "schemaVersion": 1 }`);
    const current = await readCurrentRevision(port);
    expect(current.state).toBe("PRESENT");
    const rev2 = current.state === "PRESENT" ? current.revision : "";
    expect(rev2).not.toBe(rev1);

    const snapshotA = service.statusSnapshot("A", DIRECTORY_KEY);
    expect(snapshotA.state === "ON" ? snapshotA.configMeta?.revision : undefined).toBe(rev1);
    const status = await controller.handle({ command: "justice-s4-status", sessionID: "A", directory: DIRECTORY_KEY });
    expect(status.text).toContain(`Active Snapshot Revision: ${rev1}`);
    expect(status.text).toContain(`Current File Revision: ${rev2}`);
    expect(status.text).not.toContain(base);
    expect(status.text).not.toContain("subscription-");

    expect((await controller.handle({ command: "justice-s4-on", sessionID: "B", directory: DIRECTORY_KEY })).outcome).toBe("OK");
    const snapshotB = service.statusSnapshot("B", DIRECTORY_KEY);
    expect(snapshotB.state === "ON" ? snapshotB.configMeta : undefined).toMatchObject({ revision: rev2, profile: "standard" });
  });

  it("both files absent with verified parents defers to legacy (CONFIG_INVALID when legacy is unspecified)", async () => {
    await rm(join(repo, ".opencode"), { recursive: true });
    await rm(join(xdg, "opencode"), { recursive: true });
    const port = portFor();
    expect(await port.read("global")).toEqual({ kind: "absent", root: "MAIN" });
    expect(await port.read("project")).toEqual({ kind: "absent", root: "MAIN" });
    expect(reason(await loadActivationInput(deps(port)))).toBe("CONFIG_INVALID");
    expect(await readCurrentRevision(port)).toEqual({ state: "ABSENT", projectRoot: "MAIN" });
  });

  it("a dangling global opencode symlink is never absent: no legacy fallback (CONTEXT_UNAVAILABLE)", async () => {
    await rm(join(repo, ".opencode"), { recursive: true });
    await rm(join(xdg, "opencode"), { recursive: true });
    await symlink(join(base, "missing-target"), join(xdg, "opencode"));
    const port = portFor();
    expect(await port.read("global")).toEqual({ kind: "unavailable", reason: "READ_UNAVAILABLE", root: "MAIN" });
    expect(await port.read("project")).toEqual({ kind: "absent", root: "MAIN" });
    let legacyCalls = 0;
    const legacy = { kind: "valid" as const, build: async () => { legacyCalls++; throw new Error("legacy must not be built"); } };
    expect(reason(await loadActivationInput({ ...deps(port), legacy }))).toBe("CONTEXT_UNAVAILABLE");
    expect(legacyCalls).toBe(0);
    expect((await readCurrentRevision(port)).state).toBe("UNKNOWN");
  });

  it("rejects roots outside the verified boundary and symlink escapes (never absent)", async () => {
    const outside = join(base, "outside");
    await mkdir(join(outside, ".opencode"), { recursive: true });
    await writeFile(join(outside, ".opencode", "justice.jsonc"), PROJECT);
    const worktree = join(base, "worktree");
    await mkdir(worktree);
    await writeFile(join(worktree, ".git"), "gitdir: ../repo/.git/worktrees/wt\n");

    const cases: Array<[string, Record<string, unknown>]> = [
      ["session directory outside root", location({ directory: outside })],
      ["worktree without admin metadata", location({ directory: worktree }, { directory: worktree })],
      ["worktree root with .git file", location({ directory: worktree }, { directory: worktree, canonical: worktree })],
      ["unpublished root", { directory: repo, project: { id: "project" } }],
    ];
    for (const [name, loc] of cases) expect([name, reason(await loadActivationInput(deps(portFor(loc))))]).toEqual([name, "CONTEXT_UNAVAILABLE"]);

    await rm(join(repo, ".opencode"), { recursive: true });
    await symlink(join(outside, ".opencode"), join(repo, ".opencode"));
    expect(await portFor().read("project")).toEqual({ kind: "unavailable", reason: "READ_UNAVAILABLE", root: "MAIN" });
    expect(reason(await loadActivationInput(deps(portFor())))).toBe("CONTEXT_UNAVAILABLE");

    await rm(join(repo, ".opencode"));
    await mkdir(join(repo, ".opencode"));
    await symlink(join(outside, ".opencode", "justice.jsonc"), join(repo, ".opencode", "justice.jsonc"));
    expect(reason(await loadActivationInput(deps(portFor())))).toBe("CONTEXT_UNAVAILABLE");

    await rm(join(repo, ".opencode", "justice.jsonc"));
    await mkdir(join(repo, ".opencode", "justice.jsonc"));
    expect(reason(await loadActivationInput(deps(portFor())))).toBe("CONTEXT_UNAVAILABLE");
  });

  it("enforces the 256 KiB limit from file metadata", async () => {
    const file = join(xdg, "opencode", "justice.jsonc");
    await truncate(file, 256 * 1024 + 1);
    expect(await portFor().read("global")).toEqual({ kind: "unavailable", reason: "LIMIT_EXCEEDED", root: "MAIN" });
    expect(reason(await loadActivationInput(deps(portFor())))).toBe("CONFIG_INVALID");
  });
});
