import { describe, expect, it } from "vitest";
import {
  LOCATION_UNAVAILABLE,
  buildReviewDigest,
  REVIEW_DIGEST_LIMITS,
  SUMMARY_UNAVAILABLE,
  indexReviewRecords,
  resolveFindingDescription,
  sanitizeDisplayText,
  toDisplayTimestamp,
} from "../../../src/core/v2/review-digest";
import { aggregateReviews } from "../../../src/core/v2/review-aggregator";
import { deriveReviewScope } from "../../../src/core/v2/review-scope";
import { renderReviewDigestText } from "../../../src/runtime/review-digest-view";
import type {
  ObservationRecord,
  ResolutionMarker,
  ReviewItem,
} from "../../../src/core/v2/observation-model";
import type { ReviewSummaryItem } from "../../../src/core/v2/review-types";

type ReviewObservedOptions = {
  readonly sequence: number;
  readonly scope: string;
  readonly sessionId?: string;
  readonly writerId?: string;
  readonly items?: readonly ReviewItem[];
  readonly resolutionMarkers?: readonly ResolutionMarker[];
  readonly timestamp?: string;
};

function reviewItem(
  itemKey: string,
  severity: ReviewItem["severity"],
  options: { readonly summary?: string; readonly location?: string } = {},
): ReviewItem {
  return {
    itemKey,
    evidenceId: itemKey,
    severity,
    summary: options.summary ?? `summary of ${itemKey}`,
    location: options.location ?? "src/example.ts:10",
    status: "open",
  };
}

function reviewObserved(options: ReviewObservedOptions): ObservationRecord {
  return {
    schemaVersion: 1,
    sequence: options.sequence,
    timestamp: options.timestamp ?? `2026-07-15T00:00:0${options.sequence}Z`,
    agentId: "atlas",
    sessionId: options.sessionId ?? "session-1",
    writerId: options.writerId ?? "writer-1",
    recordType: "observation",
    taskId: "task-1",
    kind: "review_observed",
    reviewScope: options.scope,
    items: options.items ?? [],
    ...(options.resolutionMarkers === undefined
      ? {}
      : { resolutionMarkers: options.resolutionMarkers }),
  };
}

function firstOpen(records: readonly ObservationRecord[], scope: string): ReviewSummaryItem {
  const item = aggregateReviews(records).byScope.get(scope)?.open[0];
  if (item === undefined) throw new Error("no open item");
  return item;
}

describe("sanitizeDisplayText", () => {
  it("strips C0/C1, DEL, ESC sequences, bidi and zero-width controls", () => {
    expect(sanitizeDisplayText("a\u001b[31mb\u0007c\u202Ed\u200Be\u007Ff\u0085g", 200)).toBe(
      "a[31mbcdefg",
    );
  });
  it("collapses whitespace including newlines and tabs", () => {
    expect(sanitizeDisplayText("  a\n\tb   c ", 200)).toBe("a b c");
  });
  it("truncates with an ellipsis within the limit", () => {
    const out = sanitizeDisplayText("x".repeat(500), 200);
    expect(out).toHaveLength(200);
    expect(out?.endsWith("…")).toBe(true);
  });
  it("re-applies redaction for absolute paths", () => {
    expect(sanitizeDisplayText("see /home/alice/secret.ts", 200)).not.toContain("/home/alice");
  });
  it("redacts secrets split by control characters", () => {
    const path = sanitizeDisplayText("see /ho\u200Bme/al\u001bice/x.ts", 200);
    expect(path).toContain("[REDACTED_PATH]");
    expect(path).not.toMatch(/home|alice/);
    const cred = sanitizeDisplayText("api_\u0007key=fa\u202Eke-synthetic-value", 200);
    expect(cred).toContain("[REDACTED_CREDENTIAL]");
    expect(cred).not.toContain("fake-synthetic-value");
  });
  it("is idempotent on already-redacted text", () => {
    const once = sanitizeDisplayText("see /home/alice/secret.ts api_key=fake-synthetic-value", 200);
    expect(sanitizeDisplayText(once, 200)).toBe(once);
  });
  it("truncates without producing lone surrogates and drops lone surrogates in input", () => {
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u;
    const out = sanitizeDisplayText("😀".repeat(150), 200);
    expect(out!.length).toBeLessThanOrEqual(200);
    expect(out).not.toMatch(lone);
    expect(sanitizeDisplayText("a\uD800b", 200)).toBe("ab");
  });
  it.each([undefined, null, 1, {}, "", "   ", "\u001b\u0007"])("returns undefined for %p", (v) => {
    expect(sanitizeDisplayText(v, 200)).toBeUndefined();
  });
});

