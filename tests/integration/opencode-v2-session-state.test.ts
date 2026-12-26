import { describe, expect, it, vi } from "vitest";
import { createJusticeV2Plugin, type JusticeV2AdapterPort } from "../../src/opencode-v2-plugin";
import { SESSION_STATE_MARKER } from "../../src/core/session-state/format";
import { createAdvisoryGitPort } from "../../src/runtime/daily-advisory-report";

// No real Git process: every Daily baseline is unavailable without a specific reason.
vi.mock("../../src/runtime/daily-advisory-report", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/runtime/daily-advisory-report")>();
  return {
    ...original,
    createAdvisoryGitPort: vi.fn((): ReturnType<typeof original.createAdvisoryGitPort> => ({
      snapshot: async () => ({ state: "UNAVAILABLE" }),
      readPlanFile: async () => null,
      worktreeRoot: async () => null,
    })),
  };
});

type Part = { type: string; text: string };
type Event = { sessionID: string; system: Part[]; tools?: unknown };
type Hook = (event: Event) => Promise<void>;
type Rpc = (input: unknown) => Promise<{ outcome: string; text: string }>;
type World = { sessions: Map<string, Record<string, unknown>> };

const candidate = { provider: "fixture", model: "model", billingRef: "SECRET-budget" };
const s4 = {
  registry: {
    categories: [{ id: "review", profile: "p", enabled: true }],
    profiles: [{ id: "p", enabled: true, candidates: [candidate] }],
    bindings: [], workers: [{ category: "review", nativeAgent: "worker" }],
  },
  agents: [{ agent: "worker", profile: "p", categories: ["review"], allowed: [candidate] }],
  ownerAllowed: [candidate], allowedAgentCategoryBindings: [],
  allowedCategoryWorkerBindings: [{ categoryId: "review", workerAgentId: "worker", profileId: "p" }],
  availability: [{ candidate, state: "AVAILABLE" }], category: "review",
};
const sessionState = { enabled: true };
const MAIN = "/nonexistent-justice/main";
const TREE = "/nonexistent-justice/tree";

async function instance(world: World, directory: string, options: Record<string, unknown>) {
  const hooks: Hook[] = [];
  const rpcs = new Map<string, Rpc>();
  const tools: string[] = [];
  const handle = { dispose: async (): Promise<void> => undefined };
  const context = {
    location: { directory, project: { id: "project" } }, options,
    tool: { hook: async () => handle, transform: async (cb: (e: { add(t: { name: string }): void }) => void) => { cb({ add: (t) => tools.push(t.name) }); return handle; } },
    rpc: { register: async (d: { id: string }, h: { execute: Rpc }) => { rpcs.set(d.id, h.execute); return handle; } },
    session: {
      get: async ({ sessionID }: { sessionID: string }) => world.sessions.get(sessionID),
      hook: async (_n: string, cb: Hook) => { hooks.push(cb); return handle; },
    },
    skill: { transform: async () => handle },
    agent: { list: async () => ({ location: { directory }, data: [{ id: "worker", mode: "subagent" }] }) },
    model: { list: async () => ({ location: { directory }, data: [{ id: "model", providerID: "fixture", enabled: true, variants: [] }] }) },
  };
  const cleanup = await createJusticeV2Plugin({
    createAdapter: () => ({ ensureInitialized: async () => undefined, getJustice: () => null, log: async () => undefined }) as unknown as JusticeV2AdapterPort,
    createDailyRuntime: async () => ({ state: "OFF", reason: "NOT_OPTED_IN" }),
    s4ConfigReadPort: { read: async () => ({ kind: "absent" }) } as never,
  }).setup(context as never);
  const send = async (command: string, sessionID = "root"): Promise<string> => {
    const id = command.startsWith("justice-s4") ? "justice-s4-advisory" : "justice-daily-advisory";
    return (await rpcs.get(id)?.({ command, sessionID, directory }))?.text ?? "";
  };
  const request = async (sessionID = "root"): Promise<{ block: string | undefined; system: Part[] }> => {
    const system: Part[] = [];
    for (const hook of hooks) await hook({ sessionID, system, tools: { subagent: {} } });
    const blocks = system.filter((p) => p.text.startsWith(SESSION_STATE_MARKER));
    expect(blocks.length).toBeLessThanOrEqual(1);
    return { block: blocks[0]?.text, system };
  };
  return { hooks, tools, rpcs, send, request, cleanup: async (): Promise<void> => { if (typeof cleanup === "function") await cleanup(); } };
}
const world = (): World => ({ sessions: new Map([
  ["root", { id: "root", projectID: "project", location: { directory: MAIN } }],
  ["other", { id: "other", projectID: "project", location: { directory: MAIN } }],
  ["child", { id: "child", projectID: "project", parentID: "root", location: { directory: MAIN } }],
]) });
const move = (w: World, directory: string): void => {
  w.sessions.set("root", { id: "root", projectID: "project", location: { directory } });
};
const s4Line = (text: string | undefined): string | undefined => text?.split("\n").find((l) => l.startsWith("- S4 Advisory:"));
const routingLine = (text: string | undefined): string | undefined => text?.split("\n").find((l) => l.startsWith("- S4 Subagent Routing:"));
const dailyLine = (text: string | undefined): string | undefined => text?.split("\n").find((l) => l.startsWith("- Daily Advisory:"));

