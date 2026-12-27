import { describe, expect, it } from "vitest";
import {
  normalizeTraceEvent,
  parseDiagnosticsOptions,
  toTraceView,
  TRACE_DAILY_STATE_REASONS,
  TRACE_S4_STATE_REASONS,
} from "../../../src/core/diagnostic-trace/events";

// Matches /^[A-Z][A-Z0-9_]{0,63}$/, so a format check alone would let it through.
const LOOKALIKE = "AKIAIOSFODNN7EXAMPLE";
const DIGEST = "a".repeat(64);
const off = (reason: string) => ({ state: "OFF" as const, reason });
const ON_VIEW = { daily: "READY", s4: "ON", routing: "ON" } as const;

describe("parseDiagnosticsOptions", () => {
  it.each([
    [undefined, "DISABLED"],
    [{ enabled: false }, "DISABLED"],
    [{ enabled: true }, "ENABLED"],
    [{ enabled: "yes" }, "CONFIG_INVALID"],
    [{ enabled: true, x: 1 }, "CONFIG_INVALID"],
    [null, "CONFIG_INVALID"],
  ])("parses %j as %s", (raw, expected) => expect(parseDiagnosticsOptions(raw)).toBe(expected));

  it("does not throw on a hostile value", () => {
    const hostile = new Proxy(
      {},
      {
        ownKeys: () => {
          throw new Error("boom");
        },
      },
    );
    expect(parseDiagnosticsOptions(hostile)).toBe("CONFIG_INVALID");
  });
});

