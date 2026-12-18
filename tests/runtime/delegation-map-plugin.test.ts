import { describe, expect, it } from "vitest";
import { DELEGATION_MARKER } from "../../src/core/delegation-map/map";
import {
  agentListingFromList,
  DELEGATION_LINE_PATTERNS,
  formatDelegationDiagnostics,
  registerDelegationMapPlugin,
  type DelegationContextEvent,
  type DelegationPluginContext,
  type DelegationPluginOptions,
} from "../../src/runtime/delegation-map-plugin";
import type { ConfigReadPort, ReadResult } from "../../src/runtime/s4-model-config/loader";
import type { PolicySkillSource } from "../../src/runtime/delegation-policy-skill";
import type { ObservationIdentity } from "../../src/runtime/observation-identity";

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

describe("delegation diagnostics", () => {
  const SKILL: PolicySkillSource = {
    id: "justice-delegation-policy",
    name: "justice-delegation-policy",
    description: "d",
    path: "/skills/justice-delegation-policy/SKILL.md",
    content: "body",
  };
  type Draft = { add(skill: unknown): void };
  const fakeIdentity = (over: Partial<ObservationIdentity> = {}): ObservationIdentity => {
    let tick = 0;
    return {
      instanceToken: () => "0123456789abcdef",
      displayToken: () => "0123456789abcdef",
      internalKey: (id: string) => `k:${id}`,
      nowIso: () => `2026-01-01T00:00:${String(tick++ % 60).padStart(2, "0")}Z`,
      ...over,
    };
  };
  async function diag(over: Parameters<typeof harness>[0] = {}, opts: DelegationPluginOptions = {}) {
    const h = harness(over);
    const plugin = await registerDelegationMapPlugin(h.context, { ...h.options, identity: fakeIdentity(), ...opts });
    return { h, plugin };
  }
  const withSkill = (h: Harness, transform: unknown): void => {
    (h.context as { skill?: unknown }).skill = { transform };
  };

  it("registration states", async () => {
    const off = (await diag({ options: {} })).plugin.diagnostics("s1");
    expect([off.config, off.registration, off.skillAdd, off.skillTransform]).toEqual(["DISABLED", "NOT_ATTEMPTED", "NOT_ATTEMPTED", "NOT_CALLED"]);
    expect((await diag({ options: { delegation: { enabled: "yes" } } })).plugin.diagnostics("s1").config).toBe("CONFIG_INVALID");
    const ws = (await diag({ location: { directory: "/fixture", workspaceID: "w", project: { id: "project" } } })).plugin.diagnostics("s1");
    expect([ws.config, ws.registration]).toEqual(["ENABLED", "UNSUPPORTED_PATH"]);
    const ctx = (await diag({ location: { directory: "/fixture" } })).plugin.diagnostics("s1");
    expect(ctx.registration).toBe("CONTEXT_UNAVAILABLE");
    const ok = (await diag()).plugin.diagnostics("s1");
    expect([ok.config, ok.registration]).toEqual(["ENABLED", "REGISTERED"]);
    expect(Object.isFrozen(ok)).toBe(true);
  });

  it("registration ERROR when hook registration throws", async () => {
    const h = harness();
    (h.context.session as { hook: unknown }).hook = async () => {
      throw new Error("boom");
    };
    const plugin = await registerDelegationMapPlugin(h.context, h.options);
    expect(plugin.diagnostics("s1").registration).toBe("ERROR");
  });

  describe("policy skill states", () => {
    it("no skill.transform -> UNSUPPORTED", async () => {
      const { plugin } = await diag({}, { policySkill: async () => SKILL });
      const d = plugin.diagnostics("s1");
      expect([d.skillAdd, d.skillTransform]).toEqual(["UNSUPPORTED", "NOT_CALLED"]);
      expect(plugin.skillRegistered()).toBe(false);
    });
    it.each([
      ["undefined", async () => undefined],
      [
        "throw",
        async () => {
          throw new Error("x");
        },
      ],
    ])("source %s -> SOURCE_UNAVAILABLE", async (_n, policySkill) => {
      const h = harness();
      withSkill(h, async () => undefined);
      const plugin = await registerDelegationMapPlugin(h.context, { ...h.options, policySkill });
      const d = plugin.diagnostics("s1");
      expect([d.skillAdd, d.skillTransform]).toEqual(["SOURCE_UNAVAILABLE", "NOT_CALLED"]);
      expect(plugin.skillRegistered()).toBe(false);
    });
    it("callback never called -> CALLBACK_NOT_OBSERVED / COMPLETED", async () => {
      const h = harness();
      withSkill(h, async () => undefined);
      const plugin = await registerDelegationMapPlugin(h.context, { ...h.options, policySkill: async () => SKILL });
      const d = plugin.diagnostics("s1");
      expect([d.skillAdd, d.skillTransform]).toEqual(["CALLBACK_NOT_OBSERVED", "COMPLETED"]);
      expect(plugin.skillRegistered()).toBe(false);
    });
    it("add throws -> ADD_FAILED", async () => {
      const h = harness();
      withSkill(h, async (cb: (d: Draft) => void) =>
        cb({
          add: () => {
            throw new Error("x");
          },
        }),
      );
      const plugin = await registerDelegationMapPlugin(h.context, { ...h.options, policySkill: async () => SKILL });
      const d = plugin.diagnostics("s1");
      expect([d.skillAdd, d.skillTransform]).toEqual(["ADD_FAILED", "COMPLETED"]);
      expect(plugin.skillRegistered()).toBe(false);
    });
    it("success -> ADDED / COMPLETED", async () => {
      const h = harness();
      withSkill(h, async (cb: (d: Draft) => void) => cb({ add: () => undefined }));
      const plugin = await registerDelegationMapPlugin(h.context, { ...h.options, policySkill: async () => SKILL });
      const d = plugin.diagnostics("s1");
      expect([d.skillAdd, d.skillTransform]).toEqual(["ADDED", "COMPLETED"]);
      expect(plugin.skillRegistered()).toBe(true);
    });
    it("add succeeds then transform rejects -> ADDED / FAILED", async () => {
      const h = harness();
      withSkill(h, async (cb: (d: Draft) => void) => {
        cb({ add: () => undefined });
        throw new Error("late");
      });
      const plugin = await registerDelegationMapPlugin(h.context, { ...h.options, policySkill: async () => SKILL });
      const d = plugin.diagnostics("s1");
      expect([d.skillAdd, d.skillTransform]).toEqual(["ADDED", "FAILED"]);
      expect(plugin.skillRegistered()).toBe(true);
    });
  });

  describe("aggregation", () => {
    it("counts injections of a verified root", async () => {
      const { h, plugin } = await diag();
      await h.hooks[0]!(ev([]));
      await h.hooks[0]!(ev([]));
      const d = plugin.diagnostics("s1");
      expect(d.map?.injected).toBe(2);
      expect(d.map?.suppressed).toEqual({});
      expect(d.aggregation).toBe("OK");
      expect(Object.isFrozen(d.map)).toBe(true);
    });
    it("invalid config -> CONFIG_UNAVAILABLE", async () => {
      const { h, plugin } = await diag({ port: new MemPort("{ not json") });
      await h.hooks[0]!(ev([]));
      expect(plugin.diagnostics("s1").map?.suppressed).toEqual({ CONFIG_UNAVAILABLE: 1 });
    });
    it("model config invalid -> MODEL_CONFIG_INVALID", async () => {
      const bad = GLOBAL.replace('"model": "@fast", "categories": ["search"]', '"model": "@missing", "categories": ["search"]');
      const { h, plugin } = await diag({ port: new MemPort(bad) });
      await h.hooks[0]!(ev([]));
      expect(plugin.diagnostics("s1").map?.suppressed).toEqual({ MODEL_CONFIG_INVALID: 1 });
    });
    it("agent.list location mismatch -> AGENT_LIST_UNAVAILABLE", async () => {
      const { h, plugin } = await diag();
      h.state.agents = listOf(AGENTS, "/elsewhere");
      await h.hooks[0]!(ev([]));
      expect(plugin.diagnostics("s1").map?.suppressed).toEqual({ AGENT_LIST_UNAVAILABLE: 1 });
    });
    it("agent.list throws -> ERROR with unchanged call count", async () => {
      const { h, plugin } = await diag();
      h.state.agentThrows = true;
      await h.hooks[0]!(ev([]));
      expect(plugin.diagnostics("s1").map?.suppressed).toEqual({ ERROR: 1 });
      expect(h.state.agentListCalls).toBe(1);
    });
    it("marker race -> MARKER_RACE", async () => {
      const { h, plugin } = await diag();
      const system: unknown[] = [];
      const orig = h.context.agent.list;
      (h.context.agent as { list: unknown }).list = async () => {
        system.push({ type: "text", text: `${DELEGATION_MARKER}\nx` });
        return orig();
      };
      await h.hooks[0]!(ev(system));
      expect(plugin.diagnostics("s1").map?.suppressed).toEqual({ MARKER_RACE: 1 });
    });
    it("disposed during build -> DISPOSED_BEFORE_ADD", async () => {
      const { h, plugin } = await diag();
      const orig = h.context.agent.list;
      (h.context.agent as { list: unknown }).list = async () => {
        await plugin.dispose();
        return orig();
      };
      const system: unknown[] = [];
      await h.hooks[0]!(ev(system));
      expect(system).toEqual([]);
      expect(plugin.diagnostics("s1").map?.suppressed).toEqual({ DISPOSED_BEFORE_ADD: 1 });
    });
    it("pre-validation not counted", async () => {
      const { h, plugin } = await diag();
      await h.hooks[0]!(ev([], { tools: {} }));
      await h.hooks[0]!(ev([{ type: "text", text: DELEGATION_MARKER }]));
      h.state.session = okSession({ parentID: "root" });
      await h.hooks[0]!(ev([]));
      h.state.sessionThrows = true;
      await h.hooks[0]!(ev([]));
      expect(plugin.diagnostics("s1").map).toBeNull();
    });
    it("evicted session reports not observed; re-observation restarts", async () => {
      const { h, plugin } = await diag({}, { maxSessions: 2 });
      for (const id of ["s1", "s2", "s3"]) {
        h.state.session = okSession({ id });
        await h.hooks[0]!(ev([], { sessionID: id }));
      }
      expect(plugin.diagnostics("s1").map).toBeNull();
      expect(plugin.diagnostics("s3").map?.injected).toBe(1);
      expect(plugin.diagnostics("s1").evictedSessions).toBe(1);
      h.state.session = okSession({ id: "s1" });
      await h.hooks[0]!(ev([], { sessionID: "s1" }));
      const d = plugin.diagnostics("s1");
      expect(d.map?.injected).toBe(1);
      expect(d.evictedSessions).toBe(2);
    });
    it("maxSessions is clamped to 1024 and invalid values default", async () => {
      const { h, plugin } = await diag({}, { maxSessions: 5000 });
      for (let i = 0; i < 1025; i += 1) {
        const id = `s${i}`;
        h.state.session = okSession({ id });
        await h.hooks[0]!(ev([], { sessionID: id }));
      }
      expect(plugin.diagnostics("s0").evictedSessions).toBe(1);
      const small = await diag({}, { maxSessions: -3 });
      for (let i = 0; i < 65; i += 1) {
        const id = `s${i}`;
        small.h.state.session = okSession({ id });
        await small.h.hooks[0]!(ev([], { sessionID: id }));
      }
      expect(small.plugin.diagnostics("s0").evictedSessions).toBe(1);
    });
    it("aggregation failure does not block injection", async () => {
      const { h, plugin } = await diag(
        {},
        {
          identity: fakeIdentity({
            internalKey: () => {
              throw new Error("x");
            },
          }),
        },
      );
      const system: unknown[] = [];
      await h.hooks[0]!(ev(system));
      expect(injected(system)).toHaveLength(1);
      const d = plugin.diagnostics("s1");
      expect(d.aggregation).toBe("NOT_VERIFIABLE");
      expect(d.map).toBeNull();
    });
    it("a session whose key is unavailable is not aggregated", async () => {
      const { h, plugin } = await diag({}, { identity: fakeIdentity({ internalKey: () => null }) });
      const system: unknown[] = [];
      await h.hooks[0]!(ev(system));
      expect(injected(system)).toHaveLength(1);
      expect(plugin.diagnostics("s1")).toMatchObject({ aggregation: "OK", map: null });
    });
    it("diagnostics never throws", async () => {
      const { plugin } = await diag(
        {},
        {
          identity: fakeIdentity({
            internalKey: () => {
              throw new Error("x");
            },
          }),
        },
      );
      expect(() => plugin.diagnostics("s1")).not.toThrow();
    });
  });

  describe("formatDelegationDiagnostics", () => {
    it("undefined, unfrozen and unknown enum -> UNKNOWN", async () => {
      const { plugin } = await diag();
      const good = plugin.diagnostics("s1");
      expect(formatDelegationDiagnostics(undefined)).toEqual(["delegation: UNKNOWN"]);
      expect(formatDelegationDiagnostics({ ...good })).toEqual(["delegation: UNKNOWN"]);
      expect(formatDelegationDiagnostics(Object.freeze({ ...good, config: "WEIRD" as never }))).toEqual(["delegation: UNKNOWN"]);
      expect(formatDelegationDiagnostics(Object.freeze({ ...good, evictedSessions: -1 }))).toEqual(["delegation: UNKNOWN"]);
    });
    it("map=null -> NOT_OBSERVED_IN_THIS_INSTANCE; zero counts -> NONE; suppressed in declared order", async () => {
      const { h, plugin } = await diag();
      expect(formatDelegationDiagnostics(plugin.diagnostics("s1"))[2]).toBe(
        "delegation.map: map=NOT_OBSERVED_IN_THIS_INSTANCE evictedSessions=0",
      );
      const good = plugin.diagnostics("s1");
      const zero = Object.freeze({ ...good, map: Object.freeze({ since: "2026-01-01T00:00:00Z", injected: 0, suppressed: Object.freeze({}) }) });
      expect(formatDelegationDiagnostics(zero)[2]).toBe(
        "delegation.map: since=2026-01-01T00:00:00Z injected=0 suppressed=NONE evictedSessions=0",
      );
      h.state.agentThrows = true;
      await h.hooks[0]!(ev([]));
      h.state.agentThrows = false;
      h.state.agents = listOf(AGENTS, "/elsewhere");
      await h.hooks[0]!(ev([]));
      await h.hooks[0]!(ev([]));
      expect(formatDelegationDiagnostics(plugin.diagnostics("s1"))[2]).toMatch(
        / suppressed=AGENT_LIST_UNAVAILABLE:2,ERROR:1 /,
      );
    });
    it("aggregation NOT_VERIFIABLE is shown", async () => {
      const { plugin } = await diag();
      const good = plugin.diagnostics("s1");
      const lines = formatDelegationDiagnostics(Object.freeze({ ...good, aggregation: "NOT_VERIFIABLE" as const }));
      expect(lines[2]).toBe("delegation.map: aggregation=NOT_VERIFIABLE evictedSessions=0");
    });
    it("every line matches the allow-list, <=6 lines, <=320 chars, and never echoes raw values", async () => {
      const { h, plugin } = await diag();
      await h.hooks[0]!(ev([]));
      const lines = formatDelegationDiagnostics(plugin.diagnostics("s1"));
      expect(lines).toHaveLength(6);
      lines.forEach((line, i) => {
        expect(line.length).toBeLessThanOrEqual(320);
        expect(line).toMatch(DELEGATION_LINE_PATTERNS[i]!);
      });
      const text = JSON.stringify(plugin.diagnostics("s1")) + lines.join("\n");
      expect(text).not.toContain("/fixture");
      expect(text).not.toMatch(/\bproject\b/);
      expect(text).not.toContain("s1");
    });
  });

  describe("delegation.projectRoot", () => {
    const NOTE =
      "delegation.note=Counts cover only verified root requests while this session's record is retained; not cumulative since instance start; a context addition is not provider delivery.";
    const PROVIDER = "delegation.provider=NOT_VERIFIABLE subagent=NOT_OBSERVED";
    const LINE1 = "delegation: config=ENABLED registration=REGISTERED";
    const LINE2_PLUGIN = "delegation.policySkill: add=UNSUPPORTED transform=NOT_CALLED load=NOT_OBSERVED";
    const SIX = [
      "delegation: config=ENABLED registration=REGISTERED",
      "delegation.policySkill: add=ADDED transform=COMPLETED load=NOT_OBSERVED",
      "delegation.map: since=2026-12-18T00:00:00Z injected=1 suppressed=NONE evictedSessions=0",
      "delegation.projectRoot: LINKED_WORKTREE",
      NOTE,
      PROVIDER,
    ];
    const base = (map: unknown, over: Record<string, unknown> = {}) =>
      Object.freeze({
        config: "ENABLED",
        registration: "REGISTERED",
        skillAdd: "ADDED",
        skillTransform: "COMPLETED",
        aggregation: "OK",
        map,
        evictedSessions: 0,
        ...over,
      }) as unknown as Parameters<typeof formatDelegationDiagnostics>[0];
    const linkedMap = (over: Record<string, unknown> = {}) =>
      Object.freeze({ since: "2026-12-18T00:00:00Z", injected: 1, suppressed: Object.freeze({}), projectRoot: "LINKED_WORKTREE", ...over });

    type Tag = "MAIN" | "LINKED_WORKTREE" | "UNVERIFIED" | undefined;
    /** Wraps MemPort, tagging every read with `tag` and counting reads; `broken` resolves a malformed result. */
    class RootPort implements ConfigReadPort {
      reads = 0;
      broken = false;
      constructor(
        public tag: Tag,
        public inner: MemPort = new MemPort(),
      ) {}
      async read(scope: "global" | "project"): Promise<ReadResult> {
        this.reads += 1;
        if (this.broken) return null as unknown as ReadResult;
        const r = await this.inner.read(scope);
        return this.tag === undefined ? r : ({ ...r, root: this.tag } as ReadResult);
      }
    }
    async function rooted(port: RootPort, opts: DelegationPluginOptions = {}) {
      const h = harness();
      const plugin = await registerDelegationMapPlugin(h.context, { configReadPort: port, identity: fakeIdentity(), ...opts });
      return { h, plugin };
    }
    const run = async (h: Harness, id = "s1"): Promise<void> => {
      h.state.session = okSession({ id });
      await h.hooks[0]!(ev([], { sessionID: id }));
    };

    it("formats all six lines in order", () => {
      expect(formatDelegationDiagnostics(base(linkedMap()))).toEqual([
        "delegation: config=ENABLED registration=REGISTERED",
        "delegation.policySkill: add=ADDED transform=COMPLETED load=NOT_OBSERVED",
        "delegation.map: since=2026-12-18T00:00:00Z injected=1 suppressed=NONE evictedSessions=0",
        "delegation.projectRoot: LINKED_WORKTREE",
        "delegation.note=Counts cover only verified root requests while this session's record is retained; not cumulative since instance start; a context addition is not provider delivery.",
        "delegation.provider=NOT_VERIFIABLE subagent=NOT_OBSERVED",
      ]);
    });

    it("a linked-worktree port records injected=1 and LINKED_WORKTREE", async () => {
      const { h, plugin } = await rooted(new RootPort("LINKED_WORKTREE"));
      await run(h);
      expect(formatDelegationDiagnostics(plugin.diagnostics("s1"))).toEqual([
        LINE1,
        LINE2_PLUGIN,
        "delegation.map: since=2026-01-01T00:00:00Z injected=1 suppressed=NONE evictedSessions=0",
        "delegation.projectRoot: LINKED_WORKTREE",
        NOTE,
        PROVIDER,
      ]);
    });

    it("a ROOT_UNVERIFIED port records CONFIG_UNAVAILABLE:1 and UNVERIFIED", async () => {
      const { h, plugin } = await rooted(new RootPort("UNVERIFIED", new MemPort({ unavailable: "ROOT_UNVERIFIED" })));
      await run(h);
      expect(formatDelegationDiagnostics(plugin.diagnostics("s1"))).toEqual([
        LINE1,
        LINE2_PLUGIN,
        "delegation.map: since=2026-01-01T00:00:00Z injected=0 suppressed=CONFIG_UNAVAILABLE:1 evictedSessions=0",
        "delegation.projectRoot: UNVERIFIED",
        NOTE,
        PROVIDER,
      ]);
    });

    it("no processing yet -> NOT_OBSERVED_IN_THIS_INSTANCE and UNKNOWN", async () => {
      const { plugin } = await rooted(new RootPort("MAIN"));
      expect(formatDelegationDiagnostics(plugin.diagnostics("s1"))).toEqual([
        LINE1,
        LINE2_PLUGIN,
        "delegation.map: map=NOT_OBSERVED_IN_THIS_INSTANCE evictedSessions=0",
        "delegation.projectRoot: UNKNOWN",
        NOTE,
        PROVIDER,
      ]);
    });

    it("projectRoot is UNKNOWN after eviction and after NOT_VERIFIABLE", async () => {
      const { h, plugin } = await rooted(new RootPort("LINKED_WORKTREE"), { maxSessions: 2 });
      for (const id of ["s1", "s2", "s3"]) await run(h, id);
      expect(formatDelegationDiagnostics(plugin.diagnostics("s1"))).toEqual([
        LINE1,
        LINE2_PLUGIN,
        "delegation.map: map=NOT_OBSERVED_IN_THIS_INSTANCE evictedSessions=1",
        "delegation.projectRoot: UNKNOWN",
        NOTE,
        PROVIDER,
      ]);
      expect(formatDelegationDiagnostics(base(linkedMap(), { aggregation: "NOT_VERIFIABLE" }))).toEqual([
        "delegation: config=ENABLED registration=REGISTERED",
        "delegation.policySkill: add=ADDED transform=COMPLETED load=NOT_OBSERVED",
        "delegation.map: aggregation=NOT_VERIFIABLE evictedSessions=0",
        "delegation.projectRoot: UNKNOWN",
        NOTE,
        PROVIDER,
      ]);
      const broken = await rooted(new RootPort("LINKED_WORKTREE"), {
        identity: fakeIdentity({
          internalKey: () => {
            throw new Error("x");
          },
        }),
      });
      await run(broken.h);
      expect(formatDelegationDiagnostics(broken.plugin.diagnostics("s1"))).toEqual([
        LINE1,
        LINE2_PLUGIN,
        "delegation.map: aggregation=NOT_VERIFIABLE evictedSessions=0",
        "delegation.projectRoot: UNKNOWN",
        NOTE,
        PROVIDER,
      ]);
    });

    it("an exception after the config load records ERROR with that load's tag", async () => {
      const after = await rooted(new RootPort("LINKED_WORKTREE"));
      after.h.state.agentThrows = true;
      await run(after.h);
      expect(formatDelegationDiagnostics(after.plugin.diagnostics("s1"))).toEqual([
        LINE1,
        LINE2_PLUGIN,
        "delegation.map: since=2026-01-01T00:00:00Z injected=0 suppressed=ERROR:1 evictedSessions=0",
        "delegation.projectRoot: LINKED_WORKTREE",
        NOTE,
        PROVIDER,
      ]);

      const port = new RootPort("MAIN");
      const before = await rooted(port);
      await run(before.h);
      port.broken = true;
      await run(before.h);
      expect(formatDelegationDiagnostics(before.plugin.diagnostics("s1"))).toEqual([
        LINE1,
        LINE2_PLUGIN,
        "delegation.map: since=2026-01-01T00:00:00Z injected=1 suppressed=ERROR:1 evictedSessions=0",
        "delegation.projectRoot: MAIN",
        NOTE,
        PROVIDER,
      ]);

      const fresh = new RootPort("MAIN");
      fresh.broken = true;
      const none = await rooted(fresh);
      await run(none.h);
      expect(formatDelegationDiagnostics(none.plugin.diagnostics("s1"))).toEqual([
        LINE1,
        LINE2_PLUGIN,
        "delegation.map: since=2026-01-01T00:00:00Z injected=0 suppressed=ERROR:1 evictedSessions=0",
        "delegation.projectRoot: UNKNOWN",
        NOTE,
        PROVIDER,
      ]);
    });

    it("a later read replaces the session's projectRoot", async () => {
      const port = new RootPort("MAIN");
      const { h, plugin } = await rooted(port);
      await run(h);
      port.tag = "LINKED_WORKTREE";
      await run(h);
      expect(formatDelegationDiagnostics(plugin.diagnostics("s1"))[3]).toBe("delegation.projectRoot: LINKED_WORKTREE");
    });

    it("keeps the last completed read tag when an earlier agent.list finishes later", async () => {
      const port = new RootPort("LINKED_WORKTREE");
      const { h, plugin } = await rooted(port);
      let releaseFirstList!: (value: unknown) => void;
      let markFirstListStarted!: () => void;
      const firstListStarted = new Promise<void>((resolve) => {
        markFirstListStarted = resolve;
      });
      const firstList = new Promise<unknown>((resolve) => {
        releaseFirstList = resolve;
      });
      let listCalls = 0;
      (h.context.agent as { list: unknown }).list = async (): Promise<unknown> => {
        listCalls += 1;
        if (listCalls === 1) {
          markFirstListStarted();
          return firstList;
        }
        return listOf(AGENTS);
      };

      const earlier = run(h);
      await firstListStarted;
      port.tag = "UNVERIFIED";
      port.inner.global = { unavailable: "ROOT_UNVERIFIED" };
      await run(h);
      releaseFirstList(listOf(AGENTS));
      await earlier;

      expect(formatDelegationDiagnostics(plugin.diagnostics("s1"))[3]).toBe("delegation.projectRoot: UNVERIFIED");
      expect(plugin.diagnostics("s1").map?.injected).toBe(1);
      expect(listCalls).toBe(1);
    });

    it("does not restore an evicted session after its pending agent.list finishes", async () => {
      const port = new RootPort("LINKED_WORKTREE");
      const { h, plugin } = await rooted(port, { maxSessions: 1 });
      let releaseFirstList!: (value: unknown) => void;
      let markFirstListStarted!: () => void;
      const firstListStarted = new Promise<void>((resolve) => {
        markFirstListStarted = resolve;
      });
      const firstList = new Promise<unknown>((resolve) => {
        releaseFirstList = resolve;
      });
      let listCalls = 0;
      (h.context.agent as { list: unknown }).list = async (): Promise<unknown> => {
        listCalls += 1;
        if (listCalls === 1) {
          markFirstListStarted();
          return firstList;
        }
        return listOf(AGENTS);
      };

      const earlier = run(h, "A");
      await firstListStarted;
      port.tag = "UNVERIFIED";
      port.inner.global = { unavailable: "ROOT_UNVERIFIED" };
      await run(h, "B");
      releaseFirstList(listOf(AGENTS));
      await earlier;

      expect(formatDelegationDiagnostics(plugin.diagnostics("B"))).toEqual([
        LINE1,
        LINE2_PLUGIN,
        "delegation.map: since=2026-01-01T00:00:01Z injected=0 suppressed=CONFIG_UNAVAILABLE:1 evictedSessions=1",
        "delegation.projectRoot: UNVERIFIED",
        NOTE,
        PROVIDER,
      ]);
      expect(formatDelegationDiagnostics(plugin.diagnostics("A"))).toEqual([
        LINE1,
        LINE2_PLUGIN,
        "delegation.map: map=NOT_OBSERVED_IN_THIS_INSTANCE evictedSessions=1",
        "delegation.projectRoot: UNKNOWN",
        NOTE,
        PROVIDER,
      ]);
    });

    it("does not add a stale result to a new record with the same session ID", async () => {
      const port = new RootPort("LINKED_WORKTREE");
      const { h, plugin } = await rooted(port, { maxSessions: 1 });
      let releaseFirstList!: (value: unknown) => void;
      let markFirstListStarted!: () => void;
      const firstListStarted = new Promise<void>((resolve) => {
        markFirstListStarted = resolve;
      });
      const firstList = new Promise<unknown>((resolve) => {
        releaseFirstList = resolve;
      });
      let listCalls = 0;
      (h.context.agent as { list: unknown }).list = async (): Promise<unknown> => {
        listCalls += 1;
        if (listCalls === 1) {
          markFirstListStarted();
          return firstList;
        }
        return listOf(AGENTS);
      };

      const earlier = run(h, "same");
      await firstListStarted;
      await run(h, "other");
      port.tag = "UNVERIFIED";
      port.inner.global = { unavailable: "ROOT_UNVERIFIED" };
      await run(h, "same");
      releaseFirstList(listOf(AGENTS));
      await earlier;

      expect(formatDelegationDiagnostics(plugin.diagnostics("same"))).toEqual([
        LINE1,
        LINE2_PLUGIN,
        "delegation.map: since=2026-01-01T00:00:02Z injected=0 suppressed=CONFIG_UNAVAILABLE:1 evictedSessions=2",
        "delegation.projectRoot: UNVERIFIED",
        NOTE,
        PROVIDER,
      ]);
    });

    it("an invalid projectRoot value keeps six lines with line 4 UNKNOWN", () => {
      const expected = [
        "delegation: config=ENABLED registration=REGISTERED",
        "delegation.policySkill: add=ADDED transform=COMPLETED load=NOT_OBSERVED",
        "delegation.map: since=2026-12-18T00:00:00Z injected=1 suppressed=NONE evictedSessions=0",
        "delegation.projectRoot: UNKNOWN",
        "delegation.note=Counts cover only verified root requests while this session's record is retained; not cumulative since instance start; a context addition is not provider delivery.",
        "delegation.provider=NOT_VERIFIABLE subagent=NOT_OBSERVED",
      ];
      expect(formatDelegationDiagnostics(base(linkedMap({ projectRoot: "bogus" })))).toEqual(expected);
      const missing = Object.freeze({ since: "2026-12-18T00:00:00Z", injected: 1, suppressed: Object.freeze({}) });
      expect(formatDelegationDiagnostics(base(missing))).toEqual(expected);
      expect(SIX.filter((_, i) => i !== 3)).toEqual(expected.filter((_, i) => i !== 3));
    });

    it("a shape check failure falls back to the single UNKNOWN line", () => {
      expect(formatDelegationDiagnostics(base(linkedMap(), { evictedSessions: -1 }))).toEqual(["delegation: UNKNOWN"]);
      expect(formatDelegationDiagnostics(base(linkedMap(), { config: "WEIRD" }))).toEqual(["delegation: UNKNOWN"]);
      expect(formatDelegationDiagnostics(base(linkedMap({ since: "yesterday" })))).toEqual(["delegation: UNKNOWN"]);
    });

    it("the projectRoot pattern sits at index 3 of six allow-list entries", () => {
      expect(DELEGATION_LINE_PATTERNS).toHaveLength(6);
      for (const v of ["MAIN", "LINKED_WORKTREE", "UNVERIFIED", "UNKNOWN"]) {
        expect(DELEGATION_LINE_PATTERNS[3]!.test(`delegation.projectRoot: ${v}`)).toBe(true);
      }
      expect(DELEGATION_LINE_PATTERNS[3]!.test("delegation.projectRoot: bogus")).toBe(false);
      expect(DELEGATION_LINE_PATTERNS[4]!.test(NOTE)).toBe(true);
      expect(DELEGATION_LINE_PATTERNS[5]!.test(PROVIDER)).toBe(true);
    });

    it("STATUS rendering causes zero port reads", async () => {
      const port = new RootPort("LINKED_WORKTREE");
      const { h, plugin } = await rooted(port);
      await run(h);
      const reads = port.reads;
      const lines = formatDelegationDiagnostics(plugin.diagnostics("s1"));
      expect(lines[3]).toBe("delegation.projectRoot: LINKED_WORKTREE");
      expect(port.reads).toBe(reads);
    });
  });
});
