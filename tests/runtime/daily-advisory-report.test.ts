import { extractPlanStructure } from "../../src/core/daily-advisory/classify";
import { extractPlanTasks } from "../../src/core/daily-advisory/plan-tasks";
import { EMPTY_REVIEW_EVIDENCE } from "../../src/core/daily-advisory/gap";
import { describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildAdvisoryReport,
  computeTouchedPaths,
  PLAN_PATH_REGEX,
  createAdvisoryGitPort,
  formatAdvisoryReport,
  type AdvisoryFileReader,
  type AdvisoryGitRunner,
  type GitSnapshot,
} from "../../src/runtime/daily-advisory-report";
import {
  createAdvisorySessions,
  type AdvisoryEvent,
  type EpochSnapshot,
} from "../../src/runtime/daily-advisory-session";

type TestGitSnapshot = Extract<GitSnapshot, { state: "OK" }> & { worktreeRoot?: string };

function git(
  head: string,
  files: Record<string, string>,
  unsafeDropped = 0,
  worktreeRoot?: string,
): TestGitSnapshot {
  return {
    state: "OK",
    head,
    files: new Map(Object.entries(files)),
    unsafeDropped,
    ...(worktreeRoot === undefined ? {} : { worktreeRoot }),
  };
}

describe("computeTouchedPaths", () => {
  it("returns sorted changed, added, and removed paths", () => {
    expect(
      computeTouchedPaths(
        git("h1", { "same.ts": "same", "changed.ts": "old", "removed.ts": "old" }),
        git("h1", { "same.ts": "same", "changed.ts": "new", "added.ts": "new" }),
      ),
    ).toEqual(["added.ts", "changed.ts", "removed.ts"]);
  });

  it("returns null when either snapshot is unavailable", () => {
    expect(computeTouchedPaths({ state: "UNAVAILABLE" }, git("h1", {}))).toBeNull();
    expect(computeTouchedPaths(git("h1", {}), { state: "UNAVAILABLE" })).toBeNull();
  });
});

function snap(over: Partial<EpochSnapshot> & { baseline?: unknown } = {}): EpochSnapshot {
  return {
    sessionId: "s",
    epoch: 1,
    events: [],
    truncated: false,
    foreignActivity: false,
    otherOnSessions: false,
    planReads: [],
    planObservationIncomplete: false,
    baseline: git("h1", {}),
    reviews: EMPTY_REVIEW_EVIDENCE,
    ...over,
  };
}

const testEv = (
  outcome: AdvisoryEvent["outcome"],
  callId = "t",
  reason?: AdvisoryEvent["reason"],
): AdvisoryEvent => ({
  callId,
  tool: "shell",
  kind: "TEST",
  outcome,
  ...(reason === undefined ? {} : { reason }),
});

