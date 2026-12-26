import { describe, expect, it } from "vitest";
import { SESSION_STATE_MARKER, type FeatureState, type SessionStateView } from "../../src/core/session-state/format";
import {
  registerSessionStatePlugin,
  type SessionStateContextEvent,
  type SessionStateObserver,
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

function recording(over: Partial<SessionStateObserver> = {}) {
  const calls: unknown[][] = [];
  const observer: SessionStateObserver = {
    registration: (value) => { calls.push(["registration", value]); },
    beginSessionRead: (sessionID) => {
      calls.push(["begin", sessionID]);
      return {
        done: (value: unknown): void => { calls.push(["done", value]); },
        failed: (): void => { calls.push(["failed"]); },
      };
    },
    added: (sessionID, view) => { calls.push(["added", sessionID, view]); },
    omitted: (sessionID, reason) => { calls.push(["omitted", sessionID, reason]); },
    ...over,
  };
  const names = (): unknown[] => calls.map(([name]) => name).filter((name) => name !== "registration");
  const last = (): unknown[] | undefined => calls.at(-1);
  return { calls, observer, names, last };
}
const throwingObserver: SessionStateObserver = {
  registration: () => { throw new Error("boom"); },
  beginSessionRead: () => { throw new Error("boom"); },
  added: () => { throw new Error("boom"); },
  omitted: () => { throw new Error("boom"); },
};

describe("session state observer", () => {
  it("reports the added view after the push, with one ticket settled before it", async () => {
    const system: unknown[] = [];
    let sizeAtNotify = -1;
    const h = harness();
    const r = recording();
    const observer: SessionStateObserver = {
      ...r.observer,
      added: (id, view) => { sizeAtNotify = system.length; r.observer.added(id, view); },
    };
    await registerSessionStatePlugin(h.context, h.read, observer);
    await fire(h, system);
    expect(r.names()).toEqual(["begin", "done", "added"]);
    expect(r.last()).toEqual(["added", "s1", ON]);
    expect(sizeAtNotify).toBe(1);
    expect(h.reads).toEqual(["s1"]);
  });

  it("reports LOCATION_MISMATCH for a root session elsewhere", async () => {
    const h = harness({ get: async () => session({ location: { directory: "/moved" } }) });
    const r = recording();
    await registerSessionStatePlugin(h.context, h.read, r.observer);
    await fire(h);
    expect(r.last()).toEqual(["added", "s1", "LOCATION_MISMATCH"]);
  });

  it.each([
    ["a child", session({ parentID: "root" })],
    ["another id", session({ id: "s2" })],
    ["another project", session({ projectID: "elsewhere" })],
    ["a top-level workspace", session({ workspaceID: "w" })],
    ["no directory", session({ location: {} })],
  ])("only settles the ticket for %s", async (_name, value) => {
    const h = harness({ get: async () => value });
    const r = recording();
    await registerSessionStatePlugin(h.context, h.read, r.observer);
    await fire(h);
    expect(r.names()).toEqual(["begin", "done"]);
    expect(r.calls.at(-1)).toEqual(["done", value]);
  });

  it("keeps today's block for a nested workspace id and leaves the refusal to the recorder", async () => {
    const value = session({ location: { directory: "/fixture", workspaceID: "w" } });
    const h = harness({ get: async () => value });
    const r = recording();
    await registerSessionStatePlugin(h.context, h.read, r.observer);
    expect(await fire(h)).toHaveLength(1);
    expect(r.names()).toEqual(["begin", "done", "added"]);
  });

  it("reports a duplicate marker as an omission", async () => {
    const h = harness();
    const r = recording();
    await registerSessionStatePlugin(h.context, h.read, r.observer);
    const system: unknown[] = [];
    await fire(h, system);
    await fire(h, system);
    expect(r.last()).toEqual(["omitted", "s1", "DUPLICATE_MARKER"]);
  });

  it.each([
    ["a verified root", session(), ["begin", "done", "omitted"]],
    ["a child", session({ parentID: "root" }), ["begin", "done"]],
  ])("reports disposal while reading %s", async (_name, value, expected) => {
    let release: (() => void) | undefined;
    const h = harness({ get: () => new Promise((resolve) => { release = (): void => resolve(value); }) });
    const r = recording();
    const plugin = await registerSessionStatePlugin(h.context, h.read, r.observer);
    const pending = fire(h);
    await plugin.dispose();
    release?.();
    expect(await pending).toEqual([]);
    expect(r.names()).toEqual(expected);
    if (expected.includes("omitted")) expect(r.last()).toEqual(["omitted", "s1", "DISPOSED"]);
  });

  it("settles a failed read without an omission", async () => {
    const h = harness({ get: async () => { throw new Error("boom"); } });
    const r = recording();
    await registerSessionStatePlugin(h.context, h.read, r.observer);
    expect(await fire(h)).toEqual([]);
    expect(r.names()).toEqual(["begin", "failed"]);
  });

  it("separates a failed build from a failed add", async () => {
    const build = harness({ read: () => { throw new Error("boom"); } });
    const first = recording();
    await registerSessionStatePlugin(build.context, build.read, first.observer);
    await fire(build);
    expect(first.last()).toEqual(["omitted", "s1", "BUILD_FAILED"]);
    const add = harness();
    const second = recording();
    await registerSessionStatePlugin(add.context, add.read, second.observer);
    await add.hooks[0]?.({ sessionID: "s1", system: Object.freeze([]) as unknown as unknown[] });
    expect(second.last()).toEqual(["omitted", "s1", "ADD_FAILED"]);
  });

  it.each([
    ["DISABLED", { options: {} }],
    ["CONFIG_INVALID", { options: { sessionState: { enabled: "yes" } } }],
    ["CONTEXT_UNAVAILABLE", { location: { directory: "/fixture", workspaceID: "w", project: { id: "project" } } }],
    ["HOOK_FAILED", { hookThrows: true }],
    ["REGISTERED", {}],
  ])("reports registration %s", async (expected, over) => {
    const h = harness(over);
    const r = recording();
    await registerSessionStatePlugin(h.context, h.read, r.observer);
    expect(r.calls).toEqual([["registration", expected]]);
  });

  it("leaves the block and the session reads unchanged when every observer method throws", async () => {
    let gets = 0;
    const get = async (): Promise<unknown> => { gets += 1; return session(); };
    const plain = harness({ get });
    await registerSessionStatePlugin(plain.context, plain.read);
    const expected = await fire(plain);
    gets = 0;
    const h = harness({ get });
    await registerSessionStatePlugin(h.context, h.read, throwingObserver);
    expect(await fire(h)).toEqual(expected);
    expect(gets).toBe(1);
    const failingTicket = harness();
    await registerSessionStatePlugin(failingTicket.context, failingTicket.read, {
      ...throwingObserver,
      beginSessionRead: () => ({
        done: () => { throw new Error("boom"); },
        failed: () => { throw new Error("boom"); },
      }),
    });
    expect(await fire(failingTicket)).toEqual(expected);
  });
});
