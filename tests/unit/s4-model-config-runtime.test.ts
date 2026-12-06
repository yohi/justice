import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { S4MultiInput } from "../../src/core/s4-guidance";
import { formatS4MultiGuidance } from "../../src/core/s4-guidance";
import type { ConfigReason } from "../../src/core/s4-model-config/schema";
import type { ParseConcrete } from "../../src/core/s4-model-config/resolve-config";
import { layerRevision, loadConfig, type ConfigReadPort, type ReadResult } from "../../src/runtime/s4-model-config/loader";
import { createPublicParseConcrete, loadParseConcrete, parseConcreteRefBounded } from "../../src/runtime/s4-model-config/model-ref";
import {
  createNodeConfigReadPort,
  globalConfigDirectory,
  loadActivationInput,
  mapConfigReason,
  nativeSnapshotFromLists,
  readCurrentRevision,
  verifyProjectRoot,
  type ActivationDeps,
  type ConfigFsOps,
  type LegacySource,
} from "../../src/runtime/s4-model-config/service";
import { createS4Advisory } from "../../src/runtime/s4-advisory";
import { createS4CommandController, parseS4RpcResponse, renderS4Status, type S4RpcResponse } from "../../src/runtime/s4-rpc";
import { registerS4Plugin } from "../../src/runtime/s4-plugin";

// ---------------------------------------------------------------------------------------------
// Fixtures (test-only; values are illustrative, never product defaults)
// ---------------------------------------------------------------------------------------------

const DIRECTORY = "/fixture";
const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("layerRevision", () => {
  it("rejects an unavailable read result instead of hashing it as absent", () => {
    const unavailable: ReadResult = { kind: "unavailable", reason: "READ_UNAVAILABLE" };
    const revision = layerRevision as (scope: "global" | "project", result: ReadResult) => string;
    expect(() => revision("global", unavailable)).toThrow();
  });
});

const GLOBAL = `{
  // Global layer (JSONC): policy is Global-only.
  "schemaVersion": 1,
  "modelAliases": {
    "coding": { "models": ["provider-a/model-a", "provider-b/model-b"] },
    "fast": { "model": "provider-b/model-b" }
  },
  "agents": {
    "worker": { "model": "@coding", "categories": ["implementation", "architecture"] },
    "reviewer": { "model": "@fast", "categories": ["review"] }
  },
  "categories": {
    "implementation": { "model": "@coding", "agent": "worker" },
    "architecture": { "model": "provider-a/model-a", "variant": "high", "agent": "worker" },
    "review": { "model": "@fast", "agent": "reviewer" }
  },
  "requests": {
    "implementer": { "category": "implementation", "allowFallback": true },
    "architect": { "agent": "worker", "category": "architecture" },
    "reviewer": { "category": "review" }
  },
  "profiles": { "economy": { "modelAliases": { "coding": { "model": "@fast" } } } },
  "policy": {
    "models": {
      "provider-a/model-a": { "billingRef": "subscription-a", "availability": "AVAILABLE" },
      "provider-a/model-a#high": { "billingRef": "subscription-a", "availability": "AVAILABLE" },
      "provider-b/model-b": { "billingRef": "subscription-b", "availability": "AVAILABLE" },
    },
    "agents": {
      "worker": { "models": ["provider-a/model-a", "provider-a/model-a#high", "provider-b/model-b"], "categories": ["implementation", "architecture"] },
      "reviewer": { "models": ["provider-b/model-b"], "categories": ["review"] }
    }
  }
}`;
const PROJECT_ECONOMY = `{ "schemaVersion": 1, "activeProfile": "economy" }`;

type Layer = string | Uint8Array | "ABSENT" | Readonly<{ unavailable: ConfigReason }> | "THROW";
class MemPort implements ConfigReadPort {
  reads = 0;
  constructor(public global: Layer = "ABSENT", public project: Layer = "ABSENT") {}
  async read(scope: "global" | "project"): Promise<ReadResult> {
    this.reads++;
    const layer = scope === "global" ? this.global : this.project;
    if (layer === "THROW") throw new Error("boom at /home/secret/.config");
    if (layer === "ABSENT") return { kind: "absent" };
    if (typeof layer === "string") return { kind: "present", bytes: enc(layer) };
    if (layer instanceof Uint8Array) return { kind: "present", bytes: layer };
    return { kind: "unavailable", reason: layer.unavailable };
  }
}

type NativeModelFixture = { providerID: string; id: string; enabled: boolean; variants: Array<{ id: string }>; type?: string };
const nativeModels = (over: { b?: Partial<NativeModelFixture>; aVariants?: Array<{ id: string }> } = {}): NativeModelFixture[] => [
  { providerID: "provider-a", id: "model-a", enabled: true, variants: over.aVariants ?? [{ id: "high" }] },
  { providerID: "provider-b", id: "model-b", enabled: true, variants: [], ...over.b },
];
const nativeAgents = [
  { id: "worker", mode: "subagent", model: { providerID: "provider-a", id: "model-a" } },
  { id: "reviewer", mode: "subagent" },
  { id: "build", mode: "primary" },
];
const listed = <T>(data: T, directory = DIRECTORY): { location: { directory: string }; data: T } => ({ location: { directory }, data });

const parse: ParseConcrete = parseConcreteRefBounded;

const legacyInput: S4MultiInput = (() => {
  const a = { provider: "fixture", model: "model-a", billingRef: "secret-budget" };
  return {
    base: {
      registry: {
        categories: [{ id: "impl", profile: "pa", enabled: true }],
        profiles: [{ id: "pa", enabled: true, candidates: [a] }],
        bindings: [],
        workers: [{ category: "impl", nativeAgent: "coder" }],
      },
      nativeAgents: new Set(["coder"]),
      agents: [{ agent: "coder", profile: "pa", categories: ["impl"], allowed: [a] }],
      ownerAllowed: [a],
      allowedAgentCategoryBindings: [],
      allowedCategoryWorkerBindings: [{ categoryId: "impl", workerAgentId: "coder", profileId: "pa" }],
      catalog: [a],
      availability: [{ candidate: a, state: "AVAILABLE" }],
    },
    requests: [{ id: "impl", category: "impl" }],
    nativeModels: new Map([["coder", { provider: "fixture", model: "model-a" }]]),
  };
})();

