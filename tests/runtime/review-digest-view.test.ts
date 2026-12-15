import { beforeAll, describe, expect, it, vi } from "vitest";
import type {
  DurableLogSnapshot,
  ObservationRecord,
  ResolutionMarker,
  ReviewItem,
} from "../../src/core/v2/observation-model";
import { paginateForDialog } from "../../src/runtime/dialog-pager";
import type { ReadOnlyObservationLog } from "../../src/runtime/observation-log-store";
import {
  REVIEW_DIGEST_LOG_READ_FAILED_TEXT,
  buildDigestHealth,
  renderReviewDigestText,
} from "../../src/runtime/review-digest-view";

const NOW = "2026-07-20T00:00:00.000Z";
const now = (): string => NOW;

function reviewItem(itemKey: string, severity: ReviewItem["severity"]): ReviewItem {
  return {
    itemKey,
    evidenceId: itemKey,
    severity,
    summary: `summary of ${itemKey}`,
    location: "src/example.ts:10",
    status: "open",
  };
}

function reviewObserved(options: {
  readonly sequence: number;
  readonly scope: string;
  readonly sessionId?: string;
  readonly items?: readonly ReviewItem[];
  readonly resolutionMarkers?: readonly ResolutionMarker[];
  readonly timestamp?: string;
}): ObservationRecord {
  return {
    schemaVersion: 1,
    sequence: options.sequence,
    timestamp: options.timestamp ?? "2026-07-15T00:00:01Z",
    agentId: "atlas",
    sessionId: options.sessionId ?? "session-1",
    writerId: "writer-1",
    recordType: "observation",
    taskId: "task-1",
    kind: "review_observed",
    reviewScope: options.scope,
    items: options.items ?? [],
    ...(options.resolutionMarkers === undefined ? {} : { resolutionMarkers: options.resolutionMarkers }),
  };
}

function snapshotOf(
  records: readonly ObservationRecord[],
  hasIntegrityViolation = false,
): DurableLogSnapshot {
  return { records, integrity: { hasIntegrityViolation } };
}

type MockLog = ReadOnlyObservationLog & {
  readonly readAllWithIntegrity: ReturnType<typeof vi.fn>;
  readonly readAll: ReturnType<typeof vi.fn>;
  readonly getLastReadIntegrity: ReturnType<typeof vi.fn>;
};

function mockLog(
  snapshot: DurableLogSnapshot,
  extra: Partial<ReadOnlyObservationLog> = {},
): MockLog {
  return {
    readAllWithIntegrity: vi.fn(async () => snapshot),
    readAll: vi.fn(async () => {
      throw new Error("readAll must not be called");
    }),
    getLastReadIntegrity: vi.fn(() => ({ hasIntegrityViolation: true })),
    getRotationHealth: () => ({ consecutiveFailures: 0, degraded: false, lastError: undefined }),
    getLastSuccessfulWriteAt: () => "2026-07-19T12:00:00.000Z",
    ...extra,
  } as MockLog;
}

const SESSION = { kind: "session", sessionId: "session-1" } as const;
const PROJECT = { kind: "project" } as const;

async function render(
  snapshot: DurableLogSnapshot,
  target: typeof SESSION | typeof PROJECT,
  extra: Partial<ReadOnlyObservationLog> = {},
): Promise<string> {
  return renderReviewDigestText({ logReader: mockLog(snapshot, extra), target, now });
}

/** 30 scopes x 10 items across 3 sessions with mixed severities (300 open items). */
function bigRecords(): ObservationRecord[] {
  const records: ObservationRecord[] = [];
  const severities: ReviewItem["severity"][] = ["minor", "critical", "major"];
  let sequence = 1;
  for (let s = 0; s < 30; s += 1) {
    const scope = `scope-${String(s).padStart(2, "0")}`;
    const split = [3, 3, 4];
    let j = 0;
    for (let k = 0; k < 3; k += 1) {
      const items: ReviewItem[] = [];
      for (let n = 0; n < split[k]!; n += 1) {
        items.push(reviewItem(`${scope}-item-${j}`, severities[(s + j) % 3]!));
        j += 1;
      }
      records.push(reviewObserved({ sequence, scope, sessionId: `session-${k + 1}`, items }));
      sequence += 1;
    }
  }
  return records;
}