describe("V2 plugin session state wiring", () => {
  it("adds no hook, tool or RPC by default, for an invalid option, or for delegation alone", async () => {
    const base = await instance(world(), MAIN, { s4 });
    expect((await base.request()).block).toBeUndefined();
    const invalid = await instance(world(), MAIN, { s4, sessionState: { enabled: "true" } });
    expect(invalid.hooks).toHaveLength(base.hooks.length);
    const map = await instance(world(), MAIN, { s4, delegation: { enabled: true } });
    expect((await map.request()).block).toBeUndefined();
    const on = await instance(world(), MAIN, { s4, sessionState });
    expect(on.hooks).toHaveLength(base.hooks.length + 1);
    expect(on.tools).toEqual(["justice_review"]);
    expect([...on.rpcs.keys()]).toEqual([...base.rpcs.keys()]);
  });

  it("shows this session only, leaves other context unchanged and skips a child", async () => {
    const h = await instance(world(), MAIN, { s4, sessionState, delegation: { enabled: true } });
    const plain = await instance(world(), MAIN, { s4, delegation: { enabled: true } });
    for (const x of [h, plain]) { await x.send("justice-s4-on"); await x.send("justice-s4-routing-on"); }
    const { block, system } = await h.request();
    expect(s4Line(block)).toBe("- S4 Advisory: ON");
    expect(routingLine(block)).toContain(": ON (opt-in only; not proof");
    expect(system.filter((p) => p.text !== block)).toEqual((await plain.request()).system);
    expect(s4Line((await h.request("other")).block)).toBe("- S4 Advisory: OFF (NO_RECORD_IN_THIS_INSTANCE)");
    expect((await h.request("child")).block).toBeUndefined();
    for (const hidden of ["SECRET", MAIN, "root", "fixture", "model"]) expect(block).not.toContain(hidden);
  });

  it("keeps two locations apart across a move and back", async () => {
    const w = world();
    const main = await instance(w, MAIN, { s4, sessionState });
    const tree = await instance(w, TREE, { s4, sessionState });
    for (const c of ["justice-on", "justice-s4-on", "justice-s4-routing-on"]) await main.send(c);
    const before = (await main.request()).block;
    expect(dailyLine(before)).toMatch(/UNAVAILABLE \([A-Z_]+\)$/u);
    expect(createAdvisoryGitPort).toHaveBeenCalledWith(MAIN);
    move(w, TREE);
    const left = (await main.request()).block;
    expect(left).toContain("UNKNOWN (LOCATION_MISMATCH)");
    expect(left).not.toMatch(/: (ON|READY)/u);
    const arrived = (await tree.request()).block;
    expect(dailyLine(arrived)).toBe("- Daily Advisory: OFF (NO_EPOCH_IN_THIS_INSTANCE)");
    expect(s4Line(arrived)).toBe("- S4 Advisory: OFF (NO_RECORD_IN_THIS_INSTANCE)");
    await tree.send("justice-s4-routing-on");
    const partial = (await tree.request()).block;
    expect(routingLine(partial)).toContain("no effect while S4 Advisory is not ON");
    expect(s4Line(partial)).toBe(s4Line(arrived));
    expect(dailyLine(partial)).toBe(dailyLine(arrived));
    move(w, MAIN);
    expect((await main.request()).block).toBe(before);
  });

  it("does not restore ON in a new instance and stops after cleanup", async () => {
    const w = world();
    const first = await instance(w, MAIN, { s4, sessionState });
    await first.send("justice-s4-on");
    await first.cleanup();
    expect((await first.request()).block).toBeUndefined();
    const second = await instance(w, MAIN, { s4, sessionState });
    expect(s4Line((await second.request()).block)).toBe("- S4 Advisory: OFF (NO_RECORD_IN_THIS_INSTANCE)");
  });

  it("reports a fixed S4 configuration failure as UNAVAILABLE for both S4 features", async () => {
    const h = await instance(world(), MAIN, { s4: { broken: true }, sessionState });
    const { block } = await h.request();
    expect(s4Line(block)).toBe("- S4 Advisory: UNAVAILABLE (CONFIG_INVALID)");
    expect(routingLine(block)).toBe("- S4 Subagent Routing: UNAVAILABLE (CONFIG_INVALID)");
  });
});
