import { describe, expect, it } from "vitest";
import type { TraceEvent, TraceView } from "../../../src/core/diagnostic-trace/events";
import {
  formatTrace,
  formatTraceUnavailable,
  TRACE_LINE_PATTERNS,
  type TraceEntry,
  type TraceInstance,
  type TraceSnapshot,
} from "../../../src/core/diagnostic-trace/format";

const A = "1f0c9a77e2b14d05";
const B = "8ab2d6430c9e71f8";
const LOC_A = "a".repeat(64);
const LOC_B = "b".repeat(64);
const LOC_C = "c".repeat(64);
const day = (time: string): string => `2026-12-26T${time}Z`;
const NO_RECORD = { state: "OFF", reason: "NO_RECORD_IN_THIS_INSTANCE" } as const;
const NO_UNATTRIBUTED = { SCOPE_MISMATCH: 0, SESSION_READ_FAILED: 0, EVENT: 0 } as const;

const entry = (
  seq: number,
  time: string,
  instance: string,
  event: TraceEvent,
  extra: Partial<TraceEntry> = {},
): TraceEntry => ({
  seq,
  at: day(time),
  lastAt: day(time),
  count: 1,
  instance,
  loc: instance === A ? LOC_A : LOC_B,
  event,
  ...extra,
});

const instanceA: TraceInstance = {
  instance: A,
  loc: LOC_A,
  started: day("13:05:10"),
  ended: null,
  context: "REGISTERED",
};
const instanceB: TraceInstance = {
  instance: B,
  loc: LOC_B,
  started: day("13:11:45"),
  ended: null,
  context: "REGISTERED",
};

const VIEW_A: TraceView = { daily: "READY", s4: "ON", routing: NO_RECORD };
const VIEW_B: TraceView = {
  daily: { state: "OFF", reason: "NO_EPOCH_IN_THIS_INSTANCE" },
  s4: NO_RECORD,
  routing: NO_RECORD,
};

/** Mirrors the design §8 example. */
const example: TraceSnapshot = {
  sharing: "PROCESS",
  since: day("13:05:10"),
  here: LOC_B,
  attributed: true,
  current: B,
  currentUnattributed: { ...NO_UNATTRIBUTED, SESSION_READ_FAILED: 1 },
  entries: [
    entry(1, "13:08:53", A, { kind: "DAILY", code: "ON", epoch: 1, baseline: "OK" }),
    entry(2, "13:08:54", A, { kind: "S4", code: "ON" }),
    entry(
      3,
      "13:08:55",
      A,
      { kind: "CONTEXT", code: "ADDED", view: VIEW_A },
      { count: 9, lastAt: day("13:11:40") },
    ),
    entry(4, "13:11:43", A, { kind: "WORKTREE_CREATE", code: "COMPLETED" }),
    entry(5, "13:11:44", A, { kind: "MOVED", code: "AWAY", to: LOC_B, seq: 7 }),
    entry(
      6,
      "13:11:47",
      B,
      { kind: "CONTEXT", code: "ADDED", view: VIEW_B },
      { count: 37, lastAt: day("13:19:01") },
    ),
  ],
  instances: [instanceA, instanceB],
  dropped: 0,
  evictedSessions: 0,
  recordFailures: 0,
  moves: "ACTIVE",
};

const NOTE =
  "trace.note=Missing events are not proof that nothing happened. Events before journalSince, in another process, in an instance with diagnostics off, not attributed to a session, or dropped are unknown.";
const LOCATION =
  "trace.location=Each location is where the record was made, not where the session is now. Only MOVED lines show an observed move. Lines are in arrival order. instanceUnattributed is not specific to this session.";

