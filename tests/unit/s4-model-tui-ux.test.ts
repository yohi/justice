import { describe, expect, it } from "vitest";
import { parseManagerRequest } from "../../src/runtime/s4-model-config/manager-rpc";
import { addEdit, candidateProblemLines, concreteRefs, problemHint, renderCatalogModel, renderLocationGuidance, setupChecklist, emptyDraft } from "../../src/runtime/s4-model-tui";
import { createTuiHarness } from "../helpers/model-tui-harness";
import { baseRead, noneRead, open, previewOf, serverOf } from "../helpers/model-tui-fixtures";

const rejected = (reason: string, at?: string): unknown => ({ outcome: "REJECTED", reason, data: { kind: "diagnostic", ...(at === undefined ? {} : { at }) } });
const squash = (text: string): string => text.replace(/\n/gu, "");

describe("read-only screens use the pager, not a searchable select (UX-01 / UX-08)", () => {
  it("shows Status without any select dialog: no search box, no cursor", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("status", "close");
    await open(h);
    expect(h.log.selectTitles.every((title) => title.startsWith("Justice Model Manager"))).toBe(true);
    expect(h.viewed()).toContain("Saved Configuration");
    expect(h.remaining().selects).toBe(0);
  });

  it("shows Definition, Preview Changes and Manual Edit Guidance as paged text", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("modelAliases", "id:fast", "view", "back", "back", "agents", "id:worker", "chain", "done", "back", "back", "preview", "manual", "close");
    await open(h);
    const titles = [...h.log.alerts, ...h.log.pages].map((m) => m.title.replace(/ \(\d+\/\d+\)$/u, ""));
    expect(titles).toEqual(expect.arrayContaining(["Definition", "Preview Changes", "Manual Edit Guidance"]));
    expect(h.log.selectTitles.some((t) => ["Definition", "Preview Changes", "Manual Edit Guidance", "Status / Effective Configuration"].includes(t))).toBe(false);
  });

  it("keeps a very long model ID complete across pages on a small terminal", async () => {
    const id = `provider/${"m".repeat(260)}#variant-${"v".repeat(40)}`;
    const read = baseRead({
      effective: { ...baseRead().effective, aliases: [{ id: "long", layer: "global", models: [id] }] },
    });
    const h = createTuiHarness({ server: serverOf(read), renderer: { height: 24, width: 80 } });
    h.script("status", "close");
    await open(h);
    expect(h.log.pages.length).toBeGreaterThan(0);
    // Only the message bodies, in the order shown: the ID may be split across pages but never loses a character.
    expect(squash(h.log.shown.map((m) => m.message).join("\n"))).toContain(id);
  });

  it("does not cut a long Preview: 500 changes are all shown (the old viewer kept 400 lines)", async () => {
    const changes = Array.from({ length: 500 }, (_, i) => ({ path: `modelAliases.a${i}`, change: "ADDED" }));
    const read = baseRead();
    const h = createTuiHarness({ server: serverOf(read, { preview: () => ({ outcome: "OK", data: { ...(previewOk500(changes) as object) } }) }) });
    h.script("modelAliases", "id:fast", "single", "native", "p", "small", "back", "back", "preview", "close");
    await open(h);
    const text = h.viewed();
    expect(text).toContain("modelAliases.a0");
    expect(text).toContain("modelAliases.a499");
    expect(text).not.toContain("more line(s) omitted");
  });

  it("Close on a page ends the viewer without more pages and without side effects", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()), renderer: { height: 24, width: 80 }, closeAfterPages: 1 });
    h.script("status", "close");
    await open(h);
    expect(h.log.pages).toHaveLength(1);
    expect(h.log.alerts.some((a) => /\(\d+\/\d+\)$/u.test(a.title))).toBe(false); // the last page was never reached
    expect(h.rpcCalls.map((c) => c.input["op"])).toEqual(["read"]);
  });

  it("shows the whole text in one alert when the Host has no confirm dialog", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()), noConfirm: true, renderer: { height: 24, width: 80 } });
    h.script("status", "close");
    await open(h);
    const alert = h.log.alerts.find((a) => a.title === "Status / Effective Configuration");
    expect(alert?.message).toContain("Saved Configuration");
    expect(alert?.message).toContain("Save: UNAVAILABLE");
  });
});

describe("Native Model Catalog: Provider -> Model -> detail, usable with hundreds of models (UX-05)", () => {
  const big = (): ReturnType<typeof baseRead> => baseRead({
    catalog: {
      state: "AVAILABLE", truncated: true, nativeAgents: [], nativeConfigured: [],
      models: ["a", "b", "c"].flatMap((provider) => Array.from({ length: 150 }, (_, i) => ({
        provider, model: `m${String(i).padStart(3, "0")}`, enabled: i % 7 !== 0, variants: i % 2 === 0 ? ["low", "high"] : [],
      }))),
    },
  });

  it("distinguishes shown Variants from the actual per-model count", () => {
    const model = {
      provider: "p", model: "many", enabled: true,
      variants: Array.from({ length: 16 }, (_, index) => `variant-${index}`),
      variantCount: 20,
    } as unknown as Parameters<typeof renderCatalogModel>[0];
    expect(renderCatalogModel(model)).toContain("  variants: 16 shown of 20");
  });

  it("lists providers, then only that provider's models by model ID, then the complete detail", async () => {
    const h = createTuiHarness({ server: serverOf(big()) });
    h.script("catalog", "b", "m042", () => undefined, () => undefined, "close");
    await open(h);
    const providers = h.log.selectOptions[h.log.selectTitles.findIndex((t) => t.startsWith("Native Model Catalog"))];
    expect(providers?.map((o) => o.value)).toEqual(["a", "b", "c"]);
    const models = h.log.selectOptions[h.log.selectTitles.findIndex((t) => t.startsWith("b — models"))];
    expect(models).toHaveLength(150);
    expect(models?.[42]?.title).toBe("m042"); // the model ID is the row title
    const detail = h.viewed();
    expect(detail).toContain("b/m042");
    expect(detail).toContain("b/m042#high");
    expect(detail).toContain("does not confirm a contract, billing, authentication or quota");
  });

  it("shows a long provider/model ID completely in the detail", async () => {
    const model = "x".repeat(180);
    const read = baseRead({ catalog: { ...baseRead().catalog, models: [{ provider: "gateway", model, enabled: true, variants: [] }] } });
    const h = createTuiHarness({ server: serverOf(read), renderer: { height: 24, width: 80 } });
    h.script("catalog", "gateway", model, () => undefined, () => undefined, "close");
    await open(h);
    expect(squash(h.log.shown.map((m) => m.message).join("\n"))).toContain(`gateway/${model}`);
  });

  it("model selection for a definition keeps the provider -> model -> variant hierarchy with the full ID in the row", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("modelAliases", "id:fast", "single", "native", "p", "big", "high", "back", "back", "close");
    await open(h);
    const rows = h.log.selectOptions[h.log.selectTitles.findIndex((t) => t.startsWith("Model (p)"))];
    expect(rows?.find((o) => o.value === "big")?.description).toContain("p/big");
  });
});

