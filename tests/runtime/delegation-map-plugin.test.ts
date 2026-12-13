import { describe, expect, it } from "vitest";
import { DELEGATION_MARKER } from "../../src/core/delegation-map/map";
import {
  agentListingFromList,
  registerDelegationMapPlugin,
  type DelegationContextEvent,
  type DelegationPluginContext,
  type DelegationPluginOptions,
} from "../../src/runtime/delegation-map-plugin";
import type { ConfigReadPort, ReadResult } from "../../src/runtime/s4-model-config/loader";
import type { PolicySkillSource } from "../../src/runtime/delegation-policy-skill";

const GLOBAL = `{
  "schemaVersion": 1,
  "modelAliases": { "fast": { "model": "provider-a/model-a" } },
  "agents": {
    "scout": { "model": "@fast", "categories": ["search"] },
    "builder": { "model": "@fast", "categories": ["build"] },
    "critic": { "model": "@fast", "categories": ["review"] }
  },
  "categories": {
    "search": { "model": "@fast", "agent": "scout" },
    "build": { "model": "@fast", "agent": "builder" },
    "review": { "model": "@fast", "agent": "critic" }
  },
  "requests": {
    "explorer": { "category": "search" },
    "implementer": { "category": "build" },
    "reviewer": { "category": "review" }
  },
  "policy": {
    "models": { "provider-a/model-a": { "billingRef": "subscription-a", "availability": "AVAILABLE" } },
    "agents": {
      "scout": { "models": ["provider-a/model-a"], "categories": ["search"] },
      "builder": { "models": ["provider-a/model-a"], "categories": ["build"] },
      "critic": { "models": ["provider-a/model-a"], "categories": ["review"] }
    }
  }
}`;

class MemPort implements ConfigReadPort {
  constructor(
    public global: string | "ABSENT" | { unavailable: "ROOT_UNVERIFIED" | "READ_UNAVAILABLE" } | "THROW" = GLOBAL,
    public project: "ABSENT" | string = "ABSENT",
  ) {}
  async read(scope: "global" | "project"): Promise<ReadResult> {
    const layer = scope === "global" ? this.global : this.project;
    if (layer === "THROW") throw new Error("boom /home/secret");
    if (layer === "ABSENT") return { kind: "absent" };
    if (typeof layer === "string") return { kind: "present", bytes: new TextEncoder().encode(layer) };
    return { kind: "unavailable", reason: layer.unavailable };
  }
}

type Agents = Array<{ id: string; mode: string }>;
type Harness = {
  context: DelegationPluginContext;
  hooks: Array<(e: DelegationContextEvent) => Promise<void>>;
  state: { session: unknown; agents: unknown; agentListCalls: number; sessionThrows: boolean; agentThrows: boolean };
  port: MemPort;
  options: DelegationPluginOptions;
};

const okSession = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: "s1",
  projectID: "project",
  location: { directory: "/fixture" },
  ...extra,
});
const listOf = (data: Agents, directory = "/fixture"): unknown => ({ location: { directory }, data });
const AGENTS: Agents = [
  { id: "scout", mode: "subagent" },
  { id: "builder", mode: "all" },
  { id: "critic", mode: "primary" },
];

function harness(opts: {
  options?: Record<string, unknown>;
  location?: DelegationPluginContext["location"];
  port?: MemPort;
} = {}): Harness {
  const hooks: Harness["hooks"] = [];
  const state: Harness["state"] = { session: okSession(), agents: listOf(AGENTS), agentListCalls: 0, sessionThrows: false, agentThrows: false };
  const port = opts.port ?? new MemPort();
  const context: DelegationPluginContext = {
    options: opts.options ?? { delegation: { enabled: true } },
    location: opts.location ?? { directory: "/fixture", project: { id: "project" } },
    session: {
      get: async () => {
        if (state.sessionThrows) throw new Error("boom");
        return state.session;
      },
      hook: async (_name, cb) => {
        hooks.push(cb);
        return { dispose: (): void => undefined };
      },
    },
    agent: {
      list: async () => {
        state.agentListCalls += 1;
        if (state.agentThrows) throw new Error("boom");
        return state.agents;
      },
    },
  };
  return { context, hooks, state, port, options: { configReadPort: port } };
}

