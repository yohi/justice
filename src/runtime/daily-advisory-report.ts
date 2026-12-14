// src/runtime/daily-advisory-report.ts
//
// RUNTIME layer: read-only git snapshot port and the pure Daily Advisory report builder.
// Reports contain only counts and fixed reason codes: never command text, hashes,
// file names, or absolute paths. No host plugin imports.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import * as fsPromises from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { inspectChangeSet, compareCandidatePaths } from "../core/s1c/path-rules";
import { normalizeSafeRelativePath } from "../core/trigger-detector";
import { buildGapAnalysis, type GapEntry } from "../core/daily-advisory/gap";
import {
  buildGitWorktreeScopeObservation,
  type GitWorktreeScopeObservation,
  type WorktreeGitDelta,
  type WorktreePlanStatus,
} from "../core/daily-advisory/worktree-scope";
import type { PlanTasks } from "../core/daily-advisory/plan-tasks";
import type { PlanStructure } from "../core/daily-advisory/classify";
import type { EpochSnapshot } from "./daily-advisory-session";

type GitPathCountKind = "EXACT" | "LOWER_BOUND" | "UNKNOWN";

export type GitSnapshot =
  | Readonly<{
      state: "OK";
      head: string;
      files: ReadonlyMap<string, string>;
      unsafeDropped: number;
      /** Internal identity for comparing snapshots from the same Git worktree. Never report it. */
      worktreeRoot?: string;
    }>
  | Readonly<{
      state: "UNAVAILABLE";
      reason?: GitUnavailableReason;
      diagnostics?: Readonly<{
        pathCount: number;
        pathCountKind: GitPathCountKind;
        maxFiles: number;
      }>;
    }>;

/**
 * Fixed, user-actionable causes of an unavailable git snapshot. A snapshot without a `reason`
 * means the cause could not be classified (reported as GIT_UNAVAILABLE); never guess a cause.
 */
export const GIT_UNAVAILABLE_REASONS = [
  "NOT_GIT_REPOSITORY",
  "UNBORN_HEAD",
  "STAGED_CHANGES_PRESENT",
  "GIT_TIMEOUT",
  "SNAPSHOT_UNSTABLE",
  "TOO_MANY_CHANGES",
] as const;
export type GitUnavailableReason = (typeof GIT_UNAVAILABLE_REASONS)[number];

export function isGitUnavailableReason(value: unknown): value is GitUnavailableReason {
  return (GIT_UNAVAILABLE_REASONS as ReadonlyArray<unknown>).includes(value);
}

/** The only path shape `readPlanFile` accepts (no `m` flag; `$` cannot match before a trailing newline here). */
export const PLAN_PATH_REGEX = /^docs\/superpowers\/plans\/[^/]+\.md$/u;

export interface AdvisoryGitPort {
  snapshot(signal: AbortSignal): Promise<GitSnapshot>;
  /** Read-only. Returns null for any invalid path, non-regular file, oversize file or failure. */
  readPlanFile(relPath: string, signal: AbortSignal): Promise<string | null>;
  /**
   * Absolute Git worktree root that `readPlanFile` resolves against, or null when unknown. Native
   * `read` paths are mapped through it so Scope never rests on a different file than the agent read.
   */
  worktreeRoot?(signal: AbortSignal): Promise<string | null>;
}

export const ADVISORY_REASONS = [
  "NOT_ENABLED_OR_NO_EPOCH",
  "BUFFER_TRUNCATED",
  "FOREIGN_ACTIVITY",
  "OTHER_SESSION_ON",
  "GIT_UNAVAILABLE",
  "TOO_MANY_CHANGES",
  "NOT_GIT_REPOSITORY",
  "UNBORN_HEAD",
  "STAGED_CHANGES_PRESENT",
  "GIT_TIMEOUT",
  "SNAPSHOT_UNSTABLE",
  "UNHASHABLE_PATH",
  "NO_CHANGES_OBSERVED",
  "BASELINE_UNAVAILABLE",
  "HEAD_CHANGED",
  "CHANGESET_INVALID",
  "UNSAFE_PATH_DROPPED",
  "PLAN_SCOPE_UNAVAILABLE",
  "PLAN_SCOPE_AMBIGUOUS",
  "PLAN_OBSERVATION_INCOMPLETE",
  "TEST_OUTCOME_UNKNOWN",
  "TEST_EXECUTION_ERROR",
  "TEST_COLLECTION_ERROR",
  "TEST_NO_TESTS_RAN",
  "TEST_RESULT_UNRECOGNIZED",
  "TEST_NOT_FINISHED",
  "TEST_CANCELLED",
] as const;
export type AdvisoryReason = (typeof ADVISORY_REASONS)[number];

export type AdvisoryReport = Readonly<{
  schemaVersion: "justice-daily-advisory-report-v3";
  state: "NOT_OBSERVED" | "LIMITED";
  advisoryOnly: true;
  trustLevel: "OBSERVED";
  formalVerdict: "UNKNOWN";
  ownerAuthorityStatus: "NOT_PROVEN";
  coverageCompleteness: "NOT_ESTABLISHED";
  taskBoundary: "UNKNOWN";
  /** Whether any test-runner invocation was recorded in this epoch (not whether it passed). */
  testObservation: "NOT_OBSERVED" | "OBSERVED";
  /**
   * Counts are test-COMMAND invocations in this epoch, not individual test cases. `sequence` is the
   * order in which the invocations STARTED (most recent entries only); it proves no TDD causality.
   */
  redGreen: Readonly<{
    red: number;
    green: number;
    executionErrors: number;
    unknown: number;
    state: "OBSERVED" | "NOT_OBSERVED" | "UNKNOWN";
    sequence: ReadonlyArray<"RED" | "GREEN" | "EXECUTION_ERROR" | "UNKNOWN">;
  }>;
  scope: "WITHIN_SCOPE" | "OUTSIDE_SCOPE" | "UNKNOWN";
  changeSet: Readonly<{
    attribution: "ATTRIBUTED" | "UNKNOWN";
    touchedCount: number;
    preOnDirtyCount: number;
  }>;
  /** Bounded partial Git observations; never a complete verdict or Scope input. */
  partialObservation?: Readonly<{
    comparisonState: "OBSERVED" | "UNAVAILABLE";
    comparablePaths?: number;
    observedChangedPaths?: number;
    baseline: Readonly<{
      unhashableReasons: GitUnhashableCounts | null;
      pathCount?: GitPathCountDiagnostic;
    }>;
    now: Readonly<{
      unhashableReasons: GitUnhashableCounts | null;
      pathCount?: GitPathCountDiagnostic;
    }>;
  }>;
  /** Independent Git worktree comparison; absent when there is no active epoch. */
  gitWorktreeScope?: GitWorktreeScopeObservation;
  reasons: ReadonlyArray<AdvisoryReason>;
  /** Advisory GAP diagnostics (always five entries); observation-only, never a verdict. */
  gap: ReadonlyArray<GapEntry>;
}>;

