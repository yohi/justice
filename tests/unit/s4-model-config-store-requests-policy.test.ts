import { describe, expect, it } from "vitest";
import { parse } from "jsonc-parser";
import type { NativeSnapshot } from "../../src/core/s4-model-config/compile";
import type { ConfigReadPort, ReadResult } from "../../src/runtime/s4-model-config/loader";
import { parseConcreteRefBounded } from "../../src/runtime/s4-model-config/model-ref";
import {
  createModelConfigStore,
  parseDraft,
  type ConfigEdit,
  type ModelConfigDraft,
  type ModelConfigStore,
  type PreviewResult,
} from "../../src/runtime/s4-model-config/store";

const enc = (text: string): ReadResult => ({ kind: "present", bytes: new TextEncoder().encode(text) });
const dec = (bytes: Uint8Array): string => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
const entry = (availability = "AVAILABLE"): string => `{ "billingRef": "budget", "availability": "${availability}" }`;

const GLOBAL = [
  "// leading comment",
  "{",
  '  "schemaVersion": 1, // keep this comment',
  '  "agents": { "worker": { "model": "p/small", "categories": ["review"] } },',
  '  "categories": { "review": { "model": "p/small" } },',
  '  "requests": { "r1": { "agent": "worker" } },',
  `  "policy": { "models": { "p/small": ${entry()}, "p/big": ${entry()} } },`,
  "}",
  "",
].join("\n");

const NATIVE: NativeSnapshot = {
  nativeAgents: new Set(["worker", "helper"]),
  catalog: [
    { provider: "p", model: "small", enabled: true },
    { provider: "p", model: "big", enabled: true },
  ],
  nativeModels: new Map(),
};

function storeOver(files: { global?: ReadResult; project?: ReadResult }): ModelConfigStore {
  const port: ConfigReadPort = { read: async (scope) => (scope === "global" ? files.global : files.project) ?? { kind: "absent" } };
  return createModelConfigStore({ configPort: port, parseConcrete: async () => parseConcreteRefBounded, readNative: async () => NATIVE });
}
async function revisionOf(store: ModelConfigStore): Promise<string> {
  const o = await store.observe(false);
  if (o.revision === undefined) throw new Error("no revision");
  return o.revision.combined;
}
const preview = async (store: ModelConfigStore, draft: ModelConfigDraft): Promise<PreviewResult> =>
  store.preview(draft, await revisionOf(store), false);
const draftOf = (edits: ConfigEdit[], extra: Partial<ModelConfigDraft> = {}): ModelConfigDraft => ({ scope: "global", edits, ...extra });

describe("Draft vocabulary: requests and agent policy", () => {
  it("accepts request and agent-policy edits", () => {
    expect(parseDraft(draftOf([{ kind: "request", op: "put", id: "r2", def: { agent: "worker", allowFallback: false } }]))).not.toBeNull();
    expect(parseDraft(draftOf([{ kind: "request", op: "remove", id: "r1" }]))).not.toBeNull();
    expect(parseDraft(draftOf([{ kind: "policyAgent", op: "put", agent: "worker", models: ["p/small"], categories: ["review"] }]))).not.toBeNull();
    expect(parseDraft(draftOf([{ kind: "policyAgent", op: "remove", agent: "worker" }]))).not.toBeNull();
  });

  it.each([
    ["a Profile on a request (requests never live in an overlay)", draftOf([{ kind: "request", op: "put", id: "r2", profile: "eco", def: { agent: "w" } } as unknown as ConfigEdit])],
    ["a request section on a generic put", draftOf([{ kind: "put", section: "requests", id: "r2", def: { agent: "w" } } as unknown as ConfigEdit])],
    ["a request put without a definition", draftOf([{ kind: "request", op: "put", id: "r2" } as unknown as ConfigEdit])],
    ["an oversize request definition", draftOf([{ kind: "request", op: "put", id: "r2", def: { explicit: "p/" + "m".repeat(9000) } }])],
    ["a reserved request id", draftOf([{ kind: "request", op: "remove", id: "constructor" }])],
    ["an agent allowance with a path", draftOf([{ kind: "policyAgent", op: "put", agent: "w", models: [], path: "/x" } as unknown as ConfigEdit])],
    ["an agent allowance with an invalid category id", draftOf([{ kind: "policyAgent", op: "put", agent: "w", models: [], categories: ["bad id"] }])],
    ["a billing reference on an agent allowance", draftOf([{ kind: "policyAgent", op: "put", agent: "w", models: [], billingRef: "x" } as unknown as ConfigEdit])],
  ])("rejects %s", (_name, draft) => {
    expect(parseDraft(draft)).toBeNull();
  });
});

