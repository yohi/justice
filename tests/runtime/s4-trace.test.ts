import { describe, expect, it } from "vitest";
import type { S4MultiInput } from "../../src/core/s4-guidance";
import type { TraceEvent } from "../../src/core/diagnostic-trace/events";
import { createS4Advisory, type S4AdvisoryService } from "../../src/runtime/s4-advisory";
import type { SessionReadTicket } from "../../src/runtime/diagnostic-journal";
import { registerS4Plugin, type S4PluginOptions } from "../../src/runtime/s4-plugin";
import { createS4SubagentRoutingSessions } from "../../src/runtime/s4-subagent-routing-session";
import {
  createS4CommandController,
  type ActivationResult,
  type S4CommandDeps,
  type S4CommandName,
  type S4RpcResponse,
} from "../../src/runtime/s4-rpc";

const a = { provider: "fixture", model: "model-a", billingRef: "secret-budget" };
const input: S4MultiInput = {
  base: {
    registry: {
      categories: [{ id: "impl", profile: "pa", enabled: true }],
      profiles: [{ id: "pa", enabled: true, candidates: [a] }],
      bindings: [],
      workers: [{ category: "impl", nativeAgent: "coder" }],
    },
    nativeAgents: new Set(["coder"]),
    agents: [{ agent: "coder", profile: "pa", categories: ["impl"], allowed: [a] }],
    ownerAllowed: [a],
    allowedAgentCategoryBindings: [],
    allowedCategoryWorkerBindings: [{ categoryId: "impl", workerAgentId: "coder", profileId: "pa" }],
    catalog: [a],
    availability: [{ candidate: a, state: "AVAILABLE" }],
  },
  requests: [{ id: "impl", category: "impl" }],
  nativeModels: new Map([["coder", { provider: "fixture", model: "model-a" }]]),
};

const DIRECTORY = "/fixture";
const session = (id: string): unknown => ({ id, projectID: "project", location: { directory: DIRECTORY } });
type Notified = readonly [string, Extract<TraceEvent, { kind: "S4" | "ROUTING" }>];

function harness(
  options: {
    onTransition?: S4CommandDeps["onTransition"];
    load?: (call: number) => Promise<ActivationResult>;
    getSession?: (id: string, call: number) => Promise<unknown>;
    maxRoutingSessions?: number;
    service?: (real: S4AdvisoryService) => Partial<S4AdvisoryService>;
  } = {},
) {
  const events: Notified[] = [];
  const real = createS4Advisory();
  const routing = createS4SubagentRoutingSessions(options.maxRoutingSessions);
  let loads = 0;
  let reads = 0;
  const controller = createS4CommandController({
    service: { ...real, ...options.service?.(real) },
    directory: DIRECTORY,
    projectID: "project",
    version: "6.1.0",
    getSession: (id) =>
      options.getSession ? options.getSession(id, ++reads) : Promise.resolve(session(id)),
    routingSessions: routing,
    loadInput: () => options.load?.(++loads) ?? Promise.resolve({ ok: true, value: input }),
    onTransition: options.onTransition ?? ((id, event) => void events.push([id, event])),
  });
  const send = (command: S4CommandName): Promise<S4RpcResponse> =>
    controller.handle({ command, sessionID: "parent", directory: DIRECTORY });
  const state = (): string => real.statusSnapshot("parent", DIRECTORY).state;
  return { events, routing, controller, send, state };
}