type GitUnhashableCounts = Readonly<{ TOO_LARGE: number; UNREADABLE: number; NONFILE: number }>;
type GitPathCountDiagnostic = Readonly<{
  count: number;
  countKind: GitPathCountKind;
  maxFiles: number;
}>;

// ---------------------------------------------------------------------------
// Pure report builder
// ---------------------------------------------------------------------------

type OkGit = Extract<GitSnapshot, { state: "OK" }>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Narrows an unknown baseline using only the read methods the session's frozen map view exposes. */
function narrowBaseline(value: unknown): GitSnapshot | null {
  if (!isRecord(value)) return null;
  if (value["state"] === "UNAVAILABLE") {
    const reason = isGitUnavailableReason(value["reason"]) ? value["reason"] : undefined;
    const diagnostics = value["diagnostics"];
    const safeDiagnostics =
      isRecord(diagnostics) &&
      Number.isSafeInteger(diagnostics["pathCount"]) &&
      Number.isSafeInteger(diagnostics["maxFiles"]) &&
      (diagnostics["pathCountKind"] === "EXACT" ||
        diagnostics["pathCountKind"] === "LOWER_BOUND" ||
        diagnostics["pathCountKind"] === "UNKNOWN")
        ? {
            pathCount: diagnostics["pathCount"] as number,
            pathCountKind: diagnostics["pathCountKind"] as GitPathCountKind,
            maxFiles: diagnostics["maxFiles"] as number,
          }
        : undefined;
    return {
      state: "UNAVAILABLE",
      ...(reason === undefined ? {} : { reason }),
      ...(safeDiagnostics === undefined ? {} : { diagnostics: safeDiagnostics }),
    };
  }
  if (value["state"] !== "OK") return null;
  const { head, files, unsafeDropped } = value;
  if (typeof head !== "string" || typeof unsafeDropped !== "number") return null;
  if (!isRecord(files)) return null;
  if (
    typeof files["get"] !== "function" ||
    typeof files["has"] !== "function" ||
    typeof files["forEach"] !== "function" ||
    typeof files["size"] !== "number"
  )
    return null;
  const view = files as unknown as ReadonlyMap<unknown, unknown>;
  let valid = true;
  view.forEach((v, k) => {
    if (typeof k !== "string" || typeof v !== "string") valid = false;
  });
  if (!valid) return null;
  const worktreeRoot = value["worktreeRoot"];
  return {
    state: "OK",
    head,
    files: view as ReadonlyMap<string, string>,
    unsafeDropped,
    ...(typeof worktreeRoot === "string" && worktreeRoot.includes("\0") === false && isAbsolute(worktreeRoot)
      ? { worktreeRoot }
      : {}),
  };
}

function hasUnreadable(files: ReadonlyMap<string, string>): boolean {
  const hashes: string[] = [];
  files.forEach((hash) => {
    hashes.push(hash);
  });
  return hashes.some(
    (hash) => hash === "UNREADABLE" || hash.startsWith("TOO_LARGE:") || hash.startsWith("NONFILE:"),
  );
}

function unhashableCounts(files: ReadonlyMap<string, string> | undefined): GitUnhashableCounts | null {
  if (files === undefined) return null;
  const counts = { TOO_LARGE: 0, UNREADABLE: 0, NONFILE: 0 };
  files.forEach((hash) => {
    if (hash === "UNREADABLE") counts.UNREADABLE += 1;
    else if (hash.startsWith("TOO_LARGE:")) counts.TOO_LARGE += 1;
    else if (hash.startsWith("NONFILE:")) counts.NONFILE += 1;
  });
  return Object.freeze(counts);
}

function isComparableHash(hash: string): boolean {
  return hash === "ABSENT" || /^[0-9a-f]{64}$/u.test(hash);
}

function pathCountDiagnostic(git: GitSnapshot | null): GitPathCountDiagnostic | undefined {
  if (
    git?.state !== "UNAVAILABLE" ||
    git.diagnostics === undefined ||
    !Number.isSafeInteger(git.diagnostics.pathCount) ||
    git.diagnostics.pathCount < 0 ||
    !Number.isSafeInteger(git.diagnostics.maxFiles) ||
    git.diagnostics.maxFiles <= 0 ||
    (git.diagnostics.pathCountKind !== "EXACT" &&
      git.diagnostics.pathCountKind !== "LOWER_BOUND" &&
      git.diagnostics.pathCountKind !== "UNKNOWN")
  )
    return undefined;
  return Object.freeze({
    count: git.diagnostics.pathCount,
    countKind: git.diagnostics.pathCountKind,
    maxFiles: git.diagnostics.maxFiles,
  });
}

function formatUnhashableCounts(counts: GitUnhashableCounts | null): string {
  if (counts === null) return "UNKNOWN";
  return `TOO_LARGE:${counts.TOO_LARGE},UNREADABLE:${counts.UNREADABLE},NONFILE:${counts.NONFILE}`;
}

function hasUnhashablePaths(counts: GitUnhashableCounts | null): boolean {
  return counts !== null && Object.values(counts).some((count) => count > 0);
}

/** Safe aggregate-only diagnostics for a snapshot; never returns paths or content. */
export function formatGitSnapshotDiagnostics(snapshot: GitSnapshot): readonly string[] {
  const lines: string[] = [];
  const pathCount = pathCountDiagnostic(snapshot);
  if (pathCount !== undefined)
    lines.push(
      `gitPathCount=${pathCount.count} pathCountKind=${pathCount.countKind} maxFiles=${pathCount.maxFiles}`,
    );
  const counts = unhashableCounts(snapshot.state === "OK" ? snapshot.files : undefined);
  if (hasUnhashablePaths(counts))
    lines.push(`unhashablePaths=${formatUnhashableCounts(counts)}`);
  return lines;
}