describe("store.preview — requests", () => {
  it("adds a request while keeping comments and every byte outside the edit", async () => {
    const store = storeOver({ global: enc(GLOBAL) });
    const result = await preview(store, draftOf([{ kind: "request", op: "put", id: "r2", def: { category: "review", allowFallback: true } }]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const text = dec(result.value.after);
    expect(text).toContain("// leading comment");
    expect(text).toContain("// keep this comment");
    expect(parse(text).requests).toEqual({ r1: { agent: "worker" }, r2: { category: "review", allowFallback: true } });
    expect(result.value.manual).toEqual([expect.objectContaining({ action: "SET", segments: ["requests", "r2"] })]);
  });

  it("replaces a request as a whole definition", async () => {
    const store = storeOver({ global: enc(GLOBAL) });
    const result = await preview(store, draftOf([{ kind: "request", op: "put", id: "r1", def: { category: "review" } }]));
    expect(result.ok && parse(dec(result.value.after)).requests).toEqual({ r1: { category: "review" } });
  });

  it("rejects a request with neither an agent nor a category through the existing schema", async () => {
    const store = storeOver({ global: enc(GLOBAL) });
    const result = await preview(store, draftOf([{ kind: "request", op: "put", id: "r2", def: { allowFallback: true } }]));
    expect(result).toMatchObject({ ok: false, reason: "INVALID_SCHEMA" });
  });

  it("keeps the 16 request limit", async () => {
    const edits: ConfigEdit[] = Array.from({ length: 16 }, (_, i) => ({ kind: "request", op: "put", id: `extra-${i}`, def: { agent: "worker" } }));
    const store = storeOver({ global: enc(GLOBAL) });
    expect(await preview(store, draftOf(edits))).toMatchObject({ ok: false, reason: "LIMIT_EXCEEDED", at: "requests" });
  });

  it("reports the removal of the last request as the missing-requests problem with its key path (UX-04)", async () => {
    const store = storeOver({ global: enc(GLOBAL) });
    expect(await preview(store, draftOf([{ kind: "request", op: "remove", id: "r1" }]))).toMatchObject({ ok: false, reason: "INVALID_SCHEMA", at: "requests" });
  });

  it("removing a request that does not exist is rejected, not ignored", async () => {
    const store = storeOver({ global: enc(GLOBAL) });
    expect(await preview(store, draftOf([{ kind: "request", op: "remove", id: "nope" }]))).toMatchObject({ ok: false, reason: "TARGET_NOT_FOUND" });
  });

  it("a Project request overrides a Global one by id and never edits Global", async () => {
    const store = storeOver({ global: enc(GLOBAL) });
    const result = await preview(store, { scope: "project", edits: [{ kind: "request", op: "put", id: "r1", def: { category: "review" } }] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.scope).toBe("project");
    expect(parse(dec(result.value.after)).requests).toEqual({ r1: { category: "review" } });
  });
});

describe("store.preview — first configuration (NONE) builds a valid Draft (UX-02)", () => {
  const minimal: ConfigEdit[] = [
    { kind: "put", section: "agents", id: "worker", def: { model: "p/small" } },
    { kind: "request", op: "put", id: "daily", def: { agent: "worker" } },
    { kind: "policyModel", op: "put", ref: "p/small", billingRef: "budget", availability: "UNKNOWN" },
  ];

  it("creates a file from the base document and passes the Compiler", async () => {
    const store = storeOver({});
    const result = await preview(store, draftOf(minimal, { policyConfirmed: true }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.compilerValidation).toBe("COMPILED");
    expect(parse(dec(result.value.after))).toEqual({
      schemaVersion: 1,
      agents: { worker: { model: "p/small" } },
      requests: { daily: { agent: "worker" } },
      policy: { models: { "p/small": { billingRef: "budget", availability: "UNKNOWN" } } },
    });
  });

  it("without any request the Draft is not valid and the missing key path is reported (the observed INVALID_SCHEMA)", async () => {
    const store = storeOver({});
    const result = await preview(store, draftOf([{ kind: "put", section: "modelAliases", id: "fast", def: { model: "p/small" } }]));
    expect(result).toMatchObject({ ok: false, reason: "INVALID_SCHEMA", at: "requests" });
  });

  it("an alias that is not defined is reported with its path", async () => {
    const store = storeOver({});
    const edits: ConfigEdit[] = [
      { kind: "put", section: "agents", id: "worker", def: { model: "@missing" } },
      { kind: "request", op: "put", id: "daily", def: { agent: "worker" } },
    ];
    expect(await preview(store, draftOf(edits))).toMatchObject({ ok: false, reason: "UNKNOWN_ALIAS", at: "agents.worker" });
  });

  it("a model outside the Native catalog is not treated as available", async () => {
    const store = storeOver({});
    const edits: ConfigEdit[] = [
      { kind: "put", section: "agents", id: "worker", def: { model: "p/ghost" } },
      { kind: "request", op: "put", id: "daily", def: { agent: "worker" } },
      { kind: "policyModel", op: "put", ref: "p/ghost", billingRef: "budget", availability: "UNKNOWN" },
    ];
    const result = await preview(store, draftOf(edits, { policyConfirmed: true }));
    // Whatever the Compiler decides, an unknown catalog model is never reported as a clean pass with AVAILABLE data.
    if (result.ok) expect(dec(result.value.after)).not.toContain('"AVAILABLE"');
  });

  it("does not overwrite: a Draft for an existing file is applied as range edits on that file only", async () => {
    const store = storeOver({ global: enc(GLOBAL) });
    const result = await preview(store, draftOf(minimal.slice(0, 2)));
    expect(result.ok).toBe(true);
    if (result.ok) expect(dec(result.value.after)).toContain("// leading comment");
  });
});

describe("store.preview — agent allowances in Global Policy (UX-03)", () => {
  const allowance: ConfigEdit = { kind: "policyAgent", op: "put", agent: "worker", models: ["p/small"], categories: ["review"] };

  it("needs the explicit confirmation and the Global scope, like model policy", async () => {
    const store = storeOver({ global: enc(GLOBAL) });
    expect(await preview(store, draftOf([allowance]))).toMatchObject({ ok: false, reason: "POLICY_CONFIRMATION_REQUIRED" });
    expect(await preview(store, { scope: "project", edits: [allowance], policyConfirmed: true })).toMatchObject({ ok: false, reason: "POLICY_SCOPE_INVALID" });
  });

  it("adds the allowance when confirmed and keeps billing references out of the manual step", async () => {
    const store = storeOver({ global: enc(GLOBAL) });
    const result = await preview(store, draftOf([allowance], { policyConfirmed: true }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(parse(dec(result.value.after)).policy.agents).toEqual({ worker: { models: ["p/small"], categories: ["review"] } });
    expect(JSON.stringify(result.value.manual)).not.toContain("billingRef");
    expect(JSON.stringify(result.value.manual)).not.toContain("budget");
  });

  it("does not create Policy for a model the allowance names: POLICY_REFERENCE_MISSING with the path", async () => {
    const store = storeOver({ global: enc(GLOBAL) });
    const edit: ConfigEdit = { kind: "policyAgent", op: "put", agent: "worker", models: ["p/unlisted"] };
    expect(await preview(store, draftOf([edit], { policyConfirmed: true }))).toMatchObject({ ok: false, reason: "POLICY_REFERENCE_MISSING", at: "policy.agents.worker.models" });
  });

  it("an allowance naming an undefined Category is a structure error with the path", async () => {
    const store = storeOver({ global: enc(GLOBAL) });
    const edit: ConfigEdit = { kind: "policyAgent", op: "put", agent: "worker", models: ["p/small"], categories: ["ghost"] };
    expect(await preview(store, draftOf([edit], { policyConfirmed: true }))).toMatchObject({ ok: false, reason: "STRUCTURE_INVALID" });
  });

  it("removes an allowance; removing a missing one is rejected", async () => {
    const withAllowance = GLOBAL.replace('"policy": {', '"policy": { "agents": { "worker": { "models": ["p/small"] } },');
    const store = storeOver({ global: enc(withAllowance) });
    const removed = await preview(store, draftOf([{ kind: "policyAgent", op: "remove", agent: "worker" }], { policyConfirmed: true }));
    // Removal is a pure deletion of that one key (the now-empty map stays, as for every other removal).
    expect(removed.ok && parse(dec(removed.value.after)).policy.agents).toEqual({});
    const missing = await preview(store, draftOf([{ kind: "policyAgent", op: "remove", agent: "ghost" }], { policyConfirmed: true }));
    expect(missing).toMatchObject({ ok: false, reason: "TARGET_NOT_FOUND" });
  });
});

describe("store.observe — the effective failure keeps its key path", () => {
  it("reports `requests` for a configuration without requests", async () => {
    const noRequests = GLOBAL.replace('  "requests": { "r1": { "agent": "worker" } },\n', "");
    const observed = await storeOver({ global: enc(noRequests) }).observe(false);
    expect(observed.format).toBe("MODERN");
    expect(observed.effectiveReason).toBe("INVALID_SCHEMA");
    expect(observed.effectiveAt).toBe("requests");
  });
});
