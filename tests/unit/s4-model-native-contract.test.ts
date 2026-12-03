import { describe, expect, it } from "vitest";
import { createJusticeV2Plugin, type JusticeV2AdapterPort } from "../../src/opencode-v2-plugin";

/**
 * T5 regression: while no verified public Native connection exists (BLOCKED_NATIVE_CONTRACT / NOT_AUTHORIZED),
 * S4 ON must stay Advisory-only. It must not register any Native model-applying surface:
 * `agent.transform`/`agent.reload` (shared Location-scoped registry), any `tool.hook` that rewrites the Native `subagent` input
 * (would inject an unapproved `model`; pre-existing Daily Advisory observers are read-only), `session.hook("experimental.model.resolve")`, or extra public tools.
 * This asserts only what Justice registers against the public context; it does not claim Native feasibility.
 */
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
  agent: "worker",
  category: "review",
};

type Hook = (event: { sessionID: string; system: Array<{ type: string; text: string }> }) => Promise<void>;

async function run(): Promise<{
  toolHooks: string[];
  sessionHooks: string[];
  toolNames: string[];
  agentTransformCalls: number;
  agentReloadCalls: number;
  guidance: string;
  subagentInputAfterHooks: unknown;
}> {
  const handle = { dispose: async (): Promise<void> => undefined };
  const toolHooks: string[] = [];
  const sessionHooks: string[] = [];
  const toolNames: string[] = [];
  const toolHookCallbacks: Array<(input: unknown) => unknown> = [];
  let agentTransformCalls = 0;
  let agentReloadCalls = 0;
  let contextHook: Hook | undefined;
  const rpcs = new Map<string, (input: unknown) => Promise<unknown>>();
  const context = {
    location: { directory: "/fixture", project: { id: "project" } },
    options: { s4: config },
    tool: {
      transform: async (cb: (editor: { add: (tool: { name: string }) => void }) => void): Promise<typeof handle> => {
        cb({ add: tool => toolNames.push(tool.name) });
        return handle;
      },
      hook: async (name: string, cb: (input: unknown) => unknown): Promise<typeof handle> => {
        toolHooks.push(name);
        toolHookCallbacks.push(cb);
        return handle;
      },
    },
    rpc: {
      register: async (definition: { id: string }, handlers: { execute: (input: unknown) => Promise<unknown> }): Promise<typeof handle> => {
        rpcs.set(definition.id, handlers.execute);
        return handle;
      },
    },
    command: { transform: async (): Promise<typeof handle> => handle },
    session: {
      get: async ({ sessionID }: { sessionID: string }): Promise<unknown> => ({ id: sessionID, projectID: "project", location: { directory: "/fixture" } }),
      hook: async (name: string, cb: Hook): Promise<typeof handle> => {
        sessionHooks.push(name);
        if (name === "context") contextHook = cb;
        return handle;
      },
    },
    agent: {
      list: async (): Promise<unknown> => ({ location: { directory: "/fixture" }, data: [{ id: "worker", mode: "subagent" }] }),
      transform: async (): Promise<typeof handle> => { agentTransformCalls += 1; return handle; },
      reload: async (): Promise<void> => { agentReloadCalls += 1; },
    },
    model: {
      list: async (): Promise<unknown> => ({ location: { directory: "/fixture" }, data: [{ id: "model", providerID: "fixture", enabled: true, variants: [] }] }),
    },
  };
  const adapter = (): JusticeV2AdapterPort =>
    ({ ensureInitialized: async () => undefined, getJustice: () => null, log: async () => undefined }) as unknown as JusticeV2AdapterPort;
  const cleanup = await createJusticeV2Plugin({
    createAdapter: adapter,
    createDailyRuntime: async () => ({ state: "OFF", reason: "NOT_OPTED_IN" }),
    s4ConfigReadPort: { read: async (): Promise<{ kind: "absent" }> => ({ kind: "absent" }) },
  }).setup(context as never);
  const on = rpcs.get("justice-s4-advisory");
  if (on === undefined) throw new Error("S4 RPC not registered");
  await on({ command: "justice-s4-on", sessionID: "parent", directory: "/fixture" });
  const event = { sessionID: "parent", system: [] as Array<{ type: string; text: string }> };
  await contextHook?.(event);
  // Existing Daily Advisory observers may be registered independently of S4; they must not rewrite Native `subagent` input.
  const call = { tool: "subagent", sessionID: "parent", agent: "build", messageID: "m", id: "c", input: { agent: "worker", description: "d", prompt: "p" } };
  for (const cb of toolHookCallbacks) await cb(call);
  if (typeof cleanup === "function") await cleanup();
  return { subagentInputAfterHooks: call.input, toolHooks, sessionHooks, toolNames, agentTransformCalls, agentReloadCalls, guidance: event.system.map(p => p.text).join("\n") };
}

describe("S4 native model contract (T5 regression, Advisory-only while BLOCKED_NATIVE_CONTRACT)", () => {
  it("emits Agent×Category guidance only as a candidate, with a configured-agent-model disclaimer (NC03/NC08)", async () => {
    const result = await run();
    expect(result.guidance).toContain("CANDIDATE_ONLY");
    expect(result.guidance).toContain("native execution is unverified");
    expect(result.guidance).toContain("Do not override a model the user explicitly requested");
  });

  it("never instructs the model to pass a `model` argument to the Native subagent tool (NC08)", async () => {
    const { guidance } = await run();
    expect(guidance).not.toMatch(/\bmodel\s*=|["']model["']\s*:/i);
    expect(guidance).not.toMatch(/(pass|set|use) .*\bmodel (parameter|argument)/i);
    expect(guidance).not.toMatch(/\bsubagent\b.*\bmodel\b/is);
  });

  it("registers no Native model-applying surface while S4 is ON (NC15/NC17)", async () => {
    const result = await run();
    expect(result.agentTransformCalls).toBe(0);
    expect(result.agentReloadCalls).toBe(0);
    expect(result.subagentInputAfterHooks).toEqual({ agent: "worker", description: "d", prompt: "p" });
    expect(result.toolHooks.every(name => name === "execute.before" || name === "execute.after")).toBe(true);
    expect(result.sessionHooks).not.toContain("experimental.model.resolve");
    expect(result.sessionHooks).toEqual(["context"]);
  });

  it("keeps exactly one public tool, justice_review (NC17)", async () => {
    const { toolNames } = await run();
    expect(toolNames).toEqual(["justice_review"]);
  });
});
