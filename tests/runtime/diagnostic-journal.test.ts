import { inspect } from "node:util";
import { describe, expect, it, vi } from "vitest";
import {
  TRACE_DAILY_BASELINES,
  TRACE_DAILY_STATE_REASONS,
} from "../../src/core/diagnostic-trace/events";
import { GIT_UNAVAILABLE_REASONS } from "../../src/runtime/daily-advisory-report";
import {
  createDiagnosticRecorder,
  JOURNAL_LIMITS,
  JOURNAL_SYMBOL,
  type DiagnosticRecorder,
  type RecorderInput,
} from "../../src/runtime/diagnostic-journal";

const PROJECT = "prj_main";
const S4_ON = { kind: "S4", code: "ON" } as const;
const S4_OFF = { kind: "S4", code: "OFF_EXPLICIT" } as const;
const VIEW = { daily: "READY", s4: "ON", routing: "ON" } as const;
const ADDED = { kind: "CONTEXT", code: "ADDED", view: VIEW } as const;

let tokens = 0;
const token = (): string => (tokens += 1).toString(16).padStart(16, "0");

const make = (
  host: object,
  extra: Partial<RecorderInput> = {},
): DiagnosticRecorder & { readonly token: string } => {
  const instance = extra.instance ?? token();
  const recorder = createDiagnosticRecorder({
    directory: "/a",
    projectID: PROJECT,
    host,
    ...extra,
    instance,
  });
  return { ...recorder, token: instance };
};

const session = (
  id: string,
  over: Record<string, unknown> = {},
  projectID = PROJECT,
  directory = "/a",
) => ({
  id,
  projectID,
  location: { directory },
  ...over,
});
const confirm = (recorder: DiagnosticRecorder, id: string, projectID = PROJECT): void =>
  recorder.beginSessionRead(id).done(session(id, {}, projectID));

let eventSeq = 0;
const moved = (
  sessionID: string,
  location: unknown,
  over: { projectID?: unknown; seq?: number } = {},
): Record<string, unknown> => ({
  id: `evt_${(eventSeq += 1)}`,
  created: 1_700_000_000_000 + eventSeq,
  type: "session.moved",
  durable: { aggregateID: sessionID, seq: over.seq ?? eventSeq, version: 1 },
  data: { sessionID, location, projectID: "projectID" in over ? over.projectID : PROJECT },
});

const events = (lines: readonly string[]): string[] =>
  lines.filter((line) => /^trace\.\d+:/.test(line));
const text = (lines: readonly string[]): string => lines.join("\n");
const instanceLines = (lines: readonly string[]): string[] =>
  lines.filter((l) => l.startsWith("trace.instance:"));
const own = (lines: readonly string[]): string =>
  instanceLines(lines).find((line) => line.includes("instanceUnattributed=")) ?? "";
const NOT_OBSERVED = "trace.events: NOT_OBSERVED (no retained record)";
const NOT_ATTRIBUTED = "trace.events: UNAVAILABLE (SESSION_NOT_ATTRIBUTED)";
const journalOf = (host: object): unknown => (host as { [key: symbol]: unknown })[JOURNAL_SYMBOL];

type JournalMethods = Record<string, (...args: unknown[]) => unknown>;
/** A host whose journal delegates to a real one, after `intercept` has seen each call. */
const wrappedHost = (intercept: (method: string, args: unknown[]) => void): object => {
  const source = {};
  make(source);
  const real = journalOf(source) as JournalMethods & { rev: number };
  const wrap =
    (name: string) =>
    (...args: unknown[]) => {
      intercept(name, args);
      return real[name]!(...args);
    };
  const names = ["digest", "since", "open", "context", "close", "append", "read", "fail"];
  const journal = { rev: real.rev, ...Object.fromEntries(names.map((n) => [n, wrap(n)])) };
  return Object.defineProperty({}, JOURNAL_SYMBOL, { value: journal });
};
/** Everything that crosses into the journal's storage. `digest` takes raw values by design. */
const recordingHost = () => {
  const calls: Array<readonly [string, unknown[]]> = [];
  const host = wrappedHost((method, args) => {
    if (method !== "digest") calls.push([method, args]);
  });
  const dump = (): string => inspect(calls, { depth: 9, maxArrayLength: null });
  const methods = (): string[] => calls.map(([method]) => method);
  return { host, dump, methods };
};

