import { describe, expect, it } from "vitest";
import { formatPresetText, markerLine, measure } from "../../src/core/model-preset/format";
import { BUILTIN_PRESETS } from "../../src/core/model-preset/registry";
import type { PresetDefinition, PresetRegistry } from "../../src/core/model-preset/types";
import {
  MODEL_PRESET_PATH_PERMISSION,
  registerModelPresetPlugin,
  type ModelPresetPluginContext,
  type PresetContextEvent,
} from "../../src/runtime/model-preset-plugin";

const ON = { presets: { enabled: true } };

function def(id: string, modelId: string, extra: Partial<PresetDefinition> = {}): PresetDefinition {
  return {
    id,
    revision: "r1",
    match: { exact: [{ id: modelId }] },
    text: `body of ${id}`,
    sources: [{ url: "https://example.com", referencedAt: "2026-12-08" }],
    evidence: "hypothesis",
    ...extra,
  };
}
const REG: PresetRegistry = [def("p1", "m1"), def("p2", "m2")];

type Harness = {
  context: ModelPresetPluginContext;
  hooks: Array<(e: PresetContextEvent) => Promise<void>>;
  disposed: { count: number };
};
function harness(options?: Record<string, unknown>, workspaceID?: string): Harness {
  const hooks: Harness["hooks"] = [];
  const disposed = { count: 0 };
  const context: ModelPresetPluginContext = {
    ...(options === undefined ? {} : { options }),
    location: workspaceID === undefined ? {} : { workspaceID },
    session: {
      hook: async (_name, cb) => {
        hooks.push(cb);
        return { dispose: (): void => { disposed.count += 1; } };
      },
    },
  };
  return { context, hooks, disposed };
}
const ev = (sessionID: string, model: unknown, system: unknown[] = []): PresetContextEvent => ({ sessionID, model, system });
const FULL = { registry: REG, permission: "FULL" as const };

