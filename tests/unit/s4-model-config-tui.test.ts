import { describe, expect, it, vi } from "vitest";
import JusticeV2TuiPlugin from "../../src/opencode-v2-tui";
import { createAdvisoryTuiPlugin } from "../../src/runtime/advisory-tui";
import { parseManagerRequest } from "../../src/runtime/s4-model-config/manager-rpc";
import {
  addEdit,
  aliasIds,
  concreteRefs,
  createModelConfigTuiPlugin,
  emptyDraft,
  missingPolicyRefs,
  renderManual,
  renderPreview,
  renderStatus,
  type Draft,
  type PreviewData,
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
      requests: [{ id: "daily", agent: "worker", category: "review" }],
      profiles: [{ id: "economy", aliases: [], agents: [], categories: [{ id: "review", models: ["p/small"] }] }],
      policy: [{ model: "p/small", availability: "AVAILABLE" }],
      policyAgents: [{ agent: "worker", models: ["p/small"], categories: ["review"] }],
    },
  },
  effective: {
    profile: "standard", profileLayer: "implicit",
    aliases: [{ id: "fast", layer: "global", models: ["p/small"] }],
    agents: [{ id: "worker", layer: "global", categories: ["review"], candidates: [{ model: "p/small", catalog: "ENABLED", availability: "AVAILABLE", agentPolicy: "ALLOWED" }] }],
    categories: [{ id: "review", layer: "global", agent: "worker", candidates: [{ model: "p/small", catalog: "ENABLED", availability: "AVAILABLE" }] }],
    requests: [{ id: "daily", layer: "global", agent: "worker", category: "review" }],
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
  compilerValidation: "COMPILED",
  changes: [{ path: "modelAliases.deep", change: "ADDED" }],
  effectiveChanges: [{ kind: "alias", id: "deep", after: ["p/big#high"] }],
  profile: "standard", profileBefore: "standard",
  manual: [{ target: "global", action: "SET", segments: ["modelAliases", "deep"], json: '{"model":"p/big#high"}' }],
  modified: true,
  capability: { read: true, preview: true, save: false, saveReason: "NO_SAFE_CONDITIONAL_UPDATE", globalPolicyEdit: "CONFIRMATION_REQUIRED" },
  globalImpact: "MAY_AFFECT_OTHER_PROJECTS", appliesTo: "NEXT_EXPLICIT_S4_ON",
  ...over,
});