describe("toDisplayTimestamp", () => {
  it("regenerates ISO from a parsable timestamp", () => {
    expect(toDisplayTimestamp("2026-07-15T00:00:01Z")).toBe("2026-07-15T00:00:01.000Z");
  });
  it.each([undefined, 1, "not-a-date", "2026-07-15\u001b[2J"])("returns undefined for %p", (v) => {
    expect(toDisplayTimestamp(v)).toBeUndefined();
  });
});

describe("resolveFindingDescription", () => {
  const unavailable = {
    summary: SUMMARY_UNAVAILABLE,
    location: LOCATION_UNAVAILABLE,
    observedAt: undefined,
  };

  it("returns sanitized summary/location/observedAt for an exact ref match", () => {
    const records = [
      reviewObserved({
        sequence: 1,
        scope: "task-1",
        items: [
          reviewItem("major:foo", "major", {
            summary: `bad\u001b thing ${"s".repeat(400)}`,
            location: `src/${"l".repeat(300)}.ts`,
          }),
        ],
      }),
    ];
    const result = resolveFindingDescription(
      indexReviewRecords(records),
      "task-1",
      firstOpen(records, "task-1"),
    );
    expect(result.summary.length).toBeLessThanOrEqual(REVIEW_DIGEST_LIMITS.summaryChars);
    expect(result.summary.startsWith("bad thing ")).toBe(true);
    expect(result.summary.endsWith("…")).toBe(true);
    expect(result.location.length).toBeLessThanOrEqual(REVIEW_DIGEST_LIMITS.locationChars);
    expect(result.location.startsWith("src/lll")).toBe(true);
    expect(result.observedAt).toBe("2026-07-15T00:00:01.000Z");
  });

  it("returns exact values for a short ordinary item", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "task-1", items: [reviewItem("major:foo", "major")] }),
    ];
    expect(
      resolveFindingDescription(indexReviewRecords(records), "task-1", firstOpen(records, "task-1")),
    ).toEqual({
      summary: "summary of major:foo",
      location: "src/example.ts:10",
      observedAt: "2026-07-15T00:00:01.000Z",
    });
  });

  it("ambiguous match yields SUMMARY_UNAVAILABLE when two records share the ref", () => {
    const first = reviewObserved({
      sequence: 1,
      scope: "task-1",
      items: [reviewItem("major:foo", "major")],
    });
    const duplicate = reviewObserved({
      sequence: 1,
      scope: "task-1",
      items: [reviewItem("major:foo", "major", { summary: "other" })],
    });
    expect(
      resolveFindingDescription(
        indexReviewRecords([first, duplicate]),
        "task-1",
        firstOpen([first], "task-1"),
      ),
    ).toEqual(unavailable);
  });

  it("ambiguous match yields SUMMARY_UNAVAILABLE when one record repeats the itemKey", () => {
    const record = reviewObserved({
      sequence: 1,
      scope: "task-1",
      items: [
        reviewItem("major:foo", "major"),
        reviewItem("major:foo", "major", { summary: "dup" }),
      ],
    });
    expect(
      resolveFindingDescription(
        indexReviewRecords([record]),
        "task-1",
        firstOpen([record], "task-1"),
      ),
    ).toEqual(unavailable);
  });

  it("yields SUMMARY_UNAVAILABLE when the reviewScope differs from the matched record", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "task-1", items: [reviewItem("major:foo", "major")] }),
    ];
    expect(
      resolveFindingDescription(indexReviewRecords(records), "task-2", firstOpen(records, "task-1")),
    ).toEqual(unavailable);
  });

  it("yields SUMMARY_UNAVAILABLE when ref.evidenceId !== itemKey", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "task-1", items: [reviewItem("major:foo", "major")] }),
    ];
    const item = firstOpen(records, "task-1");
    const tampered = { ...item, ref: { ...item.ref, evidenceId: "other" } };
    expect(resolveFindingDescription(indexReviewRecords(records), "task-1", tampered)).toEqual(
      unavailable,
    );
  });

  it("does not match an item of the same itemKey in another scope", () => {
    const a = reviewObserved({
      sequence: 1,
      scope: "scope-a",
      items: [reviewItem("major:foo", "major", { summary: "from a" })],
    });
    const b = reviewObserved({
      sequence: 2,
      scope: "scope-b",
      items: [reviewItem("major:foo", "major", { summary: "from b" })],
    });
    const index = indexReviewRecords([a, b]);
    const itemB = firstOpen([a, b], "scope-b");
    expect(resolveFindingDescription(index, "scope-b", itemB).summary).toBe("from b");
    expect(resolveFindingDescription(index, "scope-a", itemB)).toEqual(unavailable);
  });

  it("index keys do not collide", () => {
    const one = reviewObserved({
      sequence: 1,
      scope: "task-1",
      sessionId: "a\u0000b",
      writerId: "c",
      items: [reviewItem("major:foo", "major", { summary: "one" })],
    });
    const two = reviewObserved({
      sequence: 1,
      scope: "task-1",
      sessionId: "a",
      writerId: "b\u0000c",
      items: [reviewItem("major:foo", "major", { summary: "two" })],
    });
    const index = indexReviewRecords([one, two]);
    expect(index.size).toBe(2);
    expect(resolveFindingDescription(index, "task-1", firstOpen([one], "task-1")).summary).toBe(
      "one",
    );
    expect(resolveFindingDescription(index, "task-1", firstOpen([two], "task-1")).summary).toBe(
      "two",
    );
  });

  it("keeps summary and sets location to UNAVAILABLE when only location is empty", () => {
    const records = [
      reviewObserved({
        sequence: 1,
        scope: "task-1",
        items: [reviewItem("major:foo", "major", { location: "  \u001b " })],
      }),
    ];
    const result = resolveFindingDescription(
      indexReviewRecords(records),
      "task-1",
      firstOpen(records, "task-1"),
    );
    expect(result.summary).toBe("summary of major:foo");
    expect(result.location).toBe(LOCATION_UNAVAILABLE);
  });

  it("sanitizes reviewScope too", () => {
    const scope = `\u001b[2J${"s".repeat(200)}`;
    const records = [
      reviewObserved({ sequence: 1, scope, items: [reviewItem("major:foo", "major")] }),
    ];
    const result = resolveFindingDescription(
      indexReviewRecords(records),
      scope,
      firstOpen(records, scope),
    );
    expect(result.summary).toBe("summary of major:foo");
    const shown = sanitizeDisplayText(scope, REVIEW_DIGEST_LIMITS.scopeChars);
    expect(shown).toBeDefined();
    expect(shown!.length).toBeLessThanOrEqual(80);
    expect(shown).not.toContain("\u001b");
  });
});

