// src/runtime/review-digest-view.ts
// Review Summary UX (Issue #463): single-snapshot read and string formatting of the Review Digest.
// Fail-open: no exception (and no exception text) ever reaches the output.
import type { DurableLogSnapshot } from "../core/v2/observation-model";
import {
  buildReviewDigest,
  toDisplayTimestamp,
  type ReviewDigest,
  type ReviewDigestState,
  type ReviewDigestTarget,
} from "../core/v2/review-digest";
import { project } from "../core/v2/state-projection";
import type { ReadOnlyObservationLog } from "./observation-log-store";

export type ReviewDigestHealth = {
  readonly recordCount: number;
  readonly shardCount: number;
  readonly integrity: "VIOLATION_OBSERVED" | "NO_VIOLATION_OBSERVED" | "UNKNOWN";
  readonly rotation: "OK" | "DEGRADED" | "UNKNOWN";
  readonly lastWrite: string | undefined;
};

const COMMANDS_LINE = "commands: /justice-review /justice-review-project /justice-review-raw";
const UNKNOWN = "UNKNOWN";

export const REVIEW_DIGEST_LOG_READ_FAILED_TEXT: string = [
  "Justice review digest — state=LOG_READ_FAILED",
  "The review log could not be read. Whether findings exist is unknown.",
  COMMANDS_LINE,
].join("\n");

const STATE_SENTENCES: Readonly<Record<ReviewDigestState, string>> = {
  NO_PROJECT_REVIEW_RECORDS:
    "No review observations were returned from the log. Whether findings exist is unknown.",
  NO_SESSION_ATTRIBUTED_OBSERVATION:
    "No review observation is directly attributed to this session (attribution unknown; observation range limited).",
  SESSION_OBSERVED_NO_OPEN:
    "No open finding in the observations attributed to this session. This is not a verdict that there are no problems.",
  PROJECT_OBSERVED_NO_OPEN:
    "No open finding in the observed review records. This is not a verdict that there are no problems.",
  OPEN_FINDINGS_PRESENT:
    "Open findings are listed below by severity. They do not by themselves require a fix, a stop or another review.",
};

function safeShardCount(snapshot: DurableLogSnapshot): number {
  const keys = new Set<string>();
  for (const record of snapshot.records) {
    const part = (value: unknown): string => (typeof value === "string" ? value : "corrupted");
    keys.add(JSON.stringify([part(record.agentId), part(record.sessionId), part(record.writerId)]));
  }
  return keys.size;
}

function integrityOf(snapshot: DurableLogSnapshot): ReviewDigestHealth["integrity"] {
  try {
    const flag: unknown = snapshot.integrity?.hasIntegrityViolation;
    if (flag === true) return "VIOLATION_OBSERVED";
    if (flag === false) return "NO_VIOLATION_OBSERVED";
  } catch {
    /* fall through to UNKNOWN */
  }
  return "UNKNOWN";
}

/** Never throws. Integrity comes only from the snapshot; unobtainable values become UNKNOWN/undefined. */
export function buildDigestHealth(
  logReader: ReadOnlyObservationLog,
  snapshot: DurableLogSnapshot,
): ReviewDigestHealth {
  let rotation: ReviewDigestHealth["rotation"] = "UNKNOWN";
  try {
    const health = logReader.getRotationHealth?.();
    if (typeof health?.degraded === "boolean") rotation = health.degraded ? "DEGRADED" : "OK";
  } catch {
    rotation = "UNKNOWN";
  }
  let lastWrite: string | undefined;
  try {
    lastWrite = toDisplayTimestamp(logReader.getLastSuccessfulWriteAt?.());
  } catch {
    lastWrite = undefined;
  }
  let shardCount = 0;
  let recordCount = 0;
  try {
    shardCount = safeShardCount(snapshot);
    recordCount = snapshot.records.length;
  } catch {
    // keep the zero defaults
  }
  return {
    recordCount,
    shardCount,
    integrity: integrityOf(snapshot),
    rotation,
    lastWrite,
  };
}

