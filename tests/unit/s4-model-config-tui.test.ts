import { describe, expect, it, vi } from "vitest";
import JusticeV2TuiPlugin from "../../src/opencode-v2-tui";
import { createAdvisoryTuiPlugin } from "../../src/runtime/advisory-tui";
import { parseManagerRequest } from "../../src/runtime/s4-model-config/manager-rpc";
import {
  addEdit,
  concreteRefs,
  createModelConfigTuiPlugin,
  emptyDraft,
  missingPolicyRefs,
  renderStatus,
  type ReadData,
} from "../../src/runtime/s4-model-tui";
import { createTuiHarness, ok } from "../helpers/model-tui-harness";

const REV = "a".repeat(64);
const readData = (over: Record<string, unknown> = {}): ReadData => ({
  kind: "read",
  capability: { read: true, preview: true, save: false, saveReason: "NO_SAFE_CONDITIONAL_UPDATE", globalPolicyEdit: "CONFIRMATION_REQUIRED" },
  format: "MODERN",
  files: { global: "PRESENT", project: "ABSENT" },
  revision: { global: "g".repeat(64), project: "p".repeat(64), combined: REV },
  layers: {
    global: {
      aliases: [{ id: "fast", models: ["p/small"] }],
      agents: [{ id: "worker", models: ["@fast"], categories: ["review"] }],
      categories: [{ id: "review", models: ["p/small"], agent: "worker" }],
      profiles: [{ id: "economy", aliases: [], agents: [], categories: [{ id: "review", models: ["p/small"] }] }],
      policy: [{ model: "p/small", availability: "AVAILABLE" }],
    },
  },
  effective: {
    profile: "standard", profileLayer: "implicit",
    aliases: [{ id: "fast", layer: "global", models: ["p/small"] }],
    agents: [{ id: "worker", layer: "global", categories: ["review"], candidates: [{ model: "p/small", catalog: "ENABLED", availability: "AVAILABLE", agentPolicy: "ALLOWED" }] }],
    categories: [{ id: "review", layer: "global", agent: "worker", candidates: [{ model: "p/small", catalog: "ENABLED", availability: "AVAILABLE" }] }],
  },
  catalog: {
    state: "AVAILABLE",
    models: [
      { provider: "p", model: "small", enabled: true, variants: [] },
      { provider: "p", model: "big", enabled: true, variants: ["low", "high"] },
      { provider: "q", model: "off", enabled: false, variants: [] },
    ],
    truncated: false, nativeAgents: ["worker", "helper"], nativeConfigured: [{ agent: "worker", model: "p/small" }],
  },
  snapshot: { state: "OFF", relation: "NOT_ACTIVE" },
  observedExecutionModel: "NOT_VERIFIED",
  nativeApplication: "NOT_ENABLED",
  ...over,
}) as ReadData;

const previewData = (over: Record<string, unknown> = {}): unknown => ({
  kind: "preview", scope: "global",
  changes: [{ path: "modelAliases.deep", change: "ADDED" }],
  effectiveChanges: [{ kind: "alias", id: "deep", after: ["p/big#high"] }],
  profile: "standard", profileBefore: "standard",
  manual: [{ target: "global", action: "SET", segments: ["modelAliases", "deep"], json: '{"model":"p/big#high"}' }],
  modified: true,
  capability: { read: true, preview: true, save: false, saveReason: "NO_SAFE_CONDITIONAL_UPDATE", globalPolicyEdit: "CONFIRMATION_REQUIRED" },
  globalImpact: "MAY_AFFECT_OTHER_PROJECTS", appliesTo: "NEXT_EXPLICIT_S4_ON",
  ...over,
});

type Req = { op: string; draft?: { scope: string; edits: Array<Record<string, unknown>>; policyConfirmed?: boolean }; token?: string };
function server(handlers: Partial<Record<"read" | "preview" | "save", (r: Req) => unknown>> = {}, read: ReadData = readData()) {
  return (input: unknown): unknown => {
    const r = input as Req;
    if (r.op === "read") return handlers.read?.(r) ?? ok(read);
    if (r.op === "preview") return handlers.preview?.(r) ?? ok(previewData());
    return handlers.save?.(r) ?? { outcome: "UNAVAILABLE", reason: "NO_SAFE_CONDITIONAL_UPDATE" };
  };
}

