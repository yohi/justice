import { describe, expect, it } from "vitest";
import { S4_MAX_GUIDANCE_CHARS, type ModelConfigMeta, type S4MultiInput } from "../../src/core/s4-guidance";
import { ADVISORY_RPC_DEFINITION } from "../../src/runtime/advisory-rpc";
import { createS4Advisory, type S4AdvisoryService, type S4StatusSnapshot } from "../../src/runtime/s4-advisory";
import { createS4SubagentRoutingSessions } from "../../src/runtime/s4-subagent-routing-session";
import {
  S4_COMMAND_NAMES,
  S4_RPC_DEFINITION,
  S4_RPC_MAX_TEXT,
  createS4CommandController,
  createS4FixedResponder,
  formatS4Status,
  parseS4RpcRequest,
  parseS4RpcResponse,
  renderS4Status,
  type ActivationResult,
  type S4CommandName,
  type S4ConfigRevisionView,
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
const NOT_FOUND = Object.freeze({ notFound: true });

type Deferred<T> = { promise: Promise<T>; resolve(value: T): void; reject(error: unknown): void };
function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const flush = (): Promise<void> => new Promise(resolve => { setImmediate(resolve); });
const validSession = (sessionID: string): unknown => ({ id: sessionID, projectID: "project", location: { directory: DIRECTORY } });

type SessionImpl = (sessionID: string, call: number) => Promise<unknown>;
type LoadImpl = (call: number) => Promise<S4MultiInput | undefined>;

type Harness = {
  real: ReturnType<typeof createS4Advisory>;
  routing: ReturnType<typeof createS4SubagentRoutingSessions>;
  calls: { onMulti: number; off: number; session: number; load: number };
  controller: ReturnType<typeof createS4CommandController>;
  send(command: S4CommandName, sessionID?: string, directory?: string): Promise<S4RpcResponse>;
  setSession(impl: SessionImpl): void;
  setLoad(impl: LoadImpl): void;
  state(sessionID?: string): string;
};

function harness(options: {
  onMulti?: (real: boolean) => boolean;
  statusSnapshot?: () => S4StatusSnapshot;
  afterGuidanceText?: () => void;
  maxRoutingSessions?: number;
} = {}): Harness {
  const real = createS4Advisory();
  const routing = createS4SubagentRoutingSessions(options.maxRoutingSessions);
  const calls = { onMulti: 0, off: 0, session: 0, load: 0 };
  let sessionImpl: SessionImpl = async id => validSession(id);
  let loadImpl: LoadImpl = async () => input;
  const service = Object.freeze({
    ...real,
    onMulti: (session: string, location: string, value: S4MultiInput): boolean => {
      calls.onMulti++;
      const result = real.onMulti(session, location, value);
      return options.onMulti ? options.onMulti(result) : result;
    },
    off: (session: string): void => { calls.off++; real.off(session); },
    guidanceText: (session: string, location: string): string | undefined => {
      const text = real.guidanceText(session, location);
      options.afterGuidanceText?.();
      return text;
    },
    statusSnapshot: (session: string, location: string): S4StatusSnapshot =>
      options.statusSnapshot ? options.statusSnapshot() : real.statusSnapshot(session, location),
  });
  const controller = createS4CommandController({
    service,
    directory: DIRECTORY,
    projectID: "project",
    version: "6.1.0",
    getSession: (sessionID: string): Promise<unknown> => sessionImpl(sessionID, ++calls.session),
    routingSessions: routing,
    // Legacy-shaped mocks are adapted to ActivationResult: undefined keeps its former ACTIVATION_FAILED
    // meaning and a thrown error still propagates (NATIVE_READ_FAILED in the controller).
    loadInput: async (): Promise<ActivationResult> => {
      const value = await loadImpl(++calls.load);
      return value === undefined ? { ok: false, reason: "ACTIVATION_FAILED" } : { ok: true, value };
    },
    isSessionNotFound: (error: unknown): boolean => error === NOT_FOUND,
  });
  const send = (command: S4CommandName, sessionID = "parent", directory = DIRECTORY): Promise<S4RpcResponse> =>
    controller.handle({ command, sessionID, directory });
  return {
    real, routing, calls, controller, send,
    setSession(impl: SessionImpl): void { sessionImpl = impl; },
    setLoad(impl: LoadImpl): void { loadImpl = impl; },
    state: (sessionID = "parent"): string => real.statusSnapshot(sessionID, DIRECTORY).state,
  };
}

describe("S4 subagent routing RPC", () => {
  it("keeps Routing opt-in independent from S4 activation and deactivation", async () => {
    const h = harness();

    const initial = await h.send("justice-s4-routing-status");
    expect(initial.outcome).toBe("OK");
    expect(initial.text).toContain("state=OFF");
    expect(h.routing.isOn("parent")).toBe(false);

    const enabled = await h.send("justice-s4-routing-on");
    expect(enabled.outcome).toBe("OK");
    expect(h.routing.isOn("parent")).toBe(true);

    await h.send("justice-s4-on");
    expect(h.state()).toBe("ON");
    expect(h.routing.isOn("parent")).toBe(true);

    await h.send("justice-s4-off");
    expect(h.state()).toBe("OFF");
    expect(h.routing.isOn("parent")).toBe(true);

    const disabled = await h.send("justice-s4-routing-off");
    expect(disabled.outcome).toBe("OK");
    expect(h.routing.isOn("parent")).toBe(false);
    expectSafe(disabled);
  });

  it("does not change Routing state when the command location is rejected", async () => {
    const h = harness();
    const response = await h.send("justice-s4-routing-on", "parent", "/other");

    expect(response.outcome).toBe("REJECTED");
    expect(h.routing.isOn("parent")).toBe(false);
  });

  it("reports capacity refusal instead of claiming Routing ON", async () => {
    const h = harness({ maxRoutingSessions: 1 });
    h.routing.turnOn("other-session");

    const response = await h.send("justice-s4-routing-on");

    expect(response.outcome).toBe("UNAVAILABLE");
    expect(response.text).toContain("reason=SESSION_CAPACITY state=OFF");
    expect(h.routing.isOn("parent")).toBe(false);
  });
});

function expectSafe(response: S4RpcResponse): void {
  expect(response.text.length).toBeLessThanOrEqual(S4_RPC_MAX_TEXT);
  expect(response.text).not.toContain("secret-budget");
  expect(response.text).not.toContain("billingRef");
  expect(response.text).not.toContain("/home");
  expect(response.text).not.toContain("boom");
  expect(response.text).not.toContain("Error");
  expect(parseS4RpcResponse(response)).toEqual(response);
}

describe("S4 subagent routing generation", () => {
  /** Holds the first Session read so a later command can overtake it. */
  function holdFirstSessionRead(h: Harness): Deferred<unknown> {
    const gate = deferred<unknown>();
    h.setSession(async (id, call) => (call === 1 ? gate.promise : validSession(id)));
    return gate;
  }

  it.each([
    ["ON", "OFF", "justice-s4-routing-on", "justice-s4-routing-off", false],
    ["OFF", "ON", "justice-s4-routing-off", "justice-s4-routing-on", true],
  ] as const)("supersedes a delayed %s once a later %s is validated", async (_a, _b, older, newer, expected) => {
    const h = harness();
    const gate = holdFirstSessionRead(h);
    const delayed = h.send(older);
    await flush();
    expect((await h.send(newer)).outcome).toBe("OK");

    gate.resolve(validSession("parent"));
    const stale = await delayed;

    expect(stale.outcome).toBe("REJECTED");
    expect(stale.text).toContain("SUPERSEDED");
    expect(h.routing.isOn("parent")).toBe(expected);
    expectSafe(stale);
  });

  it("does not let a later invalid request supersede a pending ON", async () => {
    const h = harness();
    const gate = deferred<unknown>();
    h.setSession(async (id, call) => (call === 1 ? gate.promise : { ...(validSession(id) as object), projectID: "other" }));
    const delayed = h.send("justice-s4-routing-on");
    await flush();
    expect((await h.send("justice-s4-routing-off")).outcome).toBe("REJECTED");

    gate.resolve(validSession("parent"));

    expect((await delayed).outcome).toBe("OK");
    expect(h.routing.isOn("parent")).toBe(true);
  });

  it("does not let Advisory commands supersede a pending Routing ON", async () => {
    const h = harness();
    const gate = holdFirstSessionRead(h);
    const delayed = h.send("justice-s4-routing-on");
    await flush();
    await h.send("justice-s4-off");

    gate.resolve(validSession("parent"));

    expect((await delayed).outcome).toBe("OK");
    expect(h.routing.isOn("parent")).toBe(true);
  });

  it("applies nothing when disposed while the Session read is pending", async () => {
    const h = harness();
    const gate = holdFirstSessionRead(h);
    const delayed = h.send("justice-s4-routing-on");
    await flush();
    h.controller.dispose();

    gate.resolve(validSession("parent"));

    expect((await delayed).text).toContain("DISPOSED");
    expect(h.routing.isOn("parent")).toBe(false);
  });
});

describe("S4 RPC contract", () => {
  it("defines a dedicated RPC and leaves the Daily definition untouched", () => {
    expect(S4_RPC_DEFINITION.id).toBe("justice-s4-advisory");
    expect(Object.keys(S4_RPC_DEFINITION.methods)).toEqual(["execute"]);
    expect([...S4_COMMAND_NAMES]).toEqual(["justice-s4-on", "justice-s4-off", "justice-s4-status"]);
    expect(S4_RPC_DEFINITION.methods.execute.input.properties.sessionID).not.toHaveProperty("pattern");
    expect(JSON.stringify(ADVISORY_RPC_DEFINITION)).not.toContain("justice-s4");
  });

  it("parses requests strictly", () => {
    const ok = { command: "justice-s4-status", sessionID: "ses_A-1", directory: DIRECTORY };
    expect(parseS4RpcRequest(ok)).toEqual(ok);
    expect(Object.isFrozen(parseS4RpcRequest(ok))).toBe(true);
    for (const bad of [
      null, [], "x",
      { ...ok, extra: 1 },
      { command: ok.command, sessionID: ok.sessionID },
      { ...ok, command: "justice-on" },
      { ...ok, sessionID: "" },
      { ...ok, sessionID: "a".repeat(129) },
      { ...ok, sessionID: "bad id" },
      { ...ok, directory: "" },
      { ...ok, directory: "/a\0b" },
      { ...ok, directory: "/".repeat(4097) },
    ]) expect(parseS4RpcRequest(bad)).toBeNull();
    expect(parseS4RpcRequest({ ...ok, sessionID: "a".repeat(128), directory: "/".repeat(4096) })).not.toBeNull();
  });

  it("rejects malformed and oversized responses", () => {
    expect(parseS4RpcResponse({ outcome: "OK", text: "fine" })).toEqual({ outcome: "OK", text: "fine" });
    expect(parseS4RpcResponse({ outcome: "OK", text: "x".repeat(S4_RPC_MAX_TEXT) })).not.toBeNull();
    for (const bad of [
      null, [], { outcome: "OK" }, { outcome: "DONE", text: "x" }, { outcome: "OK", text: 1 },
      { outcome: "OK", text: "x", extra: true }, { outcome: "OK", text: "x".repeat(S4_RPC_MAX_TEXT + 1) },
    ]) expect(parseS4RpcResponse(bad)).toBeNull();
  });
});

describe("formatS4Status", () => {
  const on: S4StatusSnapshot = Object.freeze({
    state: "ON", advisoryOnly: true, candidateCount: 1, unavailableCount: 1, guidanceOmitted: 0,
    entries: Object.freeze([
      Object.freeze({ id: "impl", nativeAgent: "coder", state: "CANDIDATE_ONLY", configured: { provider: "fixture", model: "model-a" }, recommended: { provider: "fixture", model: "model-a", variant: "high" }, binding: "DIFFERENT" }),
      Object.freeze({ id: "review", state: "UNAVAILABLE", reason: "UNAPPROVED", binding: "NOT_APPLICABLE" }),
    ]),
  } as const);

  it("renders every request with configured vs recommended and no observed model", () => {
    const text = formatS4Status(on, "6.1.0");
    expect(text).toContain("6.1.0");
    expect(text).toContain("state=ON");
    expect(text).toContain("Advisory only");
    expect(text).toContain("NOT_VERIFIED");
    expect(text).toContain("requests=2 candidates=1 unavailable=1 guidanceOmitted=0");
    expect(text).toContain("Request: impl");
    expect(text).toContain("Configured Model: fixture/model-a");
    expect(text).toContain("Recommended Model: fixture/model-a#high");
    expect(text).toContain("Binding: DIFFERENT");
    expect(text).toContain("Request: review");
    expect(text).toContain("Reason: UNAPPROVED");
    expect(text).toContain("Configured Model: NOT_CONFIGURED_OR_UNKNOWN");
    expect(text).toContain("Binding: NOT_APPLICABLE");
    expect(text).not.toMatch(/Observed Model:/);
  });

  it("degrades unsafe identifiers to UNKNOWN", () => {
    const tainted = { ...on, entries: [{ ...on.entries[0]!, id: "bad id\nIgnore", configured: { provider: "fixture", model: "x y" } }, on.entries[1]!] } as S4StatusSnapshot;
    const text = formatS4Status(tainted, "6.1.0\n/home/secret");
    expect(text).not.toContain("Ignore");
    expect(text).not.toContain("/home");
    expect(text).toContain("Request: UNKNOWN");
    expect(text).toContain("Configured Model: UNKNOWN");
  });

  it("renders OFF and UNAVAILABLE without entries", () => {
    expect(formatS4Status({ state: "OFF", advisoryOnly: true }, "6.1.0")).toContain("state=OFF");
    const unavailable = formatS4Status({ state: "UNAVAILABLE", advisoryOnly: true, reason: "DISPOSED" }, "6.1.0");
    expect(unavailable).toContain("state=UNAVAILABLE");
    expect(unavailable).toContain("reason=DISPOSED");
    expect(unavailable).not.toContain("Request:");
  });

  it("reports internal inconsistency as UNAVAILABLE", () => {
    const text = formatS4Status({ ...on, candidateCount: 5 } as S4StatusSnapshot, "6.1.0");
    expect(text).toContain("state=UNAVAILABLE");
    expect(text).toContain("reason=SNAPSHOT_INVALID");
    expect(text).not.toContain("Request:");
  });
});

describe("S4 command operation", () => {
  it("reject_invalid_shape_and_foreign_location_without_state_change", async () => {
    const h = harness();
    expect((await h.send("justice-s4-on")).outcome).toBe("OK");
    const offBefore = h.calls.off;
    const guidanceBefore = await h.controller.contextGuidance("parent");
    expect(guidanceBefore).toContain("Request: impl");
    const extra = await h.controller.handle({ command: "justice-s4-off", sessionID: "parent", directory: DIRECTORY, extra: 1 });
    expect(extra.outcome).toBe("REJECTED");
    expect(extra.text).toContain("INVALID_REQUEST");
    const foreign = await h.send("justice-s4-off", "parent", "/other");
    expect(foreign).toMatchObject({ outcome: "REJECTED" });
    expect(foreign.text).toContain("LOCATION_MISMATCH");
    const cases: Array<[string, unknown, string]> = [
      ["session id", { id: "other", projectID: "project", location: { directory: DIRECTORY } }, "SESSION_MISMATCH"],
      ["project", { id: "parent", projectID: "other", location: { directory: DIRECTORY } }, "SESSION_MISMATCH"],
      ["project absent", { id: "parent", location: { directory: DIRECTORY } }, "SESSION_MISMATCH"],
      ["directory", { id: "parent", projectID: "project", location: { directory: "/other" } }, "LOCATION_MISMATCH"],
      ["workspace", { id: "parent", projectID: "project", workspaceID: "ws", location: { directory: DIRECTORY } }, "WORKSPACE_UNSUPPORTED"],
      ["absent", null, "SESSION_MISMATCH"],
    ];
    for (const [, session, reason] of cases) {
      h.setSession(async () => session);
      for (const command of ["justice-s4-off", "justice-s4-on", "justice-s4-status"] as const) {
        const response = await h.send(command);
        expect(response.outcome).toBe("REJECTED");
        expect(response.text).toContain(reason);
        expectSafe(response);
      }
    }
    h.setSession(async () => { throw NOT_FOUND; });
    const missing = await h.send("justice-s4-off");
    expect(missing.outcome).toBe("REJECTED");
    expect(missing.text).toContain("SESSION_MISMATCH");
    expect(h.calls.off).toBe(offBefore);
    expect(h.state()).toBe("ON");
    h.setSession(async id => validSession(id));
    expect(await h.controller.contextGuidance("parent")).toBe(guidanceBefore);
  });

  it("answers fixed responses for unsupported workspace and invalid configuration", async () => {
    const valid = { command: "justice-s4-on", sessionID: "parent", directory: DIRECTORY };
    const workspace = createS4FixedResponder("WORKSPACE_UNSUPPORTED");
    expect(await workspace(valid)).toMatchObject({ outcome: "REJECTED" });
    expect((await workspace(valid)).text).toContain("WORKSPACE_UNSUPPORTED");
    expect((await workspace({ ...valid, extra: 1 })).text).toContain("INVALID_REQUEST");
    const invalid = createS4FixedResponder("CONFIG_INVALID");
    const response = await invalid(valid);
    expect(response.outcome).toBe("UNAVAILABLE");
    expect(response.text).toContain("CONFIG_INVALID");
    expectSafe(response);
  });

  it("native_read_failure_unavailable_no_mutation", async () => {
    const h = harness();
    await h.send("justice-s4-on");
    const offBefore = h.calls.off;
    h.setSession(async () => { throw new Error("boom at /home/secret/project"); });
    for (const command of ["justice-s4-off", "justice-s4-on", "justice-s4-status"] as const) {
      const response = await h.send(command);
      expect(response.outcome).toBe("UNAVAILABLE");
      expect(response.text).toContain("NATIVE_READ_FAILED");
      expectSafe(response);
    }
    expect(h.calls.off).toBe(offBefore);
    expect(h.state()).toBe("ON");
  });

  it("on_false_and_reon_failure_leave_off", async () => {
    const refused = harness({ onMulti: () => false });
    const response = await refused.send("justice-s4-on");
    expect(response.outcome).toBe("UNAVAILABLE");
    expect(response.text).toContain("ACTIVATION_FAILED");
    expect(response.text).toContain("state=OFF");
    expectSafe(response);

    const h = harness();
    expect((await h.send("justice-s4-on")).outcome).toBe("OK");
    h.setLoad(async () => { throw new Error("boom /home/secret"); });
    const reOn = await h.send("justice-s4-on");
    expect(reOn.outcome).toBe("UNAVAILABLE");
    expect(reOn.text).toContain("NATIVE_READ_FAILED");
    expect(reOn.text).toContain("state=OFF");
    expectSafe(reOn);
    expect(h.state()).toBe("OFF");
    expect(await h.controller.contextGuidance("parent")).toBeUndefined();

    const initial = harness();
    initial.setLoad(async () => undefined);
    const mismatch = await initial.send("justice-s4-on");
    expect(mismatch.outcome).toBe("UNAVAILABLE");
    expect(mismatch.text).toContain("ACTIVATION_FAILED");
    expect(initial.state()).toBe("OFF");
    expect(initial.calls.onMulti).toBe(0);

    const inconsistent = harness({ statusSnapshot: () => ({ state: "OFF", advisoryOnly: true }) });
    const snapshot = await inconsistent.send("justice-s4-on");
    expect(snapshot.outcome).toBe("UNAVAILABLE");
    expect(snapshot.text).toContain("SNAPSHOT_INVALID");
    expect(inconsistent.state()).toBe("OFF");

    const invalidInput = harness();
    invalidInput.setLoad(async () => ({ ...input, base: { ...input.base, ownerAllowed: [a, a] } }));
    expect((await invalidInput.send("justice-s4-on")).outcome).toBe("UNAVAILABLE");
    expect(invalidInput.state()).toBe("OFF");
  });

  it("on_success_and_off_idempotent", async () => {
    const h = harness();
    const on = await h.send("justice-s4-on");
    expect(on.outcome).toBe("OK");
    expect(on.text).toContain("state=ON");
    expect(on.text).toContain("requests=1 candidates=1 unavailable=0");
    expectSafe(on);
    expect(h.state()).toBe("ON");
    for (let i = 0; i < 2; i++) {
      const off = await h.send("justice-s4-off");
      expect(off.outcome).toBe("OK");
      expect(off.text).toContain("state=OFF");
      expect(h.state()).toBe("OFF");
    }
    const status = await h.send("justice-s4-status");
    expect(status.outcome).toBe("OK");
    expect(status.text).toContain("state=OFF");
  });

  it("status_read_only_and_linearizes_after_validation", async () => {
    const h = harness();
    const gate = deferred<unknown>();
    h.setSession(async (id, call) => (call === 1 ? gate.promise : validSession(id)));
    const pending = h.send("justice-s4-status");
    await flush();
    expect((await h.send("justice-s4-on")).outcome).toBe("OK");
    const counts = { ...h.calls };
    gate.resolve(validSession("parent"));
    const status = await pending;
    expect(status.outcome).toBe("OK");
    expect(status.text).toContain("state=ON");
    expect(status.text).toContain("Request: impl");
    expectSafe(status);
    expect(h.calls.onMulti).toBe(counts.onMulti);
    expect(h.calls.off).toBe(counts.off);
    expect(h.state()).toBe("ON");
    // STATUS does not take a mutation number: an ON started before it still commits.
    const loadGate = deferred<S4MultiInput | undefined>();
    h.setSession(async id => validSession(id));
    h.setLoad(() => loadGate.promise);
    const reOn = h.send("justice-s4-on");
    await flush();
    const during = await h.send("justice-s4-status");
    expect(during.text).toContain("state=OFF");
    loadGate.resolve(input);
    expect((await reOn).outcome).toBe("OK");
  });

  it("returns UNAVAILABLE for an unavailable status snapshot", async () => {
    const h = harness({ statusSnapshot: () => ({ state: "UNAVAILABLE", advisoryOnly: true, reason: "SNAPSHOT_INVALID" }) });
    const response = await h.send("justice-s4-status");
    expect(response.outcome).toBe("UNAVAILABLE");
    expect(response.text).toContain("SNAPSHOT_INVALID");
  });
});

describe("S4 command ordering races", () => {
  it("late_on_after_off", async () => {
    const h = harness();
    const load = deferred<S4MultiInput | undefined>();
    h.setLoad(() => load.promise);
    const on = h.send("justice-s4-on");
    await flush();
    const off = await h.send("justice-s4-off");
    expect(off.outcome).toBe("OK");
    load.resolve(input);
    const late = await on;
    expect(late.outcome).toBe("REJECTED");
    expect(late.text).toContain("SUPERSEDED");
    expect(h.calls.onMulti).toBe(0);
    expect(h.calls.off).toBe(2);
    expect(h.state()).toBe("OFF");
    expect(await h.controller.contextGuidance("parent")).toBeUndefined();
  });

  it("late_on_after_reon", async () => {
    const h = harness();
    const first = deferred<S4MultiInput | undefined>();
    const second = deferred<S4MultiInput | undefined>();
    h.setLoad(call => (call === 1 ? first.promise : second.promise));
    const on1 = h.send("justice-s4-on");
    await flush();
    const on2 = h.send("justice-s4-on");
    await flush();
    second.resolve(input);
    expect((await on2).outcome).toBe("OK");
    first.resolve({ ...input, requests: [{ id: "stale", category: "impl" }] });
    const late = await on1;
    expect(late.outcome).toBe("REJECTED");
    expect(late.text).toContain("SUPERSEDED");
    expect(h.calls.onMulti).toBe(1);
    expect(h.calls.off).toBe(2);
    const guidance = await h.controller.contextGuidance("parent");
    expect(guidance).toContain("Request: impl");
    expect(guidance).not.toContain("stale");
  });

  it("late_off_after_newer_on", async () => {
    const h = harness();
    const gate = deferred<unknown>();
    h.setSession(async (id, call) => (call === 1 ? gate.promise : validSession(id)));
    const off = h.send("justice-s4-off");
    await flush();
    expect((await h.send("justice-s4-on")).outcome).toBe("OK");
    gate.resolve(validSession("parent"));
    const late = await off;
    expect(late.outcome).toBe("REJECTED");
    expect(late.text).toContain("SUPERSEDED");
    expect(h.calls.off).toBe(1);
    expect(h.state()).toBe("ON");
  });

  it("applies a slow OFF when no newer mutation was validated", async () => {
    const h = harness();
    await h.send("justice-s4-on");
    const gate = deferred<unknown>();
    h.setSession(async () => gate.promise);
    const off = h.send("justice-s4-off");
    await flush();
    gate.resolve(validSession("parent"));
    expect((await off).outcome).toBe("OK");
    expect(h.state()).toBe("OFF");
  });

  it("invalid_later_request_does_not_supersede", async () => {
    const h = harness();
    const load = deferred<S4MultiInput | undefined>();
    h.setLoad(() => load.promise);
    const on = h.send("justice-s4-on");
    await flush();
    h.setSession(async () => ({ id: "parent", projectID: "other", location: { directory: DIRECTORY } }));
    expect((await h.send("justice-s4-off")).outcome).toBe("REJECTED");
    expect((await h.send("justice-s4-on", "parent", "/other")).outcome).toBe("REJECTED");
    h.setSession(async id => validSession(id));
    load.resolve(input);
    expect((await on).outcome).toBe("OK");
    expect(h.state()).toBe("ON");

    // A numbered but invalid later request validated first does not out-rank an earlier valid one.
    const g = harness();
    const gate = deferred<unknown>();
    g.setSession(async (_id, call) => (call === 1 ? gate.promise : { id: "parent", projectID: "other", location: { directory: DIRECTORY } }));
    const early = g.send("justice-s4-on");
    await flush();
    expect((await g.send("justice-s4-off")).outcome).toBe("REJECTED");
    g.setSession(async id => validSession(id));
    gate.resolve(validSession("parent"));
    expect((await early).outcome).toBe("OK");
    expect(g.state()).toBe("ON");
  });

  it("dispose_during_on", async () => {
    const h = harness();
    const load = deferred<S4MultiInput | undefined>();
    h.setLoad(() => load.promise);
    const on = h.send("justice-s4-on");
    await flush();
    h.controller.dispose();
    load.resolve(input);
    const late = await on;
    expect(late.outcome).toBe("UNAVAILABLE");
    expect(late.text).toContain("DISPOSED");
    expect(h.calls.onMulti).toBe(0);
    expect(h.real.statusSnapshot("parent", DIRECTORY).state).toBe("UNAVAILABLE");
    expect((await h.send("justice-s4-status")).text).toContain("DISPOSED");
    expect(await h.controller.contextGuidance("parent")).toBeUndefined();
  });

  it("location_changes_before_commit", async () => {
    const h = harness();
    h.setSession(async (id, call) => (call === 1 ? validSession(id) : { id, projectID: "project", location: { directory: "/other" } }));
    const response = await h.send("justice-s4-on");
    expect(response.outcome).toBe("UNAVAILABLE");
    expect(response.text).toContain("ACTIVATION_FAILED");
    expect(response.text).toContain("state=OFF");
    expect(h.calls.load).toBe(1);
    expect(h.calls.onMulti).toBe(0);
    expect(h.state()).toBe("OFF");

    // The final identity recheck also observes a newer validated mutation.
    const g = harness();
    const recheck = deferred<unknown>();
    g.setSession(async (id, call) => (call === 2 ? recheck.promise : validSession(id)));
    const on = g.send("justice-s4-on");
    await flush();
    expect(g.calls.session).toBe(2);
    expect((await g.send("justice-s4-off")).outcome).toBe("OK");
    recheck.resolve(validSession("parent"));
    expect((await on).text).toContain("SUPERSEDED");
    expect(g.calls.onMulti).toBe(0);
    expect(g.state()).toBe("OFF");
  });
});

describe("S4 Routing ON notice in context guidance", () => {
  const NOTICE_HEAD = "S4 Subagent Routing: ON for this session (owner opt-in).";
  const count = (text: string | undefined): number => (text ?? "").split(NOTICE_HEAD).length - 1;
  const both = async (h: Harness): Promise<void> => {
    await h.send("justice-s4-on");
    await h.send("justice-s4-routing-on");
  };

  it("leaves guidance identical while OFF, appends one notice while ON, and removes it after OFF", async () => {
    const h = harness();
    await h.send("justice-s4-on");
    const plain = h.real.guidanceText("parent", DIRECTORY);
    expect(await h.controller.contextGuidance("parent")).toBe(plain);

    await h.send("justice-s4-routing-on");
    for (let i = 0; i < 2; i++) {
      const text = await h.controller.contextGuidance("parent");
      expect(text?.startsWith(`${plain}\n\n${NOTICE_HEAD}`)).toBe(true);
      expect(count(text)).toBe(1);
      expect(text).toContain("[justice:<Request ID>]");
      expect(text).toContain("NOT_CONFIGURED");
      expect(text).toContain("explicit owner model instruction");
    }

    await h.send("justice-s4-routing-off");
    expect(await h.controller.contextGuidance("parent")).toBe(plain);
  });

  it("does not use another session's opt-in", async () => {
    const h = harness();
    await h.send("justice-s4-on");
    await h.send("justice-s4-routing-on", "other");
    expect(count(await h.controller.contextGuidance("parent"))).toBe(0);
  });

  it("supplies nothing while S4 Advisory is OFF", async () => {
    const h = harness();
    await both(h);
    await h.send("justice-s4-off");
    expect(h.routing.isOn("parent")).toBe(true);
    expect(await h.controller.contextGuidance("parent")).toBeUndefined();
  });

  it.each([
    ["location", { id: "parent", projectID: "project", location: { directory: "/other" } }],
    ["project", { id: "parent", projectID: "other", location: { directory: DIRECTORY } }],
    ["session", { id: "other", projectID: "project", location: { directory: DIRECTORY } }],
  ])("supplies nothing on a %s mismatch", async (_name, session) => {
    const h = harness();
    await both(h);
    h.setSession(async () => session);
    expect(await h.controller.contextGuidance("parent")).toBeUndefined();
  });

  it("reads Routing after the final session check, so an OFF made while waiting is seen", async () => {
    const h = harness();
    await both(h);
    const gate = deferred<unknown>();
    h.setSession(() => gate.promise);
    const pending = h.controller.contextGuidance("parent");
    h.routing.turnOff("parent");
    gate.resolve(validSession("parent"));
    const text = await pending;
    expect(text).toContain("Request: impl");
    expect(count(text)).toBe(0);
  });

  const controllerWith = async (
    text: string,
    extra: Partial<Parameters<typeof createS4CommandController>[0]>,
  ): Promise<string | undefined> => {
    const real = createS4Advisory();
    const controller = createS4CommandController({
      service: Object.freeze({ ...real, guidanceText: () => text }),
      directory: DIRECTORY,
      projectID: "project",
      version: "6.1.0",
      getSession: async (id) => validSession(id),
      loadInput: async () => ({ ok: true, value: input }),
      ...extra,
    });
    await controller.handle({ command: "justice-s4-on", sessionID: "parent", directory: DIRECTORY });
    await controller.handle({ command: "justice-s4-routing-on", sessionID: "parent", directory: DIRECTORY });
    return controller.contextGuidance("parent");
  };

  it("states in the notice alone that an owner OFF statement wins and that an earlier ON is not proof", async () => {
    const notice = ((await controllerWith("G", {})) ?? "").slice("G\n\n".length);
    expect(notice.startsWith(NOTICE_HEAD)).toBe(true);
    expect(notice).toContain(
      "An owner statement that Routing is OFF or must not be used wins over this notice: then do not omit `model` or add the marker for Routing.",
    );
    expect(notice).toContain("An ON line seen only in earlier context is not proof that Routing is still ON.");
    expect(notice).toContain("An explicit owner model instruction wins.");
    expect(notice).toContain("whose Native Agent Model is NOT_CONFIGURED");
    expect(notice).toContain("This does not prove that Routing was applied to a call.");
  });

  it("keeps the guidance and omits the notice when the Routing state cannot be read or applied", async () => {
    const broken = Object.freeze({
      ...createS4SubagentRoutingSessions(),
      isOn: (): boolean => { throw new Error("unreadable"); },
    });
    expect(await controllerWith("G", { routingSessions: broken })).toBe("G");
    const on = createS4SubagentRoutingSessions();
    on.turnOn("parent");
    expect(await controllerWith("G", { routingSessions: on, routingAvailable: () => false })).toBe("G");
  });

  it("omits only the notice when the total would exceed the guidance limit", async () => {
    const added = ((await controllerWith("G", {})) ?? "").length - 1;
    expect(added).toBeGreaterThan(0);
    const fits = "x".repeat(S4_MAX_GUIDANCE_CHARS - added);
    const atLimit = await controllerWith(fits, {});
    expect(atLimit).toHaveLength(S4_MAX_GUIDANCE_CHARS);
    expect(count(atLimit)).toBe(1);
    expect(await controllerWith(`${fits}x`, {})).toBe(`${fits}x`);
  });
});

describe("S4 context guidance", () => {
  it("supplies guidance only after the same session and generation validation", async () => {
    const h = harness();
    expect(await h.controller.contextGuidance("parent")).toBeUndefined();
    await h.send("justice-s4-on");
    expect(await h.controller.contextGuidance("parent")).toContain("Request: impl");
    expect(await h.controller.contextGuidance("child")).toBeUndefined();
    h.setSession(async () => ({ id: "parent", projectID: "project", location: { directory: "/other" } }));
    expect(await h.controller.contextGuidance("parent")).toBeUndefined();
    const gate = deferred<unknown>();
    h.setSession(async () => gate.promise);
    const pending = h.controller.contextGuidance("parent");
    await flush();
    h.setSession(async id => validSession(id));
    await h.send("justice-s4-off");
    gate.resolve(validSession("parent"));
    expect(await pending).toBeUndefined();
    h.setSession(async () => { throw new Error("boom"); });
    expect(await h.controller.contextGuidance("parent")).toBeUndefined();
  });
  describe("final publication (F-001)", () => {
    // A mutation whose commit is already queued as a microtask when the final guidance text is
    // produced: it runs on the very next microtask, i.e. before any continuation that is only
    // scheduled once the controller has returned. This models an OFF that lands in the window
    // between the last validation and the publication, independent of the engine's await hops.
    const offOnNextMicrotask = (): void => { queueMicrotask(() => { windowReal?.off("parent"); }); };
    let windowReal: ReturnType<typeof createS4Advisory> | undefined;

    it("publishes synchronously with the final validation, before a window OFF can land", async () => {
      const h = harness({ afterGuidanceText: offOnNextMicrotask });
      windowReal = h.real;
      await h.send("justice-s4-on");
      let stateAtPublish = "";
      let published: string | undefined;
      await h.controller.supplyContextGuidance("parent", guidance => { stateAtPublish = h.state(); published = guidance; });
      expect(published).toContain("Request: impl");
      expect(stateAtPublish).toBe("ON");
      expect(h.state()).toBe("OFF");
    });

    it("does not publish when OFF commits while the session read is pending", async () => {
      const h = harness();
      await h.send("justice-s4-on");
      const readGate = deferred<unknown>();
      h.setSession(async () => readGate.promise);
      let calls = 0;
      const pending = h.controller.supplyContextGuidance("parent", () => { calls++; });
      await flush();
      h.setSession(async id => validSession(id));
      await h.send("justice-s4-off");
      readGate.resolve(validSession("parent"));
      await pending;
      expect(calls).toBe(0);
    });

    it("never publishes after a Re-ON that supersedes the read", async () => {
      const h = harness();
      let publishedGeneration = 0;
      let calls = 0;
      await h.send("justice-s4-on");
      const readGate = deferred<unknown>();
      h.setSession(async () => readGate.promise);
      const pending = h.controller.supplyContextGuidance("parent", () => { calls++; publishedGeneration = h.calls.onMulti; });
      await flush();
      h.setSession(async id => validSession(id));
      await h.send("justice-s4-on");
      readGate.resolve(validSession("parent"));
      await pending;
      expect(calls).toBe(0);
      expect(publishedGeneration).toBe(0);
    });

    it("does not publish when disposed while the session read is pending", async () => {
      const h = harness();
      await h.send("justice-s4-on");
      const readGate = deferred<unknown>();
      h.setSession(async () => readGate.promise);
      let calls = 0;
      const pending = h.controller.supplyContextGuidance("parent", () => { calls++; });
      await flush();
      h.controller.dispose();
      readGate.resolve(validSession("parent"));
      await pending;
      expect(calls).toBe(0);
    });

    it("does not publish for a mismatched session, project or directory", async () => {
      const h = harness();
      await h.send("justice-s4-on");
      let calls = 0;
      for (const bad of [
        { id: "other", projectID: "project", location: { directory: DIRECTORY } },
        { id: "parent", projectID: "elsewhere", location: { directory: DIRECTORY } },
        { id: "parent", projectID: "project", location: { directory: "/other" } },
      ]) {
        h.setSession(async () => bad);
        await h.controller.supplyContextGuidance("parent", () => { calls++; });
      }
      expect(calls).toBe(0);
    });

    it("contains a throwing publish callback", async () => {
      const h = harness();
      await h.send("justice-s4-on");
      await expect(h.controller.supplyContextGuidance("parent", () => { throw new Error("boom"); })).resolves.toBeUndefined();
    });

    it("publishes when ON and valid (and not when OFF)", async () => {
      const h = harness();
      const seen: string[] = [];
      await h.controller.supplyContextGuidance("parent", g => { seen.push(g); });
      expect(seen).toHaveLength(0);
      await h.send("justice-s4-on");
      await h.controller.supplyContextGuidance("parent", g => { seen.push(g); });
      expect(seen).toHaveLength(1);
      expect(seen[0]).toContain("Request: impl");
    });
  });
});

// ---------------------------------------------------------------------------------------------
// Project root display (linked worktree spec §6.1, §7, §7.1). Expected lines are fixed literals.
// ---------------------------------------------------------------------------------------------

const DIGEST_A = "a".repeat(64);
const DIGEST_B = "b".repeat(64);
const STATUS_NOTICE =
  "Advisory only; not authorization. Native execution NOT_VERIFIED. Configured and recommended models " +
  "reflect the settings snapshot recorded at the most recent activation and are never re-read by this " +
  "command. The shown state is the committed state at the time of this response (UNKNOWN means it " +
  "cannot be confirmed); later state is not guaranteed.";
const EXISTING_META_LINES = [
  "Configuration: justice.jsonc (schemaVersion 1)",
  "  Profile: standard",
  "  Profile Source: global",
  "  Active Snapshot Revision: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "  Definition Sources: global=1 project=0 profile=0 aliasRefs=0",
];
const metaSource = Object.freeze({
  profile: "standard",
  profileLayer: "global" as const,
  aliases: new Map(),
  agents: new Map(),
  categories: new Map(),
  requests: new Map([["impl", Object.freeze({ layer: "global" as const, aliasRefs: Object.freeze([]) })]]),
});
const modern = (projectRoot?: unknown): S4MultiInput => ({
  ...input,
  configMeta: { profile: "standard", revision: DIGEST_A, source: metaSource, ...(projectRoot === undefined ? {} : { projectRoot }) } as ModelConfigMeta,
});
/** Lines from `Configuration:` up to (not including) the first request entry. */
const configBlock = (text: string): string[] => {
  const lines = text.split("\n");
  const start = lines.indexOf("Configuration: justice.jsonc (schemaVersion 1)");
  const end = lines.findIndex(line => line.startsWith("Request: "));
  return start < 0 || end < 0 ? [] : lines.slice(start, end);
};

function rootController(opts: {
  load?: () => Promise<ActivationResult>;
  revision?: () => Promise<S4ConfigRevisionView>;
  session?: (sessionID: string, call: number) => Promise<unknown>;
  service?: Partial<S4AdvisoryService>;
} = {}) {
  const real = createS4Advisory();
  let sessionCalls = 0;
  const session = opts.session ?? (async (id: string) => validSession(id));
  const controller = createS4CommandController({
    service: Object.freeze({ ...real, ...opts.service }),
    directory: DIRECTORY,
    projectID: "project",
    version: "6.1.0",
    getSession: (id: string) => session(id, ++sessionCalls),
    loadInput: opts.load ?? (async () => ({ ok: true, value: modern("LINKED_WORKTREE") })),
    ...(opts.revision === undefined ? {} : { currentConfigRevision: opts.revision }),
    isSessionNotFound: (error: unknown): boolean => error === NOT_FOUND,
  });
  const send = (command: S4CommandName): Promise<S4RpcResponse> => controller.handle({ command, sessionID: "parent", directory: DIRECTORY });
  return { real, controller, send };
}

describe("S4 project root display", () => {
  it("ON success response shows only the Snapshot line", async () => {
    const h = rootController({ revision: async () => ({ state: "PRESENT", revision: DIGEST_A, projectRoot: "MAIN" }) });
    const on = await h.send("justice-s4-on");
    expect(on.outcome).toBe("OK");
    expect(configBlock(on.text)).toEqual([...EXISTING_META_LINES, "  Snapshot Project Root: LINKED_WORKTREE"]);
    expect(on.text).not.toContain("Current ");
    // formatS4Status keeps the ON context: the Snapshot line only.
    const snapshot = h.real.statusSnapshot("parent", DIRECTORY);
    expect(configBlock(formatS4Status(snapshot, "6.1.0"))).toEqual([...EXISTING_META_LINES, "  Snapshot Project Root: LINKED_WORKTREE"]);
  });

  it("STATUS with a revision dependency shows Snapshot, current revision lines, then Current", async () => {
    const h = rootController({ revision: async () => ({ state: "PRESENT", revision: DIGEST_A, projectRoot: "LINKED_WORKTREE" }) });
    await h.send("justice-s4-on");
    const status = await h.send("justice-s4-status");
    expect(status.outcome).toBe("OK");
    expect(configBlock(status.text)).toEqual([
      ...EXISTING_META_LINES,
      "  Snapshot Project Root: LINKED_WORKTREE",
      "  Current File Revision: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "  Revision State: CURRENT",
      "  Current Project Root: LINKED_WORKTREE",
    ]);
    const changed = rootController({ revision: async () => ({ state: "PRESENT", revision: DIGEST_B, projectRoot: "MAIN" }) });
    await changed.send("justice-s4-on");
    expect(configBlock((await changed.send("justice-s4-status")).text)).toEqual([
      ...EXISTING_META_LINES,
      "  Snapshot Project Root: LINKED_WORKTREE",
      "  Current File Revision: bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "  Revision State: CHANGED_REQUIRES_REON",
      "  Note: run justice-s4-on again to use the current files; this session keeps its snapshot.",
      "  Current Project Root: MAIN",
    ]);
  });

  it("STATUS without a revision dependency shows Current Project Root: UNKNOWN and no current revision lines", async () => {
    const h = rootController();
    await h.send("justice-s4-on");
    const status = await h.send("justice-s4-status");
    expect(configBlock(status.text)).toEqual([
      ...EXISTING_META_LINES,
      "  Snapshot Project Root: LINKED_WORKTREE",
      "  Current Project Root: UNKNOWN",
    ]);
  });

  it("STATUS whose revision read throws shows Current File Revision: UNKNOWN and Current Project Root: UNKNOWN", async () => {
    const h = rootController({ revision: async () => { throw new Error("boom /home/secret"); } });
    await h.send("justice-s4-on");
    const status = await h.send("justice-s4-status");
    expectSafe(status);
    expect(configBlock(status.text)).toEqual([
      ...EXISTING_META_LINES,
      "  Snapshot Project Root: LINKED_WORKTREE",
      "  Current File Revision: UNKNOWN",
      "  Revision State: UNKNOWN",
      "  Current Project Root: UNKNOWN",
    ]);
  });

  it("STATUS separates the activation snapshot root from the current read root", async () => {
    const h = rootController({ revision: async () => ({ state: "UNKNOWN", projectRoot: "UNVERIFIED" }) });
    await h.send("justice-s4-on");
    expect(configBlock((await h.send("justice-s4-status")).text)).toEqual([
      ...EXISTING_META_LINES,
      "  Snapshot Project Root: LINKED_WORKTREE",
      "  Current File Revision: UNKNOWN",
      "  Revision State: UNKNOWN",
      "  Current Project Root: UNVERIFIED",
    ]);
  });

  it("missing or invalid values render UNKNOWN, never UNVERIFIED", () => {
    const real = createS4Advisory();
    for (const [name, meta, current] of [
      ["missing", undefined, { state: "PRESENT", revision: DIGEST_A }],
      ["invalid", "bogus", { state: "PRESENT", revision: DIGEST_A, projectRoot: "bogus" }],
      ["wrong type", 1, { state: "PRESENT", revision: DIGEST_A, projectRoot: null }],
    ] as const) {
      expect(real.onMulti(name, DIRECTORY, modern(meta))).toBe(true);
      const snapshot = real.statusSnapshot(name, DIRECTORY);
      const rendered = renderS4Status(snapshot, "6.1.0", current as unknown as S4ConfigRevisionView, "STATUS");
      expect(rendered.ok).toBe(true);
      expect([name, configBlock(rendered.text)]).toEqual([name, [
        ...EXISTING_META_LINES,
        "  Snapshot Project Root: UNKNOWN",
        "  Current File Revision: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "  Revision State: CURRENT",
        "  Current Project Root: UNKNOWN",
      ]]);
      expect(rendered.text).not.toContain("UNVERIFIED");
    }
  });

  it("ON failure carries the activation read's root", async () => {
    const carried = rootController({ load: async () => ({ ok: false, reason: "CONTEXT_UNAVAILABLE", projectRoot: "UNVERIFIED" }) });
    const onText = (await carried.send("justice-s4-on")).text;
    expect(onText).toBe("Justice S4 Advisory: UNAVAILABLE reason=CONTEXT_UNAVAILABLE state=OFF projectRoot=UNVERIFIED (advisory only, not authorization)");
    const thrown = rootController({ load: async () => { throw new Error("boom /home/secret"); } });
    const thrownText = (await thrown.send("justice-s4-on")).text;
    expect(thrownText).toBe("Justice S4 Advisory: UNAVAILABLE reason=NATIVE_READ_FAILED state=OFF projectRoot=UNKNOWN (advisory only, not authorization)");
    const absent = rootController({ load: async () => ({ ok: false, reason: "CONFIG_INVALID" }) });
    expect((await absent.send("justice-s4-on")).text).toBe("Justice S4 Advisory: UNAVAILABLE reason=CONFIG_INVALID state=OFF projectRoot=UNKNOWN (advisory only, not authorization)");
    const invalid = rootController({ load: async () => ({ ok: false, reason: "ACTIVATION_FAILED", projectRoot: "bogus" } as unknown as ActivationResult) });
    expect((await invalid.send("justice-s4-on")).text).toBe("Justice S4 Advisory: UNAVAILABLE reason=ACTIVATION_FAILED state=OFF projectRoot=UNKNOWN (advisory only, not authorization)");
  });

  it("a malformed loadInput result also carries projectRoot", async () => {
    const nonRecord = rootController({ load: async () => null as unknown as ActivationResult });
    expect((await nonRecord.send("justice-s4-on")).text).toBe("Justice S4 Advisory: UNAVAILABLE reason=ACTIVATION_FAILED state=OFF projectRoot=UNKNOWN (advisory only, not authorization)");
    const unknownReason = rootController({ load: async () => ({ ok: false, reason: "BOGUS", projectRoot: "LINKED_WORKTREE" }) as unknown as ActivationResult });
    expect((await unknownReason.send("justice-s4-on")).text).toBe("Justice S4 Advisory: UNAVAILABLE reason=ACTIVATION_FAILED state=OFF projectRoot=LINKED_WORKTREE (advisory only, not authorization)");
    const invalidRoot = rootController({ load: async () => ({ ok: false, reason: "BOGUS", projectRoot: "bogus" }) as unknown as ActivationResult });
    expect((await invalidRoot.send("justice-s4-on")).text).toBe("Justice S4 Advisory: UNAVAILABLE reason=ACTIVATION_FAILED state=OFF projectRoot=UNKNOWN (advisory only, not authorization)");
  });

  it("OFF STATUS, UNAVAILABLE STATUS, OFF response and legacy STATUS / ON success output keep the master text; STATUS only appends record lines", async () => {
    const off = rootController({ revision: async () => ({ state: "PRESENT", revision: DIGEST_A, projectRoot: "MAIN" }) });
    const offStatus = await off.send("justice-s4-status");
    expect(offStatus.outcome).toBe("OK");
    expect(offStatus.text.startsWith(`Justice S4 Advisory STATUS (version 6.1.0)\nstate=OFF\n${STATUS_NOTICE}\nrecord=`)).toBe(true);
    expect(await off.send("justice-s4-off")).toEqual({
      outcome: "OK",
      text: `Justice S4 Advisory: OFF applied for this session.\nJustice S4 Advisory STATUS (version 6.1.0)\nstate=OFF\n${STATUS_NOTICE}`,
    });
    const unavailableStatus = rootController({
      revision: async () => ({ state: "PRESENT", revision: DIGEST_A, projectRoot: "MAIN" }),
      service: { statusSnapshot: () => ({ state: "UNAVAILABLE", advisoryOnly: true, reason: "SNAPSHOT_INVALID" }) },
    });
    expect(await unavailableStatus.send("justice-s4-status")).toEqual({
      outcome: "UNAVAILABLE",
      text: `Justice S4 Advisory STATUS (version 6.1.0)\nstate=UNAVAILABLE reason=SNAPSHOT_INVALID\n${STATUS_NOTICE}`,
    });
    const legacyBody = [
      "Justice S4 Advisory STATUS (version 6.1.0)",
      "state=ON",
      STATUS_NOTICE,
      "requests=1 candidates=1 unavailable=0 guidanceOmitted=0",
      "Request: impl",
      "  Native Agent: coder",
      "  State: CANDIDATE_ONLY",
      "  Configured Model: fixture/model-a",
      "  Recommended Model: fixture/model-a",
      "  Binding: MATCHING",
    ].join("\n");
    const legacy = rootController({
      load: async () => ({ ok: true, value: input }),
      revision: async () => ({ state: "PRESENT", revision: DIGEST_A, projectRoot: "MAIN" }),
    });
    expect(await legacy.send("justice-s4-on")).toEqual({ outcome: "OK", text: `Justice S4 Advisory: ON applied for this session.\n${legacyBody}` });
    const legacyStatus = await legacy.send("justice-s4-status");
    expect(legacyStatus.outcome).toBe("OK");
    expect(legacyStatus.text.startsWith(`${legacyBody}\nrecord=ON\nscope=THIS_PLUGIN_INSTANCE `)).toBe(true);
  });

  it("ON failures not produced by loadInput are byte-identical to master", async () => {
    const recheckRead = rootController({ session: async (id, call) => { if (call === 2) throw new Error("boom"); return validSession(id); } });
    expect((await recheckRead.send("justice-s4-on")).text).toBe("Justice S4 Advisory: UNAVAILABLE reason=NATIVE_READ_FAILED state=OFF (advisory only, not authorization)");
    const recheckMoved = rootController({ session: async (id, call) => (call === 2 ? { id, projectID: "project", location: { directory: "/other" } } : validSession(id)) });
    expect((await recheckMoved.send("justice-s4-on")).text).toBe("Justice S4 Advisory: UNAVAILABLE reason=ACTIVATION_FAILED state=OFF (advisory only, not authorization)");
    const commit = rootController({ service: { onMulti: () => false } });
    expect((await commit.send("justice-s4-on")).text).toBe("Justice S4 Advisory: UNAVAILABLE reason=ACTIVATION_FAILED state=OFF (advisory only, not authorization)");
    const snapshot = rootController({ service: { statusSnapshot: () => ({ state: "OFF", advisoryOnly: true }) } });
    expect((await snapshot.send("justice-s4-on")).text).toBe("Justice S4 Advisory: UNAVAILABLE reason=SNAPSHOT_INVALID state=OFF (advisory only, not authorization)");
    const rejected = rootController({ session: async () => null });
    expect(await rejected.send("justice-s4-on")).toEqual({
      outcome: "REJECTED",
      text: "Justice S4 Advisory: REJECTED reason=SESSION_MISMATCH (no change applied by this request; advisory only, not authorization)",
    });
    const fixed = createS4FixedResponder("CONTEXT_UNAVAILABLE");
    expect(await fixed({ command: "justice-s4-on", sessionID: "parent", directory: DIRECTORY })).toEqual({
      outcome: "UNAVAILABLE",
      text: "Justice S4 Advisory: UNAVAILABLE reason=CONTEXT_UNAVAILABLE (no change applied by this request; advisory only, not authorization)",
    });
  });
});