describe("buildAdvisoryReport", () => {
  it("null snapshot -> NOT_OBSERVED", () => {
    const r = buildAdvisoryReport(null, git("h1", {}), null);
    expect(r.state).toBe("NOT_OBSERVED");
    expect(r.reasons).toContain("NOT_ENABLED_OR_NO_EPOCH");
    expect(r.scope).toBe("UNKNOWN");
  });

  it("carries fixed boundary fields", () => {
    const r = buildAdvisoryReport(snap(), git("h1", {}), null);
    expect(r).toMatchObject({
      schemaVersion: "justice-daily-advisory-report-v3",
      advisoryOnly: true,
      trustLevel: "OBSERVED",
      formalVerdict: "UNKNOWN",
      ownerAuthorityStatus: "NOT_PROVEN",
      coverageCompleteness: "NOT_ESTABLISHED",
      taskBoundary: "UNKNOWN",
    });
  });

  it("excludes same-hash pre-ON dirty file from touched but counts it", () => {
    const r = buildAdvisoryReport(
      snap({ baseline: git("h1", { "a.ts": "x" }) }),
      git("h1", { "a.ts": "x", "b.ts": "y" }),
      null,
    );
    expect(r.changeSet).toEqual({ attribution: "ATTRIBUTED", touchedCount: 1, preOnDirtyCount: 1 });
  });

  it("counts pre-ON dirty file with changed hash as touched", () => {
    const r = buildAdvisoryReport(
      snap({ baseline: git("h1", { "a.ts": "x" }) }),
      git("h1", { "a.ts": "z" }),
      null,
    );
    expect(r.changeSet.touchedCount).toBe(1);
    expect(r.changeSet.preOnDirtyCount).toBe(0);
  });

  it("counts a pre-ON dirty file that was reverted as touched", () => {
    const r = buildAdvisoryReport(
      snap({ baseline: git("h1", { "a.ts": "x" }) }),
      git("h1", {}),
      null,
    );
    expect(r.changeSet.touchedCount).toBe(1);
  });

  it("does not attribute matching incomplete file identities", () => {
    for (const incompleteHash of ["UNREADABLE", "TOO_LARGE:10:42", "NONFILE:DIRECTORY:42"]) {
      const incomplete = git("h1", { "large.bin": incompleteHash });
      const r = buildAdvisoryReport(
        snap({ baseline: incomplete }),
        git("h1", { "large.bin": incompleteHash }),
        ["large.bin"],
      );

      expect(r.changeSet.attribution).toBe("UNKNOWN");
      expect(r.scope).toBe("UNKNOWN");
      expect(r.reasons).toContain("UNHASHABLE_PATH");
    }
  });

  it("reports bounded partial changes without promoting whole-snapshot attribution", () => {
    const comparable = Object.fromEntries(
      Array.from({ length: 1_349 }, (_value, index) => [
        `src/file-${index}.ts`,
        index.toString(16).padStart(64, "0"),
      ]),
    );
    const baseline = { ...comparable, "backup/db.sqlite": "TOO_LARGE:27140096:42" };
    const now = {
      ...comparable,
      "backup/db.sqlite": "TOO_LARGE:27140096:42",
      "src/file-0.ts": "b".repeat(64),
    };

    const report = buildAdvisoryReport(
      snap({ baseline: git("h1", baseline, 0, "/repo") }),
      git("h1", now, 0, "/repo"),
      null,
    );

    expect(report.partialObservation).toEqual({
      comparisonState: "OBSERVED",
      comparablePaths: 1_349,
      observedChangedPaths: 1,
      baseline: {
        unhashableReasons: { TOO_LARGE: 1, UNREADABLE: 0, NONFILE: 0 },
      },
      now: {
        unhashableReasons: { TOO_LARGE: 1, UNREADABLE: 0, NONFILE: 0 },
      },
    });
    expect(report.changeSet.attribution).toBe("UNKNOWN");
    expect(report.scope).toBe("UNKNOWN");
    expect(report.reasons).not.toContain("NO_CHANGES_OBSERVED");
  });

  it("does not treat matching unhashable sentinels or sentinel transitions as unchanged content", () => {
    const matching = buildAdvisoryReport(
      snap({ baseline: git("h1", { "secret.bin": "TOO_LARGE:9000000:42" }, 0, "/repo") }),
      git("h1", { "secret.bin": "TOO_LARGE:9000000:42" }, 0, "/repo"),
      null,
    );
    const transitioned = buildAdvisoryReport(
      snap({ baseline: git("h1", { "secret.bin": "UNREADABLE" }, 0, "/repo") }),
      git("h1", { "secret.bin": "a".repeat(64) }, 0, "/repo"),
      null,
    );

    expect(matching.partialObservation?.comparablePaths).toBe(0);
    expect(matching.partialObservation?.observedChangedPaths).toBe(0);
    expect(matching.partialObservation?.baseline.unhashableReasons.TOO_LARGE).toBe(1);
    expect(transitioned.partialObservation?.comparablePaths).toBe(0);
    expect(transitioned.partialObservation?.observedChangedPaths).toBe(0);
    expect(transitioned.partialObservation?.baseline.unhashableReasons.UNREADABLE).toBe(1);
    expect(transitioned.partialObservation?.now.unhashableReasons.UNREADABLE).toBe(0);
    expect(transitioned.changeSet.attribution).toBe("UNKNOWN");
    expect(transitioned.scope).toBe("UNKNOWN");
  });

  it("formats partial counts and cap diagnostics without path identities", () => {
    const report = buildAdvisoryReport(
      snap({
        baseline: git("h1", {
          "private/db.sqlite": "TOO_LARGE:27140096:42",
          "src/change.ts": "a".repeat(64),
        }, 0, "/repo"),
      }),
      git("h1", {
        "private/db.sqlite": "TOO_LARGE:27140096:42",
        "src/change.ts": "b".repeat(64),
      }, 0, "/repo"),
      null,
    );
    const text = formatAdvisoryReport(report);

    expect(text).toContain("[PARTIAL-GIT-OBSERVATION] comparison=OBSERVED");
    expect(text).toContain("comparablePaths=1 observedChangedPaths=1");
    expect(text).toContain("baseline.unhashable=TOO_LARGE:1,UNREADABLE:0,NONFILE:0");
    expect(text).toContain("now.unhashable=TOO_LARGE:1,UNREADABLE:0,NONFILE:0");
    expect(text).not.toContain("private/db.sqlite");
    expect(text).not.toContain("src/change.ts");
    expect(text).not.toContain("/repo");
  });

  it("counts additions and removals while keeping changing non-file reasons uncomparable", () => {
    const baseline = git(
      "h1",
      {
        "src/changed.ts": "a".repeat(64),
        "src/removed.ts": "a".repeat(64),
        "backup/db.sqlite": "TOO_LARGE:27140096:42",
        "odd/item": "NONFILE:DIRECTORY:42",
      },
      0,
      "/repo",
    );
    const now = git(
      "h1",
      {
        "src/changed.ts": "b".repeat(64),
        "src/added.ts": "a".repeat(64),
        "backup/db.sqlite": "UNREADABLE",
        "odd/item": "NONFILE:OTHER:99",
      },
      0,
      "/repo",
    );

    const report = buildAdvisoryReport(
      snap({ truncated: true, baseline }),
      now,
      null,
    );

    expect(report.partialObservation).toMatchObject({
      comparisonState: "OBSERVED",
      comparablePaths: 3,
      observedChangedPaths: 3,
      baseline: {
        unhashableReasons: { TOO_LARGE: 1, UNREADABLE: 0, NONFILE: 1 },
      },
      now: {
        unhashableReasons: { TOO_LARGE: 0, UNREADABLE: 1, NONFILE: 1 },
      },
    });
    expect(report.reasons).toContain("UNHASHABLE_PATH");
    expect(report.reasons).toContain("BUFFER_TRUNCATED");
    expect(report.changeSet.attribution).toBe("UNKNOWN");
    expect(report.scope).toBe("UNKNOWN");
  });

  it("reports unavailable partial comparison when either snapshot exceeds the path cap", () => {
    const tooMany = {
      state: "UNAVAILABLE",
      reason: "TOO_MANY_CHANGES",
      diagnostics: { pathCount: 2_001, pathCountKind: "EXACT", maxFiles: 2_000 },
    } as const satisfies GitSnapshot;
    const baselineOverflow = buildAdvisoryReport(snap({ baseline: tooMany }), git("h1", {}), null);
    const currentOverflow = buildAdvisoryReport(snap(), tooMany, null);

    for (const report of [baselineOverflow, currentOverflow]) {
      expect(report.partialObservation?.comparisonState).toBe("UNAVAILABLE");
      expect(report.partialObservation?.comparablePaths).toBeUndefined();
      expect(report.partialObservation?.observedChangedPaths).toBeUndefined();
      expect(report.changeSet.attribution).toBe("UNKNOWN");
      expect(report.scope).toBe("UNKNOWN");
      expect(report.reasons).not.toContain("NO_CHANGES_OBSERVED");
    }
    expect(baselineOverflow.partialObservation?.baseline.pathCount).toEqual({
      count: 2_001,
      countKind: "EXACT",
      maxFiles: 2_000,
    });
    expect(currentOverflow.partialObservation?.now.pathCount).toEqual({
      count: 2_001,
      countKind: "EXACT",
      maxFiles: 2_000,
    });

    const mixedReasons = buildAdvisoryReport(
      snap({ baseline: git("h1", { "db.sqlite": "UNREADABLE" }, 0, "/repo") }),
      tooMany,
      null,
    );
    expect(mixedReasons.reasons).toContain("UNHASHABLE_PATH");
    expect(mixedReasons.reasons).toContain("TOO_MANY_CHANGES");
    expect(mixedReasons.changeSet.attribution).toBe("UNKNOWN");
  });

  it("distinguishes unknown unhashable counts from observed zero and nonzero counts", () => {
    const overflow: GitSnapshot = {
      state: "UNAVAILABLE",
      reason: "TOO_MANY_CHANGES",
      diagnostics: { pathCount: 2_001, pathCountKind: "EXACT", maxFiles: 2_000 },
    };
    const unhashable = git("h1", { "private/data.bin": "UNREADABLE" }, 0, "/repo");
    const empty = git("h1", {}, 0, "/repo");

    const baselineOverflow = buildAdvisoryReport(snap({ baseline: overflow }), empty, null);
    expect(baselineOverflow.partialObservation?.baseline.unhashableReasons).toBeNull();
    expect(baselineOverflow.partialObservation?.now.unhashableReasons).toEqual({
      TOO_LARGE: 0,
      UNREADABLE: 0,
      NONFILE: 0,
    });
    expect(formatAdvisoryReport(baselineOverflow)).toContain("baseline.unhashable=UNKNOWN");
    expect(formatAdvisoryReport(baselineOverflow)).toContain(
      "now.unhashable=TOO_LARGE:0,UNREADABLE:0,NONFILE:0",
    );

    const currentOverflow = buildAdvisoryReport(snap({ baseline: empty }), overflow, null);
    expect(currentOverflow.partialObservation?.baseline.unhashableReasons).toEqual({
      TOO_LARGE: 0,
      UNREADABLE: 0,
      NONFILE: 0,
    });
    expect(currentOverflow.partialObservation?.now.unhashableReasons).toBeNull();
    expect(formatAdvisoryReport(currentOverflow)).toContain("now.unhashable=UNKNOWN");

    const bothOverflow = buildAdvisoryReport(
      snap({ baseline: overflow }),
      overflow,
      null,
    );
    expect(bothOverflow.partialObservation?.baseline.unhashableReasons).toBeNull();
    expect(bothOverflow.partialObservation?.now.unhashableReasons).toBeNull();
    expect(formatAdvisoryReport(bothOverflow)).toContain("baseline.gitPathCount=2001");
    expect(formatAdvisoryReport(bothOverflow)).toContain("now.gitPathCount=2001");

    const unavailableVsUnhashable = buildAdvisoryReport(
      snap({ baseline: overflow }),
      unhashable,
      null,
    );
    expect(unavailableVsUnhashable.partialObservation?.baseline.unhashableReasons).toBeNull();
    expect(unavailableVsUnhashable.partialObservation?.now.unhashableReasons).toEqual({
      TOO_LARGE: 0,
      UNREADABLE: 1,
      NONFILE: 0,
    });
    expect(unavailableVsUnhashable.changeSet.attribution).toBe("UNKNOWN");
    expect(unavailableVsUnhashable.scope).toBe("UNKNOWN");
    expect(unavailableVsUnhashable.reasons).not.toContain("NO_CHANGES_OBSERVED");
    const formatted = formatAdvisoryReport(unavailableVsUnhashable);
    expect(formatted).not.toContain("private/data.bin");
    expect(formatted).not.toContain("/repo");
  });

  it("preserves independent reasons when partial comparison is blocked by a changed HEAD", () => {
    const report = buildAdvisoryReport(
      snap({
        truncated: true,
        baseline: git("h1", { "db.sqlite": "UNREADABLE" }, 0, "/repo"),
      }),
      git("h2", { "db.sqlite": "UNREADABLE" }, 0, "/repo"),
      ["src/a.ts"],
    );

    expect(report.partialObservation?.comparisonState).toBe("UNAVAILABLE");
    expect(report.partialObservation?.comparablePaths).toBeUndefined();
    expect(report.reasons).toContain("BUFFER_TRUNCATED");
    expect(report.reasons).toContain("HEAD_CHANGED");
    expect(report.reasons).toContain("UNHASHABLE_PATH");
    expect(report.changeSet.attribution).toBe("UNKNOWN");
    expect(report.scope).toBe("UNKNOWN");
    expect(report.reasons).not.toContain("NO_CHANGES_OBSERVED");
  });

  it("foreign activity / other sessions -> UNKNOWN attribution and scope", () => {
    for (const over of [{ foreignActivity: true }, { otherOnSessions: true }]) {
      const r = buildAdvisoryReport(snap(over), git("h1", { "a.ts": "x" }), ["a.ts"]);
      expect(r.changeSet.attribution).toBe("UNKNOWN");
      expect(r.scope).toBe("UNKNOWN");
    }
  });

  it("keeps attribution and scope UNKNOWN after overlapping session turns OFF", () => {
    const sessions = createAdvisorySessions();
    sessions.turnOn("a", git("h1", {}));
    sessions.turnOn("b", git("h1", {}));
    sessions.observe(
      { tool: "shell", sessionID: "b", id: "b-write", input: { command: "echo change" } },
      "BEFORE",
    );
    sessions.turnOff("b");
    const a = sessions.snapshot("a");

    const report = buildAdvisoryReport(a, git("h1", { "src/a.ts": "changed" }), ["src/a.ts"]);

    expect(a?.events).toEqual([]);
    expect(report.changeSet.attribution).toBe("UNKNOWN");
    expect(report.scope).toBe("UNKNOWN");
    expect(report.reasons).toContain("OTHER_SESSION_ON");
  });

  it("head change -> UNKNOWN attribution", () => {
    const r = buildAdvisoryReport(snap(), git("h2", { "a.ts": "x" }), ["a.ts"]);
    expect(r.changeSet.attribution).toBe("UNKNOWN");
    expect(r.reasons).toContain("HEAD_CHANGED");
  });

  it("unavailable git (now or baseline) -> UNKNOWN attribution", () => {
    const a = buildAdvisoryReport(snap(), { state: "UNAVAILABLE" }, null);
    expect(a.changeSet.attribution).toBe("UNKNOWN");
    expect(a.reasons).toContain("GIT_UNAVAILABLE");
    const b = buildAdvisoryReport(
      snap({ baseline: { state: "UNAVAILABLE" } }),
      git("h1", {}),
      null,
    );
    expect(b.changeSet.attribution).toBe("UNKNOWN");
  });

  it("does not expose an unknown reason from the current Git snapshot", () => {
    const report = buildAdvisoryReport(
      snap(),
      { state: "UNAVAILABLE", reason: "UNTRUSTED_REASON" } as unknown as GitSnapshot,
      null,
    );

    expect(report.reasons).toContain("GIT_UNAVAILABLE");
    expect(report.reasons).not.toContain("UNTRUSTED_REASON");
    expect(formatAdvisoryReport(report)).not.toContain("UNTRUSTED_REASON");
  });

  it("baseline narrowing failure -> UNKNOWN with BASELINE_UNAVAILABLE", () => {
    for (const baseline of [
      undefined,
      null,
      5,
      { head: "h1" },
      { state: "OK", head: 1, files: new Map() },
      { state: "OK", head: "h1", files: {} },
    ]) {
      const r = buildAdvisoryReport(snap({ baseline }), git("h1", {}), null);
      expect(r.changeSet.attribution).toBe("UNKNOWN");
      expect(r.reasons).toContain("BASELINE_UNAVAILABLE");
    }
  });

  it("works with the session module's frozen read-only map view", () => {
    const s = createAdvisorySessions();
    s.turnOn("s", git("h1", { "a.ts": "x" }));
    const r = buildAdvisoryReport(s.snapshot("s"), git("h1", { "a.ts": "x", "b.ts": "y" }), null);
    expect(r.changeSet).toEqual({ attribution: "ATTRIBUTED", touchedCount: 1, preOnDirtyCount: 1 });
  });

  it("scope: no planScope never WITHIN_SCOPE", () => {
    const r = buildAdvisoryReport(snap(), git("h1", { "a.ts": "x" }), null);
    expect(r.changeSet.attribution).toBe("ATTRIBUTED");
    expect(r.scope).toBe("UNKNOWN");
  });

  it("scope: all touched inside planScope -> WITHIN_SCOPE", () => {
    const r = buildAdvisoryReport(snap(), git("h1", { "src/a.ts": "x" }), ["src/a.ts"]);
    expect(r.scope).toBe("WITHIN_SCOPE");
  });

  it("scope: out-of-plan touched file -> OUTSIDE_SCOPE", () => {
    const r = buildAdvisoryReport(snap(), git("h1", { "src/a.ts": "x", "z.ts": "y" }), [
      "src/a.ts",
    ]);
    expect(r.scope).toBe("OUTSIDE_SCOPE");
  });

  it("scope: zero touched is never vacuously WITHIN_SCOPE", () => {
    const a = buildAdvisoryReport(snap(), git("h1", {}), ["a.ts"]);
    expect(a.scope).toBe("UNKNOWN");
    expect(a.reasons).toContain("NO_CHANGES_OBSERVED");
    expect(buildAdvisoryReport(snap(), git("h1", {}), null).scope).toBe("UNKNOWN");
  });

  it("scope: empty planScope is UNKNOWN", () => {
    const r = buildAdvisoryReport(snap(), git("h1", { "a.ts": "x" }), []);
    expect(r.scope).toBe("UNKNOWN");
    expect(r.reasons).toContain("PLAN_SCOPE_UNAVAILABLE");
  });

  it("sentinels with different size/mtime are touched (no collision)", () => {
    const r = buildAdvisoryReport(
      snap({ baseline: git("h1", { big: "TOO_LARGE:9000000:1" }) }),
      git("h1", { big: "TOO_LARGE:9000001:2" }),
      null,
    );
    expect(r.changeSet.touchedCount).toBe(1);
  });

  it("UNREADABLE on either side -> UNKNOWN with UNHASHABLE_PATH", () => {
    const a = buildAdvisoryReport(snap(), git("h1", { "a.ts": "UNREADABLE" }), ["a.ts"]);
    expect(a.changeSet.attribution).toBe("UNKNOWN");
    expect(a.reasons).toContain("UNHASHABLE_PATH");
    const b = buildAdvisoryReport(
      snap({ baseline: git("h1", { "a.ts": "UNREADABLE" }) }),
      git("h1", {}),
      ["a.ts"],
    );
    expect(b.changeSet.attribution).toBe("UNKNOWN");
    expect(b.reasons).toContain("UNHASHABLE_PATH");
  });

  it("truncated buffer: scope still computed, redGreen UNKNOWN, state LIMITED", () => {
    const r = buildAdvisoryReport(
      snap({ truncated: true, events: [testEv("GREEN")] }),
      git("h1", { "src/a.ts": "x" }),
      ["src/a.ts"],
    );
    expect(r.state).toBe("LIMITED");
    expect(r.reasons).toContain("BUFFER_TRUNCATED");
    expect(r.redGreen.state).toBe("UNKNOWN");
    expect(r.scope).toBe("WITHIN_SCOPE");
    expect(r.changeSet.attribution).toBe("ATTRIBUTED");
  });

  it("invalid touched path -> CHANGESET_INVALID", () => {
    const r = buildAdvisoryReport(snap(), git("h1", { "a*b.ts": "x" }), ["a.ts"]);
    expect(r.changeSet.attribution).toBe("UNKNOWN");
    expect(r.reasons).toContain("CHANGESET_INVALID");
  });

  it("dropped unsafe paths -> UNKNOWN with UNSAFE_PATH_DROPPED", () => {
    const r = buildAdvisoryReport(snap(), git("h1", {}, 2), ["a.ts"]);
    expect(r.changeSet.attribution).toBe("UNKNOWN");
    expect(r.reasons).toContain("UNSAFE_PATH_DROPPED");
  });

  it("truncated -> LIMITED + BUFFER_TRUNCATED", () => {
    const r = buildAdvisoryReport(snap({ truncated: true }), git("h1", {}), null);
    expect(r.state).toBe("LIMITED");
    expect(r.reasons).toContain("BUFFER_TRUNCATED");
  });

  it("redGreen states", () => {
    expect(buildAdvisoryReport(snap(), git("h1", {}), null).redGreen).toEqual({
      red: 0,
      green: 0,
      executionErrors: 0,
      unknown: 0,
      state: "NOT_OBSERVED",
      sequence: [],
    });
    const ok = buildAdvisoryReport(
      snap({ events: [testEv("RED", "1"), testEv("GREEN", "2")] }),
      git("h1", {}),
      null,
    );
    expect(ok.redGreen).toEqual({
      red: 1,
      green: 1,
      executionErrors: 0,
      unknown: 0,
      state: "OBSERVED",
      sequence: ["RED", "GREEN"],
    });
    for (const o of ["UNKNOWN", null] as const) {
      const u = buildAdvisoryReport(snap({ events: [testEv(o)] }), git("h1", {}), null);
      expect(u.redGreen.state).toBe("UNKNOWN");
    }
  });

  it("is pure and idempotent", () => {
    const s = snap({ events: [testEv("GREEN")] });
    const now = git("h1", { "a.ts": "x" });
    const before = JSON.stringify([s, [...(now as { files: Map<string, string> }).files]]);
    const r1 = buildAdvisoryReport(s, now, ["a.ts"]);
    const r2 = buildAdvisoryReport(s, now, ["a.ts"]);
    expect(r2).toEqual(r1);
    expect(JSON.stringify([s, [...(now as { files: Map<string, string> }).files]])).toBe(before);
  });

  it.each([
    {
      name: "foreign activity",
      flags: { foreignActivity: true },
      reason: "FOREIGN_ACTIVITY",
    },
    {
      name: "another ON session",
      flags: { otherOnSessions: true },
      reason: "OTHER_SESSION_ON",
    },
  ])("evaluates Worktree Scope for comparable Git despite $name", ({ flags, reason }) => {
    const planPath = "docs/superpowers/plans/p.md";
    const baseline = git("h1", {}, 0, "/repo");
    const report = buildAdvisoryReport(
      snap({ baseline, ...flags }),
      git("h1", { "src/new.ts": "new" }, 0, "/repo"),
      ["src/**"],
      {
        planPath,
        planStructure: { create: ["src/new.ts"], modify: [], test: [], acCount: 0 },
      },
    );

    expect(report.gitWorktreeScope).toMatchObject({
      observationUnit: "GIT_WORKTREE",
      scope: { state: "EVALUATED", comparison: "WITHIN_SCOPE", changedPathCount: 1 },
      createEvidence: {
        state: "EVALUATED",
        deltaObservedPaths: ["src/new.ts"],
        noDeltaObservedPaths: [],
      },
    });
    expect(report.scope).toBe("UNKNOWN");
    expect(report.changeSet.attribution).toBe("UNKNOWN");
    expect(report.changeSet.touchedCount).toBe(1);
    expect(report.reasons).toEqual([reason]);
    expect(report.gap.map((entry) => entry.id)).toEqual(["GAP-01", "GAP-02", "GAP-03", "GAP-04", "GAP-05"]);
    expect(report.gap[1]).toMatchObject({
      classification: "UNKNOWN",
      reasonCode: "CHANGESET_NOT_ATTRIBUTED",
    });
    expect(report).toMatchObject({
      schemaVersion: "justice-daily-advisory-report-v3",
      advisoryOnly: true,
      formalVerdict: "UNKNOWN",
      ownerAuthorityStatus: "NOT_PROVEN",
      coverageCompleteness: "NOT_ESTABLISHED",
      taskBoundary: "UNKNOWN",
    });
  });

  it("keeps ordinary Session attribution and Scope when both comparisons agree", () => {
    const sessions = createAdvisorySessions();
    sessions.turnOn("s", git("h1", {}, 0, "/repo"));
    const report = buildAdvisoryReport(
      sessions.snapshot("s"),
      git("h1", { "src/new.ts": "new" }, 0, "/repo"),
      ["src/**"],
      {
        planPath: "docs/superpowers/plans/p.md",
        planStructure: { create: ["src/new.ts"], modify: [], test: [], acCount: 0 },
      },
    );

    expect(report.scope).toBe("WITHIN_SCOPE");
    expect(report.changeSet.attribution).toBe("ATTRIBUTED");
    expect(report.gitWorktreeScope?.scope).toMatchObject({
      state: "EVALUATED",
      comparison: "WITHIN_SCOPE",
    });
  });

  it("reports bounded outside Worktree paths without making an authorization claim", () => {
    const paths = Array.from({ length: 7 }, (_, index) => `outside/${index}.ts`);
    const nowFiles = Object.fromEntries(paths.map((path) => [path, "changed"]));
    const report = buildAdvisoryReport(
      snap({ baseline: git("h1", {}, 0, "/repo") }),
      git("h1", nowFiles, 0, "/repo"),
      ["src/**"],
      { planPath: "docs/superpowers/plans/p.md" },
    );

    expect(report.gitWorktreeScope?.scope).toEqual({
      state: "EVALUATED",
      comparison: "OUTSIDE_SCOPE",
      changedPathCount: 7,
      outsidePaths: [
        "outside/0.ts",
        "outside/1.ts",
        "outside/2.ts",
        "outside/3.ts",
        "outside/4.ts",
      ],
      outsidePathsOmitted: 2,
    });
    expect(report.formalVerdict).toBe("UNKNOWN");
    expect(report.advisoryOnly).toBe(true);
    expect(report.ownerAuthorityStatus).toBe("NOT_PROVEN");
  });

  it.each([
    {
      name: "an unavailable baseline",
      baseline: { state: "UNAVAILABLE" } as GitSnapshot,
      now: git("h1", {}, 0, "/repo"),
      reasonCode: "GIT_UNAVAILABLE",
    },
    {
      name: "an unavailable current snapshot",
      baseline: git("h1", {}, 0, "/repo"),
      now: { state: "UNAVAILABLE" } as GitSnapshot,
      reasonCode: "GIT_UNAVAILABLE",
    },
    {
      name: "a changed HEAD",
      baseline: git("h1", {}, 0, "/repo"),
      now: git("h2", { "src/new.ts": "new" }, 0, "/repo"),
      reasonCode: "HEAD_CHANGED",
    },
    {
      name: "a dropped unsafe path",
      baseline: git("h1", {}, 0, "/repo"),
      now: git("h1", {}, 1, "/repo"),
      reasonCode: "UNSAFE_PATH_DROPPED",
    },
    {
      name: "an unhashable path",
      baseline: git("h1", {}, 0, "/repo"),
      now: git("h1", { "src/new.ts": "UNREADABLE" }, 0, "/repo"),
      reasonCode: "UNHASHABLE_PATH",
    },
    {
      name: "an invalid path delta",
      baseline: git("h1", {}, 0, "/repo"),
      now: git("h1", { "src/bad*name.ts": "new" }, 0, "/repo"),
      reasonCode: "CHANGESET_INVALID",
    },
  ])("returns Worktree UNKNOWN for $name", ({ baseline, now, reasonCode }) => {
    const report = buildAdvisoryReport(snap({ baseline }), now, ["src/**"], {
      planPath: "docs/superpowers/plans/p.md",
      planStructure: { create: ["src/new.ts"], modify: [], test: [], acCount: 0 },
    });

    expect(report.gitWorktreeScope?.scope).toMatchObject({
      state: "UNKNOWN",
      comparison: "UNKNOWN",
      reasonCode,
    });
    expect(report.gitWorktreeScope?.createEvidence).toMatchObject({ state: "UNKNOWN", reasonCode });
  });

  it.each([
    {
      name: "a missing baseline root",
      baseline: git("h1", {}),
      now: git("h1", { "src/new.ts": "new" }, 0, "/repo"),
      reasonCode: "WORKTREE_IDENTITY_UNAVAILABLE",
    },
    {
      name: "a missing current root",
      baseline: git("h1", {}, 0, "/repo"),
      now: git("h1", { "src/new.ts": "new" }),
      reasonCode: "WORKTREE_IDENTITY_UNAVAILABLE",
    },
    {
      name: "a relative baseline root",
      baseline: git("h1", {}, 0, "repo"),
      now: git("h1", { "src/new.ts": "new" }, 0, "/repo"),
      reasonCode: "WORKTREE_IDENTITY_UNAVAILABLE",
    },
    {
      name: "a different current root",
      baseline: git("h1", {}, 0, "/repo"),
      now: git("h1", { "src/new.ts": "new" }, 0, "/other"),
      reasonCode: "WORKTREE_MISMATCH",
    },
  ])("returns Worktree UNKNOWN for $name without exposing a root", ({ baseline, now, reasonCode }) => {
    const report = buildAdvisoryReport(snap({ baseline }), now, ["src/**"], {
      planPath: "docs/superpowers/plans/p.md",
      planStructure: { create: ["src/new.ts"], modify: [], test: [], acCount: 0 },
    });

    expect(report.gitWorktreeScope?.scope).toMatchObject({
      state: "UNKNOWN",
      comparison: "UNKNOWN",
      reasonCode,
    });
    expect(JSON.stringify(report)).not.toContain("/repo");
    expect(JSON.stringify(report)).not.toContain("/other");
  });

  it("keeps pre-ON unchanged paths distinct from changed, removed, and added path deltas", () => {
    const report = buildAdvisoryReport(
      snap({
        baseline: git(
          "h1",
          {
            "src/pre-on.ts": "same",
            "src/old-name.ts": "old",
            "src/restored.ts": "before",
          },
          0,
          "/repo",
        ),
      }),
      git(
        "h1",
        {
          "src/pre-on.ts": "same",
          "src/new-name.ts": "new",
          "src/restored.ts": "after",
        },
        0,
        "/repo",
      ),
      ["src/**"],
      {
        planPath: "docs/superpowers/plans/p.md",
        planStructure: {
          create: ["src/pre-on.ts", "src/old-name.ts", "src/new-name.ts", "src/restored.ts"],
          modify: [],
          test: [],
          acCount: 0,
        },
      },
    );

    expect(report.gitWorktreeScope?.createEvidence).toEqual({
      state: "EVALUATED",
      deltaObservedPaths: ["src/old-name.ts", "src/new-name.ts", "src/restored.ts"],
      deltaObservedPathsOmitted: 0,
      noDeltaObservedPaths: ["src/pre-on.ts"],
      noDeltaObservedPathsOmitted: 0,
    });
  });

  it("keeps GAP-02 UNKNOWN while separately reporting Create-path deltas", () => {
    const report = buildAdvisoryReport(
      snap({ foreignActivity: true, baseline: git("h1", {}, 0, "/repo") }),
      git("h1", { "src/new.ts": "new" }, 0, "/repo"),
      ["src/**"],
      {
        planPath: "docs/superpowers/plans/p.md",
        planStructure: { create: ["src/new.ts"], modify: [], test: [], acCount: 0 },
      },
    );

    expect(report.gap[1]).toMatchObject({
      id: "GAP-02",
      classification: "UNKNOWN",
      reasonCode: "CHANGESET_NOT_ATTRIBUTED",
    });
    expect(report.gitWorktreeScope?.createEvidence).toMatchObject({
      state: "EVALUATED",
      deltaObservedPaths: ["src/new.ts"],
    });
  });

  it("omits Worktree observations when there is no active epoch", () => {
    const report = buildAdvisoryReport(
      null,
      git("h1", { "src/new.ts": "new" }, 0, "/repo"),
      ["src/**"],
      {
        planPath: "docs/superpowers/plans/p.md",
        planStructure: { create: ["src/new.ts"], modify: [], test: [], acCount: 0 },
      },
    );

    expect(report).not.toHaveProperty("gitWorktreeScope");
  });
});

