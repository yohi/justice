import { afterEach, describe, expect, it, vi } from "vitest";
import { findFollowLedger, FOLLOW_LEDGER_SYMBOL, FOLLOW_LIMITS } from "../../src/runtime/follow-ledger";
import { SESSION_STATE_MARKER } from "../../src/core/session-state/format";
import { flush, instance, MAIN, move, TREE, world, type InstanceSetup, type World } from "./diagnostic-trace-host";

vi.mock("../../src/runtime/daily-advisory-report", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/runtime/daily-advisory-report")>()),
  createAdvisoryGitPort: (root: string) => ({
    snapshot: async () => ({ state: "OK", head: `head-of-${root}`, files: new Map(), unsafeDropped: 0 }),
    readPlanFile: async () => null,
    worktreeRoot: async () => root,
  }),
}));

const TREE2 = "/nonexistent-justice/tree2";
const ON = { followSessionMove: { enabled: true } };
const at = (w: World, directory: string, setup: InstanceSetup = {}) =>
  instance(w, { directory, canonical: MAIN, ...setup, options: { ...ON, ...setup.options } });
type Instance = Awaited<ReturnType<typeof instance>>;

const ALL = ["justice-on", "justice-s4-on", "justice-s4-routing-on"];
async function prepare(commands: readonly string[] = ALL, w: World = world()) {
  const main = await at(w, MAIN);
  for (const command of commands) await main.send(command);
  return { w, main };
}
/** Moves the session to a new instance and returns it. */
async function follow(w: World, directory = TREE, setup: InstanceSetup = {}) {
  await move(w, directory);
  return at(w, directory, setup);
}

const block = (system: readonly string[]): string => system.find((t) => t.startsWith(SESSION_STATE_MARKER)) ?? "";
const line = (system: readonly string[], feature: string): string =>
  block(system).split("\n").find((l) => l.startsWith(`- ${feature}: `))?.slice(feature.length + 4) ?? "";
const states = (system: readonly string[]) => ({
  daily: line(system, "Daily Advisory").split(" (")[0],
  s4: line(system, "S4 Advisory").split(" (")[0],
  routing: line(system, "S4 Subagent Routing").split(" (")[0],
});
const guidance = (system: readonly string[]) => system.filter((t) => !t.startsWith(SESSION_STATE_MARKER));
const OFF = { daily: "OFF", s4: "OFF", routing: "OFF" };
const READY = { daily: "READY", s4: "ON", routing: "ON" };

afterEach(() => void vi.useRealTimers());

// Must stay first: the ledger property cannot be removed once an enabled instance created it.
describe("option absent", () => {
  it("adds no hook, output or shared property", async () => {
    const w = world();
    const plain = await instance(w);
    const disabled = await instance(w, { canonical: MAIN, options: { followSessionMove: { enabled: false } } });
    expect(disabled.contextHooks).toHaveLength(plain.contextHooks.length);
    expect(disabled.tools).toEqual(plain.tools);
    expect([...disabled.rpcs.keys()]).toEqual([...plain.rpcs.keys()]);
    for (const command of [...ALL, "justice-off", "justice-s4-off", "justice-s4-routing-off"]) {
      await plain.send(command);
      await disabled.send(command);
    }
    expect((await disabled.status()).replace(/[0-9a-f]{16}|\d{4}-[0-9T:-]+Z/gu, "x"))
      .toBe((await plain.status()).replace(/[0-9a-f]{16}|\d{4}-[0-9T:-]+Z/gu, "x"));
    expect(await disabled.status()).not.toContain("followSessionMove");
    expect(await disabled.system()).toEqual(await plain.system());
    expect(Object.getOwnPropertySymbols(globalThis)).not.toContain(FOLLOW_LEDGER_SYMBOL);
  });
});