describe("aliasIds", () => {
  const definitions = (ids: readonly string[]) => ids.map((id) => ({ id, models: ["p/small"] }));
  const layer = (aliases: readonly string[], profileAliases: readonly string[]) => ({
    aliases: definitions(aliases),
    agents: [],
    categories: [],
    profiles: [{ id: "economy", aliases: definitions(profileAliases), agents: [], categories: [] }],
    policy: [],
  });

  it("applies Global base and selected-profile draft edits without including Project aliases", () => {
    const read = readData({
      layers: {
        global: layer(["fast", "spare"], ["globalOverlay"]),
        project: layer(["projectOnly"], ["projectOverlay"]),
      },
    });
    const draft: Draft = {
      scope: "global",
      policyConfirmed: false,
      edits: [
        { kind: "remove", section: "modelAliases", id: "fast" },
        { kind: "put", section: "modelAliases", id: "newGlobal", def: { model: "p/small" } },
        { kind: "put", section: "modelAliases", id: "newOverlay", profile: "economy", def: { model: "p/small" } },
      ],
    };

    expect(aliasIds(read, draft, "economy")).toEqual(["globalOverlay", "newGlobal", "newOverlay", "spare"]);
    expect(aliasIds(read, draft, undefined)).toEqual(["newGlobal", "spare"]);
  });

  it("includes aliases from an unsaved Global profile", () => {
    const read = readData({ layers: { global: layer([], []), project: undefined } });
    const draft: Draft = {
      scope: "global",
      policyConfirmed: false,
      edits: [
        { kind: "put", section: "categories", id: "new-profile-marker", profile: "new-profile", def: { models: ["p/small"] } },
        { kind: "put", section: "modelAliases", id: "draftAlias", profile: "new-profile", def: { model: "p/small" } },
      ],
    };

    expect(aliasIds(read, draft, "new-profile")).toEqual(["draftAlias"]);
  });

  it("uses the Project profile overlay when both layers define the selected profile", () => {
    const read = readData({
      layers: {
        global: layer(["globalAlias"], ["globalOverlay"]),
        project: layer(["projectAlias"], ["projectOverlay"]),
      },
    });
    const draft: Draft = {
      scope: "project",
      policyConfirmed: false,
      edits: [
        { kind: "remove", section: "modelAliases", id: "projectAlias" },
        { kind: "put", section: "modelAliases", id: "newProject", def: { model: "p/small" } },
        { kind: "remove", section: "modelAliases", id: "projectOverlay", profile: "economy" },
        { kind: "put", section: "modelAliases", id: "newProjectOverlay", profile: "economy", def: { model: "p/small" } },
      ],
    };

    expect(aliasIds(read, draft, "economy")).toEqual(["globalAlias", "newProject", "newProjectOverlay"]);
  });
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
    expect(existing).toHaveLength(11);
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
      if (calls === 4) throw new Error("layer failed");
      (real as (f: unknown) => void)(factory);
    };
    expect(() => JusticeV2TuiPlugin.setup(h.ctx as never)).not.toThrow();
    expect(h.commands.filter((c) => c.slash !== undefined)).toHaveLength(11);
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

  it("fails open when the session location is missing", async () => {
    const h = createTuiHarness({ server: server() });
    h.location.directory = "";
    await open(h);
    expect(h.execute).not.toHaveBeenCalled();
    expect(h.log.toasts.join(" ")).toContain("Model Manager is unavailable");
  });

  it("does not open after the plugin has been disposed", async () => {
    const h = createTuiHarness({ server: server() });
    const dispose = createModelConfigTuiPlugin().setup(h.ctx);
    dispose();
    await h.command().run();
    expect(h.execute).not.toHaveBeenCalled();
    expect(h.log.selectTitles).toEqual([]);
  });

  it("does not display a result if the route becomes unavailable during the read", async () => {
    const h = createTuiHarness({ server: server() });
    const router = h.ctx.ui.router as { current: () => { type: string; sessionID?: string } };
    let reads = 0;
    router.current = () => {
      reads += 1;
      if (reads > 1) throw new Error("route unavailable");
      return { type: "session", sessionID: "ses_1" };
    };
    await open(h);
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
    expect(h.log.selectTitles).toEqual([]);
    expect(h.log.alerts).toEqual([]);
  });

  it("fails open when a Host prompt throws while the Native catalog is unavailable", async () => {
    const base = readData();
    const unavailable = readData({ catalog: { ...base.catalog, state: "UNAVAILABLE", models: [] } });
    const h = createTuiHarness({ server: server({}, unavailable) });
    const dialog = h.ctx.ui.dialog as { prompt?: (options: { title: string }) => Promise<string | undefined> };
    let promptCalls = 0;
    dialog.prompt = async () => {
      promptCalls += 1;
      if (promptCalls === 1) return "temporary";
      throw new Error("prompt unavailable");
    };
    h.script("modelAliases", "new", "single", "native", "back", "back", "close");
    await open(h);
    expect(promptCalls).toBe(2);
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
    expect(h.log.alerts).toEqual([]);
    expect(h.remaining().selects).toBe(0);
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
    h.script("status", "close");
    await open(h);
    const rows = h.viewed();
    for (const label of ["Saved Configuration", "Effective Configuration", "Draft Configuration", "Active Session Snapshot", "Recommended Model", "Native Agent Configured Model: worker=p/small", "Observed Execution Model: NOT_VERIFIED", "Native application: NOT_ENABLED"]) {
      expect(rows).toContain(label);
    }
    expect(rows).toContain("Save: UNAVAILABLE (NO_SAFE_CONDITIONAL_UPDATE)");
  });

  it("renders status without claiming Native application", () => {
    const text = renderStatus(readData(), emptyDraft()).join("\n");
    expect(text).toContain("configuration does not change Native execution");
  });

  it("renders unavailable status and every manual-instruction form safely", () => {
    const base = readData();
    const status = renderStatus(readData({
      format: "UNAVAILABLE",
      formatReason: "READ_UNAVAILABLE",
      formatAt: "project.modelAliases",
      revision: undefined,
      effective: undefined,
      effectiveReason: "READ_UNAVAILABLE",
      catalog: { ...base.catalog, nativeConfigured: [] },
      snapshot: { state: "OFF", relation: "NOT_ACTIVE" },
      capability: { ...base.capability, save: true, saveReason: undefined },
    }), emptyDraft("project")).join("\n");
    expect(status).toContain("format: UNAVAILABLE (READ_UNAVAILABLE at project.modelAliases)");
    expect(status).toContain("revision: UNKNOWN (global UNKNOWN, project UNKNOWN)");
    expect(status).toContain("Effective Configuration: NOT AVAILABLE (READ_UNAVAILABLE)");
    expect(status).toContain("Active Session Snapshot: OFF (NOT_ACTIVE)");
    expect(status).toContain("Native Agent Configured Model: NOT_CONFIGURED / UNKNOWN");
    expect(status).toContain("Save: available");

    const preview = previewData({
      scope: "project",
      modified: false,
      effectiveChanges: [],
      globalImpact: "PROJECT_ONLY",
      manual: [
        { target: "project", action: "REMOVE", segments: ["agents", "worker"], omittedKeys: ["billingRef"] },
        { target: "project", action: "SET", segments: ["agents", "helper"], incomplete: true, omittedKeys: ["billingRef"] },
        { target: "project", action: "SET", segments: ["modelAliases", "fast"] },
        { target: "project", action: "SET", segments: ["categories", "review"], json: "{}" },
      ],
    }) as PreviewData;
    const instructions = renderPreview(preview).join("\n");
    expect(instructions).toContain("Project <project root>/.opencode/justice.jsonc (no byte change)");
    expect(instructions).toContain("  (none)");
    expect(instructions).toContain("Impact: this project only.");
    expect(instructions).toContain('REMOVE  ["agents","worker"]');
    expect(instructions).toContain("value too large to show completely");
    expect(instructions).toContain('SET     ["categories","review"] = {}');
    expect(instructions.match(/billingRef is not displayed/g)).toHaveLength(2);
  });

  it("covers missing layers, profile overlays, and policy references in draft helpers", () => {
    const read = readData();
    const profileDraft = emptyDraft("global");
    profileDraft.edits.push({
      kind: "put", section: "modelAliases", id: "temporary", profile: "missing-profile", def: { model: "p/small" },
    });
    addEdit(profileDraft, read, {
      kind: "remove", section: "modelAliases", id: "temporary", profile: "missing-profile",
    });
    expect(profileDraft.edits).toEqual([]);

    const absentLayerDraft = emptyDraft("project");
    absentLayerDraft.edits.push({ kind: "put", section: "modelAliases", id: "temporary", def: { model: "p/small" } });
    addEdit(absentLayerDraft, readData({ layers: {} }), {
      kind: "remove", section: "modelAliases", id: "temporary",
    });
    expect(absentLayerDraft.edits).toEqual([]);

    const refs = emptyDraft();
    addEdit(refs, read, { kind: "put", section: "modelAliases", id: "single", def: { model: "p/small" } });
    addEdit(refs, read, { kind: "put", section: "agents", id: "chain", def: { models: ["p/big#low", "@fast"] } });
    expect(concreteRefs(refs)).toEqual(["p/small", "p/big#low"]);
    expect(missingPolicyRefs(refs, read)).toEqual(["p/big#low"]);
    refs.edits.push({ kind: "activeProfile", value: "economy" });
    refs.edits.push({ kind: "policyModel", op: "put", ref: "p/big#low", billingRef: "budget", availability: "UNKNOWN" });
    expect(concreteRefs(refs)).toEqual(["p/small", "p/big#low"]);
    expect(missingPolicyRefs(refs, read)).toEqual([]);
  });

  it("renders empty Effective sections and optional Preview labels and chains", () => {
    const read = readData({
      formatReason: "READ_UNAVAILABLE",
      effective: { profile: "standard", profileLayer: "implicit", aliases: [], agents: [], categories: [] },
    });
    const draft = emptyDraft();
    addEdit(draft, read, { kind: "activeProfile", value: null });
    const status = renderStatus(read, draft).join("\n");
    expect(status).toContain("format: MODERN (READ_UNAVAILABLE)");
    expect(status).toContain("Model Aliases: (none)");
    expect(status).toContain("Agents: (none)");
    expect(status).toContain("Categories: (none)");
    expect(status).toContain("Draft Configuration: 1 unsaved edit(s), target global");

    const preview = previewData({
      profile: undefined,
      profileBefore: undefined,
      effectiveChanges: [
        { kind: "alias", id: "first", after: ["p/small"] },
        { kind: "agent", id: "second", before: ["@fast"] },
      ],
    }) as PreviewData;
    const rendered = renderPreview(preview).join("\n");
    expect(rendered).toContain("Profile: UNKNOWN -> UNKNOWN");
    expect(rendered).toContain("alias first: (none) -> p/small");
    expect(rendered).toContain("agent second: @fast -> (removed)");
  });

  it("shows skipped Compiler validation in Preview and Manual Edit Guidance", () => {
    const preview = previewData({ compilerValidation: "SKIPPED" }) as PreviewData;
    expect(renderPreview(preview).join("\n")).toContain("Compiler validation: SKIPPED (Native catalog unavailable)");
    expect(renderManual(preview).join("\n")).toContain("Compiler validation: SKIPPED (Native catalog unavailable)");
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
    h.script("modelAliases", "new", "single", "native", "p", "big", "high", "view", "back", "back", "preview", "manual", "close");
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
    const viewed = h.viewed();
    expect(viewed).toContain('SET     ["modelAliases","deep"]');
    expect(viewed).toContain("Save is UNAVAILABLE");
    expect(viewed).toContain("DRAFT (unsaved)");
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

  it("orders alias and provider options with locale-aware comparison", async () => {
    const aliasBase = readData();
    const aliasRead = readData({
      layers: {
        ...aliasBase.layers,
        global: {
          ...aliasBase.layers.global,
          aliases: [
            { id: "A", models: ["p/small"] },
            { id: "a", models: ["p/small"] },
          ],
        },
      },
      effective: {
        ...aliasBase.effective,
        aliases: [
          { id: "A", layer: "global", models: ["p/small"] },
          { id: "a", layer: "global", models: ["p/small"] },
        ],
      },
    });
    const aliases = createTuiHarness({ server: server({}, aliasRead) });
    aliases.typed("new-alias");
    aliases.script(
      "modelAliases", "new", "single", "alias",
      "a",
      "back", "back", "close",
    );
    await open(aliases);
    const aliasOptions = aliases.log.selectOptions[aliases.log.selectTitles.indexOf("Alias")];
    expect(aliasOptions?.map((option) => option.value)).toEqual(["A", "a"].sort((a, b) => a.localeCompare(b)));

    const providerBase = readData();
    const providerRead = readData({
      catalog: {
        ...providerBase.catalog,
        models: [
          { provider: "A", model: "small", enabled: true, variants: [] },
          { provider: "a", model: "small", enabled: true, variants: [] },
        ],
      },
    });
    const providers = createTuiHarness({ server: server({}, providerRead) });
    providers.typed("new-alias");
    providers.script(
      "modelAliases", "new", "single", "native",
      "A",
      "small", "back", "back", "close",
    );
    await open(providers);
    const providerOptions = providers.log.selectOptions[providers.log.selectTitles.indexOf("Provider")];
    expect(providerOptions?.map((option) => option.value)).toEqual(["A", "a"].sort((a, b) => a.localeCompare(b)));
  });

  it("orders profile IDs with locale-aware comparison", async () => {
    const base = readData();
    const global = base.layers.global;
    const profile = (id: string) => ({ id, aliases: [], agents: [], categories: [] });
    const read = readData({
      layers: {
        ...base.layers,
        global: { ...global, profiles: [profile("A"), profile("a")] },
      },
    });
    const h = createTuiHarness({ server: server({}, read) });
    h.script("profiles", "back", "close");
    await open(h);
    const index = h.log.selectTitles.findIndex((title) => title.startsWith("Profiles ("));
    const profileIds = h.log.selectOptions[index]
      ?.map((option) => option.value)
      .filter((value): value is string => typeof value === "string" && value.startsWith("p:"));
    expect(profileIds).toEqual(["A", "a", "standard"].sort((a, b) => a.localeCompare(b)).map((id) => `p:${id}`));
  });

  it("removes draft-only definitions without a tombstone and preserves saved-definition removals", async () => {
    const draftOnly = createTuiHarness({ server: server() });
    draftOnly.typed("temporary", "p/small");
    draftOnly.script(
      "modelAliases", "new", "single", "native", "p", "small",
      "remove", "back", "close",
    );
    await open(draftOnly);
    expect(draftOnly.log.selectTitles.some((title) => title.includes("unsaved"))).toBe(false);
    expect(draftOnly.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
    expect(draftOnly.remaining().selects).toBe(0);

    const saved = createTuiHarness({ server: server() });
    saved.script(
      "modelAliases", "id:fast", "remove",
      "back", "preview", "close",
    );
    await open(saved);
    const preview = saved.rpcCalls.find((call) => call.input.op === "preview");
    expect(preview?.input).toMatchObject({
      draft: { edits: [{ kind: "remove", section: "modelAliases", id: "fast" }] },
    });
    expect(saved.remaining().selects).toBe(0);
  });

  it("marks a pending removal and lets the user cancel it", async () => {
    const base = readData();
    const economy = base.layers.global?.profiles.find((profile) => profile.id === "economy");
    const read = readData({
      layers: {
        ...base.layers,
        global: {
          ...base.layers.global,
          profiles: [{ ...economy, aliases: [{ id: "obsolete", models: ["p/small"] }] }],
        },
      },
    });
    const h = createTuiHarness({ server: server({}, read) });
    let showedPendingRemoval = false;
    let clearedPendingRemoval = false;
    h.script(
      "profiles", "p:economy", "aliases", "id:obsolete", "remove",
      (options) => {
        const row = options.options.find((option) => option.value === "id:obsolete");
        showedPendingRemoval = row?.description?.includes("pending removal") ?? false;
        return "id:obsolete";
      },
      "cancelRemoval", "back",
      (options) => {
        const row = options.options.find((option) => option.value === "id:obsolete");
        clearedPendingRemoval = row?.description?.includes("pending removal") === false;
        return "back";
      },
      "back", "close",
    );
    await open(h);
    expect(showedPendingRemoval).toBe(true);
    expect(clearedPendingRemoval).toBe(true);
    const removalActions = h.log.selectOptions.find((options) => options.some((option) => option.value === "cancelRemoval"));
    expect(removalActions?.some((option) => option.value === "cancelRemoval")).toBe(true);
    expect(removalActions?.some((option) => option.value === "remove")).toBe(false);
    expect(h.log.selectTitles.filter((title) => title.startsWith("Justice Model Manager")).pop()).not.toContain("unsaved edit(s)");
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
    expect(h.remaining().selects).toBe(0);
  });

  it("uses a manual model prompt when the Native catalog is unavailable", async () => {
    const base = readData();
    const unavailable = readData({
      catalog: { ...base.catalog, state: "UNAVAILABLE", models: [] },
    });
    const h = createTuiHarness({ server: server({}, unavailable) });
    h.typed("offline", "p/custom#high");
    h.script(
      "modelAliases", "new", "single", "native",
      "back", "back", "preview", "close",
    );
    await open(h);
    expect(h.log.prompts).toContain("Model reference");
    expect(h.log.selectTitles).not.toContain("Provider");
    expect(h.rpcCalls.find((call) => call.input.op === "preview")?.input).toMatchObject({
      draft: { edits: [{ kind: "put", section: "modelAliases", id: "offline", def: { model: "p/custom#high" } }] },
    });
    expect(h.remaining().selects).toBe(0);
  });

  it("accepts a manually entered reference from the model-source menu", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("manual", "@fast");
    h.script(
      "modelAliases", "new", "single", "manual",
      "back", "back", "preview", "close",
    );
    await open(h);
    expect(h.log.selectTitles).toContain("Select a model source");
    expect(h.rpcCalls.find((call) => call.input.op === "preview")?.input).toMatchObject({
      draft: { edits: [{ kind: "put", section: "modelAliases", id: "manual", def: { model: "@fast" } }] },
    });
    expect(h.remaining().selects).toBe(0);
  });

  it("returns to editing without a draft when model-source selection is cancelled", async () => {
    const base = readData();
    const unavailable = readData({ catalog: { ...base.catalog, state: "UNAVAILABLE", models: [] } });
    const sourceCancel = createTuiHarness({ server: server({}, unavailable) });
    sourceCancel.typed("cancelled");
    sourceCancel.script("modelAliases", "new", "single", () => undefined, "back", "back", "close");
    await open(sourceCancel);
    expect(sourceCancel.log.selectTitles).toContain("Select a model source");
    expect(sourceCancel.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);

    const providerCancel = createTuiHarness({ server: server() });
    providerCancel.typed("cancelled");
    providerCancel.script("modelAliases", "new", "single", "native", () => undefined, "back", "back", "close");
    await open(providerCancel);
    expect(providerCancel.log.selectTitles).toContain("Provider");
    expect(providerCancel.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
    expect(providerCancel.remaining().selects).toBe(0);
  });

  it("shows the selected Profile's overlay differences", async () => {
    const base = readData();
    const read = readData({
      layers: {
        ...base.layers,
        project: {
          aliases: [],
          agents: [],
          categories: [],
          profiles: [{ id: "economy", aliases: [], agents: [], categories: [{ id: "project-review", models: ["p/big#high"] }] }],
          policy: [],
        },
      },
    });
    const h = createTuiHarness({ server: server({}, read) });
    h.script("profiles", "p:economy", "diff", "back", "close");
    await open(h);
    const lines = h.viewed();
    expect(lines).toContain("Profile economy: whole-definition replacement over the base");
    expect(lines).toContain("global file:");
    expect(lines).toContain("category review -> p/small");
    expect(lines).toContain("project file:");
    expect(lines).toContain("category project-review -> p/big#high");
    expect(h.remaining().selects).toBe(0);
  });

  it("views a definition from the selected profile overlay rather than the active effective definition", async () => {
    const base = readData();
    const economy = base.layers.global?.profiles.find((profile) => profile.id === "economy");
    const read = readData({
      layers: {
        ...base.layers,
        global: {
          ...base.layers.global,
          profiles: [{ ...economy, categories: [{ id: "review", models: ["p/big#high"] }] }],
        },
      },
    });
    const h = createTuiHarness({ server: server({}, read) });
    h.script("profiles", "p:economy", "categories", "id:review", "view", "back", "back", "back", "close");
    await open(h);
    const lines = h.viewed();
    expect(lines).toContain("saved overlay (global) -> p/big#high");
    expect(lines).not.toContain("p/small  catalog=");
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
  });

  it("keeps a newly drafted profile visible in the profile picker", async () => {
    const h = createTuiHarness({ server: server() });
    let listedDraftProfile = false;
    h.typed("fast-lane");
    h.script(
      "profiles", "new", "select",
      (options) => {
        listedDraftProfile = options.options.some((option) => option.value === "p:fast-lane");
        return "back";
      },
      "close",
    );
    await open(h);
    expect(listedDraftProfile).toBe(true);
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
  });

  it("offers alias candidates from the target scope, selected profile, and current draft operations", async () => {
    const base = readData();
    const economy = base.layers.global?.profiles.find((profile) => profile.id === "economy");
    const read = readData({
      layers: {
        ...base.layers,
        global: {
          ...base.layers.global,
          profiles: [
            { ...economy, aliases: [{ id: "economyAlias", models: ["p/small"] }] },
            { id: "premium", aliases: [{ id: "premiumAlias", models: ["p/small"] }], agents: [], categories: [] },
          ],
        },
        project: {
          aliases: [{ id: "projectOnly", models: ["p/small"] }],
          agents: [],
          categories: [],
          profiles: [],
          policy: [],
        },
      },
      effective: {
        ...base.effective,
        aliases: [
          ...(base.effective?.aliases ?? []),
          { id: "projectOnly", layer: "project", models: ["p/small"] },
        ],
      },
    });
    const h = createTuiHarness({ server: server({}, read) });
    h.typed("draftAlias");
    h.script(
      "modelAliases", "new", "single", "native", "p", "big", "high", "back",
      "id:fast", "remove", "back",
      "profiles", "p:economy", "categories", "id:review", "chain",
      "add", "alias", "economyAlias", "done", "back", "back", "back",
      "preview", "close",
    );
    await open(h);
    const aliasOptions = h.log.selectOptions[h.log.selectTitles.indexOf("Alias")]?.map((option) => option.value).sort();
    expect(aliasOptions).toEqual(["draftAlias", "economyAlias"]);
    expect(h.rpcCalls.find((call) => call.input.op === "preview")?.input).toMatchObject({
      draft: {
        edits: expect.arrayContaining([
          { kind: "put", section: "categories", profile: "economy", id: "review", def: { models: ["p/small", "@economyAlias"] } },
        ]),
      },
    });
  });

  it("starts an empty chain when the selected profile has no definition in the project target", async () => {
    const base = readData();
    const read = readData({
      layers: {
        ...base.layers,
        project: { aliases: [], agents: [], categories: [], profiles: [], policy: [] },
      },
    });
    const h = createTuiHarness({ server: server({}, read) });
    let chainValues: readonly unknown[] = [];
    h.script(
      "scope", "project",
      "profiles", "p:economy", "agents", "id:worker", "chain",
      (options) => {
        chainValues = options.options.map((option) => option.value);
        return "cancel";
      },
      "back", "back", "back", "close",
    );
    await open(h);

    expect(chainValues).toEqual(["add", "done", "cancel"]);
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
    expect(h.remaining().selects).toBe(0);
  });

  it("moves an existing model-chain candidate down", async () => {
    const h = createTuiHarness({ server: server() });
    h.script(
      "agents", "id:worker", "chain",
      "add", "native", "p", "big", "low",
      "item:0", "down", "done", "back", "back",
      "preview", "close",
    );
    await open(h);
    expect(h.rpcCalls.find((call) => call.input.op === "preview")?.input).toMatchObject({
      draft: {
        edits: [{
          kind: "put", section: "agents", id: "worker",
          def: { models: ["p/big#low", "@fast"], categories: ["review"] },
        }],
      },
    });
    expect(h.remaining().selects).toBe(0);
  });

  it("does not duplicate an existing alias when adding it to an agent chain", async () => {
    const h = createTuiHarness({ server: server() });
    h.script(
      "agents", "id:worker", "chain", "add", "alias", "fast", "done",
      "back", "back", "preview", "close",
    );
    await open(h);
    expect(h.rpcCalls.find((call) => call.input.op === "preview")?.input).toMatchObject({
      draft: { edits: [{ kind: "put", section: "agents", id: "worker", def: { model: "@fast", categories: ["review"] } }] },
    });
    expect(h.remaining().selects).toBe(0);
  });

  it("keeps an existing chain unchanged when its editor is cancelled", async () => {
    const h = createTuiHarness({ server: server() });
    h.script("agents", "id:worker", "chain", "cancel", "back", "back", "close");
    await open(h);
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
    expect(h.remaining().selects).toBe(0);
  });

  it("omits the variant suffix when a Native model is selected without a variant", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("no-variant");
    h.script(
      "modelAliases", "new", "single", "native", "p", "big", "",
      "back", "back", "preview", "close",
    );
    await open(h);
    expect(h.rpcCalls.find((call) => call.input.op === "preview")?.input).toMatchObject({
      draft: { edits: [{ kind: "put", section: "modelAliases", id: "no-variant", def: { model: "p/big" } }] },
    });
  });

  it("lists and views a truncated Native catalog without implying availability", async () => {
    const base = readData();
    const read = readData({ catalog: { ...base.catalog, truncated: true } });
    const h = createTuiHarness({ server: server({}, read) });
    // Provider -> Model -> detail; Esc (undefined) leaves the model list, then the provider list.
    h.script("catalog", "p", "big", () => undefined, () => undefined, "close");
    await open(h);
    const index = h.log.selectTitles.findIndex((title) => title.startsWith("Native Model Catalog"));
    expect(h.log.selectTitles[index]).toContain("3+ chat models");
    const modelRows = h.log.selectOptions[h.log.selectTitles.findIndex((title) => title.startsWith("p — models"))];
    expect(modelRows?.find((option) => option.value === "big")?.description).toContain("2 variant(s)");
    const detail = h.viewed();
    expect(detail).toContain("p/big#high"); // the complete ID of every variant
    expect(detail).toContain("does not confirm a contract, billing, authentication or quota");
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
  });

  it("creates a new active-profile draft after validating the entered identifier", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("fast-lane");
    h.script("profiles", "new", "select", "back", "preview", "close");
    await open(h);
    expect(h.rpcCalls.find((call) => call.input.op === "preview")?.input).toMatchObject({
      draft: { edits: [{ kind: "activeProfile", value: "fast-lane" }] },
    });
  });

  it("rejects an invalid new-profile identifier without creating a draft", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("bad profile");
    h.script("profiles", "new", "back", "close");
    await open(h);
    expect(h.log.toasts.join(" ")).toContain("Invalid identifier");
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
  });

  it("opens each Profile overlay section without changing the draft", async () => {
    const aliases = createTuiHarness({ server: server() });
    aliases.script("profiles", "p:economy", "aliases", "back", "back", "back", "close");
    await open(aliases);
    expect(aliases.log.selectTitles).toContain("Model Aliases — profile economy (save target: global)");
    expect(aliases.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);

    const agents = createTuiHarness({ server: server() });
    agents.script("profiles", "p:economy", "agents", "back", "back", "back", "close");
    await open(agents);
    expect(agents.log.selectTitles).toContain("Agents — profile economy (save target: global)");
    expect(agents.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
  });

  it("reuses effective Agent and Category chains when their definitions are not in the save layer", async () => {
    const base = readData();
    const candidate = { model: "p/big#high", catalog: "ENABLED", availability: "AVAILABLE" };
    const read = readData({
      layers: {
        ...base.layers,
        project: {
          aliases: [],
          agents: [{ id: "project-agent", models: ["p/big#high"] }],
          categories: [{ id: "project-category", models: ["p/big#high"] }],
          profiles: [],
          policy: [],
        },
      },
      effective: {
        ...base.effective,
        agents: [...(base.effective?.agents ?? []), { id: "project-agent", layer: "project", categories: [], candidates: [candidate] }],
        categories: [...(base.effective?.categories ?? []), { id: "project-category", layer: "project", candidates: [candidate] }],
      },
    });
    const h = createTuiHarness({ server: server({}, read) });
    h.script(
      "agents", "id:project-agent", "chain", "done", "back", "back",
      "categories", "id:project-category", "chain", "done", "back", "back",
      "preview", "close",
    );
    await open(h);
    const edits = (h.rpcCalls.find((call) => call.input.op === "preview")?.input as {
      draft: { edits: Array<{ id: string; def: unknown }> };
    }).draft.edits;
    expect(edits.find((edit) => edit.id === "project-agent")?.def).toEqual({ model: "p/big#high" });
    expect(edits.find((edit) => edit.id === "project-category")?.def).toEqual({ model: "p/big#high" });
  });

  it("reads a draft's single model and model list when reopening the chain editor", async () => {
    const h = createTuiHarness({ server: server() });
    h.script(
      "agents", "id:worker", "chain", "add", "native", "p", "big", "low", "done", "back",
      "id:worker", "chain", "done", "back", "back", "preview", "close",
    );
    await open(h);
    expect(h.rpcCalls.find((call) => call.input.op === "preview")?.input).toMatchObject({
      draft: {
        edits: [{
          kind: "put", section: "agents", id: "worker",
          def: { models: ["@fast", "p/big#low"], categories: ["review"] },
        }],
      },
    });
  });

  it("uses the effective model chain when editing a definition absent from the save layer", async () => {
    const base = readData();
    const read = readData({
      layers: {
        ...base.layers,
        global: { ...base.layers.global, aliases: [] },
        project: {
          aliases: [{ id: "project-only", models: ["p/big#high"] }],
          agents: [],
          categories: [],
          profiles: [],
          policy: [],
        },
      },
      effective: {
        ...base.effective,
        aliases: [...(base.effective?.aliases ?? []), { id: "project-only", layer: "project", models: ["p/big#high"] }],
      },
    });
    const h = createTuiHarness({ server: server({}, read) });
    h.script("modelAliases", "id:project-only", "chain", "done", "back", "back", "preview", "close");
    await open(h);
    expect(h.rpcCalls.find((call) => call.input.op === "preview")?.input).toMatchObject({
      draft: { edits: [{ kind: "put", section: "modelAliases", id: "project-only", def: { model: "p/big#high" } }] },
    });
    expect(h.remaining().selects).toBe(0);
  });

  it("views effective candidates and unconfigured Native agents without treating either as saved edits", async () => {
    const h = createTuiHarness({ server: server() });
    h.script(
      "agents", "id:worker", "view", "back", "back",
      "agents", "id:helper", "view", "back", "back",
      "modelAliases", "id:fast", "view", "back", "back",
      "categories", "id:review", "view", "back", "back", "close",
    );
    await open(h);
    const views = h.log.alerts.filter((alert) => alert.title === "Definition").map((alert) => alert.message);
    expect(views[0]).toContain("p/small  catalog=ENABLED  availability=AVAILABLE  agentPolicy=ALLOWED");
    expect(views[1]).toContain("agent helper");
    expect(views[1]).toContain("not in the effective configuration");
    expect(views[2]).toContain("alias fast");
    expect(views[2]).toContain("p/small");
    expect(views[3]).toContain("category review");
    expect(views[3]).toContain("availability=AVAILABLE");
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
    expect(h.remaining().selects).toBe(0);
  });

  it("explains when the Native catalog cannot be viewed", async () => {
    const base = readData();
    const unavailable = readData({ catalog: { ...base.catalog, state: "UNAVAILABLE", models: [] } });
    const h = createTuiHarness({ server: server({}, unavailable) });
    h.script("catalog", "close");
    await open(h);
    expect(h.log.alerts).toContainEqual({
      title: "Native Model Catalog",
      message: "The Native model catalog is unavailable in this view.",
    });
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
  });

  it("switches the save target after confirming that a non-empty draft will be discarded", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("temporary");
    h.answer(true);
    h.script(
      "modelAliases", "new", "single", "native", "p", "small", "back", "back",
      "scope", "project", "close",
    );
    await open(h);
    expect(h.log.confirms[0]?.message).toContain("Switching to project discards");
    expect(h.log.selectOptions.some((options) => options.some((option) => option.title === "Save target: project"))).toBe(true);
    const lastMainMenu = h.log.selectTitles.filter((title) => title.startsWith("Justice Model Manager")).pop();
    expect(lastMainMenu).not.toContain("unsaved edit(s)");
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
  });

  it("keeps the draft when the Host confirmation dialog throws", async () => {
    const h = createTuiHarness({ server: server() });
    const dialog = h.ctx.ui.dialog as { confirm?: (options: { title: string; message: string }) => Promise<boolean | undefined> };
    dialog.confirm = async () => { throw new Error("confirmation unavailable"); };
    h.typed("temporary");
    h.script(
      "modelAliases", "new", "single", "native", "p", "small", "back", "back",
      "scope", "project", "close",
    );
    await open(h);
    expect(h.log.selectOptions.some((options) => options.some((option) => option.title === "Save target: global"))).toBe(true);
    expect(h.log.selectTitles.filter((title) => title.startsWith("Justice Model Manager")).pop()).toContain("unsaved edit(s)");
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
  });

  it("shows generic manual guidance without previewing an empty draft", async () => {
    const h = createTuiHarness({ server: server() });
    h.script("manual", "close");
    await open(h);
    const lines = h.viewed();
    expect(lines).toContain("no safe conditional update");
    expect(lines).toContain("Make a draft and run Preview Changes");
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
  });

  it("does not request a preview when the saved revision is unavailable", async () => {
    const read = readData({ revision: undefined });
    const h = createTuiHarness({ server: server({}, read) });
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", "close");
    await open(h);
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read"]);
    expect(h.log.alerts.map((alert) => alert.message).join(" ")).toContain("preview is unavailable");
  });

  it("reloads after a stale Preview response and keeps the draft for explicit review", async () => {
    const h = createTuiHarness({
      server: server({ preview: () => ({ outcome: "REJECTED", reason: "STALE_REVISION" }) }),
    });
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", "close");
    await open(h);
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read", "preview", "read"]);
    expect(h.log.alerts.map((alert) => alert.message).join(" ")).toContain("Draft is retained");
    expect(h.log.selectTitles.some((title) => title.includes("unsaved edit(s)"))).toBe(true);
  });

  it("keeps the draft and explains that Reload failed after a stale Preview", async () => {
    let reads = 0;
    const h = createTuiHarness({
      server: server({
        read: () => {
          reads += 1;
          return reads === 1 ? ok(readData()) : { outcome: "UNAVAILABLE", reason: "READ_UNAVAILABLE" };
        },
        preview: () => ({ outcome: "REJECTED", reason: "STALE_REVISION" }),
      }),
    });
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", "close");
    await open(h);
    const messages = h.log.alerts.map((alert) => alert.message).join(" ");
    expect(messages).toContain("STALE_REVISION");
    expect(messages).toContain("reloading failed");
    expect(messages).toContain("Draft is retained");
    expect(h.log.selectTitles.some((title) => title.includes("unsaved edit(s)"))).toBe(true);
  });

  it("discards a stale Preview draft when Reload sees a newer saved revision", async () => {
    let reads = 0;
    const h = createTuiHarness({
      server: server({
        read: () => {
          reads += 1;
          const revision = reads === 1
            ? undefined
            : { global: "x".repeat(64), project: "y".repeat(64), combined: "b".repeat(64) };
          return ok(readData(revision === undefined ? {} : { revision }));
        },
        preview: () => ({ outcome: "REJECTED", reason: "STALE_REVISION" }),
      }),
    });
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", "close");
    await open(h);
    const messages = h.log.alerts.map((alert) => alert.message).join(" ");
    expect(messages).toContain("STALE_REVISION");
    expect(messages).toContain("Draft was discarded");
    const lastMainMenu = h.log.selectTitles.filter((title) => title.startsWith("Justice Model Manager")).pop() ?? "";
    expect(lastMainMenu).not.toContain("unsaved edit(s)");
  });

  it("shows diagnostic location and guidance for a rejected Preview", async () => {
    const h = createTuiHarness({
      server: server({
        preview: () => ({
          outcome: "REJECTED",
          reason: "TARGET_NOT_FOUND",
          data: { kind: "diagnostic", at: "modelAliases.deep", guidance: "Choose a definition in this file." },
        }),
      }),
    });
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", "close");
    await open(h);
    const message = h.log.alerts.map((alert) => alert.message).join(" ");
    expect(message).toContain("modelAliases.deep");
    expect(message).toContain("Choose a definition in this file.");
  });

  it("edits a model chain: add, reorder, remove, and sends the ordered chain", async () => {
    const h = createTuiHarness({ server: server() });
    h.script(
      "agents", "id:worker", "chain",
      "add", "native", "p", "small", // p/small (not in the existing chain @fast)
      "add", "native", "p", "big", "low",
      "item:2", "up", // p/big#low before p/small
      "item:0", "remove", // drop @fast
      "done", "back", "back", "preview", "discard", "close",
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
    h.script("profiles", "p:economy", "select", "back", "preview", "close");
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
    h.answer(true, true); // pre-confirmation, then the confirmation after all input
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
    expect(h.log.confirms).toHaveLength(2);
    expect(h.log.confirms[1]?.message).toContain("p/big#high (availability UNKNOWN)");
    expect(h.log.confirms[1]?.message).not.toContain("budget-1");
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

  it("does not offer a Policy edit when the billing reference is invalid", async () => {
    const h = createTuiHarness({ server: policyServer() });
    h.typed("deep", "invalid billing reference");
    h.answer(true);
    h.script("modelAliases", "new", "single", "native", "p", "big", "high", "back", "back", "preview", "close");
    await open(h);
    const previews = h.rpcCalls.filter((call) => call.input.op === "preview");
    expect(previews).toHaveLength(1);
    expect((previews[0]?.input.draft as { edits: Array<{ kind: string }> }).edits.every((edit) => edit.kind !== "policyModel")).toBe(true);
    expect(h.log.alerts.map((alert) => alert.message).join(" ")).toContain("POLICY_REFERENCE_MISSING");
  });

  it("does not retain partial Policy edits when a later reference prompt is cancelled", async () => {
    const h = createTuiHarness({
      server: server({
        preview: (request) => {
          const complete = ["p/big#high", "p/small"].every((ref) =>
            request.draft?.edits.some((edit) => edit.kind === "policyModel" && edit.ref === ref),
          );
          return complete ? ok(previewData()) : { outcome: "REJECTED", reason: "POLICY_REFERENCE_MISSING" };
        },
      }, readData({
        layers: {
          global: {
            aliases: [],
            agents: [],
            categories: [],
            profiles: [],
            policy: [],
          },
        },
      })),
    });
    h.typed("two-models", "budget-1", undefined);
    h.answer(true);
    h.script(
      "modelAliases", "new", "chain",
      "add", "native", "p", "big", "high",
      "add", "native", "p", "small",
      "done", "back", "back",
      "preview", "UNKNOWN", "preview", "close",
    );
    await open(h);
    const previews = h.rpcCalls.filter((call) => call.input.op === "preview");
    expect(previews).toHaveLength(2);
    expect((previews[1]?.input.draft as { edits: Array<{ kind: string }> }).edits.every((edit) => edit.kind !== "policyModel")).toBe(true);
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
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      await open(h);
      const options = h.rpcCalls[0]?.options as { signal?: AbortSignal; location?: { directory: string } };
      expect(timeout).toHaveBeenCalledTimes(1);
      expect(timeout).toHaveBeenCalledWith(45_000);
      expect(options.location).toEqual({ directory: "/fixture" });
      expect(options.signal).toBe(timeout.mock.results[0]?.value);
    } finally {
      timeout.mockRestore();
    }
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
    expect(h.viewed()).toContain("Saved Configuration");
    expect(h.viewed()).toContain("Interactive editing needs a Host dialog selector");
    expect(h.rpcCalls.map((c) => c.input.op)).toEqual(["read"]);
  });

  it("uses only the Model Manager RPC (no prompt, synthetic message, session creation or other RPC)", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", "close");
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
    }, "save", "close");
    await open(h);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(h.rpcCalls.find((c) => c.input.op === "save")?.input).toMatchObject({ token: "b".repeat(32) });
    expect(h.log.confirms[0]?.message).toContain("GLOBAL");
    expect(h.log.confirms[0]?.message).toContain("next explicit S4 ON");
    expect(h.log.confirms).toHaveLength(1);
    expect(h.remaining().confirms).toBe(0);
    expect(h.rpcCalls.map((c) => c.input.op)).toEqual(["read", "preview", "save", "read"]);
  });

  it("cancelling the confirmation sends no save", async () => {
    const h = createTuiHarness({ server: server({ preview: () => ok(withToken()) }, saveRead()) });
    h.typed("deep");
    h.answer(false);
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", "save", "close");
    await open(h);
    expect(h.log.confirms).toHaveLength(1);
    expect(h.log.confirms[0]?.title).toBe("Save changes");
    expect(h.remaining().confirms).toBe(0);
    expect(h.rpcCalls.map((c) => c.input.op)).not.toContain("save");
  });

  it("reports UNKNOWN once, reloads, and never retries the save", async () => {
    const saveSpy = vi.fn(() => ({ outcome: "UNKNOWN", reason: "COMMIT_UNCERTAIN" }));
    const h = createTuiHarness({ server: server({ preview: () => ok(withToken()), save: saveSpy }, saveRead()) });
    h.typed("deep");
    h.answer(true);
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", "save", "close");
    await open(h);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(h.log.alerts.map((a) => a.message).join(" ")).toContain("UNKNOWN");
    expect(h.rpcCalls.map((c) => c.input.op).slice(-1)).toEqual(["read"]);
  });

  it("reloads after a rejected stale save without retrying it", async () => {
    const saveSpy = vi.fn(() => ({ outcome: "REJECTED", reason: "STALE_REVISION" }));
    const h = createTuiHarness({ server: server({ preview: () => ok(withToken()), save: saveSpy }, saveRead()) });
    h.typed("deep");
    h.answer(true);
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", "save", "close");
    await open(h);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read", "preview", "save", "read"]);
    expect(h.log.alerts.map((alert) => alert.message).join(" ")).toContain("STALE_REVISION");
    expect(h.log.alerts.map((alert) => alert.message).join(" ")).toContain("Draft is retained");
  });

  it("keeps the draft and explains that Reload failed after a stale Save", async () => {
    let reads = 0;
    const saveSpy = vi.fn(() => ({ outcome: "REJECTED", reason: "STALE_REVISION" }));
    const h = createTuiHarness({
      server: server({
        read: () => {
          reads += 1;
          return reads === 1 ? ok(saveRead()) : { outcome: "UNAVAILABLE", reason: "READ_UNAVAILABLE" };
        },
        preview: () => ok(withToken()),
        save: saveSpy,
      }),
    });
    h.typed("deep");
    h.answer(true);
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", "save", "close");
    await open(h);
    const messages = h.log.alerts.map((alert) => alert.message).join(" ");
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(messages).toContain("reloading failed");
    expect(messages).toContain("Draft is retained");
    expect(h.log.selectTitles.some((title) => title.includes("unsaved edit(s)"))).toBe(true);
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read", "preview", "save", "read"]);
  });

  it("discards a stale Save draft when Reload sees a newer saved revision", async () => {
    let reads = 0;
    const saveSpy = vi.fn(() => ({ outcome: "REJECTED", reason: "STALE_REVISION" }));
    const h = createTuiHarness({
      server: server({
        read: () => {
          reads += 1;
          const revision = reads === 1
            ? undefined
            : { global: "x".repeat(64), project: "y".repeat(64), combined: "b".repeat(64) };
          return ok(readData({ ...(reads === 1 ? {} : { revision }), capability: saveRead().capability }));
        },
        preview: () => ok(withToken()),
        save: saveSpy,
      }),
    });
    h.typed("deep");
    h.answer(true);
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", "save", "close");
    await open(h);
    const messages = h.log.alerts.map((alert) => alert.message).join(" ");
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(messages).toContain("STALE_REVISION");
    expect(messages).toContain("Draft was discarded");
    const lastMainMenu = h.log.selectTitles.filter((title) => title.startsWith("Justice Model Manager")).pop() ?? "";
    expect(lastMainMenu).not.toContain("unsaved edit(s)");
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read", "preview", "save", "read"]);
  });

  it("describes a confirmed Project save as project-only", async () => {
    const h = createTuiHarness({
      server: server({
        preview: () => ok(previewData({
          scope: "project",
          globalImpact: "PROJECT_ONLY",
          token: "b".repeat(32),
          capability: { read: true, preview: true, save: true, globalPolicyEdit: "CONFIRMATION_REQUIRED" },
        })),
        save: () => ok({ kind: "save", state: "SAVED", revision: "r".repeat(64), appliesTo: "NEXT_EXPLICIT_S4_ON" }),
      }, saveRead()),
    });
    h.typed("deep");
    h.answer(true);
    h.script(
      "scope", "project",
      "modelAliases", "new", "single", "native", "p", "small", "back", "back",
      "preview", "save", "close",
    );
    await open(h);
    expect(h.log.confirms[0]?.message).toContain("This changes this project only.");
    expect(h.rpcCalls.map((call) => call.input.op)).toEqual(["read", "preview", "save", "read"]);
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
    h.script("agents", "id:worker", "single", "native", "p", "big", "high", "back", "back", "preview", "close");
    await open(h);
    expect(previewDef(h)).toEqual({ model: "p/big#high", categories: ["review"] });
  });

  it("keeps the Global category's own agent, not the effective one", async () => {
    const h = createTuiHarness({ server: server({}, mixed()) });
    h.script("categories", "id:review", "single", "native", "p", "big", "high", "back", "back", "preview", "close");
    await open(h);
    expect(previewDef(h)).toEqual({ model: "p/big#high", agent: "worker" });
  });

  it("does not add categories from the effective configuration when the saved definition has none", async () => {
    const h = createTuiHarness({ server: server({}, mixed()) });
    h.script("agents", "id:bare", "single", "native", "p", "big", "high", "back", "back", "preview", "close");
    await open(h);
    expect(previewDef(h)).toEqual({ model: "p/big#high" });
  });

  it("does not copy the base layer's agent into a profile overlay of the same category", async () => {
    const h = createTuiHarness({ server: server({}, mixed()) });
    h.script("profiles", "p:economy", "categories", "id:review", "single", "native", "p", "big", "high", "back", "back", "back", "preview", "close");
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
      "preview", "close",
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
    [...h.log.alerts, ...h.log.pages].filter((m) => m.message.includes(text)).length;
  const ops = (h: ReturnType<typeof createTuiHarness>): string[] => h.rpcCalls.map((c) => String(c.input.op));
  /** read #1 has revision A, every later read has revision B. */
  const moving = (): ReturnType<typeof server> => {
    let reads = 0;
    return server({ read: () => { reads += 1; return ok(readData(reads === 1 ? {} : { revision: { global: "x".repeat(64), project: "y".repeat(64), combined: "b".repeat(64) } })); } });
  };

  it("makes the old Preview unusable after a Reload that observes another revision, and drops the stale draft", async () => {
    const h = createTuiHarness({ server: moving() });
    h.typed("deep");
    h.script(...BUILD, "preview", "reload", "manual", "close");
    await open(h);
    expect(ops(h)).toEqual(["read", "preview", "read"]);
    expect(countOf(h, 'SET     ["modelAliases","deep"]')).toBe(1); // only the first Preview, never after the Reload
    expect(h.log.alerts.map((a) => a.message).join(" ")).toContain("discarded");
  });

  it("does not reuse the old Preview after a Reload of the same revision: guidance is re-validated by the Server", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep");
    h.script(...BUILD, "preview", "reload", "manual", () => undefined, "close");
    await open(h);
    expect(ops(h)).toEqual(["read", "preview", "read", "preview"]);
    expect(countOf(h, 'SET     ["modelAliases","deep"]')).toBe(3); // preview, re-preview, guidance
  });

  it("does not show the old Preview when the Reload itself fails", async () => {
    let reads = 0;
    const h = createTuiHarness({ server: server({ read: () => { reads += 1; return reads === 1 ? ok(readData()) : { outcome: "UNAVAILABLE", reason: "READ_UNAVAILABLE" }; } }) });
    h.typed("deep");
    h.script(...BUILD, "preview", "reload", "manual", () => undefined, "close");
    await open(h);
    expect(ops(h)).toEqual(["read", "preview", "read", "preview"]);
    expect(h.log.alerts.map((a) => a.message).join(" ")).toContain("could not read");
  });

  it("invalidates the Preview when the draft changes", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep", "second");
    h.script(...BUILD, "preview", "modelAliases", "new", "single", "native", "p", "small", "back", "back", "manual", () => undefined, "close");
    await open(h);
    expect(ops(h)).toEqual(["read", "preview", "preview"]);
  });

  it("invalidates the Preview when the save target changes", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep");
    h.answer(true);
    h.script(...BUILD, "preview", "scope", "project", "manual", "close");
    await open(h);
    expect(ops(h)).toEqual(["read", "preview"]);
    expect(countOf(h, 'SET     ["modelAliases","deep"]')).toBe(1);
  });

  it("invalidates the Preview on Discard", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep");
    h.answer(true);
    h.script(...BUILD, "preview", "discard", "manual", "close");
    await open(h);
    expect(ops(h)).toEqual(["read", "preview"]);
    expect(countOf(h, 'SET     ["modelAliases","deep"]')).toBe(1);
  });

  it("states that manual edits are not protected by an atomic compare-and-swap", async () => {
    const h = createTuiHarness({ server: server() });
    h.typed("deep");
    h.script(...BUILD, "preview", "manual", "close");
    await open(h);
    expect(h.viewed()).toContain("NOT protected by an atomic compare-and-swap");
    expect(ops(h)).not.toContain("save");
  });
});