describe("test observation (RC4)", () => {
  it("distinguishes not observed from observed-with-unknown", () => {
    const none = buildAdvisoryReport(snap(), git("h1", {}), null);
    expect(none.testObservation).toBe("NOT_OBSERVED");
    const only = buildAdvisoryReport(snap({ events: [testEv("UNKNOWN", "1")] }), git("h1", {}), null);
    expect(only.testObservation).toBe("OBSERVED");
    expect(only.redGreen.state).toBe("UNKNOWN");
    expect(only.redGreen.unknown).toBe(1);
  });

  it("counts execution errors separately and keeps order", () => {
    const r = buildAdvisoryReport(
      snap({
        events: [
          testEv("RED", "1"),
          testEv("EXECUTION_ERROR", "2", "TEST_EXECUTION_ERROR"),
          testEv("GREEN", "3"),
          testEv("GREEN", "4"),
        ],
      }),
      git("h1", {}),
      null,
    );
    expect(r.redGreen).toEqual({
      red: 1,
      green: 2,
      executionErrors: 1,
      unknown: 0,
      state: "OBSERVED",
      sequence: ["RED", "EXECUTION_ERROR", "GREEN", "GREEN"],
    });
    expect(r.reasons).toContain("TEST_EXECUTION_ERROR");
  });

  it("execution errors alone do not establish RED/GREEN", () => {
    const r = buildAdvisoryReport(
      snap({ events: [testEv("EXECUTION_ERROR", "1", "TEST_EXECUTION_ERROR")] }),
      git("h1", {}),
      null,
    );
    expect(r.testObservation).toBe("OBSERVED");
    expect(r.redGreen.state).toBe("UNKNOWN");
  });

  it("surfaces fixed outcome reason codes and TEST_OUTCOME_UNKNOWN for unresolved runs", () => {
    const r = buildAdvisoryReport(
      snap({
        events: [
          testEv("UNKNOWN", "1", "TEST_COLLECTION_ERROR"),
          testEv("UNKNOWN", "2", "TEST_NOT_FINISHED"),
          testEv(null, "3"),
        ],
      }),
      git("h1", {}),
      null,
    );
    expect(r.reasons).toEqual(
      expect.arrayContaining([
        "TEST_COLLECTION_ERROR",
        "TEST_NOT_FINISHED",
        "TEST_OUTCOME_UNKNOWN",
      ]),
    );
    expect(r.redGreen.unknown).toBe(3);
  });

  it("bounds the sequence to the most recent entries", () => {
    const events = Array.from({ length: 40 }, (_, i) => testEv(i % 2 === 0 ? "RED" : "GREEN", `${i}`));
    const r = buildAdvisoryReport(snap({ events }), git("h1", {}), null);
    expect(r.redGreen.sequence).toHaveLength(16);
    expect(r.redGreen.red + r.redGreen.green).toBe(40);
  });

  it("ignores non-test events and unknown reason strings", () => {
    const r = buildAdvisoryReport(
      snap({
        events: [
          { callId: "o", tool: "shell", kind: "OTHER", outcome: "UNKNOWN" },
          testEv("UNKNOWN", "1", "UNTRUSTED" as never),
        ],
      }),
      git("h1", {}),
      null,
    );
    expect(r.redGreen.sequence).toEqual(["UNKNOWN"]);
    expect(r.reasons).not.toContain("UNTRUSTED" as never);
  });

  it("renders counts only when observed (not-observed is not zero)", () => {
    const none = formatAdvisoryReport(buildAdvisoryReport(snap(), git("h1", {}), null));
    expect(none).toContain("testObservation=NOT_OBSERVED");
    expect(none).toContain("redGreen=NOT_OBSERVED");
    expect(none).not.toMatch(/^red=/mu);
    const seen = formatAdvisoryReport(
      buildAdvisoryReport(
        snap({ events: [testEv("RED", "1"), testEv("GREEN", "2"), testEv("GREEN", "3")] }),
        git("h1", {}),
        null,
      ),
    );
    expect(seen).toContain("testObservation=OBSERVED");
    expect(seen).toContain("redGreen=OBSERVED");
    expect(seen).toContain("red=1");
    expect(seen).toContain("green=2");
    expect(seen).toContain("executionErrors=0");
    expect(seen).toContain("unknown=0");
    expect(seen).toContain("testSequence=RED>GREEN>GREEN");
  });
});

