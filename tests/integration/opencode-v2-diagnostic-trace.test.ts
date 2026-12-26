import { afterEach, describe, expect, it, vi } from "vitest";
import {
  events,
  flush,
  instance,
  instanceLines,
  MAIN,
  move,
  publishMoved,
  s4,
  TREE,
  traceLines,
  withoutTrace,
  world,
  type World,
} from "./diagnostic-trace-host";

// No real Git process: every Daily baseline is unavailable without a specific reason.
vi.mock("../../src/runtime/daily-advisory-report", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/runtime/daily-advisory-report")>();
  return {
    ...original,
    createAdvisoryGitPort: (): ReturnType<typeof original.createAdvisoryGitPort> => ({
      snapshot: async () => ({ state: "UNAVAILABLE" }),
      readPlanFile: async () => null,
      worktreeRoot: async () => null,
    }),
  };
});

const on = { diagnostics: { enabled: true } };
const start = (w: World, directory = MAIN, options: Record<string, unknown> = {}) =>
  instance(w, { directory, options: { ...on, ...options } });
const tokenOf = (status: string): string => instanceLines(status)[0]!.split(" ")[1]!;
const unattributed = "trace.events: UNAVAILABLE (SESSION_NOT_ATTRIBUTED)";
// STATUS prints timestamps to the second, so two runs compared verbatim need one clock.
const freezeClock = (): void => {
  vi.useFakeTimers({ toFake: ["Date"] });
};