describe("process sharing", () => {
  it("lets another location of the same project read the event", () => {
    const host = {};
    const a = make(host);
    const b = make(host, { directory: "/b" });
    confirm(a, "s1");
    confirm(b, "s1");
    a.record("s1", S4_ON);
    const lines = b.lines("s1");
    expect(text(lines)).toContain("sharing=PROCESS");
    expect(events(lines)).toEqual([expect.stringContaining("OTHER_1 S4 ON")]);
  });

  it("defines a frozen-down property on the host only", () => {
    const host = {};
    make(host);
    const descriptor = Object.getOwnPropertyDescriptor(host, JOURNAL_SYMBOL);
    expect(descriptor).toMatchObject({ enumerable: false, writable: false, configurable: false });
    expect(Object.isFrozen(descriptor?.value)).toBe(true);
    expect((descriptor?.value as { rev: number }).rev).toBe(1);
  });

  it("is shared between re-evaluated copies of the module", async () => {
    const host = {};
    vi.resetModules();
    const first = await import("../../src/runtime/diagnostic-journal");
    vi.resetModules();
    const second = await import("../../src/runtime/diagnostic-journal");
    expect(first.createDiagnosticRecorder).not.toBe(second.createDiagnosticRecorder);
    const input = { directory: "/a", projectID: PROJECT, host };
    const a = first.createDiagnosticRecorder({ ...input, instance: token() });
    const b = second.createDiagnosticRecorder({ ...input, instance: token() });
    confirm(a, "s1");
    confirm(b, "s1");
    a.record("s1", S4_ON);
    b.record("s1", S4_OFF);
    expect(events(a.lines("s1"))).toHaveLength(2);
    expect(events(b.lines("s1"))).toHaveLength(2);
  });

  it("separates sessions and projects", () => {
    const host = {};
    const a = make(host);
    const other = make(host, { projectID: "prj_other" });
    confirm(a, "s1");
    a.record("s1", S4_ON);
    confirm(a, "s2");
    expect(a.lines("s2")).toContain(NOT_OBSERVED);
    confirm(other, "s1", "prj_other");
    expect(other.lines("s1")).toContain(NOT_OBSERVED);
  });
});