function partialObservation(
  baseline: GitSnapshot | null,
  now: GitSnapshot,
): AdvisoryReport["partialObservation"] {
  const baselineFiles = baseline?.state === "OK" ? baseline.files : undefined;
  const nowFiles = now.state === "OK" ? now.files : undefined;
  const baselineCounts = unhashableCounts(baselineFiles);
  const nowCounts = unhashableCounts(nowFiles);
  const baselinePathCount = pathCountDiagnostic(baseline);
  const nowPathCount = pathCountDiagnostic(now);
  const hasPartialData =
    baselinePathCount !== undefined ||
    nowPathCount !== undefined ||
    hasUnhashablePaths(baselineCounts) ||
    hasUnhashablePaths(nowCounts);
  if (!hasPartialData) return undefined;

  const safeToCompare =
    baseline?.state === "OK" &&
    now.state === "OK" &&
    baseline.head === now.head &&
    typeof baseline.worktreeRoot === "string" &&
    isAbsolute(baseline.worktreeRoot) &&
    !baseline.worktreeRoot.includes("\0") &&
    baseline.worktreeRoot === now.worktreeRoot &&
    baseline.unsafeDropped === 0 &&
    now.unsafeDropped === 0;
  let comparablePaths: number | undefined;
  let observedChangedPaths: number | undefined;
  if (safeToCompare) {
    const allPaths = new Set([...baseline.files.keys(), ...now.files.keys()]);
    let comparable = 0;
    let changed = 0;
    for (const path of allPaths) {
      const before = baseline.files.get(path);
      const after = now.files.get(path);
      if ((before !== undefined && !isComparableHash(before)) ||
          (after !== undefined && !isComparableHash(after))) continue;
      comparable += 1;
      if (before !== after) changed += 1;
    }
    comparablePaths = comparable;
    observedChangedPaths = changed;
  }

  return Object.freeze({
    comparisonState: safeToCompare ? "OBSERVED" : "UNAVAILABLE",
    ...(comparablePaths === undefined ? {} : { comparablePaths, observedChangedPaths }),
    baseline: Object.freeze({
      unhashableReasons: baselineCounts,
      ...(baselinePathCount === undefined ? {} : { pathCount: baselinePathCount }),
    }),
    now: Object.freeze({
      unhashableReasons: nowCounts,
      ...(nowPathCount === undefined ? {} : { pathCount: nowPathCount }),
    }),
  });
}

function touchedPathsForOk(baseline: OkGit, now: OkGit): string[] {
  const touched: string[] = [];
  now.files.forEach((hash, path) => {
    if (!baseline.files.has(path) || baseline.files.get(path) !== hash) touched.push(path);
  });
  baseline.files.forEach((_hash, path) => {
    if (!now.files.has(path)) touched.push(path);
  });
  touched.sort((left, right) => left.localeCompare(right, "en"));
  return touched;
}

function computeTouched(baseline: OkGit, now: OkGit): { touched: string[]; preOn: number } {
  let preOn = 0;
  now.files.forEach((hash, path) => {
    if (baseline.files.has(path) && baseline.files.get(path) === hash) preOn += 1;
  });
  return { touched: touchedPathsForOk(baseline, now), preOn };
}

export function computeTouchedPaths(
  baseline: GitSnapshot,
  nowGit: GitSnapshot,
): readonly string[] | null {
  if (baseline.state !== "OK" || nowGit.state !== "OK") return null;
  return touchedPathsForOk(baseline, nowGit);
}

function deriveWorktreeDelta(
  baseline: GitSnapshot | null,
  nowGit: GitSnapshot,
  touchedPaths: ReadonlyArray<string> | null,
): WorktreeGitDelta {
  if (baseline === null) return { state: "UNKNOWN", reasonCode: "BASELINE_UNAVAILABLE" };
  if (baseline.state !== "OK" || nowGit.state !== "OK") {
    return { state: "UNKNOWN", reasonCode: "GIT_UNAVAILABLE" };
  }
  if (baseline.head !== nowGit.head) return { state: "UNKNOWN", reasonCode: "HEAD_CHANGED" };
  if (baseline.unsafeDropped > 0 || nowGit.unsafeDropped > 0) {
    return { state: "UNKNOWN", reasonCode: "UNSAFE_PATH_DROPPED" };
  }
  if (hasUnreadable(baseline.files) || hasUnreadable(nowGit.files)) {
    return { state: "UNKNOWN", reasonCode: "UNHASHABLE_PATH" };
  }
  if (touchedPaths === null) return { state: "UNKNOWN", reasonCode: "CHANGESET_INVALID" };
  if (
    typeof baseline.worktreeRoot !== "string" ||
    !isAbsolute(baseline.worktreeRoot) ||
    baseline.worktreeRoot.includes("\0") ||
    typeof nowGit.worktreeRoot !== "string" ||
    !isAbsolute(nowGit.worktreeRoot) ||
    nowGit.worktreeRoot.includes("\0")
  ) {
    return { state: "UNKNOWN", reasonCode: "WORKTREE_IDENTITY_UNAVAILABLE" };
  }
  if (baseline.worktreeRoot !== nowGit.worktreeRoot) {
    return { state: "UNKNOWN", reasonCode: "WORKTREE_MISMATCH" };
  }
  return { state: "AVAILABLE", touchedPaths };
}

const SEQUENCE_CAP = 16;
const OUTCOME_REASONS: ReadonlyArray<AdvisoryReason> = [
  "TEST_EXECUTION_ERROR",
  "TEST_COLLECTION_ERROR",
  "TEST_NO_TESTS_RAN",
  "TEST_RESULT_UNRECOGNIZED",
  "TEST_NOT_FINISHED",
  "TEST_CANCELLED",
];

function isOutcomeReason(value: unknown): value is AdvisoryReason {
  return typeof value === "string" && (OUTCOME_REASONS as ReadonlyArray<string>).includes(value);
}