describe("diagnostic trace wiring", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("adds no public tool, RPC or hook", async () => {
    const plain = await instance(world());
    const traced = await start(world());
    expect(traced.tools).toEqual(plain.tools);
    expect([...traced.rpcs.keys()]).toEqual([...plain.rpcs.keys()]);
    expect(traced.contextHooks).toHaveLength(plain.contextHooks.length);
    expect(traced.toolHooks.map(([name]) => name)).toEqual(plain.toolHooks.map(([name]) => name));
  });

  it("changes no existing STATUS text or context block", async () => {
    const run = async (options: Record<string, unknown>) => {
      const w = world();
      const h = await instance(w, { options });
      await h.send("justice-on");
      await h.send("justice-s4-on");
      return { status: withoutTrace(await h.status()), block: await h.request() };
    };
    freezeClock();
    const off = await run({});
    const traced = await run(on);
    expect(traced.block).toBe(off.block);
    // The session ID differs per world and appears only as a token.
    expect(traced.status).toBe(off.status);
  });

  it.each([
    ["no id", { id: undefined }],
    ["no created", { created: undefined }],
  ])("counts a move in neither Daily nor the trace when it has %s", async (_name, over) => {
    const w = world();
    const main = await start(w, MAIN);
    await main.send("justice-on");
    await publishMoved(w, {
      id: "evt_incomplete",
      created: Date.now(),
      type: "session.moved",
      data: { sessionID: w.root, location: { directory: TREE }, projectID: "project" },
      durable: { aggregateID: w.root, seq: 1, version: 1 },
      ...over,
    });
    const status = await main.status();
    expect(status).toContain("movement=NOT_OBSERVED");
    expect(events(status).filter((line) => line.includes("MOVED"))).toEqual([]);
  });

  it("shows the earlier location's records after a move, without inheriting state", async () => {
    const w = world();
    const main = await start(w, MAIN);
    const tree = await start(w, TREE);
    await main.send("justice-on");
    await main.send("justice-s4-on");
    await move(w, TREE);
    await tree.request();
    const status = await tree.status();
    const seen = events(status);
    expect(seen[0]).toMatch(/^OTHER_1 DAILY ON epoch=1 baseline=[A-Z_]+$/u);
    expect(seen.slice(1)).toEqual([
      "OTHER_1 S4 ON",
      "OTHER_1 MOVED AWAY to=HERE",
      expect.stringMatching(
        /^HERE CONTEXT ADDED daily=OFF:NO_EPOCH_IN_THIS_INSTANCE s4=OFF:NO_RECORD_IN_THIS_INSTANCE /u,
      ),
    ]);
    expect(instanceLines(status)).toHaveLength(2);
  });

  it("keeps records across a move back and shows when an earlier instance ended", async () => {
    const w = world();
    const main = await start(w, MAIN);
    const tree = await start(w, TREE);
    await main.send("justice-s4-on");
    await move(w, TREE);
    await tree.send("justice-s4-routing-on");
    await move(w, MAIN);
    await main.cleanup();
    const again = await start(w, MAIN);
    const status = await again.status();
    expect(events(status)).toEqual([
      "HERE S4 ON",
      "HERE MOVED AWAY to=OTHER_1",
      "OTHER_1 ROUTING ON",
      "OTHER_1 MOVED AWAY to=HERE",
    ]);
    const lines = instanceLines(status);
    expect(lines).toHaveLength(3);
    expect(lines.filter((line) => /ended=\d{4}-/u.test(line))).toHaveLength(1);
    expect(await again.request()).toContain("- S4 Advisory: OFF (NO_RECORD_IN_THIS_INSTANCE)");
  });

  it("records nothing after cleanup", async () => {
    const w = world();
    const first = await start(w);
    await first.send("justice-s4-on");
    await first.cleanup();
    await first.send("justice-s4-off");
    await first.send("justice-off");
    await first.request();
    expect(events(await (await start(w)).status())).toEqual(["HERE S4 ON"]);
  });

  it("keeps ON and OFF instances apart", async () => {
    const w = world();
    const off = await instance(w, { directory: MAIN });
    const traced = await start(w, TREE);
    await off.send("justice-s4-on");
    expect(traceLines(await off.status())).toEqual([]);
    await move(w, TREE);
    const status = await traced.status();
    expect(status).toContain("trace.events: NOT_OBSERVED (no retained record)");
    expect(instanceLines(status)).toHaveLength(1);
  });

  it("does not expose retained records while off, and restores no state when on again", async () => {
    const w = world();
    const first = await start(w);
    await first.send("justice-s4-on");
    await first.cleanup();
    const off = await instance(w);
    await off.send("justice-s4-routing-on");
    expect(traceLines(await off.status())).toEqual([]);
    await off.cleanup();
    const again = await start(w);
    expect(await again.request()).toContain(
      "- S4 Advisory: OFF (NO_RECORD_IN_THIS_INSTANCE)",
    );
    expect(events(await again.status())).toEqual([
      "HERE S4 ON",
      expect.stringContaining("HERE CONTEXT ADDED"),
    ]);
  });

  it("separates projects, including instance metadata", async () => {
    const w = world();
    const mine = await start(w);
    await mine.send("justice-s4-on");
    const theirs = await instance(w, { directory: TREE, projectID: "other-project", options: on });
    await move(w, TREE, "other-project");
    const status = await theirs.status();
    expect(events(status)).toEqual([]);
    expect(instanceLines(status)).toHaveLength(1);
    expect(status).not.toContain(tokenOf(await mine.status(w.root)) || "unreachable");
  });

  it("lists only the instances this session's records refer to", async () => {
    const w = world();
    const main = await start(w, MAIN);
    const tree = await start(w, TREE);
    w.sessions.set("ses_second", { id: "ses_second", projectID: "project", location: { directory: TREE } });
    await tree.send("justice-s4-on", "ses_second");
    await instance(world("other-project"), { projectID: "other-project", options: on });
    await main.send("justice-s4-on");
    const status = await main.status();
    expect(events(status)).toEqual(["HERE S4 ON"]);
    expect(instanceLines(status)).toHaveLength(1);
  });

  it.each([
    ["workspace location", true, async (w: World) => ({ id: w.root, projectID: "project", location: { directory: MAIN, workspaceID: "wrk_1" } })],
    ["null", false, async () => null],
    ["an error", false, async (): Promise<unknown> => Promise.reject(new Error("boom"))],
  ] as const)("keeps today's answers and adds no event when the session read returns %s", async (_name, listed, read) => {
    const run = async (options: Record<string, unknown>) => {
      const w = world();
      const h = await instance(w, { options });
      w.read = () => read(w);
      const onText = await h.send("justice-s4-on");
      const block = await h.request();
      return { onText, block, status: await h.status() };
    };
    freezeClock();
    const off = await run({});
    const traced = await run(on);
    expect(traced.onText).toBe(off.onText);
    expect(traced.block).toBe(off.block);
    expect(withoutTrace(traced.status)).toBe(withoutTrace(off.status));
    expect(events(traced.status)).toEqual([]);
    // A session the Host does not return gets today's refusal, with no trace at all.
    expect(traced.status.includes(unattributed)).toBe(listed);
  });

  it("records a late S4 failure where it was requested, not as a move", async () => {
    const w = world();
    const main = await start(w, MAIN);
    const tree = await start(w, TREE);
    let fail: () => void = () => undefined;
    w.agents = () => new Promise<void>((_resolve, reject) => (fail = () => reject(new Error("boom"))));
    const pending = main.send("justice-s4-on");
    await flush();
    await flush();
    w.agents = undefined;
    await move(w, TREE);
    await tree.request();
    fail();
    await pending;
    expect(events(await tree.status())).toEqual([
      "OTHER_1 MOVED AWAY to=HERE",
      expect.stringContaining("HERE CONTEXT ADDED"),
      expect.stringMatching(/^OTHER_1 S4 ON_FAILED reason=[A-Z_]+$/u),
    ]);
  });

  it("records a Native Worktree creation observed by the existing tool hook", async () => {
    const w = world();
    const h = await start(w);
    await h.status();
    await h.toolAfter({ tool: "opencode_worktree_create", sessionID: w.root, status: "completed", input: { path: TREE } });
    expect(events(await h.status())).toEqual(["HERE WORKTREE_CREATE COMPLETED"]);
  });

  it("shows that Session State Context is disabled", async () => {
    const h = await start(world(), MAIN, { sessionState: { enabled: false } });
    expect(instanceLines(await h.status())[0]).toContain("context=DISABLED");
  });

  it("reports the number of records dropped by the per-session limit", async () => {
    const h = await start(world());
    for (let i = 0; i < 22; i += 1) {
      await h.send("justice-s4-routing-on");
      await h.send("justice-s4-routing-off");
    }
    const status = await h.status();
    expect(events(status)).toHaveLength(40);
    expect(traceLines(status)[0]).toContain("events=40 dropped=4");
  });

  it.each([
    ["an invalid option", { options: { diagnostics: { enabled: "true" } } }, "CONFIG_INVALID"],
    ["a location without project", { projectID: undefined, options: on }, "CONTEXT_UNAVAILABLE"],
    ["a workspace location", { workspaceID: "wrk_1", options: on }, "CONTEXT_UNAVAILABLE"],
  ] as const)("reports %s as unavailable", async (_name, setup, reason) => {
    const h = await instance(world(), setup);
    const status = await h.status();
    expect(traceLines(status)).toEqual([`trace: UNAVAILABLE (${reason})`]);
  });

  it("puts no ID, path, project or configuration value in the trace", async () => {
    const w = world();
    const main = await start(w, MAIN);
    const tree = await start(w, TREE);
    await main.send("justice-on");
    await main.send("justice-s4-on");
    await main.request();
    await move(w, TREE);
    await tree.send("justice-s4-routing-on");
    const text = traceLines(await tree.status()).join("\n");
    expect(events(text).length).toBeGreaterThan(3);
    for (const hidden of [w.root, MAIN, TREE, "nonexistent", "SECRET", "fixture", s4.category, "worker", "wrk_"])
      expect(text).not.toContain(hidden);
  });
});
