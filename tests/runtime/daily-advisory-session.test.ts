import { describe, expect, it } from "vitest";
import {
  ADVISORY_BUFFER_CAP,
  createAdvisorySessions,
} from "../../src/runtime/daily-advisory-session";

function hook(
  sessionID: string,
  id: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { tool: "shell", sessionID, messageID: "m1", id, input: { command: "ls" }, ...extra };
}

describe("createAdvisorySessions", () => {
  it("defaults to OFF and toggles ON/OFF", () => {
    const s = createAdvisorySessions();
    expect(s.isOn("a")).toBe(false);
    expect(s.snapshot("a")).toBeNull();
    s.turnOn("a", { head: "x" });
    expect(s.isOn("a")).toBe(true);
    expect(s.snapshot("a")?.epoch).toBe(1);
    expect(s.snapshot("a")?.baseline).toEqual({ head: "x" });
    s.turnOff("a");
    expect(s.isOn("a")).toBe(false);
    expect(s.snapshot("a")).toBeNull();
  });

  it("isolates sessions", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.turnOn("b", null);
    s.observe(hook("a", "c1"), "BEFORE");
    s.observe(hook("b", "c2"), "BEFORE");
    expect(s.snapshot("a")?.events.map((e) => e.callId)).toEqual(["c1"]);
    expect(s.snapshot("b")?.events.map((e) => e.callId)).toEqual(["c2"]);
  });

  it("increments epoch after OFF/ON and drops OFF-period events", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe(hook("a", "c1"), "BEFORE");
    s.turnOff("a");
    s.observe(hook("a", "c2"), "BEFORE");
    s.turnOn("a", null);
    const snap = s.snapshot("a");
    expect(snap?.epoch).toBe(2);
    expect(snap?.events).toEqual([]);
  });

  it("omits an invalidated baseline reason that is not allowlisted", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", { state: "OK" });

    s.invalidateBaseline("a", 1, "UNTRUSTED_REASON" as never);

    expect(s.snapshot("a")?.baseline).toEqual({ state: "UNAVAILABLE" });
  });

  it("omits an invalid initial baseline reason that is not allowlisted", () => {
    const s = createAdvisorySessions();

    s.turnOn("a", { state: "UNAVAILABLE", reason: "UNTRUSTED_REASON" });

    expect(s.snapshot("a")?.baseline).toEqual({ state: "UNAVAILABLE" });
  });

  it("caps the buffer and sets truncated", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    for (let i = 0; i < ADVISORY_BUFFER_CAP + 1; i += 1) s.observe(hook("a", `c${i}`), "BEFORE");
    const snap = s.snapshot("a");
    expect(snap?.events.length).toBe(ADVISORY_BUFFER_CAP);
    expect(snap?.truncated).toBe(true);
    expect(snap?.events[0]?.callId).toBe("c0");
  });

  it("sets foreignActivity on every ON epoch for any non-ON session event", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.turnOn("b", null);
    expect(s.snapshot("a")?.foreignActivity).toBe(false);
    s.observe(hook("z", "c1", { tool: "edit" }), "AFTER");
    expect(s.snapshot("a")?.foreignActivity).toBe(true);
    expect(s.snapshot("b")?.foreignActivity).toBe(true);
    expect(s.snapshot("a")?.events).toEqual([]);
  });

  it("sets otherOnSessions when more than one session is ON", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    expect(s.snapshot("a")?.otherOnSessions).toBe(false);
    s.turnOn("b", null);
    expect(s.snapshot("a")?.otherOnSessions).toBe(true);
    expect(s.snapshot("b")?.otherOnSessions).toBe(true);
    s.turnOff("b");
    expect(s.snapshot("a")?.otherOnSessions).toBe(true);
  });

  it("persists overlapping-session uncertainty after the other session turns OFF", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.turnOn("b", null);
    expect(s.snapshot("a")?.otherOnSessions).toBe(true);
    expect(s.snapshot("b")?.otherOnSessions).toBe(true);

    s.turnOff("b");

    expect(s.snapshot("a")?.otherOnSessions).toBe(true);
    expect(s.snapshot("a")?.events).toEqual([]);
  });

  it("starts a new epoch without overlap uncertainty when no other session is ON", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.turnOn("b", null);
    s.turnOff("b");
    s.turnOff("a");
    s.observe(hook("a", "off-period"), "BEFORE");

    s.turnOn("a", null);

    expect(s.snapshot("a")?.epoch).toBe(2);
    expect(s.snapshot("a")?.otherOnSessions).toBe(false);
    expect(s.snapshot("a")?.events).toEqual([]);
  });

  it("never throws on malformed input and records nothing", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    expect(() => s.observe(undefined, "BEFORE")).not.toThrow();
    expect(() => s.observe({ tool: 1 }, "AFTER")).not.toThrow();
    expect(() => s.observe(null, "AFTER")).not.toThrow();
    expect(() => s.observe({ tool: "shell", sessionID: "a", input: 5 }, "BEFORE")).not.toThrow();
    expect(s.snapshot("a")?.events).toEqual([]);
    expect(s.snapshot("a")?.foreignActivity).toBe(false);
  });

  it("does not invalidate ON sessions for non-ON events without a valid call id", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);

    s.observe({ sessionID: "other", tool: "shell" }, "BEFORE");
    expect(s.snapshot("a")?.foreignActivity).toBe(false);
    s.observe({ sessionID: "other", tool: "shell", id: 1 }, "AFTER");
    expect(s.snapshot("a")?.foreignActivity).toBe(false);

    s.observe(hook("other", "valid-call"), "BEFORE");
    expect(s.snapshot("a")?.foreignActivity).toBe(true);
  });

  it("ignores empty call ids instead of colliding in the event index", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);

    s.observe(hook("a", ""), "BEFORE");
    s.observe(hook("a", "", { input: { command: "bun test" } }), "BEFORE");

    expect(s.snapshot("a")?.events).toEqual([]);
  });

  it("classifies test commands and keeps one event per callId across AFTER", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    const test = hook("a", "t1", { input: { command: "vitest run tests/x.test.ts" } });
    s.observe(test, "BEFORE");
    expect(s.snapshot("a")?.events).toEqual([
      { callId: "t1", tool: "shell", kind: "TEST", outcome: null },
    ]);
    s.observe({ ...test, status: "completed", result: { metadata: { exitCode: 0 } } }, "AFTER");
    const events = s.snapshot("a")?.events ?? [];
    expect(events).toHaveLength(1);
    expect(events[0]?.outcome).toBe("UNKNOWN");
  });

  it("preserves a BEFORE test candidate when AFTER omits its command", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe(hook("a", "t1", { input: { command: "vitest" } }), "BEFORE");

    s.observe(
      {
        tool: "shell",
        sessionID: "a",
        messageID: "m1",
        id: "t1",
        status: "completed",
        result: { metadata: { exitCode: 0 } },
      },
      "AFTER",
    );

    expect(s.snapshot("a")?.events).toEqual([
      { callId: "t1", tool: "shell", kind: "TEST", outcome: "UNKNOWN" },
    ]);
  });

  it("maps exit codes: nonzero RED, exit alias, non-integer UNKNOWN", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    const base = { input: { command: "vitest" } };
    for (const id of ["r", "u1", "u2"]) s.observe(hook("a", id, base), "BEFORE");
    s.observe(
      hook("a", "r", { ...base, status: "completed", result: { metadata: { exit: 1 } } }),
      "AFTER",
    );
    s.observe(
      hook("a", "u1", { ...base, status: "completed", result: { metadata: { exitCode: "0" } } }),
      "AFTER",
    );
    s.observe(hook("a", "u2", { ...base, status: "error", error: "boom" }), "AFTER");
    const o = Object.fromEntries((s.snapshot("a")?.events ?? []).map((e) => [e.callId, e.outcome]));
    expect(o).toEqual({ r: "UNKNOWN", u1: "UNKNOWN", u2: "UNKNOWN" });
  });

  it("maps unsupported completion statuses to UNKNOWN outcomes", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    const test = hook("a", "invalid-status", {
      input: { command: "bun test" },
      status: "unexpected",
      result: { metadata: { exitCode: 0 } },
    });
    s.observe(test, "BEFORE");
    s.observe(test, "AFTER");
    expect(s.snapshot("a")?.events[0]?.outcome).toBe("UNKNOWN");
  });

  it("classifies non-shell tools as OTHER even with a test-like command", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe(hook("a", "o", { tool: "edit", input: { command: "bun test" } }), "BEFORE");
    expect(s.snapshot("a")?.events[0]?.kind).toBe("OTHER");
  });

  it("never stores command text and returns immutable copies", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe(hook("a", "t1", { input: { command: "bun test SECRET-ARG" } }), "BEFORE");
    const snap = s.snapshot("a");
    expect(JSON.stringify(snap)).not.toContain("SECRET-ARG");
    expect(Object.isFrozen(snap)).toBe(true);
    expect(Object.isFrozen(snap?.events)).toBe(true);
    expect(() => {
      (snap?.events as unknown as unknown[]).push({});
    }).toThrow();
    s.observe(hook("a", "t2"), "BEFORE");
    expect(snap?.events).toHaveLength(1);
    expect(s.snapshot("a")?.events).toHaveLength(2);
  });

  it("does not expose the backing Map through the ReadonlyMap forEach callback", () => {
    const s = createAdvisorySessions();
    const source = new Map([["safe", "value"]]);
    s.turnOn("a", source);
    const baseline = s.snapshot("a")?.baseline as ReadonlyMap<string, string>;

    baseline.forEach((_value, _key, passedMap) => {
      expect(() => (passedMap as Map<string, string>).set("injected", "mutation")).toThrow();
    });

    expect(baseline.get("injected")).toBeUndefined();
    expect(source.has("injected")).toBe(false);
  });

  it("ignores an AFTER whose BEFORE belongs to a previous epoch", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe(hook("a", "c1", { input: { command: "bun test" } }), "BEFORE");
    s.turnOff("a");
    s.turnOn("a", null);
    s.observe(
      hook("a", "c1", {
        input: { command: "bun test" },
        status: "completed",
        result: { metadata: { exitCode: 0 } },
      }),
      "AFTER",
    );
    expect(s.snapshot("a")?.epoch).toBe(2);
    expect(s.snapshot("a")?.events).toEqual([]);
  });

  it("keeps truncated false at exactly the cap", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    for (let i = 0; i < ADVISORY_BUFFER_CAP; i += 1) s.observe(hook("a", `c${i}`), "BEFORE");
    expect(s.snapshot("a")?.events.length).toBe(ADVISORY_BUFFER_CAP);
    expect(s.snapshot("a")?.truncated).toBe(false);
  });

  it("after truncation updates recorded calls and ignores dropped calls", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    const cmd = { input: { command: "bun test" } };
    for (let i = 0; i < ADVISORY_BUFFER_CAP; i += 1) s.observe(hook("a", `c${i}`, cmd), "BEFORE");
    s.observe(hook("a", "dropped", cmd), "BEFORE");
    const done = { ...cmd, status: "completed", result: { metadata: { exitCode: 0 } } };
    s.observe(hook("a", "c0", done), "AFTER");
    s.observe(hook("a", "dropped", done), "AFTER");
    const snap = s.snapshot("a");
    expect(snap?.truncated).toBe(true);
    expect(snap?.events.length).toBe(ADVISORY_BUFFER_CAP);
    expect(snap?.events[0]?.outcome).toBe("UNKNOWN");
    expect(snap?.events.some((e) => e.callId === "dropped")).toBe(false);
  });

  it("does not throw on hostile input and records nothing", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    const getter = {
      get sessionID(): string {
        throw new Error("boom");
      },
    };
    const proxy = new Proxy(
      {},
      {
        get(): never {
          throw new Error("boom");
        },
        has(): never {
          throw new Error("boom");
        },
      },
    );
    const cyclic: Record<string, unknown> = { tool: 1 };
    cyclic["self"] = cyclic;
    for (const bad of [getter, proxy, cyclic]) {
      expect(() => s.observe(bad, "BEFORE")).not.toThrow();
      expect(() => s.observe(bad, "AFTER")).not.toThrow();
    }
    expect(s.snapshot("a")?.events).toEqual([]);
  });

  it("turnOn on an already-ON session resets the buffer and bumps the epoch", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe(hook("a", "c1"), "BEFORE");
    s.turnOn("a", null);
    expect(s.snapshot("a")?.epoch).toBe(2);
    expect(s.snapshot("a")?.events).toEqual([]);
  });

  it("deep-clones and freezes the baseline", () => {
    const s = createAdvisorySessions();
    const b = { head: "x", files: new Map([["f", "1"]]), list: ["a"] };
    s.turnOn("a", b);
    b.head = "mut";
    b.files.set("g", "2");
    b.list.push("z");
    type B = { head: string; files: ReadonlyMap<string, string>; list: string[] };
    const first = s.snapshot("a")?.baseline as B;
    expect(first.head).toBe("x");
    expect(first.files.get("f")).toBe("1");
    expect(first.files.has("g")).toBe(false);
    expect(first.files.size).toBe(1);
    expect([...first.files]).toEqual([["f", "1"]]);
    expect([...first.files.keys()]).toEqual(["f"]);
    expect([...first.files.values()]).toEqual(["1"]);
    const entries: Array<[string, string]> = [];
    first.files.forEach((value, key) => entries.push([key, value]));
    expect(entries).toEqual([["f", "1"]]);
    expect(first.list).toEqual(["a"]);
    expect(() => {
      first.head = "y";
    }).toThrow();
    expect(() => {
      (first.files as unknown as Map<string, string>).set("h", "3");
    }).toThrow();
    expect(() => {
      first.list.push("q");
    }).toThrow();
    const second = s.snapshot("a")?.baseline as B;
    expect(second.head).toBe("x");
    expect(second.files.size).toBe(1);
  });
});
