import { describe, expect, it } from "vitest";
import type { S4MultiInput } from "../../src/core/s4-guidance";
import { formatSessionState, type FeatureState } from "../../src/core/session-state/format";
import { registerAdvisoryService, type AdvisoryServiceContext } from "../../src/runtime/daily-advisory-commands";
import type { GitSnapshot } from "../../src/runtime/daily-advisory-report";
import { createAdvisorySessions } from "../../src/runtime/daily-advisory-session";
import { createS4Advisory } from "../../src/runtime/s4-advisory";
import { createS4CommandController, type ActivationResult, type S4CommandName } from "../../src/runtime/s4-rpc";

const DIR = "/private/fixture";
const NONE: FeatureState = { state: "OFF", reason: "NO_RECORD_IN_THIS_INSTANCE" };
const ok = (head = "h"): GitSnapshot => ({ state: "OK", head, files: new Map(), unsafeDropped: 0 });

async function daily(options: Readonly<{ git?: () => Promise<GitSnapshot>; cap?: number; rpcThrows?: boolean }> = {}) {
  let execute: ((input: unknown) => Promise<{ text: string }>) | undefined;
  const sessions = createAdvisorySessions({ directory: DIR, ...(options.cap === undefined ? {} : { transitionCap: options.cap }) });
  const handle = { dispose: (): void => undefined };
  const context = {
    rpc: { register: async (_d: unknown, h: { execute: typeof execute }) => {
      if (options.rpcThrows === true) throw new Error("boom");
      execute = h.execute;
      return handle;
    } },
    tool: { hook: async () => handle },
  } as unknown as AdvisoryServiceContext;
  const service = await registerAdvisoryService(context, {
    sessions, directory: DIR, version: "1.0.0", strictState: "OFF",
    git: { snapshot: options.git ?? (async (): Promise<GitSnapshot> => ok()), readPlanFile: async () => null },
    sessionExists: async () => true, reviewSummary: async () => "",
  });
  const send = async (command: string, sessionID = "s1"): Promise<string> =>
    (await execute?.({ command, sessionID, directory: DIR }))?.text ?? "";
  return { service, sessions, send };
}

/** The Daily STATUS text and the reader must describe the same state. */
async function expectDailySame(h: Awaited<ReturnType<typeof daily>>, id = "s1"): Promise<void> {
  const status = await h.send("justice-status", id);
  const got = h.service.sessionState?.(id);
  expect(status).toContain(`advisoryState=${got?.state}\n`);
  if (got?.state === "OFF") expect(status).toContain(`continuity=${got.reason} `);
  if (got?.state === "UNAVAILABLE") expect(status).toContain(`\nreason=${got.reason}\n`);
}