describe("plan observation options (F-003)", () => {
  const changed = git("h1", { "src/a.ts": "x" });
  it("incomplete observation keeps scope UNKNOWN with its own reason, without touching other data", () => {
    const r = buildAdvisoryReport(
      snap({ events: [testEv("GREEN", "1")] }),
      changed,
      ["src/a.ts"],
      { planIncomplete: true },
    );
    expect(r.scope).toBe("UNKNOWN");
    expect(r.reasons).toContain("PLAN_OBSERVATION_INCOMPLETE");
    expect(r.changeSet.attribution).toBe("ATTRIBUTED");
    expect(r.redGreen.green).toBe(1);
  });
  it("unresolved plan reads map to PLAN_SCOPE_UNAVAILABLE", () => {
    const r = buildAdvisoryReport(snap(), changed, ["src/a.ts"], { planUnresolved: true });
    expect(r.scope).toBe("UNKNOWN");
    expect(r.reasons).toContain("PLAN_SCOPE_UNAVAILABLE");
  });
  it("the plan file itself is the only path excluded from the comparison", () => {
    const now = git("h1", { "docs/superpowers/plans/p.md": "h", "src/a.ts": "x", "src/other.ts": "y" });
    const r = buildAdvisoryReport(snap(), now, ["src/a.ts"], {
      planPath: "docs/superpowers/plans/p.md",
    });
    expect(r.scope).toBe("OUTSIDE_SCOPE");
    expect(r.changeSet.touchedCount).toBe(3);
  });
});

