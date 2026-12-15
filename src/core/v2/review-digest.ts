// src/core/v2/review-digest.ts
// Pure display helpers for the Review Summary UX (Issue #463): safe display
// sanitization and Finding description lookup. No @opencode-ai/* imports.
import type { ObservationRecord, PersistedLogRecord, ReviewItem } from "./observation-model";
import { redactForPersistence, sliceCodeUnitsSafe } from "./redaction";
import type { ReviewSummaryItem } from "./review-types";

export const REVIEW_DIGEST_LIMITS = {
  findings: 100,
  scopes: 20,
  summaryChars: 200,
  locationChars: 120,
  scopeChars: 80,
} as const;

export const SUMMARY_UNAVAILABLE = "SUMMARY_UNAVAILABLE";
export const LOCATION_UNAVAILABLE = "UNAVAILABLE";

const LONE_SURROGATE = "|[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])|(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]";
const CONTROL_CLASS =
  "[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F-\\u009F\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFEFF]";
const CONTROL_RE = new RegExp(CONTROL_CLASS, "u");
const STRIP_RE = new RegExp(CONTROL_CLASS + LONE_SURROGATE, "gu");

/** Returns a single-line, redacted, bounded string, or undefined when it cannot be shown safely. */
export function sanitizeDisplayText(value: unknown, maxChars: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const collapsed = value.replace(STRIP_RE, "").replace(/\s+/gu, " ").trim();
  let text = redactForPersistence(collapsed);
  if (text.length > maxChars) {
    text = sliceCodeUnitsSafe(text, maxChars - 1) + "…";
  }
  if (text.length === 0 || CONTROL_RE.test(text)) return undefined;
  return text;
}

/** Regenerates an ISO timestamp from a parsable string; never echoes the raw input. */
export function toDisplayTimestamp(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return undefined;
  return new Date(ms).toISOString();
}

type ReviewObservedEntry = Extract<ObservationRecord, { readonly kind: "review_observed" }>;

declare const reviewRecordIndexBrand: unique symbol;
export type ReviewRecordIndex = ReadonlyMap<string, readonly ReviewObservedEntry[]> & {
  readonly [reviewRecordIndexBrand]?: never;
};

function shardKey(
  agentId: string,
  sessionId: string,
  writerId: string,
  sequence: number,
): string {
  return JSON.stringify([agentId, sessionId, writerId, sequence]);
}

export function indexReviewRecords(records: readonly PersistedLogRecord[]): ReviewRecordIndex {
  const map = new Map<string, ReviewObservedEntry[]>();
  for (const record of records) {
    if (record.recordType !== "observation" || record.kind !== "review_observed") continue;
    const key = shardKey(record.agentId, record.sessionId, record.writerId, record.sequence);
    const bucket = map.get(key);
    if (bucket) bucket.push(record);
    else map.set(key, [record]);
  }
  return map;
}

export type FindingDescription = {
  readonly summary: string;
  readonly location: string;
  readonly observedAt: string | undefined;
};

const UNAVAILABLE: FindingDescription = {
  summary: SUMMARY_UNAVAILABLE,
  location: LOCATION_UNAVAILABLE,
  observedAt: undefined,
};

export function resolveFindingDescription(
  index: ReviewRecordIndex,
  reviewScope: string,
  item: ReviewSummaryItem,
): FindingDescription {
  const ref = item.ref;
  if (ref.kind !== "full" || ref.evidenceId !== item.itemKey) return UNAVAILABLE;
  const bucket = index.get(shardKey(ref.agentId, ref.sessionId, ref.writerId, ref.sequence));
  if (bucket?.length !== 1) return UNAVAILABLE;
  const record = bucket[0];
  if (record === undefined || record.reviewScope !== reviewScope) return UNAVAILABLE;
  const matches = record.items.filter((candidate: ReviewItem) => candidate.itemKey === item.itemKey);
  if (matches.length !== 1) return UNAVAILABLE;
  const match = matches[0];
  const summary = sanitizeDisplayText(match?.summary, REVIEW_DIGEST_LIMITS.summaryChars);
  if (summary === undefined) return UNAVAILABLE;
  return {
    summary,
    location:
      sanitizeDisplayText(match?.location, REVIEW_DIGEST_LIMITS.locationChars) ?? LOCATION_UNAVAILABLE,
    observedAt: toDisplayTimestamp(record.timestamp),
  };
}
