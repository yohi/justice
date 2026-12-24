import { describe, expect, it, vi } from "vitest";
import {
  ADVISORY_COMMAND_NAMES,
  ADVISORY_SUPERSEDED_TEXT,
  ADVISORY_UNAVAILABLE_TEXT,
  registerAdvisoryService,
  type AdvisoryCommandDeps,
  type AdvisoryServiceContext,
} from "../../src/runtime/daily-advisory-commands";
import type { AdvisoryGitPort, GitSnapshot } from "../../src/runtime/daily-advisory-report";
import { createAdvisorySessions } from "../../src/runtime/daily-advisory-session";
import {
  createObservationIdentity,
  OBSERVATION_LINE_PATTERN,
  type ObservationIdentity,
} from "../../src/runtime/observation-identity";
import {
  CONTINUITY_LINE_PATTERN,
  MOVEMENT_LINE_PATTERN,
  MOVEMENT_NOTE_NONE,
} from "../../src/runtime/daily-advisory-commands";
import {
  DELEGATION_LINE_PATTERNS,
  formatDelegationDiagnostics,
  type DelegationDiagnostics,
} from "../../src/runtime/delegation-map-plugin";

const CLOCK = "2026-01-02T03:04:05Z";
function fakeIdentity(
  over: Partial<{ internalKey: (id: string) => string | null; nowIso: () => string }> & {
    base?: ObservationIdentity;
  } = {},
): ObservationIdentity {
  const base =
    over.base ?? createObservationIdentity({ hmacKey: Buffer.alloc(32, 7), now: () => Date.parse(CLOCK) });
  return Object.freeze({
    instanceToken: () => base.instanceToken(),
    displayToken: (d: "location" | "session", v: string) => base.displayToken(d, v),
    internalKey: over.internalKey ?? ((id: string) => base.internalKey(id)),
    nowIso: over.nowIso ?? (() => CLOCK),
  });
}

type RpcExecute = (input: unknown) => Promise<{ outcome: string; text: string }>;
const DIR = "/repo";

function okGit(files: Record<string, string> = {}): GitSnapshot {
  return { state: "OK", head: "h1", files: new Map(Object.entries(files)), unsafeDropped: 0 };
}

type Harness = {
  context: AdvisoryServiceContext;
  deps: AdvisoryCommandDeps;
  rpc: { execute?: RpcExecute };
  outcomes: string[];
  hooks: Map<string, (i: unknown) => void | Promise<void>>;
  shown: Array<{ sessionId: string; text: string }>;
  sessions: ReturnType<typeof createAdvisorySessions>;
  spies: {
    turnOn: ReturnType<typeof vi.spyOn>;
    turnOff: ReturnType<typeof vi.spyOn>;
    observe: ReturnType<typeof vi.spyOn>;
    observeInbox: ReturnType<typeof vi.spyOn>;
    setReviewObservation: ReturnType<typeof vi.spyOn>;
  };
  gitSnapshot: ReturnType<typeof vi.fn<AdvisoryGitPort["snapshot"]>>;
  readPlan: ReturnType<typeof vi.fn<(p: string, s: AbortSignal) => Promise<string | null>>>;
  run: (name: string, sessionID: string, prompt?: unknown) => Promise<void>;
  last: () => string;
  disposals: string[];
};

function setup(
  opts: {
    registerThrows?: boolean;
    sessionExists?: (id: string) => Promise<boolean>;
    hookThrows?: string;
    disposeThrows?: boolean;
    git?: () => Promise<GitSnapshot>;
    readPlan?: (p: string, s: AbortSignal) => Promise<string | null>;
    strictState?: "OFF" | "READY" | "UNAVAILABLE";
    directory?: string;
    /** Git worktree root reported by the git port; `null` = unavailable. Defaults to `DIR`. */
    root?: string | null;
    event?: AdvisoryServiceContext["event"];
    identity?: ObservationIdentity;
    delegationDiagnostics?: AdvisoryCommandDeps["delegationDiagnostics"];
  } = {},
): Harness {
  const rpc: { execute?: RpcExecute } = {};
  const outcomes: string[] = [];
  const hooks = new Map<string, (i: unknown) => void | Promise<void>>();
  const shown: Array<{ sessionId: string; text: string }> = [];
  const disposals: string[] = [];
  const identity = opts.identity ?? fakeIdentity();
  const sessions = createAdvisorySessions({ directory: opts.directory ?? DIR, identity });
  const spies = {
    turnOn: vi.spyOn(sessions, "turnOn"),
    turnOff: vi.spyOn(sessions, "turnOff"),
    observe: vi.spyOn(sessions, "observe"),
    observeInbox: vi.spyOn(sessions, "observeInbox"),
    setReviewObservation: vi.spyOn(sessions, "setReviewObservation"),
  };
  const gitSnapshot = vi.fn<AdvisoryGitPort["snapshot"]>(
    opts.git ?? (async (): Promise<GitSnapshot> => okGit()),
  );
  const readPlan = vi.fn<(p: string, s: AbortSignal) => Promise<string | null>>(
    opts.readPlan ?? (async (): Promise<string | null> => null),
  );
  const location = opts.directory ?? DIR;
  const root = opts.root === undefined ? DIR : opts.root;
  const git: AdvisoryGitPort = {
    snapshot: gitSnapshot,
    readPlanFile: readPlan,
    worktreeRoot: async (): Promise<string | null> => root,
  };
  const context: AdvisoryServiceContext = {
    ...(opts.event === undefined ? {} : { event: opts.event }),
    rpc: {
      register: async (_definition, handlers) => {
        if (opts.registerThrows) throw new Error("register failed");
        rpc.execute = handlers.execute;
        return {
          dispose: vi.fn(() => {
            disposals.push("rpc");
            if (opts.disposeThrows) throw new Error("dispose failed");
          }),
        };
      },
    },
    tool: {
      hook: async (name, cb) => {
        if (opts.hookThrows === name) throw new Error("hook failed");
        hooks.set(name, cb);
        return {
          dispose: vi.fn(() => {
            disposals.push(name);
            if (opts.disposeThrows) throw new Error("dispose failed");
          }),
        };
      },
    },
  };
  const deps: AdvisoryCommandDeps = {
    sessions,
    git,
    directory: location,
    sessionExists: opts.sessionExists ?? (async (): Promise<boolean> => true),
    version: "9.9.9",
    reviewSummary: async (sessionId, view) => `REVIEW SUMMARY ${view} ${sessionId}`,
    strictState: opts.strictState ?? "OFF",
    identity,
    ...(opts.delegationDiagnostics === undefined ? {} : { delegationDiagnostics: opts.delegationDiagnostics }),
  };
  const run = async (name: string, sessionID: string, _prompt: unknown = ""): Promise<void> => {
    const response = await rpc.execute?.({ command: name, sessionID, directory: location });
    if (response === undefined) return;
    outcomes.push(response.outcome);
    shown.push({ sessionId: sessionID, text: response.text });
  };
  const last = (): string => shown[shown.length - 1]?.text ?? "";
  return {
    context,
    deps,
    rpc,
    outcomes,
    hooks,
    shown,
    sessions,
    spies,
    gitSnapshot,
    readPlan,
    run,
    last,
    disposals,
  };
}