const SUBAGENT_TOOLS = { subagent: {}, read: {} };
const ev = (system: unknown[] = [], over: Partial<DelegationContextEvent> = {}): DelegationContextEvent => ({
  sessionID: "s1",
  agent: "build",
  tools: SUBAGENT_TOOLS,
  system,
  ...over,
});
async function setup(over: Parameters<typeof harness>[0] = {}) {
  const h = harness(over);
  const plugin = await registerDelegationMapPlugin(h.context, h.options);
  return { h, plugin };
}
const injected = (system: unknown[]): string[] =>
  system.flatMap((p) => {
    const t = (p as { text?: unknown }).text;
    return typeof t === "string" && t.startsWith(DELEGATION_MARKER) ? [t] : [];
  });

describe("registerDelegationMapPlugin registration", () => {
  it("OFF registers no hook and no skill", async () => {
    const { h, plugin } = await setup({ options: {} });
    expect(plugin.state()).toBe("DISABLED");
    expect(h.hooks).toHaveLength(0);
    expect(plugin.skillRegistered()).toBe(false);
  });
  it("invalid options -> CONFIG_INVALID, no hook", async () => {
    const { h, plugin } = await setup({ options: { delegation: { enabled: "yes" } } });
    expect(plugin.state()).toBe("CONFIG_INVALID");
    expect(h.hooks).toHaveLength(0);
  });
  it("workspace location -> UNSUPPORTED_PATH, no hook", async () => {
    const { h, plugin } = await setup({ location: { directory: "/fixture", workspaceID: "w", project: { id: "project" } } });
    expect(plugin.state()).toBe("UNSUPPORTED_PATH");
    expect(h.hooks).toHaveLength(0);
  });
  it.each([
    ["no directory", { project: { id: "project" } }],
    ["empty directory", { directory: "", project: { id: "project" } }],
    ["no project", { directory: "/fixture" }],
    ["empty project id", { directory: "/fixture", project: { id: "" } }],
  ])("%s -> CONTEXT_UNAVAILABLE, no hook, no skill", async (_n, location) => {
    const { h, plugin } = await setup({ location: location as DelegationPluginContext["location"] });
    expect(plugin.state()).toBe("CONTEXT_UNAVAILABLE");
    expect(h.hooks).toHaveLength(0);
    expect(plugin.skillRegistered()).toBe(false);
  });
  it("valid options -> ENABLED with exactly one hook", async () => {
    const { h, plugin } = await setup();
    expect(plugin.state()).toBe("ENABLED");
    expect(h.hooks).toHaveLength(1);
    expect(plugin.skillRegistered()).toBe(false);
  });
});