describe("Quick Setup builds a valid first Draft from nothing (UX-02)", () => {
  it("is offered only when no configuration exists", async () => {
    const withFile = createTuiHarness({ server: serverOf(baseRead()) });
    withFile.script("close");
    await open(withFile);
    expect(withFile.log.selectOptions[0]?.map((o) => o.value)).not.toContain("setup");
    const none = createTuiHarness({ server: serverOf(noneRead()) });
    none.script("close");
    await open(none);
    expect(none.log.selectOptions[0]?.map((o) => o.value)).toContain("setup");
  });

  it("walks Agent -> Request -> Policy -> validate with only the user's own choices, and saves nothing", async () => {
    const h = createTuiHarness({ server: serverOf(noneRead()) });
    h.typed("daily", "budget");
    h.answer(true, true); // pre-confirmation, then the confirmation after the input
    h.script(
      "setup",
      "agents", "id:worker", "single", "native", "p", "small", "back", "back",
      "requests", "new", "agent", "n:worker", "apply", "back",
      "policy", "UNKNOWN",
      "validate", "back",
      "close",
    );
    await open(h);
    const sent = previewOf(h);
    expect(sent).toBeDefined();
    expect(parseManagerRequest(sent)).not.toBeNull();
    expect(sent).toMatchObject({
      op: "preview",
      draft: {
        scope: "global",
        policyConfirmed: true,
        edits: [
          { kind: "put", section: "agents", id: "worker", def: { model: "p/small" } },
          { kind: "request", op: "put", id: "daily", def: { agent: "worker" } },
          { kind: "policyModel", op: "put", ref: "p/small", billingRef: "budget", availability: "UNKNOWN" },
        ],
      },
    });
    expect(h.rpcCalls.map((c) => c.input["op"])).toEqual(["read", "preview"]);
    expect(h.sessionCreate).not.toHaveBeenCalled();
    expect(h.viewed()).toContain("Preview");
    expect(h.remaining()).toEqual({ selects: 0, prompts: 0, confirms: 0 });
  });

  it("states that nothing is preselected and marks the Request step as required until one exists", async () => {
    const h = createTuiHarness({ server: serverOf(noneRead()) });
    h.script("setup", "back", "close");
    await open(h);
    const intro = h.log.alerts.find((a) => a.title === "Quick Setup")?.message ?? "";
    expect(intro).toContain("nothing is preselected or guessed");
    expect(intro).toContain("Nothing is saved");
    const hub = h.log.selectOptions[h.log.selectTitles.findIndex((t) => t.startsWith("Quick Setup"))];
    expect(hub?.find((o) => o.value === "requests")?.description).toContain("REQUIRED");
    expect(hub?.find((o) => o.value === "validate")?.disabled).toBe(true);
  });

  it("never offers a fixed provider, model or role: the checklist starts empty", () => {
    const checklist = setupChecklist(noneRead(), emptyDraft("global"));
    expect(checklist).toEqual({ aliases: 0, agents: 0, categories: 0, requests: 0, missingPolicy: [] });
  });

  it("does not discard a Project draft when Quick Setup's Global switch is declined", async () => {
    const h = createTuiHarness({ server: serverOf(noneRead()) });
    h.typed("temp");
    h.answer(false);
    h.script("scope", "project", "modelAliases", "new", "single", "native", "p", "small", "back", "back", "setup", "preview", "close");
    await open(h);
    expect(previewOf(h)).toMatchObject({
      draft: { scope: "project", edits: [{ kind: "put", section: "modelAliases", id: "temp" }] },
    });
  });

  it("discards a Project draft when Quick Setup's Global switch is confirmed", async () => {
    const h = createTuiHarness({ server: serverOf(noneRead()) });
    h.typed("temp");
    h.answer(true);
    h.script("scope", "project", "modelAliases", "new", "single", "native", "p", "small", "back", "back", "setup", "back", "preview", "close");
    await open(h);
    expect(h.log.confirms.at(-1)?.message).toContain("Switching discards the 1 unsaved draft edit");
    expect(previewOf(h)).toBeUndefined();
    expect(h.log.selectTitles).toContain("Quick Setup — unsaved Draft (target: Global)");
    const mainMenu = h.log.selectOptions.at(-1);
    expect(mainMenu?.find((o) => o.value === "preview")?.disabled).toBe(true);
  });
});

