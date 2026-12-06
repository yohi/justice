import { describe, expect, it, vi } from "vitest";
import type { NativeSnapshot } from "../../src/core/s4-model-config/compile";
import type { S4StatusSnapshot } from "../../src/runtime/s4-advisory";
import type { ConfigReadPort, ReadResult } from "../../src/runtime/s4-model-config/loader";
import {
  createModelConfigFixedResponder,
  createModelConfigManager,
  parseManagerRequest,
} from "../../src/runtime/s4-model-config/manager-rpc";
import { parseConcreteRefBounded } from "../../src/runtime/s4-model-config/model-ref";
import { createModelConfigStore } from "../../src/runtime/s4-model-config/store";
import { createModelConfigTuiPlugin } from "../../src/runtime/s4-model-tui";
import { createTuiHarness } from "../helpers/model-tui-harness";

// TUI <-> real Server manager (real store over an injected in-memory file port, injected Native lists).
// This is a Mock-Host contract: it does not prove rendering or behaviour on a fixed Host.

const enc = (text: string): ReadResult => ({ kind: "present", bytes: new TextEncoder().encode(text) });
const GLOBAL = `{
  // global layer
  "schemaVersion": 1,
  "modelAliases": { "fast": { "model": "p/small" } },
  "agents": { "worker": { "model": "@fast", "categories": ["review"] } },
  "categories": { "review": { "model": "@fast", "agent": "worker" } },
  "requests": { "r": { "agent": "worker" } },
  "policy": { "models": {
    "p/small": { "billingRef": "budget-secret", "availability": "AVAILABLE" },
    "p/big#low": { "billingRef": "budget-secret", "availability": "AVAILABLE" },
  } },
}
`;
const NATIVE: NativeSnapshot = {
  nativeAgents: new Set(["worker"]),
  catalog: [
    { provider: "p", model: "small", enabled: true },
    { provider: "p", model: "big", enabled: true },
    { provider: "p", model: "big", variant: "low", enabled: true },
    { provider: "p", model: "big", variant: "high", enabled: true },
  ],
  nativeModels: new Map(),
};

function wire(files: { global?: ReadResult; project?: ReadResult } = { global: enc(GLOBAL) }) {
  const port: ConfigReadPort = { read: async (scope) => (scope === "global" ? files.global : files.project) ?? { kind: "absent" } };
  const store = createModelConfigStore({ configPort: port, parseConcrete: async () => parseConcreteRefBounded, readNative: async () => NATIVE });
  const OFF: S4StatusSnapshot = { state: "OFF", advisoryOnly: true };
  const snapshotOf = vi.fn((): S4StatusSnapshot => OFF);
  const manager = createModelConfigManager({
    directory: "/fixture", projectID: "project", store, legacySpecified: false,
    getSession: async (id) => ({ id, projectID: "project", location: { directory: "/fixture" } }),
    snapshotOf,
  });
  const h = createTuiHarness({
    server: (input) => {
      expect(parseManagerRequest(input)).not.toBeNull(); // every request the TUI sends is schema-valid
      return manager.handle(input);
    },
  });
  createModelConfigTuiPlugin().setup(h.ctx);
  return { h, files, manager, snapshotOf, original: files.global };
}
const viewed = (h: ReturnType<typeof createTuiHarness>): string => h.viewed();

