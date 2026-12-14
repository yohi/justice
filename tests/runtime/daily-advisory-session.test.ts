import { describe, expect, it, vi } from "vitest";
import { EMPTY_REVIEW_EVIDENCE, type ReviewEvidence } from "../../src/core/daily-advisory/gap";
import {
  ADVISORY_BUFFER_CAP,
  REVIEW_ADOPTED_CAP,
  REVIEW_CALL_CAP,
  REVIEW_INBOX_SEEN_CAP,
  REVIEW_PENDING_CAP,
  TRANSITION_CAP,
  createAdvisorySessions,
  type AdvisorySessions,
} from "../../src/runtime/daily-advisory-session";
import { createObservationIdentity, type ObservationIdentity } from "../../src/runtime/observation-identity";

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

  it("preserves validated baseline invalidation diagnostics and rejects stale epochs", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", { state: "OK" });

    s.invalidateBaseline("a", 1, "TOO_MANY_CHANGES", {
      pathCount: 2_001,
      pathCountKind: "EXACT",
      maxFiles: 2_000,
    });
    expect(s.snapshot("a")?.baseline).toEqual({
      state: "UNAVAILABLE",
      reason: "TOO_MANY_CHANGES",
      diagnostics: { pathCount: 2_001, pathCountKind: "EXACT", maxFiles: 2_000 },
    });

    s.turnOff("a");
    s.turnOn("a", { state: "OK" });
    s.invalidateBaseline("a", 1, "TOO_MANY_CHANGES", {
      pathCount: 2_002,
      pathCountKind: "EXACT",
      maxFiles: 2_000,
    });
    expect(s.snapshot("a")?.baseline).toEqual({ state: "OK" });
  });

  it("drops malformed diagnostics during baseline invalidation", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", { state: "OK" });

    s.invalidateBaseline("a", 1, "TOO_MANY_CHANGES", {
      pathCount: "sensitive",
      pathCountKind: "EXACT",
      maxFiles: 2_000,
    });

    expect(s.snapshot("a")?.baseline).toEqual({
      state: "UNAVAILABLE",
      reason: "TOO_MANY_CHANGES",
    });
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
      {
        callId: "t1",
        tool: "shell",
        kind: "TEST",
        outcome: "UNKNOWN",
        reason: "TEST_RESULT_UNRECOGNIZED",
      },
    ]);
  });

  it("exit code alone never decides: no runner summary stays UNKNOWN; tool error is EXECUTION_ERROR", () => {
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
    expect(o).toEqual({ r: "UNKNOWN", u1: "UNKNOWN", u2: "EXECUTION_ERROR" });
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

describe("Native shell evidence -> outcome (real Host 2.3.2 payload shape)", () => {
  const UNITTEST_OK = "test_a (t.T.test_a) ... ok\n\n----------------------------------------------------------------------\nRan 2 tests in 0.001s\n\nOK\n";
  const UNITTEST_FAIL = "FAIL: test_a (t.T.test_a)\n----------------------------------------------------------------------\nRan 2 tests in 0.001s\n\nFAILED (failures=1)\n";
  const UNITTEST_IMPORT =
    "ERROR: test_m (unittest.loader._FailedTest.test_m)\nImportError: cannot import name 'multiply'\n----------------------------------------------------------------------\nRan 1 test in 0.000s\n\nFAILED (errors=1)\n";

  function completed(
    command: string,
    exitCode: number | null,
    text: string,
    metadata: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      input: { command },
      status: "completed",
      result: {
        output: { exitCode, output: text, wallTimeSeconds: 0.04 },
        content: [{ type: "text", text }],
        metadata: { status: "completed", truncated: false, ...(exitCode === null ? {} : { exit: exitCode }), ...metadata },
      },
    };
  }

  function run(command: string, after: Record<string, unknown>, id = "c1") {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe(hook("a", id, { input: { command } }), "BEFORE");
    s.observe(hook("a", id, after), "AFTER");
    return { s, event: s.snapshot("a")?.events[0] };
  }

  const cmd = "python3 -m unittest -v test_example";

  it("exit 1 + failed summary -> RED", () => {
    expect(run(cmd, completed(cmd, 1, UNITTEST_FAIL)).event?.outcome).toBe("RED");
  });

  it("exit 0 + passed summary -> GREEN", () => {
    expect(run(cmd, completed(cmd, 0, UNITTEST_OK)).event?.outcome).toBe("GREEN");
  });

  it("import failure (exit 1) is never RED", () => {
    const e = run(cmd, completed(cmd, 1, UNITTEST_IMPORT)).event;
    expect(e?.outcome).toBe("UNKNOWN");
    expect(e?.reason).toBe("TEST_COLLECTION_ERROR");
  });

  it("shell exec failure (127) of a recognized runner -> EXECUTION_ERROR", () => {
    const e = run("pytest -q", completed("pytest -q", 127, "bash: pytest: command not found")).event;
    expect(e?.outcome).toBe("EXECUTION_ERROR");
  });

  it("missing python runner module (exit 1) -> EXECUTION_ERROR, not RED", () => {
    const c = "python3 -m pytest";
    const e = run(c, completed(c, 1, "/usr/bin/python3: No module named pytest")).event;
    expect(e?.outcome).toBe("EXECUTION_ERROR");
  });

  it("zero tests ran (exit 5) stays UNKNOWN", () => {
    const e = run(cmd, completed(cmd, 5, "Ran 0 tests in 0.000s\n\nNO TESTS RAN\n")).event;
    expect(e?.outcome).toBe("UNKNOWN");
    expect(e?.reason).toBe("TEST_NO_TESTS_RAN");
  });

  it("foreground timeout moved to background -> UNKNOWN (not finished)", () => {
    const e = run(
      cmd,
      completed(cmd, null, "Command moved to the background", { status: "running", shellID: "sh_1" }),
    ).event;
    expect(e?.outcome).toBe("UNKNOWN");
    expect(e?.reason).toBe("TEST_NOT_FINISHED");
  });

  it("tool error: cancel -> UNKNOWN, other error -> EXECUTION_ERROR", () => {
    const cancelled = run(cmd, {
      input: { command: cmd },
      status: "error",
      error: { _tag: "Tool.Error", message: "x", metadata: { interrupted: true } },
    }).event;
    expect(cancelled?.outcome).toBe("UNKNOWN");
    expect(cancelled?.reason).toBe("TEST_CANCELLED");
    const failed = run(cmd, {
      input: { command: cmd },
      status: "error",
      error: { _tag: "Tool.Error", message: "spawn failed" },
    }).event;
    expect(failed?.outcome).toBe("EXECUTION_ERROR");
  });

  it("conflicting exit codes between output and metadata -> UNKNOWN", () => {
    const e = run(cmd, completed(cmd, 1, UNITTEST_FAIL, { exit: 0 })).event;
    expect(e?.outcome).toBe("UNKNOWN");
  });

  it("uses the BEFORE runner when AFTER omits the command", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe(hook("a", "t1", { input: { command: cmd } }), "BEFORE");
    const after = completed(cmd, 0, UNITTEST_OK);
    delete after["input"];
    s.observe({ tool: "shell", sessionID: "a", messageID: "m1", id: "t1", ...after }, "AFTER");
    expect(s.snapshot("a")?.events[0]?.outcome).toBe("GREEN");
  });

  it("first AFTER wins; duplicate AFTER and late BEFORE cannot change or double count", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe(hook("a", "t1", { input: { command: cmd } }), "BEFORE");
    s.observe(hook("a", "t1", completed(cmd, 1, UNITTEST_FAIL)), "AFTER");
    s.observe(hook("a", "t1", completed(cmd, 0, UNITTEST_OK)), "AFTER");
    s.observe(hook("a", "t1", { input: { command: cmd } }), "BEFORE");
    const events = s.snapshot("a")?.events ?? [];
    expect(events).toHaveLength(1);
    expect(events[0]?.outcome).toBe("RED");
  });

  it("AFTER without BEFORE and AFTER from a previous epoch are ignored", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe(hook("a", "t1", { input: { command: cmd } }), "BEFORE");
    s.turnOn("a", null);
    s.observe(hook("a", "t1", completed(cmd, 0, UNITTEST_OK)), "AFTER");
    s.observe(hook("a", "t2", completed(cmd, 0, UNITTEST_OK)), "AFTER");
    expect(s.snapshot("a")?.events).toEqual([]);
  });

  it("never retains command text or output text in state", () => {
    const { s } = run(cmd, completed(cmd, 1, UNITTEST_FAIL + "SECRET_TOKEN_123"));
    const dump = JSON.stringify(s.snapshot("a"));
    expect(dump).not.toContain("SECRET_TOKEN_123");
    expect(dump).not.toContain("unittest");
    expect(dump).not.toContain("test_example");
  });

  it("non-test shell calls keep outcome UNKNOWN and are OTHER", () => {
    const e = run("nonexistent-cmd-xyz", completed("nonexistent-cmd-xyz", 127, "not found")).event;
    expect(e?.kind).toBe("OTHER");
  });

  it("is OFF-safe: events for a session that is OFF are never recorded", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.turnOff("a");
    s.observe(hook("a", "t1", { input: { command: cmd } }), "BEFORE");
    s.observe(hook("a", "t1", completed(cmd, 0, UNITTEST_OK)), "AFTER");
    expect(s.snapshot("a")).toBeNull();
  });
});

