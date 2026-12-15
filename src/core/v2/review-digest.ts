// src/core/v2/review-digest.ts
// Pure display helpers for the Review Summary UX (Issue #463): safe display
// sanitization and Finding description lookup. No @opencode-ai/* imports.
import type { ObservationRecord, PersistedLogRecord, ReviewItem } from "./observation-model";
import { redactForPersistence, sliceCodeUnitsSafe } from "./redaction";
import type { ReviewSummary, ReviewSummaryItem } from "./review-types";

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

// ---------------------------------------------------------------------------
// Digest projection (Task 2)
// ---------------------------------------------------------------------------

/** Input only (carries a Session ID); never copied into the output digest. */
export type ReviewDigestTarget =
  | { readonly kind: "session"; readonly sessionId: string }
  | { readonly kind: "project" };
export type ReviewDigestScopeLabel = "CURRENT_SESSION" | "PROJECT_ALL";
export type ReviewDigestState =
  | "NO_PROJECT_REVIEW_RECORDS"
  | "NO_SESSION_ATTRIBUTED_OBSERVATION"
  | "SESSION_OBSERVED_NO_OPEN"
  | "PROJECT_OBSERVED_NO_OPEN"
  | "OPEN_FINDINGS_PRESENT";
export type ReviewDigestFinding = {
  readonly severity: "critical" | "major" | "minor";
  readonly reviewScope: string;
  readonly summary: string;
  readonly location: string;
  readonly observedAt: string | undefined;
};
export type ReviewDigestScopeRow = {
  readonly reviewScope: string;
  readonly open: number;
  readonly resolved: number;
};
export type ReviewDigest = {
  readonly scope: ReviewDigestScopeLabel;
  readonly state: ReviewDigestState;
  readonly latestSessionObservedAt: string | undefined;
  readonly latestProjectObservedAt: string | undefined;
  readonly openTotal: number;
  readonly resolvedTotal: number;
  readonly openBySeverity: {
    readonly critical: number;
    readonly major: number;
    readonly minor: number;
  };
  readonly findings: readonly ReviewDigestFinding[];
  readonly omittedFindings: number;
  readonly otherAttributionOpen: number | undefined;
  readonly scopes: readonly ReviewDigestScopeRow[] | undefined;
  readonly omittedScopes: number;
  readonly itemKeysInMultipleScopes: number;
};

type DigestEntry = {
  readonly scope: string;
  readonly item: ReviewSummaryItem;
  readonly open: boolean;
};

const SEVERITY_RANK = { critical: 0, major: 1, minor: 2 } as const;

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function latestTimestamp(values: readonly (string | undefined)[]): string | undefined {
  let latest: string | undefined;
  for (const value of values) {
    if (value !== undefined && (latest === undefined || value > latest)) latest = value;
  }
  return latest;
}