const EXPECTED = [
  "trace: past events of this session, not current state. sharing=PROCESS events=6 dropped=0",
  "trace.process: all sessions in this server process, not this session. journalSince=2026-12-26T13:05:10Z evictedSessions=0 recordFailures=0",
  "trace.instance: 1f0c9a77e2b14d05 loc=OTHER_1 started=2026-12-26T13:05:10Z ended=NOT_OBSERVED context=REGISTERED",
  "trace.instance: 8ab2d6430c9e71f8 loc=HERE started=2026-12-26T13:11:45Z ended=NOT_OBSERVED context=REGISTERED instanceUnattributed=SESSION_READ_FAILED:1",
  "trace.1: 2026-12-26T13:08:53Z 1f0c9a77e2b14d05 OTHER_1 DAILY ON epoch=1 baseline=OK",
  "trace.2: 2026-12-26T13:08:54Z 1f0c9a77e2b14d05 OTHER_1 S4 ON",
  "trace.3: 2026-12-26T13:08:55Z 1f0c9a77e2b14d05 OTHER_1 CONTEXT ADDED daily=READY s4=ON routing=OFF:NO_RECORD_IN_THIS_INSTANCE count=9 last=2026-12-26T13:11:40Z",
  "trace.4: 2026-12-26T13:11:43Z 1f0c9a77e2b14d05 OTHER_1 WORKTREE_CREATE COMPLETED",
  "trace.5: 2026-12-26T13:11:44Z 1f0c9a77e2b14d05 OTHER_1 MOVED AWAY to=HERE",
  "trace.6: 2026-12-26T13:11:47Z 8ab2d6430c9e71f8 HERE CONTEXT ADDED daily=OFF:NO_EPOCH_IN_THIS_INSTANCE s4=OFF:NO_RECORD_IN_THIS_INSTANCE routing=OFF:NO_RECORD_IN_THIS_INSTANCE count=37 last=2026-12-26T13:19:01Z",
  "trace.coverage: launch=NOT_OBSERVED worktreeCreate=NATIVE_TOOL_ONLY moves=ACTIVE provider=NOT_OBSERVED llm=NOT_OBSERVED nativeExecution=NOT_OBSERVED",
  NOTE,
  LOCATION,
];

const eventLines = (lines: readonly string[]): string[] =>
  lines.filter((line) => /^trace\.\d+:/.test(line));
const tail = (line: string): string => line.replace(/^trace\.\d+: \S+ \S+ \S+ /, "");
const withEntries = (
  entries: readonly TraceEntry[],
  extra: Partial<TraceSnapshot> = {},
): TraceSnapshot => ({
  ...example,
  entries,
  instances: [instanceA, instanceB],
  ...extra,
});