describe("buildReviewDigest", () => {
  const session = (sessionId: string) => ({ kind: "session", sessionId }) as const;
  const project = { kind: "project" } as const;
  const build = (records: readonly ObservationRecord[], target: Parameters<typeof buildReviewDigest>[2]) =>
    buildReviewDigest(records, aggregateReviews(records), target);
  const marker = (itemKey: string): ResolutionMarker => ({ itemKey, resolution: "explicit_marker" });

  it("returns NO_PROJECT_REVIEW_RECORDS when no review_observed exists", () => {
    for (const target of [session("session-1"), project]) {
      const digest = build([], target);
      expect(digest.state).toBe("NO_PROJECT_REVIEW_RECORDS");
      expect(digest.openTotal).toBe(0);
      expect(digest.findings).toEqual([]);
      expect(digest.latestProjectObservedAt).toBeUndefined();
      expect(digest.latestSessionObservedAt).toBeUndefined();
    }
  });

  it("returns NO_SESSION_ATTRIBUTED_OBSERVATION with otherAttributionOpen", () => {
    const records = [
      reviewObserved({
        sequence: 1,
        scope: "t",
        sessionId: "session-2",
        items: [reviewItem("a", "major"), reviewItem("b", "minor")],
      }),
    ];
    const digest = build(records, session("session-1"));
    expect(digest.state).toBe("NO_SESSION_ATTRIBUTED_OBSERVATION");
    expect(digest.otherAttributionOpen).toBe(2);
    expect(digest.findings).toEqual([]);
    expect(digest.openTotal).toBe(0);
    expect(digest.scopes).toBeUndefined();
  });

  it("returns SESSION_OBSERVED_NO_OPEN when the session wrote only a resolution", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "t", sessionId: "session-2", items: [reviewItem("a", "major")] }),
      reviewObserved({ sequence: 2, scope: "t", sessionId: "session-1", resolutionMarkers: [marker("a")] }),
    ];
    const digest = build(records, session("session-1"));
    expect(digest.state).toBe("SESSION_OBSERVED_NO_OPEN");
    expect(digest.openTotal).toBe(0);
    expect(digest.resolvedTotal).toBe(0);
    expect(digest.otherAttributionOpen).toBe(0);
  });

  it("returns PROJECT_OBSERVED_NO_OPEN when everything is resolved", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "t", items: [reviewItem("a", "major")] }),
      reviewObserved({ sequence: 2, scope: "t", resolutionMarkers: [marker("a")] }),
    ];
    const digest = build(records, project);
    expect(digest.state).toBe("PROJECT_OBSERVED_NO_OPEN");
    expect(digest.resolvedTotal).toBe(1);
    expect(digest.scope).toBe("PROJECT_ALL");
    expect(digest.otherAttributionOpen).toBeUndefined();
    expect(digest.latestSessionObservedAt).toBeUndefined();
  });

  it("returns OPEN_FINDINGS_PRESENT with severity counts and descriptions", () => {
    const records = [
      reviewObserved({
        sequence: 1,
        scope: "t",
        items: [reviewItem("a", "critical"), reviewItem("b", "minor")],
      }),
    ];
    const digest = build(records, session("session-1"));
    expect(digest.state).toBe("OPEN_FINDINGS_PRESENT");
    expect(digest.openTotal).toBe(2);
    expect(digest.openBySeverity).toEqual({ critical: 1, major: 0, minor: 1 });
    expect(digest.findings[0]).toEqual({
      severity: "critical",
      reviewScope: "Scope 1",
      summary: "summary of a",
      location: "src/example.ts:10",
      observedAt: "2026-07-15T00:00:01.000Z",
    });
    expect(digest.omittedFindings).toBe(0);
  });

  it("keeps resolution written by another session", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "t", sessionId: "S1", items: [reviewItem("k", "major")] }),
      reviewObserved({ sequence: 2, scope: "t", sessionId: "S2", resolutionMarkers: [marker("k")] }),
    ];
    const s1 = build(records, session("S1"));
    expect(s1.openTotal).toBe(0);
    expect(s1.resolvedTotal).toBe(1);
    expect(s1.state).toBe("SESSION_OBSERVED_NO_OPEN");
    const s2 = build(records, session("S2"));
    expect(s2.resolvedTotal).toBe(0);
    expect(s2.openTotal).toBe(0);
  });

  it("attributes to the latest observing session only", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "t", sessionId: "S1", items: [reviewItem("k", "major")] }),
      reviewObserved({ sequence: 2, scope: "t", sessionId: "S2", items: [reviewItem("k", "major")] }),
    ];
    expect(build(records, session("S2")).openTotal).toBe(1);
    const s1 = build(records, session("S1"));
    expect(s1.openTotal).toBe(0);
    expect(s1.otherAttributionOpen).toBe(1);
  });

  it("differs from pre-filtering records by session", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "t", sessionId: "S1", items: [reviewItem("k", "major")] }),
      reviewObserved({ sequence: 2, scope: "t", sessionId: "S2", resolutionMarkers: [marker("k")] }),
    ];
    const prefiltered = records.filter((r) => r.sessionId === "S1");
    expect(buildReviewDigest(prefiltered, aggregateReviews(prefiltered), session("S1")).openTotal).toBe(1);
    expect(build(records, session("S1")).openTotal).toBe(0);
    expect(build(records, session("S1")).resolvedTotal).toBe(1);
  });

  it("counts open by state, not by severity arrays", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "t", items: [reviewItem("c", "critical")] }),
      reviewObserved({ sequence: 2, scope: "t", resolutionMarkers: [marker("c")] }),
    ];
    const digest = build(records, project);
    expect(digest.openBySeverity.critical).toBe(0);
    expect(digest.openTotal).toBe(0);
    expect(digest.resolvedTotal).toBe(1);
  });

  it("orders by severity, reviewScope, observedAt desc, itemKey", () => {
    const named = (key: string, severity: ReviewItem["severity"]) => reviewItem(key, severity);
    const records = [
      reviewObserved({ sequence: 1, scope: "b", items: [named("c2", "critical")] }),
      reviewObserved({ sequence: 2, scope: "a", items: [named("c1", "critical")] }),
      reviewObserved({ sequence: 3, scope: "a", items: [named("c0", "critical")] }),
      reviewObserved({ sequence: 4, scope: "a", items: [named("n-b", "minor"), named("n-a", "minor")] }),
      reviewObserved({ sequence: 5, scope: "a", items: [named("m1", "major")] }),
    ];
    const digest = build(records, project);
    expect(digest.findings.map((f) => f.summary)).toEqual([
      "summary of c0",
      "summary of c1",
      "summary of c2",
      "summary of m1",
      "summary of n-a",
      "summary of n-b",
    ]);
  });

  it("places findings without observedAt after dated ones", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "a", timestamp: "garbage", items: [reviewItem("x", "major")] }),
      reviewObserved({ sequence: 2, scope: "a", items: [reviewItem("y", "major")] }),
    ];
    expect(build(records, project).findings.map((f) => f.summary)).toEqual([
      "summary of y",
      "summary of x",
    ]);
  });

  it("caps findings at 100 and reports omittedFindings", () => {
    const items = Array.from({ length: 130 }, (_, i) => reviewItem(`k-${String(i).padStart(3, "0")}`, "minor"));
    const digest = build([reviewObserved({ sequence: 1, scope: "t", items })], project);
    expect(digest.findings).toHaveLength(100);
    expect(digest.omittedFindings).toBe(30);
    expect(digest.openTotal).toBe(130);
    expect(digest.findings[0]?.summary).toBe("summary of k-000");
  });

  it("caps project scopes at 20 ordered by open desc then name", () => {
    const records = Array.from({ length: 25 }, (_, i) => {
      const name = `scope-${String(i).padStart(2, "0")}`;
      const items = i === 24 ? [reviewItem("p", "minor"), reviewItem("q", "minor")] : [reviewItem(`i-${i}`, "minor")];
      return reviewObserved({ sequence: i + 1, scope: name, timestamp: "2026-07-15T00:00:01Z", items });
    });
    const digest = build(records, project);
    expect(digest.scopes).toHaveLength(20);
    expect(digest.omittedScopes).toBe(5);
    expect(digest.scopes?.[0]).toEqual({ reviewScope: "Scope 25", open: 2, resolved: 0 });
    expect(digest.scopes?.[1]?.reviewScope).toBe("Scope 1");
    expect(digest.scopes?.[19]?.reviewScope).toBe("Scope 19");
  });

  it("includes zero-finding scopes in project scope rows without label gaps", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "a", items: [reviewItem("x", "major")] }),
      reviewObserved({ sequence: 2, scope: "b", items: [] }),
      reviewObserved({ sequence: 3, scope: "c", items: [reviewItem("y", "minor")] }),
    ];
    const digest = build(records, project);
    expect(digest.scopes).toEqual([
      { reviewScope: "Scope 1", open: 1, resolved: 0 },
      { reviewScope: "Scope 3", open: 1, resolved: 0 },
      { reviewScope: "Scope 2", open: 0, resolved: 0 },
    ]);
    expect(digest.omittedScopes).toBe(0);
  });

  it("counts zero-finding scopes toward the project scope cap", () => {
    const records = Array.from({ length: 22 }, (_, i) =>
      reviewObserved({ sequence: i + 1, scope: `scope-${String(i).padStart(2, "0")}`, items: [] }),
    );
    const digest = build(records, project);
    expect(digest.scopes).toHaveLength(20);
    expect(digest.omittedScopes).toBe(2);
  });

  it("counts itemKeys appearing in more than one scope", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "a", items: [reviewItem("dup", "major"), reviewItem("solo", "minor")] }),
      reviewObserved({ sequence: 2, scope: "b", items: [reviewItem("dup", "major")] }),
    ];
    expect(build(records, project).itemKeysInMultipleScopes).toBe(1);
    expect(build(records, project).openTotal).toBe(3);
  });

  it.each([
    [{ kind: "session", sessionId: "session-1" }, "CURRENT_SESSION"],
    [{ kind: "project" }, "PROJECT_ALL"],
  ] as const)("never exposes internal identifiers (%o -> %s)", (target, label) => {
    const records = [
      reviewObserved({
        sequence: 1,
        scope: "t",
        items: [reviewItem("item-key-1", "major", { summary: "alpha finding" })],
      }),
      reviewObserved({ sequence: 2, scope: "t", resolutionMarkers: [marker("item-key-1")] }),
      reviewObserved({
        sequence: 3,
        scope: "u",
        items: [reviewItem("item-key-2", "minor", { summary: "beta finding" })],
      }),
    ];
    const digest = buildReviewDigest(records, aggregateReviews(records), target);
    expect(digest.scope).toBe(label);
    expect(digest.findings).toHaveLength(1);
    expect(JSON.stringify(digest)).not.toMatch(
      /session-1|writer-1|item-key-|"ref"|evidenceId|sequence|"target"|sessionId/,
    );
  });

  it("shows opaque labels even for control-character and oversized raw scopes", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: `\u001b[2J${"s".repeat(200)}`, items: [reviewItem("a", "major")] }),
      reviewObserved({ sequence: 2, scope: "\u001b", items: [reviewItem("b", "major")] }),
    ];
    const digest = build(records, project);
    const scopes = digest.findings.map((f) => f.reviewScope);
    expect(scopes).toEqual(["Scope 1", "Scope 2"]);
    expect(JSON.stringify(digest)).not.toContain("\\u001b");
  });

  it("keeps session and project latest observation times separate", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "a", sessionId: "S1", items: [reviewItem("x", "major")] }),
      reviewObserved({ sequence: 5, scope: "b", sessionId: "S2", items: [reviewItem("y", "major")] }),
    ];
    const digest = build(records, session("S1"));
    expect(digest.latestSessionObservedAt).toBe("2026-07-15T00:00:01.000Z");
    expect(digest.latestProjectObservedAt).toBe("2026-07-15T00:00:05.000Z");
    const projectDigest = build(records, project);
    expect(projectDigest.latestSessionObservedAt).toBeUndefined();
    expect(projectDigest.latestProjectObservedAt).toBe("2026-07-15T00:00:05.000Z");
  });

  it("reports undefined latest time when timestamps are unparsable or absent", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "a", timestamp: "garbage", items: [reviewItem("x", "major")] }),
    ];
    const digest = build(records, session("session-1"));
    expect(digest.latestSessionObservedAt).toBeUndefined();
    expect(digest.latestProjectObservedAt).toBeUndefined();
    const other = build(records, session("nobody"));
    expect(other.latestSessionObservedAt).toBeUndefined();
  });

  it("produces identical output for identical input", () => {
    const records = [
      reviewObserved({ sequence: 1, scope: "b", items: [reviewItem("x", "major"), reviewItem("y", "minor")] }),
      reviewObserved({ sequence: 2, scope: "a", items: [reviewItem("z", "critical")] }),
    ];
    expect(build(records, project)).toStrictEqual(build(records, project));
    expect(build(records, session("session-1"))).toStrictEqual(build(records, session("session-1")));
  });
});