describe("renderReviewDigestText", () => {
  it("reads the snapshot exactly once and never calls readAll", async () => {
    const log = mockLog(snapshotOf([reviewObserved({ sequence: 1, scope: "t", items: [reviewItem("a", "major")] })]));
    await renderReviewDigestText({ logReader: log, target: SESSION, now });
    expect(log.readAllWithIntegrity).toHaveBeenCalledTimes(1);
    expect(log.readAll).not.toHaveBeenCalled();
  });

  it("ignores shared integrity from another read", async () => {
    const log = mockLog(snapshotOf([reviewObserved({ sequence: 1, scope: "t", items: [reviewItem("a", "major")] })]));
    const text = await renderReviewDigestText({ logReader: log, target: SESSION, now });
    expect(text).toMatch(/integrity=NO_VIOLATION_OBSERVED completeness=UNKNOWN/u);
    expect(text).not.toMatch(/^PARTIAL/mu);
    expect(log.getLastReadIntegrity).not.toHaveBeenCalled();
  });

  it("marks a partial snapshot and never presents it as complete", async () => {
    const text = await render(
      snapshotOf([reviewObserved({ sequence: 1, scope: "t", items: [reviewItem("a", "major")] })], true),
      SESSION,
    );
    expect(text).toMatch(/integrity=VIOLATION_OBSERVED completeness=PARTIAL/u);
    expect(text).toMatch(
      /^PARTIAL: the log snapshot has integrity violations; only the confirmed range is shown and it is not a complete observation\.$/mu,
    );
  });

  it("shows UNKNOWN instead of OK when health getters are absent or throw", async () => {
    const snapshot = snapshotOf([reviewObserved({ sequence: 1, scope: "t", items: [reviewItem("a", "major")] })]);
    const absent = await render(snapshot, PROJECT, {
      getRotationHealth: undefined,
      getLastSuccessfulWriteAt: undefined,
    });
    expect(absent).toMatch(/rotation=UNKNOWN lastWrite=UNKNOWN/u);
    const throwing = await render(snapshot, PROJECT, {
      getRotationHealth: () => {
        throw new Error("/secret/path");
      },
      getLastSuccessfulWriteAt: () => {
        throw new Error("/secret/path");
      },
    });
    expect(throwing).toMatch(/rotation=UNKNOWN lastWrite=UNKNOWN/u);
    expect(throwing).not.toContain("/secret/path");
    const invalid = await render(snapshot, PROJECT, {
      getRotationHealth: () => ({ degraded: "yes" }) as never,
      getLastSuccessfulWriteAt: () => "not-a-date",
    });
    expect(invalid).toMatch(/rotation=UNKNOWN lastWrite=UNKNOWN/u);
  });

  it("reports DEGRADED rotation and shard count without IDs", () => {
    const snapshot = snapshotOf([
      reviewObserved({ sequence: 1, scope: "t", sessionId: "sess-secret-1" }),
      reviewObserved({ sequence: 2, scope: "t", sessionId: "sess-secret-1" }),
      reviewObserved({ sequence: 3, scope: "t", sessionId: "sess-secret-2" }),
    ]);
    const log = mockLog(snapshot, {
      getRotationHealth: () => ({ consecutiveFailures: 3, degraded: true, lastError: undefined }),
    });
    expect(buildDigestHealth(log, snapshot)).toEqual({
      recordCount: 3,
      shardCount: 2,
      integrity: "NO_VIOLATION_OBSERVED",
      rotation: "DEGRADED",
      lastWrite: "2026-07-19T12:00:00.000Z",
    });
  });

  it("reports UNKNOWN integrity (not a violation, not OK) when integrity is missing or malformed", async () => {
    const records = [reviewObserved({ sequence: 1, scope: "t", items: [reviewItem("a", "major")] })];
    const missing = { records } as unknown as DurableLogSnapshot;
    const malformed = { records, integrity: { hasIntegrityViolation: "no" } } as unknown as DurableLogSnapshot;
    for (const snapshot of [missing, malformed]) {
      expect(buildDigestHealth(mockLog(snapshot), snapshot).integrity).toBe("UNKNOWN");
      const text = await render(snapshot, PROJECT);
      expect(text).toMatch(/integrity=UNKNOWN completeness=UNKNOWN/u);
      expect(text).not.toMatch(/^PARTIAL/mu);
      expect(text).not.toMatch(/VIOLATION/u);
    }
  });

  it("does not claim integrity OK or completeness when zero records are returned", async () => {
    const text = await render(snapshotOf([]), PROJECT);
    expect(text).toContain(
      "log: records_returned=0 (none returned; absence in the log is not confirmed) shards=0 integrity=NO_VIOLATION_OBSERVED completeness=UNKNOWN",
    );
    expect(text).not.toMatch(/integrity=OK/u);
    expect(text).not.toMatch(/completeness=(COMPLETE|OK)/u);
    expect(text).not.toMatch(/records=/u);
  });

  it("never prints integrity=OK nor asserts completeness with records", async () => {
    const text = await render(
      snapshotOf([reviewObserved({ sequence: 1, scope: "t", items: [reviewItem("a", "major")] })]),
      PROJECT,
    );
    expect(text).toMatch(/^log: records_returned=1 shards=1 /mu);
    expect(text).toContain("completeness=UNKNOWN");
    expect(text).not.toMatch(/integrity=OK|complete log|none returned/u);
  });

  it("returns LOG_READ_FAILED text when readAllWithIntegrity throws", async () => {
    const warn = vi.fn();
    const log = mockLog(snapshotOf([]), {
      readAllWithIntegrity: async () => {
        throw new Error("/private/worktree/.justice/log.jsonl: permission denied");
      },
    });
    const text = await renderReviewDigestText({ logReader: log, target: SESSION, now, log: warn });
    expect(text).toBe(REVIEW_DIGEST_LOG_READ_FAILED_TEXT);
    expect(text).not.toContain("/private/worktree");
    expect(text).not.toContain("permission denied");
    expect(warn).toHaveBeenCalledWith("warn", "[Justice] review digest unavailable");
  });

  it("swallows a throwing log callback", async () => {
    const log = mockLog(snapshotOf([]), {
      readAllWithIntegrity: async () => {
        throw new Error("boom");
      },
    });
    const text = await renderReviewDigestText({
      logReader: log,
      target: PROJECT,
      now,
      log: () => {
        throw new Error("log failed");
      },
    });
    expect(text).toBe(REVIEW_DIGEST_LOG_READ_FAILED_TEXT);
  });

  it("uses the fixed LOG_READ_FAILED copy", () => {
    expect(REVIEW_DIGEST_LOG_READ_FAILED_TEXT).toBe(
      [
        "Justice review digest — state=LOG_READ_FAILED",
        "The review log could not be read. Whether findings exist is unknown.",
        "commands: /justice-review /justice-review-project /justice-review-raw",
      ].join("\n"),
    );
  });

  it("prints state sentences for empty logs", async () => {
    const empty = await render(snapshotOf([]), PROJECT);
    expect(empty).toContain("state=NO_PROJECT_REVIEW_RECORDS");
    expect(empty).toContain("No review observations were returned from the log. Whether findings exist is unknown.");
    const other = await render(
      snapshotOf([reviewObserved({ sequence: 1, scope: "t", sessionId: "session-2", items: [reviewItem("a", "major")] })]),
      SESSION,
    );
    expect(other).toContain("state=NO_SESSION_ATTRIBUTED_OBSERVATION");
    expect(other).toContain(
      "No review observation is directly attributed to this session (attribution unknown; observation range limited).",
    );
    expect(other).toContain("other sessions or unattributed: open=1 (see /justice-review-project)");
  });

  it("prints session-only and project-only lines correctly", async () => {
    const snapshot = snapshotOf([
      reviewObserved({ sequence: 1, scope: "alpha", items: [reviewItem("a", "critical"), reviewItem("b", "minor")] }),
      reviewObserved({ sequence: 2, scope: "alpha", sessionId: "session-2", items: [reviewItem("c", "major")] }),
    ]);
    const session = await render(snapshot, SESSION);
    expect(session.split("\n")[0]).toBe(
      "Justice review digest — scope=CURRENT_SESSION (observations directly attributed to this session only)",
    );
    expect(session).toContain("open=2 resolved=0 | open by severity: critical=1 major=0 minor=1");
    expect(session).toContain(
      "coverage: does not cover the current Task or parent/child sessions; zero findings here does not mean no problems.",
    );
    expect(session).toContain("other sessions or unattributed: open=1 (see /justice-review-project)");
    expect(session).toMatch(/^latest review observation: session=\S+ project=\S+$/mu);
    expect(session).not.toMatch(/^scopes /mu);
    expect(session).not.toMatch(/^latest review observation: project=/mu);
    expect(session).toContain("shown=2 of open=2");
    expect(session).toContain("commands: /justice-review /justice-review-project /justice-review-raw");
    expect(session).toContain(
      "This is a diagnostic of observed review logs, not a formal quality verdict or authorization. No action is required by this summary alone.",
    );
    expect(session).toMatch(/^log: records_returned=2 shards=2 integrity=NO_VIOLATION_OBSERVED completeness=UNKNOWN rotation=OK lastWrite=2026-07-19T12:00:00\.000Z$/mu);
    expect(session).not.toMatch(/omitted=/u);
    expect(session).not.toMatch(/^note: /mu);

    const project = await render(snapshot, PROJECT);
    expect(project.split("\n")[0]).toBe(
      "Justice review digest — scope=PROJECT_ALL (all review observations in this project)",
    );
    expect(project).not.toMatch(/^coverage:/mu);
    expect(project).not.toMatch(/^other sessions/mu);
    expect(project).toMatch(/^latest review observation: project=\S+$/mu);
    expect(project).not.toMatch(/session=/u);
    expect(project).toContain("scopes (open/resolved), up to 20:");
    expect(project).toContain("  Scope 1: open=3 resolved=0");
  });

  it("prints no-open states", async () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "t", items: [reviewItem("a", "major")] }),
      reviewObserved({ sequence: 2, scope: "t", resolutionMarkers: [{ itemKey: "a", resolution: "explicit_marker" }] }),
    ];
    const session = await render(snapshotOf(records), SESSION);
    expect(session).toContain("state=SESSION_OBSERVED_NO_OPEN");
    expect(session).toContain(
      "No open finding in the observations attributed to this session. This is not a verdict that there are no problems.",
    );
    const project = await render(snapshotOf(records), PROJECT);
    expect(project).toContain("state=PROJECT_OBSERVED_NO_OPEN");
    expect(project).toContain(
      "No open finding in the observed review records. This is not a verdict that there are no problems.",
    );
    expect(project).toContain("open=0 resolved=1");
  });

  it("prints latest observation times with UNKNOWN when absent", async () => {
    const text = await render(snapshotOf([]), SESSION);
    expect(text).toContain("latest review observation: session=UNKNOWN project=UNKNOWN");
    const project = await render(snapshotOf([]), PROJECT);
    expect(project).toContain("latest review observation: project=UNKNOWN");
  });

  it("orders blocks critical, major, minor", async () => {
    const text = await render(
      snapshotOf([
        reviewObserved({
          sequence: 1,
          scope: "t",
          items: [reviewItem("n", "minor"), reviewItem("j", "major"), reviewItem("c", "critical")],
        }),
      ]),
      PROJECT,
    );
    const order = [...text.matchAll(/^\[(CRITICAL|MAJOR|MINOR)\] (.*)$/gmu)].map((m) => m[1]);
    expect(order).toEqual(["CRITICAL", "MAJOR", "MINOR"]);
    expect(text).toContain("[CRITICAL] summary of c\n  location=src/example.ts:10 scope=Scope 1 observed=2026-07-15T00:00:01.000Z");
  });

  it("prints omitted and note lines when applicable", async () => {
    const records = bigRecords();
    const text = await render(snapshotOf(records), PROJECT);
    expect(text).toContain("shown=100 of open=300");
    expect(text).toContain(
      "omitted=200 (see /justice-review-raw for the aggregate JSON; it does not include descriptions)",
    );
    expect(text).toContain("  ... 10 more scope(s) omitted");
    const dup = await render(
      snapshotOf([
        reviewObserved({ sequence: 1, scope: "s1", items: [reviewItem("same", "major")] }),
        reviewObserved({ sequence: 2, scope: "s2", items: [reviewItem("same", "major")] }),
      ]),
      PROJECT,
    );
    expect(dup).toContain(
      "note: 1 itemKey(s) appear in more than one review scope (not necessarily independent findings)",
    );
  });

  it("does not include session identifiers in output", async () => {
    const text = await render(
      snapshotOf([reviewObserved({ sequence: 1, scope: "t", sessionId: "session-1", items: [reviewItem("a", "major")] })]),
      SESSION,
    );
    expect(text).not.toContain("session-1");
    expect(text).not.toContain("writer-1");
    expect(text).not.toContain("atlas");
  });

  it("is deterministic for identical input", async () => {
    const records = bigRecords();
    const a = await render(snapshotOf(records), PROJECT);
    const b = await render(snapshotOf(records), PROJECT);
    expect(a).toBe(b);
    const c = await render(snapshotOf(records), SESSION);
    const d = await render(snapshotOf(records), SESSION);
    expect(c).toBe(d);
  });

  describe.each([
    ["project", PROJECT],
    ["session", SESSION],
  ] as const)("large synthetic log (%s)", (_name, target) => {
    let text = "";
    beforeAll(async () => {
      text = await render(snapshotOf(bigRecords()), target);
    });

    it("places priority lines before scope details and findings", async () => {
      const idx = (re: RegExp): number => text.search(re);
      expect(idx(/^state=/mu)).toBeLessThan(idx(/^coverage:|^PARTIAL|^shown=/mu));
      expect(idx(/^note: /mu)).toBeLessThan(idx(/^commands:/mu));
      expect(idx(/^commands:/mu)).toBeLessThan(idx(/^log:/mu));
      expect(idx(/^latest review observation:/mu)).toBeLessThan(idx(/^scopes |^\[(CRITICAL|MAJOR|MINOR)\]/mu));
    });

    it("keeps a finding block together when it fits the page budget", async () => {
      const pages = paginateForDialog(text, 100, 30);
      for (const page of pages) {
        expect(page.trimEnd().split("\n").at(-1)).not.toMatch(/^\[(CRITICAL|MAJOR|MINOR)\]/u);
      }
    });

    it.each([
      [100, 30],
      [80, 15],
      [60, 10],
    ])("keeps state on the first page at budget %i x %i", async (w, h) => {
      const pages = paginateForDialog(text, w, h);
      expect(pages[0]).toMatch(/state=OPEN_FINDINGS_PRESENT/u);
    });
  });

  it("shows counts, commands and log on the first page at 100x30", async () => {
    const text = await render(snapshotOf(bigRecords()), PROJECT);
    const pages = paginateForDialog(text, 100, 30);
    expect(pages[0]).toMatch(/shown=100 of open=300/u);
    expect(pages[0]).toMatch(/commands: \/justice-review/u);
    expect(pages[0]).toMatch(/^log: /mu);
    expect(text.match(/^\[(CRITICAL|MAJOR|MINOR)\]/gmu)).toHaveLength(100);
  });
});