describe("plan reference observation", () => {
  const read = (id: string, path: unknown, status = "completed") => ({
    tool: "read",
    sessionID: "a",
    messageID: "m1",
    id,
    input: { path },
    status,
    result: { output: undefined, content: [], metadata: {} },
  });
  const PLAN = "docs/superpowers/plans/2026-11-29-x.md";

  it("records a completed read of a plan path in the current epoch", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe({ ...read("r1", PLAN), status: undefined, result: undefined }, "BEFORE");
    s.observe(read("r1", PLAN), "AFTER");
    expect(s.snapshot("a")?.planReads).toEqual([PLAN]);
  });

  it("ignores reads without BEFORE, failed reads, non-plan paths and other tools", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe(read("r0", PLAN), "AFTER");
    s.observe({ ...read("r1", PLAN), status: undefined }, "BEFORE");
    s.observe(read("r1", PLAN, "error"), "AFTER");
    s.observe({ ...read("r2", "src/a.ts"), status: undefined }, "BEFORE");
    s.observe(read("r2", "src/a.ts"), "AFTER");
    s.observe({ ...read("r3", 42), status: undefined }, "BEFORE");
    s.observe(read("r3", 42), "AFTER");
    s.observe({ ...read("r4", PLAN), tool: "edit", status: undefined }, "BEFORE");
    s.observe({ ...read("r4", PLAN), tool: "edit" }, "AFTER");
    expect(s.snapshot("a")?.planReads).toEqual([]);
  });

  it("deduplicates, bounds the list, and resets on a new epoch", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    for (let i = 0; i < 20; i += 1) {
      const path = `docs/superpowers/plans/p${i}.md`;
      s.observe({ ...read(`r${i}`, path), status: undefined }, "BEFORE");
      s.observe(read(`r${i}`, path), "AFTER");
    }
    s.observe({ ...read("dup", "docs/superpowers/plans/p0.md"), status: undefined }, "BEFORE");
    s.observe(read("dup", "docs/superpowers/plans/p0.md"), "AFTER");
    const reads = s.snapshot("a")?.planReads ?? [];
    expect(reads.length).toBeLessThanOrEqual(8);
    expect(new Set(reads).size).toBe(reads.length);
    s.turnOn("a", null);
    expect(s.snapshot("a")?.planReads).toEqual([]);
  });

  it("does not record reads of another session or while OFF", () => {
    const s = createAdvisorySessions();
    s.turnOn("b", null);
    s.observe({ ...read("r1", PLAN), status: undefined }, "BEFORE");
    s.observe(read("r1", PLAN), "AFTER");
    expect(s.snapshot("b")?.planReads).toEqual([]);
  });
});

