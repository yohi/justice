// Two-instance fake host for the diagnostic trace integration tests. Not a real OpenCode host.
import { createJusticeV2Plugin, type JusticeV2AdapterPort } from "../../src/opencode-v2-plugin";
import { SESSION_STATE_MARKER } from "../../src/core/session-state/format";

type Part = { type: string; text: string };
type ContextHook = (event: { sessionID: string; system: Part[]; tools?: unknown }) => Promise<void>;
type ToolHook = (input: unknown) => Promise<void> | void;
type Rpc = (input: unknown) => Promise<{ outcome: string; text: string }>;
type Listener = { types: readonly string[]; push(event: unknown): void };

export const MAIN = "/nonexistent-justice/main";
export const TREE = "/nonexistent-justice/tree";

const candidate = { provider: "fixture", model: "model", billingRef: "SECRET-budget" };
export const s4 = {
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

export type World = {
  readonly root: string;
  readonly sessions: Map<string, unknown>;
  readonly listeners: Set<Listener>;
  seq: number;
  /** Replaces the Host's session read when set. */
  read?: (sessionID: string) => Promise<unknown>;
  /** Replaces the Host's agent list when set. */
  agents?: () => Promise<void>;
  /** `session.moved` is never delivered. */
  silentMoves?: boolean;
};

let worlds = 0;
/** Session IDs are unique per world because the journal outlives a test. */
export function world(projectID = "project"): World {
  const root = `ses_root_${++worlds}`;
  return {
    root,
    sessions: new Map([[root, { id: root, projectID, location: { directory: MAIN } }]]),
    listeners: new Set(),
    seq: 0,
  };
}

/** Changes the Host's session location and publishes `session.moved` to every live instance. */
export async function move(w: World, directory: string, projectID = "project"): Promise<void> {
  w.sessions.set(w.root, { id: w.root, projectID, location: { directory } });
  const seq = ++w.seq;
  if (w.silentMoves === true) return;
  await publishMoved(w, {
    id: `evt_${seq}`,
    created: Date.now(),
    type: "session.moved",
    data: { sessionID: w.root, location: { directory }, projectID },
    durable: { aggregateID: w.root, seq, version: 1 },
  });
}

/** Delivers one raw event to every subscribed instance, whatever its envelope looks like. */
export async function publishMoved(w: World, event: unknown): Promise<void> {
  for (const listener of w.listeners)
    if (listener.types.includes("session.moved")) listener.push(event);
  await flush();
}

export const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

function subscribe(w: World, types: readonly string[], signal: AbortSignal): AsyncIterable<unknown> {
  const queue: unknown[] = [];
  let wake: (() => void) | undefined;
  const listener: Listener = {
    types,
    push: (event) => {
      queue.push(event);
      wake?.();
    },
  };
  w.listeners.add(listener);
  signal.addEventListener("abort", () => {
    w.listeners.delete(listener);
    wake?.();
  });
  return {
    async *[Symbol.asyncIterator]() {
      while (!signal.aborted) {
        if (queue.length === 0) await new Promise<void>((resolve) => (wake = resolve));
        else yield queue.shift();
      }
    },
  };
}

export type InstanceSetup = Readonly<{
  directory?: string;
  projectID?: string | undefined;
  workspaceID?: string;
  options?: Record<string, unknown>;
  /** Publishes `project.directory` / `canonical` and verifies the root (follow session move). */
  canonical?: string;
}>;

export async function instance(w: World, setup: InstanceSetup = {}) {
  const directory = setup.directory ?? MAIN;
  const projectID = "projectID" in setup ? setup.projectID : "project";
  const contextHooks: ContextHook[] = [];
  const toolHooks: [string, ToolHook][] = [];
  const rpcs = new Map<string, Rpc>();
  const tools: string[] = [];
  const handle = { dispose: async (): Promise<void> => undefined };
  const context = {
    location: {
      directory,
      project: {
        id: projectID,
        ...(setup.canonical === undefined ? {} : { directory, canonical: setup.canonical }),
      },
      ...(setup.workspaceID === undefined ? {} : { workspaceID: setup.workspaceID }),
    },
    options: { s4, sessionState: { enabled: true }, ...setup.options },
    tool: {
      hook: async (name: string, callback: ToolHook) => {
        toolHooks.push([name, callback]);
        return handle;
      },
      transform: async (cb: (e: { add(t: { name: string }): void }) => void) => {
        cb({ add: (t) => tools.push(t.name) });
        return handle;
      },
    },
    rpc: {
      register: async (d: { id: string }, h: { execute: Rpc }) => {
        rpcs.set(d.id, h.execute);
        return handle;
      },
    },
    session: {
      get: async ({ sessionID }: { sessionID: string }) =>
        w.read ? w.read(sessionID) : w.sessions.get(sessionID),
      hook: async (_name: string, cb: ContextHook) => {
        contextHooks.push(cb);
        return handle;
      },
    },
    event: {
      subscribe: ({ types, signal }: { types: readonly string[]; signal: AbortSignal }) =>
        subscribe(w, types, signal),
    },
    skill: { transform: async () => handle },
    agent: {
      list: async () => {
        await w.agents?.();
        return { location: { directory }, data: [{ id: "worker", mode: "subagent" }] };
      },
    },
    model: {
      list: async () => ({
        location: { directory },
        data: [{ id: "model", providerID: "fixture", enabled: true, variants: [] }],
      }),
    },
  };
  const cleanup = await createJusticeV2Plugin({
    createAdapter: () =>
      ({
        ensureInitialized: async () => undefined,
        getJustice: () => null,
        log: async () => undefined,
      }) as unknown as JusticeV2AdapterPort,
    createDailyRuntime: async () => ({ state: "OFF", reason: "NOT_OPTED_IN" }),
    s4ConfigReadPort: { read: async () => ({ kind: "absent" }) } as never,
    ...(setup.canonical === undefined
      ? {}
      : { verifyProjectRoot: async () => ({ ok: true as const, root: directory, kind: "MAIN" as const }) }),
  }).setup(context as never);

  const send = async (command: string, sessionID = w.root): Promise<string> => {
    const id = command.startsWith("justice-s4") ? "justice-s4-advisory" : "justice-daily-advisory";
    return (await rpcs.get(id)?.({ command, sessionID, directory }))?.text ?? "";
  };
  return {
    contextHooks,
    toolHooks,
    rpcs,
    tools,
    send,
    status: (sessionID?: string) => send("justice-status", sessionID),
    /** Runs the context hooks and returns every system part they added. */
    system: async (sessionID = w.root): Promise<string[]> => {
      const system: Part[] = [];
      for (const hook of contextHooks) await hook({ sessionID, system, tools: { subagent: {} } });
      return system.map((part) => part.text);
    },
    /** Runs a `subagent` call through the `execute.before` hooks and returns its (mutated) input. */
    subagent: async (sessionID = w.root): Promise<Record<string, unknown>> => {
      const input: Record<string, unknown> = { agent: "worker", description: "[justice:default] review it" };
      for (const [name, hook] of toolHooks)
        if (name === "execute.before") await hook({ sessionID, tool: "subagent", id: "call_1", input });
      return input;
    },
    /** Runs the context hooks and returns the Session State block, if one was added. */
    request: async (sessionID = w.root): Promise<string | undefined> => {
      const system: Part[] = [];
      for (const hook of contextHooks) await hook({ sessionID, system, tools: { subagent: {} } });
      return system.find((part) => part.text.startsWith(SESSION_STATE_MARKER))?.text;
    },
    toolAfter: async (input: unknown): Promise<void> => {
      for (const [name, hook] of toolHooks) if (name === "execute.after") await hook(input);
    },
    cleanup: async (): Promise<void> => {
      if (typeof cleanup === "function") await cleanup();
    },
  };
}

export const traceLines = (text: string): string[] =>
  text.split("\n").filter((line) => line.startsWith("trace"));
/** `<location label> <event>` of each event line, without time and instance token. */
export const events = (text: string): string[] =>
  traceLines(text)
    .filter((line) => /^trace\.\d+: /u.test(line))
    .map((line) => line.split(" ").slice(3).join(" "));
export const instanceLines = (text: string): string[] =>
  traceLines(text).filter((line) => line.startsWith("trace.instance: "));
export const withoutTrace = (text: string): string =>
  text
    .split("\n")
    .filter((line) => !line.startsWith("trace"))
    .join("\n")
    .replace(/[0-9a-f]{16}/gu, "<token>");