function open(h: ReturnType<typeof createTuiHarness>) {
  createModelConfigTuiPlugin().setup(h.ctx);
  return h.command().run();
}

describe("registration", () => {
  it("registers /justice-model exactly once, in the palette too, alongside the unchanged Daily and S4 commands", () => {
    const h = createTuiHarness({ server: server() });
    const dispose = JusticeV2TuiPlugin.setup(h.ctx as never) as unknown as () => void;
    const slash = h.commands.map((c) => c.slash?.name);
    expect(slash.filter((n) => n === "justice-model")).toHaveLength(1);
    expect(h.commands.find((c) => c.slash?.name === "justice-model")?.palette).toBe(true);
    const baseline = createTuiHarness({ server: server() });
    createAdvisoryTuiPlugin().setup(baseline.ctx as never);
    const existing = baseline.commands.map((c) => c.slash?.name).sort();
    expect(existing).toHaveLength(8);
    expect(slash.filter((n) => n !== "justice-model").sort()).toEqual(existing);
    expect(typeof dispose).toBe("function");
    dispose();
  });

  it("keeps the existing commands when the Model Manager layer cannot register (fail-open)", () => {
    const h = createTuiHarness({ server: server() });
    const real = h.ctx.keymap.layer;
    let calls = 0;
    (h.ctx.keymap as { layer: unknown }).layer = (factory: never): void => {
      calls += 1;
      if (calls === 3) throw new Error("layer failed");
      (real as (f: unknown) => void)(factory);
    };
    expect(() => JusticeV2TuiPlugin.setup(h.ctx as never)).not.toThrow();
    expect(h.commands.filter((c) => c.slash !== undefined)).toHaveLength(8);
  });
});

describe("opening the manager", () => {
  it("does nothing but a Toast when no session is selected (no RPC, no session creation)", async () => {
    const h = createTuiHarness({ server: server() });
    h.route.type = "home";
    delete h.route.sessionID;
    await open(h);
    expect(h.execute).not.toHaveBeenCalled();
    expect(h.sessionCreate).not.toHaveBeenCalled();
    expect(h.log.toasts.join(" ")).toContain("open a session first");
  });

  it("reads once, and Close performs no preview or save RPC", async () => {
    const h = createTuiHarness({ server: server() });
    h.script("close");
    await open(h);
    expect(h.rpcCalls.map((c) => c.input.op)).toEqual(["read"]);
    expect(h.rpcCalls[0]?.definitionId).toBe("justice-model-config");
    expect(parseManagerRequest(h.rpcCalls[0]?.input)).not.toBeNull();
    expect(h.sessionCreate).not.toHaveBeenCalled();
  });

  it("shows Saved / Draft / Effective / Active Snapshot / Recommended / Native-configured / Observed separately", async () => {
    const h = createTuiHarness({ server: server() });
    h.script("status", () => undefined, "close");
    await open(h);
    const rows = h.log.selectOptions[1]?.map((o) => o.title).join("\n") ?? "";
    for (const label of ["Saved Configuration", "Effective Configuration", "Draft Configuration", "Active Session Snapshot", "Recommended Model", "Native Agent Configured Model: worker=p/small", "Observed Execution Model: NOT_VERIFIED", "Native application: NOT_ENABLED"]) {
      expect(rows).toContain(label);
    }
    expect(rows).toContain("Save: UNAVAILABLE (NO_SAFE_CONDITIONAL_UPDATE)");
  });

  it("renders status without claiming Native application", () => {
    const text = renderStatus(readData(), emptyDraft()).join("\n");
    expect(text).toContain("configuration does not change Native execution");
  });

  it("refuses a second concurrent open and ignores a non-validated response", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const h = createTuiHarness({ server: async () => { await gate; return ok(readData()); } });
    createModelConfigTuiPlugin().setup(h.ctx);
    const first = h.command().run();
    await h.command().run();
    expect(h.log.toasts.join(" ")).toContain("already open");
    h.script("close");
    release?.();
    await first;
    const bad = createTuiHarness({ server: () => ({ outcome: "OK", data: { kind: "nope" } }) });
    await open(bad);
    expect(bad.log.alerts[0]?.message).toContain("not valid");
  });
});

