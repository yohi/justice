import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FOLLOW_LEDGER_SYMBOL, type FollowFeature } from "../../src/runtime/follow-ledger";
import {
  createFollowSessionMove,
  FOLLOW_LIMIT_MS,
  isAttributed,
  type FollowDeps,
  type FollowOutcome,
  type FollowRun,
  type FollowSessionMove,
  type FollowTarget,
  type FollowTargets,
  type FollowTraceEvent,
} from "../../src/runtime/follow-session-move";

const MAIN = "/r/main";
const TREE = "/r/tree";
const S = "ses_1";

const sessionAt = (directory: string, id = S): unknown => ({ id, projectID: "p", location: { directory } });
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

function fakeTargets(behaviour: Partial<Record<FollowFeature, (run: FollowRun) => Promise<FollowOutcome>>> = {}) {
  const handled = new Set<FollowFeature>();
  const activated: FollowFeature[] = [];
  const abandoned: FollowFeature[] = [];
  const retired: FollowFeature[] = [];
  const runs = new Map<FollowFeature, FollowRun>();
  const target = (feature: FollowFeature): FollowTarget => ({
    handled: () => handled.has(feature),
    activate: (_id, run) => {
      handled.add(feature);
      activated.push(feature);
      runs.set(feature, run);
      return behaviour[feature]?.(run) ?? Promise.resolve("SETTLED" as const);
    },
    abandon: () => void abandoned.push(feature),
    retire: () => void retired.push(feature),
  });
  const targets: FollowTargets = { daily: target("daily"), s4: target("s4"), routing: target("routing") };
  return { targets, handled, activated, abandoned, retired, runs };
}

type Options = Readonly<{
  directory?: string;
  option?: unknown;
  ledgerHost?: object;
  where?: { dir: string };
  get?: (id: string) => Promise<unknown>;
  canonical?: string;
  workspaceID?: string;
  project?: unknown;
  hookRejects?: boolean;
  deps?: Partial<FollowDeps>;
  behaviour?: Parameters<typeof fakeTargets>[0];
}>;

async function instance(o: Options = {}) {
  const directory = o.directory ?? MAIN;
  const where = o.where ?? { dir: directory };
  const hooks: ((event: { sessionID: string }) => Promise<void>)[] = [];
  const reads: string[] = [];
  const events: FollowTraceEvent[] = [];
  const settledReads: string[] = [];
  let disposedHooks = 0;
  const context = {
    options: o.option === undefined && "option" in o ? {} : { followSessionMove: o.option ?? { enabled: true } },
    location: {
      directory,
      ...(o.workspaceID === undefined ? {} : { workspaceID: o.workspaceID }),
      project: o.project ?? { id: "p", directory, canonical: o.canonical ?? MAIN },
    },
    session: {
      get: async ({ sessionID }: { sessionID: string }) => {
        reads.push(sessionID);
        return o.get ? o.get(sessionID) : sessionAt(where.dir, sessionID);
      },
      hook: async (_name: "context", cb: (event: { sessionID: string }) => Promise<void>) => {
        if (o.hookRejects) throw new Error("nope");
        hooks.push(cb);
        return { dispose: () => void (disposedHooks += 1) };
      },
    },
  };
  const move: FollowSessionMove = await createFollowSessionMove(context, {
    verifyRoot: async () => ({ ok: true, root: directory, kind: "MAIN" }),
    ledgerHost: o.ledgerHost ?? {},
    monotonic: () => Date.now(),
    observer: {
      beginSessionRead: () => ({
        done: () => void settledReads.push("done"),
        failed: () => void settledReads.push("failed"),
      }),
      record: (_id, event) => void events.push(event),
    },
    ...o.deps,
  });
  const fake = fakeTargets(o.behaviour);
  await move.register(() => fake.targets);
  return {
    move,
    ...fake,
    hooks,
    reads,
    events,
    settledReads,
    disposedHooks: () => disposedHooks,
    request: async (id = S): Promise<void> => {
      for (const hook of hooks) await hook({ sessionID: id });
    },
  };
}