describe("context hook injection", () => {
  it("injects once into a root request that exposes subagent", async () => {
    const { h } = await setup();
    const system: unknown[] = [{ type: "text", text: "host" }];
    await h.hooks[0]!(ev(system));
    const texts = injected(system);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain("explorer       -> scout [registered, subagent-eligible]");
    expect(texts[0]).toContain("implementer    -> builder [registered, subagent-eligible]");
    await h.hooks[0]!(ev(system));
    expect(injected(system)).toHaveLength(1);
  });
  it("supplies again on the next request", async () => {
    const { h } = await setup();
    const a: unknown[] = [];
    const b: unknown[] = [];
    await h.hooks[0]!(ev(a));
    await h.hooks[0]!(ev(b));
    expect(injected(a)).toHaveLength(1);
    expect(injected(b)).toHaveLength(1);
  });
  it.each([
    ["undefined", undefined],
    ["array", []],
    ["string", "subagent"],
    ["no subagent key", {}],
    ["null", null],
  ])("skips when tools is %s", async (_n, tools) => {
    const { h } = await setup();
    const system: unknown[] = [];
    await h.hooks[0]!(ev(system, { tools }));
    expect(system).toEqual([]);
  });
  it("skips child sessions", async () => {
    const { h } = await setup();
    h.state.session = okSession({ parentID: "root" });
    const system: unknown[] = [];
    await h.hooks[0]!(ev(system));
    expect(system).toEqual([]);
  });
  it("skips when session.get throws or id mismatches", async () => {
    const { h } = await setup();
    const a: unknown[] = [];
    h.state.sessionThrows = true;
    await h.hooks[0]!(ev(a));
    expect(a).toEqual([]);
    h.state.sessionThrows = false;
    h.state.session = okSession({ id: "other" });
    await h.hooks[0]!(ev(a));
    expect(a).toEqual([]);
  });
  it.each<[string, unknown, Partial<DelegationContextEvent>]>([
    ["empty sessionID", okSession(), { sessionID: "" }],
    ["null record", null, {}],
    ["string record", "s1", {}],
    ["array record", [], {}],
    ["id mismatch", okSession({ id: "x" }), {}],
    ["projectID mismatch", okSession({ projectID: "other" }), {}],
    ["projectID missing", { id: "s1", location: { directory: "/fixture" } }, {}],
    ["workspaceID present", okSession({ workspaceID: "w" }), {}],
    ["location missing", { id: "s1", projectID: "project" }, {}],
    ["directory missing", okSession({ location: {} }), {}],
    ["directory different", okSession({ location: { directory: "/other" } }), {}],
    ["parentID non-empty (child)", okSession({ parentID: "p" }), {}],
    ["parentID empty string", okSession({ parentID: "" }), {}],
    ["parentID 0", okSession({ parentID: 0 }), {}],
    ["parentID object", okSession({ parentID: {} }), {}],
  ])("rejects: %s", async (_n, session, over) => {
    const { h } = await setup();
    h.state.session = session;
    const system: unknown[] = [];
    await h.hooks[0]!(ev(system, over));
    expect(system).toEqual([]);
  });
  it("does not reuse anything after a failed check; next valid event re-validates", async () => {
    const { h } = await setup();
    const a: unknown[] = [];
    await h.hooks[0]!(ev(a));
    expect(injected(a)).toHaveLength(1);
    h.state.session = okSession({ projectID: "other" });
    const b: unknown[] = [];
    await h.hooks[0]!(ev(b));
    expect(b).toEqual([]);
    h.state.session = okSession();
    const c: unknown[] = [];
    await h.hooks[0]!(ev(c));
    expect(injected(c)).toHaveLength(1);
  });
  it("does not inject after the session location changes", async () => {
    const { h } = await setup();
    await h.hooks[0]!(ev([]));
    h.state.session = okSession({ location: { directory: "/other" } });
    const system: unknown[] = [];
    await h.hooks[0]!(ev(system));
    expect(system).toEqual([]);
  });
});