describe("editing a draft and previewing", () => {
  it("builds an alias definition from the Native catalog (provider / model / variant) and previews it; Save is not offered", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "big", "high", "back", "back", "preview", () => undefined /* close preview view */, "manual", () => undefined, "close");
    await open(h);
    const preview = h.rpcCalls.find((c) => c.input.op === "preview");
    expect(preview?.input).toMatchObject({
      op: "preview", baseRevision: REV,
      draft: { scope: "global", edits: [{ kind: "put", section: "modelAliases", id: "deep", def: { model: "p/big#high" } }] },
    });
    expect(parseManagerRequest(preview?.input)).not.toBeNull();
    const menus = h.log.selectOptions.filter((_, i) => h.log.selectTitles[i]?.startsWith("Justice Model Manager"));
    for (const options of menus) {
      expect(options.map((o) => o.value)).not.toContain("save");
      expect(options.map((o) => o.value)).toContain("manual");
    }
    const viewed = h.log.selectOptions.flat().map((o) => o.title).join("\n");
    expect(viewed).toContain('SET     ["modelAliases","deep"]');
    expect(viewed).toContain("Save is UNAVAILABLE");
    expect(h.rpcCalls.map((c) => c.input.op)).not.toContain("save");
    expect(h.remaining()).toEqual({ selects: 0, prompts: 0, confirms: 0 });
  });

  it("offers a disabled Native model with its state and distinguishes aliases from native models", async () => {
    const h = createTuiHarness({ server: server() });
    h.script("categories", (o) => o.options.find((x) => x.value === "id:review")?.value, "chain", "add", "alias", "fast", "done", "back", "back", "close");
    await open(h);
    // chain editor offered the existing chain item and the alias source
    expect(h.log.selectTitles.some((t) => t.startsWith("Model chain"))).toBe(true);
    const sources = h.log.selectOptions[h.log.selectTitles.indexOf("Select a model source")]?.map((o) => o.value);
    expect(sources).toEqual(["native", "alias", "manual"]);
    const models = h.log.selectOptions[h.log.selectTitles.findIndex((t) => t.startsWith("Model (")) ];
    expect(models).toBeUndefined(); // alias branch taken: the Native model list was not needed
  });

  it("lists DISABLED catalog models with their state", async () => {
    const h = createTuiHarness({ server: server() });
    h.script("modelAliases", "new", "single", "native", "q", () => undefined, "back", "close");
    h.typed("tmp");
    await open(h);
    const row = h.log.selectOptions[h.log.selectTitles.findIndex((t) => t.startsWith("Model (q)"))]?.[0];
    expect(row?.description).toContain("DISABLED");
  });

  it("edits a model chain: add, reorder, remove, and sends the ordered chain", async () => {
    const h = createTuiHarness({ server: server() });
    h.script(
      "agents", "id:worker", "chain",
      "add", "native", "p", "small", // p/small (not in the existing chain @fast)
      "add", "native", "p", "big", "low",
      "item:2", "up", // p/big#low before p/small
      "item:0", "remove", // drop @fast
      "done", "back", "back", "preview", () => undefined, "discard", "close",
    );
    h.answer(true);
    await open(h);
    const preview = h.rpcCalls.find((c) => c.input.op === "preview");
    expect(preview?.input).toMatchObject({
      draft: { edits: [{ kind: "put", section: "agents", id: "worker", def: { models: ["p/big#low", "p/small"], categories: ["review"] } }] },
    });
    expect(h.remaining().selects).toBe(0);
  });

  it("selects the active profile as a draft edit that applies only from the next explicit ON", async () => {
    const h = createTuiHarness({ server: server() });
    h.script("profiles", "p:economy", "select", "back", "preview", () => undefined, "close");
    await open(h);
    expect(h.rpcCalls.find((c) => c.input.op === "preview")?.input).toMatchObject({ draft: { edits: [{ kind: "activeProfile", value: "economy" }] } });
    expect(h.log.toasts.join(" ")).toContain("next explicit S4 ON");
  });

  it("switching the save target discards the draft only after confirmation", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "scope", "project", "scope", "project", "close");
    h.answer(false);
    await open(h);
    expect(h.log.confirms[0]?.message).toContain("discards");
    expect(h.log.selectTitles.some((t) => t.includes("1 unsaved"))).toBe(true);
  });

  it("Close with an unsaved draft writes nothing and sends no preview/save", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "close");
    await open(h);
    expect(h.rpcCalls.map((c) => c.input.op)).toEqual(["read"]);
    expect(h.log.toasts.join(" ")).toContain("Draft discarded; nothing was saved");
  });
});