describe("normalizeTraceEvent", () => {
  it.each([
    { kind: "S4", code: "ON_FAILED", reason: LOOKALIKE },
    { kind: "ROUTING", code: "ON_FAILED", reason: LOOKALIKE },
    { kind: "DAILY", code: "ON_FAILED", reason: LOOKALIKE },
    { kind: "DAILY", code: "ON", epoch: 1, baseline: LOOKALIKE },
    {
      kind: "CONTEXT",
      code: "ADDED",
      view: { daily: off(LOOKALIKE), s4: off(LOOKALIKE), routing: off(LOOKALIKE) },
    },
  ])("replaces an unlisted reason in %j", (event) => {
    const text = JSON.stringify(normalizeTraceEvent(event));
    expect(text).toContain("UNKNOWN_REASON");
    expect(text).not.toContain(LOOKALIKE);
  });

  it("rejects an unlisted kind, code or value and strips unknown fields", () => {
    expect(normalizeTraceEvent({ kind: LOOKALIKE, code: "ON" })).toBeNull();
    expect(normalizeTraceEvent({ kind: "S4", code: LOOKALIKE })).toBeNull();
    expect(
      normalizeTraceEvent({ kind: "CONTEXT", code: "OMITTED", reason: "SCOPE_MISMATCH" }),
    ).toBeNull();
    expect(normalizeTraceEvent({ kind: "S4", code: "ON", path: "/home/x" })).toEqual({
      kind: "S4",
      code: "ON",
    });
  });

  it.each([
    { kind: "DAILY", code: "ON", epoch: 2, baseline: "OK" },
    { kind: "DAILY", code: "ON_FAILED", reason: "INTERNAL_ERROR" },
    { kind: "DAILY", code: "OFF_EXPLICIT" },
    { kind: "S4", code: "ON" },
    { kind: "ROUTING", code: "OFF_EXPLICIT" },
    { kind: "S4", code: "ON_FAILED", reason: "NATIVE_READ_FAILED" },
    { kind: "ROUTING", code: "ON_FAILED", reason: "SESSION_CAPACITY" },
    { kind: "WORKTREE_CREATE", code: "COMPLETED" },
    { kind: "MOVED", code: "AWAY", to: DIGEST, seq: 0 },
    { kind: "MOVED", code: "AWAY", to: "OTHER_PROJECT", seq: 3 },
    { kind: "MOVED", code: "AWAY", to: "WORKSPACE", seq: 3 },
    { kind: "CONTEXT", code: "ADDED", view: "LOCATION_MISMATCH" },
    { kind: "CONTEXT", code: "ADDED", view: ON_VIEW },
    { kind: "CONTEXT", code: "OMITTED", reason: "ADD_FAILED" },
  ])("keeps %j as a frozen copy", (event) => {
    const result = normalizeTraceEvent(event);
    expect(result).toEqual(event);
    expect(result).not.toBe(event);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it.each([
    null,
    "S4",
    [],
    { kind: "DAILY", code: "ON", epoch: -1, baseline: "OK" },
    { kind: "DAILY", code: "ON", epoch: "1", baseline: "OK" },
    { kind: "MOVED", code: "AWAY", to: "/home/x", seq: 1 },
    { kind: "MOVED", code: "AWAY", to: LOOKALIKE, seq: 1 },
    { kind: "MOVED", code: "AWAY", to: DIGEST, seq: 1.5 },
    { kind: "WORKTREE_CREATE", code: "DONE" },
    { kind: "CONTEXT", code: "ADDED", view: { ...ON_VIEW, daily: "ON" } },
    {
      kind: "CONTEXT",
      code: "ADDED",
      view: { ...ON_VIEW, s4: { state: LOOKALIKE, reason: "DISPOSED" } },
    },
  ])("rejects %j", (event) => expect(normalizeTraceEvent(event)).toBeNull());

  it("returns null when reading the value throws", () => {
    const hostile = {
      get kind(): string {
        throw new Error("boom");
      },
    };
    expect(normalizeTraceEvent(hostile)).toBeNull();
  });
});

describe("toTraceView", () => {
  it("keeps every listed reason unchanged", () => {
    for (const reason of TRACE_DAILY_STATE_REASONS) {
      const view = toTraceView({
        daily: off(reason),
        s4: { state: "ON" },
        routing: { state: "ON" },
      });
      expect(view.daily).toEqual(off(reason));
    }
    for (const reason of TRACE_S4_STATE_REASONS) {
      const view = toTraceView({
        daily: { state: "READY" },
        s4: off(reason),
        routing: off(reason),
      });
      expect([view.s4, view.routing]).toEqual([off(reason), off(reason)]);
    }
  });

  it("replaces a lookalike in one feature without touching the others", () => {
    expect(
      toTraceView({ daily: { state: "READY" }, s4: off(LOOKALIKE), routing: off("ON_PENDING") }),
    ).toEqual({
      daily: "READY",
      s4: off("UNKNOWN_REASON"),
      routing: off("ON_PENDING"),
    });
  });

  it("shows an unusable state as UNKNOWN without echoing it", () => {
    const view = toTraceView({
      daily: { state: LOOKALIKE } as never,
      s4: null as never,
      routing: { state: "ON" },
    });
    expect(view).toEqual({
      daily: { state: "UNKNOWN", reason: "STATE_INVALID" },
      s4: { state: "UNKNOWN", reason: "STATE_INVALID" },
      routing: "ON",
    });
  });
});

describe("follow session move vocabulary", () => {
  const ARRIVED = { kind: "FOLLOW", code: "ARRIVED", daily: "REACTIVATE", s4: "LOCAL_STATE", routing: "NOT_PERMITTED" };

  it.each([
    { kind: "DAILY", code: "OFF_BY_OWNER_ELSEWHERE" },
    { kind: "S4", code: "OFF_BY_OWNER_ELSEWHERE" },
    { kind: "ROUTING", code: "OFF_BY_OWNER_ELSEWHERE" },
    ARRIVED,
    { ...ARRIVED, daily: "OWNER_OFF" },
    { kind: "FOLLOW", code: "WAIT_LIMIT" },
    { kind: "FOLLOW", code: "REFUSED", reason: "OTHER_REPOSITORY" },
    { kind: "FOLLOW", code: "REFUSED", reason: "ROOT_UNVERIFIED" },
    { kind: "FOLLOW", code: "REFUSED", reason: "SUPERSEDED" },
  ])("keeps %j", (event) => {
    expect(normalizeTraceEvent({ ...event, path: "/home/x" })).toEqual(event);
  });

  it.each([
    { ...ARRIVED, s4: LOOKALIKE },
    { kind: "FOLLOW", code: "ARRIVED", daily: "REACTIVATE" },
    { kind: "FOLLOW", code: LOOKALIKE },
    { kind: "FOLLOW", code: "REFUSED", reason: LOOKALIKE },
  ])("rejects %j", (event) => {
    expect(normalizeTraceEvent(event)).toBeNull();
  });

  it("accepts OFF_BY_OWNER_ELSEWHERE as a state reason", () => {
    expect(TRACE_DAILY_STATE_REASONS).toContain("OFF_BY_OWNER_ELSEWHERE");
    expect(TRACE_S4_STATE_REASONS).toContain("OFF_BY_OWNER_ELSEWHERE");
  });
});
