import { describe, expect, it } from "vitest";
import { createJusticeV2Plugin, type JusticeV2AdapterPort } from "../../src/opencode-v2-plugin";

const LEGACY_ONLY = { read: async (): Promise<{ kind: "absent" }> => ({ kind: "absent" }) };
const candidate = { provider: "fixture", model: "model", billingRef: "budget" };
const s4Config = {
  registry: {
    categories: [{ id: "review", profile: "p", enabled: true }],
    profiles: [{ id: "p", enabled: true, candidates: [candidate] }],
    bindings: [],
    workers: [{ category: "review", nativeAgent: "worker" }],
  },
  agents: [{ agent: "worker", profile: "p", categories: ["review"], allowed: [candidate] }],
  ownerAllowed: [candidate],
  allowedAgentCategoryBindings: [],
  allowedCategoryWorkerBindings: [{ categoryId: "review", workerAgentId: "worker", profileId: "p" }],
  availability: [{ candidate, state: "AVAILABLE" }],
  category: "review",
};

type Part = { type: string; text: string };
type Event = { sessionID: string; model?: unknown; system: Part[] };
type Hook = (event: Event) => Promise<void>;
type Rpc = (input: unknown) => Promise<{ outcome: string; text?: string; data?: Record<string, unknown> }>;

async function harness(opts: { options?: Record<string, unknown>; failFirstHook?: boolean; presetDisposeThrows?: boolean } = {}) {
  const hooks: Hook[] = [];
  const rpcs = new Map<string, Rpc>();
  const toolIds: string[] = [];
  const disposed: string[] = [];
  let hookCalls = 0;
  const handleFor = (label: string, throws = false) => ({
    dispose: async (): Promise<void> => {
      disposed.push(label);
      if (throws) throw new Error("dispose failed");
    },
  });
  const plain = handleFor("other");
  const context = {
    location: { directory: "/fixture", project: { id: "project" } },
    options: opts.options,
    tool: { transform: async (cb?: (editor: { add: (tool: { id?: string }) => void }) => void) => {
      cb?.({ add: tool => toolIds.push(tool.id ?? "tool") });
      return plain;
    } },
    rpc: { register: async (definition: { id: string }, handlers: { execute: Rpc }) => { rpcs.set(definition.id, handlers.execute); return plain; } },
    command: { transform: async () => plain },
    session: {
      get: async ({ sessionID }: { sessionID: string }) => ({ id: sessionID, projectID: "project", location: { directory: "/fixture" } }),
      hook: async (_name: string, cb: Hook) => {
        hookCalls += 1;
        if (opts.failFirstHook === true && hookCalls === 1) throw new Error("hook registration failed");
        hooks.push(cb);
        return handleFor(hooks.length === 1 && opts.failFirstHook !== true ? "preset" : "s4", hooks.length === 1 && opts.presetDisposeThrows === true);
      },
    },
    agent: { list: async () => ({ location: { directory: "/fixture" }, data: [{ id: "worker", mode: "subagent" }] }) },
    model: { list: async () => ({ location: { directory: "/fixture" }, data: [{ id: "model", providerID: "fixture", enabled: true, variants: [] }] }) },
  };
  const adapter = (): JusticeV2AdapterPort => ({ ensureInitialized: async () => undefined, getJustice: () => null, log: async () => undefined }) as unknown as JusticeV2AdapterPort;
  const cleanup = await createJusticeV2Plugin({
    createAdapter: adapter,
    createDailyRuntime: async () => ({ state: "OFF", reason: "NOT_OPTED_IN" }),
    s4ConfigReadPort: LEGACY_ONLY,
  }).setup(context as never);
  return { hooks, rpcs, toolIds, disposed, cleanup: async (): Promise<void> => { if (typeof cleanup === "function") await cleanup(); } };
}

const run = async (hooks: Hook[], event: Event): Promise<void> => { for (const h of hooks) await h(event); };

describe("V2 plugin Model Preset wiring", () => {
  it("presets OFF by default: only S4's context hook is registered", async () => {
    const h = await harness({ options: { s4: s4Config } });
    expect(h.hooks).toHaveLength(1);
    await h.cleanup();
  });

  it("presets ON: a registered model receives exactly one preset part and S4 guidance still publishes", async () => {
    const h = await harness({ options: { s4: s4Config, presets: { enabled: true } } });
    expect(h.hooks).toHaveLength(2);
    await h.rpcs.get("justice-s4-advisory")?.({ command: "justice-s4-on", sessionID: "parent", directory: "/fixture" });
    const event: Event = { sessionID: "parent", model: { id: "gpt-6.2-sol" }, system: [] };
    await run(h.hooks, event);
    const preset = event.system.filter(part => !part.text.includes("CANDIDATE_ONLY"));
    expect(preset).toHaveLength(1);
    expect(event.system.some(part => part.text.includes("CANDIDATE_ONLY"))).toBe(true);
    await h.cleanup();
  });

  it("preset registration failure leaves S4, Daily and justice_review registered", async () => {
    const h = await harness({ options: { s4: s4Config, presets: { enabled: true } }, failFirstHook: true });
    expect(h.hooks).toHaveLength(1);
    expect(h.rpcs.has("justice-s4-advisory")).toBe(true);
    // Daily/Advisory registration surface is identical to the presets-OFF baseline.
    const baseline = await harness({ options: { s4: s4Config } });
    expect([...h.rpcs.keys()].sort()).toEqual([...baseline.rpcs.keys()].sort());
    await baseline.cleanup();
    expect(h.toolIds).toHaveLength(1); // the single justice_review tool
    await h.cleanup();
  });

  it("cleanup disposes the preset plugin before S4 and tolerates its dispose throwing", async () => {
    const h = await harness({ options: { s4: s4Config, presets: { enabled: true } }, presetDisposeThrows: true });
    await expect(h.cleanup()).resolves.toBeUndefined();
    const named = h.disposed.filter(label => label === "preset" || label === "s4");
    expect(named).toEqual(["preset", "s4"]);
  });

  it("Model Manager read exposes presets via the wired snapshot", async () => {
    const h = await harness({ options: { presets: { enabled: true } } });
    const event: Event = { sessionID: "parent", model: { id: "gpt-6.2-sol" }, system: [] };
    await run(h.hooks, event);
    const read = await h.rpcs.get("justice-model-config")?.({ op: "read", sessionID: "parent", directory: "/fixture" });
    expect(read).toMatchObject({ outcome: "OK", data: { presets: { status: "AVAILABLE", snapshot: { enabled: true, lastDecision: { state: "APPLIED" } } } } });
    await h.cleanup();
  });
});