export function buildAdvisoryReport(
  snapshot: EpochSnapshot | null,
  nowGit: GitSnapshot,
  planScope: ReadonlyArray<string> | null,
  planOptions: Readonly<{
    planPath?: string;
    planAmbiguous?: boolean;
    /** A plan read may be missing (cap / full buffer / changed during the read): uniqueness unprovable. */
    planIncomplete?: boolean;
    /** A plan read could not be mapped to the Git worktree: its file cannot be proven. */
    planUnresolved?: boolean;
    /** Structured view of the selected plan text (Create:/Modify:/Test: and AC counts), if any. */
    planStructure?: PlanStructure | null;
    /** Per-task declarations of the selected plan text (diagnostic only), if any. */
    planTasks?: PlanTasks | null;
  }> = {},
): AdvisoryReport {
  const fixed = {
    schemaVersion: "justice-daily-advisory-report-v3",
    advisoryOnly: true,
    trustLevel: "OBSERVED",
    formalVerdict: "UNKNOWN",
    ownerAuthorityStatus: "NOT_PROVEN",
    coverageCompleteness: "NOT_ESTABLISHED",
    taskBoundary: "UNKNOWN",
  } as const;

  if (snapshot === null) {
    return Object.freeze({
      ...fixed,
      state: "NOT_OBSERVED",
      testObservation: "NOT_OBSERVED",
      redGreen: Object.freeze({
        red: 0,
        green: 0,
        executionErrors: 0,
        unknown: 0,
        state: "NOT_OBSERVED",
        sequence: Object.freeze([]),
      }),
      scope: "UNKNOWN",
      changeSet: Object.freeze({ attribution: "UNKNOWN", touchedCount: 0, preOnDirtyCount: 0 }),
      reasons: Object.freeze(["NOT_ENABLED_OR_NO_EPOCH"] as const),
      gap: buildGapAnalysis({
        planStatus: "NONE",
        structure: null,
        scope: "UNKNOWN",
        outsidePaths: [],
        attribution: "UNKNOWN",
        touched: [],
        testObservation: "NOT_OBSERVED",
      }),
    });
  }

  const reasons: AdvisoryReason[] = [];
  const add = (r: AdvisoryReason): void => {
    if (!reasons.includes(r)) reasons.push(r);
  };
  if (snapshot.truncated) add("BUFFER_TRUNCATED");

  const tests = snapshot.events.filter((e) => e.kind === "TEST");
  const sequence = tests.map((e) =>
    e.outcome === "RED" || e.outcome === "GREEN" || e.outcome === "EXECUTION_ERROR"
      ? e.outcome
      : ("UNKNOWN" as const),
  );
  const count = (o: (typeof sequence)[number]): number => sequence.filter((x) => x === o).length;
  const red = count("RED");
  const green = count("GREEN");
  const executionErrors = count("EXECUTION_ERROR");
  const unknownCount = count("UNKNOWN");
  if (unknownCount > 0) add("TEST_OUTCOME_UNKNOWN");
  for (const e of tests) {
    if (isOutcomeReason(e.reason)) add(e.reason);
  }
  const redGreenState =
    tests.length === 0
      ? "NOT_OBSERVED"
      : unknownCount > 0 || snapshot.truncated || red + green === 0
        ? "UNKNOWN"
        : "OBSERVED";

  let attributable = true;
  if (snapshot.foreignActivity) {
    add("FOREIGN_ACTIVITY");
    attributable = false;
  }
  if (snapshot.otherOnSessions) {
    add("OTHER_SESSION_ON");
    attributable = false;
  }

  const baseline = narrowBaseline(snapshot.baseline);
  const hasUnhashableSnapshot =
    (baseline?.state === "OK" && hasUnreadable(baseline.files)) ||
    (nowGit.state === "OK" && hasUnreadable(nowGit.files));
  if (hasUnhashableSnapshot) add("UNHASHABLE_PATH");
  let touchedCount = 0;
  let preOnDirtyCount = 0;
  let touched: ReadonlyArray<string> = [];
  let worktreeTouched: ReadonlyArray<string> | null = null;

  if (baseline === null) {
    add("BASELINE_UNAVAILABLE");
    attributable = false;
  } else if (baseline.state === "UNAVAILABLE" || nowGit.state === "UNAVAILABLE") {
    add("GIT_UNAVAILABLE");
    for (const side of [baseline, nowGit]) {
      if (side.state === "UNAVAILABLE" && isGitUnavailableReason(side.reason)) add(side.reason);
    }
    attributable = false;
  } else {
    if (baseline.head !== nowGit.head) {
      add("HEAD_CHANGED");
      attributable = false;
    }
    if (baseline.unsafeDropped > 0 || nowGit.unsafeDropped > 0) {
      add("UNSAFE_PATH_DROPPED");
      attributable = false;
    }
    if (hasUnreadable(baseline.files) || hasUnreadable(nowGit.files)) attributable = false;
    const computed = computeTouched(baseline, nowGit);
    const inspected = inspectChangeSet({
      availability: "PRESENT",
      changes: computed.touched.map((path) => ({ kind: "MODIFY", path })),
    });
    if (inspected.state !== "PRESENT") {
      add("CHANGESET_INVALID");
      attributable = false;
    } else {
      touched = inspected.touchedPaths;
      worktreeTouched = inspected.touchedPaths;
      touchedCount = touched.length;
      preOnDirtyCount = computed.preOn;
    }
  }

  let scope: AdvisoryReport["scope"] = "UNKNOWN";
  let outsidePaths: readonly string[] = [];
  if (attributable) {
    if (touched.length === 0) add("NO_CHANGES_OBSERVED");
    // The plan file is the scope declaration itself, so it is never an out-of-scope change.
    const compared = touched.filter((path) => path !== planOptions.planPath);
    if (planOptions.planIncomplete === true) add("PLAN_OBSERVATION_INCOMPLETE");
    else if (planOptions.planAmbiguous === true) add("PLAN_SCOPE_AMBIGUOUS");
    else if (planOptions.planUnresolved === true) add("PLAN_SCOPE_UNAVAILABLE");
    else if (planScope === null || planScope.length === 0) add("PLAN_SCOPE_UNAVAILABLE");
    else if (compared.length > 0) {
      const comparison = compareCandidatePaths(planScope, compared);
      scope = comparison.comparison === "WITHIN_CANDIDATE_SCOPE" ? "WITHIN_SCOPE" : "OUTSIDE_SCOPE";
      outsidePaths = comparison.outsidePaths;
    }
  }

  const planStatus: "SINGLE" | "NONE" | "AMBIGUOUS" | "INCOMPLETE" =
    planOptions.planIncomplete === true || planOptions.planUnresolved === true
      ? "INCOMPLETE"
      : planOptions.planAmbiguous === true
        ? "AMBIGUOUS"
        : planOptions.planPath !== undefined && planScope !== null && planScope.length > 0
          ? "SINGLE"
          : "NONE";
  const worktreePlanStatus: WorktreePlanStatus =
    planOptions.planUnresolved === true
      ? "UNRESOLVED"
      : planOptions.planIncomplete === true
        ? "INCOMPLETE"
        : planOptions.planAmbiguous === true
          ? "AMBIGUOUS"
          : planOptions.planPath !== undefined
            ? "SINGLE"
            : "NONE";
  const gitWorktreeScope = buildGitWorktreeScopeObservation({
    planStatus: worktreePlanStatus,
    ...(planOptions.planPath !== undefined ? { planPath: planOptions.planPath } : {}),
    planScope,
    planStructure: planOptions.planStructure ?? null,
    git: deriveWorktreeDelta(baseline, nowGit, worktreeTouched),
  });
  const gap = buildGapAnalysis({
    planStatus,
    ...(planStatus === "SINGLE" && planOptions.planPath !== undefined
      ? { planPath: planOptions.planPath }
      : {}),
    structure: planStatus === "SINGLE" ? (planOptions.planStructure ?? null) : null,
    tasks: planStatus === "SINGLE" ? (planOptions.planTasks ?? null) : null,
    scope,
    outsidePaths,
    attribution: attributable ? "ATTRIBUTED" : "UNKNOWN",
    touched,
    testObservation: tests.length === 0 ? "NOT_OBSERVED" : "OBSERVED",
    reviews: snapshot.reviews,
  });
  const partial = partialObservation(baseline, nowGit);

  return Object.freeze({
    ...fixed,
    state: "LIMITED",
    testObservation: tests.length === 0 ? "NOT_OBSERVED" : "OBSERVED",
    redGreen: Object.freeze({
      red,
      green,
      executionErrors,
      unknown: unknownCount,
      state: redGreenState,
      sequence: Object.freeze(sequence.slice(-SEQUENCE_CAP)),
    }),
    scope,
    changeSet: Object.freeze({
      attribution: attributable ? "ATTRIBUTED" : "UNKNOWN",
      touchedCount,
      preOnDirtyCount,
    }),
    ...(partial === undefined ? {} : { partialObservation: partial }),
    gitWorktreeScope,
    reasons: Object.freeze(reasons),
    gap,
  });
}

