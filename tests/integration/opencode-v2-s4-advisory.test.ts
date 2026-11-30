import { describe, expect, it } from "vitest";
import { createJusticeV2Plugin, type JusticeV2AdapterPort } from "../../src/opencode-v2-plugin";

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
    let hook: ((event: { sessionID: string; system: Array<{ type: string; text: string }> }) => Promise<void>) | undefined;
    const handle = { dispose: async (): Promise<void> => undefined };
    const context = {
      location: { directory: "/fixture", project: { id: "project" } },
      options: { s4: config },
      tool: { transform: async (): Promise<typeof handle> => handle },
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
    }).setup(context as never);
    expect(commands.has("justice-s4-on")).toBe(true);
    expect(commands.has("justice-s4-status")).toBe(true);
    expect(hook).toBeDefined();
    const before = { sessionID: "parent", system: [] as Array<{ type: string; text: string }> };
    await hook?.(before);
    expect(before.system).toHaveLength(0);
    await commands.get("justice-s4-status")?.({ sessionID: "parent" });
    const status = { sessionID: "parent", system: [] as Array<{ type: string; text: string }> };
    await hook?.(status);
    expect(status.system[0]?.text).toContain("OFF");
    await commands.get("justice-s4-on")?.({ sessionID: "parent" });
    const active = { sessionID: "parent", system: [] as Array<{ type: string; text: string }> };
    await hook?.(active);
    expect(active.system[0]?.text).toContain("CANDIDATE_ONLY");
    expect(active.system[0]?.text).toContain("model");
    const child = { sessionID: "child", system: [] as Array<{ type: string; text: string }> };
    await hook?.(child);
    expect(child.system).toHaveLength(0);
    await commands.get("justice-s4-off")?.({ sessionID: "parent" });
    const after = { sessionID: "parent", system: [] as Array<{ type: string; text: string }> };
    await hook?.(after);
    expect(after.system).toHaveLength(0);
    if (typeof cleanup === "function") await cleanup();
  });
});