describe("renderStatus Model Preset lines", () => {
  const snapshot = (decision: Record<string, unknown> = {}, plugin = "ENABLED") => ({
    status: "AVAILABLE",
    snapshot: {
      plugin,
      enabled: plugin === "ENABLED",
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
    },
  });
  const render = (presets?: unknown): string => renderStatus(readData(presets === undefined ? {} : { presets }), emptyDraft()).join("\n");

  it("shows the exact APPLIED lines", () => {
    expect(render(snapshot())).toContain(
      [
        "Model Preset: ENABLED (last observed decision; not the current execution, S4 recommendation, or native configured model)",
        "  Observed model: openai/gpt-6.2-sol variant=high",
        "  Decision: APPLIED preset=gpt-6.2-sol rev=1 match=EXACT added=120 chars/130 bytes",
      ].join("\n"),
    );
  });
  it("omits the variant suffix and handles a missing providerID", () => {
    const text = render(snapshot({ observedModel: { id: "gpt-6.2-sol" } }));
    expect(text).toContain("\n  Observed model: gpt-6.2-sol\n");
  });
  it("flags anomalies", () => {
    expect(render(snapshot({ state: "NO_MATCH", residualMarker: true, addedChars: 0, addedBytes: 0 }))).toMatch(/Decision: NO_MATCH.* RESIDUAL_MARKER \(anomaly\)\n/);
    expect(render(snapshot({ state: "STALE_PRESET_DETECTED", addedChars: 0, addedBytes: 0 }))).toMatch(/Decision: STALE_PRESET_DETECTED.*\(anomaly\)/);
  });
  it("shows NOT_OBSERVED without a model line", () => {
    const text = render(snapshot({ state: "NOT_OBSERVED", observedModel: undefined, presetId: undefined, addedChars: 0, addedBytes: 0 }));
    expect(text).toContain("  Decision: NOT_OBSERVED");
    expect(text).not.toContain("Observed model:");
  });
  it("warns about unknown disabled ids only when present, separate from the decision", () => {
    const withUnknown = (decision: Record<string, unknown> = {}): unknown => {
      const v = snapshot(decision) as { snapshot: Record<string, unknown> };
      return { ...v, snapshot: { ...v.snapshot, unknownDisabled: ["gpt-6-luna", "x1"] } };
    };
    const text = render(withUnknown({ state: "NOT_OBSERVED", observedModel: undefined, presetId: undefined, addedChars: 0, addedBytes: 0 }));
    expect(text).toContain("Model Preset: ENABLED");
    expect(text).toContain("  Warning: Unknown disabled preset IDs (ignored): gpt-6-luna, x1");
    expect(text).toContain("  Use preset IDs, not model IDs.");
    expect(text).toContain("  Decision: NOT_OBSERVED");
    expect(text).not.toMatch(/CONFIG_INVALID|PRESET_DISABLED/);
    expect(render(snapshot())).not.toContain("Unknown disabled");
  });
  it("shows UNAVAILABLE when absent or unavailable, DISABLED when disabled", () => {
    expect(render()).toContain("Model Preset: UNAVAILABLE");
    expect(render({ status: "UNAVAILABLE" })).toContain("Model Preset: UNAVAILABLE");
    expect(render(snapshot({ state: "NOT_OBSERVED" }, "DISABLED"))).toContain("Model Preset: DISABLED");
  });
});

