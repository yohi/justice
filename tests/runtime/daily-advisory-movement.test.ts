import { describe, expect, it, vi } from "vitest";
import {
  MOVEMENT_LINE_PATTERN,
  registerAdvisoryService,
  type AdvisoryServiceContext,
} from "../../src/runtime/daily-advisory-commands";
import type { AdvisoryGitPort, GitSnapshot } from "../../src/runtime/daily-advisory-report";
import { createAdvisorySessions } from "../../src/runtime/daily-advisory-session";

const MAIN = "/private/main";
const WT = "/private/wt";
const NOW = 1_000_000;

type Stream = Readonly<{
  push(event: unknown): void;
  end(): void;
  iterable: AsyncIterable<unknown>;
}>;

function stream(): Stream {
  const items: unknown[] = [];
  let closed = false;
  let wake: () => void = () => undefined;
  async function* iterate(): AsyncGenerator<unknown> {
    for (;;) {
      while (items.length > 0) yield items.shift();
      if (closed) return;
      await new Promise<void>((resolve) => { wake = resolve; });
    }
  }
  return {
    push: (event) => { items.push(event); wake(); },
    end: () => { closed = true; wake(); },
    iterable: iterate(),
  };
}

const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

async function setup(options: Readonly<{ subscribeMoved?: () => unknown }> = {}) {
  const moved = stream();
  const inbox = stream();
  const sessions = createAdvisorySessions({ directory: MAIN, now: () => NOW });
  let execute: (input: unknown) => Promise<{ outcome: string; text: string }> = async () => ({ outcome: "NONE", text: "" });
  const clean: GitSnapshot = { state: "OK", head: "h1", files: new Map(), unsafeDropped: 0 };
  const git: AdvisoryGitPort = {
    snapshot: async () => clean,
    readPlanFile: async () => null,
    worktreeRoot: async () => MAIN,
  };
  const context: AdvisoryServiceContext = {
    event: {
      subscribe: ({ types }) =>
        types[0] === "session.moved"
          ? options.subscribeMoved === undefined ? moved.iterable : options.subscribeMoved()
          : inbox.iterable,
    },
    rpc: {
      register: async (_definition, handlers) => {
        execute = handlers.execute;
        return { dispose: () => undefined };
      },
    },
    tool: { hook: async () => ({ dispose: () => undefined }) },
  };
  const registration = await registerAdvisoryService(context, {
    sessions,
    git,
    directory: MAIN,
    sessionExists: async () => true,
    version: "6.13.0",
    reviewSummary: async () => "",
    strictState: "OFF",
  });
  const run = async (command: string, sessionID = "ses_a"): Promise<string> =>
    (await execute({ command, sessionID, directory: MAIN })).text;
  let seq = 0;
  const move = async (
    directory: string,
    over: Readonly<{ sessionID?: string; id?: string; seq?: number; created?: number }> = {},
  ): Promise<void> => {
    seq += 1;
    moved.push({
      id: over.id ?? `evt_${seq}`,
      created: over.created ?? NOW + seq,
      type: "session.moved",
      durable: { aggregateID: over.sessionID ?? "ses_a", seq: over.seq ?? seq, version: 1 },
      data: { sessionID: over.sessionID ?? "ses_a", location: { directory }, projectID: "p" },
    });
    await flush();
  };
  return { sessions, moved, run, move, dispose: registration.dispose };
}

const movementLine = (text: string): string | undefined =>
  text.split("\n").find((l) => l.startsWith("movement="));