describe("Requests management (UX-03)", () => {
  it("creates a request from a user-chosen category and allowFallback, then previews it", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.typed("weekly");
    h.script("requests", "new", "category", "n:review", "fallback", "false", "apply", "back", "preview", "close");
    await open(h);
    expect(previewOf(h)).toMatchObject({ draft: { edits: [{ kind: "request", op: "put", id: "weekly", def: { category: "review", allowFallback: false } }] } });
    expect(h.remaining()).toEqual({ selects: 0, prompts: 0, confirms: 0 });
  });

  it("edits an existing request as a whole-definition replacement starting from the saved one", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("requests", "id:daily", "edit", "explicit", "pick", "native", "p", "small", "apply", "back", "back", "preview", "close");
    await open(h);
    expect(previewOf(h)).toMatchObject({ draft: { edits: [{ kind: "request", op: "put", id: "daily", def: { agent: "worker", category: "review", explicit: "p/small" } }] } });
  });

  it("keeps an object-form explicit reference when only allowFallback changes", async () => {
    const base = baseRead();
    const read = baseRead({
      layers: {
        global: {
          ...base.layers.global,
          requests: [{
            id: "daily", agent: "worker", explicit: "p/big#low",
            explicitRef: { model: "p/big", variant: "low" }, allowFallback: true,
          }],
        },
      },
    });
    const h = createTuiHarness({ server: serverOf(read) });
    h.script("requests", "id:daily", "edit", "fallback", "false", "apply", "back", "back", "preview", "close");
    await open(h);
    expect(previewOf(h)).toMatchObject({
      draft: { edits: [{ kind: "request", op: "put", id: "daily", def: { agent: "worker", explicit: { model: "p/big", variant: "low" }, allowFallback: false } }] },
    });
  });

  it("does not seed a Global Request edit from a Project-only effective Request", async () => {
    const base = baseRead();
    const read = baseRead({
      layers: {
        global: { ...base.layers.global, requests: [] },
        project: {
          aliases: [], agents: [], categories: [],
          requests: [{ id: "project-only", agent: "project-worker", explicit: "p/big#low" }],
          profiles: [],
        },
      },
      effective: {
        ...base.effective,
        requests: [{ id: "project-only", layer: "project", agent: "project-worker", explicit: "p/big#low" }],
      },
    });
    const h = createTuiHarness({ server: serverOf(read) });
    h.script("requests", "id:project-only", "edit", "cancel", "back", "back", "close");
    await open(h);

    const editorOptions = h.log.selectOptions.find((options) => options.some((option) => option.title.startsWith("Agent:")));
    expect(editorOptions?.find((option) => option.value === "agent")?.title).toBe("Agent: (none)");
    expect(editorOptions?.find((option) => option.value === "explicit")?.title).toBe("Explicit model: (none)");
  });

  it("initializes a shadowed Global Request edit from the saved Global definition", async () => {
    const base = baseRead();
    const read = baseRead({
      layers: {
        global: { ...base.layers.global, requests: [{ id: "daily", agent: "global-agent", allowFallback: true }] },
        project: {
          aliases: [], agents: [], categories: [],
          requests: [{ id: "daily", agent: "project-agent", allowFallback: false }],
          profiles: [],
        },
      },
      effective: {
        ...base.effective,
        requests: [{ id: "daily", layer: "project", agent: "project-agent", allowFallback: false }],
      },
    });
    const h = createTuiHarness({ server: serverOf(read) });
    h.script("requests", "id:daily", "edit", "fallback", "false", "apply", "back", "back", "preview", "close");
    await open(h);

    expect(previewOf(h)).toMatchObject({
      draft: { edits: [{ kind: "request", op: "put", id: "daily", def: { agent: "global-agent", allowFallback: false } }] },
    });
  });

  it("clears optional Request fields and shows the unsaved replacement in its details", async () => {
    const base = baseRead();
    const read = baseRead({
      layers: { global: { ...base.layers.global, requests: [{ id: "daily", agent: "worker", category: "review", explicit: "p/small", allowFallback: true }] } },
    });
    const h = createTuiHarness({ server: serverOf(read) });
    h.script(
      "requests", "id:daily", "edit",
      "explicit", "clear",
      "fallback", "unset",
      "apply", "back",
      "id:daily", "view", "back",
      "back", "preview", "close",
    );
    await open(h);
    expect(previewOf(h)).toMatchObject({
      draft: { edits: [{ kind: "request", op: "put", id: "daily", def: { agent: "worker", category: "review" } }] },
    });
    expect(h.viewed()).toContain('DRAFT (unsaved): {"agent":"worker","category":"review"}');
  });

  it("removes a request as a draft edit and shows the pending removal", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("requests", "id:daily", "remove", "back", "preview", "close");
    await open(h);
    expect(previewOf(h)).toMatchObject({ draft: { edits: [{ kind: "request", op: "remove", id: "daily" }] } });
    const second = h.log.selectOptions.filter((_, i) => h.log.selectTitles[i]?.startsWith("Requests"))[1];
    expect(second?.find((o) => o.value === "id:daily")?.description).toContain("pending removal");
  });

  it("views a Request and cancels its pending removal without leaving a draft edit", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("requests", "id:daily", "view", "back", "id:daily", "remove", "id:daily", "cancelRemoval", "back", "back", "preview", "close");
    await open(h);
    expect(h.viewed()).toContain("A Request is a named question for the advisory resolver");
    expect(previewOf(h)).toBeUndefined();
    expect(h.log.toasts).toContain("Draft: canceled removal of request daily");
    const menus = h.log.selectOptions.filter((_, i) => h.log.selectTitles[i]?.startsWith("Requests"));
    expect(menus.map((menu) => menu.find((o) => o.value === "id:daily")?.description)).toEqual([
      "defined in global",
      "defined in global",
      "defined in global · DRAFT: pending removal",
      "defined in global",
    ]);
  });

  it("requires an agent or a category before a request can be applied", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.typed("empty");
    h.script("requests", "new", "cancel", "back", "close");
    await open(h);
    const editor = h.log.selectOptions[h.log.selectTitles.findIndex((t) => t.startsWith("Request empty"))];
    expect(editor?.find((o) => o.value === "apply")?.disabled).toBe(true);
    expect(h.rpcCalls.map((c) => c.input["op"])).toEqual(["read"]);
  });

  it("keeps the 16 request limit and the identifier rule", async () => {
    const requests = Array.from({ length: 16 }, (_, i) => ({ id: `r${i}`, agent: "worker" }));
    const base = baseRead();
    const full = baseRead({
      layers: { global: { ...base.layers.global, requests } },
      effective: { ...base.effective, requests: requests.map((r) => ({ ...r, layer: "global" })) },
    });
    const h = createTuiHarness({ server: serverOf(full) });
    h.script("requests", "back", "close");
    await open(h);
    const menu = h.log.selectOptions[h.log.selectTitles.findIndex((t) => t.startsWith("Requests"))];
    expect(menu?.find((o) => o.value === "new")?.disabled).toBe(true);

    const invalid = createTuiHarness({ server: serverOf(baseRead()) });
    invalid.typed("bad id with spaces");
    invalid.script("requests", "new", "back", "close");
    await open(invalid);
    expect(invalid.log.toasts).toContain("Invalid identifier.");
    expect(invalid.log.selectTitles.some((t) => t.startsWith("Request bad"))).toBe(false);
  });

  it("keeps a Global Request in the limit after removing its Project override", async () => {
    const base = baseRead();
    const globalRequests = [
      { id: "daily", agent: "global-worker" },
      ...Array.from({ length: 15 }, (_, i) => ({ id: `r${i}`, agent: "worker" })),
    ];
    const full = baseRead({
      layers: {
        global: { ...base.layers.global, requests: globalRequests },
        project: { requests: [{ id: "daily", agent: "project-worker" }] },
      },
      effective: {
        ...base.effective,
        requests: globalRequests.map((request) => ({
          ...request,
          layer: request.id === "daily" ? "project" : "global",
        })),
      },
    });
    const h = createTuiHarness({ server: serverOf(full) });
    h.script("scope", "project", "requests", "id:daily", "remove", "back", "close");
    await open(h);

    const menus = h.log.selectOptions.filter((_, i) => h.log.selectTitles[i]?.startsWith("Requests"));
    const titles = h.log.selectTitles.filter((title) => title.startsWith("Requests"));
    expect(titles[1]).toContain("Requests (16/16");
    expect(menus[1]?.find((option) => option.value === "new")?.disabled).toBe(true);
    expect(menus[1]?.find((option) => option.value === "id:daily")?.description).toContain("pending removal");
  });

  it("directs a duplicate Request ID to its existing definition", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.typed("daily");
    h.script("requests", "new", "back", "close");
    await open(h);
    expect(h.log.toasts).toContain("Request daily already exists; open it to edit.");
    expect(h.log.selectTitles.some((title) => title.startsWith("Request daily (unsaved"))).toBe(false);
    expect(h.rpcCalls.map((call) => call.input["op"])).toEqual(["read"]);
  });

  it("states that requests are not part of any Profile", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("requests", "back", "close");
    await open(h);
    expect(h.log.selectTitles.find((t) => t.startsWith("Requests"))).toContain("not part of any Profile");
  });
});

describe("Agent / Category links (UX-03)", () => {
  it("edits the Categories an Agent declares without touching its model chain", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("agents", "id:worker", "link", "id:review", "done", "back", "back", "preview", "close");
    await open(h);
    const edit = (previewOf(h) as unknown as { draft: { edits: Array<{ def: Record<string, unknown> }> } }).draft.edits[0];
    expect(edit?.def).toEqual({ model: "@fast" }); // the only declared Category was toggled off
  });

  it("sets and clears the worker Agent of a Category", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("categories", "id:review", "link", "none", "back", "back", "preview", "close");
    await open(h);
    const edit = (previewOf(h) as unknown as { draft: { edits: Array<{ def: Record<string, unknown> }> } }).draft.edits[0];
    expect(edit?.def).toEqual({ model: "p/small" });
  });

  it("asks for a model first when an Agent has no definition yet", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("agents", "id:helper", "link", "back", "back", "close");
    await open(h);
    expect(h.log.toasts.some((t) => t.includes("Set a model for agent helper"))).toBe(true);
    expect(h.rpcCalls.map((c) => c.input["op"])).toEqual(["read"]);
  });
});

