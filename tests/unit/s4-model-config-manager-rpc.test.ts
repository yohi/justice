import { describe, expect, it, vi } from "vitest";
import type { NativeSnapshot } from "../../src/core/s4-model-config/compile";
import type { S4StatusSnapshot } from "../../src/runtime/s4-advisory";
import type { ConfigReadPort, ReadResult } from "../../src/runtime/s4-model-config/loader";
import {
  MODEL_CONFIG_MAX_RESPONSE_BYTES,
  MODEL_CONFIG_RPC_DEFINITION,
  createModelConfigFixedResponder,
  createModelConfigManager,
  parseManagerRequest,
  parseManagerResponse,
  sanitizePresetSnapshot,
  type ManagerDeps,
  type ManagerResponse,
} from "../../src/runtime/s4-model-config/manager-rpc";
import { parseConcreteRefBounded } from "../../src/runtime/s4-model-config/model-ref";
import { createModelConfigStore, type ModelConfigStore, type SavePreview } from "../../src/runtime/s4-model-config/store";
import type { RawLayer } from "../../src/core/s4-model-config/schema";
import type { Observation } from "../../src/runtime/s4-model-config/store";

const enc = (text: string): ReadResult => ({ kind: "present", bytes: new TextEncoder().encode(text) });
const GLOBAL = `{
  // global
  "schemaVersion": 1,
  "modelAliases": { "fast": { "model": "p/small" } },
  "agents": { "worker": { "model": "@fast", "categories": ["review"] } },
  "categories": { "review": { "models": ["p/small", "p/big#high", "p/off", "q/none"] } },
  "requests": { "r": { "agent": "worker" } },
  "policy": {
    "models": {
      "p/small": { "billingRef": "secret-budget", "availability": "AVAILABLE" },
      "p/big#high": { "billingRef": "secret-budget", "availability": "UNKNOWN" },
      "p/off": { "billingRef": "secret-budget", "availability": "UNAVAILABLE" },
      "q/none": { "billingRef": "secret-budget", "availability": "AVAILABLE" },
      "p/big": { "billingRef": "secret-budget", "availability": "AVAILABLE" },
    },
    "agents": { "worker": { "models": ["p/small", "p/big#high"], "categories": ["review"] } },
  },
}
`;
const NATIVE: NativeSnapshot = {
  nativeAgents: new Set(["worker"]),
  catalog: [
    { provider: "p", model: "small", enabled: true },
    { provider: "p", model: "big", enabled: true },
    { provider: "p", model: "big", variant: "low", enabled: true },
    { provider: "p", model: "off", enabled: false },
  ],
  nativeModels: new Map([["worker", { provider: "p", model: "small" }]]),
};
const DIR = "/fixture";
const REQ = { sessionID: "ses_1", directory: DIR } as const;

type Files = { global?: ReadResult; project?: ReadResult };
const OFF: S4StatusSnapshot = { state: "OFF", advisoryOnly: true };

function setup(
  files: Files = { global: enc(GLOBAL) },
  over: Partial<ManagerDeps> = {},
  storeOver?: (s: ModelConfigStore) => ModelConfigStore,
  native: NativeSnapshot | undefined | null = NATIVE,
): {
  handle: (input: unknown) => Promise<ManagerResponse>;
  dispose: () => void;
  snapshotOf: ReturnType<typeof vi.fn>;
  store: ModelConfigStore;
  files: Files;
  getSession: ReturnType<typeof vi.fn>;
} {
  const port: ConfigReadPort = { read: async (scope) => (scope === "global" ? files.global : files.project) ?? { kind: "absent" } };
  const base = createModelConfigStore({ configPort: port, parseConcrete: async () => parseConcreteRefBounded, readNative: async () => native ?? undefined });
  const store = storeOver === undefined ? base : storeOver(base);
  const snapshotOf = vi.fn((): S4StatusSnapshot => OFF);
  const getSession = vi.fn(async (id: string): Promise<unknown> => ({ id, projectID: "project", location: { directory: DIR } }));
  const manager = createModelConfigManager({ directory: DIR, projectID: "project", store, legacySpecified: false, getSession, snapshotOf, ...over });
  return { handle: manager.handle, dispose: manager.dispose, snapshotOf, store, files, getSession };
}

const readOk = async (h: ReturnType<typeof setup>): Promise<Extract<NonNullable<ManagerResponse["data"]>, { kind: "read" }>> => {
  const r = await h.handle({ ...REQ, op: "read" });
  if (r.outcome !== "OK" || r.data?.kind !== "read") throw new Error(`read failed: ${r.reason}`);
  return r.data;
};
const addAlias = (id = "deep"): unknown => ({ scope: "global", edits: [{ kind: "put", section: "modelAliases", id, def: { model: "p/big" } }] });