describe("attribution", () => {
  const rejected: ReadonlyArray<readonly [string, unknown]> = [
    ["null", null],
    ["a non-object", "s1"],
    ["another id", session("s2")],
    ["another project", session("s1", {}, "prj_other")],
    ["no location", session("s1", { location: undefined })],
    ["a missing directory", session("s1", { location: {} })],
    ["an empty directory", session("s1", { location: { directory: "" } })],
    ["a relative directory", session("s1", { location: { directory: "a" } })],
    ["a workspace id", session("s1", { location: { directory: "/a", workspaceID: "w" } })],
    ["a null workspace id", session("s1", { location: { directory: "/a", workspaceID: null } })],
    ["a top-level workspace id", session("s1", { workspaceID: "w" })],
  ];

  const expectUnattributed = (recorder: DiagnosticRecorder, host: object, reason: string): void => {
    recorder.record("s1", S4_ON);
    recorder.moved(moved("s1", { directory: "/b" }));
    const lines = recorder.lines("s1");
    expect(lines).toContain(NOT_ATTRIBUTED);
    expect(own(lines)).toContain(`${reason}:1,EVENT:2`);
    const reader = make(host);
    confirm(reader, "s1");
    expect(reader.lines("s1")).toContain(NOT_OBSERVED);
  };

  it("records nothing for a session that was never read", () => {
    const host = {};
    const a = make(host);
    a.record("s1", S4_ON);
    a.moved(moved("s1", { directory: "/b" }));
    const lines = a.lines("s1");
    expect(lines).toContain(NOT_ATTRIBUTED);
    expect(own(lines)).toMatch(/instanceUnattributed=EVENT:2$/);
  });

  it.each(rejected)("rejects a read result with %s", (_name, result) => {
    const host = {};
    const a = make(host);
    a.beginSessionRead("s1").done(result);
    expectUnattributed(a, host, "SCOPE_MISMATCH");
  });

  it("counts a failed read separately", () => {
    const host = {};
    const a = make(host);
    a.beginSessionRead("s1").failed();
    expectUnattributed(a, host, "SESSION_READ_FAILED");
  });

  it("excludes a child session without counting the read", () => {
    const a = make({});
    a.beginSessionRead("s1").done(session("s1", { parentID: "s0" }));
    a.record("s1", S4_ON);
    expect(own(a.lines("s1"))).toMatch(/instanceUnattributed=EVENT:1$/);
  });

  it.each([
    ...rejected.map(([name, result]) => [name, result] as const),
    ["a parent", session("s1", { parentID: "p" })] as const,
  ])(
    "revokes an earlier confirmation on %s and restores it on a new positive read",
    (_name, result) => {
      const a = make({});
      confirm(a, "s1");
      a.record("s1", S4_ON);
      a.beginSessionRead("s1").done(result);
      a.record("s1", S4_OFF);
      const lines = a.lines("s1");
      expect(lines).toContain(NOT_ATTRIBUTED);
      expect(events(lines)).toEqual([]);
      confirm(a, "s1");
      expect(events(a.lines("s1"))).toEqual([expect.stringMatching(/S4 ON$/)]);
    },
  );

  it.each(["failure", "workspace move"])(
    "does not restore attribution from a read begun before a %s",
    (kind) => {
      const a = make({});
      const slow = a.beginSessionRead("s1");
      if (kind === "failure") a.beginSessionRead("s1").failed();
      else a.moved(moved("s1", { directory: "/a", workspaceID: "w" }));
      slow.done(session("s1"));
      expect(a.lines("s1")).toContain(NOT_ATTRIBUTED);
      confirm(a, "s1");
      expect(a.lines("s1")).not.toContain(NOT_ATTRIBUTED);
    },
  );

  it("lets a late negative result revoke a newer confirmation", () => {
    const a = make({});
    const slow = a.beginSessionRead("s1");
    confirm(a, "s1");
    slow.done(null);
    expect(a.lines("s1")).toContain(NOT_ATTRIBUTED);
  });

  it("raises a floor when a revocation is forgotten", () => {
    const a = make({});
    const slow = a.beginSessionRead("s1");
    for (let i = 0; i < 33; i += 1) a.beginSessionRead(`r${i}`).failed();
    slow.done(session("s1"));
    expect(a.lines("s1")).toContain(NOT_ATTRIBUTED);
    confirm(a, "s1");
    expect(a.lines("s1")).not.toContain(NOT_ATTRIBUTED);
  });

  it("settles a ticket once and tolerates one that is never settled", () => {
    const a = make({});
    a.beginSessionRead("s1");
    const ticket = a.beginSessionRead("s1");
    ticket.done(session("s1"));
    ticket.failed();
    ticket.done(null);
    expect(a.lines("s1")).not.toContain(NOT_ATTRIBUTED);
    expect(own(a.lines("s1"))).toMatch(/instanceUnattributed=NONE$/);
  });

  it("keeps the newest 32 confirmations", () => {
    const a = make({});
    for (let i = 0; i < 33; i += 1) confirm(a, `s${i}`);
    a.record("s0", S4_ON);
    expect(a.lines("s0")).toContain(NOT_ATTRIBUTED);
    expect(own(a.lines("s0"))).toMatch(/instanceUnattributed=EVENT:1$/);
    expect(a.lines("s1")).not.toContain(NOT_ATTRIBUTED);
  });
});