describe("formatAdvisoryReport", () => {
  const worktreeRoot = "/private/justice-worktree-root";
  const planPath = "docs/superpowers/plans/current.md";
  const planStructure = {
    create: ["src/new.ts", "src/unchanged.ts"],
    modify: [],
    test: [],
    acCount: 0,
  };
  const worktreeReport = (
    baselineFiles: Record<string, string>,
    currentFiles: Record<string, string>,
    roots: readonly [string | undefined, string | undefined] = [worktreeRoot, worktreeRoot],
    snapshotOptions: Partial<EpochSnapshot> = {},
    createPaths: readonly string[] = planStructure.create,
  ): ReturnType<typeof buildAdvisoryReport> =>
    buildAdvisoryReport(
      snap({
        baseline: git("h1", baselineFiles, 0, roots[0]),
        ...snapshotOptions,
      }),
      git("h1", currentFiles, 0, roots[1]),
      ["src/**"],
      { planPath, planStructure: { ...planStructure, create: createPaths } },
    );

  it("renders boundary fields, wording and no paths", () => {
    const r = buildAdvisoryReport(
      snap({ truncated: true }),
      git("h1", { "secret/name.ts": "abc" }),
      ["secret/name.ts"],
    );
    const text = formatAdvisoryReport(r);
    expect(text).toContain("formalVerdict=UNKNOWN");
    expect(text).toContain("ownerAuthorityStatus=NOT_PROVEN");
    expect(text).toContain("coverageCompleteness=NOT_ESTABLISHED");
    expect(text).toContain("trustLevel=OBSERVED");
    expect(text).toContain("Advisory only");
    expect(text).toContain("BUFFER_TRUNCATED");
    expect(text).not.toContain("/home/");
    expect(text).not.toContain("secret");
    expect(formatAdvisoryReport(r)).toBe(text);
  });

  it("appends the Worktree section after the exact existing report text", () => {
    const report = worktreeReport({}, { "src/new.ts": "new" });
    const legacyReport = Object.fromEntries(
      Object.entries(report).filter(([key]) => key !== "gitWorktreeScope"),
    ) as typeof report;
    const legacyText = formatAdvisoryReport(legacyReport);
    const text = formatAdvisoryReport(report);

    expect(text.slice(0, legacyText.length)).toBe(legacyText);
    expect(text.slice(legacyText.length)).toMatch(/^\n\[GIT-WORKTREE-SCOPE\]\n/u);
    expect(text.match(/^\[GIT-WORKTREE-SCOPE\]$/gmu)).toHaveLength(1);
  });

  it("formats observed delta, no delta, and unknown comparison as distinct advisory states", () => {
    const observed = worktreeReport({}, { "src/new.ts": "new" });
    const noDelta = worktreeReport({ "src/unchanged.ts": "same" }, { "src/unchanged.ts": "same" });
    const unknown = worktreeReport({}, { "src/new.ts": "new" }, [undefined, worktreeRoot]);

    const observedText = formatAdvisoryReport(observed);
    const noDeltaText = formatAdvisoryReport(noDelta);
    const unknownText = formatAdvisoryReport(unknown);
    expect(observedText).toContain("scope.state=EVALUATED comparison=WITHIN_SCOPE changedPathCount=1");
    expect(noDeltaText).toContain("scope.state=EVALUATED comparison=NO_DELTA_OBSERVED changedPathCount=0");
    expect(unknownText).toContain("scope.state=UNKNOWN comparison=UNKNOWN reasonCode=WORKTREE_IDENTITY_UNAVAILABLE");
    expect(observedText).toContain("deltaObservedPathsOmitted=0");
    expect(observedText).toContain("noDeltaObservedPath=src/unchanged.ts");
    expect(observedText).toContain("noDeltaObservedPathsOmitted=0");
    for (const text of [observedText, noDeltaText, unknownText]) {
      expect(text).toContain(
        "limits=Git path-set comparison only; no Session/Task/Agent/person attribution; file existence, Task outcome, authorization, and verdict are not established.",
      );
      expect(text).not.toMatch(/file (?:is )?absent|task failed|authorization violation/iu);
    }
  });

  it("does not attribute Worktree paths to a Session, Task, Agent or person", () => {
    const report = worktreeReport({}, { "src/new.ts": "new" }, undefined, {
      foreignActivity: true,
    });
    const text = formatAdvisoryReport(report);
    const worktreeSection = text.slice(text.indexOf("[GIT-WORKTREE-SCOPE]"));

    expect(report.scope).toBe("UNKNOWN");
    expect(report.changeSet.attribution).toBe("UNKNOWN");
    expect(worktreeSection).toContain("no Session/Task/Agent/person attribution");
    expect(worktreeSection).not.toMatch(/\b(?:attributedTo|author|sessionId|taskId|agentId)=/iu);
  });

  it("does not render absolute Worktree roots", () => {
    const report = worktreeReport({}, { "src/new.ts": "new" });
    const text = formatAdvisoryReport(report);

    expect(text).toContain("src/new.ts");
    expect(text).not.toContain(worktreeRoot);
  });

  it("bounds each displayed Worktree path list and reports the omitted count", () => {
    const createPaths = Array.from({ length: 8 }, (_, i) => `src/new-${i}.ts`);
    const currentFiles = Object.fromEntries(createPaths.map((path) => [path, "changed"]));
    const report = worktreeReport({}, currentFiles, undefined, {}, createPaths);
    const text = formatAdvisoryReport(report);
    const worktreeSection = text.slice(text.indexOf("[GIT-WORKTREE-SCOPE]"));

    for (const path of createPaths.slice(0, 5)) expect(worktreeSection).toContain(`deltaObservedPath=${path}`);
    expect(worktreeSection).toContain("deltaObservedPathsOmitted=3");
    expect(worktreeSection).not.toContain(`deltaObservedPath=${createPaths[5]}`);
    expect(worktreeSection).toContain("noDeltaObservedPath=NONE");
    expect(worktreeSection).toContain("noDeltaObservedPathsOmitted=0");
  });
});