describe("parseManagerRequest / parseManagerResponse", () => {
  const rev = "a".repeat(64);
  it("accepts exactly the three operations", () => {
    expect(parseManagerRequest({ ...REQ, op: "read" })).toMatchObject({ op: "read" });
    expect(parseManagerRequest({ ...REQ, op: "preview", draft: addAlias(), baseRevision: rev })).toMatchObject({ op: "preview" });
    expect(parseManagerRequest({ ...REQ, op: "save", token: "b".repeat(32) })).toMatchObject({ op: "save" });
  });
  it.each([
    ["extra key", { ...REQ, op: "read", path: "/arbitrary" }],
    ["unknown op", { ...REQ, op: "delete" }],
    ["missing op", REQ],
    ["draft on read", { ...REQ, op: "read", draft: addAlias() }],
    ["bad session id", { sessionID: "../x", directory: DIR, op: "read" }],
    ["NUL directory", { sessionID: "s", directory: "/a\0b", op: "read" }],
    ["oversize directory", { sessionID: "s", directory: "/" + "a".repeat(5000), op: "read" }],
    ["bad revision", { ...REQ, op: "preview", draft: addAlias(), baseRevision: "zz" }],
    ["arbitrary-path draft", { ...REQ, op: "preview", draft: { scope: "global", edits: [{ kind: "put", section: "modelAliases", id: "x", def: {}, path: "/etc/x" }] }, baseRevision: rev }],
    ["bad token", { ...REQ, op: "save", token: "short" }],
    ["save with draft", { ...REQ, op: "save", token: "b".repeat(32), draft: addAlias() }],
    ["null", null],
  ])("rejects %s", (_n, value) => {
    expect(parseManagerRequest(value)).toBeNull();
  });
  it("validates responses on the client side", () => {
    expect(parseManagerResponse({ outcome: "OK", data: { kind: "read" } })).not.toBeNull();
    expect(parseManagerResponse({ outcome: "OK", data: { kind: "preview", compilerValidation: "COMPILED" } })).not.toBeNull();
    expect(parseManagerResponse({ outcome: "OK", data: { kind: "preview", compilerValidation: "SKIPPED" } })).not.toBeNull();
    expect(parseManagerResponse({ outcome: "OK", data: { kind: "preview", compilerValidation: "UNKNOWN" } })).toBeNull();
    expect(parseManagerResponse({ outcome: "OK", data: { kind: "preview" } })).toBeNull();
    expect(parseManagerResponse({ outcome: "REJECTED", reason: "SUPERSEDED" })).not.toBeNull();
    expect(parseManagerResponse({ outcome: "MAYBE" })).toBeNull();
    expect(parseManagerResponse({ outcome: "OK", data: { kind: "other" } })).toBeNull();
    expect(parseManagerResponse({ outcome: "OK", extra: 1 })).toBeNull();
    expect(parseManagerResponse({ outcome: "OK", reason: "x".repeat(65) })).toBeNull();
  });
  it("publishes a closed JSON-Schema definition", () => {
    expect(MODEL_CONFIG_RPC_DEFINITION.id).toBe("justice-model-config");
    expect(Object.keys(MODEL_CONFIG_RPC_DEFINITION.methods)).toEqual(["execute"]);
    expect(MODEL_CONFIG_RPC_DEFINITION.methods.execute.input.additionalProperties).toBe(false);
  });
});