describe("moves", () => {
  const setup = (): { host: object; a: ReturnType<typeof make> } => {
    const host = {};
    const a = make(host);
    confirm(a, "s1");
    return { host, a };
  };

  it("ignores a move to its own directory", () => {
    const { a } = setup();
    a.moved(moved("s1", { directory: "/a" }));
    expect(a.lines("s1")).toContain(NOT_OBSERVED);
  });

  it("records a move away and labels the destination", () => {
    const { host, a } = setup();
    a.moved(moved("s1", { directory: "/b" }));
    const b = make(host, { directory: "/b" });
    confirm(b, "s1");
    expect(events(b.lines("s1"))).toEqual([expect.stringMatching(/OTHER_1 MOVED AWAY to=HERE$/)]);
    expect(events(a.lines("s1"))).toEqual([expect.stringMatching(/HERE MOVED AWAY to=OTHER_1$/)]);
  });

  it("records one entry for a duplicate delivery", () => {
    const { host, a } = setup();
    const second = make(host);
    confirm(second, "s1");
    const event = moved("s1", { directory: "/b" }, { seq: 5 });
    a.moved(event);
    a.moved(event);
    second.moved(event);
    expect(events(a.lines("s1"))).toHaveLength(1);
  });

  it.each(["/a", "/b"])(
    "records a move to a workspace at %s as WORKSPACE and revokes",
    (directory) => {
      const { host, a } = setup();
      a.moved(moved("s1", { directory, workspaceID: "w" }));
      expect(a.lines("s1")).toContain(NOT_ATTRIBUTED);
      confirm(a, "s1");
      const lines = a.lines("s1");
      expect(events(lines)).toEqual([expect.stringMatching(/MOVED AWAY to=WORKSPACE$/)]);
      a.moved(moved("s1", { directory: "/a" }));
      expect(events(a.lines("s1"))).toHaveLength(1);
      const reader = make(host, { directory });
      expect(reader.lines("s1")).toContain(NOT_ATTRIBUTED);
    },
  );

  it.each([
    ["a workspace", { directory: "/b", workspaceID: "w" }, PROJECT],
    ["another project", { directory: "/q" }, "prj_other"],
  ])("revokes on a move to %s even when recording it fails", (_name, location, projectID) => {
    const host = wrappedHost((method) => {
      if (method === "append") throw new Error("boom");
    });
    const a = make(host);
    confirm(a, "s1");
    a.moved(moved("s1", location, { projectID }));
    const lines = a.lines("s1");
    expect(lines).toContain(NOT_ATTRIBUTED);
    expect(text(lines)).toContain("recordFailures=1");
  });

  it("does not confirm by itself on a move back", () => {
    const { a } = setup();
    a.moved(moved("s1", { directory: "/a", workspaceID: "w" }));
    a.moved(moved("s1", { directory: "/a" }));
    expect(a.lines("s1")).toContain(NOT_ATTRIBUTED);
  });

  it("records a move to another project once and then revokes", () => {
    const { a } = setup();
    const event = moved("s1", { directory: "/q" }, { projectID: "prj_other" });
    a.moved(event);
    a.moved(event);
    expect(a.lines("s1")).toContain(NOT_ATTRIBUTED);
    confirm(a, "s1");
    expect(events(a.lines("s1"))).toEqual([expect.stringMatching(/MOVED AWAY to=OTHER_PROJECT$/)]);
  });

  it.each([
    ["no location", undefined, PROJECT],
    ["a relative directory", { directory: "b" }, PROJECT],
    ["no project", { directory: "/b" }, undefined],
  ])("revokes without an entry on a destination with %s", (_name, location, projectID) => {
    const { a } = setup();
    a.moved(moved("s1", location, { projectID }));
    expect(a.lines("s1")).toContain(NOT_ATTRIBUTED);
    confirm(a, "s1");
    expect(a.lines("s1")).toContain(NOT_OBSERVED);
  });

  it.each([
    null,
    { type: "session.idle", data: { sessionID: "s1" } },
    { type: "session.moved" },
    { type: "session.moved", data: { location: { directory: "/b" } } },
    { ...moved("s1", { directory: "/b" }), durable: { aggregateID: "s2", seq: 1, version: 1 } },
    { ...moved("s1", { directory: "/b" }), durable: { aggregateID: "s1", seq: 1.5, version: 1 } },
    { ...moved("s1", { directory: "/b" }), durable: { aggregateID: "s1", seq: 1, version: 2 } },
  ])("ignores an event that is not a readable move (%#)", (event) => {
    const { a } = setup();
    a.moved(event);
    const lines = a.lines("s1");
    expect(lines).toContain(NOT_OBSERVED);
    expect(own(lines)).toMatch(/instanceUnattributed=NONE$/);
  });

  const INCOMPLETE: readonly (readonly [string, Record<string, unknown>])[] = [
    ["no id", { id: undefined }],
    ["a numeric id", { id: 1 }],
    ["a foreign id prefix", { id: "msg_1" }],
    ["no created", { created: undefined }],
    ["a string created", { created: "1700000000000" }],
    ["a NaN created", { created: Number.NaN }],
    ["an infinite created", { created: Number.POSITIVE_INFINITY }],
    ["a negative infinite created", { created: Number.NEGATIVE_INFINITY }],
  ];

  it.each(INCOMPLETE)("records no move for an envelope with %s", (_name, over) => {
    const { a } = setup();
    a.moved({ ...moved("s1", { directory: "/b" }), ...over });
    const lines = a.lines("s1");
    expect(lines).toContain(NOT_OBSERVED);
    expect(own(lines)).toMatch(/instanceUnattributed=NONE$/);
  });

  it.each([
    ["a workspace", { directory: "/b", workspaceID: "w" }, PROJECT],
    ["another project", { directory: "/q" }, "prj_other"],
    ["an unreadable destination", { directory: "b" }, PROJECT],
  ])("still revokes on an incomplete move to %s", (_name, location, projectID) => {
    for (const [, over] of INCOMPLETE) {
      const { a } = setup();
      a.moved({ ...moved("s1", location, { projectID }), ...over });
      expect(a.lines("s1")).toContain(NOT_ATTRIBUTED);
      confirm(a, "s1");
      expect(a.lines("s1")).toContain(NOT_OBSERVED);
    }
  });

  it("shows the subscription state of the reading instance", () => {
    const { a } = setup();
    expect(text(a.lines("s1"))).toContain("moves=UNAVAILABLE");
    a.setMoves("ACTIVE");
    expect(text(a.lines("s1"))).toContain("moves=ACTIVE");
    a.setMoves("ENDED");
    expect(text(a.lines("s1"))).toContain("moves=ENDED");
  });
});