describe("TUI with the real Server manager", () => {
  it("previews an alias edit end to end: effective diff and manual steps, nothing written, S4 untouched", async () => {
    const { h, files, snapshotOf, original } = wire();
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "big", "low", "back", "back", "preview", "close");
    await h.command().run();
    const text = viewed(h);
    expect(text).toContain("ADDED    modelAliases.deep");
    expect(text).toContain("alias deep: (none) -> p/big#low");
    expect(text).toContain('SET     ["modelAliases","deep"] = {"model":"p/big#low"}');
    expect(text).toContain("Save is UNAVAILABLE");
    expect(text).toContain("Global — may affect other projects");
    expect(files.global).toBe(original);
    expect(snapshotOf).toHaveBeenCalled();
    expect(h.rpcCalls.map((c) => c.input.op)).toEqual(["read", "preview"]);
  });

  it("walks the Global Policy flow with explicit confirmation and redacts the billing reference", async () => {
    const { h } = wire();
    h.typed("deep", "budget-1");
    h.answer(true, true); // pre-confirmation, then the independent confirmation after the input
    h.script("modelAliases", "new", "single", "native", "p", "big", "high", "back", "back", "preview", "UNKNOWN", () => undefined, "close");
    await h.command().run();
    const text = viewed(h);
    expect(text).toContain("ADDED    policy.models.p/big#high");
    expect(text).toContain('SET     ["policy","models","p/big#high"] = {"availability":"UNKNOWN"}')
    expect(text).toContain("billingRef is not displayed: enter your own value")
    expect(text).not.toContain("<billingRef>");
    expect(text).not.toContain("budget-1");
    expect(text).not.toContain("budget-secret");
    expect(h.log.confirms).toHaveLength(2);
    expect(h.log.confirms.map((c) => c.message).join("\n")).not.toContain("budget-1");
  });

  it("previews a Project-scope draft as project-only", async () => {
    const { h } = wire({ global: enc(GLOBAL), project: enc('{ "schemaVersion": 1 }\n') });
    h.script("scope", "project", "agents", "id:worker", "single", "native", "p", "small", "back", "back", "preview", "close");
    await h.command().run();
    const text = viewed(h);
    expect(text).toContain("Project <project root>/.opencode/justice.jsonc");
    expect(text).toContain("Impact: this project only.");
    expect(h.rpcCalls.find((c) => c.input.op === "preview")?.input).toMatchObject({ draft: { scope: "project" } });
  });

  it("reloads on STALE_REVISION, discards the stale draft instead of rebasing it, and never reuses the old preview", async () => {
    const { h, files } = wire();
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back");
    h.script((o) => { files.global = enc(GLOBAL + "// edited elsewhere\n"); return h.pick("preview")(o); }, "manual", "close");
    await h.command().run();
    const previews = h.rpcCalls.filter((c) => c.input.op === "preview");
    expect(previews).toHaveLength(1);
    const alerts = h.log.alerts.map((a) => a.message).join(" ");
    expect(alerts).toContain("STALE_REVISION");
    expect(alerts).toContain("discarded");
    expect(h.rpcCalls.map((c) => c.input.op)).toEqual(["read", "preview", "read"]);
    expect(viewed(h)).not.toContain('SET     ["modelAliases","deep"]');
  });

  it("never offers Save and never sends a save request with the production store (read-only)", async () => {
    const { h } = wire();
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", "preview", "manual", "close");
    await h.command().run();
    expect(h.rpcCalls.map((c) => c.input.op)).not.toContain("save");
    for (let i = 0; i < h.log.selectTitles.length; i += 1) {
      if (h.log.selectTitles[i]?.startsWith("Justice Model Manager")) {
        expect(h.log.selectOptions[i]?.map((o) => o.value)).not.toContain("save");
      }
    }
    expect(viewed(h)).toContain("Manual edit — target: Global $XDG_CONFIG_HOME/opencode/justice.jsonc");
  });

  it("shows the fixed reason when the Server cannot validate the Session location", async () => {
    const h = createTuiHarness({ server: createModelConfigFixedResponder("WORKSPACE_UNSUPPORTED") });
    createModelConfigTuiPlugin().setup(h.ctx);
    await h.command().run();
    expect(h.log.alerts[0]?.message).toContain("WORKSPACE_UNSUPPORTED");
  });

  it("shows DISPOSED and stops when the Server is disposed mid-session", async () => {
    const { h, manager } = wire();
    h.typed("deep");
    h.script("modelAliases", "new", "single", "native", "p", "small", "back", "back", (o) => { manager.dispose(); return h.pick("preview")(o); }, "close");
    await h.command().run();
    expect(h.log.alerts.map((a) => a.message).join(" ")).toContain("DISPOSED");
  });
});
