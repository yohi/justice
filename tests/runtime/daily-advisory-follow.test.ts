import { describe, expect, it } from "vitest";
import {
  ADVISORY_SUPERSEDED_TEXT,
  registerAdvisoryService,
  type AdvisoryCommandDeps,
  type AdvisoryServiceContext,
} from "../../src/runtime/daily-advisory-commands";
import type { AdvisoryGitPort, GitSnapshot } from "../../src/runtime/daily-advisory-report";
import { createAdvisorySessions } from "../../src/runtime/daily-advisory-session";
import { createObservationIdentity } from "../../src/runtime/observation-identity";
import type { DiagnosticRecorder, DiagnosticTracePort } from "../../src/runtime/diagnostic-journal";
import type { FollowOwner, FollowRun, FollowTarget } from "../../src/runtime/follow-session-move";

const DIR = "/repo";
const S = "ses_1";
const CLOCK = Date.parse("2026-01-02T03:04:05Z");
const ok = (head = "h1"): GitSnapshot => ({ state: "OK", head, files: new Map(), unsafeDropped: 0 });
const SESSION = { id: S };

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

async function setup(o: { follow?: boolean; statusLine?: () => string | undefined; ownerThrows?: boolean; onReflect?: () => void } = {}) {
  const calls: unknown[][] = [];
  const signals: (AbortSignal | undefined)[] = [];
  const events: unknown[] = [];
  const queue: (() => Promise<GitSnapshot>)[] = [];
  const reads: (() => Promise<unknown>)[] = [];
  let sessionReads = 0;
  const identity = createObservationIdentity({ hmacKey: Buffer.alloc(32, 7), now: () => CLOCK });
  const sessions = createAdvisorySessions({ directory: DIR, identity, now: () => CLOCK });
  const git: AdvisoryGitPort = {
    snapshot: async (signal) => {
      signals.push(signal);
      return (queue.shift() ?? (async () => ok()))();
    },
    readPlanFile: async () => null,
    worktreeRoot: async () => DIR,
  };
  const note = (name: string, ...args: unknown[]) => {
    calls.push([name, ...args]);
    if (o.ownerThrows) throw new Error("boom");
  };
  const owner: FollowOwner = {
    on: (id, feature, session) => {
      note("on", id, feature, session);
      return { established: () => note("established", id, feature) };
    },
    off: (id, feature, session) => note("off", id, feature, session),
    reflect: (id) => {
      note("reflect", id);
      o.onReflect?.();
    },
  };
  const recorder = {
    beginSessionRead: () => ({ done: () => {}, failed: () => {} }),
    record: (_id: string, event: unknown) => void events.push(event),
    moved: () => {},
    setMoves: () => {},
    setContextRegistration: () => {},
    lines: () => ["trace: line"],
    end: () => {},
  } as unknown as DiagnosticRecorder;
  const port: DiagnosticTracePort = { state: "ENABLED", recorder };
  let execute: (input: unknown) => Promise<{ outcome: string; text: string }> = async () => ({ outcome: "NONE", text: "" });
  const context: AdvisoryServiceContext = {
    rpc: {
      register: async (_d, handlers) => {
        execute = handlers.execute;
        return { dispose: () => undefined };
      },
    },
    tool: { hook: async () => ({ dispose: () => undefined }) },
  };
  const deps: AdvisoryCommandDeps = {
    sessions,
    git,
    directory: DIR,
    sessionExists: async (_id, seen) => {
      sessionReads += 1;
      const value = await (reads.shift() ?? (async () => SESSION))();
      seen?.(value);
      return value !== undefined && value !== null;
    },
    version: "0.0.0",
    reviewSummary: async () => "",
    strictState: "OFF",
    identity,
    diagnostics: port,
    ...(o.follow === false ? {} : { follow: { owner, statusLine: o.statusLine ?? (() => "followSessionMove=LINE") } }),
  };
  const service = await registerAdvisoryService(context, deps);
  const send = (command: string, sessionID = S, directory = DIR) => execute({ command, sessionID, directory });
  const target = service.follow as FollowTarget;
  return {
    service,
    target,
    sessions,
    calls,
    signals,
    events,
    queue,
    reads,
    sessionReads: () => sessionReads,
    send,
    epoch: () => sessions.snapshot(S)?.epoch,
    status: async () => (await send("justice-status")).text,
  };
}