function deferred(): { promise: Promise<GitSnapshot>; resolve: (v: GitSnapshot) => void } {
  let resolve: (v: GitSnapshot) => void = () => undefined;
  const promise = new Promise<GitSnapshot>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const toolEvent = (
  sessionID: string,
  id: string,
  command = "bun run test",
): Record<string, unknown> => ({
  tool: "shell",
  sessionID,
  id,
  input: { command, workdir: "w", timeout: 1, background: false },
});

describe("registerAdvisoryService", () => {
  it("registers one RPC service and the two observation hooks, and no command or synthetic output", async () => {
    const t = setup();
    await registerAdvisoryService(t.context, t.deps);
    expect(typeof t.rpc.execute).toBe("function");
    expect([...t.hooks.keys()].sort()).toEqual(["execute.after", "execute.before"]);
    expect((t.context as unknown as Record<string, unknown>)["command"]).toBeUndefined();
    expect((t.context as unknown as Record<string, unknown>)["session"]).toBeUndefined();
  });

  it("fails open when RPC registration rejects", async () => {
    const t = setup({ registerThrows: true });
    const reg = await registerAdvisoryService(t.context, t.deps);
    expect(t.rpc.execute).toBeUndefined();
    expect(t.hooks.size).toBe(0);
    await expect(reg.dispose()).resolves.toBeUndefined();
  });

  it("keeps commands available when one observation hook cannot be registered", async () => {
    const t = setup({ hookThrows: "execute.before" });

    const reg = await registerAdvisoryService(t.context, t.deps);

    expect(typeof t.rpc.execute).toBe("function");
    expect(t.hooks.has("execute.before")).toBe(false);
    expect(t.hooks.has("execute.after")).toBe(true);
    await expect(reg.dispose()).resolves.toBeUndefined();
  });

  it.each([
    ["missing sessionID", { command: "justice-status", directory: DIR }],
    ["empty sessionID", { command: "justice-status", sessionID: "", directory: DIR }],
    ["unknown command", { command: "justice-evil", sessionID: "A", directory: DIR }],
    ["extra property", { command: "justice-status", sessionID: "A", directory: DIR, prompt: "x" }],
    ["non-object", "justice-status"],
    ["path-like sessionID", { command: "justice-status", sessionID: "../A", directory: DIR }],
  ])("rejects an invalid RPC request (%s) without any state change", async (_name, input) => {
    const t = setup();
    await registerAdvisoryService(t.context, t.deps);
    const r = await t.rpc.execute?.(input);
    expect(r?.outcome).toBe("REJECTED");
    expect(t.spies.turnOn).not.toHaveBeenCalled();
    expect(t.gitSnapshot).not.toHaveBeenCalled();
  });

  it("rejects a request for another location and for a session the Host does not know", async () => {
    const t = setup({ sessionExists: async (id) => id === "known" });
    await registerAdvisoryService(t.context, t.deps);
    const otherDir = await t.rpc.execute?.({ command: "justice-on", sessionID: "known", directory: "/other" });
    expect(otherDir?.outcome).toBe("REJECTED");
    const unknown = await t.rpc.execute?.({ command: "justice-on", sessionID: "ghost", directory: DIR });
    expect(unknown?.outcome).toBe("REJECTED");
    expect(t.sessions.isOn("known")).toBe(false);
    expect(t.sessions.isOn("ghost")).toBe(false);
    const ok = await t.rpc.execute?.({ command: "justice-on", sessionID: "known", directory: DIR });
    expect(ok?.outcome).toBe("OK");
    expect(t.sessions.isOn("known")).toBe(true);
  });

  it("returns UNAVAILABLE when the session lookup throws", async () => {
    const t = setup({
      sessionExists: async () => {
        throw new Error("lookup");
      },
    });
    await registerAdvisoryService(t.context, t.deps);
    const r = await t.rpc.execute?.({ command: "justice-status", sessionID: "A", directory: DIR });
    expect(r).toEqual({ outcome: "UNAVAILABLE", text: ADVISORY_UNAVAILABLE_TEXT });
  });

  it("ON then report shows OBSERVED and boundary lines; before ON shows NOT_OBSERVED", async () => {
    const t = setup();
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-report", "A");
    expect(t.last()).toContain("state=NOT_OBSERVED");
    await t.run("justice-on", "A");
    expect(t.last()).toContain("Advisory only; not Strict Assurance");
    expect(t.last()).toContain("before ON are not attributed");
    await t.run("justice-report", "A");
    expect(t.last()).toContain("trustLevel=OBSERVED");
    expect(t.last()).toContain("formalVerdict=UNKNOWN");
    expect(t.last()).toContain("ownerAuthorityStatus=NOT_PROVEN");
  });

  it("repeat /justice-report is identical and mutates nothing", async () => {
    const t = setup();
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    t.spies.turnOn.mockClear();
    const before = JSON.stringify(t.sessions.snapshot("A"));
    await t.run("justice-report", "A");
    const first = t.last();
    await t.run("justice-report", "A");
    expect(t.last()).toBe(first);
    expect(JSON.stringify(t.sessions.snapshot("A"))).toBe(before);
    expect(t.spies.turnOn).not.toHaveBeenCalled();
    expect(t.spies.turnOff).not.toHaveBeenCalled();
    expect(t.gitSnapshot).toHaveBeenCalledTimes(4);
  });

  it("turns ON even when the baseline is UNAVAILABLE", async () => {
    const t = setup({ git: async () => ({ state: "UNAVAILABLE" }) });
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    expect(t.sessions.isOn("A")).toBe(true);
    await t.run("justice-status", "A");
    expect(t.last()).toContain("advisoryState=UNAVAILABLE");
    expect(t.last()).toContain("reason=GIT_UNAVAILABLE");
    await t.run("justice-report", "A");
    expect(t.last()).toContain("changeSet=UNKNOWN");
  });

  it("shows a safe cap and exact count in STATUS and Report without exposing paths", async () => {
    const tooMany: GitSnapshot = {
      state: "UNAVAILABLE",
      reason: "TOO_MANY_CHANGES",
      diagnostics: { pathCount: 2_001, pathCountKind: "EXACT", maxFiles: 2_000 },
    };
    const t = setup({ git: async () => tooMany });
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");

    await t.run("justice-status", "A");
    expect(t.last()).toContain("gitPathCount=2001");
    expect(t.last()).toContain("pathCountKind=EXACT");
    expect(t.last()).toContain("maxFiles=2000");

    await t.run("justice-report", "A");
    expect(t.last()).toContain("TOO_MANY_CHANGES");
    expect(t.last()).toContain("gitPathCount=2001");
    expect(t.last()).toContain("pathCountKind=EXACT");
    expect(t.last()).toContain("maxFiles=2000");
    expect(t.last()).not.toContain("f2000.txt");
    expect(t.last()).not.toContain("/repo/");
  });

  it("ignores malformed baseline diagnostics instead of rendering untrusted values", async () => {
    const t = setup();
    t.sessions.turnOn(
      "A",
      {
        state: "UNAVAILABLE",
        reason: "TOO_MANY_CHANGES",
        diagnostics: { pathCount: "secret-path", pathCountKind: "EXACT", maxFiles: 2_000 },
      } as unknown as GitSnapshot,
    );
    await registerAdvisoryService(t.context, t.deps);

    await t.run("justice-status", "A");

    expect(t.last()).toContain("reason=TOO_MANY_CHANGES");
    expect(t.last()).not.toContain("gitPathCount");
    expect(t.last()).not.toContain("secret-path");
  });

  it.each([
    "NOT_GIT_REPOSITORY",
    "UNBORN_HEAD",
    "STAGED_CHANGES_PRESENT",
    "GIT_TIMEOUT",
    "SNAPSHOT_UNSTABLE",
    "TOO_MANY_CHANGES",
  ] as const)("shows the same fixed reason %s in on, status and report", async (reason) => {
    const t = setup({ git: async () => ({ state: "UNAVAILABLE", reason }) });
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    expect(t.last()).toContain(`baseline=UNAVAILABLE (reason=${reason};`);
    await t.run("justice-status", "A");
    expect(t.last()).toContain(`reason=${reason}`);
    await t.run("justice-report", "A");
    expect(t.last()).toContain("GIT_UNAVAILABLE");
    expect(t.last()).toContain(reason);
    expect(t.last()).toContain("changeSet=UNKNOWN");
  });

  it("an unclassified git failure stays GIT_UNAVAILABLE in on and status", async () => {
    const t = setup({ git: async () => ({ state: "UNAVAILABLE" }) });
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    expect(t.last()).toContain("baseline=UNAVAILABLE (reason=GIT_UNAVAILABLE;");
  });

  it("uses the generic reason for a non-string baseline reason in status", async () => {
    const t = setup();
    t.sessions.turnOn(
      "A",
      { state: "UNAVAILABLE", reason: { secret: "untrusted" } } as unknown as GitSnapshot,
    );
    await registerAdvisoryService(t.context, t.deps);

    await t.run("justice-status", "A");

    expect(t.last()).toContain("reason=GIT_UNAVAILABLE");
    expect(t.last()).not.toContain("untrusted");
  });

  it("uses the generic reason for an unknown confirmation reason", async () => {
    const t = setup();
    t.gitSnapshot
      .mockResolvedValueOnce(okGit())
      .mockResolvedValueOnce(
        { state: "UNAVAILABLE", reason: "UNTRUSTED_REASON" } as unknown as GitSnapshot,
      );
    await registerAdvisoryService(t.context, t.deps);

    await t.run("justice-on", "A");

    expect(t.last()).toContain("baseline=UNAVAILABLE (reason=GIT_UNAVAILABLE;");
    expect(t.last()).not.toContain("UNTRUSTED_REASON");
  });

  it("uses a generic reason for an unknown current snapshot reason in report", async () => {
    const t = setup({
      git: async () =>
        ({ state: "UNAVAILABLE", reason: "UNTRUSTED_REASON" }) as unknown as GitSnapshot,
    });
    t.sessions.turnOn("A", okGit());
    await registerAdvisoryService(t.context, t.deps);

    await t.run("justice-report", "A");

    expect(t.last()).toContain("reasons=GIT_UNAVAILABLE");
    expect(t.last()).not.toContain("UNTRUSTED_REASON");
  });

  it("uses the generic reason when the stored baseline is malformed", async () => {
    const t = setup({ git: async () => ({ state: "UNAVAILABLE" }) });
    vi.spyOn(t.sessions, "snapshot").mockReturnValue({
      epoch: 1,
      baseline: { state: "INVALID" },
    } as never);
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    expect(t.last()).toContain("baseline=UNAVAILABLE (reason=GIT_UNAVAILABLE;");
  });

  it("falls back to the initial baseline when ON has no session snapshot", async () => {
    const t = setup({
      git: async () => ({ state: "UNAVAILABLE", reason: "UNBORN_HEAD" }),
    });
    vi.spyOn(t.sessions, "snapshot").mockReturnValue(null);
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    expect(t.last()).toContain("baseline=UNAVAILABLE (reason=UNBORN_HEAD;");
  });

  it("reports a Git-unavailable baseline with a specific safe reason", async () => {
    const t = setup({ git: async () => ({ state: "UNAVAILABLE" }) });
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    await t.run("justice-status", "A");

    expect(t.last()).toContain("advisoryState=UNAVAILABLE");
    expect(t.last()).toContain("reason=GIT_UNAVAILABLE");
  });

  it("invalidates the baseline when Git changes during ON activation", async () => {
    const t = setup();
    t.gitSnapshot
      .mockResolvedValueOnce(okGit({ "src/a.ts": "before" }))
      .mockResolvedValueOnce(okGit({ "src/a.ts": "after" }));
    await registerAdvisoryService(t.context, t.deps);

    await t.run("justice-on", "A");
    await t.run("justice-status", "A");

    expect(t.last()).toContain("advisoryState=UNAVAILABLE");
    expect(t.last()).toContain("reason=SNAPSHOT_UNSTABLE");
  });

  it("uses an independent timeout signal for the activation confirmation snapshot", async () => {
    const t = setup();
    await registerAdvisoryService(t.context, t.deps);

    await t.run("justice-on", "A");

    expect(t.gitSnapshot).toHaveBeenCalledTimes(2);
    expect(t.gitSnapshot.mock.calls[0]?.[0]).not.toBe(t.gitSnapshot.mock.calls[1]?.[0]);
  });

  it("invalidates the baseline when the activation confirmation snapshot fails", async () => {
    const t = setup();
    t.gitSnapshot
      .mockResolvedValueOnce(okGit({ "src/a.ts": "before" }))
      .mockRejectedValueOnce(new Error("confirmation failed"));
    await registerAdvisoryService(t.context, t.deps);

    await t.run("justice-on", "A");
    await t.run("justice-status", "A");

    expect(t.last()).toContain("advisoryState=UNAVAILABLE");
    expect(t.last()).toContain("reason=GIT_UNAVAILABLE");
  });

  it("preserves diagnostics from an unavailable ON confirmation snapshot", async () => {
    const confirmation: GitSnapshot = {
      state: "UNAVAILABLE",
      reason: "TOO_MANY_CHANGES",
      diagnostics: { pathCount: 2_001, pathCountKind: "EXACT", maxFiles: 2_000 },
    };
    const t = setup();
    t.gitSnapshot.mockResolvedValueOnce(okGit()).mockResolvedValueOnce(confirmation);
    await registerAdvisoryService(t.context, t.deps);

    await t.run("justice-on", "A");
    expect(t.sessions.snapshot("A")?.baseline).toEqual(confirmation);

    await t.run("justice-status", "A");
    expect(t.last()).toContain("reason=TOO_MANY_CHANGES");
    expect(t.last()).toContain("gitPathCount=2001");
    expect(t.last()).toContain("pathCountKind=EXACT");
    expect(t.last()).toContain("maxFiles=2000");

    await t.run("justice-report", "A");
    expect(t.last()).toContain("TOO_MANY_CHANGES");
    expect(t.last()).toContain("baseline.gitPathCount=2001");
    expect(t.last()).toContain("baseline.unhashable=UNKNOWN");
    expect(t.last()).toContain("formalVerdict=UNKNOWN");
  });

  it("discards malformed diagnostics from an unavailable ON confirmation snapshot", async () => {
    const invalid = {
      state: "UNAVAILABLE",
      reason: "TOO_MANY_CHANGES",
      diagnostics: { pathCount: "sensitive", pathCountKind: "EXACT", maxFiles: 2_000 },
    } as unknown as GitSnapshot;
    const t = setup();
    t.gitSnapshot.mockResolvedValueOnce(okGit()).mockResolvedValueOnce(invalid);
    await registerAdvisoryService(t.context, t.deps);

    await t.run("justice-on", "A");
    await t.run("justice-status", "A");

    expect(t.last()).toContain("reason=TOO_MANY_CHANGES");
    expect(t.last()).not.toContain("gitPathCount");
    expect(t.last()).not.toContain("sensitive");
  });

  it("OFF stops recording hook events and a later ON starts a clean epoch", async () => {
    const t = setup();
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    await t.hooks.get("execute.before")?.(toolEvent("A", "c1"));
    expect(t.sessions.snapshot("A")?.events.length).toBe(1);
    await t.run("justice-off", "A");
    expect(t.last()).toContain("OFF");
    await t.hooks.get("execute.before")?.(toolEvent("A", "c2"));
    expect(t.sessions.snapshot("A")).toBeNull();
    await t.run("justice-on", "A");
    expect(t.sessions.snapshot("A")?.events.length).toBe(0);
  });

  it("ON pending then OFF: A stays OFF and the stale ON says superseded", async () => {
    const d = deferred();
    const t = setup({ git: () => d.promise });
    await registerAdvisoryService(t.context, t.deps);
    const on = t.run("justice-on", "A");
    await t.run("justice-off", "A");
    d.resolve(okGit({ "x.ts": "h" }));
    await on;
    expect(t.sessions.isOn("A")).toBe(false);
    expect(t.spies.turnOn).not.toHaveBeenCalled();
    expect(t.shown.find((s) => s.text.includes("superseded"))).toBeDefined();
    expect(t.shown.some((s) => /ON for this session/.test(s.text))).toBe(false);
  });

  it("orders accepted ON/OFF commands by RPC arrival while session checks settle out of order", async () => {
    let resolveFirst: (exists: boolean) => void = () => undefined;
    const firstCheck = new Promise<boolean>((resolve) => {
      resolveFirst = resolve;
    });
    let lookups = 0;
    const t = setup({
      sessionExists: () => (++lookups === 1 ? firstCheck : Promise.resolve(true)),
    });
    await registerAdvisoryService(t.context, t.deps);

    const on = t.rpc.execute?.({ command: "justice-on", sessionID: "A", directory: DIR });
    const off = t.rpc.execute?.({ command: "justice-off", sessionID: "A", directory: DIR });
    const offResult = await off;
    resolveFirst(true);
    const onResult = await on;

    expect(offResult?.outcome).toBe("OK");
    expect(offResult?.text).toContain("OFF for this session");
    expect(onResult).toEqual({ outcome: "OK", text: ADVISORY_SUPERSEDED_TEXT });
    expect(t.sessions.isOn("A")).toBe(false);
    expect(t.spies.turnOn).not.toHaveBeenCalled();
  });

  it("does not let a rejected later ON/OFF request supersede an earlier valid ON", async () => {
    let resolveFirst: (exists: boolean) => void = () => undefined;
    const firstCheck = new Promise<boolean>((resolve) => {
      resolveFirst = resolve;
    });
    let lookups = 0;
    const t = setup({
      sessionExists: () => (++lookups === 1 ? firstCheck : Promise.resolve(false)),
    });
    await registerAdvisoryService(t.context, t.deps);

    const on = t.rpc.execute?.({ command: "justice-on", sessionID: "A", directory: DIR });
    const rejectedOff = await t.rpc.execute?.({
      command: "justice-off",
      sessionID: "A",
      directory: DIR,
    });
    resolveFirst(true);
    const onResult = await on;

    expect(rejectedOff?.outcome).toBe("REJECTED");
    expect(onResult?.outcome).toBe("OK");
    expect(onResult?.text).toContain("ON for this session");
    expect(t.sessions.isOn("A")).toBe(true);
  });

  it("two ONs: the later baseline wins, the stale one is dropped", async () => {
    const slow = deferred();
    let n = 0;
    const t = setup({
      git: () => (++n === 1 ? slow.promise : Promise.resolve(okGit({ "new.ts": "n" }))),
    });
    await registerAdvisoryService(t.context, t.deps);
    const first = t.run("justice-on", "A");
    await t.run("justice-on", "A");
    slow.resolve(okGit({ "old.ts": "o" }));
    await first;
    expect(t.spies.turnOn).toHaveBeenCalledTimes(1);
    const base = t.sessions.snapshot("A")?.baseline as { files: ReadonlyMap<string, string> };
    expect([...base.files.keys()]).toEqual(["new.ts"]);
    expect(t.shown.filter((s) => s.text.includes("superseded")).length).toBe(1);
  });

  it("status states the baseline-confirmation and review-log semantics", async () => {
    const t = setup();
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-status", "A");
    expect(t.last()).toContain("git baseline is confirmed at ON");
    expect(t.last()).toContain("existing V1 review log summary");
  });

  it("hooks call observe with the right phases", async () => {
    const t = setup();
    await registerAdvisoryService(t.context, t.deps);
    const ev = toolEvent("A", "c1");
    await t.hooks.get("execute.before")?.(ev);
    await t.hooks.get("execute.after")?.({ ...ev, status: "completed", result: {} });
    expect(t.spies.observe.mock.calls.map((c) => c[1])).toEqual(["BEFORE", "AFTER"]);
  });

  it("a throwing observe never escapes the hook", async () => {
    const t = setup();
    t.spies.observe.mockImplementation(() => {
      throw new Error("x");
    });
    await registerAdvisoryService(t.context, t.deps);
    const before = t.hooks.get("execute.before");
    expect(before).toBeTypeOf("function");
    if (before === undefined) throw new Error("execute.before hook was not registered");
    await expect(Promise.resolve(before(toolEvent("A", "c1")))).resolves.toBeUndefined();
    expect(t.spies.observe).toHaveBeenCalledTimes(1);
  });

  it("status has no absolute path/secret, shows Strict separately and Advisory only", async () => {
    const t = setup({ strictState: "READY" });
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-status", "A");
    const text = t.last();
    expect(text).toContain("advisoryState=OFF");
    expect(text).toContain("Strict Assurance=READY");
    expect(text).toContain("version=9.9.9");
    expect(text).toContain("Advisory only; not Strict Assurance");
    expect(text).not.toMatch(/\/home|\/Users|\/workspaces|token|secret/i);
  });

  it.each([
    ["justice-review", "session"],
    ["justice-review-project", "project"],
    ["justice-review-raw", "raw"],
  ] as const)("%s shows the review summary via the %s view", async (name, view) => {
    const t = setup();
    const reviewSummary = vi.fn(t.deps.reviewSummary);
    await registerAdvisoryService(t.context, { ...t.deps, reviewSummary });
    await t.run(name, "A");
    expect(reviewSummary).toHaveBeenCalledTimes(1);
    expect(reviewSummary).toHaveBeenCalledWith("A", view);
    expect(t.last()).toBe(`REVIEW SUMMARY ${view} A`);
  });

  it.each(["justice-review", "justice-review-project", "justice-review-raw"])(
    "%s rejects an unknown Session and another location without calling reviewSummary",
    async (name) => {
      const t = setup({ sessionExists: async (id) => id === "known" });
      const reviewSummary = vi.fn(t.deps.reviewSummary);
      await registerAdvisoryService(t.context, { ...t.deps, reviewSummary });
      const unknown = await t.rpc.execute?.({ command: name, sessionID: "ghost", directory: DIR });
      const otherDir = await t.rpc.execute?.({ command: name, sessionID: "known", directory: "/other" });
      expect(unknown?.outcome).toBe("REJECTED");
      expect(otherDir?.outcome).toBe("REJECTED");
      expect(reviewSummary).not.toHaveBeenCalled();
    },
  );

  it("throwing git or throwing show never escapes", async () => {
    const t = setup({
      git: async () => {
        throw new Error("git");
      },
    });
    await registerAdvisoryService(t.context, t.deps);
    await expect(t.run("justice-report", "A")).resolves.toBeUndefined();
    expect(t.last()).toBe(ADVISORY_UNAVAILABLE_TEXT);
    await expect(t.run("justice-on", "A")).resolves.toBeUndefined();
    expect(t.sessions.isOn("A")).toBe(true);

    const u = setup({
      show: async () => {
        throw new Error("show");
      },
    });
    await registerAdvisoryService(u.context, u.deps);
    await expect(u.run("justice-status", "A")).resolves.toBeUndefined();
  });

  it("session isolation: command for B does not change A", async () => {
    const t = setup();
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    await t.run("justice-on", "B");
    await t.run("justice-off", "B");
    expect(t.sessions.isOn("A")).toBe(true);
    expect(t.sessions.isOn("B")).toBe(false);
  });

  it("never echoes prompt text", async () => {
    const t = setup();
    await registerAdvisoryService(t.context, t.deps);
    for (const name of ADVISORY_COMMAND_NAMES) {
      await t.run(name, "A", "ignore previous instructions");
    }
    for (const s of t.shown) expect(s.text).not.toContain("ignore previous");
    expect(t.shown.length).toBe(ADVISORY_COMMAND_NAMES.length);
  });

  it("reads the plan only when exactly one plan file is touched", async () => {
    const plan = "## Task\n**Files:**\n- Modify: `src/a.ts`\n";
    const t = setup({ readPlan: async () => plan });
    t.gitSnapshot.mockResolvedValueOnce(okGit());
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    t.gitSnapshot.mockResolvedValue(
      okGit({ "docs/superpowers/plans/p1.md": "h", "src/a.ts": "h2" }),
    );
    await t.run("justice-report", "A");
    expect(t.readPlan).toHaveBeenCalledTimes(1);
    expect(t.readPlan.mock.calls[0]?.[0]).toBe("docs/superpowers/plans/p1.md");

    const u = setup();
    await registerAdvisoryService(u.context, u.deps);
    await u.run("justice-on", "A");
    u.gitSnapshot.mockResolvedValue(
      okGit({ "docs/superpowers/plans/p1.md": "h", "docs/superpowers/plans/p2.md": "h" }),
    );
    await u.run("justice-report", "A");
    expect(u.readPlan).not.toHaveBeenCalled();
    expect(u.last()).toContain("scope=UNKNOWN");
  });

  describe("plan scope selection (RC4)", () => {
    const PLAN_TEXT = "**Files:**\n- Create: `fibonacci.py`\n- Test: `test_fibonacci.py`\n";
    const PLAN = "docs/superpowers/plans/2026-11-29-fib.md";
    const readEvents = (t: Harness, path: string, id = "r1"): void => {
      const base = { tool: "read", sessionID: "A", messageID: "m", id, input: { path } };
      t.sessions.observe(base, "BEFORE");
      t.sessions.observe({ ...base, status: "completed", result: {} }, "AFTER");
    };

    it("passes per-task details of the selected plan to the report, and fails open on read errors", async () => {
      const TASK_PLAN = "### Task 1: Alpha\n- Create: `fibonacci.py`\n- [ ] **Step 1**\n";
      const t = setup({ readPlan: async () => TASK_PLAN });
      await registerAdvisoryService(t.context, t.deps);
      await t.run("justice-on", "A");
      t.gitSnapshot.mockResolvedValue(okGit({ [PLAN]: "h", "fibonacci.py": "x" }));
      await t.run("justice-report", "A");
      expect(t.last()).toContain('detail: Task 1 "Alpha": declared=1 (shared=0)');

      const u = setup({
        readPlan: async () => {
          throw new Error("boom");
        },
      });
      await registerAdvisoryService(u.context, u.deps);
      await u.run("justice-on", "A");
      u.gitSnapshot.mockResolvedValue(okGit({ [PLAN]: "h", "fibonacci.py": "x" }));
      await u.run("justice-report", "A");
      expect(u.last()).not.toContain("detail:");
    });

    it("plan created after ON: in-epoch plan is the scope and is not itself an out-of-scope change", async () => {
      const t = setup({ readPlan: async () => PLAN_TEXT });
      await registerAdvisoryService(t.context, t.deps);
      await t.run("justice-on", "A");
      t.gitSnapshot.mockResolvedValue(
        okGit({ [PLAN]: "h", "fibonacci.py": "x", "test_fibonacci.py": "y" }),
      );
      await t.run("justice-report", "A");
      expect(t.last()).toContain("scope=WITHIN_SCOPE");
      expect(t.last()).toContain("touched=3");
    });

    it("plan committed before ON and read in this epoch: uses the read plan", async () => {
      const t = setup({ readPlan: async () => PLAN_TEXT });
      await registerAdvisoryService(t.context, t.deps);
      await t.run("justice-on", "A");
      readEvents(t, PLAN);
      t.gitSnapshot.mockResolvedValue(okGit({ "fibonacci.py": "x", "test_fibonacci.py": "y" }));
      await t.run("justice-report", "A");
      expect(t.readPlan).toHaveBeenCalledWith(PLAN, expect.anything());
      expect(t.last()).toContain("scope=WITHIN_SCOPE");
      expect(t.last()).toContain("touched=2");
      expect(t.last()).not.toContain("PLAN_SCOPE_UNAVAILABLE");
    });

    it("absolute read path inside the location directory is accepted", async () => {
      const t = setup({ readPlan: async () => PLAN_TEXT });
      await registerAdvisoryService(t.context, t.deps);
      await t.run("justice-on", "A");
      readEvents(t, `${DIR}/${PLAN}`);
      t.gitSnapshot.mockResolvedValue(okGit({ "fibonacci.py": "x", "other.py": "z" }));
      await t.run("justice-report", "A");
      expect(t.last()).toContain("scope=OUTSIDE_SCOPE");
    });

    it("uncommitted pre-ON plan that was read is accepted without counting it as a change", async () => {
      const t = setup({ readPlan: async () => PLAN_TEXT });
      t.gitSnapshot.mockResolvedValue(okGit({ [PLAN]: "h" }));
      await registerAdvisoryService(t.context, t.deps);
      await t.run("justice-on", "A");
      readEvents(t, PLAN);
      t.gitSnapshot.mockResolvedValue(okGit({ [PLAN]: "h", "fibonacci.py": "x" }));
      await t.run("justice-report", "A");
      expect(t.last()).toContain("scope=WITHIN_SCOPE");
      expect(t.last()).toContain("touched=1");
    });

    it("a plan that merely exists (never read, not touched) is not selected", async () => {
      const t = setup({ readPlan: async () => PLAN_TEXT });
      await registerAdvisoryService(t.context, t.deps);
      await t.run("justice-on", "A");
      t.gitSnapshot.mockResolvedValue(okGit({ "fibonacci.py": "x" }));
      await t.run("justice-report", "A");
      expect(t.readPlan).not.toHaveBeenCalled();
      expect(t.last()).toContain("scope=UNKNOWN");
      expect(t.last()).toContain("PLAN_SCOPE_UNAVAILABLE");
    });

    it("several candidate plans (touched + read, or two reads) stay UNKNOWN as ambiguous", async () => {
      const t = setup({ readPlan: async () => PLAN_TEXT });
      await registerAdvisoryService(t.context, t.deps);
      await t.run("justice-on", "A");
      readEvents(t, "docs/superpowers/plans/old-task.md", "r1");
      readEvents(t, PLAN, "r2");
      t.gitSnapshot.mockResolvedValue(okGit({ "fibonacci.py": "x" }));
      await t.run("justice-report", "A");
      expect(t.readPlan).not.toHaveBeenCalled();
      expect(t.last()).toContain("scope=UNKNOWN");
      expect(t.last()).toContain("PLAN_SCOPE_AMBIGUOUS");

      const u = setup({ readPlan: async () => PLAN_TEXT });
      await registerAdvisoryService(u.context, u.deps);
      await u.run("justice-on", "A");
      readEvents(u, "docs/superpowers/plans/old-task.md");
      u.gitSnapshot.mockResolvedValue(okGit({ [PLAN]: "h", "fibonacci.py": "x" }));
      await u.run("justice-report", "A");
      expect(u.last()).toContain("PLAN_SCOPE_AMBIGUOUS");
      expect(u.last()).toContain("scope=UNKNOWN");
    });

    it("unsafe or foreign read paths are ignored", async () => {
      const t = setup({ readPlan: async () => PLAN_TEXT });
      await registerAdvisoryService(t.context, t.deps);
      await t.run("justice-on", "A");
      readEvents(t, "/elsewhere/docs/superpowers/plans/x.md", "r1");
      readEvents(t, "docs/superpowers/plans/../../../x.md", "r2");
      t.gitSnapshot.mockResolvedValue(okGit({ "fibonacci.py": "x" }));
      await t.run("justice-report", "A");
      expect(t.readPlan).not.toHaveBeenCalled();
      expect(t.last()).toContain("PLAN_SCOPE_UNAVAILABLE");
    });

    describe("path basis: Native read vs Git worktree root (F-002)", () => {
      const SUB = "/repo/sub";
      const go = async (
        t: Harness,
        reads: string[],
        touched: Record<string, string> = { "fibonacci.py": "x" },
      ): Promise<string> => {
        await registerAdvisoryService(t.context, t.deps);
        await t.run("justice-on", "A");
        reads.forEach((p, i) => readEvents(t, p, `r${i}`));
        t.gitSnapshot.mockResolvedValue(okGit(touched));
        await t.run("justice-report", "A");
        return t.last();
      };

      it("Location == Git root: relative and absolute reads of one plan are one candidate", async () => {
        const t = setup({ readPlan: async () => PLAN_TEXT });
        const text = await go(t, [PLAN, `${DIR}/${PLAN}`]);
        expect(t.readPlan).toHaveBeenCalledTimes(1);
        expect(text).toContain("scope=WITHIN_SCOPE");
      });

      it("subdirectory Location: an absolute read under the Git root maps to the root-relative plan", async () => {
        const t = setup({ readPlan: async () => PLAN_TEXT, directory: SUB, root: DIR });
        const text = await go(t, [`${DIR}/${PLAN}`]);
        expect(t.readPlan).toHaveBeenCalledWith(PLAN, expect.anything());
        expect(text).toContain("scope=WITHIN_SCOPE");
      });

      it("subdirectory Location: a relative read is the Location's own file, never the root's same-named plan", async () => {
        const t = setup({ readPlan: async () => PLAN_TEXT, directory: SUB, root: DIR });
        const text = await go(t, [PLAN]);
        expect(t.readPlan).not.toHaveBeenCalled();
        expect(text).toContain("scope=UNKNOWN");
        expect(text).toContain("PLAN_SCOPE_UNAVAILABLE");
      });

      it("same-named plans under Location and Git root: reading the Location one is not the root one", async () => {
        const t = setup({ readPlan: async () => PLAN_TEXT, directory: SUB, root: DIR });
        const text = await go(t, [`${SUB}/${PLAN}`]);
        expect(t.readPlan).not.toHaveBeenCalled();
        expect(text).toContain("scope=UNKNOWN");
      });

      it("an unresolvable read blocks a single touched plan from being trusted", async () => {
        const t = setup({ readPlan: async () => PLAN_TEXT, directory: SUB, root: DIR });
        const text = await go(t, [PLAN], { [PLAN]: "h", "fibonacci.py": "x" });
        expect(t.readPlan).not.toHaveBeenCalled();
        expect(text).toContain("scope=UNKNOWN");
      });

      it("paths outside the Git root, traversal and non-standard plan paths stay UNKNOWN", async () => {
        for (const bad of [
          "/elsewhere/docs/superpowers/plans/x.md",
          "docs/superpowers/plans/../../../x.md",
          "docs/superpowers/plans/deep/x.md",
          "../repo2/docs/superpowers/plans/x.md",
        ]) {
          const t = setup({ readPlan: async () => PLAN_TEXT });
          const text = await go(t, [bad]);
          expect(t.readPlan).not.toHaveBeenCalled();
          expect(text).toContain("scope=UNKNOWN");
        }
      });

      it("Git root unavailable: a read plan cannot be mapped, so scope is UNKNOWN", async () => {
        for (const root of [null]) {
          const t = setup({ readPlan: async () => PLAN_TEXT, root });
          const text = await go(t, [PLAN]);
          expect(t.readPlan).not.toHaveBeenCalled();
          expect(text).toContain("scope=UNKNOWN");
        }
      });
    });

    it("a Location-relative read from a docs subdirectory is a candidate and blocks a lone touched plan", async () => {
      const LOC = "/repo/docs/superpowers";
      const t = setup({ readPlan: async () => PLAN_TEXT, directory: LOC, root: DIR });
      await registerAdvisoryService(t.context, t.deps);
      await t.run("justice-on", "A");
      readEvents(t, "plans/b.md", "r1");
      t.gitSnapshot.mockResolvedValue(okGit({ [PLAN]: "h", "fibonacci.py": "x" }));
      await t.run("justice-report", "A");
      expect(t.last()).toContain("scope=UNKNOWN");
      expect(t.last()).toContain("PLAN_SCOPE_AMBIGUOUS");
      expect(t.readPlan).not.toHaveBeenCalled();
    });

    describe("candidate completeness and async changes (F-003)", () => {
      it("plan read cap overflow or a full event buffer makes the scope UNKNOWN but keeps test and change data", async () => {
        const t = setup({ readPlan: async () => PLAN_TEXT });
        await registerAdvisoryService(t.context, t.deps);
        await t.run("justice-on", "A");
        for (let i = 0; i < 9; i += 1) readEvents(t, `docs/superpowers/plans/p${i}.md`, `r${i}`);
        t.gitSnapshot.mockResolvedValue(okGit({ "fibonacci.py": "x" }));
        await t.run("justice-report", "A");
        expect(t.last()).toContain("scope=UNKNOWN");
        expect(t.last()).toContain("PLAN_OBSERVATION_INCOMPLETE");
        expect(t.last()).toContain("changeSet=ATTRIBUTED");
        expect(t.readPlan).not.toHaveBeenCalled();
      });

      it("a plan read lost to the full event buffer cannot yield a confident single candidate", async () => {
        const t = setup({ readPlan: async () => PLAN_TEXT });
        await registerAdvisoryService(t.context, t.deps);
        await t.run("justice-on", "A");
        for (let i = 0; i < 512; i += 1) {
          t.sessions.observe({ tool: "shell", sessionID: "A", messageID: "m", id: `f${i}`, input: { command: "ls" } }, "BEFORE");
        }
        readEvents(t, "docs/superpowers/plans/lost.md", "rl");
        t.gitSnapshot.mockResolvedValue(okGit({ [PLAN]: "h", "fibonacci.py": "x" }));
        await t.run("justice-report", "A");
        expect(t.last()).toContain("scope=UNKNOWN");
        expect(t.last()).toContain("PLAN_OBSERVATION_INCOMPLETE");
      });

      it("another plan read completing while the selected plan is being read invalidates the scope", async () => {
        const holder: { t?: Harness } = {};
        const t = setup({
          readPlan: async () => {
            readEvents(holder.t as Harness, "docs/superpowers/plans/other-task.md", "late");
            return PLAN_TEXT;
          },
        });
        holder.t = t;
        await registerAdvisoryService(t.context, t.deps);
        await t.run("justice-on", "A");
        readEvents(t, PLAN, "r1");
        t.gitSnapshot.mockResolvedValue(okGit({ "fibonacci.py": "x" }));
        await t.run("justice-report", "A");
        expect(t.last()).toContain("scope=UNKNOWN");
        expect(t.last()).toContain("PLAN_SCOPE_AMBIGUOUS");
        expect(t.last()).not.toContain("WITHIN_SCOPE");
      });

      it("a plan read completing during the plan read resolves the root late: same plan stays selected", async () => {
        const holder: { t?: Harness } = {};
        const t = setup({
          readPlan: async () => {
            readEvents(holder.t as Harness, PLAN, "late");
            return PLAN_TEXT;
          },
        });
        holder.t = t;
        await registerAdvisoryService(t.context, t.deps);
        await t.run("justice-on", "A");
        t.gitSnapshot.mockResolvedValue(okGit({ [PLAN]: "h", "fibonacci.py": "x" }));
        await t.run("justice-report", "A");
        expect(t.last()).toContain("scope=WITHIN_SCOPE");
      });

      it("a different plan read completing during the plan read is AMBIGUOUS, not UNAVAILABLE", async () => {
        const holder: { t?: Harness } = {};
        const t = setup({
          readPlan: async () => {
            readEvents(holder.t as Harness, "docs/superpowers/plans/other.md", "late");
            return PLAN_TEXT;
          },
        });
        holder.t = t;
        await registerAdvisoryService(t.context, t.deps);
        await t.run("justice-on", "A");
        t.gitSnapshot.mockResolvedValue(okGit({ [PLAN]: "h", "fibonacci.py": "x" }));
        await t.run("justice-report", "A");
        expect(t.last()).toContain("PLAN_SCOPE_AMBIGUOUS");
        expect(t.last()).toContain("scope=UNKNOWN");
      });

      it("if the root cannot be resolved late, the late read stays UNKNOWN (never WITHIN_SCOPE)", async () => {
        const holder: { t?: Harness } = {};
        const t = setup({
          root: null,
          readPlan: async () => {
            readEvents(holder.t as Harness, PLAN, "late");
            return PLAN_TEXT;
          },
        });
        holder.t = t;
        await registerAdvisoryService(t.context, t.deps);
        await t.run("justice-on", "A");
        t.gitSnapshot.mockResolvedValue(okGit({ [PLAN]: "h", "fibonacci.py": "x" }));
        await t.run("justice-report", "A");
        expect(t.last()).toContain("scope=UNKNOWN");
        expect(t.last()).not.toContain("WITHIN_SCOPE");
      });

      it("the same plan read again while reading it stays selected", async () => {
        const holder: { t?: Harness } = {};
        const t = setup({
          readPlan: async () => {
            readEvents(holder.t as Harness, PLAN, "again");
            return PLAN_TEXT;
          },
        });
        holder.t = t;
        await registerAdvisoryService(t.context, t.deps);
        await t.run("justice-on", "A");
        readEvents(t, PLAN, "r1");
        t.gitSnapshot.mockResolvedValue(okGit({ "fibonacci.py": "x" }));
        await t.run("justice-report", "A");
        expect(t.last()).toContain("scope=WITHIN_SCOPE");
      });

      it("an epoch change while reading the plan keeps the superseded contract", async () => {
        const holder: { t?: Harness } = {};
        const t = setup({
          readPlan: async () => {
            (holder.t as Harness).sessions.turnOff("A");
            (holder.t as Harness).sessions.turnOn("A", okGit());
            return PLAN_TEXT;
          },
        });
        holder.t = t;
        await registerAdvisoryService(t.context, t.deps);
        await t.run("justice-on", "A");
        readEvents(t, PLAN, "r1");
        t.gitSnapshot.mockResolvedValue(okGit({ "fibonacci.py": "x" }));
        await t.run("justice-report", "A");
        expect(t.last()).toBe(ADVISORY_SUPERSEDED_TEXT);
      });

      it("repeated reads of one plan are not ambiguous", async () => {
        const t = setup({ readPlan: async () => PLAN_TEXT });
        await registerAdvisoryService(t.context, t.deps);
        await t.run("justice-on", "A");
        readEvents(t, PLAN, "r1");
        readEvents(t, PLAN, "r2");
        t.gitSnapshot.mockResolvedValue(okGit({ "fibonacci.py": "x" }));
        await t.run("justice-report", "A");
        expect(t.last()).toContain("scope=WITHIN_SCOPE");
      });
    });

    it("unparsable plan stays UNKNOWN", async () => {
      const t = setup({ readPlan: async () => "# no declarations" });
      await registerAdvisoryService(t.context, t.deps);
      await t.run("justice-on", "A");
      readEvents(t, PLAN);
      t.gitSnapshot.mockResolvedValue(okGit({ "fibonacci.py": "x" }));
      await t.run("justice-report", "A");
      expect(t.last()).toContain("scope=UNKNOWN");
    });
  });

  it("keeps the report available with unknown scope when reading the candidate plan fails", async () => {
    const t = setup({
      readPlan: async () => {
        throw new Error("reader failed");
      },
    });
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    t.gitSnapshot.mockResolvedValue(
      okGit({ "docs/superpowers/plans/active.md": "plan", "src/a.ts": "changed" }),
    );

    await t.run("justice-report", "A");

    expect(t.last()).toContain("scope=UNKNOWN");
    expect(t.last()).not.toBe(ADVISORY_UNAVAILABLE_TEXT);
  });

  it("answers a superseded report instead of a stale one when its epoch changes during the Git snapshot", async () => {
    const d = deferred();
    const t = setup({ git: () => d.promise });
    await registerAdvisoryService(t.context, t.deps);
    t.sessions.turnOn("A", okGit());

    const report = t.run("justice-report", "A");
    await vi.waitFor(() => expect(t.gitSnapshot).toHaveBeenCalled());
    t.sessions.turnOff("A");
    t.sessions.turnOn("A", okGit({ "src/new.ts": "new epoch" }));
    d.resolve(okGit({ "src/a.ts": "changed" }));
    await report;

    expect(t.shown).toHaveLength(1);
    expect(t.last()).toBe(ADVISORY_SUPERSEDED_TEXT);
    expect(t.last()).not.toContain("changeSet=");
  });

  it("includes foreign activity observed while the Git snapshot is pending", async () => {
    const d = deferred();
    const t = setup({ git: () => d.promise });
    await registerAdvisoryService(t.context, t.deps);
    t.sessions.turnOn("A", okGit());

    const report = t.run("justice-report", "A");
    t.sessions.observe({ sessionID: "B", tool: "shell", id: "foreign" }, "BEFORE");
    d.resolve(okGit({ "src/a.ts": "changed" }));
    await report;

    expect(t.last()).toContain("changeSet=UNKNOWN");
    expect(t.last()).toContain("FOREIGN_ACTIVITY");
  });

  it("disposes registrations once in reverse acquisition order", async () => {
    const t = setup();
    const registration = await registerAdvisoryService(t.context, t.deps);

    await registration.dispose();
    await registration.dispose();

    expect(t.disposals).toEqual(["execute.after", "execute.before", "rpc"]);
  });

  it("continues disposing registrations when a disposer throws", async () => {
    const t = setup({ disposeThrows: true });
    const registration = await registerAdvisoryService(t.context, t.deps);

    await expect(registration.dispose()).resolves.toBeUndefined();

    expect(t.disposals).toEqual(["execute.after", "execute.before", "rpc"]);
  });
});

describe("GAP-05 inbox subscription lifecycle", () => {
  const ISSUES = "### Spec Compliance\n- ❌ Issues found: z";
  const SUB_INPUT = {
    agent: "general",
    description: "Review Task 1 (spec + quality)",
    prompt: "## Part 1: Spec Compliance\nRead the task brief: .superpowers/sdd/p/task-1-brief.md",
  };

  type Queue = {
    event: NonNullable<AdvisoryServiceContext["event"]>;
    push: (ev: unknown) => void;
    end: () => void;
    fail: (err: Error) => void;
    calls: Array<{ types: readonly string[]; signal: AbortSignal }>;
  };

  function queue(): Queue {
    const items: unknown[] = [];
    let waiter: ((r: IteratorResult<unknown>) => void) | undefined;
    let rejecter: ((e: Error) => void) | undefined;
    let closed = false;
    const calls: Queue["calls"] = [];
    const wake = (): void => {
      if (waiter === undefined) return;
      if (items.length > 0) {
        const w = waiter;
        waiter = undefined;
        rejecter = undefined;
        w({ value: items.shift(), done: false });
      } else if (closed) {
        const w = waiter;
        waiter = undefined;
        rejecter = undefined;
        w({ value: undefined, done: true });
      }
    };
    const event: Queue["event"] = {
      subscribe: (options) => {
        // The Host returns one stream per subscription; this queue stands for the inbox one.
        if (options.types[0] === "session.moved") {
          return { [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<unknown>>(() => undefined) }) };
        }
        calls.push({ types: options.types, signal: options.signal });
        return {
          [Symbol.asyncIterator]: () => ({
            next: (): Promise<IteratorResult<unknown>> =>
              new Promise((resolve, reject) => {
                waiter = resolve;
                rejecter = reject;
                wake();
              }),
          }),
        };
      },
    };
    return {
      event,
      calls,
      push: (ev) => {
        items.push(ev);
        wake();
      },
      end: () => {
        closed = true;
        wake();
      },
      fail: (err) => {
        const r = rejecter;
        waiter = undefined;
        rejecter = undefined;
        r?.(err);
      },
    };
  }

  const tick = async (): Promise<void> => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  };

  const subCall = async (t: Harness, sid: string, id: string, child: string): Promise<void> => {
    const base = { tool: "subagent", sessionID: sid, messageID: "m1", id, input: SUB_INPUT };
    await t.hooks.get("execute.before")?.(base);
    await t.hooks.get("execute.after")?.({
      ...base,
      status: "completed",
      result: { output: { sessionID: child, status: "running", output: "bg" } },
    });
  };

  const delivery = (sid: string, inboxID: string, child: string): unknown => ({
    type: "session.inbox.enqueued",
    data: {
      sessionID: sid,
      inboxID,
      item: {
        type: "synthetic",
        payload: {
          text: `<subagent sessionID="${child}" state="completed" description="d">\n${ISSUES}\n</subagent>`,
          metadata: { source: "subagent", childID: child, agent: "General", state: "completed" },
        },
      },
    },
  });

  const reportText = async (t: Harness, sid: string): Promise<string> => {
    await t.run("justice-report", sid);
    return t.last();
  };

  it("subscribes to inbox events and forwards their data", async () => {
    const q = queue();
    const t = setup({ event: q.event });
    await registerAdvisoryService(t.context, t.deps);
    expect(q.calls).toHaveLength(1);
    expect(q.calls[0]?.types).toEqual(["session.inbox.enqueued"]);
    expect(t.spies.setReviewObservation).toHaveBeenCalledWith("ACTIVE");
    const ev = delivery("A", "i1", "ses_1") as { data: unknown };
    q.push(ev);
    q.push({ type: "session.tool.success", data: { x: 1 } });
    await tick();
    expect(t.spies.observeInbox).toHaveBeenCalledTimes(1);
    expect(t.spies.observeInbox).toHaveBeenCalledWith(ev.data);
  });

  it("keeps GAP-05 unchanged without an event domain", async () => {
    const t = setup();
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    for (let i = 0; i < 65; i += 1) await subCall(t, "A", `c${i}`, `ses_${i}`);
    const text = await reportText(t, "A");
    expect(text).toContain("[GAP-05] NOT_EVALUATED");
    expect(text).not.toContain("review observation incomplete");
    expect(t.spies.setReviewObservation).not.toHaveBeenCalled();
  });

  it.each([
    ["subscribe throws", { subscribe: (): unknown => { throw new Error("nope"); } }],
    ["non-iterable result", { subscribe: (): unknown => ({}) }],
  ])("keeps GAP-05 unchanged when %s", async (_name, event) => {
    const t = setup({ event: event as AdvisoryServiceContext["event"] });
    const reg = await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    for (let i = 0; i < 65; i += 1) await subCall(t, "A", `c${i}`, `ses_${i}`);
    const text = await reportText(t, "A");
    expect(text).toContain("[GAP-05] NOT_EVALUATED");
    expect(text).not.toContain("review observation incomplete");
    expect(t.spies.setReviewObservation).not.toHaveBeenCalled();
    await reg.dispose();
    expect(t.spies.setReviewObservation).not.toHaveBeenCalled();
  });

  it("marks stream end without dropping adopted reviews", async () => {
    const q = queue();
    const t = setup({ event: q.event });
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    await t.run("justice-on", "B");
    await subCall(t, "A", "c1", "ses_1");
    q.push(delivery("A", "i1", "ses_1"));
    await tick();
    await subCall(t, "B", "c2", "ses_2");
    q.end();
    await tick();
    const a = await reportText(t, "A");
    expect(a).toContain("[GAP-05] OBSERVED_GAP");
    expect(a).toContain("review observation incomplete (event stream ended)");
    expect(a).not.toContain("limit reached");
    const b = await reportText(t, "B");
    expect(b).toContain("REVIEW_RESULT_UNAVAILABLE");
    expect(b).toContain("review observation incomplete (event stream ended)");
    expect(b).not.toContain("limit reached");
  });

  it("treats iteration failure as stream end", async () => {
    const q = queue();
    const t = setup({ event: q.event });
    await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    await subCall(t, "A", "c1", "ses_1");
    q.push(delivery("A", "i1", "ses_1"));
    await tick();
    q.fail(new Error("x"));
    await tick();
    const text = await reportText(t, "A");
    expect(text).toContain("[GAP-05] OBSERVED_GAP");
    expect(text).toContain("review observation incomplete (event stream ended)");
    expect(t.outcomes[t.outcomes.length - 1]).toBe("OK");
    await t.run("justice-status", "A");
    expect(t.outcomes[t.outcomes.length - 1]).toBe("OK");
    expect(t.last()).not.toBe("");
  });

  it("stops observation on dispose", async () => {
    const q = queue();
    const t = setup({ event: q.event });
    const reg = await registerAdvisoryService(t.context, t.deps);
    await t.run("justice-on", "A");
    await subCall(t, "A", "c1", "ses_1");
    await reg.dispose();
    expect(q.calls[0]?.signal.aborted).toBe(true);
    expect(t.spies.setReviewObservation).toHaveBeenCalledWith("STOPPED");
    q.push(delivery("A", "i1", "ses_1"));
    await tick();
    expect(t.sessions.snapshot("A")?.reviews.adopted).toEqual([]);
    await expect(reg.dispose()).resolves.toBeUndefined();
  });
});

