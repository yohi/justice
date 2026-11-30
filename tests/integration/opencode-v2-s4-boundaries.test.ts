import { describe, expect, it } from "vitest";
import { createJusticeV2Plugin, type JusticeV2AdapterPort } from "../../src/opencode-v2-plugin";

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
}> {
  const commands = new Map<string, Command>();
  let hook: ((event: Event) => Promise<void>) | undefined;
  let daily: ((input: unknown) => Promise<{ text: string }>) | undefined;
  const handle = { dispose: async (): Promise<void> => undefined };
  const context = {
    location: { directory: "/fixture", project: { id: "project" }, ...(options.workspaceID ? { workspaceID: options.workspaceID } : {}) },
    options: { s4: options.config ?? config },
    tool: {
      transform: async (): Promise<typeof handle> => handle,
      hook: async (): Promise<typeof handle> => handle,
    },
    rpc: {
      register: async (_definition: unknown, handlers: { execute: (input: unknown) => Promise<{ text: string }> }): Promise<typeof handle> => {
        daily = handlers.execute; return handle;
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
  }).setup(context as never);
  return {
    commands,
    guidance: async (sessionID): Promise<string> => {
      const event: Event = { sessionID, system: [] };
      await hook?.(event);
      return event.system.map(part => part.text).join("\n");
    },
    dailyStatus: async (sessionID): Promise<string> =>
      (await daily?.({ command: "justice-status", sessionID, directory: "/fixture" }))?.text ?? "",
    dispose: async (): Promise<void> => { if (typeof cleanup === "function") await cleanup(); },
  };
}

describe("S4 plugin request and lifecycle boundaries", () => {
  it.each([
    ["agent only", { ...config, agent: "worker", category: undefined }],
    ["agent and category", { ...config, agent: "worker" }],
    ["explicit model", { ...config, explicit: candidate }],
  ])("supplies %s guidance through the registered hook", async (_name, input) => {
    const h = await harness({ config: input });
    await h.commands.get("justice-s4-on")?.({ sessionID: "parent" });
    expect(await h.guidance("parent")).toContain("CANDIDATE_ONLY");
    await h.dispose();
  });

  it.each(["agent", "model"])("stays off when %s snapshot fails", async which => {
    const fail = async (): Promise<never> => { throw new Error("unavailable"); };
    const h = await harness(which === "agent" ? { agentList: fail } : { modelList: fail });
    await h.commands.get("justice-s4-on")?.({ sessionID: "parent" });
    expect(await h.guidance("parent")).toBe("");
    await h.dispose();
  });

  it("does not register S4 when configuration is malformed", async () => {
    const h = await harness({ config: { invalid: true } });
    expect(h.commands.has("justice-s4-on")).toBe(false);
    await h.dispose();
  });

  it.each([
    ["model", { ...config, ownerAllowed: [] }, "UNAPPROVED"],
    ["binding", { ...config, agent: "worker", allowedAgentCategoryBindings: [] }, "UNAPPROVED_BINDING"],
  ])("does not recommend an unapproved %s", async (_name, input, reason) => {
    const h = await harness({ config: input });
    await h.commands.get("justice-s4-on")?.({ sessionID: "parent" });
    const text = await h.guidance("parent");
    expect(text).toContain(reason);
    expect(text).not.toContain("CANDIDATE_ONLY");
    await h.dispose();
  });

  it("does not activate a session in a different location", async () => {
    const h = await harness({ sessionDirectory: "/other" });
    await h.commands.get("justice-s4-on")?.({ sessionID: "parent" });
    expect(await h.guidance("parent")).toBe("");
    await h.dispose();
  });

  it("does not activate if the host returns a different session", async () => {
    const h = await harness({ returnedSessionId: "other" });
    await h.commands.get("justice-s4-on")?.({ sessionID: "parent" });
    expect(await h.guidance("parent")).toBe("");
    await h.dispose();
  });

  it.each(["other", null])("does not activate with different or missing project identity: %s", async project => {
    const h = await harness({ sessionProject: project });
    await h.commands.get("justice-s4-on")?.({ sessionID: "parent" });
    expect(await h.guidance("parent")).toBe("");
    await h.dispose();
  });

  it("does not activate in a workspace whose identity is absent from the public session", async () => {
    const h = await harness({ workspaceID: "workspace" });
    await h.commands.get("justice-s4-on")?.({ sessionID: "parent" });
    expect(await h.guidance("parent")).toBe("");
    await h.dispose();
  });

  it("isolates sessions and stops guidance after off and dispose", async () => {
    const h = await harness();
    await h.commands.get("justice-s4-on")?.({ sessionID: "one" });
    expect(await h.guidance("child")).toBe("");
    await h.commands.get("justice-s4-on")?.({ sessionID: "two" });
    await h.commands.get("justice-s4-off")?.({ sessionID: "one" });
    expect(await h.guidance("one")).toBe("");
    expect(await h.guidance("two")).toContain("CANDIDATE_ONLY");
    await h.dispose();
    expect(await h.guidance("two")).toBe("");
  });

  it("does not activate after OFF while a native snapshot is in flight", async () => {
    let release: (value: unknown) => void = () => undefined;
    const waiting = new Promise<unknown>(resolve => { release = resolve; });
    const h = await harness({ agentList: () => waiting });
    const on = h.commands.get("justice-s4-on")?.({ sessionID: "parent" });
    await h.commands.get("justice-s4-off")?.({ sessionID: "parent" });
    release({ location: { directory: "/fixture" }, data: [{ id: "worker", mode: "subagent" }] });
    await on;
    expect(await h.guidance("parent")).toBe("");
    await h.dispose();
  });

  it("keeps Daily Advisory off when S4 is enabled and disabled", async () => {
    const h = await harness();
    expect(await h.dailyStatus("parent")).toContain("advisoryState=OFF");
    await h.commands.get("justice-s4-on")?.({ sessionID: "parent" });
    expect(await h.guidance("parent")).toContain("CANDIDATE_ONLY");
    expect(await h.dailyStatus("parent")).toContain("advisoryState=OFF");
    await h.commands.get("justice-s4-off")?.({ sessionID: "parent" });
    expect(await h.dailyStatus("parent")).toContain("advisoryState=OFF");
    await h.dispose();
  });
});