export function buildReviewDigest(
  records: readonly PersistedLogRecord[],
  summary: ReviewSummary,
  target: ReviewDigestTarget,
): ReviewDigest {
  const reviewRecords: ReviewObservedEntry[] = [];
  for (const record of records) {
    if (record.recordType === "observation" && record.kind === "review_observed") {
      reviewRecords.push(record);
    }
  }

  const all: DigestEntry[] = [];
  for (const [scope, scopeSummary] of summary.byScope) {
    for (const item of scopeSummary.open) all.push({ scope, item, open: true });
    for (const item of scopeSummary.resolved) all.push({ scope, item, open: false });
  }
  // Opaque per-digest labels: internal scope ids (Session/Call/Task IDs) are never displayed.
  // Computed from ALL scopes so display caps never change a label.
  const scopeLabels = new Map<string, string>();
  [...summary.byScope.keys()]
    .sort(compareStrings)
    .forEach((rawScope, i) => scopeLabels.set(rawScope, `Scope ${i + 1}`));
  const labelOf = (rawScope: string): string => scopeLabels.get(rawScope) ?? LOCATION_UNAVAILABLE;
  const isSession = target.kind === "session";
  const attributed = isSession
    ? all.filter((entry) => entry.item.ref.sessionId === target.sessionId)
    : all;

  const openEntries = attributed.filter((entry) => entry.open);
  const openTotal = openEntries.length;
  const resolvedTotal = attributed.length - openTotal;
  const openBySeverity = { critical: 0, major: 0, minor: 0 };
  for (const entry of openEntries) openBySeverity[entry.item.severity] += 1;

  const sessionRecords = isSession
    ? reviewRecords.filter((record) => record.sessionId === target.sessionId)
    : [];

  let state: ReviewDigestState;
  if (reviewRecords.length === 0) state = "NO_PROJECT_REVIEW_RECORDS";
  else if (isSession && attributed.length === 0 && sessionRecords.length === 0) {
    state = "NO_SESSION_ATTRIBUTED_OBSERVATION";
  } else if (openTotal > 0) state = "OPEN_FINDINGS_PRESENT";
  else state = isSession ? "SESSION_OBSERVED_NO_OPEN" : "PROJECT_OBSERVED_NO_OPEN";

  const totalOpen = all.reduce((count, entry) => count + (entry.open ? 1 : 0), 0);
  const index = indexReviewRecords(records);
  const described = openEntries.map((entry) => ({
    entry,
    description: resolveFindingDescription(index, entry.scope, entry.item),
  }));
  described.sort((a, b) => {
    const bySeverity = SEVERITY_RANK[a.entry.item.severity] - SEVERITY_RANK[b.entry.item.severity];
    if (bySeverity !== 0) return bySeverity;
    const byScope = compareStrings(a.entry.scope, b.entry.scope);
    if (byScope !== 0) return byScope;
    const at = a.description.observedAt;
    const bt = b.description.observedAt;
    if (at !== bt) {
      if (at === undefined) return 1;
      if (bt === undefined) return -1;
      return at > bt ? -1 : 1;
    }
    return compareStrings(a.entry.item.itemKey, b.entry.item.itemKey);
  });
  const shown = described.slice(0, REVIEW_DIGEST_LIMITS.findings);
  const findings: ReviewDigestFinding[] = shown.map(({ entry, description }) => ({
    severity: entry.item.severity,
    reviewScope: labelOf(entry.scope),
    summary: description.summary,
    location: description.location,
    observedAt: description.observedAt,
  }));

  let scopes: ReviewDigestScopeRow[] | undefined;
  let omittedScopes = 0;
  if (!isSession) {
    // Seed every observed scope so scopes with zero findings still get a row.
    const rows = new Map<string, { open: number; resolved: number }>();
    for (const rawScope of summary.byScope.keys()) rows.set(rawScope, { open: 0, resolved: 0 });
    for (const entry of attributed) {
      const row = rows.get(entry.scope) ?? { open: 0, resolved: 0 };
      if (entry.open) row.open += 1;
      else row.resolved += 1;
      rows.set(entry.scope, row);
    }
    const sorted = [...rows.entries()].sort(
      ([nameA, a], [nameB, b]) => b.open - a.open || compareStrings(nameA, nameB),
    );
    omittedScopes = Math.max(0, sorted.length - REVIEW_DIGEST_LIMITS.scopes);
    scopes = sorted.slice(0, REVIEW_DIGEST_LIMITS.scopes).map(([name, row]) => ({
      reviewScope: labelOf(name),
      open: row.open,
      resolved: row.resolved,
    }));
  }

  const scopesByItemKey = new Map<string, Set<string>>();
  for (const entry of attributed) {
    const set = scopesByItemKey.get(entry.item.itemKey) ?? new Set<string>();
    set.add(entry.scope);
    scopesByItemKey.set(entry.item.itemKey, set);
  }
  let itemKeysInMultipleScopes = 0;
  for (const set of scopesByItemKey.values()) if (set.size > 1) itemKeysInMultipleScopes += 1;

  return {
    scope: isSession ? "CURRENT_SESSION" : "PROJECT_ALL",
    state,
    latestSessionObservedAt: isSession
      ? latestTimestamp(sessionRecords.map((r) => toDisplayTimestamp(r.timestamp)))
      : undefined,
    latestProjectObservedAt: latestTimestamp(reviewRecords.map((r) => toDisplayTimestamp(r.timestamp))),
    openTotal,
    resolvedTotal,
    openBySeverity,
    findings,
    omittedFindings: openTotal - findings.length,
    otherAttributionOpen: isSession ? totalOpen - openTotal : undefined,
    scopes,
    omittedScopes,
    itemKeysInMultipleScopes,
  };
}