const run = (o: Partial<{ confirm: FollowRun["confirm"]; holds: () => boolean; signal: AbortSignal }> = {}): FollowRun => ({
  signal: o.signal ?? new AbortController().signal,
  confirm: o.confirm ?? (async () => true),
  holds: o.holds ?? (() => true),
});

const owns = (calls: unknown[][]) => calls.filter((c) => c[0] !== "reflect");

describe("Daily owner notifications", () => {
  it("reports an ON with the session value and establishes it", async () => {
    const h = await setup();
    await h.send("justice-on");
    expect(owns(h.calls)).toEqual([["on", S, "daily", SESSION], ["established", S, "daily"]]);
    expect(h.sessionReads()).toBe(1);
  });

  it("does not establish an ON that an OFF superseded", async () => {
    const h = await setup();
    const gate = deferred<GitSnapshot>();
    h.queue.push(() => gate.promise);
    const on = h.send("justice-on");
    await flush();
    await h.send("justice-off");
    gate.resolve(ok());
    expect((await on).text).toBe(ADVISORY_SUPERSEDED_TEXT);
    expect(owns(h.calls)).toEqual([["on", S, "daily", SESSION], ["off", S, "daily", SESSION]]);
  });

  it.each([
    ["does not exist", async () => undefined, undefined],
    ["cannot be read", async () => Promise.reject(new Error("x")), undefined],
  ])("reports an OFF for a session that %s", async (_name, read, seen) => {
    const h = await setup();
    h.reads.push(read);
    await h.send("justice-off");
    expect(owns(h.calls)).toEqual([["off", S, "daily", seen]]);
  });

  it("reports nothing for a superseded unreadable OFF, a rejected ON, or a wrong directory", async () => {
    const h = await setup();
    const gate = deferred<unknown>();
    h.reads.push(() => gate.promise);
    const off = h.send("justice-off");
    await flush();
    await h.send("justice-on");
    gate.reject(new Error("x"));
    await off;
    h.reads.push(async () => undefined);
    await h.send("justice-on");
    await h.send("justice-off", S, "/elsewhere");
    expect(h.calls.filter((c) => c[0] === "off")).toEqual([]);
    expect(h.calls.filter((c) => c[0] === "on")).toHaveLength(1);
  });

  it("is not affected by a throwing callback", async () => {
    const h = await setup({ ownerThrows: true });
    expect((await h.send("justice-on")).outcome).toBe("OK");
    expect(h.epoch()).toBe(1);
    expect((await h.send("justice-off")).outcome).toBe("OK");
    expect(h.epoch()).toBeUndefined();
  });

  it.each([
    ["justice-status", 1],
    ["justice-report", 2],
  ])("reflects before %s is built", async (command, times) => {
    const h = await setup();
    await h.send(command);
    expect(h.calls).toEqual(Array.from({ length: times }, () => ["reflect", S]));
  });
});

describe("Daily OFF given elsewhere while a report is being built", () => {
  it("discards the report of the withdrawn epoch", async () => {
    let offElsewhere = false;
    const h: Awaited<ReturnType<typeof setup>> = await setup({
      onReflect: () => {
        if (offElsewhere) h.target.retire(S);
      },
    });
    await h.send("justice-on");
    const gate = deferred<GitSnapshot>();
    h.queue.push(() => gate.promise);
    const report = h.send("justice-report");
    await flush();
    offElsewhere = true;
    gate.resolve(ok());
    expect((await report).text).toBe(ADVISORY_SUPERSEDED_TEXT);
    expect(h.epoch()).toBeUndefined();
  });
});

describe("Daily STATUS line", () => {
  it("appears once before the trace lines", async () => {
    const h = await setup();
    const lines = (await h.status()).split("\n");
    expect(lines.filter((l) => l === "followSessionMove=LINE")).toHaveLength(1);
    expect(lines.indexOf("followSessionMove=LINE")).toBe(lines.indexOf("trace: line") - 1);
  });

  it.each([
    ["no follow port", { follow: false as const }],
    ["an undefined line", { statusLine: () => undefined }],
    ["a throwing getter", { statusLine: (): string => { throw new Error("x"); } }],
  ])("is unchanged with %s", async (_name, options) => {
    const h = await setup(options);
    expect(await h.status()).not.toContain("followSessionMove");
  });
});