describe("continuity", () => {
  it.each([
    ["with move events", false, {}],
    ["without any move event", true, {}],
    ["with diagnostics on", false, { diagnostics: { enabled: true } }],
  ])("is ready before the first request at the destination, %s", async (_name, silent, options) => {
    const w = world();
    w.silentMoves = silent;
    const { main } = await prepare(ALL, w);
    expect(states(await main.system())).toEqual(READY);
    await move(w, TREE);
    const tree = await at(w, TREE, { options });
    const system = await tree.system();
    expect(states(system)).toEqual(READY);
    expect(guidance(system).join("\n")).toContain("S4 Subagent Routing: ON");
    const status = await tree.status();
    expect(status).toMatch(/continuity=ACTIVE .*lastEpoch=1 /u);
    expect(status).toContain("followSessionMove=ENABLED");
    if ("diagnostics" in options) expect(status).toContain("FOLLOW ARRIVED daily=REACTIVATE s4=REACTIVATE routing=REACTIVATE");
  });

  it("leaves Routing OFF after what /justice-run does", async () => {
    const { w } = await prepare(["justice-on", "justice-s4-on"]);
    const tree = await follow(w);
    expect(states(await tree.system())).toEqual({ ...READY, routing: "OFF" });
  });

  it.each([
    ["justice-off", "daily"],
    ["justice-s4-off", "s4"],
    ["justice-s4-routing-off", "routing"],
  ])("does not follow a feature after %s", async (command, feature) => {
    const { w, main } = await prepare();
    await main.send(command);
    const tree = await follow(w);
    expect(states(await tree.system())).toEqual({ ...READY, [feature]: "OFF" });
  });

  it("changes nothing without a move", async () => {
    const { w, main } = await prepare();
    const tree = await at(w, TREE);
    expect(states(await main.system())).toEqual(READY);
    expect(await tree.status()).toContain("continuity=NO_EPOCH_IN_THIS_INSTANCE");
  });

  it("leaves a feature the owner handled at the destination alone", async () => {
    const { w } = await prepare();
    const tree = await follow(w, TREE, { options: { diagnostics: { enabled: true } } });
    await tree.send("justice-s4-on");
    expect(states(await tree.system())).toEqual(READY);
    expect(await tree.status()).toContain("FOLLOW ARRIVED daily=REACTIVATE s4=LOCAL_STATE routing=REACTIVATE");
  });

  it("follows A to B to C, keeps state on return, and rebuilds a disposed origin", async () => {
    const { w, main } = await prepare();
    const tree = await follow(w);
    expect(states(await tree.system())).toEqual(READY);
    const tree2 = await follow(w, TREE2);
    expect(states(await tree2.system())).toEqual(READY);
    await move(w, MAIN);
    expect(states(await main.system())).toEqual(READY);
    expect(await main.status()).toContain("lastEpoch=1 ");
    await move(w, TREE);
    await tree.system();
    await main.cleanup();
    const again = await follow(w, MAIN);
    expect(states(await again.system())).toEqual(READY);
    expect(await again.status()).toMatch(/continuity=ACTIVE .*lastEpoch=1 /u);
  });

  it("does not re-activate after a rebuild at the same location", async () => {
    const { w } = await prepare();
    const tree = await follow(w);
    await tree.system();
    await tree.cleanup();
    const again = await at(w, TREE);
    expect(states(await again.system())).toEqual(OFF);
  });

  it("gives two concurrent requests the same guidance and block", async () => {
    const { w } = await prepare();
    const tree = await follow(w);
    const [first, second] = await Promise.all([tree.system(), tree.system()]);
    expect(first).toEqual(second);
    expect(states(first!)).toEqual(READY);
  });
});

describe("an OFF given elsewhere", () => {
  async function offInTree(command: string, setup: InstanceSetup = {}) {
    const { w, main } = await prepare();
    const tree = await follow(w, TREE, setup);
    await tree.system();
    await tree.send(command);
    await move(w, MAIN);
    return { w, main, tree };
  }

  it.each([
    ["justice-off", "daily", "Daily Advisory"],
    ["justice-s4-off", "s4", "S4 Advisory"],
    ["justice-s4-routing-off", "routing", "S4 Subagent Routing"],
  ])("turns the older ON off before the first request after %s", async (command, feature, label) => {
    const { main } = await offInTree(command);
    const system = await main.system();
    expect(states(system)).toEqual({ ...READY, [feature]: "OFF" });
    expect(line(system, label)).toContain("OFF_BY_OWNER_ELSEWHERE");
    if (feature === "s4") {
      expect(guidance(system)).toEqual([]);
      expect(await main.subagent()).not.toHaveProperty("model");
    }
  });

  it.each([
    ["justice-s4-off", "justice-s4-status", "record=OFF_BY_OWNER_ELSEWHERE"],
    ["justice-off", "justice-status", "continuity=OFF_BY_OWNER_ELSEWHERE"],
    ["justice-s4-routing-off", "justice-s4-routing-status", "record=OFF_BY_OWNER_ELSEWHERE"],
  ])("is shown by STATUS as the first action after %s", async (command, status, expected) => {
    const { main } = await offInTree(command);
    expect(await main.send(status)).toContain(expected);
  });

  it("is honoured when given in an instance without the option", async () => {
    const { w, main } = await prepare();
    await move(w, TREE);
    const tree = await instance(w, { directory: TREE, canonical: MAIN });
    await tree.send("justice-s4-off");
    await move(w, MAIN);
    expect(states(await main.system())).toEqual({ ...READY, s4: "OFF" });
    const tree2 = await follow(w, TREE2);
    expect(states(await tree2.system())).toEqual({ ...READY, s4: "OFF" });
  });

  it("is lost with its ledger entry: the older ON stays and nothing is turned on (accepted limitation)", async () => {
    const { w, main } = await offInTree("justice-s4-off");
    const ledger = findFollowLedger()!;
    for (let i = 0; i < FOLLOW_LIMITS.sessions; i++)
      ledger.off(`filler-${i}`, { projectID: "f", worktree: "/f", repository: "/f" }, "daily");
    expect(states(await main.system())).toEqual(READY);
    const tree2 = await follow(w, TREE2);
    expect(states(await tree2.system())).toEqual(OFF);
  });
});