describe("agent listing and config", () => {
  it("agent.list failure or location mismatch -> no inject", async () => {
    const { h } = await setup();
    h.state.agentThrows = true;
    const a: unknown[] = [];
    await h.hooks[0]!(ev(a));
    expect(a).toEqual([]);
    h.state.agentThrows = false;
    h.state.agents = listOf(AGENTS, "/elsewhere");
    await h.hooks[0]!(ev(a));
    expect(a).toEqual([]);
    h.state.agents = "garbage";
    await h.hooks[0]!(ev(a));
    expect(a).toEqual([]);
  });
  it("an agent missing from a good list -> NOT registered line", async () => {
    const { h } = await setup();
    h.state.agents = listOf([{ id: "builder", mode: "all" }]);
    const system: unknown[] = [];
    await h.hooks[0]!(ev(system));
    expect(injected(system)[0]).toContain("explorer       -> scout [NOT registered]");
  });
  it("rebuilds when the config changes and re-reads agent.list", async () => {
    const { h } = await setup();
    const a: unknown[] = [];
    await h.hooks[0]!(ev(a));
    const before = h.state.agentListCalls;
    h.port.global = GLOBAL.replaceAll("scout", "ranger");
    h.state.agents = listOf([{ id: "ranger", mode: "subagent" }, { id: "builder", mode: "all" }]);
    const b: unknown[] = [];
    await h.hooks[0]!(ev(b));
    expect(injected(b)[0]).toContain("explorer       -> ranger");
    expect(h.state.agentListCalls).toBeGreaterThan(before);
  });
  it("no stale reuse on rebuild failure", async () => {
    const { h } = await setup();
    await h.hooks[0]!(ev([]));
    h.port.global = { unavailable: "READ_UNAVAILABLE" };
    const system: unknown[] = [];
    await h.hooks[0]!(ev(system));
    expect(system).toEqual([]);
  });
  it("Verified Root rejection -> no inject", async () => {
    const { h } = await setup({ port: new MemPort({ unavailable: "ROOT_UNVERIFIED" }) });
    const system: unknown[] = [];
    await h.hooks[0]!(ev(system));
    expect(system).toEqual([]);
  });
  it("invalid config -> no inject", async () => {
    const { h } = await setup({ port: new MemPort("{ not json") });
    const system: unknown[] = [];
    await h.hooks[0]!(ev(system));
    expect(system).toEqual([]);
  });
  it("mixed legacy options.s4 + justice.jsonc -> no inject", async () => {
    const { h } = await setup({ options: { delegation: { enabled: true }, s4: {} } });
    const system: unknown[] = [];
    await h.hooks[0]!(ev(system));
    expect(system).toEqual([]);
  });
  it("justice.jsonc absent (legacy) -> every role (no mapping)", async () => {
    const { h } = await setup({ port: new MemPort("ABSENT") });
    const system: unknown[] = [];
    await h.hooks[0]!(ev(system));
    const text = injected(system)[0]!;
    expect(text.match(/\(no mapping\)/gu)).toHaveLength(4);
  });
  it("never reads or writes S4", async () => {
    const { h } = await setup();
    const system: unknown[] = [];
    await h.hooks[0]!(ev(system));
    expect(injected(system)[0]).not.toContain("Justice S4");
  });
  it("hook callback never throws when every dependency throws", async () => {
    const { h } = await setup({ port: new MemPort("THROW") });
    h.state.sessionThrows = true;
    h.state.agentThrows = true;
    const weird = { sessionID: 1, get tools(): unknown { throw new Error("x"); }, system: null } as unknown as DelegationContextEvent;
    await expect(h.hooks[0]!(weird)).resolves.toBeUndefined();
    await expect(h.hooks[0]!(ev([]))).resolves.toBeUndefined();
  });
});

describe("agentListingFromList", () => {
  it("maps ids to modes", () => {
    expect([...agentListingFromList(listOf(AGENTS), "/fixture")!]).toEqual([
      ["scout", "subagent"],
      ["builder", "all"],
      ["critic", "primary"],
    ]);
  });
  it("undefined for malformed list or directory mismatch", () => {
    expect(agentListingFromList(null, "/fixture")).toBeUndefined();
    expect(agentListingFromList({ data: [] }, "/fixture")).toBeUndefined();
    expect(agentListingFromList({ location: { directory: "/fixture" }, data: "x" }, "/fixture")).toBeUndefined();
    expect(agentListingFromList(listOf(AGENTS, "/o"), "/fixture")).toBeUndefined();
  });
  it("ignores entries without a valid id or mode", () => {
    const l = agentListingFromList({ location: { directory: "/f" }, data: [null, { id: "", mode: "all" }, { id: "a", mode: "weird" }, { id: "b", mode: "all" }] }, "/f");
    expect([...l!]).toEqual([["b", "all"]]);
  });
});