describe("Daily automatic activation", () => {
  it("is handled only after ON, OFF or activate", async () => {
    for (const act of [
      (h: Awaited<ReturnType<typeof setup>>) => h.send("justice-on"),
      (h: Awaited<ReturnType<typeof setup>>) => h.send("justice-off"),
      (h: Awaited<ReturnType<typeof setup>>) => h.target.activate(S, run()),
    ]) {
      const h = await setup();
      h.reads.push(async () => undefined);
      await h.send("justice-on");
      expect(h.target.handled(S)).toBe(false);
      await act(h);
      expect(h.target.handled(S)).toBe(true);
    }
  });

  it("confirms the baseline before turning on", async () => {
    const h = await setup();
    const second = deferred<GitSnapshot>();
    h.queue.push(async () => ok(), () => second.promise);
    const confirm = deferred<boolean>();
    const signal = new AbortController().signal;
    const activation = h.target.activate(S, run({ signal, confirm: () => confirm.promise }));
    await flush();
    expect(h.service.sessionState?.(S).state).toBe("OFF");
    second.resolve(ok());
    await flush();
    expect(h.service.sessionState?.(S).state).toBe("OFF");
    confirm.resolve(true);
    expect(await activation).toBe("SETTLED");
    expect(h.signals).toEqual([signal, signal]);
    expect(h.epoch()).toBe(1);
    expect(h.service.sessionState?.(S)).toEqual({ state: "READY" });
    expect(h.events).toEqual([{ kind: "DAILY", code: "ON", epoch: 1, baseline: "OK" }]);
  });

  it("starts UNSTABLE when the snapshots differ", async () => {
    const h = await setup();
    h.queue.push(async () => ok("h1"), async () => ok("h2"));
    expect(await h.target.activate(S, run())).toBe("SETTLED");
    expect(h.epoch()).toBe(1);
    expect(h.service.sessionState?.(S)).toEqual({ state: "UNAVAILABLE", reason: "SNAPSHOT_UNSTABLE" });
  });

  it("starts UNAVAILABLE when a snapshot fails while valid", async () => {
    const h = await setup();
    h.queue.push(async () => Promise.reject(new Error("x")));
    expect(await h.target.activate(S, run())).toBe("SETTLED");
    expect(h.epoch()).toBe(1);
    expect(h.service.sessionState?.(S).state).toBe("UNAVAILABLE");
  });

  const untouched = async (h: Awaited<ReturnType<typeof setup>>) => {
    expect(h.epoch()).toBeUndefined();
    expect(h.events).toEqual([]);
    expect(await h.status()).toContain("continuity=NO_EPOCH_IN_THIS_INSTANCE");
  };

  it.each([
    ["confirm is false", (h: Awaited<ReturnType<typeof setup>>) => h.target.activate(S, run({ confirm: async () => false }))],
    ["holds is false", (h: Awaited<ReturnType<typeof setup>>) => h.target.activate(S, run({ holds: () => false }))],
  ])("discards when %s", async (_name, act) => {
    const h = await setup();
    expect(await act(h)).toBe("DISCARDED");
    await untouched(h);
  });

  it.each([
    ["rejects", async (): Promise<GitSnapshot> => Promise.reject(new Error("x"))],
    ["is malformed", async (): Promise<GitSnapshot> => 7 as never],
  ])("discards when a snapshot %s after holds became false", async (_name, second) => {
    const h = await setup();
    let holding = true;
    h.queue.push(async () => ok(), () => {
      holding = false;
      return second();
    });
    expect(await h.target.activate(S, run({ holds: () => holding }))).toBe("DISCARDED");
    await untouched(h);
  });

  const points = ["first", "confirm", "second"] as const;
  /** Starts an automatic activation parked at `at`, runs `act`, then lets the parked call end with `end`. */
  async function parked(
    at: (typeof points)[number],
    act: (h: Awaited<ReturnType<typeof setup>>) => Promise<unknown> | unknown,
    end: "resolve" | "reject" | "malformed" = "resolve",
  ) {
    const h = await setup();
    const gate = deferred<unknown>();
    const park = () => gate.promise as Promise<GitSnapshot>;
    if (at === "first") h.queue.push(park);
    if (at === "second") h.queue.push(async () => ok(), park);
    const activation = h.target.activate(S, run(at === "confirm" ? { confirm: () => gate.promise as Promise<boolean> } : {}));
    await flush();
    await act(h);
    if (end === "reject") gate.reject(new Error("x"));
    else gate.resolve(end === "malformed" ? 7 : at === "confirm" ? true : ok());
    return { h, outcome: await activation };
  }

  describe.each(points)("parked at %s", (at) => {
    it.each(["resolve", "reject", "malformed"] as const)("abandon leaves nothing when it ends with %s", async (end) => {
      const { h, outcome } = await parked(at, (x) => x.target.abandon(S), end);
      expect(outcome).toBe("DISCARDED");
      await untouched(h);
    });

    it("keeps an owner OFF", async () => {
      const { h, outcome } = await parked(at, async (x) => {
        await x.send("justice-off");
        x.target.abandon(S);
      });
      expect(outcome).toBe("DISCARDED");
      expect(h.epoch()).toBeUndefined();
      expect(await h.status()).toContain("continuity=OFF_EXPLICIT_IN_THIS_INSTANCE");
    });

    it("keeps the owner's ON as the only epoch", async () => {
      const { h, outcome } = await parked(at, async (x) => {
        await x.send("justice-on");
        x.target.abandon(S);
      });
      expect(outcome).toBe("DISCARDED");
      expect(h.epoch()).toBe(1);
      expect(h.events).toEqual([{ kind: "DAILY", code: "ON", epoch: 1, baseline: "OK" }]);
    });
  });

  it.each(["justice-off", "justice-on"])("lets a pending %s decide after activate, abandon and retire", async (command) => {
    const h = await setup();
    const gate = deferred<unknown>();
    h.reads.push(() => gate.promise);
    const owner = h.send(command);
    await flush();
    await h.target.activate(S, run());
    h.target.retire(S);
    h.target.abandon(S);
    gate.resolve(SESSION);
    expect((await owner).outcome).toBe("OK");
    expect(h.sessions.isOn(S)).toBe(command === "justice-on");
  });

  it("keeps operation order after repeated voiding", async () => {
    const h = await setup();
    const gates = [deferred<unknown>(), deferred<unknown>()];
    h.reads.push(() => gates[0]!.promise, () => gates[1]!.promise);
    const older = h.send("justice-on");
    const newer = h.send("justice-off");
    await flush();
    for (let i = 0; i < 3; i++) {
      await h.send("justice-on");
      h.target.retire(S);
    }
    h.target.abandon(S);
    h.target.abandon(S);
    gates[1]!.resolve(SESSION);
    await newer;
    gates[0]!.resolve(SESSION);
    expect((await older).text).toBe(ADVISORY_SUPERSEDED_TEXT);
    expect(h.sessions.isOn(S)).toBe(false);
    expect((await h.send("justice-on")).text).toContain("ON for this session");
    expect((await h.send("justice-off")).text).toContain("OFF for this session");
  });

  it("retire turns an active epoch off once, and a later ON gets the next epoch", async () => {
    const h = await setup();
    await h.send("justice-on");
    h.events.length = 0;
    h.target.retire(S);
    expect(h.sessions.isOn(S)).toBe(false);
    expect(await h.status()).toContain("continuity=OFF_BY_OWNER_ELSEWHERE");
    expect(h.service.sessionState?.(S)).toEqual({ state: "OFF", reason: "OFF_BY_OWNER_ELSEWHERE" });
    h.target.retire(S);
    expect(h.events).toEqual([{ kind: "DAILY", code: "OFF_BY_OWNER_ELSEWHERE" }]);
    await h.send("justice-on");
    expect(h.epoch()).toBe(2);
  });

  it("retire voids an ON still in progress", async () => {
    const h = await setup();
    const gate = deferred<GitSnapshot>();
    h.queue.push(() => gate.promise);
    const on = h.send("justice-on");
    await flush();
    h.target.retire(S);
    gate.resolve(ok());
    expect((await on).text).toBe(ADVISORY_SUPERSEDED_TEXT);
    expect(h.sessions.isOn(S)).toBe(false);
    expect(await h.status()).toContain("continuity=OFF_BY_OWNER_ELSEWHERE");
  });

  it("retire does nothing when off and idle", async () => {
    const h = await setup();
    await h.send("justice-off");
    h.events.length = 0;
    h.target.retire(S);
    h.target.retire("never-seen");
    expect(h.events).toEqual([]);
    expect(await h.status()).toContain("continuity=OFF_EXPLICIT_IN_THIS_INSTANCE");
  });

  it("does nothing after dispose", async () => {
    const h = await setup();
    await h.service.dispose();
    expect(await h.target.activate(S, run())).toBe("DISCARDED");
    expect(h.epoch()).toBeUndefined();
  });
});

describe("Daily confirm validity", () => {
  it.each(["justice-off", "justice-on"])("tells confirm that %s voided the automatic run", async (command) => {
    const h = await setup();
    const gate = deferred<boolean>();
    let current: (() => boolean) | undefined;
    const activation = h.target.activate(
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