describe("Daily Advisory movement observation", () => {
  it("says NOT_OBSERVED without claiming complete observation", async () => {
    const t = await setup();
    await t.run("justice-on");
    const text = await t.run("justice-status");
    expect(movementLine(text)).toBe(
      "movement=NOT_OBSERVED moveEvents=0 toOtherLocation=0 lastKnownLocation=HERE eventStream=ACTIVE observationGap=NOT_ESTABLISHED missedOperations=NOT_DETERMINED",
    );
    expect(text).toContain("movement.note=No move event observed is not proof of complete observation");
  });

  it("adds no movement line without an active epoch", async () => {
    const t = await setup();
    await t.move(WT);
    expect(movementLine(await t.run("justice-status"))).toBeUndefined();
    await t.run("justice-on");
    await t.run("justice-off");
    expect(movementLine(await t.run("justice-status"))).toBeUndefined();
  });

  it("records a departure and keeps it after the return, without touching epoch or baseline", async () => {
    const t = await setup();
    await t.run("justice-on");
    const before = t.sessions.snapshot("ses_a");
    await t.move(WT);
    expect(movementLine(await t.run("justice-status"))).toContain("lastKnownLocation=ELSEWHERE");
    await t.move(MAIN);
    const status = await t.run("justice-status");
    expect(movementLine(status)).toBe(
      "movement=OBSERVED moveEvents=2 toOtherLocation=1 lastKnownLocation=HERE eventStream=ACTIVE observationGap=POSSIBLE missedOperations=NOT_DETERMINED",
    );
    expect(status).toContain("continuity=ACTIVE");
    expect(status).toContain("Daily Advisory: READY");
    const after = t.sessions.snapshot("ses_a");
    expect(after?.epoch).toBe(before?.epoch);
    expect(after?.baseline).toEqual(before?.baseline);
    const report = await t.run("justice-report");
    expect(movementLine(report)).toBe(movementLine(status));
    expect(report).toContain("movement.note=A session.moved event was observed during this epoch");
  });

  it("counts several moves in one epoch and resets on a new epoch", async () => {
    const t = await setup();
    await t.run("justice-on");
    for (const d of [WT, MAIN, WT, "/private/other", MAIN]) await t.move(d);
    expect(movementLine(await t.run("justice-status"))).toContain("moveEvents=5 toOtherLocation=3 ");
    await t.run("justice-on");
    expect(movementLine(await t.run("justice-status"))).toContain("movement=NOT_OBSERVED moveEvents=0 ");
  });

  it("ignores moves of another Session", async () => {
    const t = await setup();
    await t.run("justice-on");
    await t.move(WT, { sessionID: "ses_b" });
    expect(movementLine(await t.run("justice-status"))).toContain("movement=NOT_OBSERVED");
  });

  it("counts a duplicate event once", async () => {
    const t = await setup();
    await t.run("justice-on");
    await t.move(WT, { id: "evt_same" });
    await t.move(WT, { id: "evt_same" });
    expect(movementLine(await t.run("justice-status"))).toContain("moveEvents=1 ");
  });

  it("counts a late event without overwriting the newer location", async () => {
    const t = await setup();
    await t.run("justice-on");
    await t.move(MAIN, { seq: 10 });
    await t.move(WT, { seq: 9 });
    expect(movementLine(await t.run("justice-status"))).toContain(
      "moveEvents=2 toOtherLocation=1 lastKnownLocation=HERE",
    );
  });

  it("ignores an event created before the current epoch", async () => {
    const t = await setup();
    await t.run("justice-on");
    await t.move(WT, { created: NOW - 1 });
    expect(movementLine(await t.run("justice-status"))).toContain("movement=NOT_OBSERVED");
  });

  it("stops counting at the limit and says so", async () => {
    const t = await setup();
    await t.run("justice-on");
    for (let i = 0; i < 70; i++) await t.move(i % 2 === 0 ? WT : MAIN);
    const line = movementLine(await t.run("justice-status"));
    expect(line).toContain("moveEvents=64 ");
    expect(line).toContain("countLimit=REACHED");
    expect(line).toContain("lastKnownLocation=HERE");
  });

  it("ignores malformed events", async () => {
    const t = await setup();
    await t.run("justice-on");
    for (const bad of [null, {}, { type: "session.moved" }, { type: "session.moved", data: { sessionID: "ses_a" } }]) {
      t.moved.push(bad);
    }
    await flush();
    expect(movementLine(await t.run("justice-status"))).toContain("movement=NOT_OBSERVED");
  });

  /** A move back to MAIN that would change both facts if it were accepted. */
  const valid = {
    id: "evt_bad",
    created: NOW + 50,
    type: "session.moved",
    durable: { aggregateID: "ses_a", seq: 99, version: 1 },
    data: { sessionID: "ses_a", location: { directory: MAIN }, projectID: "p" },
  };
  const envelope = (over: Record<string, unknown>): unknown => ({ ...valid, durable: { ...valid.durable, ...over } });

  it.each([
    ["no durable envelope", { ...valid, durable: undefined }],
    ["no seq", envelope({ seq: undefined })],
    ["a string seq", envelope({ seq: "99" })],
    ["a NaN seq", envelope({ seq: Number.NaN })],
    ["a negative seq", envelope({ seq: -1 })],
    ["a fractional seq", envelope({ seq: 99.5 })],
    ["an infinite seq", envelope({ seq: Number.POSITIVE_INFINITY })],
    ["no aggregate", envelope({ aggregateID: undefined })],
    ["another aggregate", envelope({ aggregateID: "ses_b" })],
    ["no version", envelope({ version: undefined })],
    ["another version", envelope({ version: 2 })],
    ["an infinite created", { ...valid, created: Number.POSITIVE_INFINITY }],
    ["a foreign event id", { ...valid, id: "bad" }],
  ])("keeps the known location and counts when an event has %s", async (_name, bad) => {
    const t = await setup();
    await t.run("justice-on");
    await t.move(WT);
    const before = movementLine(await t.run("justice-status"));
    t.moved.push(bad);
    await flush();
    expect(movementLine(await t.run("justice-status"))).toBe(before);
    // A rejected event must not move the ordering watermark either.
    await t.move(MAIN);
    expect(movementLine(await t.run("justice-status"))).toContain(
      "moveEvents=2 toOtherLocation=1 lastKnownLocation=HERE",
    );
  });

  it.each([
    ["ENDED", {}],
    ["UNAVAILABLE", { subscribeMoved: (): unknown => { throw new Error("unsupported"); } }],
    ["UNAVAILABLE", { subscribeMoved: (): unknown => ({}) }],
  ] as const)("says UNKNOWN when the move stream is %s", async (state, options) => {
    const t = await setup(options);
    await t.run("justice-on");
    if (state === "ENDED") {
      t.moved.end();
      await flush();
    }
    expect(movementLine(await t.run("justice-status"))).toBe(
      `movement=UNKNOWN eventStream=${state} observationGap=NOT_ESTABLISHED missedOperations=NOT_DETERMINED`,
    );
  });

  it("keeps an observed move after the stream ends", async () => {
    const t = await setup();
    await t.run("justice-on");
    await t.move(WT);
    t.moved.end();
    await flush();
    expect(movementLine(await t.run("justice-status"))).toContain("movement=OBSERVED moveEvents=1 ");
    expect(movementLine(await t.run("justice-status"))).toContain("eventStream=ENDED");
  });

  it("emits only allow-listed lines without raw ids or paths", async () => {
    const t = await setup();
    await t.run("justice-on");
    await t.move(WT);
    const lines = (await t.run("justice-status")).split("\n").filter((l) => l.startsWith("movement"));
    expect(lines).toHaveLength(2);
    for (const l of lines) {
      expect(l.length).toBeLessThanOrEqual(320);
      expect(l).not.toContain("/private");
      expect(l).not.toContain("ses_a");
    }
    expect(lines[0]).toMatch(MOVEMENT_LINE_PATTERN);
  });

  it("degrades to an allow-listed UNKNOWN line when the movement read throws", async () => {
    const t = await setup();
    await t.run("justice-on");
    vi.spyOn(t.sessions, "movement").mockImplementation(() => { throw new Error("boom"); });
    const line = movementLine(await t.run("justice-status"));
    expect(line).toBe("movement=UNKNOWN observationGap=NOT_ESTABLISHED missedOperations=NOT_DETERMINED");
    expect(line).toMatch(MOVEMENT_LINE_PATTERN);
  });

  it("marks the move stream ENDED on dispose even when the stream ignores the abort", async () => {
    const t = await setup();
    await t.run("justice-on");
    await t.dispose();
    expect(t.sessions.movement("ses_a")?.stream).toBe("ENDED");
  });

  it("keeps UNAVAILABLE on dispose when the move stream was never subscribed", async () => {
    const t = await setup({ subscribeMoved: (): unknown => ({}) });
    await t.run("justice-on");
    await t.dispose();
    expect(t.sessions.movement("ses_a")?.stream).toBe("UNAVAILABLE");
  });

  it("swallows a failure while marking the ended move stream", async () => {
    const t = await setup();
    const spy = vi.spyOn(t.sessions, "setMoveObservation").mockImplementation(() => { throw new Error("boom"); });
    t.moved.end();
    await flush();
    // An escaped rejection from the detached consumer would fail the run.
    expect(spy).toHaveBeenCalledWith("ENDED");
  });
});