function sequencePrefix(report: AdvisoryReport): string {
  const { red, green, executionErrors, unknown, sequence } = report.redGreen;
  return sequence.length < red + green + executionErrors + unknown ? "..>" : "";
}

/** Display order: observed gaps first, then missing evidence, unknown, observed matches, not evaluated. */
const GAP_DISPLAY_ORDER: Readonly<Record<GapEntry["classification"], number>> = {
  OBSERVED_GAP: 0,
  EVIDENCE_MISSING: 1,
  UNKNOWN: 2,
  OBSERVED_CONSISTENT: 3,
  NOT_EVALUATED: 4,
};

/** One detail item per line (two-space continuation), so the Dialog pager can split between items. */
function gapDetailLines(entry: GapEntry): string[] {
  const lines: string[] = [];
  if (entry.classification !== "NOT_EVALUATED") lines.push(`  expected: ${entry.expected}`);
  lines.push(`  observed: ${entry.observed}`);
  if (entry.paths !== undefined)
    lines.push(`  paths: ${entry.paths.join(", ")}${entry.pathsOmitted ? ` (+${entry.pathsOmitted} more)` : ""}`);
  for (const detail of entry.details ?? []) lines.push(`  detail: ${detail}`);
  if (entry.reasonCode !== undefined) lines.push(`  reason: ${entry.reasonCode}`);
  if (entry.reference !== undefined) lines.push(`  reference: ${entry.reference}`);
  lines.push(`  advisory: ${entry.advisory}`);
  return lines;
}

function formatGap(entry: GapEntry): string[] {
  return [`[${entry.id}] ${entry.classification} - ${entry.category}`, ...gapDetailLines(entry)];
}

const WORKTREE_DISPLAY_PATH_LIMIT = 5;

function formatWorktreePaths(
  pathLabel: string,
  omittedLabel: string,
  paths: readonly string[],
  omitted: number,
): string[] {
  const sample = paths.slice(0, WORKTREE_DISPLAY_PATH_LIMIT);
  const safePaths = sample
    .map((path) => normalizeSafeRelativePath(path))
    .filter((path): path is string => path !== null);
  const omittedCount =
    omitted + (paths.length - sample.length) + (sample.length - safePaths.length);
  return [
    ...(safePaths.length === 0
      ? [`  ${pathLabel}=NONE`]
      : safePaths.map((path) => `  ${pathLabel}=${path}`)),
    `  ${omittedLabel}=${omittedCount}`,
  ];
}

function formatWorktreeScope(observation: GitWorktreeScopeObservation): string[] {
  const { scope, createEvidence } = observation;
  const lines = [
    "[GIT-WORKTREE-SCOPE]",
    `  observationUnit=${observation.observationUnit}`,
    scope.state === "EVALUATED"
      ? `  scope.state=EVALUATED comparison=${scope.comparison} changedPathCount=${scope.changedPathCount}`
      : `  scope.state=${scope.state} comparison=${scope.comparison} reasonCode=${scope.reasonCode}`,
  ];
  if (scope.state === "EVALUATED") {
    lines.push(
      ...formatWorktreePaths(
        "outsidePath",
        "outsidePathsOmitted",
        scope.outsidePaths ?? [],
        scope.outsidePathsOmitted ?? 0,
      ),
    );
  }
  lines.push(
    createEvidence.state === "EVALUATED"
      ? "  createEvidence.state=EVALUATED"
      : `  createEvidence.state=${createEvidence.state} reasonCode=${createEvidence.reasonCode}`,
  );
  if (createEvidence.state === "EVALUATED") {
    lines.push(
      ...formatWorktreePaths(
        "deltaObservedPath",
        "deltaObservedPathsOmitted",
        createEvidence.deltaObservedPaths,
        createEvidence.deltaObservedPathsOmitted,
      ),
      ...formatWorktreePaths(
        "noDeltaObservedPath",
        "noDeltaObservedPathsOmitted",
        createEvidence.noDeltaObservedPaths,
        createEvidence.noDeltaObservedPathsOmitted,
      ),
    );
  }
  lines.push(
    "  limits=Git path-set comparison only; no Session/Task/Agent/person attribution; file existence, Task outcome, authorization, and verdict are not established.",
  );
  return lines;
}

