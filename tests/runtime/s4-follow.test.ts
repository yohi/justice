import { describe, expect, it } from "vitest";
import type { S4MultiInput } from "../../src/core/s4-guidance";
import { formatSessionState } from "../../src/core/session-state/format";
import { createS4Advisory } from "../../src/runtime/s4-advisory";
import { createS4SubagentRoutingSessions } from "../../src/runtime/s4-subagent-routing-session";
import {
  createS4CommandController,
  createS4FixedResponder,
  type ActivationResult,
  type S4CommandName,
} from "../../src/runtime/s4-rpc";
import type { FollowOwner, FollowRun } from "../../src/runtime/follow-session-move";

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
const S = "parent";
const session = { id: S, projectID: "project", location: { directory: DIRECTORY } };
type Deferred<T> = { promise: Promise<T>; resolve(v: T): void; reject(e: unknown): void };
const deferred = <T>(): Deferred<T> => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const flush = (): Promise<void> => new Promise((r) => setImmediate(r));

function harness(
  o: {
    capacity?: number;
    hook?: () => boolean;
    onReflect?: () => void;
    revision?: () => Promise<{ state: "ABSENT" }>;
  } = {},
) {
  const real = createS4Advisory();
  const routing = createS4SubagentRoutingSessions(o.capacity);
  const calls: unknown[][] = [];
  const events: unknown[] = [];
  const touched: string[] = [];
  const loads: (() => Promise<unknown>)[] = [];
  const reads: (() => Promise<unknown>)[] = [];
  let sessionReads = 0;
  const service = Object.freeze({
    ...real,
    onMulti: (...args: Parameters<typeof real.onMulti>) => {
      touched.push("onMulti");
      return real.onMulti(...args);
    },
    off: (id: string) => {
      touched.push("off");
      real.off(id);
    },
  });
  const owner: FollowOwner = {
    on: (id, feature, value) => {
      calls.push(["on", id, feature, value]);
      return { established: () => void calls.push(["established", id, feature]) };
    },
    off: (id, feature, value) => void calls.push(["off", id, feature, value]),
    reflect: (id) => {
      calls.push(["reflect", id]);
      o.onReflect?.();
    },
  };
  const controller = createS4CommandController({
    service,
    directory: DIRECTORY,
    projectID: "project",
    version: "0.0.0",
    getSession: async () => {
      sessionReads += 1;
      return (reads.shift() ?? (async () => session))();
    },
    routingSessions: routing,
    ...(o.hook === undefined ? {} : { routingAvailable: o.hook }),
    loadInput: async () => (await (loads.shift() ?? (async () => ({ ok: true, value: input })))()) as ActivationResult,
    onTransition: (_id, event) => void events.push(event),
    followOwner: owner,
    ...(o.revision === undefined ? {} : { currentConfigRevision: o.revision }),
  });
  const send = (command: S4CommandName, directory = DIRECTORY) =>
    controller.handle({ command, sessionID: S, directory });
  const follow = controller.follow;
  return {
    controller,
    follow,
    real,
    routing,
    calls,
    events,
    touched,
    loads,
    reads,
    sessionReads: () => sessionReads,
    send,
    state: () => real.statusSnapshot(S, DIRECTORY).state,
    status: async () => (await send("justice-s4-status")).text,
    routingStatus: async () => (await send("justice-s4-routing-status")).text,
    reset: () => {
      events.length = 0;
      touched.length = 0;
    },
  };
}
type H = ReturnType<typeof harness>;

const run = (o: Partial<{ confirm: FollowRun["confirm"]; holds: () => boolean }> = {}): FollowRun => ({
  signal: new AbortController().signal,
  confirm: o.confirm ?? (async () => true),
  holds: o.holds ?? (() => true),
});
const owns = (calls: unknown[][]) => calls.filter((c) => c[0] !== "reflect");
const ON_FAILED = { kind: "S4", code: "ON_FAILED", reason: "ACTIVATION_FAILED" };