describe("Daily session state reader", () => {
  it("follows no record, READY, explicit OFF and re-ON exactly as STATUS does", async () => {
    const h = await daily();
    expect(h.service.sessionState?.("s1")).toEqual({ state: "OFF", reason: "NO_EPOCH_IN_THIS_INSTANCE" });
    await expectDailySame(h);
    await h.send("justice-on");
    expect(h.service.sessionState?.("s1")).toEqual({ state: "READY" });
    expect(h.service.sessionState?.("s2")).toEqual({ state: "OFF", reason: "NO_EPOCH_IN_THIS_INSTANCE" });
    await expectDailySame(h);
    await h.send("justice-off");
    expect(h.service.sessionState?.("s1")).toEqual({ state: "OFF", reason: "OFF_EXPLICIT_IN_THIS_INSTANCE" });
    await expectDailySame(h);
    await h.send("justice-on");
    expect(h.service.sessionState?.("s1")).toEqual({ state: "READY" });
  });

  it("reports an unavailable baseline and lost history", async () => {
    const h = await daily({ git: async () => ({ state: "UNAVAILABLE", reason: "STAGED_CHANGES_PRESENT" }) });
    await h.send("justice-on");
    expect(h.service.sessionState?.("s1")).toEqual({ state: "UNAVAILABLE", reason: "STAGED_CHANGES_PRESENT" });
    await expectDailySame(h);
    const lost = await daily({ cap: 1 });
    await lost.send("justice-on");
    await lost.send("justice-off");
    await lost.send("justice-on", "s2");
    expect(lost.service.sessionState?.("s1")).toEqual({ state: "OFF", reason: "OFF_HISTORY_UNAVAILABLE" });
    await expectDailySame(lost);
    const text = formatSessionState({ daily: lost.service.sessionState?.("s1") ?? NONE, s4: NONE, routing: NONE });
    expect(text).toContain("- Daily Advisory: OFF (OFF_HISTORY_UNAVAILABLE)");
    expect(text).toContain("name its command: /justice-s4-on, /justice-s4-routing-on.");
  });

  it("has no side effect, reports DISPOSED after dispose, and is absent when the RPC was not registered", async () => {
    const h = await daily();
    await h.send("justice-on");
    const before = JSON.stringify([h.sessions.continuity("s1"), h.sessions.continuity("s2")]);
    for (let i = 0; i < 5; i += 1) { h.service.sessionState?.("s1"); h.service.sessionState?.("s2"); }
    expect(JSON.stringify([h.sessions.continuity("s1"), h.sessions.continuity("s2")])).toBe(before);
    await h.service.dispose();
    expect(h.service.sessionState?.("s1")).toEqual({ state: "UNAVAILABLE", reason: "DISPOSED" });
    expect((await daily({ rpcThrows: true })).service.sessionState).toBeUndefined();
  });
});

const model = { provider: "fixture", model: "model-a", billingRef: "secret-budget" };
const input: S4MultiInput = {
  base: {
    registry: {
      categories: [{ id: "impl", profile: "pa", enabled: true }],
      profiles: [{ id: "pa", enabled: true, candidates: [model] }],
      bindings: [], workers: [{ category: "impl", nativeAgent: "coder" }],
    },
    nativeAgents: new Set(["coder"]),
    agents: [{ agent: "coder", profile: "pa", categories: ["impl"], allowed: [model] }],
    ownerAllowed: [model], allowedAgentCategoryBindings: [],
    allowedCategoryWorkerBindings: [{ categoryId: "impl", workerAgentId: "coder", profileId: "pa" }],
    catalog: [model], availability: [{ candidate: model, state: "AVAILABLE" }],
  },
  requests: [{ id: "impl", category: "impl" }],
  nativeModels: new Map(),
};

function s4(options: Readonly<{ load?: () => Promise<ActivationResult>; hook?: () => boolean; service?: ReturnType<typeof createS4Advisory> }> = {}) {
  const service = options.service ?? createS4Advisory();
  const controller = createS4CommandController({
    service, directory: DIR, projectID: "project", version: "6.15.0",
    getSession: async (id) => ({ id, projectID: "project", location: { directory: DIR } }),
    loadInput: options.load ?? (async (): Promise<ActivationResult> => ({ ok: true, value: input })),
    ...(options.hook === undefined ? {} : { routingAvailable: options.hook }),
  });
  const send = async (command: S4CommandName, sessionID = "s1"): Promise<string> =>
    (await controller.executeS4Command({ command, sessionID, directory: DIR })).text;
  return { controller, send };
}

async function expectS4Same(h: ReturnType<typeof s4>): Promise<void> {
  const { advisory, routing } = h.controller.sessionState("s1");
  for (const [state, status] of [[advisory, "justice-s4-status"], [routing, "justice-s4-routing-status"]] as const) {
    const text = await h.send(status);
    if (state.state === "UNAVAILABLE") expect(text).toContain(`reason=${state.reason}`);
    else {
      expect(text).toContain(`\nstate=${state.state}\n`);
      expect(text).toMatch(new RegExp(`^record=${state.state === "ON" ? "ON" : state.reason}( |$)`, "mu"));
    }
  }
}