export function formatAdvisoryReport(report: AdvisoryReport, observationLine?: string): string {
  const gaps = [...report.gap].sort(
    (left, right) => GAP_DISPLAY_ORDER[left.classification] - GAP_DISPLAY_ORDER[right.classification],
  );
  const lines = [
    "Justice Daily Advisory report (Advisory only; not a formal verdict)",
    `state=${report.state} formalVerdict=${report.formalVerdict} ownerAuthorityStatus=${report.ownerAuthorityStatus}`,
    ...(observationLine === undefined ? [] : [observationLine]),
    `coverageCompleteness=${report.coverageCompleteness} trustLevel=${report.trustLevel} taskBoundary=${report.taskBoundary}`,
    "GAP Analysis (OBSERVED_CONSISTENT is an observed match, not a pass; no observed gap does not mean conformance; missing evidence is not a defect)",
    ...gaps.flatMap(formatGap),
    `testObservation=${report.testObservation} redGreen=${report.redGreen.state}` +
      (report.testObservation === "OBSERVED"
        ? ` red=${report.redGreen.red} green=${report.redGreen.green} executionErrors=${report.redGreen.executionErrors} unknown=${report.redGreen.unknown} testSequence=${sequencePrefix(report)}${report.redGreen.sequence.join(">")}`
        : ""),
    `scope=${report.scope} changeSet=${report.changeSet.attribution} (touched=${report.changeSet.touchedCount}, preOnDirty=${report.changeSet.preOnDirtyCount})`,
    `reasons=${report.reasons.length === 0 ? "NONE" : report.reasons.join(",")}`,
  ];
  if (report.partialObservation !== undefined) {
    const partial = report.partialObservation;
    lines.push(
      `[PARTIAL-GIT-OBSERVATION] comparison=${partial.comparisonState}` +
        (partial.comparablePaths === undefined
          ? " comparablePaths=UNKNOWN observedChangedPaths=UNKNOWN"
          : ` comparablePaths=${partial.comparablePaths} observedChangedPaths=${partial.observedChangedPaths ?? "UNKNOWN"}`),
      `baseline.unhashable=${formatUnhashableCounts(partial.baseline.unhashableReasons)}`,
      `now.unhashable=${formatUnhashableCounts(partial.now.unhashableReasons)}`,
    );
    for (const [side, diagnostic] of [
      ["baseline", partial.baseline.pathCount],
      ["now", partial.now.pathCount],
    ] as const) {
      if (diagnostic !== undefined)
        lines.push(
          `${side}.gitPathCount=${diagnostic.count} pathCountKind=${diagnostic.countKind} maxFiles=${diagnostic.maxFiles}`,
        );
    }
    lines.push("  partial observation is not complete coverage, attribution, Scope, or a verdict.");
  }
  if (report.gitWorktreeScope !== undefined) lines.push(...formatWorktreeScope(report.gitWorktreeScope));
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Read-only git port
// ---------------------------------------------------------------------------

export type AdvisoryGitRunner = (
  file: string,
  args: ReadonlyArray<string>,
  options: Readonly<{
    cwd: string;
    env: Readonly<Record<string, string>>;
    timeout: number;
    maxBuffer: number;
    signal: AbortSignal;
  }>,
) => Promise<string>;

type AdvisoryFileStat = Readonly<{
  kind: "FILE" | "DIRECTORY" | "SYMLINK" | "OTHER";
  size: number;
  mtimeMs: number;
  ctimeMs?: number;
  ino?: number;
  dev?: number;
  mode: number;
}>;

export interface AdvisoryFileReader {
  /** Must not follow symlinks. Rejects with `code: "ENOENT"` for a missing path. */
  stat(absolutePath: string): Promise<AdvisoryFileStat>;
  readlink(absolutePath: string): Promise<string>;
  /** Reads up to maxBytes + 1 bytes (so callers can detect overflow). */
  read(absolutePath: string, maxBytes: number, signal: AbortSignal): Promise<Buffer>;
}

const GIT_TIMEOUT_MS = 10_000;
const GIT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const MAX_HASH_FILE_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 2_000;
const MAX_PLAN_BYTES = 262_144;
const SNAPSHOT_DEADLINE_MS = 20_000;
const BASE_GIT_ENV: Readonly<Record<string, string>> = Object.freeze({
  PATH: "/usr/bin:/bin",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_TERMINAL_PROMPT: "0",
  LC_ALL: "C",
});
/** Fixed env plus HOME / XDG_CONFIG_HOME (user git config, e.g. core.excludesFile) when non-empty. Nothing else is forwarded. */
function buildGitEnv(
  hostEnv: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const env: Record<string, string> = { ...BASE_GIT_ENV };
  const home = hostEnv["HOME"];
  if (typeof home === "string" && home !== "") env["HOME"] = home;
  const xdg = hostEnv["XDG_CONFIG_HOME"];
  if (typeof xdg === "string" && xdg !== "") env["XDG_CONFIG_HOME"] = xdg;
  return env;
}

const STATUS_ARGS: ReadonlyArray<string> = [
  "--no-optional-locks",
  "-c",
  "core.fsmonitor=false",
  "status",
  "--porcelain=v1",
  "-z",
  "--untracked-files=all",
];
const TOPLEVEL_ARGS: ReadonlyArray<string> = [
  "--no-optional-locks",
  "rev-parse",
  "--show-toplevel",
];
const HEAD_ARGS: ReadonlyArray<string> = ["--no-optional-locks", "rev-parse", "HEAD"];

const defaultRunner: AdvisoryGitRunner = (file, args, options) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      [...args],
      {
        cwd: options.cwd,
        env: { ...options.env },
        timeout: options.timeout,
        maxBuffer: options.maxBuffer,
        signal: options.signal,
        encoding: "utf8",
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        // stderr stays attached to the rejection for internal classification only; it is never surfaced.
        if (error !== null)
          reject(Object.assign(error instanceof Error ? error : new Error(String(error)), { gitStderr: stderr }));
        else resolve(stdout);
      },
    );
  });

// Paths reaching the reader are already validated by normalizeSafeRelativePath.
const fsOps = { lstat: fsPromises.lstat, open: fsPromises.open, readlink: fsPromises.readlink };

async function assertNoSymlinkParents(absolutePath: string): Promise<void> {
  if (!absolutePath.startsWith("/")) throw new Error("path is not absolute");
  const parts = absolutePath.split("/").filter(Boolean);
  let current = "/";
  for (const part of parts.slice(0, -1)) {
    current = join(current, part);
    const info = await fsOps.lstat(current);
    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw new Error("unsafe parent path");
    }
  }
}