describe("S4 owner notifications", () => {
  it.each([
    ["justice-s4-on", "s4"],
    ["justice-s4-routing-on", "routing"],
  ] as const)("reports and establishes %s with one Session value", async (command, feature) => {
    const h = harness();
    await h.send(command);
    expect(owns(h.calls)).toEqual([["on", S, feature, session], ["established", S, feature]]);
    // ON reads once plus, for S4, the existing recheck.
    expect(h.sessionReads()).toBe(command === "justice-s4-on" ? 2 : 1);
  });

  it("does not establish an ON whose load fails", async () => {
    const h = harness();
    h.loads.push(async () => ({ ok: false, reason: "CONFIG_INVALID" }));
    await h.send("justice-s4-on");
    expect(owns(h.calls)).toEqual([["on", S, "s4", session]]);
  });

  it.each([
    ["justice-s4-off", "s4"],
    ["justice-s4-routing-off", "routing"],
  ] as const)("reports %s, also when the Session read fails or mismatches", async (command, feature) => {
    const h = harness();
    await h.send(command);
    const elsewhere = { ...session, location: { directory: "/elsewhere" } };
    h.reads.push(async () => elsewhere, async () => Promise.reject(new Error("x")));
    await h.send(command);
    await h.send(command);
    expect(owns(h.calls)).toEqual([
      ["off", S, feature, session],
      ["off", S, feature, elsewhere],
      ["off", S, feature, undefined],
    ]);
  });

  it.each([
    ["justice-s4-off", "justice-s4-on"],
    ["justice-s4-routing-off", "justice-s4-routing-on"],
  ] as const)("reports nothing for a superseded %s or a wrong directory", async (off, on) => {
    const h = harness();
    const gate = deferred<unknown>();
    h.reads.push(() => gate.promise);
    const older = h.send(off);
    await flush();
    await h.send(on);
    gate.reject(new Error("x"));
    await older;
    await h.send(off, "/elsewhere");
    expect(h.calls.filter((c) => c[0] === "off")).toEqual([]);
  });

  it.each(["justice-s4-status", "justice-s4-routing-status"] as const)("reflects before %s", async (command) => {
    const h = harness();
    await h.send(command);
    expect(h.calls).toEqual([["reflect", S]]);
  });

  it("revokes from the fixed responder on OFF only", async () => {
    const calls: unknown[][] = [];
    const owner: FollowOwner = {
      on: () => ({ established: () => {} }),
      off: (...args) => void calls.push(args),
      reflect: () => {},
    };
    const respond = createS4FixedResponder("CONFIG_INVALID", { directory: DIRECTORY, owner });
    for (const command of ["justice-s4-on", "justice-s4-off", "justice-s4-routing-off"])
      await respond({ command, sessionID: S, directory: DIRECTORY });
    await respond({ command: "justice-s4-off", sessionID: S, directory: "/elsewhere" });
    expect(calls).toEqual([[S, "s4", undefined], [S, "routing", undefined]]);
  });
});

describe("S4 OFF given elsewhere while STATUS reads the revision", () => {
  it("reports the withdrawn activation as OFF", async () => {
    let offElsewhere = false;
    const gate = deferred<{ state: "ABSENT" }>();
    const h: H = harness({
      revision: () => gate.promise,
      onReflect: () => {
        if (offElsewhere) h.follow.s4.retire(S);
      },
    });
    const source = { profileLayer: "global", aliases: new Map(), agents: new Map(), categories: new Map(), requests: new Map() };
    const configMeta = { profile: "standard", revision: "a".repeat(64), source };
    h.loads.push(async () => ({ ok: true, value: { ...input, configMeta } }));
    await h.send("justice-s4-on");
    const status = h.status();
    await flush();
    offElsewhere = true;
    gate.resolve({ state: "ABSENT" });
    const text = await status;
    expect(text).toContain("state=OFF");
    expect(text).toContain("record=OFF_BY_OWNER_ELSEWHERE");
  });
});