describe("bounded runner state and plan observation completeness (F-003/F-004)", () => {
  const PLAN = "docs/superpowers/plans/2026-11-29-x.md";
  const readCall = (id: string, path: unknown, phase: "BEFORE" | "AFTER") => ({
    tool: "read",
    sessionID: "a",
    messageID: "m1",
    id,
    input: { path },
    ...(phase === "AFTER" ? { status: "completed", result: {} } : {}),
  });
  const testCmd = { input: { command: "python3 -m unittest -v test_example" } };

  it("runner bookkeeping never grows past the event buffer (no extra per-call Map)", () => {
    const sets = vi.spyOn(Map.prototype, "set");
    try {
      const s = createAdvisorySessions();
      s.turnOn("a", null);
      sets.mockClear();
      for (let i = 0; i < ADVISORY_BUFFER_CAP + 300; i += 1) {
        s.observe(hook("a", `c${i}`, testCmd), "BEFORE");
      }
      expect(sets.mock.calls.length).toBeLessThanOrEqual(ADVISORY_BUFFER_CAP);
      expect(s.snapshot("a")?.events.length).toBe(ADVISORY_BUFFER_CAP);
      expect(s.snapshot("a")?.truncated).toBe(true);
    } finally {
      sets.mockRestore();
    }
  });

  it("a call dropped by the buffer limit is never revived by its AFTER", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    for (let i = 0; i < ADVISORY_BUFFER_CAP; i += 1) s.observe(hook("a", `c${i}`, testCmd), "BEFORE");
    s.observe(hook("a", "dropped", testCmd), "BEFORE");
    s.observe(
      {
        tool: "shell",
        sessionID: "a",
        messageID: "m1",
        id: "dropped",
        status: "completed",
        result: { output: { exitCode: 0, output: "Ran 1 test in 0.1s\n\nOK\n" }, metadata: { exit: 0 } },
      },
      "AFTER",
    );
    expect(s.snapshot("a")?.events.some((e) => e.callId === "dropped")).toBe(false);
    expect(s.snapshot("a")?.events.length).toBe(ADVISORY_BUFFER_CAP);
  });

  it("exactly 512 calls are all kept; a stored call still resolves normally", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    for (let i = 0; i < ADVISORY_BUFFER_CAP; i += 1) s.observe(hook("a", `c${i}`, testCmd), "BEFORE");
    expect(s.snapshot("a")?.truncated).toBe(false);
    s.observe(
      hook("a", "c7", {
        ...testCmd,
        status: "completed",
        result: {
          output: { exitCode: 0, output: "Ran 2 tests in 0.1s\n\nOK\n" },
          metadata: { exit: 0 },
        },
      }),
      "AFTER",
    );
    expect(s.snapshot("a")?.events[7]?.outcome).toBe("GREEN");
  });

  it("OFF/ON releases and reinitializes per-call state", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe(hook("a", "t1", testCmd), "BEFORE");
    s.turnOff("a");
    s.turnOn("a", null);
    s.observe(
      hook("a", "t1", {
        ...testCmd,
        status: "completed",
        result: { output: { exitCode: 0, output: "Ran 1 test in 0.1s\n\nOK\n" }, metadata: { exit: 0 } },
      }),
      "AFTER",
    );
    expect(s.snapshot("a")?.events).toEqual([]);
  });

  it("plan observation is complete by default and stays complete for duplicate reads", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(false);
    for (const id of ["r1", "r2"]) {
      s.observe(readCall(id, PLAN, "BEFORE"), "BEFORE");
      s.observe(readCall(id, PLAN, "AFTER"), "AFTER");
    }
    expect(s.snapshot("a")?.planReads).toEqual([PLAN]);
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(false);
  });

  it("exactly 8 distinct plan reads are complete; the 9th marks the observation incomplete", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    for (let i = 0; i < 8; i += 1) {
      const p = `docs/superpowers/plans/p${i}.md`;
      s.observe(readCall(`r${i}`, p, "BEFORE"), "BEFORE");
      s.observe(readCall(`r${i}`, p, "AFTER"), "AFTER");
    }
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(false);
    s.observe(readCall("r9", "docs/superpowers/plans/p9.md", "BEFORE"), "BEFORE");
    s.observe(readCall("r9", "docs/superpowers/plans/p9.md", "AFTER"), "AFTER");
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(true);
    expect(s.snapshot("a")?.planReads.length).toBe(8);
  });

  it("a plan read that cannot be recorded because the event buffer is full marks it incomplete", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    for (let i = 0; i < ADVISORY_BUFFER_CAP; i += 1) s.observe(hook("a", `c${i}`), "BEFORE");
    s.observe(readCall("rx", "src/a.ts", "BEFORE"), "BEFORE");
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(false);
    s.observe(readCall("rp", PLAN, "BEFORE"), "BEFORE");
    s.observe(readCall("rp", PLAN, "AFTER"), "AFTER");
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(true);
    expect(s.snapshot("a")?.planReads).toEqual([]);
  });

  it("incompleteness is per epoch and per session", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.turnOn("b", null);
    for (let i = 0; i < ADVISORY_BUFFER_CAP; i += 1) s.observe(hook("a", `c${i}`), "BEFORE");
    s.observe(readCall("rp", PLAN, "BEFORE"), "BEFORE");
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(true);
    expect(s.snapshot("b")?.planObservationIncomplete).toBe(false);
    s.turnOn("a", null);
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(false);
  });
});

describe("review follow-ups: relative plan reads and output completeness", () => {
  const readCall = (id: string, path: string, phase: "BEFORE" | "AFTER") => ({
    tool: "read",
    sessionID: "a",
    messageID: "m1",
    id,
    input: { path },
    ...(phase === "AFTER" ? { status: "completed", result: {} } : {}),
  });
  const record = (s: ReturnType<typeof createAdvisorySessions>, id: string, path: string): void => {
    s.observe(readCall(id, path, "BEFORE"), "BEFORE");
    s.observe(readCall(id, path, "AFTER"), "AFTER");
  };
  const cmd = "python3 -m unittest -v test_example";
  const after = (text: string, metadata: Record<string, unknown> = {}) => ({
    input: { command: cmd },
    status: "completed",
    result: {
      output: { exitCode: 0, output: text },
      metadata: { status: "completed", truncated: false, exit: 0, ...metadata },
    },
  });
  const run = (text: string, metadata: Record<string, unknown> = {}) => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    s.observe(hook("a", "t1", { input: { command: cmd } }), "BEFORE");
    s.observe(hook("a", "t1", after(text, metadata)), "AFTER");
    return s.snapshot("a")?.events[0];
  };
  const OK = "Ran 2 tests in 0.001s\n\nOK\n";

  it("resolves a Location-relative plan read before filtering (plans/b.md under docs/superpowers)", () => {
    const s = createAdvisorySessions({ directory: "/repo/docs/superpowers" });
    s.turnOn("a", null);
    record(s, "r1", "plans/b.md");
    record(s, "r2", "../superpowers/plans/b.md");
    record(s, "r3", "/repo/docs/superpowers/plans/b.md");
    expect(s.snapshot("a")?.planReads).toEqual(["/repo/docs/superpowers/plans/b.md"]);
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(false);
  });

  it("without a directory, only already plan-shaped paths are recorded (previous behavior)", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    record(s, "r1", "plans/b.md");
    record(s, "r2", "docs/superpowers/plans/b.md");
    expect(s.snapshot("a")?.planReads).toEqual(["docs/superpowers/plans/b.md"]);
  });

  it("non-plan relative reads stay unrecorded and do not mark incomplete", () => {
    const s = createAdvisorySessions({ directory: "/repo" });
    s.turnOn("a", null);
    record(s, "r1", "src/a.md");
    record(s, "r2", "../outside/notes.md");
    expect(s.snapshot("a")?.planReads).toEqual([]);
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(false);
  });

  it("a relative plan read that cannot be recorded (buffer full) marks incomplete", () => {
    const s = createAdvisorySessions({ directory: "/repo/docs/superpowers" });
    s.turnOn("a", null);
    for (let i = 0; i < ADVISORY_BUFFER_CAP; i += 1) s.observe(hook("a", `c${i}`), "BEFORE");
    s.observe(readCall("rp", "plans/b.md", "BEFORE"), "BEFORE");
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(true);
  });

  it("a large output with one genuine summary is still classified", () => {
    expect(run(`${"x".repeat(200_000)}\n${OK}`)?.outcome).toBe("GREEN");
  });

  it("an earlier summary-like line outside the old 16 KB window is still detected", () => {
    const spoof = "Ran 1 test in 0.001s\n\nFAILED (failures=1)\n";
    const e = run(`${spoof}${"x".repeat(200_000)}\n${OK}`);
    expect(e?.outcome).toBe("UNKNOWN");
    expect(e?.reason).toBe("TEST_RESULT_UNRECOGNIZED");
  });

  it("Host-truncated output is never trusted", () => {
    const e = run(OK, { truncated: true });
    expect(e?.outcome).toBe("UNKNOWN");
    expect(e?.reason).toBe("TEST_RESULT_UNRECOGNIZED");
  });

  it("output beyond the scan limit is UNKNOWN", () => {
    expect(run(`${"x".repeat(1_100_000)}\n${OK}`)?.outcome).toBe("UNKNOWN");
  });
});