describe("instance scope", () => {
  const scenario = () => {
    const host = {};
    const a = make(host);
    const b = make(host, { directory: "/b" });
    const idle = make(host, { directory: "/c" });
    const other = make(host, { directory: "/q", projectID: "prj_other" });
    idle.setContextRegistration("HOOK_FAILED");
    other.setContextRegistration("CONFIG_INVALID");
    confirm(a, "s1");
    confirm(b, "s2");
    confirm(b, "s1");
    a.record("s1", S4_ON);
    b.record("s2", S4_ON);
    return { host, a, b, idle, other };
  };

  it("shows only instances referenced by the session and the reader", () => {
    const { a, b, idle, other } = scenario();
    const fromA = text(a.lines("s1"));
    expect(fromA).toContain(a.token);
    for (const hidden of [
      b.token,
      idle.token,
      other.token,
      "HOOK_FAILED",
      "CONFIG_INVALID",
      "OTHER_1",
    ]) {
      expect(fromA).not.toContain(hidden);
    }
    const fromB = b.lines("s1");
    expect(instanceLines(fromB)).toHaveLength(2);
    expect(text(fromB)).toContain(a.token);
    expect(text(fromB)).toContain(b.token);
    expect(text(fromB)).not.toContain(idle.token);
    expect(text(fromB)).not.toContain(other.token);
  });

  it("gives an unconfirmed session the current instance only", () => {
    const { idle, a } = scenario();
    const lines = idle.lines("s1");
    expect(lines).toContain(NOT_ATTRIBUTED);
    expect(instanceLines(lines)).toHaveLength(1);
    expect(text(lines)).toContain(idle.token);
    expect(text(lines)).not.toContain(a.token);
  });

  it("keeps another project's recorder out of the session", () => {
    const host = {};
    const p = make(host);
    const q = make(host, { directory: "/q", projectID: "prj_other" });
    confirm(p, "s1");
    p.record("s1", S4_ON);
    const before = p.lines("s1");
    q.beginSessionRead("s1").done(session("s1"));
    q.record("s1", S4_OFF);
    expect(q.lines("s1")).toContain(NOT_ATTRIBUTED);
    expect(p.lines("s1")).toEqual(before);
  });

  it("shows counts on the current instance only", () => {
    const host = {};
    const a = make(host);
    const b = make(host, { directory: "/b" });
    a.record("s9", S4_ON);
    confirm(a, "s1");
    confirm(b, "s1");
    a.record("s1", S4_ON);
    const lines = instanceLines(b.lines("s1"));
    expect(lines.find((line) => line.includes(a.token))).not.toContain("instanceUnattributed");
    expect(lines.find((line) => line.includes(b.token))).toMatch(/instanceUnattributed=NONE$/);
  });
});