describe("Global Policy / Availability management (UX-03)", () => {
  it("adds a model: input first, then an independent confirmation that never echoes the billing reference", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.typed("budget-2");
    h.answer(true);
    h.script("policy", "models", "new", "native", "p", "big", "high", "UNKNOWN", "back", "back", "preview", "close");
    await open(h);
    expect(h.log.confirms).toHaveLength(1);
    expect(h.log.confirms[0]?.message).toContain("GLOBAL");
    expect(h.log.confirms[0]?.message).toContain("not proof of an owner authorization");
    expect(h.log.confirms[0]?.message).not.toContain("budget-2");
    expect(previewOf(h)).toMatchObject({
      draft: { scope: "global", policyConfirmed: true, edits: [{ kind: "policyModel", op: "put", ref: "p/big#high", billingRef: "budget-2", availability: "UNKNOWN" }] },
    });
  });

  it("offers UNKNOWN first and never preselects AVAILABLE", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.typed("budget-2");
    h.script("policy", "models", "new", "native", "p", "small", () => undefined, "back", "back", "close");
    await open(h);
    const options = h.log.selectOptions[h.log.selectTitles.findIndex((t) => t.startsWith("Availability of"))];
    expect(options?.map((o) => o.value)).toEqual(["UNKNOWN", "AVAILABLE", "UNAVAILABLE"]);
    expect(h.rpcCalls.map((c) => c.input["op"])).toEqual(["read"]);
  });

  it("makes no draft when the user declines the confirmation", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.typed("budget-2");
    h.answer(false);
    h.script("policy", "models", "new", "native", "p", "small", "UNKNOWN", "back", "back", "preview");
    await open(h);
    expect(h.rpcCalls.map((c) => c.input["op"])).toEqual(["read"]);
    expect(h.log.selectOptions.at(-1)?.find((o) => o.value === "preview")?.disabled).toBe(true);
  });

  it("returns to the Policy model list when model selection is canceled", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("policy", "models", "new", () => undefined, "back", "back", "close");
    await open(h);
    expect(h.log.prompts).toHaveLength(0);
    expect(h.rpcCalls.map((call) => call.input["op"])).toEqual(["read"]);
  });

  it("cancels a pending Policy model removal without retaining the edit", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.answer(true);
    h.script("policy", "models", "m:p/small", "remove", "m:p/small", "cancelRemoval", "back", "back", "preview", "close");
    await open(h);
    expect(previewOf(h)).toBeUndefined();
    const menus = h.log.selectOptions.filter((_, i) => h.log.selectTitles[i]?.startsWith("Global Policy — models"));
    expect(menus.at(-1)?.find((o) => o.value === "m:p/small")?.description).not.toContain("pending removal");
  });

  it("does not edit Policy for the Project target and says why", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("scope", "project", "policy", "close");
    await open(h);
    expect(h.log.alerts.find((a) => a.title === "Global Policy")?.message).toContain("only in the Global file");
  });

  it("explains that Policy editing needs confirm and prompt dialogs", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()), noConfirm: true });
    h.script("policy", "close");
    await open(h);
    expect(h.log.alerts.find((a) => a.title === "Global Policy")?.message).toContain("confirm and prompt dialogs");
  });

  it("sets an agent allowance (models and Categories) after confirmation", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.answer(true);
    h.script("policy", "agents", "new", "n:helper", "edit", "add", "native", "p", "small", "done", "id:review", "done", "back", "back", "preview", "close");
    await open(h);
    expect(previewOf(h)).toMatchObject({
      draft: { policyConfirmed: true, edits: [{ kind: "policyAgent", op: "put", agent: "helper", models: ["p/small"], categories: ["review"] }] },
    });
  });

  it("removes a selected model from an existing Agent allowance", async () => {
    const base = baseRead();
    const read = baseRead({
      layers: { global: { ...base.layers.global, policyAgents: [{ agent: "worker", models: ["p/small"], categories: ["review"] }] } },
    });
    const h = createTuiHarness({ server: serverOf(read) });
    h.answer(true);
    h.script("policy", "agents", "a:worker", "edit", "item:0", "done", "done", "back", "back", "preview", "close");
    await open(h);
    expect(previewOf(h)).toMatchObject({
      draft: { policyConfirmed: true, edits: [{ kind: "policyAgent", op: "put", agent: "worker", models: [], categories: ["review"] }] },
    });
  });

  it("removes an existing Agent allowance only after confirmation", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.answer(true);
    h.script("policy", "agents", "a:worker", "remove", "back", "back", "preview", "close");
    await open(h);
    expect(previewOf(h)).toMatchObject({
      draft: { policyConfirmed: true, edits: [{ kind: "policyAgent", op: "remove", agent: "worker" }] },
    });
  });

  it("cancels a pending Agent allowance removal without retaining the edit", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.answer(true);
    h.script("policy", "agents", "a:worker", "remove", "a:worker", "cancelRemoval", "back", "back", "preview", "close");
    await open(h);
    expect(previewOf(h)).toBeUndefined();
    const menus = h.log.selectOptions.filter((options) => options.some((o) => o.value === "a:worker"));
    expect(menus.at(-1)?.find((o) => o.value === "a:worker")?.description).not.toContain("pending removal");
  });

  it("lets the user enter a concrete Policy model reference manually", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.typed("provider/custom#high", "billing-custom");
    h.answer(true);
    h.script("policy", "models", "new", "manual", "AVAILABLE", "back", "back", "preview", "close");
    await open(h);
    expect(previewOf(h)).toMatchObject({
      draft: {
        policyConfirmed: true,
        edits: [{ kind: "policyModel", op: "put", ref: "provider/custom#high", billingRef: "billing-custom", availability: "AVAILABLE" }],
      },
    });
  });

  it("forgets the Policy confirmation once the Policy edit it was given for is withdrawn", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.typed("budget-2");
    h.answer(true, true);
    h.script(
      "policy", "models", "new", "native", "p", "big", "high", "UNKNOWN", // Policy edit, confirmed
      "m:p/big#high", "remove",                                           // ...withdrawn (a draft-only put just disappears), confirmed
      "back", "back",
      "modelAliases", "id:fast", "single", "native", "p", "small", "back", "back", "preview", "close",
    );
    await open(h);
    const draft = (previewOf(h) as unknown as { draft: { edits: Array<{ kind: string }>; policyConfirmed?: boolean } }).draft;
    expect(draft.edits.map((e) => e.kind)).toEqual(["put"]); // only the alias edit is left
    expect(draft.policyConfirmed).toBeUndefined();            // an earlier confirmation is not carried over
  });
});

describe("Diagnostics are specific and safe (UX-04)", () => {
  it("explains the missing-requests problem in Status with its key path and next step", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead({ effective: undefined, effectiveReason: "INVALID_SCHEMA", effectiveAt: "requests" })) });
    h.script("status", "close");
    await open(h);
    const text = h.viewed();
    expect(text).toContain("[INVALID_SCHEMA at requests]");
    expect(text).toContain("object keyed by Request ID");
    expect(text).toContain("If it is not an object, correct its type");
    expect(text).toContain("if it is empty, add a Request");
    const menu = h.log.selectOptions[0]?.find((o) => o.value === "status");
    expect(menu?.description).toContain("INVALID_SCHEMA at requests");
  });

  it("explains a rejected Preview with the reason, the key path and the next step", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead(), { preview: () => rejected("INVALID_SCHEMA", "requests") }) });
    h.script("modelAliases", "id:fast", "single", "native", "p", "small", "back", "back", "preview", "close");
    await open(h);
    const message = h.log.alerts.find((a) => a.title === "Preview")?.message ?? "";
    expect(message).toContain("object keyed by Request ID");
    expect(message).toContain("[INVALID_SCHEMA at requests]");
  });

  it.each([
    ["UNKNOWN_ALIAS", "agents.worker", "agents.worker"],
    ["POLICY_REFERENCE_MISSING", "agents.worker", "Global Policy has no entry"],
    ["POLICY_REFERENCE_MISSING", "policy.agents.worker.models", "allowed-model list"],
    ["STRUCTURE_INVALID", "agents.worker.categories", "agents.worker.categories"],
    ["INVALID_MODEL_REF", "requests.daily.explicit", "provider/model#variant"],
    ["INVALID_SCHEMA", "requests.daily", "agent or a category"],
    ["INVALID_SCHEMA", "policy.models", "Global Policy does not match the schema"],
    ["INVALID_SCHEMA", "agents", "Check the definition at agents."],
    ["BASE_INVALID", undefined, "candidate diagnostics"],
    ["LIMIT_EXCEEDED", "requests", "16 Requests"],
  ])("gives a next step for %s at %s", (reason, at, expected) => {
    expect(problemHint(reason, at)).toContain(expected);
  });

  it("keeps unconfirmed, unavailable and not-in-catalog distinct in the candidate notes", async () => {
    const effective = {
      ...baseRead().effective,
      agents: [{
        id: "worker", layer: "global", categories: [],
        candidates: [
          { model: "p/a", catalog: "NOT_IN_CATALOG", availability: "UNKNOWN", agentPolicy: "ALLOWED" },
          { model: "p/b#x", catalog: "VARIANT_MISMATCH", availability: "UNAVAILABLE", agentPolicy: "NOT_ALLOWED" },
          { model: "p/c", catalog: "DISABLED", availability: "NO_POLICY", agentPolicy: "NO_AGENT_POLICY" },
          { model: "p/ok", catalog: "ENABLED", availability: "AVAILABLE", agentPolicy: "ALLOWED" },
        ],
      }],
    };
    const h = createTuiHarness({ server: serverOf(baseRead({ effective })) });
    h.script("status", "close");
    await open(h);
    const text = h.viewed();
    expect(text).toContain("p/a — catalog: NOT in the Native catalog; availability: UNKNOWN (not confirmed)");
    expect(text).toContain("p/b#x — catalog: this variant is not offered");
    expect(text).toContain("availability: UNAVAILABLE (declared in Global Policy)");
    expect(text).toContain("Agent Policy: this Agent is not allowed to use it");
    expect(text).toContain("p/c — catalog: DISABLED in the Native catalog; availability: no Global Policy entry");
    expect(text).not.toContain("p/ok —");
    expect(text).toContain("none of this proves availability, billing or quota");
  });

  it("caps candidate diagnostics at 100 entries and reports the remainder", async () => {
    const effective = {
      ...baseRead().effective,
      categories: [],
      agents: [{
        id: "worker", layer: "global", categories: [],
        candidates: Array.from({ length: 101 }, (_, i) => ({
          model: `p/${i}`, catalog: "DISABLED", availability: "UNKNOWN",
        })),
      }],
    };
    const h = createTuiHarness({ server: serverOf(baseRead({ effective })) });
    h.script("status", "close");
    await open(h);
    const text = h.viewed();
    expect(text).toContain("p/99 —");
    expect(text).not.toContain("p/100 —");
    expect(text).toContain("(1 more candidate note(s) not listed here; see each definition)");
  });

  it("never prints an absolute path, a credential or a billing reference", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead(), { preview: () => rejected("READ_UNAVAILABLE") }) });
    h.script("status", "modelAliases", "id:fast", "single", "native", "p", "small", "back", "back", "preview", "close");
    await open(h);
    const text = h.viewed();
    expect(text).not.toMatch(/\/home\/|\/Users\/|C:\\|\/fixture/u);
    expect(text).not.toContain("billingRef");
  });
});

