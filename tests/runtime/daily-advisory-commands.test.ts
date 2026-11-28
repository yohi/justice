import { describe, expect, it, vi } from "vitest";
import { createAdvisorySessions } from "../../src/runtime/daily-advisory-session";
import {
  registerAdvisoryCommands,
  type AdvisoryCommandContext,
  type AdvisoryCommandDefinition,
} from "../../src/runtime/daily-advisory-commands";
import type { AdvisoryGitPort, GitSnapshot } from "../../src/runtime/daily-advisory-report";

function git(files: Record<string, string>): GitSnapshot {
  return { state: "OK", head: "head", files: new Map(Object.entries(files)), unsafeDropped: 0 };
}

function setup(
  options: {
    baseline?: GitSnapshot;
    now?: GitSnapshot;
    plan?: string | null;
    existing?: readonly { readonly name: string }[];
    listResponse?: unknown;
  } = {},
) {
  const sessions = createAdvisorySessions();
  const baseline = options.baseline ?? git({});
  const now = options.now ?? git({});
  const readPlan = vi.fn(async (_path: string): Promise<string | null> => options.plan ?? null);
  const show = vi.fn(async (_sessionId: string, _text: string): Promise<void> => undefined);
  const snapshot = vi.fn(async (_signal: AbortSignal): Promise<GitSnapshot> => now);
  const readPlanFile = vi.fn(async (_path: string, _signal: AbortSignal): Promise<string | null> => null);
  const gitPort: AdvisoryGitPort = { snapshot, readPlanFile };
  const definitions: AdvisoryCommandDefinition[] = [];
  let before: ((input: unknown) => void) | undefined;
  let after: ((input: unknown) => void) | undefined;
  const disposals: string[] = [];
  const context: AdvisoryCommandContext = {
    command: {
      list: async () => options.listResponse ?? options.existing ?? [],
      transform: async (callback) => {
        callback({ add: (definition) => definitions.push(definition) });
        return { dispose: async () => disposals.push("commands") };
      },
    },
    tool: {
      hook: async (name, callback) => {
        if (name === "execute.before") before = callback;
        else after = callback;
        return { dispose: async () => disposals.push(name) };
      },
    },
  };
  const registration = registerAdvisoryCommands(context, {
    sessions,
    git: gitPort,
    show,
    readPlan,
    version: "test-version",
    reviewSummary: async () => "review summary",
    strictState: "OFF",
    baseline,
  });
  return {
    context,
    registration,
    sessions,
    snapshot,
    readPlan,
    readPlanFile,
    show,
    definitions: () => definitions,
    before: () => before,
    after: () => after,
    disposals,
  };
}