describe("S4 automatic activation", () => {
  it("builds a new snapshot and marks the session handled", async () => {
    const h = harness();
    expect(h.follow.s4.handled(S)).toBe(false);
    expect(await h.follow.s4.activate(S, run())).toBe("SETTLED");
    expect(h.follow.s4.handled(S)).toBe(true);
    expect(await h.status()).toContain("record=ON");
    expect(h.events).toEqual([{ kind: "S4", code: "ON" }]);
    expect(owns(h.calls)).toEqual([]);
  });

  it("uses the existing failure handling for a failure while valid", async () => {
    const h = harness();
    h.loads.push(async () => ({ ok: false, reason: "CONFIG_INVALID" }));
    expect(await h.follow.s4.activate(S, run())).toBe("SETTLED");
    expect(await h.status()).toContain("record=ON_FAILED_IN_THIS_INSTANCE");
    expect(h.follow.s4.handled(S)).toBe(true);
  });

  const late: readonly [string, (g: Deferred<unknown>) => void][] = [
    ["success", (g) => g.resolve({ ok: true, value: input })],
    ["ok false", (g) => g.resolve({ ok: false, reason: "CONFIG_INVALID" })],
    ["a malformed value", (g) => g.resolve(null)],
    ["a rejection", (g) => g.reject(new Error("x"))],
  ];

  it.each(late)("changes nothing when holds became false before %s", async (_name, end) => {
    const h = harness();
    const gate = deferred<unknown>();
    h.loads.push(() => gate.promise);
    let holding = true;
    const activation = h.follow.s4.activate(S, run({ holds: () => holding }));
    await flush();
    h.reset();
    holding = false;
    end(gate);
    expect(await activation).toBe("DISCARDED");
    expect(h.touched).toEqual([]);
    expect(h.events).toEqual([]);
    expect(await h.status()).toContain("record=ON_PENDING");
  });

  it("changes nothing when confirm is false, and abandon then tidies once", async () => {
    const h = harness();
    expect(await h.follow.s4.activate(S, run({ confirm: async () => false }))).toBe("DISCARDED");
    expect(h.state()).toBe("OFF");
    h.reset();
    h.follow.s4.abandon(S);
    h.follow.s4.abandon(S);
    expect(h.events).toEqual([ON_FAILED]);
    expect(await h.status()).toContain("record=ON_FAILED_IN_THIS_INSTANCE");
  });

  it.each(late)("abandon during the load applies at once; a late %s changes nothing", async (_name, end) => {
    const h = harness();
    const gate = deferred<unknown>();
    h.loads.push(() => gate.promise);
    const activation = h.follow.s4.activate(S, run());
    await flush();
    h.reset();
    h.follow.s4.abandon(S);
    h.follow.s4.abandon(S);
    expect(h.events).toEqual([ON_FAILED]);
    const before = await h.status();
    h.reset();
    end(gate);
    expect(await activation).toBe("DISCARDED");
    expect(h.touched).toEqual([]);
    expect(h.events).toEqual([]);
    expect(await h.status()).toBe(before);
  });

  describe.each(["justice-s4-on", "justice-s4-off"] as const)("after an owner %s", (command) => {
    it.each(late)("keeps the owner result against a late %s and abandon", async (_name, end) => {
      const h = harness();
      const gate = deferred<unknown>();
      h.loads.push(() => gate.promise);
      const activation = h.follow.s4.activate(S, run());
      await flush();
      await h.send(command);
      const before = await h.status();
      h.reset();
      h.follow.s4.abandon(S);
      end(gate);
      expect(await activation).toBe("DISCARDED");
      expect(h.events).toEqual([]);
      expect(await h.status()).toBe(before);
    });
  });

  it("abandon after the commit keeps it ON", async () => {
    const h = harness();
    await h.follow.s4.activate(S, run());
    h.follow.s4.abandon(S);
    expect(h.state()).toBe("ON");
  });

  it.each(["justice-s4-off", "justice-s4-on"] as const)("lets a pending %s decide after activate, abandon and retire", async (command) => {
    const h = harness();
    const gate = deferred<unknown>();
    h.reads.push(() => gate.promise);
    const owner = h.send(command);
    await flush();
    await h.follow.s4.activate(S, run());
    h.follow.s4.retire(S);
    h.follow.s4.abandon(S);
    gate.resolve(session);
    expect((await owner).outcome).toBe("OK");
    expect(h.state()).toBe(command === "justice-s4-on" ? "ON" : "OFF");
  });

  it.each([
    ["justice-s4-on", "justice-s4-off", "s4"],
    ["justice-s4-routing-on", "justice-s4-routing-off", "routing"],
  ] as const)("keeps %s/%s order after repeated voiding", async (on, off, feature) => {
    const h = harness();
    const gates = [deferred<unknown>(), deferred<unknown>()];
    h.reads.push(() => gates[0]!.promise, () => gates[1]!.promise);
    const older = h.send(on);
    const newer = h.send(off);
    await flush();
    for (let i = 0; i < 3; i++) {
      await h.send(on);
      h.follow[feature].retire(S);
    }
    h.follow[feature].abandon(S);
    h.follow[feature].abandon(S);
    gates[1]!.resolve(session);
    await newer;
    gates[0]!.resolve(session);
    expect((await older).text).toContain("SUPERSEDED");
    expect((await h.send(on)).outcome).toBe("OK");
    expect((await h.send(off)).outcome).toBe("OK");
  });

  it("retire and abandon of S4 leave a pending Routing operation alone, and the reverse", async () => {
    const h = harness();
    const routingGate = deferred<unknown>();
    h.reads.push(() => routingGate.promise);
    const routingOn = h.send("justice-s4-routing-on");
    await flush();
    await h.follow.s4.activate(S, run());
    h.follow.s4.retire(S);
    h.follow.s4.abandon(S);
    routingGate.resolve(session);
    expect((await routingOn).text).toContain("state=ON");

    const gate = deferred<unknown>();
    h.loads.push(() => gate.promise);
    const s4On = h.send("justice-s4-on");
    await flush();
    h.follow.routing.retire(S);
    h.follow.routing.abandon(S);
    gate.resolve({ ok: true, value: input });
    expect((await s4On).outcome).toBe("OK");
    expect(h.state()).toBe("ON");
  });

  it.each(["justice-s4-off", "justice-s4-on"] as const)("keeps an owner %s given during the load", async (command) => {
    const h = harness();
    const gate = deferred<unknown>();
    h.loads.push(() => gate.promise);
    const activation = h.follow.s4.activate(S, run());
    await flush();
    await h.send(command);
    gate.resolve({ ok: true, value: input });
    expect(await activation).toBe("DISCARDED");
    expect(h.state()).toBe(command === "justice-s4-on" ? "ON" : "OFF");
  });

  it("does nothing after dispose", async () => {
    const h = harness();
    const gate = deferred<unknown>();
    h.loads.push(() => gate.promise);
    const activation = h.follow.s4.activate(S, run());
    await flush();
    h.controller.dispose();
    h.reset();
    gate.resolve({ ok: true, value: input });
    expect(await activation).toBe("DISCARDED");
    h.follow.s4.abandon(S);
    expect(h.touched).toEqual([]);
    expect(h.events).toEqual([]);
  });
});