const defaultReader: AdvisoryFileReader = {
  async stat(absolutePath) {
    await assertNoSymlinkParents(absolutePath);
    const s = await fsOps.lstat(absolutePath);
    const kind = s.isSymbolicLink()
      ? "SYMLINK"
      : s.isDirectory()
        ? "DIRECTORY"
        : s.isFile()
          ? "FILE"
          : "OTHER";
    return {
      kind,
      size: s.size,
      mtimeMs: s.mtimeMs,
      ctimeMs: s.ctimeMs,
      ino: s.ino,
      dev: s.dev,
      mode: s.mode & 0o7777,
    };
  },
  async readlink(absolutePath) {
    await assertNoSymlinkParents(absolutePath);
    return fsOps.readlink(absolutePath);
  },
  async read(absolutePath, maxBytes, signal) {
    await assertNoSymlinkParents(absolutePath);
    const handle = await fsOps.open(
      absolutePath,
      fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK,
    );
    try {
      const limit = maxBytes + 1;
      const buffer = Buffer.alloc(limit);
      let total = 0;
      while (total < limit) {
        if (signal.aborted) throw new Error("aborted");
        const { bytesRead } = await handle.read(buffer, total, limit - total, total);
        if (bytesRead === 0) break;
        total += bytesRead;
      }
      return buffer.subarray(0, total);
    } finally {
      await handle.close();
    }
  },
};

/** Parses `status --porcelain=v1 -z`; records the destination and, for renames only, the origin path. */
function parseStatusPaths(
  output: string,
): { paths: string[]; staged: boolean; knownAbsentPaths: Set<string> } | null {
  if (output === "") return { paths: [], staged: false, knownAbsentPaths: new Set() };
  if (!output.endsWith("\0")) return null;
  const queue = output.slice(0, -1).split("\0");
  const paths: string[] = [];
  const knownAbsentPaths = new Set<string>();
  let staged = false;
  for (let field = queue.shift(); field !== undefined; field = queue.shift()) {
    if (field.length < 4 || field.at(2) !== " ") return null;
    const code = field.slice(0, 2);
    if (!/^[ MADRCUT?]{2}$/u.test(code)) return null;
    if (code[0] !== " " && code !== "??") staged = true;
    const path = field.slice(3);
    if (path === "") return null;
    paths.push(path);
    if (code === " D") knownAbsentPaths.add(path);
    if (code.includes("R") || code.includes("C")) {
      const origin = queue.shift();
      if (origin === undefined || origin === "") return null;
      if (code.includes("R")) {
        paths.push(origin);
        knownAbsentPaths.add(origin);
      } // a copy's origin is unchanged
    }
  }
  return { paths, staged, knownAbsentPaths };
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ENOENT"
  );
}

async function hashFile(
  reader: AdvisoryFileReader,
  absolutePath: string,
  signal: AbortSignal,
): Promise<string> {
  try {
    const info = await reader.stat(absolutePath);
    if (info.kind === "SYMLINK") {
      const target = await reader.readlink(absolutePath);
      return createHash("sha256").update(`symlink:${info.mode}:${target}`).digest("hex");
    }
    if (info.kind !== "FILE") return `NONFILE:${info.kind}:${info.mtimeMs}`;
    if (!Number.isInteger(info.mode) || info.mode < 0 || info.mode > 0o7777) return "UNREADABLE";
    if (info.size > MAX_HASH_FILE_BYTES) return `TOO_LARGE:${info.size}:${info.mtimeMs}`;
    const content = await reader.read(absolutePath, MAX_HASH_FILE_BYTES, signal);
    if (content.byteLength > MAX_HASH_FILE_BYTES)
      return `TOO_LARGE:${content.byteLength}:${info.mtimeMs}`;
    let afterRead: AdvisoryFileStat;
    try {
      afterRead = await reader.stat(absolutePath);
    } catch {
      return "UNSTABLE";
    }
    if (
      afterRead.kind !== info.kind ||
      afterRead.mode !== info.mode ||
      afterRead.size !== info.size ||
      afterRead.mtimeMs !== info.mtimeMs ||
      afterRead.ctimeMs !== info.ctimeMs ||
      afterRead.ino !== info.ino ||
      afterRead.dev !== info.dev
    )
      return "UNSTABLE";
    return createHash("sha256").update(`file:${info.mode}:`).update(content).digest("hex");
  } catch (error) {
    return isEnoent(error) ? "ABSENT" : "UNREADABLE";
  }
}

class SnapshotFailure extends Error {
  constructor(readonly reason: GitUnavailableReason) {
    super(reason);
  }
}

function isTimeoutError(error: unknown): boolean {
  // execFile kills the child on its own timeout and flags the error.
  return isRecord(error) && error["killed"] === true;
}

/** GIT_TIMEOUT only for a timeout-caused abort; a manual abort stays unclassified. */
function timeoutReason(signal: AbortSignal): GitUnavailableReason | undefined {
  const reason: unknown = signal.aborted ? signal.reason : undefined;
  return isRecord(reason) && reason["name"] === "TimeoutError" ? "GIT_TIMEOUT" : undefined;
}

function stderrOf(error: unknown): string {
  const value = isRecord(error) ? error["gitStderr"] : undefined;
  return typeof value === "string" ? value : "";
}