describe("createAdvisoryGitPort", () => {
  const signal = new AbortController().signal;
  const HEAD = "abc123def456abc123def456abc123def456abcd";
  const baseSnap = (): EpochSnapshot => snap({ baseline: git(HEAD, {}) });
  const porcelain = (...f: string[]): string => `${f.join("\0")}\0`;

  function runnerFor(
    status: string,
    head = "abc123def456abc123def456abc123def456abcd\n",
    calls: Array<{ args: ReadonlyArray<string>; opts: Record<string, unknown> }> = [],
    toplevel = "/repo",
  ): AdvisoryGitRunner {
    return (_file, args, opts) => {
      calls.push({ args, opts: opts as unknown as Record<string, unknown> });
      if (args.includes("--show-toplevel")) return Promise.resolve(`${toplevel}\n`);
      if (args.includes("rev-parse")) return Promise.resolve(head);
      return Promise.resolve(status);
    };
  }
  function runnerForStatuses(statuses: readonly string[]): AdvisoryGitRunner {
    let statusIndex = 0;
    return (_file, args) => {
      if (args.includes("--show-toplevel")) return Promise.resolve("/repo\n");
      if (args.includes("rev-parse")) return Promise.resolve(`${HEAD}\n`);
      if (args.includes("status")) {
        const status = statuses[Math.min(statusIndex, statuses.length - 1)] ?? "";
        statusIndex += 1;
        return Promise.resolve(status);
      }
      return Promise.resolve("");
    };
  }
  const enoent = (): Error => Object.assign(new Error("enoent"), { code: "ENOENT" });
  const reader = (
    obj: Record<string, string | "DIR" | "LINK" | "ERR" | "BIG" | "OTHER">,
  ): AdvisoryFileReader => {
    const contents = new Map(Object.entries(obj));
    const keyOf = (p: string): string => p.slice(p.lastIndexOf("/") + 1);
    return {
      stat: (p): ReturnType<AdvisoryFileReader["stat"]> => {
        const c = contents.get(keyOf(p));
        if (c === undefined) return Promise.reject(enoent());
        if (c === "ERR") return Promise.reject(new Error("eacces"));
        const kind =
          c === "DIR" ? "DIRECTORY" : c === "LINK" ? "SYMLINK" : c === "OTHER" ? "OTHER" : "FILE";
        return Promise.resolve({
          kind,
          size: c === "BIG" ? 10_000_000_000 : 3,
          mtimeMs: 42,
          mode: 0o644,
        });
      },
      readlink: (p): Promise<string> => Promise.resolve(`target-of-${keyOf(p)}`),
      read: (p): Promise<Buffer> => {
        const c = contents.get(keyOf(p));
        return c === "ERR" || c === undefined
          ? Promise.reject(new Error("x"))
          : Promise.resolve(Buffer.from(c));
      },
    };
  };

  it("uses fixed args, scrubbed env, no shell, and hashes dirty files", async () => {
    const calls: Array<{ args: ReadonlyArray<string>; opts: Record<string, unknown> }> = [];
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerFor(
        porcelain(" M a.ts", "?? b.ts"),
        "abc123def456abc123def456abc123def456abcd\n",
        calls,
      ),
      reader: reader({ "a.ts": "AAA", "b.ts": "BBB" }),
    });
    const s = await port.snapshot(signal);
    expect(s.state).toBe("OK");
    if (s.state !== "OK") return;
    expect(s).toMatchObject({ worktreeRoot: "/repo" });
    expect(s.head).toBe("abc123def456abc123def456abc123def456abcd");
    expect([...s.files.keys()].sort()).toEqual(["a.ts", "b.ts"]);
    expect(s.files.get("a.ts")).toMatch(/^[0-9a-f]{64}$/);
    expect(s.files.get("a.ts")).not.toBe(s.files.get("b.ts"));
    const status = calls.find((c) => c.args.includes("status"));
    expect(status?.args).toEqual([
      "--no-optional-locks",
      "-c",
      "core.fsmonitor=false",
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
    ]);
    expect(status?.opts["cwd"]).toBe("/repo");
    const env = status?.opts["env"] as Record<string, string>;
    expect(env["GIT_OPTIONAL_LOCKS"]).toBe("0");
    expect(env["GIT_TERMINAL_PROMPT"]).toBe("0");
    expect(
      Object.keys(env)
        .filter((k) => k.startsWith("GIT_"))
        .sort(),
    ).toEqual(["GIT_CONFIG_NOSYSTEM", "GIT_OPTIONAL_LOCKS", "GIT_TERMINAL_PROMPT"]);
    expect(status?.opts["timeout"]).toBeTypeOf("number");
    expect(status?.opts["maxBuffer"]).toBeTypeOf("number");
  });

  it("hashes/sentinels every listed path: large, unreadable, absent, dir, special, symlink", async () => {
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerFor(
        porcelain("?? big.bin", "?? bad.txt", "?? d", "?? l", "?? o", " D gone.ts", "?? l2"),
      ),
      reader: reader({
        "big.bin": "BIG",
        "bad.txt": "ERR",
        d: "DIR",
        l: "LINK",
        o: "OTHER",
        l2: "LINK",
      }),
    });
    const s = await port.snapshot(signal);
    if (s.state !== "OK") throw new Error("expected OK");
    expect(s.files.get("big.bin")).toBe("TOO_LARGE:10000000000:42");
    expect(s.files.get("bad.txt")).toBe("UNREADABLE");
    expect(s.files.get("d")).toBe("NONFILE:DIRECTORY:42");
    expect(s.files.get("o")).toBe("NONFILE:OTHER:42");
    expect(s.files.get("gone.ts")).toBe("ABSENT");
    expect(s.files.get("l")).toMatch(/^[0-9a-f]{64}$/);
    expect(s.files.get("l")).not.toBe(s.files.get("l2"));
    expect(s.files.size).toBe(7);
  });

  it("records both destination and origin of a rename, origin only of R not C", async () => {
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerFor(
        porcelain(" R src/ok.ts", "secret/old.ts", " C src/copy.ts", "src/orig.ts"),
      ),
      reader: reader({ "ok.ts": "N", "copy.ts": "C" }),
    });
    const s = await port.snapshot(signal);
    if (s.state !== "OK") throw new Error("expected OK");
    expect([...s.files.keys()].sort()).toEqual(["secret/old.ts", "src/copy.ts", "src/ok.ts"]);
    expect(s.files.get("secret/old.ts")).toBe("ABSENT");
    const r = buildAdvisoryReport(baseSnap(), s, ["src/ok.ts"]);
    expect(r.scope).toBe("OUTSIDE_SCOPE");
  });

  it("new untracked symlink outside plan is touched -> OUTSIDE_SCOPE", async () => {
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerFor(porcelain("?? evil-link", "?? src/ok.ts")),
      reader: reader({ "evil-link": "LINK", "ok.ts": "o" }),
    });
    const s = await port.snapshot(signal);
    expect(buildAdvisoryReport(baseSnap(), s, ["src/ok.ts"]).scope).toBe("OUTSIDE_SCOPE");
  });

  it("total deadline exceeded -> UNAVAILABLE", async () => {
    let t = 0;
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerFor(porcelain("?? a.ts", "?? b.ts")),
      reader: reader({ "a.ts": "A", "b.ts": "B" }),
      clock: () => {
        t += 15_000;
        return t;
      },
    });
    expect(await port.snapshot(signal)).toEqual({ state: "UNAVAILABLE", reason: "GIT_TIMEOUT" });
  });

  it("manual abort during hashing stays unclassified", async () => {
    const controller = new AbortController();
    const baseReader = reader({ "a.ts": "A" });
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerFor(porcelain("?? a.ts")),
      reader: {
        ...baseReader,
        read: () => {
          controller.abort();
          return Promise.reject(new Error("manual abort"));
        },
      },
    });

    expect(await port.snapshot(controller.signal)).toEqual({ state: "UNAVAILABLE" });
  });

  it("manual abort during the final hash pass stays unclassified", async () => {
    const controller = new AbortController();
    const baseReader = reader({ "a.ts": "A" });
    let reads = 0;
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerFor(porcelain("?? a.ts")),
      reader: {
        ...baseReader,
        read: (path, maxBytes, signal) => {
          reads += 1;
          if (reads === 2) {
            controller.abort();
            return Promise.reject(new Error("manual abort during final hash pass"));
          }
          return baseReader.read(path, maxBytes, signal);
        },
      },
    });

    expect(await port.snapshot(controller.signal)).toEqual({ state: "UNAVAILABLE" });
  });

  it("drops unsafe paths and counts them", async () => {
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerFor(porcelain("?? ../evil", "?? /abs", "?? ok.ts")),
      reader: reader({ "ok.ts": "o" }),
    });
    const s = await port.snapshot(signal);
    if (s.state !== "OK") throw new Error("expected OK");
    expect([...s.files.keys()]).toEqual(["ok.ts"]);
    expect(s.unsafeDropped).toBe(2);
  });

  it("failure, abort and bad output -> UNAVAILABLE", async () => {
    const failing: AdvisoryGitRunner = () => Promise.reject(new Error("not a repo"));
    expect(
      await createAdvisoryGitPort("/x", { runner: failing, reader: reader({}) }).snapshot(signal),
    ).toEqual({ state: "UNAVAILABLE" });
    const ac = new AbortController();
    ac.abort();
    expect(
      await createAdvisoryGitPort("/x", { runner: runnerFor(""), reader: reader({}) }).snapshot(
        ac.signal,
      ),
    ).toEqual({ state: "UNAVAILABLE" });
    expect(
      await createAdvisoryGitPort("/x", {
        runner: runnerFor("", "not a sha!\n"),
        reader: reader({}),
      }).snapshot(signal),
    ).toEqual({ state: "UNAVAILABLE" });
  });

  it("hashes porcelain paths relative to the git toplevel when directory is a subdirectory", async () => {
    const seen: string[] = [];
    const base = reader({ "a.ts": "AAA" });
    const port = createAdvisoryGitPort("/repo/sub", {
      runner: runnerFor(porcelain(" M sub/a.ts"), `${HEAD}\n`, [], "/repo"),
      reader: {
        ...base,
        stat: (p) => {
          seen.push(p);
          return base.stat(p);
        },
      },
    });
    const s = await port.snapshot(signal);
    expect(s.state).toBe("OK");
    expect(seen).toEqual([
      "/repo/sub/a.ts",
      "/repo/sub/a.ts",
      "/repo/sub/a.ts",
      "/repo/sub/a.ts",
    ]);
  });

  it("returns UNAVAILABLE when the toplevel is not absolute", async () => {
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerFor("", `${HEAD}\n`, [], "rel"),
      reader: reader({}),
    });
    expect(await port.snapshot(signal)).toEqual({ state: "UNAVAILABLE" });
  });

  it("preserves trailing whitespace in the Git worktree name", async () => {
    const seen: string[] = [];
    const base = reader({ "a.ts": "AAA" });
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerFor(porcelain(" M a.ts"), `${HEAD}\n`, [], "/repo "),
      reader: {
        ...base,
        stat: (path) => {
          seen.push(path);
          return base.stat(path);
        },
      },
    });

    await port.snapshot(signal);

    expect(seen).toContain("/repo /a.ts");
  });

  it("returns UNAVAILABLE when an untracked path disappears during snapshot acquisition", async () => {
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerForStatuses([porcelain("?? vanishing.ts"), ""]),
      reader: reader({}),
    });

    expect(await port.snapshot(signal)).toEqual({ state: "UNAVAILABLE", reason: "SNAPSHOT_UNSTABLE" });
  });

  it("keeps a confirmed worktree deletion distinct from an untracked path disappearance", async () => {
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerForStatuses([porcelain(" D deleted.ts"), porcelain(" D deleted.ts")]),
      reader: reader({}),
    });

    const snapshot = await port.snapshot(signal);

    expect(snapshot.state).toBe("OK");
    if (snapshot.state === "OK") expect(snapshot.files.get("deleted.ts")).toBe("ABSENT");
  });

  it("returns UNAVAILABLE when status changes while dirty files are hashed", async () => {
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerForStatuses([porcelain(" M a.ts"), porcelain("?? a.ts")]),
      reader: reader({ "a.ts": "content" }),
    });

    expect(await port.snapshot(signal)).toEqual({ state: "UNAVAILABLE", reason: "SNAPSHOT_UNSTABLE" });
  });

  it("returns UNAVAILABLE when a dirty file changes during hashing without changing Git status", async () => {
    let statCalls = 0;
    const reader: AdvisoryFileReader = {
      stat: () => {
        statCalls += 1;
        return Promise.resolve({
          kind: "FILE",
          size: 7,
          mtimeMs: 42,
          ctimeMs: statCalls === 1 ? 42 : 43,
          mode: 0o644,
        });
      },
      readlink: () => Promise.resolve(""),
      read: () => Promise.resolve(Buffer.from("content")),
    };
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerForStatuses([porcelain(" M a.ts"), porcelain(" M a.ts")]),
      reader,
    });

    expect(await port.snapshot(signal)).toEqual({ state: "UNAVAILABLE", reason: "SNAPSHOT_UNSTABLE" });
  });

  it("returns UNAVAILABLE when a dirty file changes between baseline passes", async () => {
    let readCalls = 0;
    const reader: AdvisoryFileReader = {
      stat: () =>
        Promise.resolve({
          kind: "FILE",
          size: 7,
          mtimeMs: 42,
          ctimeMs: 42,
          mode: 0o644,
        }),
      readlink: () => Promise.resolve(""),
      read: () => {
        readCalls += 1;
        return Promise.resolve(Buffer.from(readCalls <= 1 ? "content" : "changed"));
      },
    };
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerForStatuses([porcelain(" M a.ts"), porcelain(" M a.ts")]),
      reader,
    });

    expect(await port.snapshot(signal)).toEqual({ state: "UNAVAILABLE", reason: "SNAPSHOT_UNSTABLE" });
  });

  it("returns UNAVAILABLE when the Git index differs from HEAD", async () => {
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerFor(porcelain("M  staged.ts")),
      reader: reader({ "staged.ts": "worktree" }),
    });
    expect(await port.snapshot(signal)).toEqual({ state: "UNAVAILABLE", reason: "STAGED_CHANGES_PRESENT" });
  });

  describe("worktreeRoot", () => {
    it("reports the toplevel that readPlanFile resolves against, or null on failure", async () => {
      const reader: AdvisoryFileReader = {
        stat: () => Promise.resolve({ kind: "FILE", size: 1, mtimeMs: 1, mode: 0o644 }),
        readlink: () => Promise.resolve("t"),
        read: () => Promise.resolve(Buffer.from("")),
      };
      const ok = createAdvisoryGitPort("/repo/sub", { runner: runnerFor(""), reader });
      expect(await ok.worktreeRoot?.(signal)).toBe("/repo");
      const failing = createAdvisoryGitPort("/repo/sub", {
        runner: () => Promise.reject(new Error("git failed")),
        reader,
      });
      expect(await failing.worktreeRoot?.(signal)).toBeNull();
      const aborted = new AbortController();
      aborted.abort();
      expect(await ok.worktreeRoot?.(aborted.signal)).toBeNull();
    });
  });

  describe("readPlanFile", () => {
    const P = "docs/superpowers/plans/p.md";
    function spyReader(
      kind: "FILE" | "SYMLINK" | "DIRECTORY",
      size: number,
      content = "# plan",
    ): AdvisoryFileReader & { read: ReturnType<typeof vi.fn>; paths: string[] } {
      const paths: string[] = [];
      const read = vi.fn((p: string) => {
        paths.push(p);
        return Promise.resolve(Buffer.from(content));
      });
      return {
        stat: () => Promise.resolve({ kind, size, mtimeMs: 1, mode: 0o644 }),
        readlink: () => Promise.resolve("t"),
        read,
        paths,
      };
    }
    const portWith = (r: AdvisoryFileReader): ReturnType<typeof createAdvisoryGitPort> =>
      createAdvisoryGitPort("/repo/sub", { runner: runnerFor(""), reader: r });

    it("reads a regular plan file from the toplevel", async () => {
      const r = spyReader("FILE", 6);
      expect(await portWith(r).readPlanFile(P, signal)).toBe("# plan");
      expect(r.paths).toEqual(["/repo/docs/superpowers/plans/p.md"]);
    });
    it("rejects a symlink without reading", async () => {
      const r = spyReader("SYMLINK", 6);
      expect(await portWith(r).readPlanFile(P, signal)).toBeNull();
      expect(r.read).not.toHaveBeenCalled();
    });
    it("rejects an oversize file without reading", async () => {
      const r = spyReader("FILE", 262_145);
      expect(await portWith(r).readPlanFile(P, signal)).toBeNull();
      expect(r.read).not.toHaveBeenCalled();
    });
    it("rejects a directory, bad paths and traversal without touching the fs", async () => {
      const r = spyReader("DIRECTORY", 1);
      expect(await portWith(r).readPlanFile(P, signal)).toBeNull();
      for (const bad of [
        "docs/superpowers/plans/p.txt",
        "docs/superpowers/plans/x/p.md",
        "docs/superpowers/plans/../../etc/p.md",
        "../docs/superpowers/plans/p.md",
        "docs/superpowers/plans/p.md\n",
      ]) {
        expect(await portWith(r).readPlanFile(bad, signal)).toBeNull();
      }
      expect(r.read).not.toHaveBeenCalled();
    });
    it("exports the single plan path regex", () => {
      expect(PLAN_PATH_REGEX.test(P)).toBe(true);
      expect(PLAN_PATH_REGEX.test("docs/superpowers/plans/a/b.md")).toBe(false);
    });
  });

  async function envFor(
    hostEnv: Record<string, string | undefined>,
  ): Promise<Record<string, string>> {
    const calls: Array<{ args: ReadonlyArray<string>; opts: Record<string, unknown> }> = [];
    const port = createAdvisoryGitPort("/repo", {
      runner: runnerFor("", "abc123def456abc123def456abc123def456abcd\n", calls),
      reader: reader({}),
      hostEnv,
    });
    await port.snapshot(signal);
    return calls[0]?.opts["env"] as Record<string, string>;
  }

  it("passes through only non-empty HOME / XDG_CONFIG_HOME from hostEnv", async () => {
    const env = await envFor({ HOME: "/h", XDG_CONFIG_HOME: "/x", PATH: "/evil", FOO: "bar" });
    expect(env["HOME"]).toBe("/h");
    expect(env["XDG_CONFIG_HOME"]).toBe("/x");
    expect(env["PATH"]).toBe("/usr/bin:/bin");
    expect(env["FOO"]).toBeUndefined();
    const none = await envFor({ HOME: "", XDG_CONFIG_HOME: undefined });
    expect("HOME" in none).toBe(false);
    expect("XDG_CONFIG_HOME" in none).toBe(false);
  });

  it("never forwards host GIT_* variables or GIT_CONFIG_GLOBAL", async () => {
    const env = await envFor({
      HOME: "/h",
      GIT_DIR: "/d",
      GIT_CONFIG_GLOBAL: "/g",
      GIT_EXTERNAL_DIFF: "x",
      GIT_OPTIONAL_LOCKS: "1",
    });
    expect(
      Object.keys(env)
        .filter((k) => k.startsWith("GIT_"))
        .sort(),
    ).toEqual(["GIT_CONFIG_NOSYSTEM", "GIT_OPTIONAL_LOCKS", "GIT_TERMINAL_PROMPT"]);
    expect(env["GIT_OPTIONAL_LOCKS"]).toBe("0");
  });

  it.each([
    [1_999, "OK"],
    [2_000, "OK"],
    [2_001, "UNAVAILABLE"],
  ] as const)("bounds snapshots at %i changed paths", async (pathCount, expectedState) => {
    const many = porcelain(...Array.from({ length: pathCount }, (_v, i) => `?? f${i}.txt`));
    let statCalls = 0;
    const bulkReader: AdvisoryFileReader = {
      stat: () => {
        statCalls += 1;
        return Promise.resolve({
          kind: "FILE",
          size: 1,
          mtimeMs: 1,
          ctimeMs: 1,
          ino: 1,
          dev: 1,
          mode: 0o644,
        });
      },
      readlink: () => Promise.resolve(""),
      read: () => Promise.resolve(Buffer.from("x")),
    };
    const s = await createAdvisoryGitPort("/repo", {
      runner: runnerFor(many),
      reader: bulkReader,
    }).snapshot(signal);
    expect(s.state).toBe(expectedState);
    if (pathCount <= 2_000) {
      if (s.state !== "OK") throw new Error("within-limit snapshot should be OK");
      expect(s.files.size).toBe(pathCount);
      return;
    }
    expect(s).toEqual({
      state: "UNAVAILABLE",
      reason: "TOO_MANY_CHANGES",
      diagnostics: { pathCount: 2_001, pathCountKind: "EXACT", maxFiles: 2_000 },
    });
    expect(statCalls).toBe(0);
    const r = buildAdvisoryReport(snap(), s, ["a.ts"]);
    expect(r.changeSet.attribution).toBe("UNKNOWN");
    expect(r.reasons).toContain("TOO_MANY_CHANGES");
    expect(r.reasons).toContain("GIT_UNAVAILABLE");
  });

  it("does not report a truncated Git status stream as an exact count", async () => {
    const truncated = "?? first.txt\0?? partial";
    const result = await createAdvisoryGitPort("/repo", {
      runner: runnerFor(truncated),
      reader: reader({}),
    }).snapshot(signal);

    expect(result).toEqual({ state: "UNAVAILABLE" });
  });

  // The paths below are confined to a fresh mkdtemp fixture and removed in finally.
  /* eslint-disable security/detect-non-literal-fs-filename */
  it("uses the real read-only git and filesystem adapters", async () => {
    const root = await mkdtemp(join(tmpdir(), "justice-advisory-git-"));
    try {
      execFileSync("git", ["init", "--quiet"], { cwd: root });
      await mkdir(join(root, "docs/superpowers/plans"), { recursive: true });
      await writeFile(join(root, "docs/superpowers/plans/task.md"), "# Plan");
      await writeFile(join(root, "src.ts"), "content");
      await symlink("src.ts", join(root, "link.ts"));
      execFileSync("git", ["add", "docs/superpowers/plans/task.md"], { cwd: root });
      execFileSync(
        "git",
        [
          "-c",
          "user.name=Justice Test",
          "-c",
          "user.email=justice@example.test",
          "commit",
          "--quiet",
          "-m",
          "seed",
        ],
        { cwd: root },
      );

      const port = createAdvisoryGitPort(root);
      const snapshot = await port.snapshot(new AbortController().signal);
      expect(snapshot.state).toBe("OK");
      if (snapshot.state !== "OK") return;
      expect(snapshot.files.has("src.ts")).toBe(true);
      expect(snapshot.files.has("link.ts")).toBe(true);
      expect(
        await port.readPlanFile("docs/superpowers/plans/task.md", new AbortController().signal),
      ).toBe("# Plan");
      expect(
        await port.readPlanFile("docs/superpowers/plans/missing.md", new AbortController().signal),
      ).toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("does not read through a symlinked parent directory", async () => {
    const root = await mkdtemp(join(tmpdir(), "justice-advisory-symlink-parent-"));
    const outside = await mkdtemp(join(tmpdir(), "justice-advisory-outside-"));
    try {
      execFileSync("git", ["init", "--quiet"], { cwd: root });
      await mkdir(join(outside, "superpowers/plans"), { recursive: true });
      await writeFile(join(outside, "superpowers/plans", "task.md"), "# outside");
      await symlink(outside, join(root, "docs"));
      const port = createAdvisoryGitPort(root);

      expect(
        await port.readPlanFile("docs/superpowers/plans/task.md", new AbortController().signal),
      ).toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("includes executable mode changes in the snapshot identity", async () => {
    const root = await mkdtemp(join(tmpdir(), "justice-advisory-mode-"));
    try {
      execFileSync("git", ["init", "--quiet"], { cwd: root });
      await writeFile(join(root, "script.sh"), "#!/bin/sh\n");
      execFileSync("git", ["add", "script.sh"], { cwd: root });
      execFileSync(
        "git",
        [
          "-c",
          "user.name=Justice Test",
          "-c",
          "user.email=justice@example.test",
          "commit",
          "--quiet",
          "-m",
          "seed",
        ],
        { cwd: root },
      );
      const port = createAdvisoryGitPort(root);
      await chmod(join(root, "script.sh"), 0o755);
      const before = await port.snapshot(new AbortController().signal);
      await chmod(join(root, "script.sh"), 0o700);
      const after = await port.snapshot(new AbortController().signal);

      expect(before.state).toBe("OK");
      expect(after.state).toBe("OK");
      if (before.state !== "OK" || after.state !== "OK") return;
      expect(before.files.get("script.sh")).not.toBe(after.files.get("script.sh"));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("returns NOT_GIT_REPOSITORY when the default git runner cannot find a repository", async () => {
    const root = await mkdtemp(join(tmpdir(), "justice-advisory-not-git-"));
    try {
      expect(await createAdvisoryGitPort(root).snapshot(new AbortController().signal)).toEqual({
        state: "UNAVAILABLE",
        reason: "NOT_GIT_REPOSITORY",
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  /* eslint-enable security/detect-non-literal-fs-filename */

  describe("fixed git failure reason classification", () => {
    const failWith = (extra: Record<string, unknown>): AdvisoryGitRunner => () =>
      Promise.reject(Object.assign(new Error("git failed"), extra));
    const shot = (runner: AdvisoryGitRunner): Promise<GitSnapshot> =>
      createAdvisoryGitPort("/repo", { runner, reader: reader({}) }).snapshot(signal);

    it("classifies a killed (timed out) git process as GIT_TIMEOUT", async () => {
      expect(await shot(failWith({ killed: true }))).toEqual({
        state: "UNAVAILABLE",
        reason: "GIT_TIMEOUT",
      });
    });

    it("classifies a timeout-aborted signal as GIT_TIMEOUT but a manual abort as unclassified", async () => {
      const timed = AbortSignal.abort(new DOMException("t", "TimeoutError"));
      expect(
        await createAdvisoryGitPort("/repo", { runner: runnerFor(""), reader: reader({}) }).snapshot(timed),
      ).toEqual({ state: "UNAVAILABLE", reason: "GIT_TIMEOUT" });
      const manual = new AbortController();
      manual.abort();
      expect(
        await createAdvisoryGitPort("/repo", { runner: runnerFor(""), reader: reader({}) }).snapshot(
          manual.signal,
        ),
      ).toEqual({ state: "UNAVAILABLE" });
    });

    it("classifies an unknown status failure after the snapshot deadline as GIT_TIMEOUT", async () => {
      let now = 0;
      const runner: AdvisoryGitRunner = (_file, args) => {
        if (args.includes("--show-toplevel")) return Promise.resolve("/repo\n");
        if (args.includes("rev-parse")) return Promise.resolve(`${HEAD}\n`);
        if (args.includes("status")) {
          now = 20_001;
          return Promise.reject(new Error("unexpected status failure"));
        }
        return Promise.resolve("");
      };
      const result = await createAdvisoryGitPort("/repo", {
        runner,
        reader: reader({}),
        clock: () => now,
      }).snapshot(signal);
      expect(result).toEqual({ state: "UNAVAILABLE", reason: "GIT_TIMEOUT" });
    });

    it("lets the snapshot deadline take precedence over a classified git failure", async () => {
      let now = 0;
      const runner: AdvisoryGitRunner = (_file, args) => {
        if (args.includes("--show-toplevel")) {
          now = 20_001;
          return Promise.reject(
            Object.assign(new Error("git failed"), { gitStderr: "fatal: not a git repository" }),
          );
        }
        return Promise.resolve("");
      };
      const result = await createAdvisoryGitPort("/repo", {
        runner,
        reader: reader({}),
        clock: () => now,
      }).snapshot(signal);
      expect(result).toEqual({ state: "UNAVAILABLE", reason: "GIT_TIMEOUT" });
    });

    it("never guesses: unknown stderr degrades to an unclassified UNAVAILABLE", async () => {
      expect(await shot(failWith({ gitStderr: "fatal: something unexpected /home/u/secret" }))).toEqual({
        state: "UNAVAILABLE",
      });
    });

    const ambiguousHeadError = (): Error =>
      Object.assign(new Error("x"), {
        gitStderr: "fatal: ambiguous argument 'HEAD': unknown revision",
      });

    it("classifies ambiguous HEAD as UNBORN_HEAD only when the current branch ref is absent", async () => {
      const runner: AdvisoryGitRunner = (_file, args) => {
        if (args.includes("--show-toplevel")) return Promise.resolve("/repo\n");
        if (args.includes("rev-parse") && args.includes("HEAD"))
          return Promise.reject(ambiguousHeadError());
        if (args.includes("symbolic-ref")) return Promise.resolve("refs/heads/main\n");
        if (args.includes("show-ref"))
          return Promise.reject(Object.assign(new Error("missing ref"), { code: 1 }));
        return Promise.resolve("");
      };
      expect(await shot(runner)).toEqual({ state: "UNAVAILABLE", reason: "UNBORN_HEAD" });
    });

    it("does not classify ambiguous HEAD as unborn when the current branch ref exists", async () => {
      const runner: AdvisoryGitRunner = (_file, args) => {
        if (args.includes("--show-toplevel")) return Promise.resolve("/repo\n");
        if (args.includes("rev-parse") && args.includes("HEAD"))
          return Promise.reject(ambiguousHeadError());
        if (args.includes("symbolic-ref")) return Promise.resolve("refs/heads/main\n");
        if (args.includes("show-ref")) return Promise.resolve("");
        return Promise.resolve("");
      };
      expect(await shot(runner)).toEqual({ state: "UNAVAILABLE" });
    });

    it("does not classify ambiguous HEAD as unborn when branch-ref verification fails", async () => {
      const runner: AdvisoryGitRunner = (_file, args) => {
        if (args.includes("--show-toplevel")) return Promise.resolve("/repo\n");
        if (args.includes("rev-parse") && args.includes("HEAD"))
          return Promise.reject(ambiguousHeadError());
        if (args.includes("symbolic-ref")) return Promise.reject(new Error("unexpected failure"));
        return Promise.resolve("");
      };
      expect(await shot(runner)).toEqual({ state: "UNAVAILABLE" });
    });

    it("does not leak stderr or paths in the snapshot", async () => {
      const s = await shot(failWith({ gitStderr: "fatal: not a git repository: /home/u/secret" }));
      expect(JSON.stringify(s)).not.toContain("/home/u");
      expect(JSON.stringify(s)).not.toContain("secret");
    });

    it("report carries GIT_UNAVAILABLE plus the specific reason from baseline or now", () => {
      const r = buildAdvisoryReport(
        snap({ baseline: { state: "UNAVAILABLE", reason: "UNBORN_HEAD" } }),
        { state: "UNAVAILABLE", reason: "STAGED_CHANGES_PRESENT" },
        null,
      );
      expect(r.reasons).toEqual(
        expect.arrayContaining(["GIT_UNAVAILABLE", "UNBORN_HEAD", "STAGED_CHANGES_PRESENT"]),
      );
    });
  });
});

describe("advisory report v3 GAP section", () => {
  const plan = ["- Create: src/new.ts", "- Modify: src/old.ts", "## Acceptance Criteria", "- [ ] works"].join("\n");
  it("surfaces scope deviation and missing Create: evidence together", () => {
    const base = git("h1", {});
    const r = buildAdvisoryReport(
      snap({ baseline: base }),
      git("h1", { "src/other.ts": "x" }),
      ["src/new.ts", "src/old.ts"],
      { planPath: "docs/superpowers/plans/p.md", planStructure: extractPlanStructure(plan) },
    );
    const byId = Object.fromEntries(r.gap.map((e) => [e.id, e]));
    expect(byId["GAP-01"]?.classification).toBe("OBSERVED_GAP");
    expect(byId["GAP-02"]?.classification).toBe("EVIDENCE_MISSING");
    // The plan declares no Test: requirement, so an unobserved test run is not missing evidence.
    expect(byId["GAP-03"]?.classification).toBe("NOT_EVALUATED");
    expect(byId["GAP-03"]?.reasonCode).toBe("NO_TEST_REQUIREMENT_DECLARED");
    const text = formatAdvisoryReport(r);
    expect(text).toContain("GAP Analysis");
    expect(text).toContain("[GAP-01] OBSERVED_GAP");
    expect(text).toContain("src/other.ts");
    expect(text).not.toMatch(/\/home\/|\/tmp\//u);
    expect(r.formalVerdict).toBe("UNKNOWN");
  });
  it("lists GAP entries by priority, before the observation lines, without dropping the limits", () => {
    // Only the Modify: file changed: GAP-01 is OBSERVED_CONSISTENT while GAP-02 is EVIDENCE_MISSING,
    // so the display order differs from the ID order and a missing sort would be caught.
    const r = buildAdvisoryReport(
      snap({ baseline: git("h1", {}) }),
      git("h1", { "src/old.ts": "x" }),
      ["src/new.ts", "src/old.ts"],
      { planPath: "docs/superpowers/plans/p.md", planStructure: extractPlanStructure(plan) },
    );
    const text = formatAdvisoryReport(r);
    const at = (needle: string): number => text.indexOf(needle);
    expect(at("[GAP-01] OBSERVED_CONSISTENT")).toBeGreaterThan(-1);
    expect(at("[GAP-02] EVIDENCE_MISSING")).toBeGreaterThan(-1);
    expect(at("[GAP-02] EVIDENCE_MISSING")).toBeLessThan(at("[GAP-01] OBSERVED_CONSISTENT"));
    expect(at("[GAP-01] OBSERVED_CONSISTENT")).toBeLessThan(at("[GAP-04] NOT_EVALUATED"));
    expect(at("[GAP-05] NOT_EVALUATED")).toBeLessThan(at("testObservation="));
    expect(text).toContain("formalVerdict=UNKNOWN");
    expect(text).toContain("no observed gap does not mean conformance");
    expect(text).toContain("reason: DETERMINISTIC_EVIDENCE_INSUFFICIENT");
  });
  it("renders each GAP detail item on its own line, keeping every item and the fixed order", () => {
    const r = buildAdvisoryReport(
      snap({ baseline: git("h1", {}) }),
      git("h1", { "src/other.ts": "x" }),
      ["src/new.ts", "src/old.ts"],
      { planPath: "docs/superpowers/plans/p.md", planStructure: extractPlanStructure(plan) },
    );
    const lines = formatAdvisoryReport(r).split("\n");
    const start = lines.findIndex((l) => l.startsWith("[GAP-01] OBSERVED_GAP"));
    const block = lines.slice(start + 1, lines.findIndex((l, i) => i > start && l.startsWith("[GAP-")));
    expect(block.every((l) => l.startsWith("  "))).toBe(true);
    const keys = block.map((l) => l.trim().split(":")[0]);
    expect(keys).toEqual(["expected", "observed", "paths", "reference", "advisory"]);
    expect(block.find((l) => l.trim().startsWith("paths:"))).toContain("src/other.ts");
  });
  it("without a plan every entry is NOT_EVALUATED and the report keeps its limits", () => {
    const r = buildAdvisoryReport(snap({ baseline: git("h1", {}) }), git("h1", { "a.ts": "x" }), null);
    expect(r.gap.every((e) => e.classification === "NOT_EVALUATED")).toBe(true);
    expect(formatAdvisoryReport(r)).toContain("no observed gap does not mean conformance");
  });
  it("NOT_OBSERVED report still carries a gap section", () => {
    expect(buildAdvisoryReport(null, git("h1", {}), null).gap).toHaveLength(5);
  });
  it("ambiguous plan makes scope and deliverables UNKNOWN, never a gap", () => {
    const r = buildAdvisoryReport(snap({ baseline: git("h1", {}) }), git("h1", { "a.ts": "x" }), null, { planAmbiguous: true });
    expect(r.gap.some((e) => e.classification === "OBSERVED_GAP" || e.classification === "EVIDENCE_MISSING")).toBe(false);
  });
});

describe("advisory report GAP-04 task details", () => {
  const plan = [
    "### Task 1: Alpha",
    "- Create: `src/new.ts`",
    "- [x] **Step 1**",
    "### Task 2: Beta",
    "- Modify: src/old.ts",
    "- [ ] **Step 1**",
  ].join("\n");
  const options = {
    planPath: "docs/superpowers/plans/p.md",
    planStructure: extractPlanStructure(plan),
    planTasks: extractPlanTasks(plan),
  };

  it("renders task detail lines under GAP-04 for a selected standard plan", () => {
    const r = buildAdvisoryReport(
      snap({ baseline: git("h1", {}) }),
      git("h1", { "src/new.ts": "x" }),
      ["src/new.ts", "src/old.ts"],
      options,
    );
    const lines = formatAdvisoryReport(r).split("\n");
    const start = lines.findIndex((l) => l.startsWith("[GAP-04] NOT_EVALUATED"));
    const block = lines.slice(start + 1, lines.findIndex((l, i) => i > start && l.startsWith("[GAP-")));
    expect(block.filter((l) => l.startsWith("  detail: "))).toEqual([
      '  detail: Task 1 "Alpha": declared=1 (shared=0) changed=1/1 steps(DECLARED)=1/1',
      '  detail: Task 2 "Beta": declared=1 (shared=0) changed=0/1 steps(DECLARED)=0/1',
    ]);
    const keys = block.map((l) => l.trim().split(":")[0]);
    expect(keys.indexOf("detail")).toBeGreaterThan(keys.indexOf("observed"));
    expect(keys.lastIndexOf("detail")).toBeLessThan(keys.indexOf("reason"));
    expect(block).toContain("  reason: TASK_BOUNDARY_UNKNOWN");
  });

  it("shows no task detail when the plan gate does not hold", () => {
    const r = buildAdvisoryReport(snap({ baseline: git("h1", {}) }), git("h1", { "src/new.ts": "x" }), null, {
      planTasks: options.planTasks,
      planStructure: null,
    });
    expect(formatAdvisoryReport(r)).not.toContain("detail:");
  });

  it("keeps the four guarantee-boundary values and the five GAP entries", () => {
    const r = buildAdvisoryReport(snap({ baseline: git("h1", {}) }), git("h1", {}), ["src/new.ts"], options);
    expect(r.formalVerdict).toBe("UNKNOWN");
    expect(r.ownerAuthorityStatus).toBe("NOT_PROVEN");
    expect(r.coverageCompleteness).toBe("NOT_ESTABLISHED");
    expect(r.trustLevel).toBe("OBSERVED");
    expect(r.gap.length).toBe(5);
    expect(r.schemaVersion).toBe("justice-daily-advisory-report-v3");
  });
});

describe("advisory report GAP-05 reviews wiring", () => {
  it("passes epoch reviews to GAP-05", () => {
    const reviews = {
      ...EMPTY_REVIEW_EVIDENCE,
      adopted: [{ declaredTask: 1, declaredPlan: "p", reported: "ISSUES" as const, cannotVerify: false }],
    };
    const r = buildAdvisoryReport(snap({ reviews }), git("h1", {}), null);
    expect(r.gap[4]?.classification).toBe("OBSERVED_GAP");
    expect(r.gap[4]?.reasonCode).toBe("REVIEWER_REPORTED_GAP");
    const text = formatAdvisoryReport(r);
    expect(text).toContain("[GAP-05] OBSERVED_GAP");
    expect(text).toContain("detail: review 1:");
    expect(r.formalVerdict).toBe("UNKNOWN");
  });
  it("report is unchanged with empty reviews", () => {
    const r = buildAdvisoryReport(snap(), git("h1", {}), null);
    expect(r.gap[4]?.classification).toBe("NOT_EVALUATED");
    expect(formatAdvisoryReport(r)).toContain("[GAP-05] NOT_EVALUATED");
  });
});

describe("formatAdvisoryReport observation line", () => {
  it("inserts the observation line after the state line and is unchanged without it", () => {
    const report = buildAdvisoryReport(null, git("h1", {}), null);
    const plain = formatAdvisoryReport(report);
    const withLine = formatAdvisoryReport(report, "observation: x");
    expect(withLine.split("\n")[2]).toBe("observation: x");
    const without = withLine.split("\n");
    without.splice(2, 1);
    expect(without.join("\n")).toBe(plain);
    expect(formatAdvisoryReport(report, undefined)).toBe(plain);
  });
});