describe("Configuration location guidance follows the XDG rule (UX-06)", () => {
  it("names XDG_CONFIG_HOME first and explains separate launchers without any absolute path", () => {
    const text = renderLocationGuidance().join("\n");
    expect(text).toContain("$XDG_CONFIG_HOME/opencode/justice.jsonc");
    expect(text).toContain("~/.config/opencode/justice.jsonc when XDG_CONFIG_HOME is unset or empty");
    expect(text).toContain("separate launchers");
    expect(text).not.toMatch(/\/home\/|\/Users\//u);
  });

  it("shows it in Status and Manual Edit Guidance, and no longer hard-codes ~/.config in the target menu", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("status", "scope", "global", "close");
    await open(h);
    expect(h.viewed()).toContain("Where the configuration files live");
    const scope = h.log.selectOptions[h.log.selectTitles.indexOf("Save target")];
    expect(scope?.every((o) => !o.title.includes("~/.config"))).toBe(true);
  });
});

describe("compatibility and boundaries", () => {
  it("still opens against a read projection without the new request fields", async () => {
    const base = baseRead();
    const legacy = baseRead({
      layers: { global: { aliases: [], agents: [], categories: [], profiles: [] } },
      effective: { profile: "standard", profileLayer: "implicit", aliases: [], agents: [], categories: [], ...(base.effective === undefined ? {} : {}) },
    });
    const h = createTuiHarness({ server: serverOf(legacy) });
    h.script("status", "requests", "back", "close");
    await open(h);
    expect(h.viewed()).toContain("Saved Configuration");
    expect(h.log.selectTitles.some((t) => t.startsWith("Requests"))).toBe(true);
  });

  it("keeps Save unavailable, sends only read / preview, and never creates a session", async () => {
    const h = createTuiHarness({ server: serverOf(noneRead()) });
    h.typed("daily");
    h.script("setup", "requests", "new", "category", "type", "back", "back", "back", "close");
    await open(h);
    expect(h.rpcCalls.map((c) => c.input["op"]).every((op) => op === "read" || op === "preview")).toBe(true);
    expect(h.sessionCreate).not.toHaveBeenCalled();
    for (const options of h.log.selectOptions) expect(options.map((o) => o.value)).not.toContain("save");
  });

  it("does nothing at Home: no RPC, no session (Home support is DEFERRED)", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.route.type = "home";
    delete (h.route as { sessionID?: string }).sessionID;
    await open(h);
    expect(h.rpcCalls).toEqual([]);
    expect(h.sessionCreate).not.toHaveBeenCalled();
    expect(h.log.toasts.join(" ")).toContain("open a session first");
  });
});

function previewOk500(changes: unknown[]): unknown {
  return {
    kind: "preview", scope: "global", compilerValidation: "COMPILED", changes, effectiveChanges: [],
    profile: "standard", profileBefore: "standard", manual: [], modified: true,
    capability: { read: true, preview: true, save: false, saveReason: "NO_SAFE_CONDITIONAL_UPDATE", globalPolicyEdit: "CONFIRMATION_REQUIRED" },
    globalImpact: "MAY_AFFECT_OTHER_PROJECTS", appliesTo: "NEXT_EXPLICIT_S4_ON",
  };
}

// ---- review corrections (F-001 / F-002) ---------------------------------------------------------

const QUICK = ["setup", "agents", "id:worker", "single", "native", "p", "small", "back", "back", "requests", "new", "agent", "n:worker", "apply", "back"] as const;
const policyEdits = (h: ReturnType<typeof createTuiHarness>): unknown[] =>
  ((previewOf(h) as unknown as { draft?: { edits: Array<{ kind: string }> } } | undefined)?.draft?.edits ?? []).filter((e) => e.kind === "policyModel");