export function createAdvisoryGitPort(
  directory: string,
  seams: Readonly<{
    runner?: AdvisoryGitRunner;
    reader?: AdvisoryFileReader;
    hostEnv?: Readonly<Record<string, string | undefined>>;
    clock?: () => number;
  }> = {},
): AdvisoryGitPort {
  const runner = seams.runner ?? defaultRunner;
  const reader = seams.reader ?? defaultReader;
  const hostEnv = seams.hostEnv ?? process.env;
  const clock = seams.clock ?? Date.now;
  const optionsFor = (signal: AbortSignal): Parameters<AdvisoryGitRunner>[2] => ({
    cwd: directory,
    env: buildGitEnv(hostEnv),
    timeout: GIT_TIMEOUT_MS,
    maxBuffer: GIT_MAX_OUTPUT_BYTES,
    signal,
  });
  /** Absolute worktree root; porcelain paths are relative to it (not to `directory`). */
  const resolveToplevel = async (signal: AbortSignal): Promise<string | null> => {
    const output = await runner("git", TOPLEVEL_ARGS, optionsFor(signal));
    const out = output.replace(/\r?\n$/u, "");
    return out.startsWith("/") && !out.includes("\0") ? out : null;
  };
  return {
    async worktreeRoot(signal: AbortSignal): Promise<string | null> {
      try {
        return signal.aborted ? null : await resolveToplevel(signal);
      } catch {
        return null;
      }
    },
    async readPlanFile(relPath: string, signal: AbortSignal): Promise<string | null> {
      try {
        if (typeof relPath !== "string" || !PLAN_PATH_REGEX.test(relPath)) return null;
        const safe = normalizeSafeRelativePath(relPath);
        if (safe === null || signal.aborted) return null;
        const top = await resolveToplevel(signal);
        if (top === null) return null;
        const absolute = join(top, safe);
        const info = await reader.stat(absolute);
        if (info.kind !== "FILE" || info.size > MAX_PLAN_BYTES) return null;
        const content = await reader.read(absolute, MAX_PLAN_BYTES, signal);
        if (content.byteLength > MAX_PLAN_BYTES) return null;
        return new TextDecoder("utf-8", { fatal: true }).decode(content);
      } catch {
        return null;
      }
    },
    async snapshot(signal: AbortSignal): Promise<GitSnapshot> {
      const unavailable = (reason?: GitUnavailableReason): GitSnapshot =>
        reason === undefined ? { state: "UNAVAILABLE" } : { state: "UNAVAILABLE", reason };
      const startedAt = clock();
      const deadlineExceeded = (): boolean => clock() - startedAt > SNAPSHOT_DEADLINE_MS;
      try {
        if (signal.aborted) return unavailable(timeoutReason(signal));
        const options = optionsFor(signal);
        const interrupted = (): boolean => signal.aborted || deadlineExceeded();
        const interruptionReason = (): GitUnavailableReason | undefined =>
          deadlineExceeded() ? "GIT_TIMEOUT" : timeoutReason(signal);
        const guarded = async (
          args: ReadonlyArray<string>,
          causes: ReadonlyArray<readonly [string, GitUnavailableReason]>,
        ): Promise<string> => {
          try {
            return await runner("git", args, options);
          } catch (error) {
            if (isTimeoutError(error) || timeoutReason(signal) !== undefined)
              throw new SnapshotFailure("GIT_TIMEOUT");
            const stderr = stderrOf(error);
            for (const [needle, reason] of causes) {
              if (stderr.includes(needle)) throw new SnapshotFailure(reason);
            }
            throw error;
          }
        };
        const topOutput = (await guarded(TOPLEVEL_ARGS, [["not a git repository", "NOT_GIT_REPOSITORY"]]))
          .replace(/\r?\n$/u, "");
        const top = topOutput.startsWith("/") && !topOutput.includes("\0") ? topOutput : null;
        if (top === null) return unavailable();
        let headOutput: string;
        try {
          headOutput = await guarded(HEAD_ARGS, []);
        } catch (error) {
          if (!stderrOf(error).includes("ambiguous argument 'HEAD'")) throw error;
          let branchRef: string;
          try {
            branchRef = (
              await runner(
                "git",
                ["--no-optional-locks", "symbolic-ref", "--quiet", "HEAD"],
                options,
              )
            ).replace(/\r?\n$/u, "");
          } catch {
            return unavailable();
          }
          if (!branchRef.startsWith("refs/heads/") || branchRef.includes("\0"))
            return unavailable();
          try {
            await runner(
              "git",
              ["--no-optional-locks", "show-ref", "--verify", "--quiet", branchRef],
              options,
            );
            return unavailable();
          } catch (refError) {
            if (isRecord(refError) && refError["code"] === 1) return unavailable("UNBORN_HEAD");
            return unavailable();
          }
        }
        const head = headOutput.trim();
        if (!/^[0-9a-f]{40,64}$/u.test(head)) {
          return unavailable();
        }
        const status = await runner("git", STATUS_ARGS, options);
        const parsedStatus = parseStatusPaths(status);
        if (parsedStatus === null) return unavailable();
        if (parsedStatus.staged) return unavailable("STAGED_CHANGES_PRESENT");
        const rawPaths = parsedStatus.paths;
        if (rawPaths.length > MAX_FILES)
          return {
            state: "UNAVAILABLE",
            reason: "TOO_MANY_CHANGES",
            diagnostics: {
              pathCount: rawPaths.length,
              pathCountKind: "EXACT",
              maxFiles: MAX_FILES,
            },
          };

        const files = new Map<string, string>();
        let unsafeDropped = 0;
        for (const raw of rawPaths) {
          if (interrupted()) return unavailable(interruptionReason());
          const safe = normalizeSafeRelativePath(raw);
          if (safe === null) {
            unsafeDropped += 1;
            continue;
          }
          const hash = await hashFile(reader, join(top, safe), signal);
          if (interrupted()) return unavailable(interruptionReason());
          if (hash === "UNSTABLE") return unavailable("SNAPSHOT_UNSTABLE");
          if (hash === "ABSENT" && !parsedStatus.knownAbsentPaths.has(raw)) {
            return unavailable("SNAPSHOT_UNSTABLE");
          }
          files.set(safe, hash);
        }
        // Re-read the complete baseline before accepting it. Git status alone cannot
        // detect a second edit to a file that was already dirty during the first pass.
        for (const raw of rawPaths) {
          if (interrupted()) return unavailable(interruptionReason());
          const safe = normalizeSafeRelativePath(raw);
          if (safe === null) continue;
          const firstHash = files.get(safe);
          if (firstHash === undefined) return unavailable();
          const secondHash = await hashFile(reader, join(top, safe), signal);
          if (interrupted()) return unavailable(interruptionReason());
          if (
            secondHash === "UNSTABLE" ||
            (secondHash === "ABSENT" && !parsedStatus.knownAbsentPaths.has(raw)) ||
            secondHash !== firstHash
          )
            return unavailable("SNAPSHOT_UNSTABLE");
        }
        if (interrupted()) return unavailable(interruptionReason());
        const [statusAfter, headAfter] = await Promise.all([
          runner("git", STATUS_ARGS, options),
          runner("git", HEAD_ARGS, options),
        ]);
        if (interrupted()) return unavailable(interruptionReason());
        if (statusAfter !== status || headAfter.trim() !== head)
          return unavailable("SNAPSHOT_UNSTABLE");
        if (interrupted()) return unavailable(interruptionReason());
        return Object.freeze({ state: "OK", head, files, unsafeDropped, worktreeRoot: top });
      } catch (error) {
        if (
          isTimeoutError(error) ||
          deadlineExceeded() ||
          timeoutReason(signal) === "GIT_TIMEOUT"
        )
          return unavailable("GIT_TIMEOUT");
        if (error instanceof SnapshotFailure) return unavailable(error.reason);
        return unavailable();
      }
    },
  };
}