describe("overlong plan read paths are never silently dropped", () => {
  const DIR = "/repo/docs/superpowers";
  const call = (id: string, path: string, phase: "BEFORE" | "AFTER") => ({
    tool: "read",
    sessionID: "a",
    messageID: "m1",
    id,
    input: { path },
    ...(phase === "AFTER" ? { status: "completed", result: {} } : {}),
  });
  const read = (s: ReturnType<typeof createAdvisorySessions>, id: string, path: string): void => {
    s.observe(call(id, path, "BEFORE"), "BEFORE");
    s.observe(call(id, path, "AFTER"), "AFTER");
  };
  const make = () => {
    const s = createAdvisorySessions({ directory: DIR });
    s.turnOn("a", null);
    return s;
  };

  it("a 530-char relative path that resolves to a plan is recorded as that plan", () => {
    const s = make();
    read(s, "r1", `${"./".repeat(260)}plans/b.md`);
    expect(s.snapshot("a")?.planReads).toEqual([`${DIR}/plans/b.md`]);
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(false);
  });

  it("a plan path that stays over the stored-path limit after resolution marks incomplete", () => {
    const s = make();
    read(s, "r1", `plans/${"d".repeat(600)}.md`);
    expect(s.snapshot("a")?.planReads).toEqual([]);
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(true);
  });

  it("an absurdly long .md read path marks incomplete without being resolved", () => {
    const s = make();
    read(s, "r1", `${"x/".repeat(40_000)}plans/b.md`);
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(true);
  });

  it("long non-plan reads, non-md reads, and failed long reads do not mark incomplete", () => {
    const s = make();
    read(s, "r1", `${"./".repeat(260)}src/a.md`);
    read(s, "r2", `${"x/".repeat(40_000)}notes.txt`);
    s.observe(call("r3", `plans/${"d".repeat(600)}.md`, "BEFORE"), "BEFORE");
    s.observe({ ...call("r3", `plans/${"d".repeat(600)}.md`, "AFTER"), status: "error" }, "AFTER");
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(false);
  });

  it("a long plan read lost to the full event buffer marks incomplete", () => {
    const s = make();
    for (let i = 0; i < ADVISORY_BUFFER_CAP; i += 1) s.observe(hook("a", `c${i}`), "BEFORE");
    s.observe(call("rl", `plans/${"d".repeat(600)}.md`, "BEFORE"), "BEFORE");
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(true);
  });
});

describe("absolute plan read paths are normalized like relative ones", () => {
  const call = (id: string, path: string, phase: "BEFORE" | "AFTER") => ({
    tool: "read",
    sessionID: "a",
    messageID: "m1",
    id,
    input: { path },
    ...(phase === "AFTER" ? { status: "completed", result: {} } : {}),
  });
  const make = (directory?: string) => {
    const s = createAdvisorySessions(directory === undefined ? {} : { directory });
    s.turnOn("a", null);
    return s;
  };
  const read = (s: ReturnType<typeof createAdvisorySessions>, id: string, path: string): void => {
    s.observe(call(id, path, "BEFORE"), "BEFORE");
    s.observe(call(id, path, "AFTER"), "AFTER");
  };

  it("an absolute path that leaves docs/superpowers/plans via .. is not a plan read", () => {
    const s = make("/repo");
    read(s, "r1", "/repo/docs/superpowers/plans/../specs/design.md");
    expect(s.snapshot("a")?.planReads).toEqual([]);
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(false);
  });

  it("an absolute path that re-enters plans via .. is recorded as that plan", () => {
    const s = make("/repo");
    read(s, "r1", "/repo/docs/superpowers/specs/../plans/plan.md");
    expect(s.snapshot("a")?.planReads).toEqual(["/repo/docs/superpowers/plans/plan.md"]);
  });

  it("equivalent absolute and relative spellings deduplicate to one entry", () => {
    const s = make("/repo");
    read(s, "r1", "/repo/docs/superpowers/plans/./plan.md");
    read(s, "r2", "docs/superpowers/plans/plan.md");
    read(s, "r3", "/repo/docs/superpowers/plans/plan.md");
    expect(s.snapshot("a")?.planReads).toEqual(["/repo/docs/superpowers/plans/plan.md"]);
    expect(s.snapshot("a")?.planObservationIncomplete).toBe(false);
  });

  it("absolute paths are normalized even when no directory is configured", () => {
    const s = make();
    read(s, "r1", "/repo/docs/superpowers/specs/../plans/plan.md");
    read(s, "r2", "/repo/docs/superpowers/plans/../specs/design.md");
    expect(s.snapshot("a")?.planReads).toEqual(["/repo/docs/superpowers/plans/plan.md"]);
  });
});

