import { describe, expect, it } from "vitest";
import { SESSION_STATE_MARKER, type FeatureState, type SessionStateView } from "../../src/core/session-state/format";
import {
  registerSessionStatePlugin,
  type SessionStateContextEvent,
  type SessionStatePluginContext,
} from "../../src/runtime/session-state-plugin";

const ON: SessionStateView = { daily: { state: "READY" }, s4: { state: "ON" }, routing: { state: "ON" } };
const EXPLICIT: FeatureState = { state: "OFF", reason: "OFF_EXPLICIT_IN_THIS_INSTANCE" };
const session = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: "s1", projectID: "project", location: { directory: "/fixture" }, ...over,
});

function harness(over: {
  options?: Record<string, unknown>;
  location?: SessionStatePluginContext["location"];
  get?: () => Promise<unknown>;
  read?: (id: string) => SessionStateView;
  hookThrows?: boolean;
} = {}) {
  const hooks: Array<(e: SessionStateContextEvent) => Promise<void>> = [];
  const disposals: string[] = [];
  const reads: string[] = [];
  const context: SessionStatePluginContext = {
    options: over.options ?? { sessionState: { enabled: true } },
    location: over.location ?? { directory: "/fixture", project: { id: "project" } },
    session: {
      get: over.get ?? (async () => session()),
      hook: async (_name, cb) => {
        if (over.hookThrows === true) throw new Error("boom");
        hooks.push(cb);
        return { dispose: (): void => { disposals.push("hook"); } };
      },
    },
  };
  const read = (id: string): SessionStateView => {
    reads.push(id);
    return (over.read ?? ((): SessionStateView => ON))(id);
  };
  return { context, hooks, disposals, reads, read };
}
async function fire(h: ReturnType<typeof harness>, system: unknown[] = [], sessionID: unknown = "s1"): Promise<string[]> {
  for (const hook of h.hooks) await hook({ sessionID, system } as SessionStateContextEvent);
  return system.flatMap((p) => {
    const text = (p as { text?: unknown } | null)?.text;
    return typeof text === "string" && text.startsWith(SESSION_STATE_MARKER) ? [text] : [];
  });
}

describe("registerSessionStatePlugin", () => {
  it.each([[{}], [{ sessionState: { enabled: false } }], [{ sessionState: { enabled: "yes" } }], [{ sessionState: true }],
    [{ delegation: { enabled: true } }]])("registers no hook for options %j", async (options) => {
    const h = harness({ options });
    await registerSessionStatePlugin(h.context, h.read);
    expect(h.hooks).toHaveLength(0);
  });

  it.each([
    [{ directory: "/fixture", workspaceID: "w", project: { id: "project" } }],
    [{ project: { id: "project" } }],
    [{ directory: "/fixture" }],
  ])("registers no hook for location %j", async (location) => {
    const h = harness({ location });
    await registerSessionStatePlugin(h.context, h.read);
    expect(h.hooks).toHaveLength(0);
  });

  it("injects once per request for a verified root session and keeps identical text", async () => {
    const h = harness();
    await registerSessionStatePlugin(h.context, h.read);
    const system: unknown[] = [];
    const [first] = await fire(h, system);
    expect(await fire(h, system)).toHaveLength(1);
    expect(await fire(h)).toEqual([first]);
    expect(first).not.toContain("s1");
    expect(first).not.toContain("/fixture");
  });

  it.each([
    ["child", session({ parentID: "root" })],
    ["null parent field", session({ parentID: null })],
    ["other session", session({ id: "s2" })],
    ["other project", session({ projectID: "elsewhere" })],
    ["workspace", session({ workspaceID: "w" })],
    ["child elsewhere", session({ parentID: "root", location: { directory: "/other" } })],
    ["missing", undefined],
  ])("injects nothing and reads no state: %s", async (_name, value) => {
    const h = harness({ get: async () => value });
    await registerSessionStatePlugin(h.context, h.read);
    expect(await fire(h)).toEqual([]);
    expect(h.reads).toEqual([]);
  });

  it("injects nothing when the session cannot be read", async () => {
    const h = harness({ get: async () => { throw new Error("secret /home/x"); } });
    await registerSessionStatePlugin(h.context, h.read);
    const system: unknown[] = [];
    await fire(h, system);
    expect(system).toEqual([]);
  });

  it("shows only UNKNOWN, without reading state, when the root session is at another location", async () => {
    const h = harness({ get: async () => session({ location: { directory: "/moved" } }) });
    await registerSessionStatePlugin(h.context, h.read);
    const [text] = await fire(h);
    expect(text).toContain("UNKNOWN (LOCATION_MISMATCH)");
    expect(text).not.toMatch(/: (ON|READY)/u);
    expect(text).not.toContain("/moved");
    expect(h.reads).toEqual([]);
  });

  it("reads state after the session check, so an OFF made while waiting is shown", async () => {
    let view = ON;
    const h = harness({ get: async () => { view = { daily: EXPLICIT, s4: EXPLICIT, routing: EXPLICIT }; return session(); }, read: () => view });
    await registerSessionStatePlugin(h.context, h.read);
    const [text] = await fire(h);
    expect(text).not.toMatch(/: (ON|READY)/u);
    expect(text?.match(/OFF_EXPLICIT_IN_THIS_INSTANCE/gu)).toHaveLength(3);
  });

  it("injects nothing when disposed while waiting, and disposes the hook", async () => {
    let release: (() => void) | undefined;
    const h = harness({ get: () => new Promise((resolve) => { release = (): void => resolve(session()); }) });
    const plugin = await registerSessionStatePlugin(h.context, h.read);
    const pending = fire(h);
    await plugin.dispose();
    release?.();
    expect(await pending).toEqual([]);
    expect(h.disposals).toEqual(["hook"]);
  });

  it("is fail-open for a reader, session, system or registration failure", async () => {
    const throwing = harness({ read: () => { throw new Error("boom"); } });
    await registerSessionStatePlugin(throwing.context, throwing.read);
    expect(await fire(throwing)).toEqual([]);
    const h = harness();
    await registerSessionStatePlugin(h.context, h.read);
    await expect(h.hooks[0]?.({ sessionID: "s1", system: "nope" } as unknown as SessionStateContextEvent)).resolves.toBeUndefined();
    await expect(h.hooks[0]?.({ sessionID: "s1", system: Object.freeze([]) as unknown as unknown[] })).resolves.toBeUndefined();
    expect(await fire(h, [], 7)).toEqual([]);
    const failing = harness({ hookThrows: true });
    const plugin = await registerSessionStatePlugin(failing.context, failing.read);
    await expect(plugin.dispose()).resolves.toBeUndefined();
  });
});