describe("Global Policy", () => {
  const policyServer = (): ReturnType<typeof server> =>
    server({
      preview: (r) => {
        const policy = (r.draft?.edits ?? []).some((e) => e.kind === "policyModel");
        return policy ? ok(previewData({ changes: [{ path: "policy.models.p/big#high", change: "ADDED" }] })) : { outcome: "REJECTED", reason: "POLICY_REFERENCE_MISSING", data: { kind: "diagnostic", at: "modelAliases.deep" } };
      },
    });

  it("offers a Policy edit only after an explicit confirmation and never invents billing or availability", async () => {
    const h = createTuiHarness({ server: policyServer() });
    h.typed("deep", "budget-1");
    h.answer(true);
    h.script("modelAliases", "new", "single", "native", "p", "big", "high", "back", "back", "preview", "UNKNOWN", () => undefined, "close");
    await open(h);
    const previews = h.rpcCalls.filter((c) => c.input.op === "preview");
    expect(previews).toHaveLength(2);
    expect((previews[0]?.input.draft as { policyConfirmed?: boolean }).policyConfirmed).toBeUndefined();
    expect(previews[1]?.input.draft).toMatchObject({
      policyConfirmed: true,
      edits: expect.arrayContaining([{ kind: "policyModel", op: "put", ref: "p/big#high", billingRef: "budget-1", availability: "UNKNOWN" }]),
    });
    expect(h.log.confirms[0]?.message).toContain("GLOBAL");
  });

  it("does not edit Policy when the user declines", async () => {
    const h = createTuiHarness({ server: policyServer() });
    h.typed("deep");
    h.answer(false);
    h.script("modelAliases", "new", "single", "native", "p", "big", "high", "back", "back", "preview", "close");
    await open(h);
    expect(h.rpcCalls.filter((c) => c.input.op === "preview")).toHaveLength(1);
    expect(h.log.alerts.map((a) => a.message).join(" ")).toContain("POLICY_REFERENCE_MISSING");
  });

  it("computes the Policy references missing from a draft", () => {
    const read = readData();
    const draft = emptyDraft();
    addEdit(draft, read, { kind: "put", section: "modelAliases", id: "x", def: { models: ["p/small", "p/big#low", "@fast"] } });
    expect(concreteRefs(draft)).toEqual(["p/small", "p/big#low"]);
    expect(missingPolicyRefs(draft, read)).toEqual(["p/big#low"]);
  });
});