describe("GAP-05 reviewer delivery observation", () => {
  const PROMPT = "## Part 1: Spec Compliance\nRead the task brief: .superpowers/sdd/p/task-1-brief.md";
  const ISSUES = "### Spec Compliance\n- ❌ Issues found: z";
  const COMPLIANT = "### Spec Compliance\n- ✅ Spec compliant";
  const subInput = (prompt = PROMPT, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    agent: "general",
    description: "Review Task 1 (spec + quality)",
    prompt,
    ...extra,
  });
  const before = (s: AdvisorySessions, sid: string, id: string, input = subInput()): void => {
    s.observe(hook(sid, id, { tool: "subagent", input }), "BEFORE");
  };
  const after = (
    s: AdvisorySessions,
    sid: string,
    id: string,
    child: string,
    input = subInput(),
  ): void => {
    s.observe(
      hook(sid, id, {
        tool: "subagent",
        input,
        status: "completed",
        result: { output: { sessionID: child, status: "running", output: "bg" } },
      }),
      "AFTER",
    );
  };
  const sub = (s: AdvisorySessions, sid: string, id: string, child: string, input = subInput()): void => {
    before(s, sid, id, input);
    after(s, sid, id, child, input);
  };
  const deliver = (
    s: AdvisorySessions,
    sid: string,
    inboxID: string,
    child: string,
    body = ISSUES,
    state = "completed",
  ): void => {
    s.observeInbox({
      sessionID: sid,
      inboxID,
      item: {
        type: "synthetic",
        payload: {
          text: `<subagent sessionID="${child}" state="${state}" description="d">\n${body}\n</subagent>`,
          metadata: {
            source: "subagent",
            childID: child,
            agent: "General",
            state: state === "running" ? "completed" : state,
          },
        },
      },
    });
  };
  const active = (): AdvisorySessions => {
    const s = createAdvisorySessions();
    s.setReviewObservation("ACTIVE");
    s.turnOn("a", null);
    return s;
  };
  const R = (s: AdvisorySessions, sid = "a"): ReviewEvidence => {
    const snap = s.snapshot(sid);
    if (snap === null) throw new Error(`no snapshot for ${sid}`);
    return snap.reviews;
  };
  const ISSUES_ADOPTED = { declaredTask: 1, declaredPlan: "p", reported: "ISSUES", cannotVerify: false };
  const adoptOne = (): AdvisorySessions => {
    const s = active();
    sub(s, "a", "c1", "ses_1");
    deliver(s, "a", "i1", "ses_1");
    return s;
  };

  it("DISABLED keeps reviews empty even past the call cap", () => {
    const s = createAdvisorySessions();
    s.turnOn("a", null);
    for (let i = 0; i < REVIEW_CALL_CAP + 1; i += 1) {
      sub(s, "a", `c${i}`, `ses_${i}`);
      deliver(s, "a", `i${i}`, `ses_${i}`);
    }
    deliver(s, "a", "orphan", "ses_orphan");
    expect(R(s)).toEqual(EMPTY_REVIEW_EVIDENCE);
    // subagent calls are still recorded as ordinary events
    expect(s.snapshot("a")?.events.length).toBe(REVIEW_CALL_CAP + 1);
  });

  it("adopts a correlated reviewer verdict", () => {
    const s = adoptOne();
    expect(R(s).adopted).toEqual([ISSUES_ADOPTED]);
    expect(R(s).notAdopted).toEqual(EMPTY_REVIEW_EVIDENCE.notAdopted);
    expect(R(s).incomplete).toEqual([]);
    expect(s.snapshot("a")?.events.map((e) => [e.tool, e.kind, e.outcome])).toEqual([
      ["subagent", "OTHER", "UNKNOWN"],
    ]);
  });

  it("maps compliant and cannot-verify reports", () => {
    const s = active();
    sub(s, "a", "c1", "ses_1");
    deliver(s, "a", "i1", "ses_1", COMPLIANT);
    sub(s, "a", "c2", "ses_2");
    deliver(s, "a", "i2", "ses_2", "### Spec Compliance\n- ⚠️ Cannot verify from diff: x");
    expect(R(s).adopted.map((r) => [r.reported, r.cannotVerify])).toEqual([
      ["COMPLIANT", false],
      ["CANNOT_VERIFY", true],
    ]);
  });

  it("silently drops deliveries of non-review subagents", () => {
    const s = active();
    sub(s, "a", "c1", "ses_1", subInput("Implement Task 1"));
    deliver(s, "a", "i1", "ses_1");
    deliver(s, "a", "i2", "ses_1");
    expect(R(s)).toEqual(EMPTY_REVIEW_EVIDENCE);
  });

  it("counts failures and missing verdicts", () => {
    const s = active();
    sub(s, "a", "c1", "ses_1");
    deliver(s, "a", "i1", "ses_1", "boom", "error");
    expect(R(s).notAdopted.failedOrIncomplete).toBe(1);
    sub(s, "a", "c2", "ses_2");
    deliver(s, "a", "i2", "ses_2", "Subagent completed without a text response.");
    expect(R(s).notAdopted.noVerdict).toBe(1);
    sub(s, "a", "c3", "ses_3");
    deliver(s, "a", "i3", "ses_3", "x\n\nBackground work still running:\n- shell (s): ls", "running");
    expect(R(s).notAdopted.failedOrIncomplete).toBe(2);
    deliver(s, "a", "i4", "ses_3");
    expect(R(s).notAdopted.lateOrDuplicate).toBe(1);
    expect(R(s).adopted).toEqual([]);
  });

  it("counts ambiguous, no-section and observation-limit outcomes", () => {
    const s = active();
    sub(s, "a", "c1", "ses_1");
    deliver(s, "a", "i1", "ses_1", `${ISSUES}\n- ✅ Spec compliant`);
    sub(s, "a", "c2", "ses_2");
    deliver(s, "a", "i2", "ses_2", "no section ❌ Issues found");
    sub(s, "a", "c3", "ses_3");
    deliver(s, "a", "i3", "ses_3", "x".repeat(70_000));
    expect(R(s).notAdopted).toEqual({ ...EMPTY_REVIEW_EVIDENCE.notAdopted, ambiguous: 1, noVerdict: 1, limit: 1 });
    expect(R(s).adopted).toEqual([]);
  });

  it("ignores inbox replays without counting", () => {
    const s = adoptOne();
    deliver(s, "a", "i1", "ses_1");
    expect(R(s).adopted.length).toBe(1);
    expect(R(s).notAdopted.lateOrDuplicate).toBe(0);
  });

  it("counts later deliveries to closed review children", () => {
    const s = adoptOne();
    deliver(s, "a", "i2", "ses_1");
    expect(R(s).adopted.length).toBe(1);
    expect(R(s).notAdopted.lateOrDuplicate).toBe(1);
  });

  it("never adopts across epochs", () => {
    const s = active();
    sub(s, "a", "c1", "ses_1");
    s.turnOff("a");
    s.turnOn("a", null);
    deliver(s, "a", "i1", "ses_1");
    expect(R(s).adopted).toEqual([]);
    expect(R(s).notAdopted.unattributed).toBe(1);
  });

  it("resolves a delivery that arrives before the call result", () => {
    const s = active();
    before(s, "a", "c1");
    deliver(s, "a", "i1", "ses_1");
    expect(R(s).notAdopted.unattributed).toBe(1);
    after(s, "a", "c1", "ses_1");
    expect(R(s).adopted.length).toBe(1);
    expect(R(s).notAdopted.unattributed).toBe(0);
  });

  it("silently drops a pending delivery bound to a non-review call", () => {
    const s = active();
    before(s, "a", "c1", subInput("Implement Task 1"));
    deliver(s, "a", "i1", "ses_1");
    after(s, "a", "c1", "ses_1", subInput("Implement Task 1"));
    expect(R(s)).toEqual(EMPTY_REVIEW_EVIDENCE);
  });

  it("marks a child returned by two initial calls ambiguous", () => {
    const s = active();
    sub(s, "a", "c1", "ses_1");
    sub(s, "a", "c2", "ses_1");
    deliver(s, "a", "i1", "ses_1");
    expect(R(s).adopted).toEqual([]);
    expect(R(s).notAdopted.ambiguous).toBe(1);
  });

  it("ignores other sessions", () => {
    const s = active();
    s.turnOn("b", null);
    sub(s, "a", "c1", "ses_1");
    deliver(s, "b", "i1", "ses_1");
    deliver(s, "z", "i2", "ses_1");
    expect(R(s, "a")).toEqual(EMPTY_REVIEW_EVIDENCE);
    expect(R(s, "b").notAdopted.unattributed).toBe(1);
    expect(s.snapshot("z")).toBeNull();
  });

  it("enforces review caps", () => {
    const s = active();
    for (let i = 0; i < REVIEW_PENDING_CAP + 1; i += 1) deliver(s, "a", `i${i}`, `ses_${i}`);
    expect(R(s).incomplete).toContain("LIMIT");
    expect(R(s).notAdopted.unattributed).toBe(REVIEW_PENDING_CAP + 1);

    const t = active();
    sub(t, "a", "impl", "ses_impl", subInput("Implement Task 1"));
    for (let i = 0; i < REVIEW_INBOX_SEEN_CAP; i += 1) deliver(t, "a", `i${i}`, "ses_impl");
    expect(R(t).incomplete).toEqual([]);
    sub(t, "a", "c1", "ses_1");
    deliver(t, "a", "fresh", "ses_1");
    expect(R(t).adopted).toEqual([]);
    expect(R(t).incomplete).toContain("LIMIT");
  });

  it("stops registering calls past the call cap", () => {
    const s = active();
    for (let i = 0; i < REVIEW_CALL_CAP; i += 1) sub(s, "a", `x${i}`, `ses_x${i}`, subInput("Implement"));
    expect(R(s).incomplete).toEqual([]);
    sub(s, "a", "c1", "ses_1");
    deliver(s, "a", "i1", "ses_1");
    expect(R(s).adopted).toEqual([]);
    expect(R(s).incomplete).toEqual(["LIMIT"]);
    expect(R(s).notAdopted.unattributed).toBe(1);
  });

  it("stops adopting past the adopted cap", () => {
    const s = active();
    for (let i = 0; i < REVIEW_ADOPTED_CAP + 1; i += 1) {
      sub(s, "a", `c${i}`, `ses_${i}`);
      deliver(s, "a", `i${i}`, `ses_${i}`);
    }
    expect(R(s).adopted.length).toBe(REVIEW_ADOPTED_CAP);
    expect(R(s).incomplete).toEqual(["LIMIT"]);
    deliver(s, "a", "late", `ses_${REVIEW_ADOPTED_CAP}`);
    expect(R(s).notAdopted.lateOrDuplicate).toBe(1);
  });

  it("keeps the first classification on duplicate BEFORE", () => {
    const s = active();
    before(s, "a", "c1");
    before(s, "a", "c1", subInput("Implement Task 1"));
    after(s, "a", "c1", "ses_1");
    deliver(s, "a", "i1", "ses_1");
    expect(R(s).adopted.length).toBe(1);
  });

  it("keeps the first binding on duplicate AFTER", () => {
    const s = active();
    sub(s, "a", "c1", "ses_1");
    after(s, "a", "c1", "ses_2");
    deliver(s, "a", "i1", "ses_1");
    expect(R(s).adopted.length).toBe(1);
    deliver(s, "a", "i2", "ses_2");
    expect(R(s).notAdopted.unattributed).toBe(1);
  });

  it("ignores an AFTER without BEFORE and a result without a running child", () => {
    const s = active();
    after(s, "a", "c1", "ses_1");
    deliver(s, "a", "i1", "ses_1");
    expect(R(s).notAdopted.unattributed).toBe(1);
    before(s, "a", "c2");
    s.observe(
      hook("a", "c2", { tool: "subagent", input: subInput(), status: "error", result: { output: { sessionID: "ses_2", status: "running" } } }),
      "AFTER",
    );
    after(s, "a", "c2", "ses_2");
    deliver(s, "a", "i2", "ses_2");
    expect(R(s).adopted).toEqual([]);
    expect(R(s).notAdopted.unattributed).toBe(2);
  });

  it("refuses conflicting deliveries before AFTER", () => {
    const s = active();
    before(s, "a", "c1");
    deliver(s, "a", "i1", "ses_1");
    deliver(s, "a", "i2", "ses_1", COMPLIANT);
    after(s, "a", "c1", "ses_1");
    expect(R(s).adopted).toEqual([]);
    expect(R(s).notAdopted.ambiguous).toBe(1);
    expect(R(s).notAdopted.unattributed).toBe(0);
  });

  it("keeps an adopted verdict after a follow-up", () => {
    const s = adoptOne();
    sub(s, "a", "c2", "ses_1", subInput(PROMPT, { sessionID: "ses_1" }));
    deliver(s, "a", "i2", "ses_1", COMPLIANT);
    expect(R(s).adopted).toEqual([ISSUES_ADOPTED]);
    expect(R(s).notAdopted.lateOrDuplicate).toBe(1);
  });

  it("refuses a delivery whose round is ambiguous", () => {
    const s = active();
    sub(s, "a", "c1", "ses_1");
    before(s, "a", "c2", subInput(PROMPT, { sessionID: "ses_1" }));
    deliver(s, "a", "i1", "ses_1");
    expect(R(s).adopted).toEqual([]);
    expect(R(s).notAdopted.ambiguous).toBe(1);
  });

  it("retains adopted evidence on an impossible child conflict", () => {
    const s = adoptOne();
    sub(s, "a", "c2", "ses_1");
    expect(R(s).adopted.length).toBe(1);
    expect(R(s).incomplete).toContain("CORRELATION_CONFLICT");
    expect(R(s).notAdopted.ambiguous).toBe(0);
  });

  it("does not count deliveries to ambiguous children", () => {
    const s = active();
    sub(s, "a", "c1", "ses_1");
    sub(s, "a", "c2", "ses_1");
    deliver(s, "a", "i1", "ses_1");
    deliver(s, "a", "i2", "ses_1");
    expect(R(s).notAdopted.ambiguous).toBe(1);
    expect(R(s).notAdopted.lateOrDuplicate).toBe(0);
  });

  it("counts a Review call that collides with a non-Review owner", () => {
    const s = active();
    sub(s, "a", "c1", "ses_1", subInput("Implement"));
    sub(s, "a", "c2", "ses_1");
    expect(R(s).notAdopted.ambiguous).toBe(1);
    deliver(s, "a", "i1", "ses_1");
    expect(R(s).adopted).toEqual([]);
    expect(R(s).notAdopted.ambiguous).toBe(1);
  });

  it("does not double count a collision on a CLOSED Review child by a non-Review call", () => {
    const s = active();
    sub(s, "a", "c1", "ses_1");
    deliver(s, "a", "i1", "ses_1", "no verdict here");
    expect(R(s).adopted).toEqual([]);
    const before1 = R(s).notAdopted.ambiguous;
    sub(s, "a", "c2", "ses_1", subInput("Implement"));
    expect(R(s).notAdopted.ambiguous).toBe(before1);
    expect(R(s).adopted).toEqual([]);
  });

  it("counts a Review call that collides with a CLOSED Review child exactly once", () => {
    const s = active();
    sub(s, "a", "c1", "ses_1");
    deliver(s, "a", "i1", "ses_1", "no verdict here");
    const before1 = R(s).notAdopted.ambiguous;
    sub(s, "a", "c2", "ses_1");
    expect(R(s).notAdopted.ambiguous).toBe(before1 + 1);
  });

  it("applies follow-up invalidation even when the call table is full", () => {
    const s = active();
    sub(s, "a", "c1", "ses_1");
    for (let i = 0; i < REVIEW_CALL_CAP - 1; i += 1) sub(s, "a", `x${i}`, `ses_x${i}`, subInput("Implement"));
    before(s, "a", "f1", subInput(PROMPT, { sessionID: "ses_1" }));
    expect(R(s).notAdopted.ambiguous).toBe(1);
    expect(R(s).incomplete).toContain("LIMIT");
    deliver(s, "a", "i1", "ses_1");
    expect(R(s).adopted).toEqual([]);
  });

  it("stops adoption and settles pending on STOPPED", () => {
    const s = active();
    before(s, "a", "c1");
    deliver(s, "a", "i1", "ses_1");
    s.setReviewObservation("STOPPED");
    after(s, "a", "c1", "ses_1");
    expect(R(s).notAdopted.unattributed).toBe(1);
    expect(R(s).adopted).toEqual([]);
    expect(R(s).incomplete).toContain("STREAM_ENDED");
    s.turnOn("n", null);
    expect(R(s, "n").incomplete).toEqual(["STREAM_ENDED"]);
  });

  it("keeps adopted reviews after STOPPED", () => {
    const s = adoptOne();
    s.setReviewObservation("STOPPED");
    sub(s, "a", "c2", "ses_2");
    deliver(s, "a", "i2", "ses_2");
    expect(R(s).adopted).toEqual([ISSUES_ADOPTED]);
    expect(R(s).notAdopted).toEqual(EMPTY_REVIEW_EVIDENCE.notAdopted);
    expect(R(s).incomplete).toEqual(["STREAM_ENDED"]);
  });

  it("ignores invalid lifecycle transitions", () => {
    const s = createAdvisorySessions();
    s.turnOn("pre", null);
    s.setReviewObservation("STOPPED");
    s.turnOn("a", null);
    expect(R(s, "pre")).toEqual(EMPTY_REVIEW_EVIDENCE);
    expect(R(s)).toEqual(EMPTY_REVIEW_EVIDENCE);

    // DISABLED -> STOPPED was a no-op, so ACTIVE -> STOPPED still works afterwards.
    s.setReviewObservation("ACTIVE");
    sub(s, "a", "c1", "ses_1");
    deliver(s, "a", "i1", "ses_1");
    expect(R(s).adopted.length).toBe(1);
    s.setReviewObservation("STOPPED");
    s.setReviewObservation("ACTIVE");
    sub(s, "a", "c2", "ses_2");
    deliver(s, "a", "i2", "ses_2");
    expect(R(s).adopted.length).toBe(1);
    expect(R(s).incomplete).toEqual(["STREAM_ENDED"]);
    expect(() => s.setReviewObservation("BOGUS" as never)).not.toThrow();
  });

  it("orders incomplete causes deterministically", () => {
    const s = adoptOne();
    sub(s, "a", "c2", "ses_1");
    for (let i = 0; i < REVIEW_PENDING_CAP + 1; i += 1) deliver(s, "a", `p${i}`, `ses_p${i}`);
    s.setReviewObservation("STOPPED");
    expect(R(s).incomplete).toEqual(["LIMIT", "STREAM_ENDED", "CORRELATION_CONFLICT"]);
  });

  it("observeInbox ignores malformed payloads without throwing", () => {
    const s = active();
    expect(() => {
      s.observeInbox(null);
      s.observeInbox({ sessionID: "a" });
      s.observeInbox({ sessionID: "a", inboxID: 1, item: {} });
      s.observeInbox({
        sessionID: "a",
        inboxID: "i1",
        item: { type: "synthetic", payload: { text: "x", metadata: [] } },
      });
    }).not.toThrow();
    expect(R(s)).toEqual(EMPTY_REVIEW_EVIDENCE);
  });

  it("returns a frozen review snapshot", () => {
    const s = adoptOne();
    const reviews = R(s);
    expect(Object.isFrozen(reviews)).toBe(true);
    expect(Object.isFrozen(reviews.adopted)).toBe(true);
    expect(Object.isFrozen(reviews.adopted[0])).toBe(true);
    expect(Object.isFrozen(reviews.notAdopted)).toBe(true);
    expect(Object.isFrozen(reviews.incomplete)).toBe(true);
  });

  it("snapshot holds no reviewer text", () => {
    const s = adoptOne();
    const json = JSON.stringify(s.snapshot("a"));
    expect(json).not.toContain("Issues found");
    expect(json).not.toContain("Part 1");
  });
});

