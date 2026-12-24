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
type Event = { sessionID: string; model?: unknown; tools?: unknown; system: Part[] };
type Hook = (event: Event) => Promise<void>;
type Rpc = (input: unknown) => Promise<{ outcome: string; text?: string; data?: Record<string, unknown> }>;

async function harness(opts: { options?: Record<string, unknown>; port?: { read: (scope: "global" | "project") => Promise<unknown> }; agents?: Array<{ id: string; mode: string }>; failHookNamed?: number } = {}) {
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
    // `tool.hook` lets the Daily Advisory RPC register.
    tool: { hook: async () => plain, transform: async (cb?: (editor: { add: (tool: { id?: string }) => void }) => void) => {
      cb?.({ add: tool => toolIds.push(tool.id ?? "tool") });
      return plain;
    } },
    rpc: { register: async (definition: { id: string }, handlers: { execute: Rpc }) => { rpcs.set(definition.id, handlers.execute); return plain; } },
    command: { transform: async () => plain },
    skill: { transform: async () => plain },
    session: {
      get: async ({ sessionID }: { sessionID: string }) => ({ id: sessionID, projectID: "project", location: { directory: "/fixture" } }),
      hook: async (_name: string, cb: Hook) => {
        hookCalls += 1;
        if (opts.failHookNamed === hookCalls) throw new Error("hook registration failed");
        hooks.push(cb);
        return handleFor(`hook${hookCalls}`);
      },
    },
    agent: { list: async () => ({ location: { directory: "/fixture" }, data: opts.agents ?? [{ id: "worker", mode: "subagent" }] }) },
    model: { list: async () => ({ location: { directory: "/fixture" }, data: [{ id: "model", providerID: "fixture", enabled: true, variants: [] }] }) },
  };
  const adapter = (): JusticeV2AdapterPort => ({ ensureInitialized: async () => undefined, getJustice: () => null, log: async () => undefined }) as unknown as JusticeV2AdapterPort;
  const cleanup = await createJusticeV2Plugin({
    createAdapter: adapter,
    createDailyRuntime: async () => ({ state: "OFF", reason: "NOT_OPTED_IN" }),
    s4ConfigReadPort: (opts.port ?? LEGACY_ONLY) as never,
  }).setup(context as never);
  return { hooks, rpcs, toolIds, disposed, cleanup: async (): Promise<void> => { if (typeof cleanup === "function") await cleanup(); } };
}

const run = async (hooks: Hook[], event: Event): Promise<void> => { for (const h of hooks) await h(event); };
const TOOLS = { subagent: {} };
const MARKER = "[justice-delegation-map rev=1]";
const delegation = { enabled: true };
const MODERN = JSON.stringify({
  schemaVersion: 1,
  modelAliases: { fast: { model: "provider-a/model-a" } },
  agents: { scout: { model: "@fast", categories: ["search"] }, builder: { model: "@fast", categories: ["build"] } },
  categories: { search: { model: "@fast", agent: "scout" }, build: { model: "@fast", agent: "builder" } },
  requests: { explorer: { category: "search" }, implementer: { category: "build" } },
  policy: {
    models: { "provider-a/model-a": { billingRef: "subscription-a", availability: "AVAILABLE" } },
    agents: {
      scout: { models: ["provider-a/model-a"], categories: ["search"] },
      builder: { models: ["provider-a/model-a"], categories: ["build"] },
    },
  },
});
const modernPort = { read: async (scope: string): Promise<unknown> => scope === "global" ? { kind: "present", bytes: new TextEncoder().encode(MODERN) } : { kind: "absent" } };
const AGENTS = [{ id: "scout", mode: "subagent" }, { id: "builder", mode: "subagent" }, { id: "worker", mode: "subagent" }];
const mapParts = (event: Event): Part[] => event.system.filter(p => p.text.startsWith(MARKER));
const s4Status = async (h: Awaited<ReturnType<typeof harness>>): Promise<string | undefined> =>
  (await h.rpcs.get("justice-s4-advisory")?.({ command: "justice-s4-status", sessionID: "parent", directory: "/fixture" }))?.text;