describe("formatTrace", () => {
  it("renders the design example line by line", () => {
    expect(formatTrace(example)).toEqual(EXPECTED);
  });

  it("says that nothing is retained when there are no entries", () => {
    const lines = formatTrace({ ...example, entries: [], instances: [instanceB] });
    expect(lines).toContain("trace.events: NOT_OBSERVED (no retained record)");
  });

  it("adds no inference when a late result arrives after a move", () => {
    const lines = formatTrace(
      withEntries([
        entry(1, "13:00:00", A, { kind: "S4", code: "ON" }),
        entry(2, "13:00:01", A, { kind: "MOVED", code: "AWAY", to: LOC_B, seq: 1 }),
        entry(3, "13:00:02", B, { kind: "CONTEXT", code: "ADDED", view: VIEW_B }),
        entry(4, "13:00:03", A, { kind: "S4", code: "ON_FAILED", reason: "ACTIVATION_FAILED" }),
      ]),
    );
    const events = eventLines(lines);
    expect(events.map(tail)).toEqual([
      "S4 ON",
      "MOVED AWAY to=HERE",
      expect.stringContaining("CONTEXT ADDED"),
      "S4 ON_FAILED reason=ACTIVATION_FAILED",
    ]);
    expect(events[3]).toContain(`${A} OTHER_1 S4 ON_FAILED`);
    expect(events.filter((line) => line.includes(" MOVED "))).toHaveLength(1);
  });

  it("keeps arrival order when the move arrives late", () => {
    const lines = formatTrace(
      withEntries([
        entry(1, "13:00:02", B, { kind: "CONTEXT", code: "ADDED", view: VIEW_B }),
        entry(2, "13:00:01", A, { kind: "MOVED", code: "AWAY", to: LOC_B, seq: 1 }),
      ]),
    );
    expect(eventLines(lines).map(tail)).toEqual([
      expect.stringContaining("CONTEXT"),
      "MOVED AWAY to=HERE",
    ]);
  });

  it("does not infer a move or a gap from two locations", () => {
    const events = eventLines(
      formatTrace(
        withEntries([
          entry(1, "13:00:00", A, { kind: "S4", code: "ON" }),
          entry(2, "13:00:01", B, { kind: "S4", code: "OFF_EXPLICIT" }),
        ]),
      ),
    );
    expect(events).toHaveLength(2);
    expect(events.join("\n")).not.toMatch(/MOVED|gap|move=/);
  });

  it("shows every result recorded at one location", () => {
    const events = eventLines(
      formatTrace(
        withEntries(
          [
            entry(1, "13:00:00", B, { kind: "S4", code: "ON" }),
            entry(2, "13:00:01", B, { kind: "S4", code: "OFF_EXPLICIT" }),
            entry(3, "13:00:02", B, { kind: "S4", code: "ON" }),
          ],
          { instances: [instanceB] },
        ),
      ),
    );
    expect(events.map(tail)).toEqual(["S4 ON", "S4 OFF_EXPLICIT", "S4 ON"]);
  });

  it.each([
    [LOC_B, "to=HERE"],
    [LOC_C, "to=OTHER_2"],
    ["OTHER_PROJECT", "to=OTHER_PROJECT"],
    ["WORKSPACE", "to=WORKSPACE"],
  ])("labels a destination %s", (to, expected) => {
    const lines = formatTrace(
      withEntries([entry(1, "13:00:00", A, { kind: "MOVED", code: "AWAY", to, seq: 1 })]),
    );
    expect(tail(eventLines(lines)[0] ?? "")).toBe(`MOVED AWAY ${expected}`);
  });

  it("shows no event of an unattributed session", () => {
    const lines = formatTrace({
      ...example,
      attributed: false,
      entries: [],
      instances: [instanceB],
      currentUnattributed: { SCOPE_MISMATCH: 2, SESSION_READ_FAILED: 0, EVENT: 1 },
    });
    expect(lines[0]).toBe(
      "trace: past events of this session, not current state. sharing=PROCESS events=UNAVAILABLE dropped=UNAVAILABLE",
    );
    expect(lines).toContain("trace.events: UNAVAILABLE (SESSION_NOT_ATTRIBUTED)");
    expect(eventLines(lines)).toEqual([]);
    const instances = lines.filter((line) => line.startsWith("trace.instance:"));
    expect(instances).toHaveLength(1);
    expect(instances[0]).toContain("instanceUnattributed=SCOPE_MISMATCH:2,EVENT:1");
  });

  it("shows NONE when the current instance has no unattributed input", () => {
    const lines = formatTrace({ ...example, currentUnattributed: NO_UNATTRIBUTED });
    expect(lines[3]).toMatch(/instanceUnattributed=NONE$/);
    expect(lines[2]).not.toContain("instanceUnattributed");
  });

  it("refuses a snapshot that carries an unrelated instance", () => {
    const unrelated: TraceInstance = { ...instanceA, instance: "0".repeat(16) };
    expect(formatTrace({ ...example, instances: [instanceA, instanceB, unrelated] })).toEqual([
      "trace: UNKNOWN",
    ]);
  });

  it("refuses entries for an unattributed session", () => {
    expect(formatTrace({ ...example, attributed: false })).toEqual(["trace: UNKNOWN"]);
  });

  it("puts process counters on the process line only", () => {
    const lines = formatTrace({ ...example, evictedSessions: 3, recordFailures: 4 });
    const holders = lines.filter((line) => /evictedSessions=|recordFailures=/.test(line));
    expect(holders).toEqual([
      expect.stringMatching(/^trace\.process: .*evictedSessions=3 recordFailures=4$/),
    ]);
  });

  it("shows dropped events and an instance that is no longer known", () => {
    const lines = formatTrace({ ...example, dropped: 3, instances: [instanceB] });
    expect(lines[0]).toContain("dropped=3");
    expect(lines).toContain(
      `trace.instance: ${A} loc=OTHER_1 started=UNKNOWN ended=UNKNOWN context=UNKNOWN`,
    );
  });

  it("keeps every line within the patterns and 400 characters, without location digests", () => {
    const longest = { state: "UNAVAILABLE", reason: "OFF_EXPLICIT_IN_THIS_INSTANCE" } as const;
    const valid = [
      formatTrace(
        withEntries(
          [
            entry(
              1,
              "13:00:00",
              A,
              {
                kind: "CONTEXT",
                code: "ADDED",
                view: { daily: longest, s4: longest, routing: longest },
              },
              { count: Number.MAX_SAFE_INTEGER },
            ),
            entry(2, "13:00:00", A, { kind: "MOVED", code: "AWAY", to: LOC_C, seq: 1 }),
            entry(3, "13:00:00", A, { kind: "DAILY", code: "ON_FAILED", reason: "INTERNAL_ERROR" }),
            entry(4, "13:00:00", A, { kind: "DAILY", code: "OFF_EXPLICIT" }),
            entry(5, "13:00:00", A, {
              kind: "ROUTING",
              code: "ON_FAILED",
              reason: "UNKNOWN_REASON",
            }),
            entry(6, "13:00:00", A, {
              kind: "CONTEXT",
              code: "OMITTED",
              reason: "DUPLICATE_MARKER",
            }),
            entry(7, "13:00:00", A, { kind: "CONTEXT", code: "ADDED", view: "LOCATION_MISMATCH" }),
          ],
          { since: "UNKNOWN", sharing: "INSTANCE_ONLY", moves: "UNAVAILABLE" },
        ),
      ),
      formatTrace({ ...example, attributed: false, entries: [], instances: [instanceB] }),
      formatTrace({ ...example, entries: [], instances: [instanceB] }),
    ];
    // UNKNOWN is itself an allowed line, so the patterns alone would accept a fallback.
    expect(valid.map((result) => eventLines(result).length)).toEqual([7, 0, 0]);
    expect(valid.flat()).not.toContain("trace: UNKNOWN");
    const fallback = formatTrace({ ...example, since: "/home/x" });
    expect(fallback).toEqual(["trace: UNKNOWN"]);
    const lines = [
      ...valid.flat(),
      ...fallback,
      ...formatTraceUnavailable("CONFIG_INVALID"),
      ...formatTraceUnavailable("CONTEXT_UNAVAILABLE"),
    ];
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(400);
      expect(
        TRACE_LINE_PATTERNS.some((pattern) => pattern.test(line)),
        line,
      ).toBe(true);
      expect(line).not.toMatch(/a{64}|b{64}|c{64}/);
    }
  });

  it.each([
    { ...example, since: "/home/x" },
    { ...example, current: "/home/x" },
    { ...example, dropped: -1 },
    { ...example, moves: "/home/x" as never },
    {
      ...example,
      entries: [{ ...example.entries[0]!, at: "/home/x" }],
      instances: [instanceA, instanceB],
    },
    { ...example, instances: [{ ...instanceB, context: "/home/x" as never }, instanceA] },
    null as never,
  ])("yields UNKNOWN for an invalid value (%#)", (snapshot) => {
    expect(formatTrace(snapshot)).toEqual(["trace: UNKNOWN"]);
  });

  it("formats the fixed unavailable line", () => {
    expect(formatTraceUnavailable("CONFIG_INVALID")).toEqual([
      "trace: UNAVAILABLE (CONFIG_INVALID)",
    ]);
    expect(formatTraceUnavailable("CONTEXT_UNAVAILABLE")).toEqual([
      "trace: UNAVAILABLE (CONTEXT_UNAVAILABLE)",
    ]);
  });
});