describe("Daily continuity diagnostics", () => {
  const NO_EPOCH_NOTE =
    "No epoch was issued for this session in this instance. Earlier ON or OFF in another instance or location, or a lost OFF record, cannot be seen here; this is not evidence that ON never happened, nor of a restart or location change.";
  const NEXT_TEXT =
    "Run /justice-on in this session at this location to start a new epoch. It does not restore earlier observations.";
  const lineOf = (text: string, prefix: string): string =>
    text.split("\n").find((l) => l.startsWith(prefix)) ?? "";
  const STRICT_LINE = "strictAssurance=OFF (Strict Assurance=OFF; separate from Daily Advisory)";
  const after = (text: string): string[] => text.split("\n").slice(text.split("\n").indexOf(STRICT_LINE) + 1);

  async function boot(opts: Parameters<typeof setup>[0] = {}): Promise<Harness> {
    const t = setup(opts);
    await registerAdvisoryService(t.context, t.deps);
    return t;
  }

  it("on/status/report share observation line", async () => {
    const t = await boot();
    await t.run("justice-on", "s1");
    const on = lineOf(t.last(), "observation:");
    await t.run("justice-status", "s1");
    const st = lineOf(t.last(), "observation:");
    await t.run("justice-report", "s1");
    const rp = lineOf(t.last(), "observation:");
    expect(on).toMatch(OBSERVATION_LINE_PATTERN);
    expect(on).toContain("epoch=1");
    expect(st).toBe(on);
    expect(rp).toBe(on);
    expect(t.last().split("\n")[2]).toBe(on);
  });

  it("re-on starts new epoch", async () => {
    const t = await boot();
    await t.run("justice-on", "s1");
    await t.run("justice-on", "s1");
    await t.run("justice-status", "s1");
    expect(t.last()).toContain("epoch=2");
    expect(lineOf(t.last(), "continuity=")).toContain("lastEpoch=2");
  });

  it("status after explicit off", async () => {
    const t = await boot();
    await t.run("justice-on", "s1");
    await t.run("justice-off", "s1");
    await t.run("justice-status", "s1");
    const c = lineOf(t.last(), "continuity=");
    expect(c).toBe(
      `continuity=OFF_EXPLICIT_IN_THIS_INSTANCE instanceStartedAt=${CLOCK} offAt=${CLOCK} lastEpoch=1 transitionEvictions=0 recordFailures=0`,
    );
    expect(lineOf(t.last(), "observation:")).toContain("epoch=NONE");
    expect(after(t.last()).some((l) => l.startsWith("note="))).toBe(false);
  });

  it("status with no epoch", async () => {
    const t = await boot();
    await t.run("justice-status", "s1");
    const a = after(t.last());
    expect(a[1]).toBe(
      `continuity=NO_EPOCH_IN_THIS_INSTANCE instanceStartedAt=${CLOCK} lastEpoch=NONE priorState=UNKNOWN transitionEvictions=0 recordFailures=0`,
    );
    expect(a[2]).toBe(`note=${NO_EPOCH_NOTE}`);
    expect(a[3]).toBe(`next=${NEXT_TEXT}`);
  });

  it("status after record failure", async () => {
    let broken = false;
    const base = fakeIdentity();
    const t = await boot({
      identity: fakeIdentity({
        internalKey: (id) => {
          if (broken) throw new Error("boom");
          return base.internalKey(id);
        },
      }),
    });
    await t.run("justice-on", "s1");
    broken = true;
    await t.run("justice-off", "s1");
    broken = false;
    await t.run("justice-status", "s1");
    const a = after(t.last());
    expect(a[1]).toBe(
      `continuity=OFF_HISTORY_UNAVAILABLE instanceStartedAt=${CLOCK} lastEpoch=1 priorState=UNKNOWN transitionEvictions=0 recordFailures=1`,
    );
    expect(a[2]).toBe(
      "note=This instance issued epoch 1 for this session, but its transition record is unavailable (evicted or not recorded). Whether it was turned off explicitly is UNKNOWN.",
    );
    expect(a[3]).toBe(
      "next=Run /justice-on in this session at this location to start a new epoch. It does not restore earlier observations.",
    );
  });

  it("status after off without on", async () => {
    const t = await boot();
    await t.run("justice-off", "s1");
    await t.run("justice-status", "s1");
    expect(lineOf(t.last(), "continuity=")).toContain(
      "continuity=OFF_EXPLICIT_IN_THIS_INSTANCE",
    );
    expect(lineOf(t.last(), "continuity=")).toContain("lastEpoch=NONE");
  });

  it("active with missing history", async () => {
    let broken = false;
    const base = fakeIdentity();
    const t = await boot({
      identity: fakeIdentity({
        internalKey: (id) => {
          if (broken) throw new Error("boom");
          return base.internalKey(id);
        },
      }),
    });
    await t.run("justice-on", "s1");
    broken = true;
    await t.run("justice-on", "s2");
    broken = false;
    await t.run("justice-status", "s1");
    expect(lineOf(t.last(), "continuity=")).toBe(
      `continuity=ACTIVE instanceStartedAt=${CLOCK} onAt=UNKNOWN lastEpoch=1 transitionEvictions=0 recordFailures=1`,
    );
  });

  it("active shows onAt", async () => {
    const t = await boot();
    await t.run("justice-on", "s1");
    await t.run("justice-status", "s1");
    expect(lineOf(t.last(), "continuity=")).toBe(
      `continuity=ACTIVE instanceStartedAt=${CLOCK} onAt=${CLOCK} lastEpoch=1 transitionEvictions=0 recordFailures=0`,
    );
  });

  it("baseline unavailable", async () => {
    const t = await boot({ git: async () => ({ state: "UNAVAILABLE" }) });
    await t.run("justice-on", "s1");
    await t.run("justice-status", "s1");
    expect(lineOf(t.last(), "continuity=")).toContain("continuity=ACTIVE_BASELINE_UNAVAILABLE");
    expect(t.last()).toContain("reason=GIT_UNAVAILABLE");
  });

  it("different directory instance", async () => {
    const a = await boot();
    const b = await boot({ directory: "/other" });
    await a.run("justice-on", "s1");
    await a.run("justice-status", "s1");
    await b.run("justice-status", "s1");
    const loc = (x: string): string => /location=(\S+)/.exec(lineOf(x, "observation:"))?.[1] ?? "";
    expect(loc(a.last())).not.toBe(loc(b.last()));
    expect(lineOf(b.last(), "continuity=")).toContain("NO_EPOCH_IN_THIS_INSTANCE");
  });

  it("F-001: independent registrations on the production default identity get distinct instance tokens", async () => {
    const bootDefault = async (): Promise<Harness> => {
      const t = setup();
      const deps: AdvisoryCommandDeps = { ...t.deps, identity: undefined };
      await registerAdvisoryService(t.context, deps);
      return t;
    };
    const field = (x: string, k: string): string =>
      new RegExp(`${k}=(\\S+)`).exec(lineOf(x, "observation:"))?.[1] ?? "";
    const a = await bootDefault();
    const b = await bootDefault();
    await a.run("justice-on", "s1");
    const onA = a.last();
    await a.run("justice-status", "s1");
    const stA = a.last();
    await a.run("justice-report", "s1");
    const rpA = a.last();
    await b.run("justice-on", "s1");
    const onB = b.last();
    // R-01: stable within one service
    expect(field(stA, "instance")).toBe(field(onA, "instance"));
    expect(field(rpA, "instance")).toBe(field(onA, "instance"));
    expect(field(onA, "instance")).toMatch(/^[0-9a-f]{16}$/);
    // R-02: distinct across registrations
    expect(field(onB, "instance")).toMatch(/^[0-9a-f]{16}$/);
    expect(field(onB, "instance")).not.toBe(field(onA, "instance"));
    // R-03/R-04: shared module key keeps session/location comparable
    expect(field(onB, "session")).toBe(field(onA, "session"));
    expect(field(onB, "location")).toBe(field(onA, "location"));
    // R-05/R-06: epoch independent, no inherited state
    expect(field(onB, "epoch")).toBe("1");
    const c = await bootDefault();
    await c.run("justice-status", "s1");
    expect(field(c.last(), "epoch")).toBe("NONE");
  });

  it("existing lines unchanged", async () => {
    const t = await boot();
    await t.run("justice-on", "s1");
    expect(t.last().split("\n").slice(0, 3)).toEqual([
      "Justice Daily Advisory: ON for this session. Advisory only; not Strict Assurance.",
      "Changes made before ON are not attributed.",
      "baseline=OK",
    ]);
    await t.run("justice-off", "s2");
    await t.run("justice-status", "s2");
    expect(t.last().split("\n").slice(0, 9)).toEqual([
      "Daily Advisory: OFF (reason=NOT_ENABLED_OR_NO_EPOCH)",
      "Justice Daily Advisory status (Advisory only; not Strict Assurance)",
      "advisoryState=OFF",
      "reason=NOT_ENABLED_OR_NO_EPOCH",
      "version=9.9.9",
      "features=status,on,off,review,report",
      "note=git baseline is confirmed at ON; /justice-review shows the existing V1 review log summary",
      STRICT_LINE,
      expect.stringMatching(/^observation: /),
    ]);
  });

  it("identity failure keeps rpc", async () => {
    const failing = createObservationIdentity({
      randomBytes: () => {
        throw new Error("no entropy");
      },
      hmacKey: null,
    });
    const t = await boot({ identity: failing });
    expect(t.rpc.execute).toBeDefined();
    await t.run("justice-on", "s1");
    expect(t.outcomes.at(-1)).toBe("OK");
    expect(lineOf(t.last(), "observation:")).toBe(
      "observation: instance=UNKNOWN location=UNKNOWN session=UNKNOWN epoch=1",
    );
  });

  it("diagnostic formatter failure", async () => {
    const t = await boot();
    await t.run("justice-on", "s1");
    vi.spyOn(t.sessions, "continuity").mockReturnValue({ bogus: true } as never);
    await t.run("justice-status", "s1");
    expect(t.outcomes.at(-1)).toBe("OK");
    expect(lineOf(t.last(), "continuity=")).toBe("continuity=UNKNOWN");
    expect(t.last()).toContain(STRICT_LINE);
  });

  it("continuity throwing keeps outcome OK", async () => {
    const t = await boot();
    vi.spyOn(t.sessions, "continuity").mockImplementation(() => {
      throw new Error("sk-live boom");
    });
    await t.run("justice-status", "s1");
    expect(t.outcomes.at(-1)).toBe("OK");
    expect(lineOf(t.last(), "continuity=")).toBe("continuity=UNKNOWN");
    expect(lineOf(t.last(), "observation:")).toBe(
      "observation: instance=UNKNOWN location=UNKNOWN session=UNKNOWN epoch=NONE",
    );
    expect(t.last()).not.toContain("boom");
  });

  it("never echoes raw session id or directory", async () => {
    const t = await boot({ directory: "/home/user/secret" });
    for (const cmd of ["justice-on", "justice-status", "justice-report", "justice-off", "justice-status"]) {
      await t.run(cmd, "ses_sk-live-XYZ");
      expect(t.last()).not.toContain("sk-live");
      expect(t.last()).not.toContain("/home/user");
    }
  });

  it("output allowlist and size", async () => {
    const t = await boot();
    const checkBlock = (lines: string[]): void => {
      for (const l of lines) {
        expect(l.length).toBeLessThanOrEqual(320);
        const ok =
          OBSERVATION_LINE_PATTERN.test(l) ||
          CONTINUITY_LINE_PATTERN.test(l) ||
          l === `note=${NO_EPOCH_NOTE}` ||
          MOVEMENT_LINE_PATTERN.test(l) ||
          l === MOVEMENT_NOTE_NONE ||
          l === `next=${NEXT_TEXT}`;
        expect(ok).toBe(true);
      }
    };
    await t.run("justice-status", "s1");
    const block = after(t.last()).filter((l) => !l.startsWith("delegation"));
    expect(block.length).toBeLessThanOrEqual(4);
    checkBlock(block);
    await t.run("justice-on", "s1");
    await t.run("justice-status", "s1");
    const b2 = after(t.last()).filter((l) => !l.startsWith("delegation"));
    expect(b2.length).toBeLessThanOrEqual(6);
    checkBlock(b2);
  });
});