describe("policy skill registration", () => {
  const SKILL: PolicySkillSource = {
    id: "justice-delegation-policy",
    name: "justice-delegation-policy",
    description: "d",
    path: "/skills/justice-delegation-policy/SKILL.md",
    content: "body",
  };
  const SKILL_LINE_TEXT = "load skill `justice-delegation-policy`";
  type Draft = { add(skill: unknown): void };
  function skillHarness(over: Parameters<typeof harness>[0] = {}, draftAdd?: (skill: unknown) => void, transformThrows = false) {
    const h = harness(over);
    const added: unknown[] = [];
    let transformCalls = 0;
    (h.context as { skill?: unknown }).skill = {
      transform: async (cb: (d: Draft) => void): Promise<void> => {
        transformCalls += 1;
        if (transformThrows) throw new Error("boom");
        cb({
          add: (s: unknown): void => {
            if (draftAdd !== undefined) draftAdd(s);
            added.push(s);
          },
        });
      },
    };
    return { h, added, calls: (): number => transformCalls };
  }
  const run = async (h: Harness, options: DelegationPluginOptions) => {
    const plugin = await registerDelegationMapPlugin(h.context, { ...h.options, ...options });
    const system: unknown[] = [];
    await h.hooks[0]?.(ev(system));
    return { plugin, text: injected(system).join("\n") };
  };

  it("registers the skill once when enabled", async () => {
    const { h, added, calls } = skillHarness();
    const { plugin, text } = await run(h, { policySkill: async () => SKILL });
    expect(calls()).toBe(1);
    expect(added).toEqual([{ id: SKILL.id, name: SKILL.name, description: SKILL.description, path: SKILL.path, content: SKILL.content }]);
    expect(plugin.skillRegistered()).toBe(true);
    expect(text).toContain(SKILL_LINE_TEXT);
  });
  it.each([
    ["OFF", { options: {} }],
    ["CONFIG_INVALID", { options: { delegation: { enabled: "yes" } } }],
    ["UNSUPPORTED_PATH", { location: { directory: "/fixture", workspaceID: "w", project: { id: "project" } } }],
    ["CONTEXT_UNAVAILABLE", { location: { directory: "/fixture" } }],
  ] as const)("does not register the skill when %s", async (_n, over) => {
    const { h, added, calls } = skillHarness(over as Parameters<typeof harness>[0]);
    const plugin = await registerDelegationMapPlugin(h.context, { ...h.options, policySkill: async () => SKILL });
    expect(calls()).toBe(0);
    expect(added).toHaveLength(0);
    expect(plugin.skillRegistered()).toBe(false);
  });
  it("skill transform failure keeps the Map without the skill line", async () => {
    const { h } = skillHarness({}, undefined, true);
    const { plugin, text } = await run(h, { policySkill: async () => SKILL });
    expect(plugin.state()).toBe("ENABLED");
    expect(plugin.skillRegistered()).toBe(false);
    expect(text).toContain(DELEGATION_MARKER);
    expect(text).not.toContain(SKILL_LINE_TEXT);
  });
  it("omits the skill line when the policy skill is unavailable", async () => {
    const { h, calls } = skillHarness();
    const { plugin, text } = await run(h, { policySkill: async () => undefined });
    expect(calls()).toBe(0);
    expect(plugin.skillRegistered()).toBe(false);
    expect(text).toContain(DELEGATION_MARKER);
    expect(text).not.toContain(SKILL_LINE_TEXT);
  });
  it("omits the skill line when the policy skill loader throws", async () => {
    const { h } = skillHarness();
    const { plugin, text } = await run(h, {
      policySkill: async () => {
        throw new Error("boom");
      },
    });
    expect(plugin.state()).toBe("ENABLED");
    expect(text).not.toContain(SKILL_LINE_TEXT);
  });
  it("a throwing draft.add is contained", async () => {
    const { h } = skillHarness({}, () => {
      throw new Error("schema mismatch");
    });
    const { plugin, text } = await run(h, { policySkill: async () => SKILL });
    expect(plugin.state()).toBe("ENABLED");
    expect(plugin.skillRegistered()).toBe(false);
    expect(text).not.toContain(SKILL_LINE_TEXT);
  });
  it("without a skill domain no skill is registered", async () => {
    const { h } = await setup();
    expect(h.context.skill).toBeUndefined();
    const plugin = await registerDelegationMapPlugin(h.context, { ...h.options, policySkill: async () => SKILL });
    expect(plugin.skillRegistered()).toBe(false);
  });
});