describe("V2 plugin Delegation Map wiring", () => {
  it("default OFF: hook count and S4/preset behaviour unchanged (AC-01)", async () => {
    const h = await harness({ options: { s4: s4Config } });
    expect(h.hooks).toHaveLength(1);
    const withPreset = await harness({ options: { s4: s4Config, presets: { enabled: true } } });
    expect(withPreset.hooks).toHaveLength(2);
    const invalid = await harness({ options: { s4: s4Config, delegation: { enabled: "yes" } } });
    expect(invalid.hooks).toHaveLength(1);
    const event: Event = { sessionID: "parent", system: [], tools: TOOLS };
    await run(h.hooks, event);
    expect(mapParts(event)).toHaveLength(0);
    await h.cleanup(); await withPreset.cleanup(); await invalid.cleanup();
  });

  it("S4 OFF + delegation on: Map injected, S4 RPC status still OFF (AC-02)", async () => {
    const off = await harness({ options: { s4: s4Config }, agents: AGENTS });
    const offStatus = await s4Status(off);
    const h = await harness({ options: { s4: s4Config, delegation }, agents: AGENTS });
    expect(h.hooks).toHaveLength(2);
    const event: Event = { sessionID: "parent", system: [], tools: TOOLS };
    await run(h.hooks, event);
    expect(mapParts(event)).toHaveLength(1);
    expect(event.system.some(p => p.text.includes("CANDIDATE_ONLY"))).toBe(false);
    // The scope line carries a per-instance token; everything else must match.
    const comparable = (text: string | undefined): string | undefined => text?.replace(/^scope=.*$/mu, "scope=");
    expect(comparable(await s4Status(h))).toBe(comparable(offStatus));
    await off.cleanup(); await h.cleanup();
  });

  it("S4 ON + delegation on: S4 guidance identical, Map once with own marker (AC-03)", async () => {
    const guidance = async (withMap: boolean): Promise<{ s4: string[]; maps: Part[] }> => {
      const h = await harness({ options: { s4: s4Config, ...(withMap ? { delegation } : {}) }, agents: AGENTS });
      await h.rpcs.get("justice-s4-advisory")?.({ command: "justice-s4-on", sessionID: "parent", directory: "/fixture" });
      const event: Event = { sessionID: "parent", system: [], tools: TOOLS };
      await run(h.hooks, event);
      await run(h.hooks, event);
      await h.cleanup();
      return { s4: event.system.filter(p => !p.text.startsWith(MARKER)).map(p => p.text), maps: mapParts(event) };
    };
    const base = await guidance(false);
    const both = await guidance(true);
    expect(base.s4.some(t => t.includes("CANDIDATE_ONLY"))).toBe(true);
    expect(both.s4).toEqual(base.s4);
    expect(both.maps).toHaveLength(1);
  });

  it("Freedom absent: NOT registered lines, no general/explore fallback claim (AC-04)", async () => {
    const h = await harness({ options: { delegation }, port: modernPort, agents: [{ id: "worker", mode: "subagent" }] });
    const event: Event = { sessionID: "parent", system: [], tools: TOOLS };
    await run(h.hooks, event);
    const text = mapParts(event)[0]?.text ?? "";
    expect(text).toContain("NOT registered");
    expect(text).toContain("scout [NOT registered]");
    expect(text).toContain("builder [NOT registered]");
    expect(text).not.toMatch(/\bgeneral\b|\bexplore\b/);
    await h.cleanup();
  });

  it("delegation registration throwing: S4, preset and justice_review still registered (fail-open)", async () => {
    // hook order: preset(1), s4(2), delegation(3)
    const h = await harness({ options: { s4: s4Config, presets: { enabled: true }, delegation }, failHookNamed: 3 });
    expect(h.hooks).toHaveLength(2);
    expect(h.rpcs.has("justice-s4-advisory")).toBe(true);
    expect(h.toolIds).toHaveLength(1);
    await expect(h.cleanup()).resolves.toBeUndefined();
  });

  it("cleanup disposes delegation before S4", async () => {
    const h = await harness({ options: { s4: s4Config, delegation }, agents: AGENTS });
    await h.cleanup();
    expect(h.disposed.filter(l => l === "hook1" || l === "hook2")).toEqual(["hook2", "hook1"]);
  });
});

describe("V2 plugin observation identity", () => {
  it("shows the same instance and location tokens in Daily and S4 STATUS", async () => {
    const h = await harness({ options: { s4: s4Config }, agents: AGENTS });
    const request = (command: string): unknown => ({ command, sessionID: "parent", directory: "/fixture" });
    const daily = (await h.rpcs.get("justice-daily-advisory")?.(request("justice-status")))?.text;
    const s4 = (await h.rpcs.get("justice-s4-advisory")?.(request("justice-s4-status")))?.text;
    const tokens = (text: string | undefined): string | undefined =>
      /instance=[0-9a-f]{16} location=[0-9a-f]{16}/u.exec(text ?? "")?.[0];
    expect(tokens(daily)).toBeDefined();
    expect(tokens(s4)).toBe(tokens(daily));
    await h.cleanup();
  });
});