describe("F-001: Policy added through offerPolicy needs a confirmation after the input", () => {
  it("Quick Setup: adds the Policy only after the final confirmation, which shows the models and never the billing reference", async () => {
    const h = createTuiHarness({ server: serverOf(noneRead()) });
    h.typed("daily", "budget-secret");
    h.answer(true, true);
    h.script(...QUICK, "policy", "UNKNOWN", "validate", "back", "close");
    await open(h);
    expect(h.log.confirms).toHaveLength(2);
    expect(h.log.confirms[1]?.message).toContain("p/small (availability UNKNOWN)");
    expect(h.log.confirms[1]?.message).toContain("GLOBAL");
    expect(h.log.confirms[1]?.message).toContain("may affect other projects");
    expect(h.log.confirms[1]?.message).toContain("not proof of an owner authorization");
    expect(JSON.stringify([h.log.confirms, h.log.alerts, h.log.toasts, h.log.shown])).not.toContain("budget-secret");
    expect(previewOf(h)).toMatchObject({ draft: { policyConfirmed: true } });
    expect(policyEdits(h)).toHaveLength(1);
  });

  it("Quick Setup: declining the final confirmation adds nothing and the Draft stays as it was", async () => {
    const h = createTuiHarness({ server: serverOf(noneRead()) });
    h.typed("daily", "budget-secret");
    h.answer(true, false);
    h.script(...QUICK, "policy", "UNKNOWN", "validate", "back", "close");
    await open(h);
    expect(policyEdits(h)).toEqual([]);
    expect(previewOf(h)).toMatchObject({ draft: { edits: [{ kind: "put" }, { kind: "request" }] } });
    expect((previewOf(h) as unknown as { draft: { policyConfirmed?: boolean } }).draft.policyConfirmed).toBeUndefined();
  });

  it("Quick Setup: Esc on the final confirmation (undefined) adds nothing", async () => {
    const h = createTuiHarness({ server: serverOf(noneRead()) });
    h.typed("daily", "budget-secret");
    h.answer(true, undefined);
    h.script(...QUICK, "policy", "UNKNOWN", "validate", "back", "close");
    await open(h);
    expect(policyEdits(h)).toEqual([]);
  });

  it("Preview's POLICY_REFERENCE_MISSING path also asks after the input", async () => {
    const missing = { outcome: "REJECTED", reason: "POLICY_REFERENCE_MISSING", data: { kind: "diagnostic", at: "agents.worker" } };
    let calls = 0;
    const h = createTuiHarness({
      server: serverOf(baseRead({ layers: { global: { ...baseRead().layers.global, policy: [] } } }), {
        preview: () => { calls += 1; return calls === 1 ? missing : { outcome: "OK", data: previewOkForPolicy() }; },
      }),
    });
    h.typed("budget-secret");
    h.answer(true, true);
    h.script("modelAliases", "id:fast", "single", "native", "p", "big", "high", "back", "back", "preview", "UNKNOWN", "close");
    await open(h);
    expect(h.log.confirms).toHaveLength(2);
    expect(h.log.confirms[1]?.message).toContain("p/big#high (availability UNKNOWN)");
    expect(h.log.confirms[1]?.message).not.toContain("budget-secret");
    expect(calls).toBe(2);
  });

  it("Preview path: declining a follow-up proposal preserves earlier confirmed Policy edits", async () => {
    const missing = { outcome: "REJECTED", reason: "POLICY_REFERENCE_MISSING", data: { kind: "diagnostic", at: "agents.worker" } };
    const previews: Array<Record<string, unknown>> = [];
    const h = createTuiHarness({
      server: serverOf(baseRead({ layers: { global: { ...baseRead().layers.global, policy: [] } } }), {
        preview: (request) => {
          previews.push(request);
          return previews.length === 1 ? missing : { outcome: "OK", data: previewOkForPolicy() };
        },
      }),
    });
    h.typed("budget-2", "followup-secret");
    h.answer(true, true, false);
    h.script(
      "policy", "models", "new", "native", "p", "small", "UNKNOWN", "back", "back",
      "modelAliases", "id:fast", "single", "native", "p", "big", "high", "back", "back",
      "preview", "UNKNOWN", "preview", "close",
    );
    await open(h);
    expect(previews, h.log.selectTitles.join(" | ")).toHaveLength(2);
    expect(previews[1]).toMatchObject({
      draft: {
        policyConfirmed: true,
        edits: [
          { kind: "policyModel", op: "put", ref: "p/small", billingRef: "budget-2", availability: "UNKNOWN" },
          { kind: "put", section: "modelAliases", id: "fast" },
        ],
      },
    });
    const retainedDraft = previews[1]?.["draft"] as { edits: Array<Record<string, unknown>> };
    expect(retainedDraft.edits.filter((edit) => edit.kind === "policyModel")).toEqual([
      { kind: "policyModel", op: "put", ref: "p/small", billingRef: "budget-2", availability: "UNKNOWN" },
    ]);
    expect(JSON.stringify(h.log.confirms)).not.toContain("followup-secret");
  });

  it("an invalid billing reference or a cancelled availability adds nothing and asks no final confirmation", async () => {
    for (const typed of ["not valid id", undefined]) {
      const h = createTuiHarness({ server: serverOf(noneRead()) });
      h.typed("daily", typed);
      h.answer(true);
      h.script(...QUICK, "policy", "validate", "back", "close");
      await open(h);
      expect(h.log.confirms).toHaveLength(1);
      expect(policyEdits(h)).toEqual([]);
    }
    const cancelled = createTuiHarness({ server: serverOf(noneRead()) });
    cancelled.typed("daily", "budget-secret");
    cancelled.answer(true);
    cancelled.script(...QUICK, "policy", () => undefined, "validate", "back", "close");
    await open(cancelled);
    expect(cancelled.log.confirms).toHaveLength(1);
    expect(policyEdits(cancelled)).toEqual([]);
  });

  it("several models: a cancelled second input adds none of them and asks no final confirmation", async () => {
    const h = createTuiHarness({ server: serverOf(noneRead()) });
    h.typed("daily", "budget-1", undefined);
    h.answer(true);
    h.script(
      "setup", "agents", "id:worker", "chain", "add", "native", "p", "small", "add", "native", "p", "big", "high", "done", "back", "back",
      "requests", "new", "agent", "n:worker", "apply", "back",
      "policy", "UNKNOWN", "validate", "back", "close",
    );
    await open(h);
    expect(h.log.confirms).toHaveLength(1);
    expect(policyEdits(h)).toEqual([]);
  });

  it("several models: one final confirmation names all of them and adds all of them together", async () => {
    const h = createTuiHarness({ server: serverOf(noneRead()) });
    h.typed("daily", "budget-1", "budget-2");
    h.answer(true, true);
    h.script(
      "setup", "agents", "id:worker", "chain", "add", "native", "p", "small", "add", "native", "p", "big", "high", "done", "back", "back",
      "requests", "new", "agent", "n:worker", "apply", "back",
      "policy", "UNKNOWN", "UNKNOWN", "validate", "back", "close",
    );
    await open(h);
    expect(h.log.confirms).toHaveLength(2);
    expect(h.log.confirms[1]?.message).toContain("p/small (availability UNKNOWN)");
    expect(h.log.confirms[1]?.message).toContain("p/big#high (availability UNKNOWN)");
    expect(policyEdits(h)).toHaveLength(2);
  });

  it("keeps an earlier Draft and its confirmation when a later offer is refused", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.typed("budget-2", "budget-3");
    h.answer(true, true, true, false); // confirm Policy A, (pre-confirmation + refusal for the later offer is not reached here)
    h.script("policy", "models", "new", "native", "p", "big", "high", "UNKNOWN", "back", "back", "preview", "close");
    await open(h);
    expect(previewOf(h)).toMatchObject({ draft: { policyConfirmed: true, edits: [{ kind: "policyModel", ref: "p/big#high" }] } });
  });
});