describe("read", () => {
  it("orders Native Agent IDs with locale-aware comparison", async () => {
    const native: NativeSnapshot = { ...NATIVE, nativeAgents: new Set(["A", "a"]) };
    const data = await readOk(setup(undefined, {}, undefined, native));
    expect(data.catalog.nativeAgents).toEqual(["a", "A"]);
  });

  it("omits configured models with an unsafe Native variant", async () => {
    const native: NativeSnapshot = {
      ...NATIVE,
      nativeModels: new Map([["worker", { provider: "p", model: "small", variant: "unsafe\nvariant" }]]),
    };
    const data = await readOk(setup(undefined, {}, undefined, native));

    expect(data.catalog.nativeConfigured).toEqual([]);
  });

  it("returns effective configuration, sources, revisions, catalog and capability while S4 stays OFF", async () => {
    const h = setup();
    const data = await readOk(h);
    expect(data.format).toBe("MODERN");
    expect(data.files).toEqual({ global: "PRESENT", project: "ABSENT" });
    expect(data.revision?.combined).toMatch(/^[0-9a-f]{64}$/);
    expect(data.effective?.profile).toBe("standard");
    expect(data.effective?.agents[0]).toMatchObject({ id: "worker", layer: "global" });
    expect(data.layers.global?.aliases).toEqual([{ id: "fast", models: ["p/small"], spec: { model: "p/small" } }]);
    expect(data.capability).toEqual({ read: true, preview: true, save: false, saveReason: "NO_SAFE_CONDITIONAL_UPDATE", globalPolicyEdit: "CONFIRMATION_REQUIRED" });
    expect(data.snapshot).toEqual({ state: "OFF", relation: "NOT_ACTIVE" });
    expect(data.observedExecutionModel).toBe("NOT_VERIFIED");
    expect(data.nativeApplication).toBe("NOT_ENABLED");
    expect(data.catalog.state).toBe("AVAILABLE");
    expect(data.catalog.models.find((m) => m.model === "big")?.variants).toEqual(["low"]);
    expect(data.catalog.nativeConfigured).toEqual([{ agent: "worker", model: "p/small" }]);
    expect(h.snapshotOf).toHaveBeenCalledWith("ses_1");
  });

  it("projects every valid Global Agent Policy definition", async () => {
    const agents = Object.fromEntries(
      Array.from({ length: 65 }, (_, index) => [`worker-${index}`, { models: ["p/small"] }]),
    );
    const data = await readOk(setup({ global: enc(JSON.stringify({ schemaVersion: 1, policy: { agents } })) }));

    expect(data.layers.global?.policyAgents?.map((entry) => entry.agent)).toHaveLength(65);
    expect(data.layers.global?.policyAgents?.map((entry) => entry.agent)).toContain("worker-64");
  });

  it("projects saved model references separately from their display labels", async () => {
    const config = {
      schemaVersion: 1,
      agents: { worker: { models: [{ model: "p/big", variant: "low" }], categories: ["review"] } },
      requests: { daily: { agent: "worker", explicit: { model: "p/big", variant: "low" } } },
    };
    const data = await readOk(setup({ global: enc(JSON.stringify(config)) }));
    const layer = data.layers.global as unknown as {
      agents: Array<{ id: string; models: string[]; spec?: unknown }>;
      requests: Array<{ id: string; explicit?: string; explicitRef?: unknown }>;
    };

    expect(layer.agents[0]).toEqual({
      id: "worker", models: ["p/big#low"], spec: { models: [{ model: "p/big", variant: "low" }] }, categories: ["review"],
    });
    expect(layer.requests[0]).toEqual({
      id: "daily", agent: "worker", explicit: "p/big#low", explicitRef: { model: "p/big", variant: "low" },
    });
  });

  it("reports the actual Variant count for each truncated Native model", async () => {
    const variants = Array.from({ length: 20 }, (_, index) => ({
      provider: "p", model: "many", variant: `variant-${index}`, enabled: true,
    }));
    const native: NativeSnapshot = {
      ...NATIVE,
      catalog: [{ provider: "p", model: "many", enabled: true }, ...variants],
    };
    const data = await readOk(setup(undefined, {}, undefined, native));
    const model = data.catalog.models.find((entry) => entry.model === "many") as unknown as {
      variants: readonly string[];
      variantCount?: number;
    };

    expect(model.variants).toHaveLength(16);
    expect(model.variantCount).toBe(20);
    expect(data.catalog.truncated).toBe(false);
  });

  it("distinguishes catalog, availability and Agent policy per candidate", async () => {
    const data = await readOk(setup());
    const review = data.effective?.categories.find((c) => c.id === "review");
    expect(review?.candidates.map((c) => [c.model, c.catalog, c.availability])).toEqual([
      ["p/small", "ENABLED", "AVAILABLE"],
      ["p/big#high", "VARIANT_MISMATCH", "UNKNOWN"],
      ["p/off", "DISABLED", "UNAVAILABLE"],
      ["q/none", "NOT_IN_CATALOG", "AVAILABLE"],
    ]);
    const worker = data.effective?.agents.find((a) => a.id === "worker");
    expect(worker?.candidates[0]).toMatchObject({ model: "p/small", agentPolicy: "ALLOWED" });
  });

  it("never exposes billing references or absolute host paths", async () => {
    const text = JSON.stringify(await setup().handle({ ...REQ, op: "read" }));
    expect(text).not.toContain("secret-budget");
    expect(text).not.toMatch(/"\/(home|tmp|Users|root)\b/);
  });

  it("reports INVALID and UNAVAILABLE configuration without effective data and without writing", async () => {
    const invalid = await readOk(setup({ global: enc("{ nope") }));
    expect(invalid).toMatchObject({ format: "INVALID", formatReason: "JSONC_SYNTAX" });
    expect(invalid.effective).toBeUndefined();
    const down = await readOk(setup({ global: { kind: "unavailable", reason: "ROOT_UNVERIFIED" } }));
    expect(down).toMatchObject({ format: "UNAVAILABLE", formatReason: "ROOT_UNVERIFIED" });
  });

  it("bounds serialized responses by UTF-8 bytes rather than JavaScript string length", async () => {
    const oversizedId = "あ".repeat(90_000);
    expect(oversizedId.length).toBeLessThan(MODEL_CONFIG_MAX_RESPONSE_BYTES);
    expect(new TextEncoder().encode(oversizedId).byteLength).toBeGreaterThan(MODEL_CONFIG_MAX_RESPONSE_BYTES);
    const layer = { modelAliases: { [oversizedId]: { model: "p/small" } } } as unknown as RawLayer;
    const observation = {
      format: "NONE",
      files: { global: "PRESENT", project: "ABSENT" },
      layers: { global: layer },
    } as Observation;
    const h = setup(undefined, {}, (base) => ({ ...base, observe: async () => observation }));
    expect(await h.handle({ ...REQ, op: "read" })).toEqual({ outcome: "UNAVAILABLE", reason: "RESPONSE_TOO_LARGE" });
  });

  it("separates the saved revision from the active Session snapshot", async () => {
    const h = setup();
    const current = (await readOk(h)).revision?.combined ?? "";
    const on = (revision: string): S4StatusSnapshot => ({
      state: "ON", advisoryOnly: true, entries: [], candidateCount: 0, unavailableCount: 0, guidanceOmitted: 0,
      configMeta: { profile: "economy", revision, source: {} as never },
    });
    h.snapshotOf.mockReturnValue(on(current));
    expect((await readOk(h)).snapshot).toMatchObject({ state: "ON", profile: "economy", relation: "CURRENT" });
    h.snapshotOf.mockReturnValue(on("f".repeat(64)));
    expect((await readOk(h)).snapshot.relation).toBe("DIFFERENT");
    h.snapshotOf.mockReturnValue({ state: "ON", advisoryOnly: true, entries: [], candidateCount: 0, unavailableCount: 0, guidanceOmitted: 0 });
    expect((await readOk(h)).snapshot.relation).toBe("LEGACY");
    h.snapshotOf.mockImplementation(() => { throw new Error("x"); });
    expect((await readOk(h)).snapshot.state).toBe("UNAVAILABLE");
  });

  it("reads legacy-only (both layers absent with options.s4) as LEGACY_ONLY", async () => {
    const data = await readOk(setup({}, { legacySpecified: true }));
    expect(data.format).toBe("LEGACY_ONLY");
  });
});

describe("preview", () => {
  it("returns a bounded diff and manual steps without a token while saving is unavailable", async () => {
    const h = setup();
    const rev = (await readOk(h)).revision?.combined ?? "";
    const r = await h.handle({ ...REQ, op: "preview", draft: addAlias(), baseRevision: rev });
    expect(r.outcome).toBe("OK");
    expect(r.data).toMatchObject({
      kind: "preview", scope: "global", modified: true, compilerValidation: "COMPILED",
      globalImpact: "MAY_AFFECT_OTHER_PROJECTS", appliesTo: "NEXT_EXPLICIT_S4_ON",
      changes: [{ path: "modelAliases.deep", change: "ADDED" }],
      manual: [{ target: "global", action: "SET", segments: ["modelAliases", "deep"], json: '{"model":"p/big"}' }],
    });
    expect(parseManagerResponse(r)?.data).toMatchObject({ kind: "preview", compilerValidation: "COMPILED" });
    expect(r.data).not.toHaveProperty("token");
    expect(JSON.stringify(r)).not.toContain("secret-budget");
    // read-only: preview does not alter S4 state or files
    expect((await readOk(h)).snapshot.state).toBe("OFF");
    expect(h.files.global).toEqual(enc(GLOBAL));
  });

  it("projects skipped Compiler validation when the Native catalog is unavailable", async () => {
    const h = setup({ global: enc(GLOBAL) }, {}, undefined, null);
    const rev = (await readOk(h)).revision?.combined ?? "";
    const r = await h.handle({ ...REQ, op: "preview", draft: addAlias(), baseRevision: rev });
    expect(r.outcome).toBe("OK");
    expect(r.data).toMatchObject({ kind: "preview", compilerValidation: "SKIPPED" });
    expect(parseManagerResponse(r)?.data).toMatchObject({ kind: "preview", compilerValidation: "SKIPPED" });
  });

  it("keeps project-scope drafts project-only and reports validation diagnostics instead of guessing", async () => {
    const h = setup();
    const rev = (await readOk(h)).revision?.combined ?? "";
    const project = await h.handle({ ...REQ, op: "preview", baseRevision: rev, draft: { scope: "project", edits: [{ kind: "put", section: "agents", id: "worker", def: { model: "p/big" } }] } });
    expect(project.data).toMatchObject({ kind: "preview", scope: "project", globalImpact: "PROJECT_ONLY" });
    const missing = await h.handle({ ...REQ, op: "preview", baseRevision: rev, draft: { scope: "global", edits: [{ kind: "put", section: "modelAliases", id: "x", def: { model: "z/unknown" } }] } });
    expect(missing).toMatchObject({ outcome: "REJECTED", reason: "POLICY_REFERENCE_MISSING", data: { kind: "diagnostic" } });
    const stale = await h.handle({ ...REQ, op: "preview", baseRevision: "0".repeat(64), draft: addAlias() });
    expect(stale).toMatchObject({ outcome: "REJECTED", reason: "STALE_REVISION" });
  });

  it("gives migration guidance for legacy-only configuration instead of converting it", async () => {
    const h = setup({}, { legacySpecified: true });
    const rev = (await readOk(h)).revision?.combined ?? "";
    const r = await h.handle({ ...REQ, op: "preview", draft: addAlias(), baseRevision: rev });
    expect(r).toMatchObject({ outcome: "REJECTED", reason: "LEGACY_ONLY", data: { kind: "diagnostic" } });
    expect(JSON.stringify(r)).toContain("justice.jsonc");
  });

  it("requires an independent confirmation for Global Policy edits", async () => {
    const h = setup();
    const rev = (await readOk(h)).revision?.combined ?? "";
    const edit = { kind: "policyModel", op: "put", ref: "p/new", billingRef: "x", availability: "UNKNOWN" };
    expect((await h.handle({ ...REQ, op: "preview", baseRevision: rev, draft: { scope: "global", edits: [edit] } })).reason).toBe("POLICY_CONFIRMATION_REQUIRED");
    const confirmed = await h.handle({ ...REQ, op: "preview", baseRevision: rev, draft: { scope: "global", edits: [edit], policyConfirmed: true } });
    expect(confirmed.outcome).toBe("OK");
  });
});

describe("Session / Location boundaries and lifecycle", () => {
  it.each([
    ["session id mismatch", async () => ({ id: "other", projectID: "project", location: { directory: DIR } }), "SESSION_MISMATCH"],
    ["project mismatch", async (id: string) => ({ id, projectID: "elsewhere", location: { directory: DIR } }), "SESSION_MISMATCH"],
    ["directory mismatch", async (id: string) => ({ id, projectID: "project", location: { directory: "/other" } }), "LOCATION_MISMATCH"],
    ["workspace session", async (id: string) => ({ id, projectID: "project", workspaceID: "w", location: { directory: DIR } }), "WORKSPACE_UNSUPPORTED"],
    ["malformed session", async () => null, "SESSION_MISMATCH"],
  ])("rejects %s without reading configuration", async (_n, getSession, reason) => {
    let observed = 0;
    const h = setup(undefined, { getSession }, (base) => ({ ...base, observe: async (l: boolean) => { observed += 1; return base.observe(l); } }));
    expect(await h.handle({ ...REQ, op: "read" })).toEqual({ outcome: "REJECTED", reason });
    expect(observed).toBe(0);
  });

  it("maps Host failures to fixed reasons", async () => {
    const down = setup(undefined, { getSession: async () => { throw new Error("secret detail /home/x"); } });
    expect(await down.handle({ ...REQ, op: "read" })).toEqual({ outcome: "UNAVAILABLE", reason: "NATIVE_READ_FAILED" });
    const gone = setup(undefined, { getSession: async () => { throw new Error("nf"); }, isSessionNotFound: () => true });
    expect(await gone.handle({ ...REQ, op: "read" })).toEqual({ outcome: "REJECTED", reason: "SESSION_MISMATCH" });
  });

  it("rejects malformed requests with a fixed reason and does not touch the Host", async () => {
    const h = setup();
    expect(await h.handle({ ...REQ, op: "read", path: "/x" })).toEqual({ outcome: "REJECTED", reason: "INVALID_REQUEST" });
    expect(h.getSession).not.toHaveBeenCalled();
  });

  it("does not let a failed later session validation supersede an in-flight valid request", async () => {
    let release: (() => void) | undefined;
    let reachedResolve: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const reached = new Promise<void>((resolve) => { reachedResolve = resolve; });
    let observations = 0;
    let validations = 0;
    const h = setup(
      undefined,
      {
        getSession: async (id: string) => {
          validations += 1;
          return validations === 2 ? { id: "other", projectID: "project", location: { directory: DIR } } : { id, projectID: "project", location: { directory: DIR } };
        },
      },
      (base) => ({
        ...base,
        observe: async (legacy: boolean) => {
          observations += 1;
          if (observations === 1) {
            reachedResolve?.();
            await gate;
          }
          return base.observe(legacy);
        },
      }),
    );
    const validInFlight = h.handle({ ...REQ, op: "read" });
    await reached;
    expect(await h.handle({ ...REQ, op: "read" })).toEqual({ outcome: "REJECTED", reason: "SESSION_MISMATCH" });
    release?.();
    expect((await validInFlight).outcome).toBe("OK");
  });

  it("keeps an in-flight session tracked while its request is in store I/O", async () => {
    let release: (() => void) | undefined;
    let reachedResolve: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const reached = new Promise<void>((resolve) => { reachedResolve = resolve; });
    let observations = 0;
    const h = setup(
      undefined,
      {},
      (base) => ({
        ...base,
        observe: async (legacy: boolean) => {
          observations += 1;
          if (observations === 257) {
            reachedResolve?.();
            await gate;
          }
          return base.observe(legacy);
        },
      }),
    );
    for (let i = 0; i < 256; i += 1) {
      expect((await h.handle({ sessionID: `ses_${i}`, directory: DIR, op: "read" })).outcome).toBe("OK");
    }
    const oldestInFlight = h.handle({ sessionID: "ses_0", directory: DIR, op: "read" });
    await reached;
    for (let i = 0; i < 256; i += 1) {
      expect((await h.handle({ sessionID: `ses_later_${i}`, directory: DIR, op: "read" })).outcome).toBe("OK");
    }
    release?.();
    expect((await oldestInFlight).outcome).toBe("OK");
  });

  it("answers SUPERSEDED to an older in-flight request of the same Session", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let reachedResolve: (() => void) | undefined;
    const reached = new Promise<void>((resolve) => { reachedResolve = resolve; });
    let calls = 0;
    const h = setup(undefined, {}, (base) => ({
      ...base,
      observe: async (legacy: boolean) => {
        calls += 1;
        if (calls === 1) { reachedResolve?.(); await gate; }
        return base.observe(legacy);
      },
    }));
    const older = h.handle({ ...REQ, op: "read" });
    await reached;
    const newer = await h.handle({ ...REQ, op: "read" });
    release?.();
    expect(newer.outcome).toBe("OK");
    expect(await older).toEqual({ outcome: "REJECTED", reason: "SUPERSEDED" });
  });

  it("does not re-admit an older request after its newer session order is evicted", async () => {
    let releaseOlderValidation: (() => void) | undefined;
    const olderValidationGate = new Promise<void>((resolve) => { releaseOlderValidation = resolve; });
    let olderValidationStarted: (() => void) | undefined;
    const olderStarted = new Promise<void>((resolve) => { olderValidationStarted = resolve; });
    let sharedSessionValidations = 0;
    const h = setup(undefined, {
      getSession: async (id: string) => {
        if (id === "ses_shared" && sharedSessionValidations++ === 0) {
          olderValidationStarted?.();
          await olderValidationGate;
        }
        return { id, projectID: "project", location: { directory: DIR } };
      },
    });

    const older = h.handle({ sessionID: "ses_shared", directory: DIR, op: "read" });
    await olderStarted;
    expect((await h.handle({ sessionID: "ses_shared", directory: DIR, op: "read" })).outcome).toBe("OK");
    for (let i = 0; i < 256; i += 1) {
      expect((await h.handle({ sessionID: `ses_other_${i}`, directory: DIR, op: "read" })).outcome).toBe("OK");
    }

    releaseOlderValidation?.();
    expect(await older).toEqual({ outcome: "REJECTED", reason: "SUPERSEDED" });
  });

  it("does not answer after dispose, including an in-flight request", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const h = setup(undefined, {}, (base) => ({ ...base, observe: async (l: boolean) => { await gate; return base.observe(l); } }));
    const pending = h.handle({ ...REQ, op: "read" });
    await new Promise((r) => setTimeout(r, 5));
    h.dispose();
    release?.();
    expect(await pending).toEqual({ outcome: "UNAVAILABLE", reason: "DISPOSED" });
    expect(await h.handle({ ...REQ, op: "read" })).toEqual({ outcome: "UNAVAILABLE", reason: "DISPOSED" });
  });

  it("offers a fixed responder for hosts where Session/Location cannot be validated", async () => {
    expect(await createModelConfigFixedResponder("WORKSPACE_UNSUPPORTED")({})).toEqual({ outcome: "UNAVAILABLE", reason: "WORKSPACE_UNSUPPORTED" });
  });
});

