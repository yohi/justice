import { describe, expect, it } from "vitest";
import packageJson from "../../package.json";
import { createJusticeV2Plugin, type JusticeV2AdapterPort } from "../../src/opencode-v2-plugin";

/** Legacy-only: both new-format files verified absent (the mock Host publishes no project root). */
const LEGACY_ONLY = { read: async (): Promise<{ kind: "absent" }> => ({ kind: "absent" }) };

const candidate = { provider: "fixture", model: "model", billingRef: "budget" };
const config = {
  registry: {
    categories: [{ id: "review", profile: "p", enabled: true }],
    profiles: [{ id: "p", enabled: true, candidates: [candidate] }],
    bindings: [{ agent: "worker", category: "review", nativeAgent: "worker" }],
    workers: [{ category: "review", nativeAgent: "worker" }],
  },
  agents: [{ agent: "worker", profile: "p", categories: ["review"], allowed: [candidate] }],
  ownerAllowed: [candidate],
  allowedAgentCategoryBindings: [{ agentId: "worker", categoryId: "review", profileId: "p" }],
  allowedCategoryWorkerBindings: [{ categoryId: "review", workerAgentId: "worker", profileId: "p" }],
  availability: [{ candidate, state: "AVAILABLE" }],
  category: "review",
};

type Event = { sessionID: string; system: Array<{ type: string; text: string }> };
type NativeToolEvent = {
  tool: string;
  sessionID: string;
  agent: string;
  messageID: string;
  id: string;
  input: unknown;
};
type Command = (input: { sessionID: string }) => Promise<void>;
type Response = { outcome: string; text: string };
async function harness(options: {
  config?: unknown;
  agentList?: () => Promise<unknown>;
  modelList?: () => Promise<unknown>;
  sessionDirectory?: string;
  returnedSessionId?: string;
  sessionProject?: string | null;
  workspaceID?: string;
  getSession?: (sessionID: string) => Promise<unknown>;
} = {}): Promise<{
  commands: Map<string, Command>;
  runTool(event: NativeToolEvent): Promise<unknown>;
  guidance(id: string): Promise<string>;
  dailyStatus(id: string): Promise<string>;
  dispose(): Promise<void>;
  s4(command: string, sessionID: string): Promise<Response>;
  hasS4Rpc: boolean;
  model(input: unknown): Promise<{ outcome: string; reason?: string; data?: { kind: string; format?: string } }>;
  hasModelRpc: boolean;
}> {
  const commands = new Map<string, Command>();
  let hook: ((event: Event) => Promise<void>) | undefined;
  const toolHooks: Array<(event: NativeToolEvent) => Promise<void>> = [];
  const rpcs = new Map<string, (input: unknown) => Promise<Response>>();
  const handle = { dispose: async (): Promise<void> => undefined };
  const context = {
    location: { directory: "/fixture", project: { id: "project" }, ...(options.workspaceID ? { workspaceID: options.workspaceID } : {}) },
    options: { s4: options.config ?? config },
      tool: {
        transform: async (): Promise<typeof handle> => handle,
        hook: async (_name: string, callback: (event: NativeToolEvent) => Promise<void>): Promise<typeof handle> => {
          toolHooks.push(callback);
          return handle;
        },
    },
    rpc: {
      register: async (definition: { id: string }, handlers: { execute: (input: unknown) => Promise<Response> }): Promise<typeof handle> => {
        rpcs.set(definition.id, handlers.execute); return handle;
      },
    },
    command: { transform: async (cb: (editor: { add: (command: { name: string; execute: Command }) => void }) => void): Promise<typeof handle> => {
      cb({ add: command => commands.set(command.name, command.execute) }); return handle;
    } },
    session: {
      get: async ({ sessionID }: { sessionID: string }): Promise<unknown> => options.getSession?.(sessionID) ?? ({ id: options.returnedSessionId ?? sessionID, ...(options.sessionProject === null ? {} : { projectID: options.sessionProject ?? "project" }), location: { directory: options.sessionDirectory ?? "/fixture" } }),
      hook: async (_name: string, cb: typeof hook): Promise<typeof handle> => { hook = cb; return handle; },
    },
    agent: { list: options.agentList ?? (async (): Promise<unknown> => ({ location: { directory: "/fixture" }, data: [{ id: "worker", mode: "subagent" }] })) },
    model: { list: options.modelList ?? (async (): Promise<unknown> => ({ location: { directory: "/fixture" }, data: [{ id: "model", providerID: "fixture", enabled: true, variants: [] }] })) },
  };
  const adapter = (): JusticeV2AdapterPort => ({ ensureInitialized: async () => undefined, getJustice: () => null, log: async () => undefined }) as unknown as JusticeV2AdapterPort;
  const cleanup = await createJusticeV2Plugin({
    createAdapter: adapter,
    createDailyRuntime: async () => ({ state: "OFF", reason: "NOT_OPTED_IN" }),
    s4ConfigReadPort: LEGACY_ONLY,
  }).setup(context as never);
  return {
    commands,
    runTool: async (event: NativeToolEvent): Promise<unknown> => {
      for (const callback of toolHooks) await callback(event);
      return event.input;
    },
    guidance: async (sessionID): Promise<string> => {
      const event: Event = { sessionID, system: [] };
      await hook?.(event);
      return event.system.map(part => part.text).join("\n");
    },
    dailyStatus: async (sessionID): Promise<string> =>
      (await rpcs.get("justice-daily-advisory")?.({ command: "justice-status", sessionID, directory: "/fixture" }))?.text ?? "",
    s4: async (command, sessionID): Promise<Response> => {
      const execute = rpcs.get("justice-s4-advisory");
      if (execute === undefined) throw new Error("S4 RPC not registered");
      return execute({ command, sessionID, directory: "/fixture" });
    },
    hasS4Rpc: rpcs.has("justice-s4-advisory"),
    hasModelRpc: rpcs.has("justice-model-config"),
    model: async (input): Promise<{ outcome: string; reason?: string; data?: { kind: string; format?: string } }> => {
      const execute = rpcs.get("justice-model-config");
      if (execute === undefined) throw new Error("Model RPC not registered");
      return (await execute(input)) as { outcome: string; reason?: string; data?: { kind: string; format?: string } };
    },
    dispose: async (): Promise<void> => { if (typeof cleanup === "function") await cleanup(); },
  };
}