describe("review digest scope labels (F-001: no internal identifiers)", () => {
  const SESSION_ID = "synthetic-session-aaa";
  const CALL_ID = "synthetic-call-111";
  const TASK_ID = "synthetic-task-xyz";
  const scopeCall = deriveReviewScope({ sessionId: SESSION_ID, callId: CALL_ID });
  const scopeTool = deriveReviewScope({ sessionId: SESSION_ID, toolName: "synthetic-tool-name" });
  const scopeTask = deriveReviewScope({ taskId: TASK_ID, sessionId: SESSION_ID });
  const project = { kind: "project" } as const;
  const marker = (itemKey: string): ResolutionMarker => ({ itemKey, resolution: "explicit_marker" });
  const build = (records: readonly ObservationRecord[], target: Parameters<typeof buildReviewDigest>[2]) =>
    buildReviewDigest(records, aggregateReviews(records), target);
  const RAW = /synthetic-(session|call|task|tool)/;

  async function renderText(records: readonly ObservationRecord[], target: Parameters<typeof buildReviewDigest>[2]) {
    const logReader = {
      readAllWithIntegrity: async () => ({ records, integrity: { hasIntegrityViolation: false } }),
      readAll: async () => records,
      getLastReadIntegrity: () => ({ hasIntegrityViolation: false }),
      getRotationHealth: () => ({ consecutiveFailures: 0, degraded: false, lastError: undefined }),
      getLastSuccessfulWriteAt: () => "2026-07-19T12:00:00.000Z",
    } as unknown as Parameters<typeof renderReviewDigestText>[0]["logReader"];
    return renderReviewDigestText({ logReader, target, now: () => "2026-07-20T00:00:00.000Z" });
  }

  const records = (): ObservationRecord[] => [
    reviewObserved({ sequence: 1, scope: scopeCall, sessionId: SESSION_ID, items: [reviewItem("a", "critical")] }),
    reviewObserved({ sequence: 2, scope: scopeTool, sessionId: SESSION_ID, items: [reviewItem("b", "major")] }),
    reviewObserved({ sequence: 3, scope: scopeTask, sessionId: SESSION_ID, items: [reviewItem("c", "minor")] }),
  ];

  it("uses real deriveReviewScope output containing internal identifiers", () => {
    expect(scopeCall).toContain(SESSION_ID);
    expect(scopeCall).toContain(CALL_ID);
    expect(scopeTool).toContain(SESSION_ID);
    expect(scopeTask).toBe(TASK_ID);
  });

  it("Current Session digest and text expose no raw session/call/task ids", async () => {
    const target = { kind: "session", sessionId: SESSION_ID } as const;
    const digest = build(records(), target);
    expect(digest.openTotal).toBe(3);
    expect(digest.openBySeverity).toEqual({ critical: 1, major: 1, minor: 1 });
    expect(digest.findings).toHaveLength(3);
    expect(JSON.stringify(digest)).not.toMatch(RAW);
    for (const f of digest.findings) expect(f.reviewScope).toMatch(/^Scope \d+$/);
    const text = await renderText(records(), target);
    expect(text).not.toMatch(RAW);
    expect(text).toMatch(/scope=Scope \d+/);
  });

  it("Project All findings and scope rows use matching opaque labels without raw ids", async () => {
    const digest = build(records(), project);
    expect(JSON.stringify(digest)).not.toMatch(RAW);
    const findingLabels = digest.findings.map((f) => f.reviewScope);
    const rowLabels = (digest.scopes ?? []).map((r) => r.reviewScope);
    expect(new Set(findingLabels).size).toBe(3);
    expect(new Set(rowLabels).size).toBe(3);
    for (const l of findingLabels) expect(rowLabels).toContain(l);
    // raw order: scopeTask < scopeCall < scopeTool by string comparison
    const order = [scopeCall, scopeTool, scopeTask].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const byItem = new Map(digest.findings.map((f) => [f.summary, f.reviewScope]));
    const expectLabel = (scope: string, item: string) =>
      expect(byItem.get(`summary of ${item}`)).toBe(`Scope ${order.indexOf(scope) + 1}`);
    expectLabel(scopeCall, "a");
    expectLabel(scopeTool, "b");
    expectLabel(scopeTask, "c");
    const text = await renderText(records(), project);
    expect(text).not.toMatch(RAW);
  });

  it("labels stay stable when scopes beyond the display caps exist", () => {
    const many = Array.from({ length: 25 }, (_, i) =>
      reviewObserved({
        sequence: i + 1,
        scope: deriveReviewScope({ sessionId: SESSION_ID, callId: `synthetic-call-${String(i).padStart(2, "0")}` }),
        sessionId: SESSION_ID,
        timestamp: "2026-07-15T00:00:01Z",
        items: [reviewItem(`i-${i}`, "minor")],
      }),
    );
    const digest = build(many, project);
    expect(digest.scopes).toHaveLength(20);
    expect(digest.omittedScopes).toBe(5);
    // all open=1, ties by raw scope: first displayed row is the smallest raw scope = Scope 1
    expect(digest.scopes?.[0]?.reviewScope).toBe("Scope 1");
    expect(digest.scopes?.[19]?.reviewScope).toBe("Scope 20");
    const subset = build(many.slice(0, 20), project);
    expect(subset.scopes?.map((r) => r.reviewScope)).toEqual(digest.scopes?.map((r) => r.reviewScope));
    expect(JSON.stringify(digest)).not.toMatch(RAW);
    // the 25th (largest raw) scope gets Scope 25 even though it is omitted from rows
    const last = build([...many.slice(0, 24), ...many.slice(24)].reverse(), project);
    expect(last.findings.find((f) => f.summary === "summary of i-24")?.reviewScope).toBe("Scope 25");
  });

  it("labels do not change resolution or attribution", () => {
    const recs = [
      reviewObserved({ sequence: 1, scope: scopeCall, sessionId: "synthetic-session-aaa", items: [reviewItem("k", "major")] }),
      reviewObserved({ sequence: 2, scope: scopeCall, sessionId: "synthetic-session-bbb", resolutionMarkers: [marker("k")] }),
    ];
    const s1 = build(recs, { kind: "session", sessionId: "synthetic-session-aaa" });
    expect(s1.openTotal).toBe(0);
    expect(s1.resolvedTotal).toBe(1);
    const p = build(recs, project);
    expect(p.scopes).toEqual([{ reviewScope: "Scope 1", open: 0, resolved: 1 }]);
  });
});