/** Instance A in MAIN with the given owner ONs, and instance B in TREE where the session now is. */
async function moved(features: readonly FollowFeature[] = ["daily", "s4", "routing"], b: Options = {}) {
  const ledgerHost = {};
  const a = await instance({ ledgerHost });
  for (const f of features) a.move.owner.on(S, f, sessionAt(MAIN)).established();
  const where = { dir: TREE };
  const dest = await instance({ ledgerHost, directory: TREE, where, ...b });
  return { a, b: dest, ledgerHost, where };
}

const settled = async (promise: Promise<unknown>): Promise<boolean> => {
  let done = false;
  void promise.then(() => (done = true));
  for (let i = 0; i < 20; i++) await Promise.resolve();
  return done;
};
const hang = (): Promise<never> => new Promise<never>(() => {});
const arrived = (e: Partial<Record<FollowFeature, string>> = {}) => ({
  kind: "FOLLOW",
  code: "ARRIVED",
  daily: "REACTIVATE",
  s4: "REACTIVATE",
  routing: "REACTIVATE",
  ...e,
});

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("setup", () => {
  it.each([[undefined], [{ enabled: false }]])("stays absent for option %j", async (option) => {
    const ledgerHost = {};
    const h = await instance({ option, ledgerHost });
    expect(h.move.statusLine()).toBeUndefined();
    expect(h.hooks).toHaveLength(0);
    h.move.owner.on(S, "daily", sessionAt(MAIN)).established();
    h.move.owner.off(S, "daily", sessionAt(MAIN));
    h.move.owner.reflect(S);
    expect(Object.getOwnPropertySymbols(ledgerHost)).toEqual([]);
  });

  it("says it is enabled", async () => {
    const h = await instance();
    expect(h.move.statusLine()).toBe("followSessionMove=ENABLED (owner opt-in; not the current state of any feature)");
    expect(h.hooks).toHaveLength(1);
  });

  it.each([
    ["CONFIG_INVALID", { option: { enabled: "yes" } }],
    ["CONTEXT_UNAVAILABLE", { workspaceID: "wrk" }],
    ["CONTEXT_UNAVAILABLE", { project: { id: "p", directory: MAIN } }],
    ["ROOT_UNVERIFIED", { deps: { verifyRoot: async () => ({ ok: false as const }) } }],
    ["ROOT_UNVERIFIED", { deps: { verifyRoot: async () => Promise.reject(new Error("x")) } }],
    ["SHARING_UNAVAILABLE", { ledgerHost: { [FOLLOW_LEDGER_SYMBOL]: 1 } }],
    ["HOOK_FAILED", { hookRejects: true }],
  ] as const)("reports %s and registers no hook", async (reason, options) => {
    const h = await instance(options as Options);
    expect(h.move.statusLine()).toBe(`followSessionMove=UNAVAILABLE (${reason})`);
    expect(h.hooks).toHaveLength(0);
  });

  it("unregisters on dispose", async () => {
    const h = await instance();
    await h.move.dispose();
    expect(h.disposedHooks()).toBe(1);
  });

  it.each(["succeeds", "fails"])("unregisters a hook that arrives after dispose, when unregistering %s", async (end) => {
    const registration = deferred<{ dispose(): Promise<void> }>();
    let unregistered = 0;
    const move = await createFollowSessionMove(
      {
        options: { followSessionMove: { enabled: true } },
        location: { directory: MAIN, project: { id: "p", directory: MAIN, canonical: MAIN } },
        session: { get: async () => sessionAt(MAIN), hook: () => registration.promise },
      },
      { verifyRoot: async () => ({ ok: true, root: MAIN, kind: "MAIN" }), ledgerHost: {} },
    );
    const registering = move.register(() => ({}));
    await move.dispose();
    registration.resolve({
      dispose: async () => {
        unregistered += 1;
        if (end === "fails") throw new Error("x");
      },
    });
    await registering;
    expect(unregistered).toBe(1);
    expect(move.statusLine()).toBe("followSessionMove=ENABLED (owner opt-in; not the current state of any feature)");
  });
});