describe("continuity", () => {
  const CLOCK = "2026-01-02T03:04:05Z";
  const okBaseline = { state: "OK", head: "h1", files: new Map(), unsafeDropped: 0 };

  function fakeIdentity(over: { internalKey?: (id: string) => string | null; nowIso?: () => string } = {}): ObservationIdentity {
    const base = createObservationIdentity({ hmacKey: Buffer.alloc(32, 7), now: () => Date.parse(CLOCK) });
    return Object.freeze({
      instanceToken: () => base.instanceToken(),
      displayToken: (d: "location" | "session", v: string) => base.displayToken(d, v),
      internalKey: over.internalKey ?? ((id: string) => base.internalKey(id)),
      nowIso: over.nowIso ?? (() => CLOCK),
    });
  }

  it("exports the cap", () => {
    expect(TRANSITION_CAP).toBe(256);
  });

  it("continuity of unknown session", () => {
    const s = createAdvisorySessions({ identity: fakeIdentity() });
    const c = s.continuity("nope");
    expect(c).toEqual({ active: null, lastEpoch: null, last: null, evictions: 0, recordFailures: 0 });
    expect(Object.isFrozen(c)).toBe(true);
  });

  it("records ON", () => {
    const s = createAdvisorySessions({ identity: fakeIdentity() });
    s.turnOn("s", okBaseline);
    const c = s.continuity("s");
    expect(c.active).toEqual({ epoch: 1, baselineReady: true });
    expect(c.last).toEqual({ kind: "ON", epoch: 1, at: CLOCK });
    expect(Object.isFrozen(c)).toBe(true);
    expect(Object.isFrozen(c.active)).toBe(true);
    expect(Object.isFrozen(c.last)).toBe(true);
  });

  it("baselineReady is false for unavailable baseline", () => {
    const s = createAdvisorySessions({ identity: fakeIdentity() });
    s.turnOn("s", { state: "UNAVAILABLE", reason: "GIT_TIMEOUT" });
    expect(s.continuity("s").active).toEqual({ epoch: 1, baselineReady: false });
  });

  it("records latest transition across repeated on/off", () => {
    const s = createAdvisorySessions({ identity: fakeIdentity() });
    s.turnOn("s", okBaseline);
    s.turnOff("s");
    s.turnOn("s", okBaseline);
    s.turnOff("s");
    const c = s.continuity("s");
    expect(c.active).toBeNull();
    expect(c.lastEpoch).toBe(2);
    expect(c.last).toMatchObject({ kind: "OFF_EXPLICIT", epoch: 2 });
  });

  it("off without prior on", () => {
    const s = createAdvisorySessions({ identity: fakeIdentity() });
    s.turnOff("x");
    const c = s.continuity("x");
    expect(c.lastEpoch).toBeNull();
    expect(c.last).toMatchObject({ kind: "OFF_EXPLICIT", epoch: null });
  });

  it("cap evicts oldest", () => {
    const s = createAdvisorySessions({ identity: fakeIdentity(), transitionCap: 2 });
    s.turnOn("s1", okBaseline);
    s.turnOn("s2", okBaseline);
    s.turnOn("s3", okBaseline);
    const c = s.continuity("s1");
    expect(c.last).toBeNull();
    expect(c.lastEpoch).toBe(1);
    expect(c.evictions).toBe(1);
    expect(s.continuity("s3").last).not.toBeNull();
  });

  it("update refreshes insertion order", () => {
    const s = createAdvisorySessions({ identity: fakeIdentity(), transitionCap: 2 });
    s.turnOn("s1", okBaseline);
    s.turnOn("s2", okBaseline);
    s.turnOff("s1");
    s.turnOn("s3", okBaseline);
    expect(s.continuity("s1").last).not.toBeNull();
    expect(s.continuity("s2").last).toBeNull();
    expect(s.continuity("s1").evictions).toBe(1);
  });

  it("clamps injected cap to 256", () => {
    const s = createAdvisorySessions({ identity: fakeIdentity(), transitionCap: 9999 });
    for (let i = 0; i < 257; i += 1) s.turnOn(`s${i}`, okBaseline);
    expect(s.continuity("s0").evictions).toBe(1);
    expect(s.continuity("s0").last).toBeNull();
    expect(s.continuity("s1").last).not.toBeNull();
  });

  it("record failure clears stale records", () => {
    let broken = false;
    const base = fakeIdentity();
    const s = createAdvisorySessions({
      identity: fakeIdentity({
        internalKey: (id) => {
          if (broken) throw new Error("boom");
          return base.internalKey(id);
        },
      }),
    });
    s.turnOn("s1", okBaseline);
    broken = true;
    expect(() => s.turnOn("s2", okBaseline)).not.toThrow();
    const c = s.continuity("s2");
    expect(c.active).toEqual({ epoch: 1, baselineReady: true });
    expect(c.last).toBeNull();
    expect(c.recordFailures).toBe(1);
    broken = false;
    expect(s.continuity("s1").last).toBeNull();
  });

  it("null internal key counts as a record failure", () => {
    const s = createAdvisorySessions({ identity: fakeIdentity({ internalKey: () => null }) });
    s.turnOn("s", okBaseline);
    expect(s.continuity("s").recordFailures).toBe(1);
    expect(s.continuity("s").last).toBeNull();
  });

  it("clock failure keeps the record with UNKNOWN time", () => {
    const s = createAdvisorySessions({ identity: fakeIdentity({ nowIso: () => "UNKNOWN" }) });
    s.turnOn("s", okBaseline);
    expect(s.continuity("s").last).toEqual({ kind: "ON", epoch: 1, at: "UNKNOWN" });
    expect(s.continuity("s").recordFailures).toBe(0);
  });

  it("throwing clock keeps the record with UNKNOWN time", () => {
    const s = createAdvisorySessions({
      identity: fakeIdentity({
        nowIso: () => {
          throw new Error("clock");
        },
      }),
    });
    s.turnOn("s", okBaseline);
    expect(s.continuity("s").last?.at).toBe("UNKNOWN");
  });

  it("lifecycle unchanged during record failure", () => {
    const s = createAdvisorySessions({
      identity: fakeIdentity({
        internalKey: () => {
          throw new Error("boom");
        },
      }),
    });
    expect(() => s.turnOn("a", okBaseline)).not.toThrow();
    expect(s.isOn("a")).toBe(true);
    expect(() => s.turnOff("a")).not.toThrow();
    expect(s.isOn("a")).toBe(false);
    expect(s.snapshot("a")).toBeNull();
    s.turnOn("a", okBaseline);
    expect(s.snapshot("a")?.epoch).toBe(2);
    expect(s.continuity("a").recordFailures).toBe(3);
  });
});