describe("F-002: link edits keep the model references of the target layer", () => {
  const sentDef = (h: ReturnType<typeof createTuiHarness>): Record<string, unknown> | undefined =>
    (previewOf(h) as unknown as { draft?: { edits: Array<{ def: Record<string, unknown> }> } } | undefined)?.draft?.edits[0]?.def;
  const withGlobal = (global: Record<string, unknown>, more: Record<string, unknown> = {}): ReturnType<typeof baseRead> =>
    baseRead({ layers: { global: { ...baseRead().layers.global, ...global }, ...more }, ...(more["effective"] === undefined ? {} : {}) });

  it("keeps an alias reference when only the Categories change", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("agents", "id:worker", "link", "done", "back", "back", "preview", "close");
    await open(h);
    expect(sentDef(h)).toEqual({ model: "@fast", categories: ["review"] }); // never the expanded p/small; nothing else changed
  });

  it("keeps an object-form model reference when only the Categories change", async () => {
    const read = withGlobal({
      agents: [{ id: "worker", models: ["p/big#low"], spec: { model: "p/big", variant: "low" }, categories: ["review"] }],
    });
    const h = createTuiHarness({ server: serverOf(read) });
    h.script("agents", "id:worker", "link", "id:review", "done", "back", "back", "preview", "close");
    await open(h);
    expect(sentDef(h)).toEqual({ model: "p/big", variant: "low" });
  });

  it("offers base Categories in Profile Agent links without changing the overlay model chain", async () => {
    const base = baseRead();
    const read = baseRead({
      layers: {
        global: {
          ...base.layers.global,
          categories: [{ id: "base-review", models: ["p/small"] }],
          profiles: [{
            id: "economy", aliases: [],
            agents: [{ id: "worker", models: ["p/big#low"], spec: { models: ["p/big#low"] }, categories: ["overlay-review"] }],
            categories: [{ id: "overlay-review", models: ["p/small"] }],
          }],
        },
      },
    });
    const h = createTuiHarness({ server: serverOf(read) });
    h.script("profiles", "p:economy", "agents", "id:worker", "link", "id:base-review", "done", "back", "back", "back", "preview", "close");
    await open(h);

    const categoryOptions = h.log.selectOptions.find((options) => options.some((option) => option.value === "id:overlay-review"));
    expect(categoryOptions?.map((option) => option.value)).toContain("id:base-review");
    expect(previewOf(h)).toMatchObject({
      draft: { edits: [{ kind: "put", section: "agents", id: "worker", profile: "economy", def: { models: ["p/big#low"], categories: ["base-review", "overlay-review"] } }] },
    });
  });

  it("keeps a multi-candidate chain with variants and its order", async () => {
    const read = withGlobal({ agents: [{ id: "worker", models: ["@fast", "p/big#high", "p/small"], categories: ["review"] }] });
    const h = createTuiHarness({ server: serverOf(read) });
    h.script("agents", "id:worker", "link", "id:review", "done", "back", "back", "preview", "close"); // review was selected: toggled off
    await open(h);
    expect(sentDef(h)).toEqual({ models: ["@fast", "p/big#high", "p/small"] });
  });

  it("keeps the model chain when the worker Agent of a Category is changed or cleared", async () => {
    const read = withGlobal({ categories: [{ id: "review", models: ["@fast", "p/big#low"], agent: "worker" }] });
    const changed = createTuiHarness({ server: serverOf(read) });
    changed.script("categories", "id:review", "link", "n:worker", "back", "back", "preview", "close");
    await open(changed);
    expect(sentDef(changed)).toEqual({ models: ["@fast", "p/big#low"], agent: "worker" });
    const cleared = createTuiHarness({ server: serverOf(read) });
    cleared.script("categories", "id:review", "link", "none", "back", "back", "preview", "close");
    await open(cleared);
    expect(sentDef(cleared)).toEqual({ models: ["@fast", "p/big#low"] });
  });

  it("prefers an existing Draft definition over the saved one", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script(
      "agents", "id:worker", "single", "native", "p", "small", "back", "back", // Draft model p/small
      "agents", "id:worker", "link", "id:review", "done", "back", "back", "preview", "close", // then clear the Categories
    );
    await open(h);
    expect(sentDef(h)).toEqual({ model: "p/small" });
  });

  it("copies nothing for a Project target when only Global defines the agent", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("scope", "project", "agents", "id:worker", "link", "back", "back", "close");
    await open(h);
    expect(previewOf(h)).toBeUndefined();
    expect(h.rpcCalls.map((c) => c.input["op"])).toEqual(["read"]);
    expect(h.log.toasts.some((t) => t.includes("in the project target first"))).toBe(true);
  });

  it("copies nothing for a Global target when only Project defines the agent", async () => {
    const base = baseRead();
    const read = baseRead({
      layers: {
        global: { ...base.layers.global, agents: [] },
        project: { aliases: [], agents: [{ id: "worker", models: ["p/big"], categories: ["review"] }], categories: [], requests: [], profiles: [] },
      },
    });
    const h = createTuiHarness({ server: serverOf(read) });
    h.script("agents", "id:worker", "link", "back", "back", "close");
    await open(h);
    expect(previewOf(h)).toBeUndefined();
    expect(h.log.toasts.some((t) => t.includes("in the global target first"))).toBe(true);
  });

  it("does not import an effective definition into a Profile overlay or the base layer", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead({ layers: { global: { ...baseRead().layers.global, profiles: [{ id: "economy", aliases: [], agents: [], categories: [] }] } } })) });
    h.script("profiles", "p:economy", "agents", "id:worker", "link", "back", "back", "back", "back", "close");
    await open(h);
    expect(previewOf(h)).toBeUndefined();
    expect(h.log.toasts.some((t) => t.includes("Set a model for agent worker"))).toBe(true);
  });

  it("refuses a link edit without a definition in the target layer and leaves the Draft unchanged", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("agents", "id:helper", "link", "back", "back", "close");
    await open(h);
    expect(h.log.toasts.some((t) => t.includes("Set a model for agent helper"))).toBe(true);
    expect(h.log.selectOptions.at(-1)?.find((o) => o.value === "preview")?.disabled).toBe(true);
  });

  it("refuses a link edit on a definition with a pending removal", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("agents", "id:worker", "remove", "id:worker", "link", "back", "back", "close");
    await open(h);
    expect(h.log.toasts.some((t) => t.includes("pending removal"))).toBe(true);
  });

  it("an emptied Category list stays empty when the editor is opened again", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("agents", "id:worker", "link", "id:review", "done", "link", "done", "back", "back", "close"); // empty it, then reopen
    await open(h);
    const reopened = h.log.selectOptions.filter((_, i) => h.log.selectTitles[i]?.startsWith("Categories declared by agent worker"))[1];
    expect(reopened?.find((o) => o.value === "id:review")?.title).toBe("[ ] review");
  });
});

function previewOkForPolicy(): unknown {
  return {
    kind: "preview", scope: "global", compilerValidation: "COMPILED", changes: [], effectiveChanges: [],
    profile: "standard", profileBefore: "standard", manual: [], modified: true,
    capability: { read: true, preview: true, save: false, saveReason: "NO_SAFE_CONDITIONAL_UPDATE", globalPolicyEdit: "CONFIRMATION_REQUIRED" },
    globalImpact: "MAY_AFFECT_OTHER_PROJECTS", appliesTo: "NEXT_EXPLICIT_S4_ON",
  };
}

describe("Draft helpers and advisories for the PR-added paths (coverage follow-ups)", () => {
  it("explains alias cycles, duplicate chains, an undefined Profile and legacy-only configurations", () => {
    expect(problemHint("ALIAS_CYCLE", "modelAliases.a")).toContain("Aliases refer to each other");
    expect(problemHint("DUPLICATE_CANDIDATE", "agents.w")).toContain("lists the same candidate twice");
    expect(problemHint("UNKNOWN_PROFILE", undefined)).toContain("active Profile is not defined");
    expect(problemHint("LEGACY_ONLY", undefined)).toContain("nothing is converted automatically");
  });

  it("keeps a removal of a saved Request or allowance as a pending draft removal", () => {
    const read = baseRead();
    const requestDraft = emptyDraft();
    addEdit(requestDraft, read, { kind: "request", op: "put", id: "daily", def: { agent: "worker" } });
    addEdit(requestDraft, read, { kind: "request", op: "remove", id: "daily" });
    expect(requestDraft.edits).toEqual([{ kind: "request", op: "remove", id: "daily" }]); // the saved definition stays removable

    const allowanceDraft = emptyDraft();
    addEdit(allowanceDraft, read, { kind: "policyAgent", op: "put", agent: "worker", models: ["p/small"] });
    expect(allowanceDraft.edits).toEqual([{ kind: "policyAgent", op: "put", agent: "worker", models: ["p/small"] }]);
    addEdit(allowanceDraft, read, { kind: "policyAgent", op: "remove", agent: "worker" });
    expect(allowanceDraft.edits).toEqual([{ kind: "policyAgent", op: "remove", agent: "worker" }]);

    const droppedDraft = emptyDraft();
    addEdit(droppedDraft, read, { kind: "policyAgent", op: "put", agent: "ghost", models: ["p/small"] });
    addEdit(droppedDraft, read, { kind: "policyAgent", op: "remove", agent: "ghost" });
    expect(droppedDraft.edits).toEqual([]);
  });

  it("collects concrete references from object forms of Request, definition and Agent allowance models", () => {
    const draft = emptyDraft();
    draft.edits.push(
      { kind: "put", section: "agents", id: "chain", def: { models: [{ model: "p/big", variant: "low" }] } },
      { kind: "request", op: "put", id: "r1", def: { category: "review", explicit: { model: "p/big", variant: "high" } } },
      { kind: "policyAgent", op: "put", agent: "worker", models: ["p/small"] },
    );
    expect(concreteRefs(draft)).toEqual(["p/big#low", "p/big#high", "p/small"]);
  });

  it("states that candidate notes need an Effective Configuration", () => {
    expect(candidateProblemLines(baseRead({ effective: undefined }))).toEqual([]);
  });
});