export function formatReviewDigest(digest: ReviewDigest, health: ReviewDigestHealth): string {
  const isSession = digest.scope === "CURRENT_SESSION";
  const lines: string[] = [];
  lines.push(
    isSession
      ? "Justice review digest — scope=CURRENT_SESSION (observations directly attributed to this session only)"
      : "Justice review digest — scope=PROJECT_ALL (all review observations in this project)",
  );
  lines.push(`state=${digest.state}`);
  lines.push(STATE_SENTENCES[digest.state]);
  lines.push(
    `open=${digest.openTotal} resolved=${digest.resolvedTotal} | open by severity: critical=${digest.openBySeverity.critical} major=${digest.openBySeverity.major} minor=${digest.openBySeverity.minor}`,
  );
  if (isSession) {
    lines.push(
      "coverage: does not cover the current Task or parent/child sessions; zero findings here does not mean no problems.",
    );
    lines.push(
      `other sessions or unattributed: open=${digest.otherAttributionOpen ?? 0} (see /justice-review-project)`,
    );
  }
  if (health.integrity === "VIOLATION_OBSERVED") {
    lines.push(
      "PARTIAL: the log snapshot has integrity violations; only the confirmed range is shown and it is not a complete observation.",
    );
  }
  lines.push(`shown=${digest.findings.length} of open=${digest.openTotal}`);
  if (digest.omittedFindings > 0) {
    lines.push(
      `omitted=${digest.omittedFindings} (see /justice-review-raw for the aggregate JSON; it does not include descriptions)`,
    );
  }
  if (digest.itemKeysInMultipleScopes > 0) {
    lines.push(
      `note: ${digest.itemKeysInMultipleScopes} itemKey(s) appear in more than one review scope (not necessarily independent findings)`,
    );
  }
  lines.push(COMMANDS_LINE);
  lines.push(
    "This is a diagnostic of observed review logs, not a formal quality verdict or authorization. No action is required by this summary alone.",
  );
  lines.push(
    `log: records_returned=${health.recordCount}${health.recordCount === 0 ? " (none returned; absence in the log is not confirmed)" : ""} shards=${health.shardCount} integrity=${health.integrity} completeness=${health.integrity === "VIOLATION_OBSERVED" ? "PARTIAL" : "UNKNOWN"} rotation=${health.rotation} lastWrite=${health.lastWrite ?? UNKNOWN}`,
  );
  if (isSession) {
    lines.push(
      `latest review observation: session=${digest.latestSessionObservedAt ?? UNKNOWN} project=${digest.latestProjectObservedAt ?? UNKNOWN}`,
    );
  } else {
    lines.push(`latest review observation: project=${digest.latestProjectObservedAt ?? UNKNOWN}`);
  }
  if (!isSession && digest.scopes !== undefined) {
    lines.push("scopes (open/resolved), up to 20:");
    for (const row of digest.scopes) {
      lines.push(`  ${row.reviewScope}: open=${row.open} resolved=${row.resolved}`);
    }
    if (digest.omittedScopes > 0) lines.push(`  ... ${digest.omittedScopes} more scope(s) omitted`);
  }
  for (const finding of digest.findings) {
    lines.push(`[${finding.severity.toUpperCase()}] ${finding.summary}`);
    lines.push(
      `  location=${finding.location} scope=${finding.reviewScope} observed=${finding.observedAt ?? UNKNOWN}`,
    );
  }
  return lines.join("\n");
}

export async function renderReviewDigestText(input: {
  readonly logReader: ReadOnlyObservationLog;
  readonly target: ReviewDigestTarget;
  readonly now?: () => string;
  readonly log?: (level: "warn", message: string) => void;
}): Promise<string> {
  try {
    const snapshot = await input.logReader.readAllWithIntegrity();
    const state = project(snapshot.records, (input.now ?? ((): string => new Date().toISOString()))());
    const digest = buildReviewDigest(snapshot.records, state.reviewSummary, input.target);
    const health = buildDigestHealth(input.logReader, snapshot);
    return formatReviewDigest(digest, health);
  } catch {
    try {
      input.log?.("warn", "[Justice] review digest unavailable");
    } catch {
      /* best-effort logging: swallowed */
    }
    return REVIEW_DIGEST_LOG_READ_FAILED_TEXT;
  }
}