describe("lifetime and limits", () => {
  const clock = (start: string) => {
    let ms = Date.parse(start);
    return () => (ms += 1000);
  };

  it("keeps records across recorder generations but not across processes", () => {
    const host = {};
    const first = make(host, { now: clock("2026-12-26T01:00:00Z") });
    confirm(first, "s1");
    first.record("s1", S4_ON);
    const before = events(first.lines("s1"));
    first.end();
    const second = make(host, { now: clock("2026-12-26T02:00:00Z") });
    confirm(second, "s1");
    const lines = second.lines("s1");
    expect(events(lines)[0]?.split(" ").slice(1, 3)).toEqual(before[0]?.split(" ").slice(1, 3));
    expect(text(lines)).toContain("journalSince=2026-12-26T01:00:01Z");
    expect(second.token).not.toBe(first.token);
    const fresh = make({}, { now: clock("2026-12-26T03:00:00Z") });
    confirm(fresh, "s1");
    expect(fresh.lines("s1")).toContain(NOT_OBSERVED);
    expect(text(fresh.lines("s1"))).toContain("journalSince=2026-12-26T03:00:01Z");
  });

  it("adds nothing after end and keeps the first end time", () => {
    const a = make({}, { now: clock("2026-12-26T01:00:00Z") });
    confirm(a, "s1");
    a.record("s1", S4_ON);
    const ticket = a.beginSessionRead("s1");
    a.end();
    const ended = /ended=([0-9TZ:-]+)/.exec(text(a.lines("s1")))?.[1];
    expect(ended).toBeDefined();
    a.end();
    a.record("s1", S4_OFF);
    a.moved(moved("s1", { directory: "/b" }));
    a.setContextRegistration("REGISTERED");
    ticket.done(null);
    a.beginSessionRead("s1").failed();
    const lines = a.lines("s1");
    expect(events(lines)).toEqual([expect.stringMatching(/S4 ON$/)]);
    expect(text(lines)).toContain(`ended=${ended}`);
    expect(text(lines)).toContain("context=UNKNOWN");
  });

  it("keeps 40 events per session in order", () => {
    const a = make({});
    confirm(a, "s1");
    for (let i = 0; i < 41; i += 1) a.record("s1", i % 2 === 0 ? S4_ON : S4_OFF);
    const lines = a.lines("s1");
    const kept = events(lines);
    expect(kept).toHaveLength(JOURNAL_LIMITS.eventsPerSession);
    expect(lines[0]).toContain("dropped=1");
    expect(kept[0]).toMatch(/S4 OFF_EXPLICIT$/);
    expect(kept[39]).toMatch(/S4 ON$/);
  });

  it("evicts the least recently updated of 33 sessions", () => {
    const a = make({});
    const read = (id: string): readonly string[] => {
      confirm(a, id);
      return a.lines(id);
    };
    for (let i = 0; i < 32; i += 1) {
      confirm(a, `s${i}`);
      a.record(`s${i}`, S4_ON);
    }
    confirm(a, "s0");
    a.record("s0", S4_OFF);
    confirm(a, "s32");
    a.record("s32", S4_ON);
    expect(read("s1")).toContain(NOT_OBSERVED);
    expect(text(read("s0"))).toContain("evictedSessions=1");
    expect(events(read("s0"))).toHaveLength(2);
  });

  it("evicts an ended instance before a live one", () => {
    const host = {};
    const live = make(host);
    const ended = make(host, { directory: "/b" });
    confirm(live, "s1");
    confirm(ended, "s1");
    live.record("s1", S4_ON);
    ended.record("s1", S4_ON);
    ended.end();
    for (let i = 0; i < JOURNAL_LIMITS.instances - 1; i += 1) make(host, { directory: `/x${i}` });
    const lines = instanceLines(live.lines("s1"));
    expect(lines.find((line) => line.includes(ended.token))).toContain(
      "started=UNKNOWN ended=UNKNOWN context=UNKNOWN",
    );
    expect(lines.find((line) => line.includes(live.token))).not.toContain("started=UNKNOWN");
  });

  it("still shows the reading instance after its own table entry was evicted", () => {
    const host = {};
    const a = make(host);
    for (let i = 0; i < JOURNAL_LIMITS.instances; i += 1) make(host, { directory: `/x${i}` });
    confirm(a, "s1");
    expect(own(a.lines("s1"))).toContain(a.token);
  });

  it("merges identical consecutive context events only", () => {
    const a = make({});
    confirm(a, "s1");
    a.record("s1", ADDED);
    a.record("s1", ADDED);
    expect(events(a.lines("s1"))).toEqual([expect.stringContaining("count=2")]);
    a.record("s1", S4_ON);
    a.record("s1", ADDED);
    a.record("s1", { kind: "DAILY", code: "OFF_EXPLICIT" });
    a.record("s1", { kind: "DAILY", code: "OFF_EXPLICIT" });
    expect(events(a.lines("s1"))).toHaveLength(5);
  });

  it("does not merge context events of two instances", () => {
    const host = {};
    const a = make(host);
    const b = make(host);
    confirm(a, "s1");
    confirm(b, "s1");
    a.record("s1", ADDED);
    b.record("s1", ADDED);
    expect(events(a.lines("s1"))).toHaveLength(2);
  });
});