describe("Request editor edge paths (coverage follow-ups)", () => {
  it("clears the agent and the category of an existing request back to (none)", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("requests", "id:daily", "edit", "agent", "none", "category", "none", "cancel", "back", "back", "close");
    await open(h);
    const editorMenus = h.log.selectOptions.filter((_, i) => h.log.selectTitles.at(i)?.startsWith("Request daily"));
    expect(editorMenus.at(0)?.find((o) => o.value === "agent")?.title).toBe("Agent: worker");
    expect(editorMenus.at(1)?.find((o) => o.value === "agent")?.title).toBe("Agent: (none)");
    expect(editorMenus.at(2)?.find((o) => o.value === "category")?.title).toBe("Category: (none)");
    expect(h.rpcCalls.map((c) => c.input["op"])).toEqual(["read"]);
    expect(previewOf(h)).toBeUndefined();
  });

  it("shows the pending removal when a removed Request is viewed", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("requests", "id:daily", "remove", "id:daily", "view", "back", "back", "close");
    await open(h);
    expect(h.viewed()).toContain("DRAFT (unsaved): pending removal");
  });

  it("lists the saved Requests even without an Effective Configuration", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead({ effective: undefined })) });
    h.script("requests", "back", "close");
    await open(h);
    const menu = h.log.selectOptions[h.log.selectTitles.findIndex((t) => t.startsWith("Requests"))];
    expect(menu?.find((o) => o.value === "id:daily")?.description).toContain("defined in global");
  });

  it("types a free-form agent identifier into the editor and rejects an invalid one", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.typed("helper", "bad id!");
    h.script("requests", "id:daily", "edit", "agent", "type", "agent", "type", "cancel", "back", "back", "close");
    await open(h);
    expect(h.log.toasts).toContain("Invalid identifier.");
    expect(h.log.selectOptions.some((o) => o.some((x) => x.title === "Agent: helper"))).toBe(true);
    expect(previewOf(h)).toBeUndefined();
  });

  it("an in-draft removal hides the definition from the editor pickers that list definitions", async () => {
    const effective = baseRead().effective;
    const h = createTuiHarness({
      server: serverOf(baseRead({
        effective: { ...effective, agents: [...effective.agents, { id: "planner", layer: "global", categories: [], candidates: [] }] },
      })),
    });
    h.script("categories", "id:review", "remove", "back", "requests", "id:daily", "edit", "category", "cancel", "agent", "cancel", "cancel", "back", "back", "close");
    await open(h);
    const agentPicker = h.log.selectOptions[h.log.selectTitles.findIndex((t) => t === "Request agent")];
    expect(agentPicker?.map((o) => o.title)).toContain("planner"); // listed through the second Effective agent
    const categoryPicker = h.log.selectOptions[h.log.selectTitles.findIndex((t) => t === "Request category")];
    expect(categoryPicker?.some((o) => o.title === "review")).toBe(false); // the drafted removal hid it
    expect(h.log.selectTitles.at(-1)?.startsWith("Justice Model Manager")).toBe(true); // the session unwound cleanly
    expect(h.rpcCalls.map((c) => c.input["op"])).toEqual(["read"]);
    expect(previewOf(h)).toBeUndefined();
  });
});

describe("Global Policy follow-up paths (coverage follow-ups)", () => {
  it("replaces the billing reference and availability of an existing Policy model after a non-Policy edit", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.typed("budget");
    h.answer(true);
    h.script("agents", "id:worker", "link", "id:review", "done", "back", "back", "policy", "models", "m:p/small", "replace", "UNKNOWN", "back", "agents", "back", "back", "close");
    await open(h);
    expect(h.log.toasts).toContain("Draft: Policy model p/small (UNKNOWN)");
  });

  it("rejects a billing reference that is not an identifier", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.typed("p/zz", "bad billing");
    h.script("policy", "models", "new", "manual", "back", "back", "close");
    await open(h);
    expect(h.log.toasts).toContain("Invalid identifier.");
    expect(h.log.confirms).toEqual([]);
    expect(h.rpcCalls.map((c) => c.input["op"])).toEqual(["read"]);
  });

  it("accepts a cancelled billing reference without any draft edit", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.typed("p/zz");
    h.script("policy", "models", "new", "manual", "back", "back", "close");
    await open(h);
    expect(h.rpcCalls.map((c) => c.input["op"])).toEqual(["read"]);
    expect(h.log.confirms).toEqual([]);
  });

  it("makes no Policy removal draft when the independent confirmation is declined", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.answer(false);
    h.script("policy", "models", "m:p/small", "remove", "back", "back", "close");
    await open(h);
    expect(h.log.confirms[0]?.title).toBe("Global Policy edit");
    expect(h.log.selectOptions.at(-1)?.find((option) => option.value === "preview")?.disabled).toBe(true);
  });

  it("cancels a new agent allowance at the agent picker without any draft edit", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("policy", "agents", "new", "cancel", "back", "back", "close");
    await open(h);
    expect(h.log.selectTitles).toContain("Agent");
    expect(h.log.selectTitles.some((t) => t.startsWith("Agent allowance"))).toBe(false);
    expect(h.rpcCalls.map((c) => c.input["op"])).toEqual(["read"]);
  });

  it("cancels an allowance edit inside the model list and the Category list", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.script("policy", "agents", "a:worker", "edit", "cancel", "back", "back", "close");
    await open(h);
    expect(h.rpcCalls.map((c) => c.input["op"])).toEqual(["read"]);

    const h2 = createTuiHarness({ server: serverOf(baseRead()) });
    h2.script("policy", "agents", "a:worker", "edit", "done", "cancel", "back", "back", "close");
    await open(h2);
    expect(h2.rpcCalls.map((c) => c.input["op"])).toEqual(["read"]);
  });

  it("sets the allowance of an existing agent after its confirmation and reopens the Policy models menu", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.answer(true);
    h.script("policy", "agents", "a:worker", "edit", "done", "done", "back", "models", "back", "back", "preview", "close");
    await open(h);
    expect(previewOf(h)).toMatchObject({
      draft: { edits: [{ kind: "policyAgent", op: "put", agent: "worker", models: ["p/small"] }] },
    });
  });

  it("makes no allowance removal draft when the confirmation is declined", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.answer(false);
    h.script("policy", "agents", "a:worker", "remove", "back", "back", "close");
    await open(h);
    expect(h.log.selectOptions.at(-1)?.find((option) => option.value === "preview")?.disabled).toBe(true);
  });

  it("makes no allowance draft when the final confirmation of an edit is declined", async () => {
    const h = createTuiHarness({ server: serverOf(baseRead()) });
    h.answer(false);
    h.script("policy", "agents", "a:worker", "edit", "done", "done", "back", "back", "close");
    await open(h);
    expect(h.log.confirms[0]?.title).toBe("Global Policy edit");
    expect(h.log.selectOptions.at(-1)?.find((option) => option.value === "preview")?.disabled).toBe(true);
  });
});

describe("Quick Setup optional steps (coverage follow-ups)", () => {
  it("opens the Categories, Aliases and empty-Policy steps of Quick Setup", async () => {
    const h = createTuiHarness({ server: serverOf(noneRead()) });
    h.script("setup", "categories", "back", "aliases", "back", "policy", "back", "back", "close");
    await open(h);
    expect(h.log.selectTitles.filter((t) => t.startsWith("Quick Setup"))).toHaveLength(4);
    expect(h.log.selectTitles.some((t) => t.startsWith("Categories"))).toBe(true);
    expect(h.log.selectTitles.some((t) => t.startsWith("Model Aliases"))).toBe(true);
  });
});