describe("registerAdvisoryCommands", () => {
  it("reads exactly one touched plan and uses its scope in the report", async () => {
    const f = setup({
      baseline: git({ "src/a.ts": "old" }),
      now: git({
        "src/a.ts": "new",
        "docs/superpowers/plans/active.md": "Modify: src/a.ts",
      }),
      plan: "Modify: src/a.ts",
    });
    f.sessions.turnOn("s1", git({ "src/a.ts": "old" }));
    const registration = await f.registration;
    const report = f.definitions().find((command) => command.name === "justice-report");
    await report?.execute({ sessionID: "s1" });

    expect(f.readPlan).toHaveBeenCalledTimes(1);
    expect(f.readPlan).toHaveBeenCalledWith("docs/superpowers/plans/active.md");
    expect(f.show.mock.calls[0]?.[1]).toContain("scope=OUTSIDE_SCOPE");
    expect(f.show.mock.calls[0]?.[1]).toContain("reasons=NONE");
    await registration.dispose();
  });

  it.each([
    ["zero matching", git({ "src/a.ts": "new" }), 0],
    [
      "multiple matching",
      git({
        "docs/superpowers/plans/one.md": "Modify: src/a.ts",
        "docs/superpowers/plans/two.md": "Modify: src/a.ts",
      }),
      0,
    ],
  ])("does not read a plan for %s touched paths", async (_label, now, readCount) => {
    const f = setup({ now });
    f.sessions.turnOn("s1", git({}));
    const registration = await f.registration;
    await f.definitions().find((command) => command.name === "justice-report")?.execute({ sessionID: "s1" });

    expect(f.readPlan).toHaveBeenCalledTimes(readCount);
    expect(f.show.mock.calls[0]?.[1]).toContain("scope=UNKNOWN");
    await registration.dispose();
  });

  it("does not infer scope when the one candidate plan cannot be read", async () => {
    const f = setup({
      now: git({ "docs/superpowers/plans/active.md": "Modify: src/a.ts" }),
      plan: null,
    });
    f.sessions.turnOn("s1", git({}));
    const registration = await f.registration;
    await f.definitions().find((command) => command.name === "justice-report")?.execute({ sessionID: "s1" });

    expect(f.readPlan).toHaveBeenCalledTimes(1);
    expect(f.readPlan).toHaveBeenCalledWith("docs/superpowers/plans/active.md");
    expect(f.show.mock.calls[0]?.[1]).toContain("scope=UNKNOWN");
    await registration.dispose();
  });

  it("reports an unavailable baseline in status with a safe reason code", async () => {
    const f = setup({ baseline: { state: "UNAVAILABLE", reason: "TOO_MANY_CHANGES" } });
    const registration = await f.registration;
    f.sessions.turnOn("s1", { state: "UNAVAILABLE", reason: "TOO_MANY_CHANGES" });

    await f.definitions().find((command) => command.name === "justice-status")?.execute({ sessionID: "s1" });

    expect(f.show.mock.calls.at(-1)?.[1]).toContain("Daily Advisory: UNAVAILABLE");
    expect(f.show.mock.calls.at(-1)?.[1]).toContain("reason=GIT_UNAVAILABLE");
    await registration.dispose();
  });

  it("still shows a report with unknown scope when an injected plan reader rejects", async () => {
    const f = setup({
      now: git({ "docs/superpowers/plans/active.md": "Modify: src/a.ts" }),
    });
    f.readPlan.mockRejectedValueOnce(new Error("reader failed"));
    f.sessions.turnOn("s1", git({}));
    const registration = await f.registration;

    await f.definitions().find((command) => command.name === "justice-report")?.execute({ sessionID: "s1" });

    expect(f.show.mock.calls.at(-1)?.[1]).toContain("scope=UNKNOWN");
    expect(f.show.mock.calls.at(-1)?.[1]).not.toContain("Daily Advisory unavailable.");
    await registration.dispose();
  });

  it("skips pre-existing commands but still registers the remaining definitions", async () => {
    const f = setup({ existing: [{ name: "justice-on" }] });
    const registration = await f.registration;

    expect(f.definitions().map(({ name }) => name)).toEqual([
      "justice-off",
      "justice-status",
      "justice-report",
      "justice-review",
    ]);
    await registration.dispose();
  });

  it("rejects an unparseable command list without registering commands or hooks", async () => {
    const f = setup({ listResponse: { data: null } });

    await expect(f.registration).rejects.toThrow("Daily Advisory command registration unavailable");

    expect(f.definitions()).toEqual([]);
    expect(f.before()).toBeUndefined();
    expect(f.after()).toBeUndefined();
  });

  it("does not let a stale justice-on finish after justice-off", async () => {
    const f = setup();
    let resolveSnapshot!: (snapshot: GitSnapshot) => void;
    f.snapshot.mockImplementationOnce(
      () => new Promise<GitSnapshot>((resolve) => {
        resolveSnapshot = resolve;
      }),
    );
    const registration = await f.registration;
    const on = f.definitions().find((command) => command.name === "justice-on");
    const off = f.definitions().find((command) => command.name === "justice-off");
    if (on === undefined || off === undefined) throw new Error("commands not registered");

    const pendingOn = on.execute({ sessionID: "s1" });
    await off.execute({ sessionID: "s1" });
    resolveSnapshot(git({ stale: "baseline" }));
    await pendingOn;

    expect(f.sessions.isOn("s1")).toBe(false);
    await registration.dispose();
  });

  it("invalidates the baseline when files change across activation", async () => {
    const f = setup();
    f.snapshot
      .mockResolvedValueOnce(git({ "src/a.ts": "before-activation" }))
      .mockResolvedValueOnce(git({ "src/a.ts": "changed-before-activation" }));
    const registration = await f.registration;
    const on = f.definitions().find((command) => command.name === "justice-on");
    const status = f.definitions().find((command) => command.name === "justice-status");
    if (on === undefined || status === undefined) throw new Error("commands not registered");

    await on.execute({ sessionID: "s1" });
    await status.execute({ sessionID: "s1" });

    expect(f.snapshot).toHaveBeenCalledTimes(2);
    expect(f.show.mock.calls.at(-1)?.[1]).toContain("Daily Advisory: UNAVAILABLE");
    await registration.dispose();
  });

  it("invalidates the baseline when activation confirmation fails", async () => {
    const f = setup();
    f.snapshot
      .mockResolvedValueOnce(git({ "src/a.ts": "before-activation" }))
      .mockRejectedValueOnce(new Error("snapshot failed"));
    const registration = await f.registration;
    const on = f.definitions().find((command) => command.name === "justice-on");
    const status = f.definitions().find((command) => command.name === "justice-status");
    if (on === undefined || status === undefined) throw new Error("commands not registered");

    await on.execute({ sessionID: "s1" });
    await status.execute({ sessionID: "s1" });

    expect(f.show.mock.calls.at(-1)?.[1]).toContain("Daily Advisory: UNAVAILABLE");
    await registration.dispose();
  });

  it("keeps the newest justice-on baseline when an older snapshot completes last", async () => {
    const f = setup();
    let resolveFirst!: (snapshot: GitSnapshot) => void;
    f.snapshot
      .mockImplementationOnce(
        () => new Promise<GitSnapshot>((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockResolvedValueOnce(git({ newest: "baseline" }))
      .mockResolvedValueOnce(git({ newest: "baseline" }));
    const registration = await f.registration;
    const on = f.definitions().find((command) => command.name === "justice-on");
    if (on === undefined) throw new Error("justice-on not registered");

    const first = on.execute({ sessionID: "s1" });
    await on.execute({ sessionID: "s1" });
    resolveFirst(git({ stale: "baseline" }));
    await first;

    const baseline = f.sessions.snapshot("s1")?.baseline as
      | { readonly files: ReadonlyMap<string, string> }
      | undefined;
    expect(baseline?.files.has("newest")).toBe(true);
    expect(baseline?.files.has("stale")).toBe(false);
    await registration.dispose();
  });

  it("suppresses a report when its session epoch changed during Git snapshot", async () => {
    const f = setup();
    let resolveSnapshot!: (snapshot: GitSnapshot) => void;
    f.snapshot.mockImplementationOnce(
      () => new Promise<GitSnapshot>((resolve) => {
        resolveSnapshot = resolve;
      }),
    );
    f.sessions.turnOn("s1", git({}));
    const registration = await f.registration;
    const report = f.definitions().find((command) => command.name === "justice-report");
    if (report === undefined) throw new Error("justice-report not registered");

    const pendingReport = report.execute({ sessionID: "s1" });
    f.sessions.turnOff("s1");
    f.sessions.turnOn("s1", git({ newer: "epoch" }));
    resolveSnapshot(git({ "src/a.ts": "changed" }));
    await pendingReport;

    expect(f.show).not.toHaveBeenCalled();
    await registration.dispose();
  });

  it("uses foreign activity observed during Git snapshot for the report", async () => {
    const f = setup();
    let resolveSnapshot!: (snapshot: GitSnapshot) => void;
    f.snapshot.mockImplementationOnce(
      () => new Promise<GitSnapshot>((resolve) => {
        resolveSnapshot = resolve;
      }),
    );
    f.sessions.turnOn("s1", git({}));
    const registration = await f.registration;
    const report = f.definitions().find((command) => command.name === "justice-report");
    if (report === undefined) throw new Error("justice-report not registered");

    const pendingReport = report.execute({ sessionID: "s1" });
    f.sessions.observe({ sessionID: "other", tool: "shell", id: "foreign" }, "BEFORE");
    resolveSnapshot(git({ "src/a.ts": "changed" }));
    await pendingReport;

    expect(f.show.mock.calls.at(-1)?.[1]).toContain("changeSet=UNKNOWN");
    expect(f.show.mock.calls.at(-1)?.[1]).toContain("FOREIGN_ACTIVITY");
    await registration.dispose();
  });

  it("observes hooks, provides status/review output, and disposes registrations", async () => {
    const f = setup();
    const registration = await f.registration;
    f.sessions.turnOn("s1", git({}));
    f.before()?.({ sessionID: "s1", tool: "shell", id: "call-1", input: { command: "vitest" } });
    f.after()?.({
      sessionID: "s1",
      tool: "shell",
      id: "call-1",
      input: { command: "vitest" },
      status: "completed",
      result: { metadata: { exitCode: 0 } },
    });
    expect(f.sessions.snapshot("s1")?.events[0]).toMatchObject({ kind: "TEST", outcome: "UNKNOWN" });

    await f.definitions().find((command) => command.name === "justice-status")?.execute({ sessionID: "s1" });
    expect(f.show.mock.calls.at(-1)?.[1]).toContain("test-version");
    await f.definitions().find((command) => command.name === "justice-review")?.execute({ sessionID: "s1" });
    expect(f.show.mock.calls.at(-1)?.[1]).toBe("review summary");

    await registration.dispose();
    expect(f.disposals).toEqual(["execute.after", "execute.before", "commands"]);
  });
});