describe("save", () => {
  it("is UNAVAILABLE with no side effect when no safe conditional update exists (production store)", async () => {
    const h = setup();
    const r = await h.handle({ ...REQ, op: "save", token: "c".repeat(32) });
    expect(r).toEqual({ outcome: "UNAVAILABLE", reason: "NO_SAFE_CONDITIONAL_UPDATE" });
    expect("save" in h.store).toBe(false);
    expect(h.files.global).toEqual(enc(GLOBAL));
  });

  describe("token lifecycle (exercised with an injected fake; proves token logic only, not filesystem safety)", () => {
    function capable(over: { save?: ReturnType<typeof vi.fn>; now?: { t: number } } = {}) {
      const save = over.save ?? vi.fn(async (_p: SavePreview) => ({ state: "SAVED" as const, revision: "r".repeat(64) }));
      const clock = over.now ?? { t: 1_000 };
      let n = 0;
      const h = setup(undefined, { now: () => clock.t, newToken: () => (++n).toString(16).padStart(32, "0") }, (base) => ({ ...base, capability: { save: true }, save }));
      return { h, save, clock };
    }
    const previewToken = async (h: ReturnType<typeof setup>, session = "ses_1"): Promise<string> => {
      const rev = (await h.store.observe(false)).revision?.combined ?? "";
      const r = await h.handle({ sessionID: session, directory: DIR, op: "preview", draft: addAlias(), baseRevision: rev });
      if (r.data?.kind !== "preview" || r.data.token === undefined) throw new Error("no token");
      expect(r.data.tokenTtlMs).toBe(60_000);
      return r.data.token;
    };

    it("issues a token only when saving is possible and consumes it exactly once", async () => {
      const { h, save } = capable();
      const token = await previewToken(h);
      const first = await h.handle({ ...REQ, op: "save", token });
      expect(first).toMatchObject({ outcome: "OK", data: { kind: "save", state: "SAVED", appliesTo: "NEXT_EXPLICIT_S4_ON" } });
      expect(save).toHaveBeenCalledTimes(1);
      expect(await h.handle({ ...REQ, op: "save", token })).toEqual({ outcome: "REJECTED", reason: "TOKEN_INVALID" });
      expect(save).toHaveBeenCalledTimes(1);
      expect((await readOk(h)).snapshot.state).toBe("OFF"); // saving never changes the Session snapshot / S4 state
    });

    it("expires after 60 seconds", async () => {
      const { h, save, clock } = capable();
      const token = await previewToken(h);
      clock.t += 60_000;
      expect(await h.handle({ ...REQ, op: "save", token })).toEqual({ outcome: "REJECTED", reason: "TOKEN_EXPIRED" });
      expect(save).not.toHaveBeenCalled();
    });

    it("is bound to the Session: another Session cannot use it, and a newer preview supersedes it", async () => {
      const { h, save } = capable();
      const token = await previewToken(h);
      expect(await h.handle({ sessionID: "ses_2", directory: DIR, op: "save", token })).toEqual({ outcome: "REJECTED", reason: "TOKEN_INVALID" });
      const newer = await previewToken(h);
      expect(newer).not.toBe(token);
      expect(await h.handle({ ...REQ, op: "save", token })).toEqual({ outcome: "REJECTED", reason: "TOKEN_INVALID" });
      expect(save).not.toHaveBeenCalled();
    });

    it("invalidates the earlier token as soon as a newer preview arrives, even if that preview is rejected", async () => {
      const { h, save } = capable();
      const token = await previewToken(h);
      const bad = await h.handle({ ...REQ, op: "preview", draft: addAlias("x2"), baseRevision: "0".repeat(64) });
      expect(bad).toMatchObject({ outcome: "REJECTED", reason: "STALE_REVISION" });
      expect(await h.handle({ ...REQ, op: "save", token })).toEqual({ outcome: "REJECTED", reason: "TOKEN_INVALID" });
      expect(save).not.toHaveBeenCalled();
    });

    it("invalidates earlier tokens when an oversized preview response is not delivered", async () => {
      const save = vi.fn(async (_p: SavePreview) => ({ state: "SAVED" as const, revision: "r".repeat(64) }));
      let tokenNumber = 0;
      let oversized = false;
      const largeManual = Array.from({ length: 100 }, () => ({
        target: "global" as const, action: "SET" as const, segments: ["large"], json: "あ".repeat(1_000),
      }));
      const h = setup(
        undefined,
        { newToken: () => (++tokenNumber).toString(16).padStart(32, "0") },
        (base) => ({
          ...base,
          capability: { save: true },
          save,
          preview: async (draft, revision, legacy) => {
            const result = await base.preview(draft, revision, legacy);
            return result.ok && oversized ? { ok: true as const, value: { ...result.value, manual: largeManual } } : result;
          },
        }),
      );
      const issued = await previewToken(h);
      oversized = true;
      const revision = (await h.store.observe(false)).revision?.combined ?? "";
      const response = await h.handle({ ...REQ, op: "preview", draft: addAlias("tooLarge"), baseRevision: revision });
      expect(response).toEqual({ outcome: "UNAVAILABLE", reason: "RESPONSE_TOO_LARGE" });
      expect(await h.handle({ ...REQ, op: "save", token: issued })).toEqual({ outcome: "REJECTED", reason: "TOKEN_INVALID" });
      expect(await h.handle({ ...REQ, op: "save", token: "0".repeat(31) + "2" })).toEqual({ outcome: "REJECTED", reason: "TOKEN_INVALID" });
      expect(save).not.toHaveBeenCalled();
    });

    it("rejects when the saved revision changed after the preview", async () => {
      const { h, save } = capable();
      const token = await previewToken(h);
      h.files.global = enc(GLOBAL + "// external\n");
      expect(await h.handle({ ...REQ, op: "save", token })).toEqual({ outcome: "REJECTED", reason: "STALE_REVISION" });
      expect(save).not.toHaveBeenCalled();
    });

    it("reports UNKNOWN for an uncertain commit and never retries", async () => {
      const save = vi.fn(async () => ({ state: "UNKNOWN" as const, reason: "COMMIT_UNCERTAIN" as const }));
      const { h } = capable({ save });
      const token = await previewToken(h);
      expect(await h.handle({ ...REQ, op: "save", token })).toEqual({ outcome: "UNKNOWN", reason: "COMMIT_UNCERTAIN" });
      expect(await h.handle({ ...REQ, op: "save", token })).toEqual({ outcome: "REJECTED", reason: "TOKEN_INVALID" });
      expect(save).toHaveBeenCalledTimes(1);
      const thrown = capable({ save: vi.fn(async () => { throw new Error("boom"); }) });
      const t2 = await previewToken(thrown.h);
      expect(await thrown.h.handle({ ...REQ, op: "save", token: t2 })).toEqual({ outcome: "UNKNOWN", reason: "COMMIT_UNCERTAIN" });
    });

    it("drops tokens on dispose", async () => {
      const { h, save } = capable();
      const token = await previewToken(h);
      h.dispose();
      expect(await h.handle({ ...REQ, op: "save", token })).toEqual({ outcome: "UNAVAILABLE", reason: "DISPOSED" });
      expect(save).not.toHaveBeenCalled();
    });
  });
});

