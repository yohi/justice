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
} = {}): Promise<{
  commands: Map<string, Command>;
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
  const rpcs = new Map<string, (input: unknown) => Promise<Response>>();
  const handle = { dispose: async (): Promise<void> => undefined };
  const context = {
    location: { directory: "/fixture", project: { id: "project" }, ...(options.workspaceID ? { workspaceID: options.workspaceID } : {}) },
    options: { s4: options.config ?? config },
    tool: {
      transform: async (): Promise<typeof handle> => handle,
      hook: async (): Promise<typeof handle> => handle,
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
      get: async ({ sessionID }: { sessionID: string }): Promise<unknown> => ({ id: options.returnedSessionId ?? sessionID, ...(options.sessionProject === null ? {} : { projectID: options.sessionProject ?? "project" }), location: { directory: options.sessionDirectory ?? "/fixture" } }),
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