describe("renderStatus Project Root", () => {
  const rootLine = (over: Record<string, unknown>): string | undefined =>
    renderStatus(readData(over), emptyDraft()).find((l) => l.includes("Project Root:"));

  it("shows the Project Root line right after the Global/Project file line", () => {
    const lines = renderStatus(readData({ projectRoot: "LINKED_WORKTREE" }), emptyDraft());
    const i = lines.findIndex((l) => l.startsWith("  Global file:"));
    expect(lines[i + 1]).toBe("  Project Root: LINKED_WORKTREE");
  });

  it("shows UNKNOWN for an absent or invalid value", () => {
    expect(rootLine({})).toBe("  Project Root: UNKNOWN");
    expect(rootLine({ projectRoot: "bogus" })).toBe("  Project Root: UNKNOWN");
  });

  it("ROOT_UNVERIFIED with a verified tag shows the Global directory message", () => {
    for (const projectRoot of ["MAIN", "LINKED_WORKTREE"]) {
      const text = renderStatus(readData({ format: "UNAVAILABLE", formatReason: "ROOT_UNVERIFIED", projectRoot }), emptyDraft()).join("\n");
      expect(text).toContain("The Global configuration directory could not be determined.");
      expect(text).not.toContain("The project root could not be verified.");
    }
    for (const projectRoot of ["UNVERIFIED", "UNKNOWN", undefined]) {
      const text = renderStatus(readData({ format: "UNAVAILABLE", formatReason: "ROOT_UNVERIFIED", projectRoot }), emptyDraft()).join("\n");
      expect(text).toContain("The project root could not be verified.");
    }
  });
});