describe("isAttributed", () => {
  const ok = { id: S, projectID: "p", location: { directory: MAIN } };
  it("accepts a matching root session, also with undefined keys", () => {
    expect(isAttributed(ok, S, "p", MAIN)).toBe(true);
    expect(isAttributed({ ...ok, workspaceID: undefined, location: { directory: MAIN, workspaceID: undefined } }, S, "p", MAIN)).toBe(true);
  });
  it.each([
    ["id", { ...ok, id: "other" }],
    ["project", { ...ok, projectID: "q" }],
    ["child", { ...ok, parentID: "x" }],
    ["directory", { ...ok, location: { directory: TREE } }],
    ["location workspace", { ...ok, location: { directory: MAIN, workspaceID: "w" } }],
    ["top workspace", { ...ok, workspaceID: "w" }],
    ["no location", { id: S, projectID: "p" }],
    ["null", null],
    ["undefined", undefined],
    ["throwing", { get id(): string { throw new Error("x"); } }],
  ])("refuses %s", (_name, session) => {
    expect(isAttributed(session, S, "p", MAIN)).toBe(false);
  });
});

describe("owner operations", () => {
  async function pair(option?: unknown) {
    const ledgerHost = {};
    const a = await instance({ ledgerHost });
    const where = { dir: TREE };
    const b = await instance({ ledgerHost, directory: TREE, where, ...(option === undefined ? {} : { option }) });
    return { a, b, where, ledgerHost };
  }
  const elsewhere = (ledgerHost: object, directory = "/r/tree2") => instance({ ledgerHost, directory });

  it("grants nothing for an unattributed ON", async () => {
    const { a, b } = await pair();
    a.move.owner.on(S, "daily", sessionAt(TREE)).established();
    a.move.owner.on(S, "s4", undefined).established();
    await b.request();
    expect(b.activated).toEqual([]);
  });

  it("an unattributed OFF neither activates nor retires", async () => {
    const { a, b } = await pair();
    a.handled.add("daily");
    a.move.owner.off(S, "daily", undefined);
    a.move.owner.reflect(S);
    await b.request();
    expect(b.activated).toEqual([]);
    expect(a.retired).toEqual([]);
  });

  it.each(["attributed", "unattributed"])("does not revive a pending grant after an %s OFF elsewhere", async (kind) => {
    const { a, b, ledgerHost } = await pair();
    const pending = a.move.owner.on(S, "daily", sessionAt(MAIN));
    b.move.owner.off(S, "daily", kind === "attributed" ? sessionAt(TREE) : undefined);
    pending.established();
    const c = await elsewhere(ledgerHost);
    await c.request();
    expect(c.activated).toEqual([]);
  });

  it("does not revive a pending grant after an unattributed OFF in the same instance", async () => {
    const { a, b } = await pair();
    const pending = a.move.owner.on(S, "daily", sessionAt(MAIN));
    a.move.owner.off(S, "daily", undefined);
    pending.established();
    await b.request();
    expect(b.activated).toEqual([]);
  });

  it("follows a later attributed ON", async () => {
    const { a, b } = await pair();
    a.move.owner.on(S, "daily", sessionAt(MAIN));
    a.move.owner.off(S, "daily", undefined);
    a.move.owner.on(S, "daily", sessionAt(MAIN)).established();
    await b.request();
    expect(b.activated).toEqual(["daily"]);
  });

  it("lets an instance without the option revoke a pending grant", async () => {
    const { a, b, ledgerHost } = await pair({ enabled: false });
    const pending = a.move.owner.on(S, "daily", sessionAt(MAIN));
    b.move.owner.off(S, "daily", undefined);
    pending.established();
    const c = await elsewhere(ledgerHost);
    await c.request();
    expect(c.activated).toEqual([]);
  });

  it("an instance without the option revokes on OFF, ignores ON and creates nothing", async () => {
    const { a, b, ledgerHost } = await pair({ enabled: false });
    a.move.owner.on(S, "daily", sessionAt(MAIN)).established();
    b.move.owner.on(S, "s4", sessionAt(TREE)).established();
    b.move.owner.off(S, "daily", sessionAt(TREE));
    a.handled.add("daily");
    a.move.owner.reflect(S);
    expect(a.retired).toEqual(["daily"]);
    const c = await elsewhere(ledgerHost);
    await c.request();
    expect(c.activated).toEqual([]);

    const empty = {};
    const lone = await instance({ ledgerHost: empty, option: { enabled: false } });
    lone.move.owner.off(S, "daily", sessionAt(MAIN));
    lone.move.owner.off(S, "daily", undefined);
    expect(Object.getOwnPropertySymbols(empty)).toEqual([]);
  });

  it("retires only the feature turned off elsewhere, once", async () => {
    const { a, b } = await pair();
    a.move.owner.on(S, "daily", sessionAt(MAIN)).established();
    a.move.owner.on(S, "s4", sessionAt(MAIN)).established();
    a.handled.add("daily").add("s4");
    b.move.owner.off(S, "s4", sessionAt(TREE));
    a.move.owner.reflect(S);
    a.move.owner.reflect(S);
    expect(a.retired).toEqual(["s4"]);
    expect(a.reads).toEqual([]);
    expect(b.reads).toEqual([]);
  });

  it("still retires after an unattributed OFF that left the local ON running", async () => {
    const { a, b } = await pair();
    a.move.owner.on(S, "s4", sessionAt(MAIN)).established();
    a.handled.add("s4");
    b.move.owner.off(S, "s4", sessionAt(TREE));
    a.move.owner.off(S, "s4", undefined);
    a.move.owner.reflect(S);
    expect(a.retired).toEqual(["s4"]);
  });

  it.each([sessionAt(MAIN), undefined])("keeps a later owner ON (session %j)", async (session) => {
    const { a, b } = await pair();
    a.move.owner.on(S, "daily", sessionAt(MAIN)).established();
    a.handled.add("daily");
    b.move.owner.off(S, "daily", sessionAt(TREE));
    a.move.owner.on(S, "daily", session).established();
    a.move.owner.reflect(S);
    expect(a.retired).toEqual([]);
  });

  it("retires nothing when the latest intent elsewhere is ON", async () => {
    const { a, b } = await pair();
    a.move.owner.on(S, "daily", sessionAt(MAIN)).established();
    a.handled.add("daily");
    b.move.owner.off(S, "daily", sessionAt(TREE));
    b.move.owner.on(S, "daily", sessionAt(TREE)).established();
    a.move.owner.reflect(S);
    expect(a.retired).toEqual([]);
  });
});