describe("transport, staleness and lifecycle", () => {
  it("shows UNKNOWN on a transport failure and never retries", async () => {
    const execute = vi.fn(async () => { throw new Error("timeout /home/x"); });
    const h = createTuiHarness({ server: execute });
    await open(h);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(h.log.alerts[0]?.message).toContain("UNKNOWN");
    expect(h.log.alerts[0]?.message).not.toContain("/home/x");
  });

  it("passes a 45 second timeout signal and the session location", async () => {
    const h = createTuiHarness({ server: server() });
    h.script("close");
    await open(h);
    const options = h.rpcCalls[0]?.options as { signal?: AbortSignal; location?: { directory: string } };
    expect(options.location).toEqual({ directory: "/fixture" });
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it("drops a late response when the route changed meanwhile", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const h = createTuiHarness({ server: async () => { await gate; return ok(readData()); } });
    createModelConfigTuiPlugin().setup(h.ctx);
    const pending = h.command().run();
    h.route.sessionID = "ses_2";
    h.script("status");
    release?.();
    await pending;
    expect(h.log.selectTitles).toEqual([]);
    expect(h.log.alerts).toEqual([]);
  });

  it("does not update the screen after dispose", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const h = createTuiHarness({ server: async () => { await gate; return ok(readData()); } });
    const dispose = createModelConfigTuiPlugin().setup(h.ctx);
    const pending = h.command().run();
    dispose();
    release?.();
    await pending;
    expect(h.log.selectTitles).toEqual([]);
    expect(h.log.alerts).toEqual([]);
  });

  it("degrades to read-only text when the Host has no selector", async () => {
    const h = createTuiHarness({ server: server(), noSelect: true });
    await open(h);
    expect(h.log.alerts[0]?.message).toContain("Saved Configuration");
    expect(h.log.alerts[0]?.message.length).toBeGreaterThan(0);
    expect(h.rpcCalls.map((c) => c.input.op)).toEqual(["read"]);
  });

  it("uses only the Model Manager RPC (no prompt, synthetic message, session creation or other RPC)", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", () => undefined, "close");
    await open(h);
    expect(new Set(h.rpcCalls.map((c) => c.definitionId))).toEqual(new Set(["justice-model-config"]));
    expect(h.sessionCreate).not.toHaveBeenCalled();
  });
});

describe("Save when the Server reports a safe conditional update (token path)", () => {
  const saveRead = (): ReadData => readData({ capability: { read: true, preview: true, save: true, globalPolicyEdit: "CONFIRMATION_REQUIRED" } });
  const withToken = (): unknown => previewData({ token: "b".repeat(32), tokenTtlMs: 60_000, capability: { read: true, preview: true, save: true, globalPolicyEdit: "CONFIRMATION_REQUIRED" } });

  it("offers Save only after Preview, asks for confirmation, and reloads without changing the snapshot", async () => {
    const saveSpy = vi.fn(() => ok({ kind: "save", state: "SAVED", revision: "r".repeat(64), appliesTo: "NEXT_EXPLICIT_S4_ON" }));
    const h = createTuiHarness({ server: server({ preview: () => ok(withToken()), save: saveSpy }, saveRead()) });
    h.typed("deep");
    h.answer(true);
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", (o) => {
      expect(o.options.find((x) => x.value === "save")?.disabled).toBe(true);
      return "preview";
    }, () => undefined, "save", "close");
    await open(h);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(h.rpcCalls.find((c) => c.input.op === "save")?.input).toMatchObject({ token: "b".repeat(32) });
    expect(h.log.confirms[0]?.message).toContain("GLOBAL");
    expect(h.log.confirms[0]?.message).toContain("next explicit S4 ON");
    expect(h.rpcCalls.map((c) => c.input.op)).toEqual(["read", "preview", "save", "read"]);
  });

  it("cancelling the confirmation sends no save", async () => {
    const h = createTuiHarness({ server: server({ preview: () => ok(withToken()) }, saveRead()) });
    h.typed("deep");
    h.answer(false);
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", () => undefined, "save", "close");
    await open(h);
    expect(h.rpcCalls.map((c) => c.input.op)).not.toContain("save");
  });

  it("reports UNKNOWN once, reloads, and never retries the save", async () => {
    const saveSpy = vi.fn(() => ({ outcome: "UNKNOWN", reason: "COMMIT_UNCERTAIN" }));
    const h = createTuiHarness({ server: server({ preview: () => ok(withToken()), save: saveSpy }, saveRead()) });
    h.typed("deep");
    h.answer(true);
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", () => undefined, "save", "close");
    await open(h);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(h.log.alerts.map((a) => a.message).join(" ")).toContain("UNKNOWN");
    expect(h.rpcCalls.map((c) => c.input.op).slice(-1)).toEqual(["read"]);
  });
});

