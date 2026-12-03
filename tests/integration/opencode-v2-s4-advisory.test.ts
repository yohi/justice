import { describe, expect, it } from "vitest";
import { createJusticeV2Plugin, type JusticeV2AdapterPort } from "../../src/opencode-v2-plugin";

/** Legacy-only: both new-format files verified absent (the mock Host publishes no project root). */
const LEGACY_ONLY = { read: async (): Promise<{ kind: "absent" }> => ({ kind: "absent" }) };

const candidate = { provider: "fixture", model: "model", billingRef: "budget" };
const config = {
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

describe("S4 plugin vertical slice", () => {
  it("delivers configured advisory to the parent only while its session is on", async () => {
    const commands = new Map<string, (input: { sessionID: string }) => Promise<void>>();
    const rpcs = new Map<string, (input: unknown) => Promise<{ outcome: string; text: string }>>();
    let hook: ((event: { sessionID: string; system: Array<{ type: string; text: string }> }) => Promise<void>) | undefined;
    const handle = { dispose: async (): Promise<void> => undefined };
    const context = {
      location: { directory: "/fixture", project: { id: "project" } },
      options: { s4: config },
      tool: { transform: async (): Promise<typeof handle> => handle },
      rpc: { register: async (definition: { id: string }, handlers: { execute: (input: unknown) => Promise<{ outcome: string; text: string }> }): Promise<typeof handle> => {
        rpcs.set(definition.id, handlers.execute); return handle;
      } },
      command: { transform: async (cb: (editor: { add: (command: { name: string; execute: (input: { sessionID: string }) => Promise<void> }) => void }) => void): Promise<typeof handle> => {
        cb({ add: command => commands.set(command.name, command.execute) });
        return handle;
      } },
      session: {
        get: async ({ sessionID }: { sessionID: string }): Promise<unknown> => ({ id: sessionID, projectID: "project", location: { directory: "/fixture" } }),
        hook: async (_name: string, cb: typeof hook): Promise<typeof handle> => { hook = cb; return handle; },
      },
      agent: { list: async (): Promise<unknown> => ({ location: { directory: "/fixture" }, data: [{ id: "worker", mode: "subagent" }] }) },
      model: { list: async (): Promise<unknown> => ({ location: { directory: "/fixture" }, data: [{ id: "model", providerID: "fixture", enabled: true, variants: [] }] }) },
    };
    const adapter = (): JusticeV2AdapterPort => ({ ensureInitialized: async () => undefined, getJustice: () => null, log: async () => undefined }) as unknown as JusticeV2AdapterPort;
    const cleanup = await createJusticeV2Plugin({
      createAdapter: adapter,
      createDailyRuntime: async () => ({ state: "OFF", reason: "NOT_OPTED_IN" }),
      s4ConfigReadPort: LEGACY_ONLY,
    }).setup(context as never);
    // A-ROUTE (TUI exclusive): no Server slash commands; ON/OFF/STATUS only over the dedicated RPC.
    expect([...commands.keys()].filter(name => name.startsWith("justice-s4"))).toEqual([]);
    const s4 = rpcs.get("justice-s4-advisory");
    if (s4 === undefined) throw new Error("S4 RPC not registered");
    const send = (command: string, sessionID: string): Promise<{ outcome: string; text: string }> =>
      s4({ command, sessionID, directory: "/fixture" });
    expect(hook).toBeDefined();
    const before = { sessionID: "parent", system: [] as Array<{ type: string; text: string }> };
    await hook?.(before);
    expect(before.system).toHaveLength(0);
    const statusOff = await send("justice-s4-status", "parent");
    expect(statusOff).toMatchObject({ outcome: "OK" });
    expect(statusOff.text).toContain("state=OFF");
    // STATUS is answered over RPC only and never queued into the agent context.
    const status = { sessionID: "parent", system: [] as Array<{ type: string; text: string }> };
    await hook?.(status);
    expect(status.system).toHaveLength(0);
    expect((await send("justice-s4-on", "parent")).outcome).toBe("OK");
    const active = { sessionID: "parent", system: [] as Array<{ type: string; text: string }> };
    await hook?.(active);
    expect(active.system[0]?.text).toContain("CANDIDATE_ONLY");
    expect(active.system[0]?.text).toContain("model");
    const child = { sessionID: "child", system: [] as Array<{ type: string; text: string }> };
    await hook?.(child);
    expect(child.system).toHaveLength(0);
    expect((await send("justice-s4-off", "parent")).outcome).toBe("OK");
    const after = { sessionID: "parent", system: [] as Array<{ type: string; text: string }> };
    await hook?.(after);
    expect(after.system).toHaveLength(0);
    if (typeof cleanup === "function") await cleanup();
  });
  it("contains a throwing context publication and still publishes through the hook", async () => {
    const rpcs = new Map<string, (input: unknown) => Promise<{ outcome: string; text: string }>>();
    let hook: ((event: { sessionID: string; system: Array<{ type: string; text: string }> }) => Promise<void>) | undefined;
    const handle = { dispose: async (): Promise<void> => undefined };
    const context = {
      location: { directory: "/fixture", project: { id: "project" } },
      options: { s4: config },
      tool: { transform: async (): Promise<typeof handle> => handle },
      rpc: { register: async (definition: { id: string }, handlers: { execute: (input: unknown) => Promise<{ outcome: string; text: string }> }): Promise<typeof handle> => {
        rpcs.set(definition.id, handlers.execute); return handle;
      } },
      command: { transform: async (): Promise<typeof handle> => handle },
      session: {
        get: async ({ sessionID }: { sessionID: string }): Promise<unknown> => ({ id: sessionID, projectID: "project", location: { directory: "/fixture" } }),
        hook: async (_name: string, cb: typeof hook): Promise<typeof handle> => { hook = cb; return handle; },
      },
      agent: { list: async (): Promise<unknown> => ({ location: { directory: "/fixture" }, data: [{ id: "worker", mode: "subagent" }] }) },
      model: { list: async (): Promise<unknown> => ({ location: { directory: "/fixture" }, data: [{ id: "model", providerID: "fixture", enabled: true, variants: [] }] }) },
    };
    const adapter = (): JusticeV2AdapterPort => ({ ensureInitialized: async () => undefined, getJustice: () => null, log: async () => undefined }) as unknown as JusticeV2AdapterPort;
    const cleanup = await createJusticeV2Plugin({
      createAdapter: adapter,
      createDailyRuntime: async () => ({ state: "OFF", reason: "NOT_OPTED_IN" }),
      s4ConfigReadPort: LEGACY_ONLY,
    }).setup(context as never);
    const s4 = rpcs.get("justice-s4-advisory");
    if (s4 === undefined || hook === undefined) throw new Error("S4 RPC or context hook not registered");
    await s4({ command: "justice-s4-on", sessionID: "parent", directory: "/fixture" });
    const throwing = { sessionID: "parent", system: { push: (): number => { throw new Error("host push failed"); } } };
    await expect(hook(throwing as never)).resolves.toBeUndefined();
    const normal = { sessionID: "parent", system: [] as Array<{ type: string; text: string }> };
    await hook(normal);
    expect(normal.system).toHaveLength(1);
    expect(normal.system[0]?.text).toContain("CANDIDATE_ONLY");
    if (typeof cleanup === "function") await cleanup();
  });
});