describe("isolation", () => {
  it("turns nothing on in the destination for an ON sent to the location the session left", async () => {
    const w = world();
    const main = await at(w, MAIN);
    await move(w, TREE);
    expect(await main.send("justice-on")).toContain("ON for this session");
    const tree = await at(w, TREE);
    expect(states(await tree.system())).toEqual(OFF);
  });

  it.each([
    ["a child session", (w: World) => w.sessions.set(w.root, { id: w.root, projectID: "project", parentID: "ses_parent", location: { directory: TREE } }), {}],
    ["a workspace session", (w: World) => w.sessions.set(w.root, { id: w.root, projectID: "project", location: { directory: TREE, workspaceID: "wrk" } }), {}],
    ["another project", (w: World) => w.sessions.set(w.root, { id: w.root, projectID: "other", location: { directory: TREE } }), { projectID: "other" }],
    ["another clone", () => undefined, { canonical: TREE }],
    ["a destination without the option", () => undefined, { options: { followSessionMove: { enabled: false } } }],
  ] as const)("turns nothing on for %s", async (_name, change, setup) => {
    const { w } = await prepare();
    await move(w, TREE);
    change(w);
    const tree = await at(w, TREE, setup as InstanceSetup);
    const system = await tree.system();
    expect(guidance(system)).toEqual([]);
    expect(Object.values(states(system)).filter((s) => s === "ON" || s === "READY")).toEqual([]);
    expect(await tree.status()).not.toContain("continuity=ACTIVE");
  });

  it("applies the destination's recommendation to a subagent call, and none with S4 OFF", async () => {
    const { w, main } = await prepare();
    const tree = await follow(w);
    await tree.system();
    expect((await tree.subagent()).model).toBe("fixture/model");
    await main.send("justice-s4-off");
    const tree2 = await follow(w, TREE2);
    await tree2.system();
    expect(await tree2.subagent()).toEqual({ agent: "worker", description: "[justice:default] review it" });
  });

  it("keeps raw ids and directories out of STATUS, the trace and the ledger", async () => {
    const w = world("distinct-project-id");
    const main = await at(w, MAIN, { projectID: "distinct-project-id", options: { diagnostics: { enabled: true } } });
    await main.send("justice-on");
    await move(w, TREE, "distinct-project-id");
    const tree = await at(w, TREE, { projectID: "distinct-project-id", options: { diagnostics: { enabled: true } } });
    await tree.system();
    const text = await tree.status();
    expect(text).toContain("FOLLOW ARRIVED");
    for (const secret of [w.root, "distinct-project-id", MAIN, TREE, "nonexistent-justice"])
      expect(text).not.toContain(secret);
  });
});

describe("limit", () => {
  it.each([
    ["successfully", (g: { resolve(): void }) => g.resolve()],
    ["with a failure", (g: { reject(e: unknown): void }) => g.reject(new Error("x"))],
  ])("continues without S4 after 5 s, and a load ending %s later changes nothing", async (_name, end) => {
    const { w } = await prepare();
    let resolve!: () => void;
    let reject!: (e: unknown) => void;
    const gate = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const tree = await follow(w, TREE, { options: { diagnostics: { enabled: true } } });
    w.agents = () => gate;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] });
    const first = tree.system();
    await flush();
    await vi.advanceTimersByTimeAsync(5_000);
    const system = await first;
    expect(guidance(system)).toEqual([]);
    expect(states(system)).toEqual({ ...READY, s4: "OFF" });
    expect(line(system, "S4 Advisory")).toContain("ON_FAILED_IN_THIS_INSTANCE");
    const before = await tree.send("justice-s4-status");
    end({ resolve, reject });
    await flush();
    expect(await tree.system()).toEqual(system);
    expect(await tree.send("justice-s4-status")).toBe(before);
    const trace = await tree.status();
    expect(trace).toContain("FOLLOW WAIT_LIMIT");
    expect(trace).not.toContain(" S4 ON\n");
  });
});