describe("retire", () => {
  async function on(): Promise<H> {
    const h = harness();
    await h.send("justice-s4-on");
    await h.send("justice-s4-routing-on");
    h.reset();
    return h;
  }

  it("turns S4 off everywhere it is read, once, and leaves Routing", async () => {
    const h = await on();
    const lease = await h.controller.openRoutingLease(S);
    expect(typeof lease).toBe("object");
    h.follow.s4.retire(S);
    h.follow.s4.retire(S);
    expect(h.events).toEqual([{ kind: "S4", code: "OFF_BY_OWNER_ELSEWHERE" }]);
    expect(await h.status()).toContain("record=OFF_BY_OWNER_ELSEWHERE");
    expect(h.controller.sessionState(S)).toMatchObject({
      advisory: { state: "OFF", reason: "OFF_BY_OWNER_ELSEWHERE" },
      routing: { state: "ON" },
    });
    let supplied = false;
    await h.controller.supplyContextGuidance(S, () => (supplied = true));
    expect(supplied).toBe(false);
    expect(await h.controller.openRoutingLease(S)).toBe("SNAPSHOT_UNAVAILABLE");
    if (typeof lease !== "string") expect(await lease.commit(async () => 1, () => {})).toBe(false);
  });

  it("turns Routing off and leaves S4", async () => {
    const h = await on();
    h.follow.routing.retire(S);
    h.follow.routing.retire(S);
    expect(h.events).toEqual([{ kind: "ROUTING", code: "OFF_BY_OWNER_ELSEWHERE" }]);
    expect(await h.routingStatus()).toContain("record=OFF_BY_OWNER_ELSEWHERE");
    expect(await h.controller.openRoutingLease(S)).toBe("OPT_IN_OFF");
    expect(h.state()).toBe("ON");
  });

  it("voids an S4 ON still in progress", async () => {
    const h = harness();
    const gate = deferred<unknown>();
    h.loads.push(() => gate.promise);
    const owner = h.send("justice-s4-on");
    await flush();
    h.follow.s4.retire(S);
    gate.resolve({ ok: true, value: input });
    expect((await owner).text).toContain("SUPERSEDED");
    expect(h.state()).toBe("OFF");
  });

  it("does nothing when off and idle", async () => {
    const h = harness();
    h.follow.s4.retire(S);
    h.follow.routing.retire(S);
    await h.send("justice-s4-off");
    h.reset();
    h.follow.s4.retire(S);
    expect(h.events).toEqual([]);
    expect(await h.status()).toContain("record=OFF_EXPLICIT_IN_THIS_INSTANCE");
  });
});