const seen = (events: readonly Notified[]): unknown[] => events.map(([, event]) => event);
const gate = <T>() => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
};
const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe("S4 and Routing transition notifications", () => {
  it("reports ON and OFF of each feature with the parent session", async () => {
    const h = harness();
    await h.send("justice-s4-on");
    await h.send("justice-s4-routing-on");
    await h.send("justice-s4-off");
    await h.send("justice-s4-routing-off");
    expect(h.events).toEqual([
      ["parent", { kind: "S4", code: "ON" }],
      ["parent", { kind: "ROUTING", code: "ON" }],
      ["parent", { kind: "S4", code: "OFF_EXPLICIT" }],
      ["parent", { kind: "ROUTING", code: "OFF_EXPLICIT" }],
    ]);
  });

  it("reports ON_FAILED with the fixed reason once the state is OFF", async () => {
    const h = harness({ load: async () => ({ ok: false, reason: "CONFIG_INVALID" }) });
    await h.send("justice-s4-on");
    expect(seen(h.events)).toEqual([{ kind: "S4", code: "ON_FAILED", reason: "CONFIG_INVALID" }]);
    expect(h.state()).toBe("OFF");
  });

  it("reports a thrown configuration read as NATIVE_READ_FAILED", async () => {
    const h = harness({ load: () => Promise.reject(new Error("boom")) });
    await h.send("justice-s4-on");
    expect(seen(h.events)).toEqual([{ kind: "S4", code: "ON_FAILED", reason: "NATIVE_READ_FAILED" }]);
  });

  it("reports an unexpected ON failure as CONTEXT_UNAVAILABLE", async () => {
    const h = harness({
      service: () => ({
        onMulti: () => {
          throw new Error("boom");
        },
      }),
    });
    await h.send("justice-s4-on");
    expect(seen(h.events)).toEqual([{ kind: "S4", code: "ON_FAILED", reason: "CONTEXT_UNAVAILABLE" }]);
  });

  it("reports a refused Routing ON as ON_FAILED SESSION_CAPACITY", async () => {
    const h = harness({ maxRoutingSessions: 1 });
    h.routing.turnOn("other");
    await h.send("justice-s4-routing-on");
    expect(seen(h.events)).toEqual([{ kind: "ROUTING", code: "ON_FAILED", reason: "SESSION_CAPACITY" }]);
  });

  it("reports only the newer request when a pending ON is superseded", async () => {
    const pending = gate<ActivationResult>();
    const h = harness({ load: () => pending.promise });
    const older = h.send("justice-s4-on");
    await flush();
    await h.send("justice-s4-off");
    pending.resolve({ ok: false, reason: "ACTIVATION_FAILED" });
    expect((await older).text).toContain("SUPERSEDED");
    expect(seen(h.events)).toEqual([{ kind: "S4", code: "OFF_EXPLICIT" }]);
  });

  it("reports nothing for STATUS, rejected requests and dispose", async () => {
    const h = harness({ getSession: async () => ({ id: "parent", projectID: "other" }) });
    await h.send("justice-s4-status");
    await h.send("justice-s4-on");
    await h.send("justice-s4-routing-on");
    h.controller.dispose();
    await h.send("justice-s4-on");
    expect(h.events).toEqual([]);
  });

  it("keeps state and responses unchanged when the observer throws", async () => {
    const h = harness({
      onTransition: () => {
        throw new Error("boom");
      },
    });
    const on = await h.send("justice-s4-on");
    expect(on.outcome).toBe("OK");
    expect(h.state()).toBe("ON");
    expect((await h.send("justice-s4-routing-on")).outcome).toBe("OK");
    expect((await h.send("justice-s4-off")).outcome).toBe("OK");
    expect(h.state()).toBe("OFF");
  });
});

describe("S4 plugin session-read tickets", () => {
  async function plugin(options: S4PluginOptions, get: () => Promise<unknown>) {
    let execute: ((raw: unknown) => Promise<S4RpcResponse>) | undefined;
    const registration = { dispose: async () => undefined };
    const context = {
      location: { directory: DIRECTORY, project: { id: "project" } },
      options: {},
      rpc: {
        register: async (definition: { id: string }, handlers: Record<string, unknown>) => {
          if (definition.id === "justice-s4-advisory") execute = handlers.execute as typeof execute;
          return registration;
        },
      },
      session: { get, hook: async () => registration },
      tool: { hook: async () => registration },
      agent: { list: async () => ({ location: { directory: DIRECTORY }, data: [] }) },
      model: { list: async () => ({ location: { directory: DIRECTORY }, data: [] }) },
    };
    const registered = await registerS4Plugin(context as never, options);
    expect(registered).toBeDefined();
    return (command: S4CommandName) => execute!({ command, sessionID: "parent", directory: DIRECTORY });
  }

  function tickets() {
    const log: unknown[] = [];
    const begin = (id: string): SessionReadTicket => {
      log.push(["begin", id]);
      return {
        done: (value: unknown) => void log.push(["done", value]),
        failed: () => void log.push(["failed"]),
      };
    };
    return { log, begin };
  }

  it("hands each command's session read to a ticket", async () => {
    const t = tickets();
    const send = await plugin({ beginSessionRead: t.begin }, async () => session("parent"));
    await send("justice-s4-status");
    expect(t.log).toEqual([["begin", "parent"], ["done", session("parent")]]);
  });

  it("fails the ticket and keeps the existing answer when the read fails", async () => {
    const t = tickets();
    const failing = () => Promise.reject(new Error("boom"));
    const traced = await plugin({ beginSessionRead: t.begin }, failing);
    const plain = await plugin({}, failing);
    expect(await traced("justice-s4-status")).toEqual(await plain("justice-s4-status"));
    expect(t.log).toEqual([["begin", "parent"], ["failed"]]);
  });

  it("ignores a throwing ticket source", async () => {
    const send = await plugin(
      {
        beginSessionRead: () => {
          throw new Error("boom");
        },
      },
      async () => session("parent"),
    );
    expect((await send("justice-s4-status")).outcome).toBe("OK");
  });

  it("forwards command transitions to the observer", async () => {
    const events: Notified[] = [];
    const send = await plugin(
      { onTransition: (id, event) => void events.push([id, event]) },
      async () => session("parent"),
    );
    await send("justice-s4-routing-on");
    expect(events).toEqual([["parent", { kind: "ROUTING", code: "ON" }]]);
  });
});