describe("follow session move lines", () => {
  it.each([
    [{ kind: "FOLLOW", code: "ARRIVED", daily: "REACTIVATE", s4: "LOCAL_STATE", routing: "NOT_PERMITTED" }, "FOLLOW ARRIVED daily=REACTIVATE s4=LOCAL_STATE routing=NOT_PERMITTED"],
    [{ kind: "FOLLOW", code: "WAIT_LIMIT" }, "FOLLOW WAIT_LIMIT"],
    [{ kind: "FOLLOW", code: "REFUSED", reason: "SUPERSEDED" }, "FOLLOW REFUSED reason=SUPERSEDED"],
    [{ kind: "DAILY", code: "OFF_BY_OWNER_ELSEWHERE" }, "DAILY OFF_BY_OWNER_ELSEWHERE"],
    [{ kind: "S4", code: "OFF_BY_OWNER_ELSEWHERE" }, "S4 OFF_BY_OWNER_ELSEWHERE"],
    [{ kind: "ROUTING", code: "OFF_BY_OWNER_ELSEWHERE" }, "ROUTING OFF_BY_OWNER_ELSEWHERE"],
  ] as const)("renders %j", (event, expected) => {
    const lines = formatTrace(withEntries([entry(1, "13:20:00", A, event)]));
    expect(eventLines(lines).map(tail)).toEqual([expected]);
    expect(lines.every((line) => TRACE_LINE_PATTERNS.some((p) => p.test(line)))).toBe(true);
  });
});
