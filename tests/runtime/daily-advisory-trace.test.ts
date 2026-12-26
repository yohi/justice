import { describe, expect, it } from "vitest";
import {
  ADVISORY_SUPERSEDED_TEXT,
  ADVISORY_UNAVAILABLE_TEXT,
  registerAdvisoryService,
  type AdvisoryCommandDeps,
  type AdvisoryServiceContext,
} from "../../src/runtime/daily-advisory-commands";
import type { AdvisoryGitPort, GitSnapshot } from "../../src/runtime/daily-advisory-report";
import { createAdvisorySessions } from "../../src/runtime/daily-advisory-session";
import { createObservationIdentity } from "../../src/runtime/observation-identity";
import {
  createDiagnosticRecorder,
  type DiagnosticRecorder,
  type DiagnosticTracePort,
} from "../../src/runtime/diagnostic-journal";

const DIR = "/repo";
const CLOCK = Date.parse("2026-01-02T03:04:05Z");
const OK: GitSnapshot = { state: "OK", head: "h1", files: new Map(), unsafeDropped: 0 };

type Stream = Readonly<{ push(e: unknown): void; end(): void; iterable: AsyncIterable<unknown> }>;
function stream(): Stream {
  const items: unknown[] = [];
  let closed = false;
  let wake: () => void = () => undefined;
  async function* iterate(): AsyncGenerator<unknown> {
    for (;;) {
      while (items.length > 0) yield items.shift();
      if (closed) return;
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
  }
  return {
    push: (e) => {
      items.push(e);
      wake();
    },
    end: () => {
      closed = true;
      wake();
    },
    iterable: iterate(),
  };
}
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A recorder that only logs what it is told. */
function spy(over: Partial<DiagnosticRecorder> = {}) {
  const records: unknown[][] = [];
  const moves: unknown[] = [];
  const modes: string[] = [];
  const recorder: DiagnosticRecorder = {
    beginSessionRead: () => ({ done: () => {}, failed: () => {} }),
    record: (id, event) => {
      records.push([id, event]);
    },
    moved: (event) => {
      moves.push(event);
    },
    setMoves: (mode) => {
      modes.push(mode);
    },
    setContextRegistration: () => {},
    lines: () => ["trace: line one", "trace: line two"],
    end: () => {},
    ...over,
  };
  const port: DiagnosticTracePort = { state: "ENABLED", recorder };
  return { port, records, moves, modes, events: (): unknown[] => records.map(([, event]) => event) };
}

async function setup(
  opts: {
    diagnostics?: DiagnosticTracePort;
    git?: () => Promise<GitSnapshot>;
    sessionExists?: (id: string) => Promise<boolean>;
    events?: boolean;
    turnOnThrows?: boolean;
  } = {},
) {
  const moved = stream();
  const hooks = new Map<string, (i: unknown) => void | Promise<void>>();
  let subscriptions = 0;
  let execute: (input: unknown) => Promise<{ outcome: string; text: string }> = async () => ({
    outcome: "NONE",
    text: "",
  });
  const identity = createObservationIdentity({ hmacKey: Buffer.alloc(32, 7), now: () => CLOCK });
  const sessions = createAdvisorySessions({ directory: DIR, identity, now: () => CLOCK });
  if (opts.turnOnThrows === true) {
    sessions.turnOn = () => {
      throw new Error("boom /home/secret");
    };
  }
  const git: AdvisoryGitPort = {
    snapshot: opts.git ?? (async () => OK),
    readPlanFile: async () => null,
    worktreeRoot: async () => DIR,
  };
  const context: AdvisoryServiceContext = {
    ...(opts.events === false
      ? {}
      : {
          event: {
            subscribe: ({ types }) => {
              subscriptions += 1;
              return types[0] === "session.moved" ? moved.iterable : stream().iterable;
            },
          },
        }),
    rpc: {
      register: async (_d, handlers) => {
        execute = handlers.execute;
        return { dispose: () => undefined };
      },
    },
    tool: {
      hook: async (name, cb) => {
        hooks.set(name, cb);
        return { dispose: () => undefined };
      },
    },
  };
  const deps: AdvisoryCommandDeps = {
    sessions,
    git,
    identity,
    directory: DIR,
    sessionExists: opts.sessionExists ?? (async () => true),
    version: "9.9.9",
    reviewSummary: async () => "REVIEW",
    strictState: "OFF",
    ...(opts.diagnostics === undefined ? {} : { diagnostics: opts.diagnostics }),
  };
  const registration = await registerAdvisoryService(context, deps);
  const send = (command: string, sessionID = "ses_a", directory = DIR) => execute({ command, sessionID, directory });
  const run = async (command: string, sessionID = "ses_a"): Promise<string> => (await send(command, sessionID)).text;
  return { send, run, hooks, moved, registration, subscriptions: (): number => subscriptions };
}

const real = (): DiagnosticRecorder =>
  createDiagnosticRecorder({ instance: "0123456789abcdef", directory: DIR, projectID: "p", host: {} });
const confirm = (recorder: DiagnosticRecorder, id = "ses_a"): void =>
  recorder.beginSessionRead(id).done({ id, projectID: "p", location: { directory: DIR } });
const movedEvent = (directory: string) => ({
  id: "evt_1",
  type: "session.moved",
  created: CLOCK + 1,
  durable: { aggregateID: "ses_a", seq: 1, version: 1 },
  data: { sessionID: "ses_a", projectID: "p", location: { directory } },
});

describe("Daily diagnostic events", () => {
  it("leaves STATUS and Report unchanged without diagnostics, apart from the trace lines at the end", async () => {
    const plain = await setup();
    const traced = await setup({ diagnostics: spy().port });
    for (const t of [plain, traced]) await t.run("justice-on");
    const stable = (text: string): string => text.replace(/instance=[0-9a-f]+/g, "instance=X");
    const before = stable(await plain.run("justice-status"));
    const after = stable(await traced.run("justice-status"));
    expect(after).toBe(`${before}\ntrace: line one\ntrace: line two`);
    expect(before).not.toContain("trace");
    expect(stable(await traced.run("justice-report"))).toBe(stable(await plain.run("justice-report")));
  });

  it("records ON with its epoch and baseline", async () => {
    const d = spy();
    const t = await setup({ diagnostics: d.port });
    await t.run("justice-on");
    await t.run("justice-on");
    expect(d.records).toEqual([
      ["ses_a", { kind: "DAILY", code: "ON", epoch: 1, baseline: "OK" }],
      ["ses_a", { kind: "DAILY", code: "ON", epoch: 2, baseline: "OK" }],
    ]);
  });

  it("records the existing reason of an unavailable baseline", async () => {
    const d = spy();
    const t = await setup({
      diagnostics: d.port,
      git: async () => ({ state: "UNAVAILABLE", reason: "UNBORN_HEAD" }),
    });
    await t.run("justice-on");
    expect(d.events()).toEqual([{ kind: "DAILY", code: "ON", epoch: 1, baseline: "UNBORN_HEAD" }]);
  });

  it("records OFF, and nothing for an ON superseded by it", async () => {
    const d = spy();
    let release: (value: GitSnapshot) => void = () => undefined;
    const t = await setup({
      diagnostics: d.port,
      git: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    });
    const on = t.run("justice-on");
    await flush();
    await t.run("justice-off");
    release(OK);
    expect(await on).toBe(ADVISORY_SUPERSEDED_TEXT);
    expect(d.events()).toEqual([{ kind: "DAILY", code: "OFF_EXPLICIT" }]);
  });

  it("records an internal failure of the current ON without changing the response", async () => {
    const d = spy();
    const t = await setup({ diagnostics: d.port, turnOnThrows: true });
    expect(await t.send("justice-on")).toEqual({ outcome: "UNAVAILABLE", text: ADVISORY_UNAVAILABLE_TEXT });
    expect(d.events()).toEqual([{ kind: "DAILY", code: "ON_FAILED", reason: "INTERNAL_ERROR" }]);
  });

  it("records nothing for a rejected request or a failed session lookup", async () => {
    const d = spy();
    const unknown = await setup({ diagnostics: d.port, sessionExists: async () => false });
    await unknown.run("justice-on");
    await unknown.send("justice-off", "ses_a", "/elsewhere");
    const failing = await setup({
      diagnostics: d.port,
      sessionExists: async () => {
        throw new Error("boom");
      },
    });
    expect((await failing.send("justice-on")).outcome).toBe("UNAVAILABLE");
    expect(d.records).toEqual([]);
  });

  it("answers an unconfirmed session as before and only counts it", async () => {
    const recorder = real();
    const t = await setup({ diagnostics: { state: "ENABLED", recorder } });
    const on = await t.send("justice-on");
    expect(on.outcome).toBe("OK");
    const status = await t.run("justice-status");
    expect(status).toContain("instanceUnattributed=EVENT:1");
    expect(status).toContain("trace.events: UNAVAILABLE (SESSION_NOT_ATTRIBUTED)");
    expect(status).not.toContain(" DAILY ON ");
  });
});

describe("move and Worktree observation", () => {
  it("records a move without an active epoch", async () => {
    const recorder = real();
    confirm(recorder);
    const t = await setup({ diagnostics: { state: "ENABLED", recorder } });
    t.moved.push(movedEvent("/repo-wt"));
    await flush();
    const status = await t.run("justice-status");
    expect(status).toContain("MOVED AWAY to=OTHER_1");
    expect(status).toContain("moves=ACTIVE");
    expect(status).not.toContain("movement=");
    t.moved.end();
    await flush();
    expect(await t.run("justice-status")).toContain("moves=ENDED");
  });

  it("shows moves=UNAVAILABLE without an event domain", async () => {
    const recorder = real();
    confirm(recorder);
    const t = await setup({ diagnostics: { state: "ENABLED", recorder }, events: false });
    expect(await t.run("justice-status")).toContain("moves=UNAVAILABLE");
  });

  it("subscribes no more often than without diagnostics and registers the same hooks", async () => {
    const plain = await setup();
    const traced = await setup({ diagnostics: spy().port });
    expect(traced.subscriptions()).toBe(plain.subscriptions());
    expect([...traced.hooks.keys()]).toEqual([...plain.hooks.keys()]);
  });

  it.each([
    ["completed", "COMPLETED"],
    ["error", "FAILED"],
    [undefined, "UNKNOWN"],
  ])("records a Worktree creation with status %s", async (status, code) => {
    const d = spy();
    const t = await setup({ diagnostics: d.port });
    await t.hooks.get("execute.after")?.({
      tool: "opencode_worktree_create",
      sessionID: "ses_a",
      id: "call",
      status,
      output: { directory: "/home/secret" },
    });
    expect(d.records).toEqual([["ses_a", { kind: "WORKTREE_CREATE", code }]]);
    expect(JSON.stringify(d.records)).not.toContain("secret");
  });

  it("ignores other hooks and tool names", async () => {
    const d = spy();
    const t = await setup({ diagnostics: d.port });
    const event = { sessionID: "ses_a", id: "call", status: "completed" };
    await t.hooks.get("execute.before")?.({ ...event, tool: "opencode_worktree_create" });
    await t.hooks.get("execute.after")?.({ ...event, tool: "shell" });
    await t.hooks.get("execute.after")?.({ ...event, tool: "my_opencode_worktree_create" });
    await t.hooks.get("execute.after")?.(null);
    expect(d.records).toEqual([]);
  });
});

describe("STATUS trace", () => {
  it("keeps the old text and adds one UNKNOWN line when the trace cannot be read", async () => {
    const plain = await setup();
    const broken = await setup({
      diagnostics: spy({
        lines: () => {
          throw new Error("boom");
        },
      }).port,
    });
    const stable = (text: string): string => text.replace(/instance=[0-9a-f]+/g, "instance=X");
    expect(stable(await broken.run("justice-status"))).toBe(
      `${stable(await plain.run("justice-status"))}\ntrace: UNKNOWN`,
    );
  });

  it.each(["CONFIG_INVALID", "CONTEXT_UNAVAILABLE"] as const)("shows one line for %s", async (reason) => {
    const t = await setup({ diagnostics: { state: "UNAVAILABLE", reason } });
    const lines = (await t.run("justice-status")).split("\n").filter((line) => line.startsWith("trace"));
    expect(lines).toEqual([`trace: UNAVAILABLE (${reason})`]);
    expect(await t.run("justice-on")).toContain("ON for this session");
  });

  it("keeps commands and moves working when the recorder throws", async () => {
    const boom = (): never => {
      throw new Error("boom");
    };
    const t = await setup({ diagnostics: spy({ record: boom, moved: boom, setMoves: boom }).port });
    const plain = await setup();
    expect((await t.send("justice-on")).outcome).toBe("OK");
    await plain.run("justice-on");
    t.moved.push(movedEvent("/repo-wt"));
    plain.moved.push(movedEvent("/repo-wt"));
    await flush();
    await t.hooks.get("execute.after")?.({ tool: "opencode_worktree_create", sessionID: "ses_a", id: "c" });
    const movement = (text: string): string | undefined =>
      text.split("\n").find((line) => line.startsWith("movement="));
    const expected = movement(await plain.run("justice-status"));
    expect(expected).toContain(" moveEvents=1 ");
    expect(expected).toContain(" lastKnownLocation=ELSEWHERE ");
    expect(movement(await t.run("justice-status"))).toBe(expected);
    expect((await t.send("justice-off")).outcome).toBe("OK");
  });
});