describe("S4 session state reader", () => {
  const NO_RECORD = { state: "OFF", reason: "NO_RECORD_IN_THIS_INSTANCE" };
  const EXPLICIT = { state: "OFF", reason: "OFF_EXPLICIT_IN_THIS_INSTANCE" };

  it("keeps Advisory and Routing independent and equal to their STATUS", async () => {
    const h = s4();
    expect(h.controller.sessionState("s1")).toEqual({ advisory: NO_RECORD, routing: NO_RECORD });
    await expectS4Same(h);
    await h.send("justice-s4-on");
    expect(h.controller.sessionState("s1")).toEqual({ advisory: { state: "ON" }, routing: NO_RECORD });
    await h.send("justice-s4-routing-on");
    expect(h.controller.sessionState("s1")).toEqual({ advisory: { state: "ON" }, routing: { state: "ON" } });
    expect(h.controller.sessionState("s2")).toEqual({ advisory: NO_RECORD, routing: NO_RECORD });
    await expectS4Same(h);
    await h.send("justice-s4-off");
    expect(h.controller.sessionState("s1")).toEqual({ advisory: EXPLICIT, routing: { state: "ON" } });
    await h.send("justice-s4-routing-off");
    expect(h.controller.sessionState("s1")).toEqual({ advisory: EXPLICIT, routing: EXPLICIT });
    await expectS4Same(h);
  });

  it("reports pending, then a failed ON, and never the earlier ON", async () => {
    let finish: ((r: ActivationResult) => void) | undefined;
    let calls = 0;
    const h = s4({ load: () => (calls++ === 0 ? Promise.resolve({ ok: true, value: input }) : new Promise((r) => { finish = r; })) });
    await h.send("justice-s4-on");
    const again = h.send("justice-s4-on");
    while (finish === undefined) await Promise.resolve();
    expect(h.controller.sessionState("s1").advisory).toEqual({ state: "OFF", reason: "ON_PENDING" });
    finish({ ok: false, reason: "CONFIG_INVALID" });
    await again;
    expect(h.controller.sessionState("s1").advisory).toEqual({ state: "OFF", reason: "ON_FAILED_IN_THIS_INSTANCE" });
    await expectS4Same(h);
  });

  it.each([
    ["routing", "justice-s4-routing-off", "/justice-on, /justice-s4-on."],
    ["advisory", "justice-s4-off", "/justice-on, /justice-s4-routing-on."],
  ] as const)("reports lost %s history after 256 newer sessions and does not offer that feature", async (key, off, others) => {
    const h = s4();
    await h.send(off);
    for (let i = 0; i < 256; i += 1) await h.send(off, `other${i}`);
    const state = h.controller.sessionState("s1");
    expect(state[key]).toEqual({ state: "OFF", reason: "HISTORY_UNAVAILABLE" });
    await expectS4Same(h);
    expect(formatSessionState({ daily: NONE, s4: state.advisory, routing: state.routing })).toContain(`name its command: ${others}`);
  });

  it("reports an unavailable Hook, an unusable snapshot and dispose, never ON", async () => {
    const noHook = s4({ hook: () => false });
    expect(noHook.controller.sessionState("s1").routing).toEqual({ state: "UNAVAILABLE", reason: "HOOK_UNAVAILABLE" });
    await expectS4Same(noHook);

    const base = createS4Advisory();
    const broken = s4({ service: { ...base, statusSnapshot: () => ({ state: "ON", advisoryOnly: true, entries: [], candidateCount: 0, unavailableCount: 0, guidanceOmitted: 0 }) } });
    expect(broken.controller.sessionState("s1").advisory).toEqual({ state: "UNAVAILABLE", reason: "SNAPSHOT_INVALID" });
    await expectS4Same(broken);

    const h = s4();
    await h.send("justice-s4-on");
    await h.send("justice-s4-routing-on");
    h.controller.dispose();
    const gone = { state: "UNAVAILABLE", reason: "DISPOSED" };
    expect(h.controller.sessionState("s1")).toEqual({ advisory: gone, routing: gone });
  });
});