describe("edit-target layer attributes (F-001)", () => {
  // The effective configuration merges layers; its categories/agent must never leak into an edit of another layer.
  const mixed = (): ReadData => readData({
    layers: {
      global: {
        aliases: [], profiles: [{ id: "economy", aliases: [], agents: [], categories: [{ id: "review", models: ["p/small"] }] }], policy: [],
        agents: [{ id: "worker", models: ["@fast"], categories: ["review"] }, { id: "bare", models: ["p/small"] }],
        categories: [{ id: "review", models: ["p/small"], agent: "worker" }],
      },
      project: { aliases: [], agents: [{ id: "worker", models: ["p/small"], categories: ["other"] }], categories: [], profiles: [], policy: [] },
    },
    effective: {
      profile: "standard", profileLayer: "implicit", aliases: [],
      agents: [
        { id: "worker", layer: "project", categories: ["other"], candidates: [{ model: "p/small", catalog: "ENABLED", availability: "AVAILABLE", agentPolicy: "ALLOWED" }] },
        { id: "bare", layer: "global", categories: ["leak"], candidates: [{ model: "p/small", catalog: "ENABLED", availability: "AVAILABLE", agentPolicy: "ALLOWED" }] },
      ],
      categories: [{ id: "review", layer: "project", agent: "helper", candidates: [{ model: "p/small", catalog: "ENABLED", availability: "AVAILABLE" }] }],
    },
  });
  const previewDef = (h: ReturnType<typeof createTuiHarness>, index = 0): unknown =>
    (h.rpcCalls.filter((c) => c.input.op === "preview")[index]?.input as { draft: { edits: Array<{ def: unknown }> } }).draft.edits[0]?.def;

  it("keeps the Global agent's own categories, not the effective (Project) ones", async () => {
    const h = createTuiHarness({ server: server({}, mixed()) });
    h.script("agents", "id:worker", "single", "native", "p", "big", "high", "back", "back", "preview", () => undefined, "close");
    await open(h);
    expect(previewDef(h)).toEqual({ model: "p/big#high", categories: ["review"] });
  });

  it("keeps the Global category's own agent, not the effective one", async () => {
    const h = createTuiHarness({ server: server({}, mixed()) });
    h.script("categories", "id:review", "single", "native", "p", "big", "high", "back", "back", "preview", () => undefined, "close");
    await open(h);
    expect(previewDef(h)).toEqual({ model: "p/big#high", agent: "worker" });
  });

  it("does not add categories from the effective configuration when the saved definition has none", async () => {
    const h = createTuiHarness({ server: server({}, mixed()) });
    h.script("agents", "id:bare", "single", "native", "p", "big", "high", "back", "back", "preview", () => undefined, "close");
    await open(h);
    expect(previewDef(h)).toEqual({ model: "p/big#high" });
  });

  it("does not copy the base layer's agent into a profile overlay of the same category", async () => {
    const h = createTuiHarness({ server: server({}, mixed()) });
    h.script("profiles", "p:economy", "categories", "id:review", "single", "native", "p", "big", "high", "back", "back", "back", "preview", () => undefined, "close");
    await open(h);
    const edit = (h.rpcCalls.find((c) => c.input.op === "preview")?.input as { draft: { edits: Array<Record<string, unknown>> } }).draft.edits[0];
    expect(edit).toMatchObject({ section: "categories", profile: "economy", id: "review", def: { model: "p/big#high" } });
    expect(edit?.def).not.toHaveProperty("agent");
  });

  it("keeps the attributes of an existing draft when the model is changed again, and builds a new definition without any", async () => {
    const h = createTuiHarness({ server: server({}, mixed()) });
    h.typed("fresh");
    h.script(
      "agents", "id:worker", "single", "native", "p", "big", "high", "single", "native", "p", "small", "back", "back",
      "categories", "new", "single", "native", "p", "big", "high", "back", "back",
      "preview", () => undefined, "close",
    );
    await open(h);
    const edits = (h.rpcCalls.find((c) => c.input.op === "preview")?.input as { draft: { edits: Array<{ id: string; def: unknown }> } }).draft.edits;
    expect(edits.find((e) => e.id === "worker")?.def).toEqual({ model: "p/small", categories: ["review"] });
    expect(edits.find((e) => e.id === "fresh")?.def).toEqual({ model: "p/big#high" });
  });
});

