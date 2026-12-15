import { describe, expect, it } from "vitest";
import {
  LOCATION_UNAVAILABLE,
  REVIEW_DIGEST_LIMITS,
  SUMMARY_UNAVAILABLE,
  indexReviewRecords,
  resolveFindingDescription,
  sanitizeDisplayText,
  toDisplayTimestamp,
} from "../../../src/core/v2/review-digest";
import { aggregateReviews } from "../../../src/core/v2/review-aggregator";
import type { ObservationRecord, ReviewItem } from "../../../src/core/v2/observation-model";
import type { ReviewSummaryItem } from "../../../src/core/v2/review-types";

type ReviewObservedOptions = {
  readonly sequence: number;
  readonly scope: string;
  readonly sessionId?: string;
  readonly writerId?: string;
  readonly items?: readonly ReviewItem[];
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
    timestamp: `2026-07-15T00:00:0${options.sequence}Z`,
    agentId: "atlas",
    sessionId: options.sessionId ?? "session-1",
    writerId: options.writerId ?? "writer-1",
    recordType: "observation",
    taskId: "task-1",
    kind: "review_observed",
    reviewScope: options.scope,
    items: options.items ?? [],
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