describe("safety", () => {
  it.each([
    ["occupied", () => Object.defineProperty({}, JOURNAL_SYMBOL, { value: { rev: 9 } })],
    ["malformed", () => Object.defineProperty({}, JOURNAL_SYMBOL, { value: { rev: 1 } })],
    ["not an object", () => Object.defineProperty({}, JOURNAL_SYMBOL, { value: 1 })],
    ["frozen", () => Object.freeze({})],
    [
      "throwing",
      () =>
        Object.defineProperty({}, JOURNAL_SYMBOL, {
          get: () => {
            throw new Error("boom");
          },
        }),
    ],
  ])("falls back to an instance journal when the host is %s", (_name, build) => {
    const host = build();
    const a = make(host);
    const b = make(host);
    confirm(a, "s1");
    confirm(b, "s1");
    a.record("s1", S4_ON);
    expect(text(a.lines("s1"))).toContain("sharing=INSTANCE_ONLY");
    expect(events(a.lines("s1"))).toHaveLength(1);
    expect(b.lines("s1")).toContain(NOT_OBSERVED);
  });

  it("does not share when the instance token is unusable", () => {
    const host = {};
    const a = make(host, { instance: "UNKNOWN" });
    confirm(a, "s1");
    expect(text(a.lines("s1"))).toContain("sharing=INSTANCE_ONLY");
    expect(journalOf(host)).toBeUndefined();
  });

  it("counts a rejected event and discards an unlisted reason", () => {
    const { host, dump } = recordingHost();
    const a = make(host);
    confirm(a, "s1");
    a.record("s1", { kind: "S4", code: "NOPE" } as never);
    a.record("s1", { kind: "S4", code: "ON_FAILED", reason: "AKIAIOSFODNN7EXAMPLE" } as never);
    const lines = a.lines("s1");
    expect(text(lines)).toContain("recordFailures=1");
    expect(events(lines)).toEqual([expect.stringMatching(/S4 ON_FAILED reason=UNKNOWN_REASON$/)]);
    expect(text(lines)).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(dump()).toContain("UNKNOWN_REASON");
    expect(dump()).not.toContain("AKIAIOSFODNN7EXAMPLE");
  });

  it("shows UNKNOWN time for a clock that throws", () => {
    const a = make(
      {},
      {
        now: () => {
          throw new Error("boom");
        },
      },
    );
    confirm(a, "s1");
    a.record("s1", S4_ON);
    expect(events(a.lines("s1"))).toEqual([expect.stringMatching(/^trace\.1: UNKNOWN /)]);
  });

  it("never throws on hostile input", () => {
    const a = make({});
    const hostile = new Proxy(
      {},
      {
        get: () => {
          throw new Error("boom");
        },
      },
    );
    expect(() => {
      a.beginSessionRead("s1").done(hostile);
      a.moved(hostile);
      a.record("s1", hostile as never);
      a.lines(1 as never);
      a.beginSessionRead(undefined as never).done(null);
    }).not.toThrow();
    expect(() => createDiagnosticRecorder(null as never).lines("s1")).not.toThrow();
    expect(createDiagnosticRecorder(null as never).lines("s1")).toEqual(["trace: UNKNOWN"]);
  });

  it("keeps no raw id or path in the output or the journal", () => {
    const { host, dump, methods } = recordingHost();
    const a = make(host, { directory: "/home/secret", projectID: "prj_SECRET" });
    a.beginSessionRead("ses_SECRET").done(session("ses_SECRET", {}, "prj_SECRET", "/home/secret"));
    a.record("ses_SECRET", S4_ON);
    a.moved(moved("ses_SECRET", { directory: "/home/secret2" }, { projectID: "prj_SECRET" }));
    a.setContextRegistration("REGISTERED");
    const output = text(a.lines("ses_SECRET"));
    expect(events(a.lines("ses_SECRET"))).toHaveLength(2);
    a.end();
    expect(methods()).toEqual(
      expect.arrayContaining(["open", "context", "close", "append", "read"]),
    );
    for (const value of [output, dump()]) expect(value).not.toMatch(/SECRET|secret/);
  });

  it("lists every reason of the existing vocabularies", () => {
    for (const reason of GIT_UNAVAILABLE_REASONS) {
      expect(TRACE_DAILY_BASELINES).toContain(reason);
      expect(TRACE_DAILY_STATE_REASONS).toContain(reason);
    }
  });
});