describe("Routing automatic activation", () => {
  it("sets the opt-in with S4 OFF; the lease stays unavailable", async () => {
    const h = harness();
    expect(await h.follow.routing.activate(S, run())).toBe("SETTLED");
    expect(h.routing.isOn(S)).toBe(true);
    expect(h.follow.routing.handled(S)).toBe(true);
    expect(await h.controller.openRoutingLease(S)).toBe("SNAPSHOT_UNAVAILABLE");
    expect(h.events).toEqual([{ kind: "ROUTING", code: "ON" }]);
  });

  it.each([
    ["at capacity", { capacity: 1 }],
    ["without a Hook", { hook: () => false }],
  ])("stays OFF %s", async (_name, options) => {
    const h = harness(options);
    h.routing.turnOn("other");
    await h.follow.routing.activate(S, run());
    expect(h.routing.isOn(S)).toBe(false);
  });

  it("records nothing when holds is false", async () => {
    const h = harness();
    expect(await h.follow.routing.activate(S, run({ holds: () => false }))).toBe("DISCARDED");
    expect(h.routing.isOn(S)).toBe(false);
    expect(h.events).toEqual([]);
  });
});

describe("OFF_BY_OWNER_ELSEWHERE in the Session State block", () => {
  it("offers no command to turn it on again", () => {
    const off = { state: "OFF", reason: "OFF_BY_OWNER_ELSEWHERE" } as const;
    const text = formatSessionState({ daily: off, s4: off, routing: off });
    expect(text).toContain("OFF (OFF_BY_OWNER_ELSEWHERE)");
    expect(text).not.toContain("/justice-");
  });
});

describe("S4 confirm validity", () => {
  it.each(["justice-s4-off", "justice-s4-on"] as const)("tells confirm that %s voided the automatic run", async (command) => {
    const h = harness();
    const gate = deferred<boolean>();
    let current: (() => boolean) | undefined;
    const activation = h.follow.s4.activate(
      S,
      run({
        confirm: (valid) => {
          current = valid;
          return gate.promise;
        },
      }),
    );
    await flush();
    expect(current?.()).toBe(true);
    await h.send(command);
    expect(current?.()).toBe(false);
    gate.resolve(true);
    expect(await activation).toBe("DISCARDED");
  });
});