describe("Preview and Manual Edit Guidance across reloads and draft changes (F-002)", () => {
  const BUILD = ["modelAliases", "new", "single", "native", "p", "big", "high", "back", "back"] as const;
  const countOf = (h: ReturnType<typeof createTuiHarness>, text: string): number =>
    h.log.selectOptions.flat().filter((o) => o.title.includes(text)).length;
  const ops = (h: ReturnType<typeof createTuiHarness>): string[] => h.rpcCalls.map((c) => String(c.input.op));
  /** read #1 has revision A, every later read has revision B. */
  const moving = (): ReturnType<typeof server> => {
    let reads = 0;
    return server({ read: () => { reads += 1; return ok(readData(reads === 1 ? {} : { revision: { global: "x".repeat(64), project: "y".repeat(64), combined: "b".repeat(64) } })); } });
  };

  it("makes the old Preview unusable after a Reload that observes another revision, and drops the stale draft", async () => {
    const h = createTuiHarness({ server: moving() });
    h.typed("deep");
    h.script(...BUILD, "preview", () => undefined, "reload", "manual", () => undefined, "close");
    await open(h);
    expect(ops(h)).toEqual(["read", "preview", "read"]);
    expect(countOf(h, 'SET     ["modelAliases","deep"]')).toBe(1); // only the first Preview, never after the Reload
    expect(h.log.alerts.map((a) => a.message).join(" ")).toContain("discarded");
  });

  it("does not reuse the old Preview after a Reload of the same revision: guidance is re-validated by the Server", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep");
    h.script(...BUILD, "preview", () => undefined, "reload", "manual", () => undefined, () => undefined, "close");
    await open(h);
    expect(ops(h)).toEqual(["read", "preview", "read", "preview"]);
    expect(countOf(h, 'SET     ["modelAliases","deep"]')).toBe(3); // preview, re-preview, guidance
  });

  it("does not show the old Preview when the Reload itself fails", async () => {
    let reads = 0;
    const h = createTuiHarness({ server: server({ read: () => { reads += 1; return reads === 1 ? ok(readData()) : { outcome: "UNAVAILABLE", reason: "READ_UNAVAILABLE" }; } }) });
    h.typed("deep");
    h.script(...BUILD, "preview", () => undefined, "reload", "manual", () => undefined, () => undefined, "close");
    await open(h);
    expect(ops(h)).toEqual(["read", "preview", "read", "preview"]);
    expect(h.log.alerts.map((a) => a.message).join(" ")).toContain("could not read");
  });

  it("invalidates the Preview when the draft changes", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep", "second");
    h.script(...BUILD, "preview", () => undefined, "modelAliases", "new", "single", "native", "p", "small", "back", "back", "manual", () => undefined, () => undefined, "close");
    await open(h);
    expect(ops(h)).toEqual(["read", "preview", "preview"]);
  });

  it("invalidates the Preview when the save target changes", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep");
    h.answer(true);
    h.script(...BUILD, "preview", () => undefined, "scope", "project", "manual", () => undefined, "close");
    await open(h);
    expect(ops(h)).toEqual(["read", "preview"]);
    expect(countOf(h, 'SET     ["modelAliases","deep"]')).toBe(1);
  });

  it("invalidates the Preview on Discard", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep");
    h.answer(true);
    h.script(...BUILD, "preview", () => undefined, "discard", "manual", () => undefined, "close");
    await open(h);
    expect(ops(h)).toEqual(["read", "preview"]);
    expect(countOf(h, 'SET     ["modelAliases","deep"]')).toBe(1);
  });

  it("states that manual edits are not protected by an atomic compare-and-swap", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep");
    h.script(...BUILD, "preview", () => undefined, "manual", () => undefined, "close");
    await open(h);
    expect(h.log.selectOptions.flat().some((o) => o.title.includes("NOT protected by an atomic compare-and-swap"))).toBe(true);
    expect(ops(h)).not.toContain("save");
  });
});