describe("Model Preset visibility (MP-05)", () => {
  const snap = (over: Record<string, unknown> = {}, decision: Record<string, unknown> = {}): unknown => ({
    plugin: "ENABLED",
    enabled: true,
    lastDecision: {
      state: "APPLIED",
      observedModel: { providerID: "openai", id: "gpt-6.2-sol", variant: "high" },
      presetId: "gpt-6.2-sol",
      presetRevision: "1",
      matchBasis: "EXACT",
      addedChars: 120,
      addedBytes: 130,
      ...decision,
    },
    ...over,
  });
  const withPresets = (value: () => unknown) => setup(undefined, { presetSnapshot: vi.fn(value) });

  it("omits presets without a presetSnapshot dep", async () => {
    const data = await readOk(setup());
    expect("presets" in data).toBe(false);
  });

  it("includes an AVAILABLE snapshot", async () => {
    const data = await readOk(withPresets(() => snap()));
    expect(data.presets).toEqual({ status: "AVAILABLE", snapshot: snap() });
    expect(JSON.stringify(data.presets)).not.toContain("Justice");
  });

  it("tolerates a missing providerID", async () => {
    const data = await readOk(withPresets(() => snap({}, { observedModel: { id: "gpt-6.2-sol" } })));
    expect(data.presets).toMatchObject({ status: "AVAILABLE", snapshot: { lastDecision: { observedModel: { id: "gpt-6.2-sol" } } } });
  });

  it.each([
    ["throwing provider", () => { throw new Error("boom"); }],
    ["non-object", () => "nope"],
    ["invalid plugin enum", () => snap({ plugin: "WEIRD" })],
    ["invalid decision enum", () => snap({}, { state: "WEIRD" })],
    ["negative count", () => snap({}, { addedChars: -1 })],
    ["fractional count", () => snap({}, { addedBytes: 1.5 })],
  ])("%s yields UNAVAILABLE and the read stays OK", async (_name, value) => {
    const data = await readOk(withPresets(value));
    expect(data.presets).toEqual({ status: "UNAVAILABLE" });
    expect(data.format).toBeDefined();
  });

  it("forwards valid unknownDisabled ids, drops invalid ones, caps at 64 and accepts snapshots without the field", async () => {
    const many = Array.from({ length: 70 }, (_, i) => `id-${i}`);
    const data = await readOk(withPresets(() => snap({ unknownDisabled: ["gpt-6-luna", "bad id!", 3, ...many] })));
    const view = data.presets as { snapshot: { unknownDisabled?: string[] } };
    expect(view.snapshot.unknownDisabled).toHaveLength(64);
    expect(view.snapshot.unknownDisabled?.[0]).toBe("gpt-6-luna");
    expect(view.snapshot.unknownDisabled).not.toContain("bad id!");
    const none = await readOk(withPresets(() => snap({ unknownDisabled: "nope" })));
    expect(none.presets).toMatchObject({ status: "AVAILABLE" });
    expect("unknownDisabled" in (none.presets as { snapshot: object }).snapshot).toBe(false);
    const old = await readOk(withPresets(() => snap()));
    expect("unknownDisabled" in (old.presets as { snapshot: object }).snapshot).toBe(false);
  });

  it("omits identifiers outside the vocabulary", async () => {
    const data = await readOk(withPresets(() => snap({}, { observedModel: { providerID: "p", id: "x".repeat(300) }, presetId: "bad id!" })));
    expect(data.presets?.status).toBe("AVAILABLE");
    const decision = (data.presets as { snapshot: { lastDecision: Record<string, unknown> } }).snapshot.lastDecision;
    expect(decision.observedModel).toBeUndefined();
    expect(decision.presetId).toBeUndefined();
    expect(decision.state).toBe("APPLIED");
  });

  it("keeps residualMarker only when true", () => {
    expect(sanitizePresetSnapshot(snap({}, { residualMarker: true }))?.lastDecision.residualMarker).toBe(true);
    expect(sanitizePresetSnapshot(snap({}, { residualMarker: "yes" }))?.lastDecision.residualMarker).toBeUndefined();
    expect(sanitizePresetSnapshot(snap({}, { residualMarker: false }))?.lastDecision.residualMarker).toBeUndefined();
  });

  it("does not call presetSnapshot when session validation fails", async () => {
    const presetSnapshot = vi.fn(() => snap());
    const h = setup(undefined, { presetSnapshot, getSession: async () => ({ id: "other", projectID: "project", location: { directory: DIR } }) });
    expect(await h.handle({ ...REQ, op: "read" })).toMatchObject({ outcome: "REJECTED", reason: "SESSION_MISMATCH" });
    expect(presetSnapshot).not.toHaveBeenCalled();
  });

  it("parseManagerResponse accepts read with and without presets", () => {
    const base = { outcome: "OK", data: { kind: "read" } };
    expect(parseManagerResponse(base)).not.toBeNull();
    expect(parseManagerResponse({ ...base, data: { kind: "read", presets: { status: "UNAVAILABLE" } } })).not.toBeNull();
  });

  describe("size degradation", () => {
    const sized = (gap: number, value: () => unknown) => {
      // Alias id sizes are tuned so the base read lands `gap` bytes under the limit.
      const mk = (n: number): Observation => ({
        format: "NONE",
        files: { global: "PRESENT", project: "ABSENT" },
        layers: { global: { modelAliases: { ["a".repeat(n)]: { model: "p/small" } } } as unknown as RawLayer },
      } as Observation);
      return { mk, run: async (n: number) => {
        const h = setup(undefined, { presetSnapshot: vi.fn(value) }, (base) => ({ ...base, observe: async () => mk(n) }));
        return h.handle({ ...REQ, op: "read" });
      }, gap };
    };
    const baseBytes = async (n: number): Promise<number> => {
      const h = setup(undefined, {}, (base) => ({ ...base, observe: async () => sized(0, () => 0).mk(n) }));
      const r = await h.handle({ ...REQ, op: "read" });
      return r.outcome === "OK" ? Buffer.byteLength(JSON.stringify(r), "utf8") : Number.POSITIVE_INFINITY;
    };
    const find = async (headroom: number): Promise<number> => {
      // alias ids are bounded elsewhere; use a linear estimate then adjust.
      let n = 1000;
      for (let i = 0; i < 40; i++) {
        const b = await baseBytes(n);
        const delta = MODEL_CONFIG_MAX_RESPONSE_BYTES - headroom - b;
        if (Math.abs(delta) <= 2 && Number.isFinite(b)) return n;
        n = Math.max(1, n + Math.trunc(delta / 3));
      }
      throw new Error("fixture search failed");
    };
    const availableBytes = Buffer.byteLength(JSON.stringify({ status: "AVAILABLE", snapshot: sanitizePresetSnapshot(snap()) }), "utf8") + ',"presets":'.length;
    const unavailableBytes = Buffer.byteLength(JSON.stringify({ status: "UNAVAILABLE" }), "utf8") + ',"presets":'.length;

    it("keeps AVAILABLE when it fits", async () => {
      const r = await sized(0, () => snap()).run(await find(availableBytes + 200));
      expect(r.data?.kind === "read" && r.data.presets?.status).toBe("AVAILABLE");
    });
    it("falls back to UNAVAILABLE when only that fits", async () => {
      const r = await sized(0, () => snap()).run(await find(Math.floor((availableBytes + unavailableBytes) / 2)));
      expect(r.outcome).toBe("OK");
      expect(r.data?.kind === "read" && r.data.presets).toEqual({ status: "UNAVAILABLE" });
    });
    it("omits the field when neither fits, keeping outcome OK", async () => {
      const r = await sized(0, () => snap()).run(await find(5));
      expect(r.outcome).toBe("OK");
      expect(r.data?.kind === "read" && "presets" in r.data).toBe(false);
    });
    it("leaves an oversized base read unchanged", async () => {
      const h = setup(undefined, { presetSnapshot: vi.fn(() => snap()) }, (base) => ({
        ...base,
        observe: async () => sized(0, () => 0).mk(90_000 * 3),
      }));
      expect(await h.handle({ ...REQ, op: "read" })).toEqual({ outcome: "UNAVAILABLE", reason: "RESPONSE_TOO_LARGE" });
    });
  });
});

describe("read projection projectRoot", () => {
  const tagged = (root: "MAIN" | "LINKED_WORKTREE" | "UNVERIFIED"): Files => ({
    global: { ...enc(GLOBAL), root },
    project: { kind: "absent", root },
  });

  it("passes the observed project root through and keeps Save unavailable", async () => {
    const data = await readOk(setup(tagged("LINKED_WORKTREE")));
    expect(data.projectRoot).toBe("LINKED_WORKTREE");
    expect(data.capability).toMatchObject({ save: false, saveReason: "NO_SAFE_CONDITIONAL_UPDATE" });
  });

  it("projects UNKNOWN when the port carries no tag", async () => {
    expect((await readOk(setup())).projectRoot).toBe("UNKNOWN");
  });
});