describe("S4 plugin request and lifecycle boundaries", () => {
  it("serves the Model Manager RPC with S4 OFF, validates the Session, and never activates S4", async () => {
    const h = await harness();
    expect(h.hasModelRpc).toBe(true);
    const read = await h.model({ op: "read", sessionID: "parent", directory: "/fixture" });
    expect(read).toMatchObject({ outcome: "OK", data: { kind: "read", format: "LEGACY_ONLY" } });
    expect((await h.s4("justice-s4-status", "parent")).text).toContain("state=OFF");
    expect(await h.guidance("parent")).toBe("");
    expect(await h.model({ op: "read", sessionID: "parent", directory: "/fixture", path: "/etc/x" })).toEqual({ outcome: "REJECTED", reason: "INVALID_REQUEST" });
    const save = await h.model({ op: "save", sessionID: "parent", directory: "/fixture", token: "a".repeat(32) });
    expect(save).toEqual({ outcome: "UNAVAILABLE", reason: "NO_SAFE_CONDITIONAL_UPDATE" });
    await h.dispose();
  });

  it("rejects a Model Manager request for a Session in another location", async () => {
    const h = await harness({ sessionDirectory: "/elsewhere" });
    expect(await h.model({ op: "read", sessionID: "parent", directory: "/fixture" })).toEqual({ outcome: "REJECTED", reason: "LOCATION_MISMATCH" });
    await h.dispose();
  });

  it("answers the Model Manager RPC with a fixed reason in a workspace-scoped location", async () => {
    const h = await harness({ workspaceID: "w1" });
    expect(await h.model({ op: "read", sessionID: "parent", directory: "/fixture" })).toEqual({ outcome: "UNAVAILABLE", reason: "WORKSPACE_UNSUPPORTED" });
    await h.dispose();
  });

  it.each([
    ["agent only", { ...config, agent: "worker", category: undefined }],
    ["agent and category", { ...config, agent: "worker" }],
    ["explicit model", { ...config, explicit: candidate }],
  ])("supplies %s guidance through the registered hook", async (_name, input) => {
    const h = await harness({ config: input });
    await h.s4("justice-s4-on", "parent");
    expect(await h.guidance("parent")).toContain("CANDIDATE_ONLY");
    await h.dispose();
  });

  it("keeps Native input byte-for-byte unchanged with Routing OFF even while S4 is ON", async () => {
    const h = await harness();
    await h.s4("justice-s4-on", "parent");
    const input = { agent: "worker", description: "[justice:default] Review", prompt: "private prompt", nested: { preserve: true } };

    await h.runTool({ tool: "subagent", sessionID: "parent", agent: "parent-agent", messageID: "message-1", id: "tool-1", input });

    expect(input).toEqual({ agent: "worker", description: "[justice:default] Review", prompt: "private prompt", nested: { preserve: true } });
    await h.dispose();
  });

  it("keeps Native input unchanged with Routing ON when the active S4 snapshot is OFF", async () => {
    const h = await harness();
    await h.s4("justice-s4-routing-on", "parent");
    const input = { agent: "worker", description: "[justice:default] Review", prompt: "private prompt", nested: { preserve: true } };

    await h.runTool({ tool: "subagent", sessionID: "parent", agent: "parent-agent", messageID: "message-2", id: "tool-2", input });

    expect(input).toEqual({ agent: "worker", description: "[justice:default] Review", prompt: "private prompt", nested: { preserve: true } });
    await h.dispose();
  });

  it("applies only the active structured Request candidate to a new Native child", async () => {
    const h = await harness();
    await h.s4("justice-s4-on", "parent");
    await h.s4("justice-s4-routing-on", "parent");
    const input = { agent: "worker", description: "[justice:default] Review this", prompt: "private prompt", nested: { preserve: true } };

    await h.runTool({ tool: "subagent", sessionID: "parent", agent: "parent-agent", messageID: "message-3", id: "tool-3", input });

    expect(input).toEqual({
      agent: "worker",
      description: "Review this",
      prompt: "private prompt",
      nested: { preserve: true },
      model: "fixture/model",
    });
    await h.dispose();
  });

  it("preserves a configured Native Agent model even with a matching Request marker", async () => {
    const h = await harness({
      agentList: async (): Promise<unknown> => ({
        location: { directory: "/fixture" },
        data: [{ id: "worker", mode: "subagent", model: { providerID: "native", id: "default" } }],
      }),
    });
    await h.s4("justice-s4-on", "parent");
    await h.s4("justice-s4-routing-on", "parent");
    const input = { agent: "worker", description: "[justice:default] Review", prompt: "private prompt" };

    await h.runTool({ tool: "subagent", sessionID: "parent", agent: "parent-agent", messageID: "message-4", id: "tool-4", input });

    expect(input).toEqual({ agent: "worker", description: "[justice:default] Review", prompt: "private prompt" });
    await h.dispose();
  });

  it("leaves Native input untouched when the effective Agent configuration read fails", async () => {
    let listCalls = 0;
    const h = await harness({
      agentList: async (): Promise<unknown> => {
        listCalls++;
        if (listCalls > 1) throw new Error("private host failure");
        return { location: { directory: "/fixture" }, data: [{ id: "worker", mode: "subagent" }] };
      },
    });
    await h.s4("justice-s4-on", "parent");
    await h.s4("justice-s4-routing-on", "parent");
    const input = { agent: "worker", description: "[justice:default] Review", prompt: "private prompt" };

    await h.runTool({ tool: "subagent", sessionID: "parent", agent: "parent-agent", messageID: "message-error", id: "tool-error", input });

    expect(input).toEqual({ agent: "worker", description: "[justice:default] Review", prompt: "private prompt" });
    await h.dispose();
  });

  describe("Routing generation continuity during a Hook", () => {
    const WORKERS = { location: { directory: "/fixture" }, data: [{ id: "worker", mode: "subagent" }] };
    const original = { agent: "worker", description: "[justice:default] Review", prompt: "private prompt" };

    /** Routing and S4 are ON; `during` runs while the Hook awaits the Native Agent list. */
    async function runWhilePending(
      during: (h: Awaited<ReturnType<typeof harness>>, session: { projectID: string }) => Promise<void>,
      input: Record<string, unknown> = { ...original },
    ): Promise<Record<string, unknown>> {
      const session = { projectID: "project" };
      let pending: (() => Promise<void>) | undefined;
      const h = await harness({
        getSession: async (id) => ({ id, projectID: session.projectID, location: { directory: "/fixture" } }),
        agentList: async (): Promise<unknown> => {
          const run = pending;
          pending = undefined;
          await run?.();
          return WORKERS;
        },
      });
      await h.s4("justice-s4-on", "parent");
      await h.s4("justice-s4-routing-on", "parent");
      pending = (): Promise<void> => during(h, session);
      await h.runTool({ tool: "subagent", sessionID: "parent", agent: "parent-agent", messageID: "message-g", id: "tool-g", input });
      expect(pending).toBeUndefined();
      await h.dispose();
      return input;
    }

    it("applies the candidate when nothing changes while the Hook waits", async () => {
      expect(await runWhilePending(async () => undefined)).toEqual({ ...original, description: "Review", model: "fixture/model" });
    });

    it.each([
      ["Routing OFF then ON", ["justice-s4-routing-off", "justice-s4-routing-on"]],
      ["S4 re-ON", ["justice-s4-on"]],
      ["S4 OFF then ON", ["justice-s4-off", "justice-s4-on"]],
    ])("preserves Native input after %s", async (_case, commands) => {
      const input = await runWhilePending(async (h) => {
        for (const command of commands) expect((await h.s4(command, "parent")).outcome).toBe("OK");
      });
      expect(input).toEqual(original);
    });

    it("preserves Native input when the Session stops matching this project", async () => {
      expect(await runWhilePending(async (_h, session) => { session.projectID = "other"; })).toEqual(original);
    });

    it("preserves Native input when disposed while the Hook waits", async () => {
      expect(await runWhilePending(async (h) => h.dispose())).toEqual(original);
    });

    it("leaves no partial mutation when an input field cannot be written", async () => {
      const input: Record<string, unknown> = { ...original };
      Object.defineProperty(input, "description", { writable: false });
      expect(await runWhilePending(async () => undefined, input)).toEqual(original);
      expect(input).not.toHaveProperty("model");
    });

    it.each([
      ["names another project", async (id: string): Promise<unknown> => ({ id, projectID: "other", location: { directory: "/fixture" } })],
      ["cannot be read", async (): Promise<unknown> => { throw new Error("private host failure"); }],
    ])("preserves Native input when the Session at Hook start %s", async (_case, failing) => {
      let broken = false;
      const h = await harness({
        getSession: async (id) => broken ? failing(id) : { id, projectID: "project", location: { directory: "/fixture" } },
      });
      await h.s4("justice-s4-on", "parent");
      await h.s4("justice-s4-routing-on", "parent");
      broken = true;
      const input = { ...original };

      await h.runTool({ tool: "subagent", sessionID: "parent", agent: "parent-agent", messageID: "message-s", id: "tool-s", input });

      expect(input).toEqual(original);
      await h.dispose();
    });
  });

  it("does not alter non-subagent tool input", async () => {
    const h = await harness();
    await h.s4("justice-s4-on", "parent");
    await h.s4("justice-s4-routing-on", "parent");
    const input = { agent: "worker", description: "[justice:default] Review", prompt: "private prompt" };

    await h.runTool({ tool: "other-tool", sessionID: "parent", agent: "parent-agent", messageID: "message-other", id: "tool-other", input });

    expect(input).toEqual({ agent: "worker", description: "[justice:default] Review", prompt: "private prompt" });
    await h.dispose();
  });

  it.each([
    ["existing child", { agent: "worker", sessionID: "child" }],
    ["malformed child identity", { agent: "worker", sessionID: null }],
    ["explicit model", { agent: "worker", model: { providerID: "explicit", modelID: "chosen" } }],
    ["unknown Request", { agent: "worker", description: "[justice:missing] Review" }],
    ["mismatched Agent", { agent: "other", description: "[justice:default] Review" }],
  ])("preserves Native input for %s", async (_case, fields) => {
    const h = await harness();
    await h.s4("justice-s4-on", "parent");
    await h.s4("justice-s4-routing-on", "parent");
    const input = { ...fields, description: fields.description ?? "[justice:default] Review", prompt: "private prompt" };
    const before = structuredClone(input);

    await h.runTool({ tool: "subagent", sessionID: "parent", agent: "parent-agent", messageID: "message-5", id: `tool-${_case}`, input });

    expect(input).toEqual(before);
    await h.dispose();
  });

  it("isolates Routing opt-in by the Hook parent Session", async () => {
    const h = await harness();
    await h.s4("justice-s4-on", "parent-a");
    await h.s4("justice-s4-on", "parent-b");
    await h.s4("justice-s4-routing-on", "parent-a");
    const inputA = { agent: "worker", description: "[justice:default] Review" };
    const inputB = { agent: "worker", description: "[justice:default] Review" };

    await h.runTool({ tool: "subagent", sessionID: "parent-a", agent: "parent-agent", messageID: "message-a", id: "tool-a", input: inputA });
    await h.runTool({ tool: "subagent", sessionID: "parent-b", agent: "parent-agent", messageID: "message-b", id: "tool-b", input: inputB });

    expect(inputA).toHaveProperty("model", "fixture/model");
    expect(inputB).not.toHaveProperty("model");
    expect(inputB.description).toBe("[justice:default] Review");
    await h.dispose();
  });

  it.each(["agent", "model"])("stays off when %s snapshot fails", async which => {
    const fail = async (): Promise<never> => { throw new Error("unavailable"); };
    const h = await harness(which === "agent" ? { agentList: fail } : { modelList: fail });
    await h.s4("justice-s4-on", "parent");
    expect(await h.guidance("parent")).toBe("");
    await h.dispose();
  });

  it("answers a fixed CONFIG_INVALID over RPC without activation when configuration is malformed", async () => {
    const h = await harness({ config: { invalid: true } });
    expect(h.hasS4Rpc).toBe(true);
    const on = await h.s4("justice-s4-on", "parent");
    expect(on.outcome).toBe("UNAVAILABLE");
    expect(on.text).toContain("CONFIG_INVALID");
    expect(await h.guidance("parent")).toBe("");
    await h.dispose();
  });

  it("registers no Server S4 slash commands and never queues STATUS into the LLM context", async () => {
    const h = await harness();
    expect([...h.commands.keys()].filter(name => name.startsWith("justice-s4"))).toEqual([]);
    const status = await h.s4("justice-s4-status", "parent");
    expect(status.outcome).toBe("OK");
    expect(status.text).toContain("state=OFF");
    expect(await h.guidance("parent")).toBe("");
    expect((await h.s4("justice-s4-on", "parent")).outcome).toBe("OK");
    const on = await h.s4("justice-s4-status", "parent");
    expect(on.text).toContain("state=ON");
    expect(on.text).toContain(`version ${packageJson.version})`);
    expect(await h.guidance("parent")).not.toContain("STATUS");
    await h.dispose();
  });

  it.each([
    ["model", { ...config, ownerAllowed: [] }, "UNAPPROVED"],
    ["binding", { ...config, agent: "worker", allowedAgentCategoryBindings: [] }, "UNAPPROVED_BINDING"],
  ])("does not recommend an unapproved %s", async (_name, input, reason) => {
    const h = await harness({ config: input });
    await h.s4("justice-s4-on", "parent");
    const text = await h.guidance("parent");
    expect(text).toContain(reason);
    expect(text).not.toContain("CANDIDATE_ONLY");
    await h.dispose();
  });

  it("does not activate a session in a different location", async () => {
    const h = await harness({ sessionDirectory: "/other" });
    await h.s4("justice-s4-on", "parent");
    expect(await h.guidance("parent")).toBe("");
    await h.dispose();
  });

  it("does not activate if the host returns a different session", async () => {
    const h = await harness({ returnedSessionId: "other" });
    await h.s4("justice-s4-on", "parent");
    expect(await h.guidance("parent")).toBe("");
    await h.dispose();
  });

  it.each(["other", null])("does not activate with different or missing project identity: %s", async project => {
    const h = await harness({ sessionProject: project });
    await h.s4("justice-s4-on", "parent");
    expect(await h.guidance("parent")).toBe("");
    await h.dispose();
  });

  it("does not activate in a workspace whose identity is absent from the public session", async () => {
    const h = await harness({ workspaceID: "workspace" });
    const on = await h.s4("justice-s4-on", "parent");
    expect(on.outcome).toBe("REJECTED");
    expect(on.text).toContain("WORKSPACE_UNSUPPORTED");
    expect(await h.guidance("parent")).toBe("");
    await h.dispose();
  });

  it("isolates sessions and stops guidance after off and dispose", async () => {
    const h = await harness();
    await h.s4("justice-s4-on", "one");
    expect(await h.guidance("child")).toBe("");
    await h.s4("justice-s4-on", "two");
    await h.s4("justice-s4-off", "one");
    expect(await h.guidance("one")).toBe("");
    expect(await h.guidance("two")).toContain("CANDIDATE_ONLY");
    await h.dispose();
    expect(await h.guidance("two")).toBe("");
  });

  it("does not activate after OFF while a native snapshot is in flight", async () => {
    let release: (value: unknown) => void = () => undefined;
    const waiting = new Promise<unknown>(resolve => { release = resolve; });
    const h = await harness({ agentList: () => waiting });
    const on = h.s4("justice-s4-on", "parent");
    await h.s4("justice-s4-off", "parent");
    release({ location: { directory: "/fixture" }, data: [{ id: "worker", mode: "subagent" }] });
    await on;
    expect(await h.guidance("parent")).toBe("");
    await h.dispose();
  });

  it("keeps Daily Advisory off when S4 is enabled and disabled", async () => {
    const h = await harness();
    expect(await h.dailyStatus("parent")).toContain("advisoryState=OFF");
    await h.s4("justice-s4-on", "parent");
    expect(await h.guidance("parent")).toContain("CANDIDATE_ONLY");
    expect(await h.dailyStatus("parent")).toContain("advisoryState=OFF");
    await h.s4("justice-s4-off", "parent");
    expect(await h.dailyStatus("parent")).toContain("advisoryState=OFF");
    await h.dispose();
  });
});