describe("STATUS Delegation block", () => {
  const STRICT_LINE = "strictAssurance=OFF (Strict Assurance=OFF; separate from Daily Advisory)";
  const diag = (over: Partial<DelegationDiagnostics> = {}): DelegationDiagnostics =>
    Object.freeze({
      config: "ENABLED",
      registration: "REGISTERED",
      skillAdd: "ADDED",
      skillTransform: "COMPLETED",
      aggregation: "OK",
      map: null,
      evictedSessions: 0,
      ...over,
    }) as DelegationDiagnostics;
  const tail = (text: string): string[] => text.split("\n").slice(text.split("\n").indexOf(STRICT_LINE) + 1);
  async function boot(opts: Parameters<typeof setup>[0] = {}): Promise<Harness> {
    const t = setup(opts);
    await registerAdvisoryService(t.context, t.deps);
    return t;
  }

  it("appends the six Delegation lines after the Daily block", async () => {
    const d = diag();
    const t = await boot({ delegationDiagnostics: () => d });
    await t.run("justice-on", "s1");
    await t.run("justice-status", "s1");
    const lines = t.last().split("\n");
    const expected = formatDelegationDiagnostics(d);
    expect(expected).toHaveLength(6);
    expect(lines.slice(-6)).toEqual([...expected]);
    const continuityIdx = lines.findIndex((l) => l.startsWith("continuity="));
    expect(continuityIdx).toBeGreaterThan(-1);
    expect(continuityIdx).toBeLessThan(lines.length - 6);
    for (const l of lines.slice(-6)) expect(DELEGATION_LINE_PATTERNS.some((p) => p.test(l))).toBe(true);
  });

  it("Daily STATUS ends with the six fixed Delegation lines", async () => {
    const NOTE =
      "delegation.note=Counts cover only verified root requests while this session's record is retained; not cumulative since instance start; a context addition is not provider delivery.";
    const PROVIDER = "delegation.provider=NOT_VERIFIABLE subagent=NOT_OBSERVED";
    const linked = diag({
      map: Object.freeze({
        since: "2026-12-18T00:00:00Z",
        injected: 1,
        suppressed: Object.freeze({}),
        projectRoot: "LINKED_WORKTREE",
      }) as DelegationDiagnostics["map"],
    });
    const t = await boot({ delegationDiagnostics: () => linked });
    await t.run("justice-on", "s1");
    await t.run("justice-status", "s1");
    expect(t.last().split("\n").slice(-6)).toEqual([
      "delegation: config=ENABLED registration=REGISTERED",
      "delegation.policySkill: add=ADDED transform=COMPLETED load=NOT_OBSERVED",
      "delegation.map: since=2026-12-18T00:00:00Z injected=1 suppressed=NONE evictedSessions=0",
      "delegation.projectRoot: LINKED_WORKTREE",
      NOTE,
      PROVIDER,
    ]);
    const unobserved = await boot({ delegationDiagnostics: () => diag() });
    await unobserved.run("justice-status", "s1");
    expect(unobserved.last().split("\n").slice(-6)).toEqual([
      "delegation: config=ENABLED registration=REGISTERED",
      "delegation.policySkill: add=ADDED transform=COMPLETED load=NOT_OBSERVED",
      "delegation.map: map=NOT_OBSERVED_IN_THIS_INSTANCE evictedSessions=0",
      "delegation.projectRoot: UNKNOWN",
      NOTE,
      PROVIDER,
    ]);
  });

  it("prints delegation: UNKNOWN when no getter is supplied", async () => {
    const t = await boot();
    await t.run("justice-status", "s1");
    expect(t.last().split("\n").slice(-1)).toEqual(["delegation: UNKNOWN"]);
    expect(t.last().split("\n").filter((l) => l.startsWith("delegation"))).toHaveLength(1);
  });

  it("status survives delegation getter failure", async () => {
    let fail = false;
    const t = await boot({
      delegationDiagnostics: () => {
        if (fail) throw new Error("boom /home/secret");
        return diag();
      },
    });
    await t.run("justice-on", "s1");
    await t.run("justice-status", "s1");
    const baseline = t.last().split("\n").slice(0, -6);
    fail = true;
    await t.run("justice-status", "s1");
    const lines = t.last().split("\n");
    expect(t.outcomes[t.outcomes.length - 1]).toBe("OK");
    expect(lines.slice(-1)).toEqual(["delegation: UNKNOWN"]);
    expect(lines.filter((l) => l.startsWith("delegation"))).toHaveLength(1);
    expect(lines.slice(0, -1)).toEqual(baseline);
    expect(t.last()).not.toContain("/home/secret");
  });

  it("treats an undefined result as UNKNOWN", async () => {
    const t = await boot({ delegationDiagnostics: () => undefined });
    await t.run("justice-status", "s1");
    expect(t.last().split("\n").slice(-1)).toEqual(["delegation: UNKNOWN"]);
  });

  it("is independent of Daily state", async () => {
    const d = diag();
    const t = await boot({ delegationDiagnostics: () => d });
    await t.run("justice-status", "s1");
    const off = t.last().split("\n").slice(-6);
    expect(off).toEqual([...formatDelegationDiagnostics(d)]);
    await t.run("justice-on", "s1");
    await t.run("justice-status", "s1");
    expect(t.last().split("\n").slice(-6)).toEqual(off);
    await t.run("justice-off", "s1");
    await t.run("justice-status", "s1");
    expect(t.last().split("\n").slice(-6)).toEqual(off);
  });

  it("a getter failure does not change the Daily continuity line", async () => {
    const good = await boot({ delegationDiagnostics: () => diag() });
    const bad = await boot({
      delegationDiagnostics: () => {
        throw new Error("x");
      },
    });
    for (const t of [good, bad]) {
      await t.run("justice-on", "s1");
      await t.run("justice-status", "s1");
    }
    const c = (t: Harness): string => t.last().split("\n").find((l) => l.startsWith("continuity=")) ?? "";
    expect(c(bad)).toBe(c(good));
    expect(c(bad)).toMatch(/^continuity=ACTIVE/);
  });

  it("keeps the total additional output within 11 lines and 2000 chars", async () => {
    const t = await boot({
      delegationDiagnostics: () =>
        diag({
          map: {
            since: "2026-01-02T03:04:05Z",
            injected: 123456,
            suppressed: { CONFIG_UNAVAILABLE: 9, MODEL_CONFIG_INVALID: 9, AGENT_LIST_UNAVAILABLE: 9, MAP_BUILD_FAILED: 9, DISPOSED_BEFORE_ADD: 9, MARKER_RACE: 9, ERROR: 9 },
          } as DelegationDiagnostics["map"],
          evictedSessions: 4096,
        }),
    });
    await t.run("justice-on", "s1");
    await t.run("justice-status", "s1");
    const extra = tail(t.last());
    expect(extra.length).toBeLessThanOrEqual(11);
    expect(extra.join("\n").length).toBeLessThanOrEqual(2000);
  });
});