function deps(port: ConfigReadPort, over: Partial<ActivationDeps> & { models?: unknown; agents?: unknown } = {}): ActivationDeps {
  return {
    configPort: port,
    legacy: over.legacy ?? { kind: "unspecified" },
    readNative: over.readNative ?? (async () => nativeSnapshotFromLists(listed(over.agents ?? nativeAgents), listed(over.models ?? nativeModels()), DIRECTORY)),
    parseConcrete: over.parseConcrete ?? parse,
  };
}

const okValue = (r: Awaited<ReturnType<typeof loadActivationInput>>): S4MultiInput => {
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}`);
  return r.value;
};
const failure = (r: Awaited<ReturnType<typeof loadActivationInput>>): string => (r.ok ? "OK" : r.reason);
const entries = (input: S4MultiInput): Record<string, string> => {
  const g = formatS4MultiGuidance(input);
  if (g.state !== "OK") throw new Error("guidance invalid");
  return Object.fromEntries(g.entries.map((e) => [e.id, e.state === "CANDIDATE_ONLY" ? `${e.candidate?.provider}/${e.candidate?.model}${e.candidate?.variant ? `#${e.candidate.variant}` : ""}` : `UNAVAILABLE:${e.reason}`]));
};
const revisionOf = async (port: ConfigReadPort): Promise<string> => {
  const r = await loadConfig(port, false);
  if (!r.ok || r.value.kind !== "modern") throw new Error("fixture not modern");
  return r.value.revision;
};

const ALL_REASONS: readonly ConfigReason[] = [
  "INVALID_UTF8", "JSONC_SYNTAX", "DUPLICATE_KEY", "RESERVED_KEY", "LIMIT_EXCEEDED", "INVALID_SCHEMA", "MIXED_FORMAT",
  "UNKNOWN_PROFILE", "UNKNOWN_ALIAS", "ALIAS_CYCLE", "INVALID_MODEL_REF", "DUPLICATE_CANDIDATE", "POLICY_REFERENCE_MISSING",
  "STRUCTURE_INVALID", "BASE_INVALID", "ROOT_UNVERIFIED", "READ_UNAVAILABLE",
];

// ---------------------------------------------------------------------------------------------
// §8.1 Activation conversion table
// ---------------------------------------------------------------------------------------------

describe("§8.1 activation conversion", () => {
  it("maps every ConfigReason: CONFIG_WIDE_INVALID -> CONFIG_INVALID, ROOT/READ -> CONTEXT_UNAVAILABLE", () => {
    for (const reason of ALL_REASONS) {
      expect(mapConfigReason(reason)).toBe(reason === "ROOT_UNVERIFIED" || reason === "READ_UNAVAILABLE" ? "CONTEXT_UNAVAILABLE" : "CONFIG_INVALID");
    }
  });

  it.each(ALL_REASONS.map((r) => [r] as const))("a port reporting %s never activates and never falls back to legacy", async (reason) => {
    let legacyCalls = 0;
    const legacy: LegacySource = { kind: "valid", build: async () => { legacyCalls++; return legacyInput; } };
    const r = await loadActivationInput(deps(new MemPort({ unavailable: reason }, "ABSENT"), { legacy }));
    expect(failure(r)).toBe(mapConfigReason(reason));
    expect(legacyCalls).toBe(0);
  });

  it("CONFIG_WIDE_INVALID fixtures from real text map to CONFIG_INVALID", async () => {
    const cases: Array<[string, MemPort]> = [
      ["syntax", new MemPort("{ \"schemaVersion\": 1,, }")],
      ["invalid utf8", new MemPort(new Uint8Array([0xff, 0xfe]))],
      ["duplicate key", new MemPort(`{ "schemaVersion": 1, "schemaVersion": 1 }`)],
      ["unknown profile", new MemPort(GLOBAL, `{ "schemaVersion": 1, "activeProfile": "nope" }`)],
      ["project policy", new MemPort(GLOBAL, `{ "schemaVersion": 1, "policy": {} }`)],
      ["over limit", new MemPort(" ".repeat(256 * 1024 + 1))],
    ];
    for (const [name, port] of cases) expect([name, failure(await loadActivationInput(deps(port)))]).toEqual([name, "CONFIG_INVALID"]);
  });

  it("extreme nesting is LIMIT_EXCEEDED (CONFIG_INVALID), not a stack overflow", async () => {
    const deep = "[".repeat(200_000);
    expect(failure(await loadActivationInput(deps(new MemPort(deep))))).toBe("CONFIG_INVALID");
  });

  it("MIXED_FORMAT (new file + legacy options.s4) is CONFIG_INVALID, not legacy", async () => {
    const legacy: LegacySource = { kind: "valid", build: async () => legacyInput };
    expect(failure(await loadActivationInput(deps(new MemPort("ABSENT", PROJECT_ECONOMY), { legacy })))).toBe("CONFIG_INVALID");
  });

  it("BASE_INVALID (declared Agent missing from the Native list) is CONFIG_INVALID", async () => {
    const agents = nativeAgents.filter((a) => a.id !== "reviewer");
    expect(failure(await loadActivationInput(deps(new MemPort(GLOBAL), { agents })))).toBe("CONFIG_INVALID");
  });

  it("an exception from the port is CONTEXT_UNAVAILABLE", async () => {
    expect(failure(await loadActivationInput(deps(new MemPort("THROW"))))).toBe("CONTEXT_UNAVAILABLE");
  });

  it("Native list exception -> NATIVE_READ_FAILED; list Location mismatch -> ACTIVATION_FAILED", async () => {
    const throwing = deps(new MemPort(GLOBAL), { readNative: async () => { throw new Error("boom /home/x"); } });
    expect(failure(await loadActivationInput(throwing))).toBe("NATIVE_READ_FAILED");
    const mismatch = deps(new MemPort(GLOBAL), {
      readNative: async () => nativeSnapshotFromLists(listed(nativeAgents), listed(nativeModels(), "/elsewhere"), DIRECTORY),
    });
    expect(failure(await loadActivationInput(mismatch))).toBe("ACTIVATION_FAILED");
    expect(nativeSnapshotFromLists(listed(nativeAgents, "/elsewhere"), listed(nativeModels()), DIRECTORY)).toBeUndefined();
  });

  it("legacy: unspecified/invalid -> CONFIG_INVALID, builder undefined -> ACTIVATION_FAILED, builder throw -> NATIVE_READ_FAILED", async () => {
    const port = new MemPort();
    expect(failure(await loadActivationInput(deps(port, { legacy: { kind: "unspecified" } })))).toBe("CONFIG_INVALID");
    expect(failure(await loadActivationInput(deps(port, { legacy: { kind: "invalid" } })))).toBe("CONFIG_INVALID");
    expect(failure(await loadActivationInput(deps(port, { legacy: { kind: "valid", build: async () => undefined } })))).toBe("ACTIVATION_FAILED");
    expect(failure(await loadActivationInput(deps(port, { legacy: { kind: "valid", build: async () => { throw new Error("x"); } } })))).toBe("NATIVE_READ_FAILED");
  });

  it("legacy-only returns the legacy input unchanged with no configMeta and no Native re-read by the service", async () => {
    let nativeReads = 0;
    const r = await loadActivationInput(deps(new MemPort(), {
      legacy: { kind: "valid", build: async () => legacyInput },
      readNative: async () => { nativeReads++; return undefined; },
    }));
    expect(okValue(r)).toBe(legacyInput);
    expect(okValue(r).configMeta).toBeUndefined();
    expect(nativeReads).toBe(0);
  });

  it("modern success carries Core-owned configMeta (profile, two-layer revision, source) and uses IGNORE", async () => {
    const port = new MemPort(GLOBAL, PROJECT_ECONOMY);
    const value = okValue(await loadActivationInput(deps(port)));
    expect(value.configMeta?.profile).toBe("economy");
    expect(value.configMeta?.revision).toBe(await revisionOf(port));
    expect(value.configMeta?.revision).toMatch(/^[0-9a-f]{64}$/u);
    expect(value.configMeta?.source.profileLayer).toBe("global");
    expect(value.configMeta?.source.aliases.get("coding")?.layer).toBe("profile");
    expect(value.base.categoryAgentProfile).toBe("IGNORE");
    expect(entries(value)).toEqual({
      architect: "provider-a/model-a#high",
      implementer: "provider-b/model-b",
      reviewer: "provider-b/model-b",
    });
  });
});

describe("Native Catalog read (public Model.Info rules)", () => {
  const run = async (over: Parameters<typeof nativeModels>[0]): Promise<Record<string, string>> =>
    entries(okValue(await loadActivationInput(deps(new MemPort(GLOBAL), { models: nativeModels(over) }))));

  it("type unspecified is chat and enters the effective Catalog", async () => {
    expect((await run({})).reviewer).toBe("provider-b/model-b");
    expect((await run({ b: { type: "chat" } })).reviewer).toBe("provider-b/model-b");
  });

  it("explicit non-chat, disabled and missing Variant never yield a positive result", async () => {
    expect((await run({ b: { type: "embedding" } })).reviewer).toBe("UNAVAILABLE:UNAPPROVED");
    expect((await run({ b: { enabled: false } })).reviewer).toBe("UNAVAILABLE:UNAPPROVED");
    expect((await run({ aVariants: [] })).architect).toBe("UNAVAILABLE:UNAPPROVED");
  });

  it("builds Native agents from subagent/all modes and configured models", () => {
    const snap = nativeSnapshotFromLists(listed(nativeAgents), listed(nativeModels()), DIRECTORY);
    expect(snap && [...snap.nativeAgents].sort()).toEqual(["reviewer", "worker"]);
    expect(snap?.nativeModels.get("worker")).toEqual({ provider: "provider-a", model: "model-a" });
    expect(snap?.catalog).toContainEqual({ provider: "provider-a", model: "model-a", variant: "high", enabled: true });
  });
});

// ---------------------------------------------------------------------------------------------
// Location / root rules
// ---------------------------------------------------------------------------------------------

type Node = "dir" | "file" | "symlink" | Readonly<{ file: number }>;
/** Injected filesystem: paths map to node kinds; realpath resolves through `links`. */
function memFs(nodes: Record<string, Node>, links: Record<string, string> = {}, reads: string[] = []): ConfigFsOps {
  const enoent = (): Error => Object.assign(new Error("ENOENT: /secret/path"), { code: "ENOENT" });
  return {
    realpath: async (p) => {
      const target = links[p] ?? p;
      if (!(target in nodes)) throw enoent();
      return target;
    },
    lstat: async (p) => {
      const n = nodes[p];
      if (n === undefined) throw enoent();
      return {
        isDirectory: () => n === "dir",
        isFile: () => typeof n === "object" || n === "file",
        isSymbolicLink: () => n === "symlink",
        size: typeof n === "object" ? n.file : 10,
      };
    },
    readFile: async (root, rel) => {
      reads.push(`${root}/${rel}`);
      return enc(`{ "schemaVersion": 1 }`);
    },
  };
}
const verifiedNodes: Record<string, Node> = { "/repo": "dir", "/repo/.git": "dir", "/repo/sub": "dir", "/cfg": "dir", "/cfg/opencode": "dir" };
const location = (over: Record<string, unknown> = {}, project: Record<string, unknown> = {}): Record<string, unknown> => ({
  directory: "/repo",
  project: { id: "project", directory: "/repo", canonical: "/repo", ...project },
  ...over,
});

describe("Location / project root verification", () => {
  it("accepts a published, canonical, main-worktree project root containing the session directory", async () => {
    expect(await verifyProjectRoot(location(), memFs(verifiedNodes))).toEqual({ ok: true, root: "/repo" });
    expect(await verifyProjectRoot(location({ directory: "/repo/sub" }), memFs(verifiedNodes))).toEqual({ ok: true, root: "/repo" });
  });

  it("rejects_unverified_project_root", async () => {
    const fs = memFs({ ...verifiedNodes, "/wt": "dir", "/wt/.git": "file", "/other": "dir", "/repo2": "dir" }, { "/alias": "/repo" });
    const cases: Array<[string, Record<string, unknown>]> = [
      ["separate worktree (directory != canonical)", location({ directory: "/wt" }, { directory: "/wt" })],
      ["worktree .git file", location({ directory: "/wt" }, { directory: "/wt", canonical: "/wt" })],
      ["workspace", location({ workspaceID: "ws_1" })],
      ["directory mismatch", location({ directory: "/other" })],
      ["sibling prefix is not containment", location({ directory: "/repo2" })],
      ["root unpublished", { directory: "/repo", project: { id: "project" } }],
      ["global project", location({}, { id: "global" })],
      ["relative root", location({}, { directory: "repo", canonical: "repo" })],
      ["non-normalized root", location({}, { directory: "/repo/", canonical: "/repo/" })],
      ["missing root", location({}, { directory: "/missing", canonical: "/missing" })],
      ["filesystem root", location({ directory: "/" }, { directory: "/", canonical: "/" })],
      ["no .git directory", location({ directory: "/other" }, { directory: "/other", canonical: "/other" })],
    ];
    for (const [name, loc] of cases) expect([name, (await verifyProjectRoot(loc, fs)).ok]).toEqual([name, false]);
  });

  it("an unverified root stops the port with ROOT_UNVERIFIED before any file is read (never absent)", async () => {
    const reads: string[] = [];
    const port = createNodeConfigReadPort({ location: location({ directory: "/other" }), env: { home: "/home/u", xdgConfigHome: "/cfg" }, ops: memFs(verifiedNodes, {}, reads) });
    expect(await port.read("global")).toEqual({ kind: "unavailable", reason: "ROOT_UNVERIFIED" });
    expect(await port.read("project")).toEqual({ kind: "unavailable", reason: "ROOT_UNVERIFIED" });
    expect(reads).toEqual([]);
    expect(failure(await loadActivationInput(deps(port, { legacy: { kind: "valid", build: async () => legacyInput } })))).toBe("CONTEXT_UNAVAILABLE");
  });

  it("global path follows the fixed upstream XDG rule; unknown base is ROOT_UNVERIFIED", () => {
    expect(globalConfigDirectory({ home: "/home/u", xdgConfigHome: "/cfg" })).toBe("/cfg/opencode");
    expect(globalConfigDirectory({ home: "/home/u", xdgConfigHome: "" })).toBe("/home/u/.config/opencode");
    expect(globalConfigDirectory({ home: "/home/u" })).toBe("/home/u/.config/opencode");
    expect(globalConfigDirectory({ home: "/home/u", xdgConfigHome: "relative" })).toBeUndefined();
    expect(globalConfigDirectory({ home: "" })).toBeUndefined();
    expect(globalConfigDirectory({})).toBeUndefined();
  });

  it("reads only the fixed Global/Project paths; ENOENT with a verified parent is absent", async () => {
    const reads: string[] = [];
    const nodes: Record<string, Node> = { ...verifiedNodes, "/cfg/opencode/justice.jsonc": "file", "/repo/.opencode": "dir", "/repo/.opencode/justice.jsonc": "file" };
    const port = createNodeConfigReadPort({ location: location(), env: { home: "/home/u", xdgConfigHome: "/cfg" }, ops: memFs(nodes, {}, reads) });
    expect((await port.read("global")).kind).toBe("present");
    expect((await port.read("project")).kind).toBe("present");
    expect(reads).toEqual(["/cfg/opencode/justice.jsonc", "/repo/.opencode/justice.jsonc"]);
    const absent = createNodeConfigReadPort({ location: location(), env: { home: "/home/u", xdgConfigHome: "/cfg" }, ops: memFs(verifiedNodes) });
    expect(await absent.read("global")).toEqual({ kind: "absent" });
    expect(await absent.read("project")).toEqual({ kind: "absent" });
    const noConfigDir = createNodeConfigReadPort({ location: location(), env: { home: "/home/u", xdgConfigHome: "/cfg" }, ops: memFs({ "/repo": "dir", "/repo/.git": "dir", "/cfg": "dir" }) });
    expect(await noConfigDir.read("global")).toEqual({ kind: "absent" });
  });

  it("enforces 256 KiB before reading; symlink/non-regular/access errors are unavailable, never absent", async () => {
    const reads: string[] = [];
    const big = createNodeConfigReadPort({
      location: location(), env: { home: "/home/u", xdgConfigHome: "/cfg" },
      ops: memFs({ ...verifiedNodes, "/cfg/opencode/justice.jsonc": { file: 256 * 1024 + 1 } }, {}, reads),
    });
    expect(await big.read("global")).toEqual({ kind: "unavailable", reason: "LIMIT_EXCEEDED" });
    expect(reads).toEqual([]);
    const linked = createNodeConfigReadPort({ location: location(), env: { home: "/home/u", xdgConfigHome: "/cfg" }, ops: memFs({ ...verifiedNodes, "/repo/.opencode": "symlink" }, {}, reads) });
    expect(await linked.read("project")).toEqual({ kind: "unavailable", reason: "READ_UNAVAILABLE" });
    const dirAsFile = createNodeConfigReadPort({ location: location(), env: { home: "/home/u", xdgConfigHome: "/cfg" }, ops: memFs({ ...verifiedNodes, "/cfg/opencode/justice.jsonc": "dir" }, {}, reads) });
    expect(await dirAsFile.read("global")).toEqual({ kind: "unavailable", reason: "READ_UNAVAILABLE" });
    const denied: ConfigFsOps = { ...memFs(verifiedNodes), lstat: async (p) => { if (p === "/cfg/opencode") throw Object.assign(new Error("EACCES"), { code: "EACCES" }); return memFs(verifiedNodes).lstat(p); } };
    const deniedPort = createNodeConfigReadPort({ location: location(), env: { home: "/home/u", xdgConfigHome: "/cfg" }, ops: denied });
    expect(await deniedPort.read("global")).toEqual({ kind: "unavailable", reason: "READ_UNAVAILABLE" });
    expect(reads).toEqual([]);
  });

  describe("Global opencode directory: absent only when the entry itself is verified missing", () => {
    const env = { home: "/home/u", xdgConfigHome: "/cfg" };
    const errno = (code: string): Error => Object.assign(new Error(code), { code });
    const globalPort = (ops: ConfigFsOps) => createNodeConfigReadPort({ location: location(), env, ops });
    const UNAVAILABLE = { kind: "unavailable", reason: "READ_UNAVAILABLE" };
    const dangling = (): ConfigFsOps => memFs({ ...verifiedNodes, "/cfg/opencode": "symlink" }, { "/cfg/opencode": "/nowhere" });
    const parentOnly = { "/repo": "dir", "/repo/.git": "dir", "/cfg": "dir" } as Record<string, Node>;

    it("missing directory under a verified parent is absent", async () => {
      expect(await globalPort(memFs(parentOnly)).read("global")).toEqual({ kind: "absent" });
    });

    it("dangling symlink (realpath ENOENT, lstat succeeds) is READ_UNAVAILABLE", async () => {
      expect(await globalPort(dangling()).read("global")).toEqual(UNAVAILABLE);
    });

    it("lstat/realpath contradiction (realpath ENOENT, lstat sees a directory) is READ_UNAVAILABLE", async () => {
      const ops: ConfigFsOps = { ...memFs({ ...parentOnly, "/cfg/opencode": "dir" }), realpath: async (p) => { if (p === "/cfg/opencode") throw errno("ENOENT"); return p; } };
      expect(await globalPort(ops).read("global")).toEqual(UNAVAILABLE);
    });

    it("ELOOP, EACCES, and a non-directory are READ_UNAVAILABLE", async () => {
      for (const code of ["ELOOP", "EACCES"]) {
        const ops: ConfigFsOps = { ...memFs(parentOnly), realpath: async (p) => { if (p === "/cfg/opencode") throw errno(code); return p; } };
        expect([code, await globalPort(ops).read("global")]).toEqual([code, UNAVAILABLE]);
      }
      expect(await globalPort(memFs({ ...parentOnly, "/cfg/opencode": "file" })).read("global")).toEqual(UNAVAILABLE);
    });

    it("a healthy symlink resolving to a directory is still readable", async () => {
      const ops = memFs({ ...parentOnly, "/real": "dir", "/real/justice.jsonc": "file" }, { "/cfg/opencode": "/real" });
      expect((await globalPort(ops).read("global")).kind).toBe("present");
    });

    it("dangling global + absent project never falls back to legacy (CONTEXT_UNAVAILABLE)", async () => {
      const build = vi.fn(async () => legacyInput);
      const port = globalPort(dangling());
      expect(await port.read("project")).toEqual({ kind: "absent" });
      expect(failure(await loadActivationInput(deps(port, { legacy: { kind: "valid", build } })))).toBe("CONTEXT_UNAVAILABLE");
      expect(build).not.toHaveBeenCalled();
    });

    it("dangling global + absent project: current revision is UNKNOWN, not absent", async () => {
      const revision = await readCurrentRevision(globalPort(dangling()));
      expect(revision.state).toBe("UNKNOWN");
    });
  });
});

describe("Public Model.Ref.parse loading", () => {
  it("falls back to the bounded adapter when the Host package cannot be loaded", async () => {
    const parser = await loadParseConcrete(async () => { throw new Error("Cannot find package '@opencode/plugin'"); });
    expect(parser).toBe(parseConcreteRefBounded);
    const malformed = await loadParseConcrete(async () => ({ Model: {} }));
    expect(malformed).toBe(parseConcreteRefBounded);
  });

  it("uses the public parser when it is available", async () => {
    const calls: string[] = [];
    const Model = { Ref: { parse: (ref: string) => { calls.push(ref); return { providerID: "p", id: "org/m", variant: "high" }; } } };
    const parser = await loadParseConcrete(async () => ({ Model }));
    expect(parser("p/org/m#high")).toEqual({ ok: true, value: { provider: "p", model: "org/m", variant: "high" } });
    expect(calls).toEqual(["p/org/m#high"]);
    expect(createPublicParseConcrete(Model)("x").ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// Session snapshot, STATUS and generation races (controller + service + advisory)
// ---------------------------------------------------------------------------------------------

type Deferred<T> = { promise: Promise<T>; resolve(value: T): void };
function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}
const flush = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });
const validSession = (sessionID: string): unknown => ({ id: sessionID, projectID: "project", location: { directory: DIRECTORY } });

function expectSafe(text: string): void {
  for (const secret of ["subscription-a", "subscription-b", "secret-budget", "billingRef", "/home", "/secret", "/repo", "/cfg", "boom", "Error"]) {
    expect(text).not.toContain(secret);
  }
}

function controllerHarness(port: MemPort, options: { gate?: () => Promise<void> } = {}) {
  const service = createS4Advisory();
  const controller = createS4CommandController({
    service,
    directory: DIRECTORY,
    projectID: "project",
    version: "6.3.0",
    getSession: async (id: string) => validSession(id),
    loadInput: async () => {
      const result = loadActivationInput(deps(port));
      await options.gate?.();
      return result;
    },
    currentConfigRevision: () => readCurrentRevision(port),
  });
  const send = (command: "justice-s4-on" | "justice-s4-off" | "justice-s4-status", sessionID: string): Promise<S4RpcResponse> =>
    controller.handle({ command, sessionID, directory: DIRECTORY });
  return { service, controller, send };
}

describe("Session snapshot per ON", () => {
  it("ON(A, rev1) -> config change rev2 -> ON(B): A keeps rev1, B and explicit re-ON get rev2", async () => {
    const port = new MemPort(GLOBAL);
    const rev1 = await revisionOf(port);
    const h = controllerHarness(port);
    expect((await h.send("justice-s4-on", "sessionA")).outcome).toBe("OK");
    port.project = PROJECT_ECONOMY;
    const rev2 = await revisionOf(port);
    expect(rev2).not.toBe(rev1);
    expect((await h.send("justice-s4-on", "sessionB")).outcome).toBe("OK");

    const snapshotA = h.service.statusSnapshot("sessionA", DIRECTORY);
    const snapshotB = h.service.statusSnapshot("sessionB", DIRECTORY);
    if (snapshotA.state !== "ON" || snapshotB.state !== "ON") throw new Error("expected ON");
    expect(snapshotA.configMeta?.revision).toBe(rev1);
    expect(snapshotB.configMeta?.revision).toBe(rev2);
    expect(snapshotA.configMeta?.profile).toBe("standard");
    expect(snapshotB.configMeta?.profile).toBe("economy");
    // Guidance from A's snapshot is not recomputed after the file change.
    expect(await h.controller.contextGuidance("sessionA")).toContain("Recommended Model: provider-a/model-a\n");
    expect(await h.controller.contextGuidance("sessionB")).not.toContain("Recommended Model: provider-a/model-a\n");

    const statusA = await h.send("justice-s4-status", "sessionA");
    expect(statusA.outcome).toBe("OK");
    expect(statusA.text).toContain(`Active Snapshot Revision: ${rev1}`);
    expect(statusA.text).toContain(`Current File Revision: ${rev2}`);
    expect(statusA.text).toContain("Revision State: CHANGED_REQUIRES_REON");
    expect(statusA.text).toContain("Profile: standard");
    const statusB = await h.send("justice-s4-status", "sessionB");
    expect(statusB.text).toContain(`Active Snapshot Revision: ${rev2}`);
    expect(statusB.text).toContain("Revision State: CURRENT");
    expect(statusB.text).toContain("Profile: economy");
    // Existing lines and order are preserved; configured and recommended stay distinct.
    expect(statusA.text.indexOf("state=ON")).toBeLessThan(statusA.text.indexOf("requests=3 candidates=3"));
    expect(statusA.text).toContain("Configured Model: provider-a/model-a");
    expect(statusA.text).toContain("Recommended Model:");
    expectSafe(statusA.text);
    expectSafe(statusB.text);
    expect(parseS4RpcResponse(statusA)).toEqual(statusA);

    // Explicit re-ON of A picks up rev2.
    expect((await h.send("justice-s4-on", "sessionA")).outcome).toBe("OK");
    const reOn = h.service.statusSnapshot("sessionA", DIRECTORY);
    expect(reOn.state === "ON" ? reOn.configMeta?.revision : undefined).toBe(rev2);
  });

  it("an unreadable current revision is shown as UNKNOWN and the active snapshot is not recomputed", async () => {
    const port = new MemPort(GLOBAL);
    const rev1 = await revisionOf(port);
    const h = controllerHarness(port);
    await h.send("justice-s4-on", "sessionA");
    port.global = { unavailable: "READ_UNAVAILABLE" };
    const status = await h.send("justice-s4-status", "sessionA");
    expect(status.outcome).toBe("OK");
    expect(status.text).toContain(`Active Snapshot Revision: ${rev1}`);
    expect(status.text).toContain("Current File Revision: UNKNOWN");
    expect(status.text).toContain("Revision State: UNKNOWN");
    expect(await h.controller.contextGuidance("sessionA")).toContain("Request: implementer");
    // A current file that is now invalid still has an observable revision (observation, not application).
    port.global = "{ broken";
    const broken = await h.send("justice-s4-status", "sessionA");
    expect(broken.text).toMatch(/Current File Revision: [0-9a-f]{64}/u);
    expect(broken.text).toContain("Revision State: CHANGED_REQUIRES_REON");
    port.global = "ABSENT";
    expect((await h.send("justice-s4-status", "sessionA")).text).toContain("Current File Revision: ABSENT");
  });

  it("late_on_cannot_publish_after_off", async () => {
    const port = new MemPort(GLOBAL);
    const gate = deferred<void>();
    const h = controllerHarness(port, { gate: () => gate.promise });
    const on = h.send("justice-s4-on", "sessionA");
    await flush();
    expect((await h.send("justice-s4-off", "sessionA")).outcome).toBe("OK");
    gate.resolve();
    const late = await on;
    expect(late.outcome).toBe("REJECTED");
    expect(late.text).toContain("SUPERSEDED");
    expect(await h.controller.contextGuidance("sessionA")).toBeUndefined();
    expect(h.service.statusSnapshot("sessionA", DIRECTORY).state).toBe("OFF");
  });

  it("a late ON failure or success never changes the newer snapshot; dispose blocks publication", async () => {
    const port = new MemPort(GLOBAL);
    let calls = 0;
    const first = deferred<void>();
    const service = createS4Advisory();
    const results = [
      async () => { await first.promise; return { ok: false as const, reason: "CONFIG_INVALID" as const }; },
      async () => loadActivationInput(deps(port)),
    ];
    const controller = createS4CommandController({
      service, directory: DIRECTORY, projectID: "project", version: "6.3.0",
      getSession: async (id: string) => validSession(id),
      loadInput: () => (results[calls++] as () => ReturnType<typeof loadActivationInput>)(),
    });
    const send = (command: "justice-s4-on" | "justice-s4-off" | "justice-s4-status"): Promise<S4RpcResponse> =>
      controller.handle({ command, sessionID: "sessionA", directory: DIRECTORY });
    const stale = send("justice-s4-on");
    await flush();
    expect((await send("justice-s4-on")).outcome).toBe("OK");
    first.resolve();
    const late = await stale;
    expect(late.outcome).toBe("REJECTED");
    expect(service.statusSnapshot("sessionA", DIRECTORY).state).toBe("ON");
    expect(await controller.contextGuidance("sessionA")).toContain("Request: implementer");
    controller.dispose();
    expect(await controller.contextGuidance("sessionA")).toBeUndefined();
  });

  it("a current ON failure confirms OFF and does not resurrect the older epoch", async () => {
    const port = new MemPort(GLOBAL);
    const h = controllerHarness(port);
    expect((await h.send("justice-s4-on", "sessionA")).outcome).toBe("OK");
    port.project = `{ "schemaVersion": 1, "activeProfile": "missing" }`;
    const failed = await h.send("justice-s4-on", "sessionA");
    expect(failed.outcome).toBe("UNAVAILABLE");
    expect(failed.text).toBe("Justice S4 Advisory: UNAVAILABLE reason=CONFIG_INVALID state=OFF (advisory only, not authorization)");
    expect(h.service.statusSnapshot("sessionA", DIRECTORY).state).toBe("OFF");
    expect(await h.controller.contextGuidance("sessionA")).toBeUndefined();
    port.project = { unavailable: "ROOT_UNVERIFIED" };
    expect((await h.send("justice-s4-on", "sessionA")).text).toContain("reason=CONTEXT_UNAVAILABLE state=OFF");
    // A corrected file is read by the next ON of the same Host (never permanently closed).
    port.project = "ABSENT";
    expect((await h.send("justice-s4-on", "sessionA")).outcome).toBe("OK");
  });

  it("onMulti=false and an invalid snapshot keep their existing reasons", async () => {
    const port = new MemPort(GLOBAL);
    const service = createS4Advisory();
    const make = (over: Partial<typeof service>) => createS4CommandController({
      service: Object.freeze({ ...service, ...over }), directory: DIRECTORY, projectID: "project", version: "6.3.0",
      getSession: async (id: string) => validSession(id),
      loadInput: () => loadActivationInput(deps(port)),
    });
    const rejecting = make({ onMulti: () => false });
    expect((await rejecting.handle({ command: "justice-s4-on", sessionID: "s", directory: DIRECTORY })).text).toContain("reason=ACTIVATION_FAILED state=OFF");
    const invalid = make({ statusSnapshot: () => ({ state: "UNAVAILABLE", advisoryOnly: true, reason: "SNAPSHOT_INVALID" }) });
    expect((await invalid.handle({ command: "justice-s4-on", sessionID: "s", directory: DIRECTORY })).text).toContain("reason=SNAPSHOT_INVALID state=OFF");
  });

  it("re-validates the session after the awaited load (final Session check)", async () => {
    const port = new MemPort(GLOBAL);
    const service = createS4Advisory();
    let sessionCalls = 0;
    const controller = createS4CommandController({
      service, directory: DIRECTORY, projectID: "project", version: "6.3.0",
      getSession: async (id: string) => (++sessionCalls === 1 ? validSession(id) : { id, projectID: "project", location: { directory: "/moved" } }),
      loadInput: () => loadActivationInput(deps(port)),
    });
    const r = await controller.handle({ command: "justice-s4-on", sessionID: "s", directory: DIRECTORY });
    expect(r.text).toContain("reason=ACTIVATION_FAILED state=OFF");
    expect(service.statusSnapshot("s", DIRECTORY).state).toBe("OFF");
  });
});

describe("STATUS rendering", () => {
  const NOTICE =
    "Advisory only; not authorization. Native execution NOT_VERIFIED. Configured and recommended models " +
    "reflect the settings snapshot recorded at the most recent activation and are never re-read by this " +
    "command. The shown state is the committed state at the time of this response (UNKNOWN means it " +
    "cannot be confirmed); later state is not guaranteed.";

  it("legacy STATUS (no configMeta) is byte-identical and never reads the current revision", async () => {
    let revisionReads = 0;
    const service = createS4Advisory();
    const controller = createS4CommandController({
      service, directory: DIRECTORY, projectID: "project", version: "6.1.0",
      getSession: async (id: string) => validSession(id),
      loadInput: async () => ({ ok: true, value: legacyInput }),
      currentConfigRevision: async () => { revisionReads++; return { state: "ABSENT" }; },
    });
    await controller.handle({ command: "justice-s4-on", sessionID: "parent", directory: DIRECTORY });
    const status = await controller.handle({ command: "justice-s4-status", sessionID: "parent", directory: DIRECTORY });
    expect(status).toEqual({
      outcome: "OK",
      text: [
        "Justice S4 Advisory STATUS (version 6.1.0)",
        "state=ON",
        NOTICE,
        "requests=1 candidates=1 unavailable=0 guidanceOmitted=0",
        "Request: impl",
        "  Native Agent: coder",
        "  State: CANDIDATE_ONLY",
        "  Configured Model: fixture/model-a",
        "  Recommended Model: fixture/model-a",
        "  Binding: MATCHING",
      ].join("\n"),
    });
    expect(Object.keys(status).sort()).toEqual(["outcome", "text"]);
    expect(revisionReads).toBe(0);
    const snapshot = service.statusSnapshot("parent", DIRECTORY);
    expect(snapshot.state === "ON" && "configMeta" in snapshot).toBe(false);
  });

  it("degrades unsafe metadata to UNKNOWN and shows only bounded projections", async () => {
    const service = createS4Advisory();
    const value = okValue(await loadActivationInput(deps(new MemPort(GLOBAL))));
    expect(service.onMulti("s", DIRECTORY, value)).toBe(true);
    const snapshot = service.statusSnapshot("s", DIRECTORY);
    if (snapshot.state !== "ON" || snapshot.configMeta === undefined) throw new Error("expected modern ON");
    const tainted = { ...snapshot, configMeta: { ...snapshot.configMeta, profile: "bad id\n/home/x", revision: "/home/secret" } };
    const rendered = renderS4Status(tainted, "6.3.0", { state: "PRESENT", revision: "not-a-digest" });
    expect(rendered.ok).toBe(true);
    expect(rendered.text).toContain("Profile: UNKNOWN");
    expect(rendered.text).toContain("Active Snapshot Revision: UNKNOWN");
    expect(rendered.text).toContain("Current File Revision: UNKNOWN");
    expect(rendered.text).toContain("Revision State: UNKNOWN");
    expectSafe(rendered.text);
    expect(rendered.text).toMatch(/Definition Sources: global=\d+ project=\d+ profile=\d+/u);
  });

  it("the stored snapshot metadata is an isolated immutable copy", async () => {
    const service = createS4Advisory();
    const value = okValue(await loadActivationInput(deps(new MemPort(GLOBAL))));
    service.onMulti("s", DIRECTORY, value);
    const first = service.statusSnapshot("s", DIRECTORY);
    if (first.state !== "ON" || first.configMeta === undefined) throw new Error("expected modern ON");
    expect(Object.isFrozen(first.configMeta)).toBe(true);
    (first.configMeta.source.aliases as Map<string, unknown>).clear?.call(first.configMeta.source.aliases);
    const second = service.statusSnapshot("s", DIRECTORY);
    expect(second.state === "ON" ? second.configMeta?.source.aliases.size : 0).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Plugin wiring (injected config port; Native lists are mocks, not Host observation)
// ---------------------------------------------------------------------------------------------

type Handler = (input: unknown) => Promise<S4RpcResponse>;
async function plugin(options: {
  s4?: unknown;
  port: ConfigReadPort;
  models?: unknown;
  location?: { directory?: string; project?: { id?: string }; workspaceID?: string };
}) {
  let execute: Handler | undefined;
  let managerExecute: ((input: unknown) => Promise<unknown>) | undefined;
  let hook: ((event: { sessionID: string; system: Array<{ type: string; text: string }> }) => Promise<void>) | undefined;
  const handle = { dispose: async (): Promise<void> => undefined };
  const context = {
    location: options.location ?? { directory: DIRECTORY, project: { id: "project" } },
    options: options.s4 === undefined ? {} : { s4: options.s4 },
    rpc: {
      register: async (definition: unknown, handlers: { execute: (input: unknown) => Promise<unknown> }) => {
        if ((definition as { id?: unknown }).id === "justice-model-config") managerExecute = handlers.execute;
        else execute = handlers.execute as Handler;
        return handle;
      },
    },
    session: {
      get: async ({ sessionID }: { sessionID: string }) => validSession(sessionID),
      hook: async (_name: string, cb: typeof hook) => { hook = cb; return handle; },
    },
    agent: { list: async () => listed(nativeAgents) },
    model: { list: async () => listed(options.models ?? nativeModels()) },
  };
  const registration = await registerS4Plugin(context as never, { version: "6.3.0", configReadPort: options.port });
  return {
    registration,
    send: (command: string, sessionID = "parent"): Promise<S4RpcResponse> => (execute as Handler)({ command, sessionID, directory: DIRECTORY }),
    managerSend: (input: unknown): Promise<unknown> => {
      if (managerExecute === undefined) throw new Error("Model Manager RPC was not registered");
      return managerExecute(input);
    },
    guidance: async (sessionID = "parent"): Promise<string> => {
      const event = { sessionID, system: [] as Array<{ type: string; text: string }> };
      await hook?.(event);
      return event.system.map((p) => p.text).join("\n");
    },
  };
}

describe("registerS4Plugin with model configuration", () => {
  it("activates the new format per ON with a revision line and no secrets in guidance", async () => {
    const port = new MemPort(GLOBAL);
    const p = await plugin({ port });
    const on = await p.send("justice-s4-on");
    expect(on.outcome).toBe("OK");
    expect(on.text).toContain("Profile: standard");
    const guidance = await p.guidance();
    expect(guidance).toContain("Request: implementer");
    expectSafe(guidance);
    expectSafe(on.text);
    expect((await p.send("justice-s4-off")).outcome).toBe("OK");
    expect(await p.guidance()).toBe("");
  });

  it("no new files and no legacy: ON is CONFIG_INVALID (OFF), a file added later is read by the next ON", async () => {
    const port = new MemPort();
    const p = await plugin({ port });
    expect(port.reads).toBe(0); // registration performs no file read
    const first = await p.send("justice-s4-on");
    expect(first.outcome).toBe("UNAVAILABLE");
    expect(first.text).toContain("reason=CONFIG_INVALID");
    port.global = GLOBAL;
    expect((await p.send("justice-s4-on")).outcome).toBe("OK");
  });

  it("legacy-only keeps the existing schema/requests/RESTRICT behaviour and STATUS has no modern lines", async () => {
    const candidate = { provider: "provider-b", model: "model-b", billingRef: "budget-legacy" };
    const legacy = {
      registry: {
        categories: [{ id: "review", profile: "p", enabled: true }],
        profiles: [{ id: "p", enabled: true, candidates: [candidate] }],
        bindings: [],
        workers: [{ category: "review", nativeAgent: "reviewer" }],
      },
      agents: [{ agent: "reviewer", profile: "p", categories: ["review"], allowed: [candidate] }],
      ownerAllowed: [candidate],
      allowedAgentCategoryBindings: [],
      allowedCategoryWorkerBindings: [{ categoryId: "review", workerAgentId: "reviewer", profileId: "p" }],
      availability: [{ candidate, state: "AVAILABLE" }],
      category: "review",
    };
    const p = await plugin({ s4: legacy, port: new MemPort() });
    expect((await p.send("justice-s4-on")).outcome).toBe("OK");
    const status = await p.send("justice-s4-status");
    expect(status.text).toContain("Request: default");
    expect(status.text).not.toContain("Revision");
    expect(status.text).not.toContain("Profile:");
    expect(await p.guidance()).toContain("CANDIDATE_ONLY");
  });

  it("a malformed legacy options.s4 keeps the fixed CONFIG_INVALID responder without reading files", async () => {
    const port = new MemPort(GLOBAL);
    const p = await plugin({ s4: { invalid: true }, port });
    const on = await p.send("justice-s4-on");
    expect(on).toEqual({ outcome: "UNAVAILABLE", text: "Justice S4 Advisory: UNAVAILABLE reason=CONFIG_INVALID (no change applied by this request; advisory only, not authorization)" });
    expect(port.reads).toBe(0);
  });

  it("fixes the Model Manager for missing location even when malformed legacy options fix S4 as CONFIG_INVALID", async () => {
    const port = new MemPort(GLOBAL);
    const p = await plugin({
      s4: { invalid: true },
      port,
      location: { directory: "", project: { id: "" } },
    });
    expect(await p.send("justice-s4-on")).toEqual({
      outcome: "UNAVAILABLE",
      text: "Justice S4 Advisory: UNAVAILABLE reason=CONFIG_INVALID (no change applied by this request; advisory only, not authorization)",
    });
    expect(await p.managerSend({ op: "read", sessionID: "parent", directory: "/fixture" })).toEqual({
      outcome: "UNAVAILABLE",
      reason: "CONTEXT_UNAVAILABLE",
    });
    expect(port.reads).toBe(0);
    await p.registration?.dispose();
  });

  it("runtime failure keeps Native operation: a throwing port yields UNAVAILABLE and the hook never throws", async () => {
    const p = await plugin({ port: new MemPort("THROW") });
    expect((await p.send("justice-s4-on")).text).toContain("reason=CONTEXT_UNAVAILABLE state=OFF");
    await expect(p.guidance()).resolves.toBe("");
    await p.registration?.dispose();
  });
});

describe("Configuration guide new-format example", () => {
  const block = (marker: string): string => {
    const guide = readFileSync(new URL("../../docs/configuration.md", import.meta.url), "utf8");
    const match = new RegExp(`<!-- ${marker} -->\\n\`\`\`jsonc\\n([\\s\\S]*?)\\n\`\`\``, "u").exec(guide);
    if (match?.[1] === undefined) throw new Error(`Configuration guide block ${marker} not found`);
    return match[1];
  };

  it("activates verbatim: standard Global, economy Project, UNKNOWN stops even with allowFallback", async () => {
    const agents = [{ id: "example-coder", mode: "subagent" }, { id: "example-reviewer", mode: "subagent" }];
    const models = [
      { providerID: "example-a", id: "model-a", enabled: true, variants: [] },
      { providerID: "example-b", id: "model-b", enabled: true, variants: [] },
    ];
    const standard = okValue(await loadActivationInput(deps(new MemPort(block("s4-model-config-example:global")), { agents, models })));
    expect(standard.configMeta?.profile).toBe("standard");
    expect(entries(standard)).toEqual({ implementer: "example-a/model-a", reviewer: "UNAVAILABLE:UNKNOWN_AVAILABILITY" });
    const economy = okValue(await loadActivationInput(deps(
      new MemPort(block("s4-model-config-example:global"), block("s4-model-config-example:project")), { agents, models })));
    expect(economy.configMeta?.profile).toBe("economy");
    expect(entries(economy)).toEqual({ implementer: "UNAVAILABLE:UNKNOWN_AVAILABILITY", reviewer: "UNAVAILABLE:UNKNOWN_AVAILABILITY" });
  });
});