describe("arrival", () => {
  it("reads nothing without a move or an entry", async () => {
    const h = await instance();
    await h.request();
    h.move.owner.on(S, "daily", sessionAt(MAIN)).established();
    await h.request();
    expect(h.reads).toEqual([]);
  });

  it("activates the permitted features once", async () => {
    const { b } = await moved();
    await b.request();
    await b.request();
    expect(b.activated).toEqual(["routing", "daily", "s4"]);
    expect(b.reads).toEqual([S]);
    expect(b.events).toEqual([arrived()]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("decides per feature", async () => {
    const { a, b } = await moved(["daily", "s4"]);
    a.move.owner.off(S, "s4", sessionAt(MAIN));
    b.handled.add("daily");
    await b.request();
    expect(b.activated).toEqual([]);
    expect(b.events).toEqual([arrived({ daily: "LOCAL_STATE", s4: "OWNER_OFF", routing: "NOT_PERMITTED" })]);
  });

  it.each([
    ["rejects", async () => Promise.reject(new Error("x"))],
    ["is not attributed", async () => sessionAt(MAIN)],
  ])("retries up to three times when session.get %s", async (_name, get) => {
    const { b } = await moved(["daily"], { get });
    for (let i = 0; i < 5; i++) await b.request();
    expect(b.reads).toHaveLength(3);
    expect(b.activated).toEqual([]);
    expect(b.events).toEqual([]);
  });

  it("can still arrive after a failed read", async () => {
    let calls = 0;
    const { b } = await moved(["daily"], {
      get: async () => (calls++ === 0 ? Promise.reject(new Error("x")) : sessionAt(TREE)),
    });
    await b.request();
    await b.request();
    expect(b.activated).toEqual(["daily"]);
  });

  it("refuses an unverified root at arrival without retrying", async () => {
    let calls = 0;
    const { b } = await moved(["daily"], {
      deps: {
        verifyRoot: async () => (calls++ === 0 ? { ok: true, root: TREE, kind: "MAIN" } : { ok: false }),
      },
    });
    await b.request();
    await b.request();
    expect(b.activated).toEqual([]);
    expect(b.reads).toHaveLength(1);
    expect(b.events).toEqual([{ kind: "FOLLOW", code: "REFUSED", reason: "ROOT_UNVERIFIED" }]);
  });

  it("refuses another clone", async () => {
    const { b } = await moved(["daily"], { canonical: "/clone" });
    await b.request();
    expect(b.activated).toEqual([]);
    expect(b.events).toEqual([{ kind: "FOLLOW", code: "REFUSED", reason: "OTHER_REPOSITORY" }]);
  });

  it("reflects before anything else, also without arrival", async () => {
    const { a, b } = await moved(["s4"]);
    a.handled.add("s4");
    b.move.owner.off(S, "s4", sessionAt(TREE));
    await a.request();
    expect(a.retired).toEqual(["s4"]);
  });

  it("runs Daily and S4 concurrently and survives a throwing target", async () => {
    const d = deferred<FollowOutcome>();
    const { b } = await moved(["daily", "s4", "routing"], {
      behaviour: {
        daily: () => d.promise,
        s4: () => d.promise,
        routing: () => {
          throw new Error("x");
        },
      },
    });
    const request = b.request();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(b.activated).toEqual(["routing", "daily", "s4"]);
    d.resolve("SETTLED");
    await request;
    expect(b.abandoned).toEqual(["routing"]);
  });
});

describe("limit", () => {
  it("closes the run at the limit and waits only once", async () => {
    const { b } = await moved(undefined, { behaviour: { s4: hang } });
    const first = b.request();
    const second = b.request();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(await settled(first)).toBe(false);
    expect(await settled(second)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await Promise.all([first, second]);
    expect(b.runs.get("s4")?.holds()).toBe(false);
    expect(b.runs.get("s4")?.signal.aborted).toBe(true);
    expect(b.abandoned).toEqual(["s4"]);
    expect(b.events.at(-1)).toEqual({ kind: "FOLLOW", code: "WAIT_LIMIT" });
    await b.request();
    await b.move.dispose();
    expect(b.abandoned).toEqual(["s4"]);
    expect(b.events.filter((e) => e.code === "WAIT_LIMIT")).toHaveLength(1);
  });

  it("makes late joiners return at the same deadline", async () => {
    const { b } = await moved(["s4"], { behaviour: { s4: hang } });
    const first = b.request();
    await vi.advanceTimersByTimeAsync(3_000);
    const second = b.request();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await settled(first)).toBe(true);
    expect(await settled(second)).toBe(true);
  });

  it.each(["session.get", "verifyRoot"])("applies the limit while %s hangs, and nothing arrives later", async (what) => {
    const gate = deferred<never>();
    let calls = 0;
    const verifyRoot = async () => (calls++ === 0 ? { ok: true as const, root: TREE, kind: "MAIN" as const } : gate.promise);
    const { b } = await moved(
      ["daily", "routing"],
      what === "session.get" ? { get: () => gate.promise } : { deps: { verifyRoot } },
    );
    const first = b.request();
    await vi.advanceTimersByTimeAsync(5_000);
    await first;
    gate.resolve((what === "session.get" ? sessionAt(TREE) : { ok: true }) as never);
    await vi.advanceTimersByTimeAsync(0);
    await b.request();
    expect(b.activated).toEqual([]);
    expect(b.reads).toHaveLength(1);
    expect(b.events).toEqual([]);
  });

  it("refuses commits once due even if the timer has not fired", async () => {
    let clock = 0;
    const gate = deferred<unknown>();
    const { b } = await moved(["routing"], { get: () => gate.promise, deps: { monotonic: () => clock } });
    const request = b.request();
    clock = 5_000;
    gate.resolve(sessionAt(TREE));
    await request;
    expect(b.activated).toEqual([]);
    expect(b.settledReads).toEqual([]);
  });

  it("run.holds() is false once due even while the run is open", async () => {
    let clock = 0;
    const { b } = await moved(["s4"], { behaviour: { s4: hang }, deps: { monotonic: () => clock } });
    void b.request();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(b.runs.get("s4")?.holds()).toBe(true);
    clock = 5_000;
    expect(b.runs.get("s4")?.holds()).toBe(false);
  });

  it("abandons on dispose without a trace event, and drops a late read", async () => {
    const gate = deferred<unknown>();
    let calls = 0;
    const confirms: Promise<boolean>[] = [];
    const { b } = await moved(["s4"], {
      get: async () => (calls++ === 0 ? sessionAt(TREE) : gate.promise),
      behaviour: {
        s4: (run) => {
          confirms.push(run.confirm());
          return hang();
        },
      },
    });
    const request = b.request();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    await b.move.dispose();
    await request;
    expect(b.runs.get("s4")?.holds()).toBe(false);
    gate.resolve(sessionAt(TREE));
    await confirms[0];
    expect(b.settledReads).toEqual(["done"]);
    expect(b.abandoned).toEqual(["s4"]);
    expect(b.events).toEqual([arrived({ daily: "NOT_PERMITTED", routing: "NOT_PERMITTED" })]);
  });

  it("holds() follows owner operations on its own feature only, and later arrivals", async () => {
    const { a, b, ledgerHost, where } = await moved(["daily", "s4"], { behaviour: { daily: hang, s4: hang } });
    void b.request();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    a.move.owner.off(S, "daily", sessionAt(MAIN));
    expect(b.runs.get("daily")?.holds()).toBe(false);
    expect(b.runs.get("s4")?.holds()).toBe(true);
    where.dir = "/r/tree2";
    const c = await instance({ ledgerHost, directory: "/r/tree2" });
    await c.request();
    expect(b.runs.get("s4")?.holds()).toBe(false);
  });

  it("holds() is false after a re-ON of that feature", async () => {
    const { b } = await moved(["s4"], { behaviour: { s4: hang } });
    void b.request();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    b.move.owner.on(S, "s4", sessionAt(TREE));
    expect(b.runs.get("s4")?.holds()).toBe(false);
  });

  it.each([
    ["rejects", async (): Promise<unknown> => Promise.reject(new Error("x"))],
    ["is elsewhere", async (): Promise<unknown> => sessionAt(MAIN)],
  ])("confirm() is false when session.get %s", async (_name, second) => {
    let calls = 0;
    const confirms: boolean[] = [];
    const { b } = await moved(["s4"], {
      get: async () => (calls++ === 0 ? sessionAt(TREE) : second()),
      behaviour: {
        s4: async (run) => {
          confirms.push(await run.confirm());
          return "DISCARDED";
        },
      },
    });
    await b.request();
    expect(confirms).toEqual([false]);
  });

  it.each([
    ["DISCARDED", async (): Promise<FollowOutcome> => "DISCARDED"],
    ["a rejection", async (): Promise<FollowOutcome> => Promise.reject(new Error("x"))],
  ])("abandons a target that returns %s once the others settled", async (_name, s4) => {
    const { b } = await moved(undefined, { behaviour: { s4 } });
    await b.request();
    expect(b.abandoned).toEqual(["s4"]);
    expect(b.events.at(-1)).toEqual({ kind: "FOLLOW", code: "REFUSED", reason: "SUPERSEDED" });
  });

  it("is not changed by throwing observers", async () => {
    const boom = () => {
      throw new Error("x");
    };
    const { b } = await moved(["daily"], { deps: { observer: { beginSessionRead: boom, record: boom } } });
    await b.request();
    expect(b.activated).toEqual(["daily"]);
  });
});

describe("discarded confirm and the diagnostics", () => {
  const reads = [
    ["a normal result", async (): Promise<unknown> => sessionAt(TREE)],
    ["a failure", async (): Promise<unknown> => Promise.reject(new Error("x"))],
  ] as const;

  /** A run whose Daily and S4 are still activating; `confirm` reads are released by the test. */
  async function running() {
    const gates: ReturnType<typeof deferred<unknown>>[] = [];
    let gated = false;
    const where = { dir: TREE };
    const world = await moved(["daily", "s4"], {
      where,
      behaviour: { daily: hang, s4: hang },
      get: async (id) => {
        if (!gated) return sessionAt(where.dir, id);
        gates.push(deferred<unknown>());
        return gates.at(-1)!.promise;
      },
    });
    const request = world.b.request();
    await vi.advanceTimersByTimeAsync(0);
    gated = true;
    const before = [...world.b.settledReads];
    return {
      ...world,
      request,
      gates,
      daily: world.b.runs.get("daily")!,
      s4: world.b.runs.get("s4")!,
      settledSince: () => world.b.settledReads.slice(before.length),
    };
  }

  type World = Awaited<ReturnType<typeof running>>;
  const invalidations: readonly [string, (w: World) => Promise<unknown> | void][] = [
    ["a manual OFF", (w) => w.a.move.owner.off(S, "daily", sessionAt(MAIN))],
    ["a manual re-ON", (w) => w.a.move.owner.on(S, "daily", sessionAt(MAIN)).established()],
    ["an unattributed OFF", (w) => w.a.move.owner.off(S, "daily", undefined)],
    [
      "a later move",
      async (w) => {
        const c = await instance({ ledgerHost: w.ledgerHost, directory: "/r/other", behaviour: { daily: hang, s4: hang } });
        void c.request();
        await vi.advanceTimersByTimeAsync(0);
      },
    ],
    ["the limit", () => vi.advanceTimersByTimeAsync(FOLLOW_LIMIT_MS)],
    ["dispose", (w) => w.b.move.dispose()],
  ];

  for (const [cause, invalidate] of invalidations) {
    it.each(reads)(`drops %s that arrives after ${cause}`, async (_name, read) => {
      const w = await running();
      const confirmed = w.daily.confirm();
      await invalidate(w);
      w.gates[0]!.resolve(read());
      await confirmed;
      expect(w.settledSince()).toEqual([]);
    });
  }

  it.each(reads)("drops %s once the caller's own token is void", async (_name, read) => {
    const w = await running();
    let current = true;
    const confirmed = w.daily.confirm(() => current);
    current = false;
    w.gates[0]!.resolve(read());
    await confirmed;
    expect(w.settledSince()).toEqual([]);
  });

  it("keeps the other feature's reads after one was revoked", async () => {
    const w = await running();
    w.a.move.owner.off(S, "daily", sessionAt(MAIN));
    const daily = w.daily.confirm();
    w.gates[0]!.resolve(sessionAt(TREE));
    await daily;
    const s4 = w.s4.confirm();
    w.gates[1]!.resolve(sessionAt(TREE));
    expect(await s4).toBe(true);
    expect(w.settledSince()).toEqual(["done"]);
  });

  it.each([
    ["a negative observation", async (): Promise<unknown> => sessionAt("/r/other"), "done"],
    ["a read failure", async (): Promise<unknown> => Promise.reject(new Error("x")), "failed"],
  ] as const)("still reports %s of a valid run", async (_name, read, settlement) => {
    const w = await running();
    const confirmed = w.daily.confirm(() => true);
    w.gates[0]!.resolve(read());
    expect(await confirmed).toBe(false);
    expect(w.settledSince()).toEqual([settlement]);
  });
});