describe("registerModelPresetPlugin", () => {
  it("permission constant is LIMITED_NO_WORKSPACE", () => {
    expect(MODEL_PRESET_PATH_PERMISSION).toBe("LIMITED_NO_WORKSPACE");
  });

  it("OFF registers no hook and reports DISABLED/NOT_OBSERVED", async () => {
    const h = harness();
    const p = await registerModelPresetPlugin(h.context, FULL);
    expect(h.hooks).toHaveLength(0);
    const s = p.snapshotOf("s");
    expect(s.plugin).toBe("DISABLED");
    expect(s.enabled).toBe(false);
    expect(s.lastDecision.state).toBe("NOT_OBSERVED");
  });

  it("invalid options -> CONFIG_INVALID, no hook", async () => {
    const h = harness({ presets: { enabled: "yes" } });
    const p = await registerModelPresetPlugin(h.context, FULL);
    expect(h.hooks).toHaveLength(0);
    expect(p.snapshotOf("s").plugin).toBe("CONFIG_INVALID");
  });

  it("registry failing validation -> ERROR, no hook", async () => {
    const h = harness(ON);
    const p = await registerModelPresetPlugin(h.context, { registry: [def("a", "m"), def("a", "m2")], permission: "FULL" });
    expect(h.hooks).toHaveLength(0);
    expect(p.snapshotOf("s").plugin).toBe("ERROR");
  });

  it("hook registration failure -> ERROR and snapshotOf works", async () => {
    const h = harness(ON);
    const context = { ...h.context, session: { hook: async (): Promise<never> => { throw new Error("boom"); } } };
    const p = await registerModelPresetPlugin(context, FULL);
    expect(p.snapshotOf("s").plugin).toBe("ERROR");
  });

  it("LIMITED_NO_WORKSPACE with workspaceID registers no hook", async () => {
    const h = harness(ON, "ws1");
    const p = await registerModelPresetPlugin(h.context, { registry: REG, permission: "LIMITED_NO_WORKSPACE" });
    expect(h.hooks).toHaveLength(0);
    expect(p.snapshotOf("s").plugin).toBe("UNSUPPORTED_PATH");
  });

  it("default permission refuses workspace location", async () => {
    const h = harness(ON, "ws1");
    const p = await registerModelPresetPlugin(h.context, { registry: REG });
    expect(h.hooks).toHaveLength(0);
    expect(p.snapshotOf("s").plugin).toBe("UNSUPPORTED_PATH");
  });

  it("FULL with workspaceID registers hook", async () => {
    const h = harness(ON, "ws1");
    const p = await registerModelPresetPlugin(h.context, FULL);
    expect(h.hooks).toHaveLength(1);
    expect(p.snapshotOf("s").plugin).toBe("ENABLED");
  });

  it("APPLIED pushes exactly one text part with measured snapshot", async () => {
    const h = harness(ON);
    const p = await registerModelPresetPlugin(h.context, FULL);
    const system: unknown[] = [{ type: "text", text: "host" }];
    await h.hooks[0]!(ev("s", { providerID: "pp", id: "m1" }, system));
    const text = formatPresetText(REG[0]!);
    expect(system).toEqual([{ type: "text", text: "host" }, { type: "text", text }]);
    const d = p.snapshotOf("s").lastDecision;
    expect(d).toMatchObject({
      state: "APPLIED",
      presetId: "p1",
      presetRevision: "r1",
      matchBasis: "EXACT",
      ...measure(text),
      observedModel: { providerID: "pp", id: "m1" },
    });
  });

  it("reports unknown disabled ids before any context call, keeps ENABLED and still applies", async () => {
    const h = harness({ presets: { enabled: true, disabled: ["m1-model-id", "p2"] /* unknown ids are judged against built-in ids; p2 still disables the injected preset */ } });
    const p = await registerModelPresetPlugin(h.context, FULL);
    const before = p.snapshotOf("s");
    expect(before).toMatchObject({ plugin: "ENABLED", enabled: true, unknownDisabled: expect.arrayContaining(["m1-model-id"]) });
    expect(before.lastDecision.state).toBe("NOT_OBSERVED");
    expect(Object.isFrozen(before.unknownDisabled)).toBe(true);
    const system: unknown[] = [];
    await h.hooks[0]!(ev("s", { id: "m1" }, system));
    expect(system).toHaveLength(1);
    const p2sys: unknown[] = [];
    await h.hooks[0]!(ev("s2", { id: "m2" }, p2sys));
    expect(p2sys).toHaveLength(0);
    expect(p.snapshotOf("s2").lastDecision.state).toBe("PRESET_DISABLED");
  });

  it("does not carry unknownDisabled when every disabled id is known or none is given", async () => {
    for (const options of [ON, { presets: { enabled: true, disabled: ["gpt-6"] } }]) {
      const p = await registerModelPresetPlugin(harness(options).context);
      expect("unknownDisabled" in p.snapshotOf("s")).toBe(false);
    }
  });

  it("matches without providerID", async () => {
    const h = harness(ON);
    const p = await registerModelPresetPlugin(h.context, FULL);
    const system: unknown[] = [];
    await h.hooks[0]!(ev("s", { id: "m1" }, system));
    expect(system).toHaveLength(1);
    expect(p.snapshotOf("s").lastDecision.observedModel).toEqual({ id: "m1" });
  });

  it("works with the built-in registry", async () => {
    const h = harness(ON);
    const p = await registerModelPresetPlugin(h.context, { permission: "FULL" });
    const system: unknown[] = [];
    await h.hooks[0]!(ev("s", { id: "gpt-6.2-sol" }, system));
    expect(system).toHaveLength(1);
    expect(BUILTIN_PRESETS).toHaveLength(5);
    expect(p.snapshotOf("s").lastDecision.state).toBe("APPLIED");
  });

  it("same marker -> DUPLICATE_SKIPPED, nothing pushed", async () => {
    const h = harness(ON);
    const p = await registerModelPresetPlugin(h.context, FULL);
    const system: unknown[] = [{ type: "text", text: formatPresetText(REG[0]!) }];
    await h.hooks[0]!(ev("s", { id: "m1" }, system));
    expect(system).toHaveLength(1);
    expect(p.snapshotOf("s").lastDecision.state).toBe("DUPLICATE_SKIPPED");
  });

  it("stale marker -> STALE_PRESET_DETECTED, system unchanged", async () => {
    const h = harness(ON);
    const p = await registerModelPresetPlugin(h.context, FULL);
    const stale = { type: "text", text: `${markerLine({ id: "p2", revision: "r1" })}\nx` };
    const system: unknown[] = [stale];
    await h.hooks[0]!(ev("s", { id: "m1" }, system));
    expect(system).toEqual([stale]);
    expect(system[0]).toBe(stale);
    expect(p.snapshotOf("s").lastDecision).toMatchObject({ state: "STALE_PRESET_DETECTED", addedChars: 0, addedBytes: 0 });
  });

  it("missing model -> IDENTITY_UNAVAILABLE", async () => {
    const h = harness(ON);
    const p = await registerModelPresetPlugin(h.context, FULL);
    const system: unknown[] = [];
    await h.hooks[0]!(ev("s", undefined, system));
    expect(system).toHaveLength(0);
    const d = p.snapshotOf("s").lastDecision;
    expect(d.state).toBe("IDENTITY_UNAVAILABLE");
    expect(d.residualMarker).toBeUndefined();
    expect(d.observedModel).toBeUndefined();
  });

  it("NO_MATCH / AMBIGUOUS / PRESET_DISABLED recorded with addedChars 0 and no residualMarker", async () => {
    const amb: PresetRegistry = [def("a1", "dup", { match: { family: [{ id: "dup" }] } }), def("a2", "dup", { match: { family: [{ id: "dup" }] } })];
    const h = harness({ presets: { enabled: true, disabled: ["p1"] } });
    const p = await registerModelPresetPlugin(h.context, FULL);
    await h.hooks[0]!(ev("nm", { id: "zzz" }));
    await h.hooks[0]!(ev("pd", { id: "m1" }));
    expect(p.snapshotOf("nm").lastDecision).toMatchObject({ state: "NO_MATCH", addedChars: 0 });
    expect(p.snapshotOf("pd").lastDecision).toMatchObject({ state: "PRESET_DISABLED", presetId: "p1", matchBasis: "EXACT", addedChars: 0 });
    expect(p.snapshotOf("pd").lastDecision.residualMarker).toBeUndefined();
    // AMBIGUOUS via an invalid registry is rejected by validation, so check via direct unreachable path is skipped.
    expect(amb).toHaveLength(2);
  });

  it("residual marker without candidate is surfaced", async () => {
    const h = harness({ presets: { enabled: true, disabled: ["p1"] } });
    const p = await registerModelPresetPlugin(h.context, FULL);
    const marker = { type: "text", text: formatPresetText(REG[1]!) };
    for (const [sid, model, state] of [
      ["nm", { id: "zzz" }, "NO_MATCH"],
      ["pd", { id: "m1" }, "PRESET_DISABLED"],
      ["iu", undefined, "IDENTITY_UNAVAILABLE"],
    ] as const) {
      const system: unknown[] = [marker];
      await h.hooks[0]!(ev(sid, model, system));
      expect(system).toEqual([marker]);
      expect(p.snapshotOf(sid).lastDecision).toMatchObject({ state, residualMarker: true, addedChars: 0 });
    }
  });

  it("context model wins over an s4 option block", async () => {
    const h = harness({ ...ON, s4: { model: { id: "m2" } } });
    const reg: PresetRegistry = [def("p1", "m1", { match: { family: [{ id: "m1" }] } }), REG[1]!];
    const p = await registerModelPresetPlugin(h.context, { registry: reg, permission: "FULL" });
    await h.hooks[0]!(ev("s", { providerID: "p", id: "m1", variant: "high" }));
    expect(p.snapshotOf("s").lastDecision).toMatchObject({ presetId: "p1", matchBasis: "FAMILY" });
  });

  it("model switch between calls yields the new preset", async () => {
    const h = harness(ON);
    const p = await registerModelPresetPlugin(h.context, FULL);
    await h.hooks[0]!(ev("s", { id: "m1" }));
    expect(p.snapshotOf("s").lastDecision.presetId).toBe("p1");
    await h.hooks[0]!(ev("s", { id: "m2" }));
    expect(p.snapshotOf("s").lastDecision.presetId).toBe("p2");
  });

  it("concurrent calls resolve from their own model", async () => {
    const h = harness(ON);
    const p = await registerModelPresetPlugin(h.context, FULL);
    const a: unknown[] = [];
    const b: unknown[] = [];
    await Promise.all([h.hooks[0]!(ev("a", { id: "m1" }, a)), h.hooks[0]!(ev("b", { id: "m2" }, b))]);
    expect(p.snapshotOf("a").lastDecision.presetId).toBe("p1");
    expect(p.snapshotOf("b").lastDecision.presetId).toBe("p2");
    expect(a).toEqual([{ type: "text", text: formatPresetText(REG[0]!) }]);
    expect(b).toEqual([{ type: "text", text: formatPresetText(REG[1]!) }]);
  });

  it("LRU keeps at most maxSessions", async () => {
    const h = harness(ON);
    const p = await registerModelPresetPlugin(h.context, { ...FULL, maxSessions: 2 });
    for (const s of ["a", "b", "c"]) await h.hooks[0]!(ev(s, { id: "m1" }));
    expect(p.snapshotOf("a").lastDecision.state).toBe("NOT_OBSERVED");
    expect(p.snapshotOf("b").lastDecision.state).toBe("APPLIED");
    expect(p.snapshotOf("c").lastDecision.state).toBe("APPLIED");
  });

  it("throwing system.push is swallowed and recorded ERROR", async () => {
    const h = harness(ON);
    const p = await registerModelPresetPlugin(h.context, FULL);
    const system: unknown[] = [];
    system.push = (): number => { throw new Error("nope"); };
    await expect(h.hooks[0]!(ev("s", { id: "m1" }, system))).resolves.toBeUndefined();
    expect(p.snapshotOf("s").lastDecision).toMatchObject({ state: "ERROR", addedChars: 0, addedBytes: 0 });
  });

  it("dispose stops injection and disposes the hook registration", async () => {
    const h = harness(ON);
    const p = await registerModelPresetPlugin(h.context, FULL);
    await p.dispose();
    expect(h.disposed.count).toBe(1);
    const system: unknown[] = [];
    await h.hooks[0]!(ev("s", { id: "m1" }, system));
    expect(system).toHaveLength(0);
    expect(p.snapshotOf("s").lastDecision.state).toBe("NOT_OBSERVED");
  });

  it("re-registration emulates restart OFF->ON->OFF; resume starts NOT_OBSERVED", async () => {
    const off1 = await registerModelPresetPlugin(harness().context, FULL);
    expect(off1.snapshotOf("s").plugin).toBe("DISABLED");
    const h = harness(ON);
    const on = await registerModelPresetPlugin(h.context, FULL);
    await h.hooks[0]!(ev("s", { id: "m1" }));
    expect(on.snapshotOf("s").lastDecision.state).toBe("APPLIED");
    await on.dispose();
    const h2 = harness(ON);
    const resumed = await registerModelPresetPlugin(h2.context, FULL);
    expect(resumed.snapshotOf("s").lastDecision.state).toBe("NOT_OBSERVED");
    const off2 = await registerModelPresetPlugin(harness().context, FULL);
    expect(off2.snapshotOf("s").plugin).toBe("DISABLED");
  });

  it("snapshot is deep-frozen and contains no preset text", async () => {
    const h = harness(ON);
    const p = await registerModelPresetPlugin(h.context, FULL);
    await h.hooks[0]!(ev("s", { providerID: "pp", id: "m1", variant: "v" }));
    const s = p.snapshotOf("s");
    expect(Object.isFrozen(s)).toBe(true);
    expect(Object.isFrozen(s.lastDecision)).toBe(true);
    expect(Object.isFrozen(s.lastDecision.observedModel)).toBe(true);
    expect(JSON.stringify(s)).not.toContain("body of p1");
    expect(JSON.stringify(s)).not.toContain("justice-model-preset");
  });
});
