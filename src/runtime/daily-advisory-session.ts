// src/runtime/daily-advisory-session.ts
//
// RUNTIME layer: per-session in-memory state for Daily Advisory (epochs, isolation,
// bounded event buffer). Structural typing only; no host plugin types. Never stores
// command text, args, or outputs. `observe` never throws.
import { isAbsolute, resolve } from "node:path";
import {
  deriveExecutionOutcome,
  identifyTestRunner,
  summarizeRunnerOutput,
  type OutcomeReason,
  type ShellEvidence,
  type TestOutcome,
  type TestRunner,
} from "../core/daily-advisory/classify";
import {
  EMPTY_REVIEW_EVIDENCE,
  type ReviewEvidence,
  type ReviewIncompleteCause,
  type ReviewObservation,
} from "../core/daily-advisory/gap";
import {
  classifySubagentCall,
  parseSubagentDelivery,
  type DeclaredTask,
  type DeliveryOutcome,
} from "../core/daily-advisory/review";
import { defaultObservationIdentity, type ObservationIdentity } from "./observation-identity";
import { isGitUnavailableReason, type GitUnavailableReason } from "./daily-advisory-report";

export const ADVISORY_BUFFER_CAP = 512;
export const ADVISORY_PLAN_READ_CAP = 8;
/** Longest resolved plan path that is stored. */
const PLAN_READ_PATH_MAX = 512;
/** Longest raw read path that is resolved at all (bounds work on untrusted Host input). */
const PLAN_READ_RAW_MAX = 65_536;
/** Output beyond this is not scanned for a result line (completeness cannot be shown). */
const OUTPUT_SCAN_MAX_CHARS = 1_048_576;

/** GAP-05 per-epoch bounds (design §7). */
export const REVIEW_CALL_CAP = 64;
export const REVIEW_ADOPTED_CAP = 32;
export const REVIEW_PENDING_CAP = 8;
export const REVIEW_INBOX_SEEN_CAP = 256;

/** Plugin-instance observation lifecycle (design §8.1): DISABLED -> ACTIVE -> STOPPED, one way. */
export type ReviewObservationMode = "DISABLED" | "ACTIVE" | "STOPPED";

export type AdvisoryEvent = Readonly<{
  callId: string;
  tool: string;
  kind: "TEST" | "OTHER";
  outcome: TestOutcome | null;
  /** Fixed reason code when a test outcome could not be decided (or failed to execute). */
  reason?: OutcomeReason;
}>;

export type EpochSnapshot = Readonly<{
  sessionId: string;
  epoch: number;
  events: ReadonlyArray<AdvisoryEvent>;
  truncated: boolean;
  foreignActivity: boolean;
  otherOnSessions: boolean;
  /** Plan paths (as given to the Native `read` tool) completed in this epoch; bounded and deduplicated. */
  planReads: ReadonlyArray<string>;
  /** A plan read may be missing from `planReads`; "exactly one candidate" can no longer be asserted. */
  planObservationIncomplete: boolean;
  baseline: unknown;
  /** GAP-05 reviewer reports observed in this epoch; always EMPTY_REVIEW_EVIDENCE while DISABLED. */
  reviews: ReviewEvidence;
}>;

/** Diagnostic-only transition record (design §4.2); never read by product decisions. */
export type TransitionRecord = Readonly<{
  kind: "ON" | "OFF_EXPLICIT" | "OFF_BY_OWNER_ELSEWHERE";
  epoch: number | null;
  at: string;
}>;

export type ContinuitySnapshot = Readonly<{
  active: Readonly<{ epoch: number; baselineReady: boolean }> | null;
  lastEpoch: number | null;
  last: TransitionRecord | null;
  evictions: number;
  recordFailures: number;
}>;

export const TRANSITION_CAP = 256;
/** Distinct move events counted per epoch. */
export const MOVE_EVENT_CAP = 64;

export type MoveObservationMode = "UNAVAILABLE" | "ACTIVE" | "ENDED";

/** `session.moved` events seen by this instance during the current epoch. Diagnostic only. */
export type MovementSnapshot = Readonly<{
  stream: MoveObservationMode;
  events: number;
  toOtherLocation: number;
  lastKnown: "HERE" | "ELSEWHERE";
  limitReached: boolean;
}>;

export interface AdvisorySessions {
  isOn(sessionId: string): boolean;
  turnOn(sessionId: string, baseline: unknown): void;
  /** `reason` is a fixed git reason code; diagnostics describe a failed confirmation, never the ON baseline. */
  invalidateBaseline(
    sessionId: string,
    epoch: number,
    reason?: GitUnavailableReason,
    diagnostics?: unknown,
  ): void;
  /** `by`: the owner turned it off at another location (follow session move). */
  turnOff(sessionId: string, by?: "OWNER_ELSEWHERE"): void;
  /** Diagnostic view of ON/OFF continuity. Never throws; returns a frozen snapshot. */
  continuity(sessionId: string): ContinuitySnapshot;
  observe(input: unknown, phase: "BEFORE" | "AFTER"): void;
  snapshot(sessionId: string): EpochSnapshot | null;
  /** Lifecycle transition; only DISABLED->ACTIVE and ACTIVE->STOPPED apply (others ignored). Never throws. */
  setReviewObservation(mode: "ACTIVE" | "STOPPED"): void;
  /** `session.inbox.enqueued` event data. Never throws. */
  observeInbox(data: unknown): void;
  /** Only ACTIVE and ENDED apply; the initial mode is UNAVAILABLE. Never throws. */
  setMoveObservation(mode: "ACTIVE" | "ENDED"): void;
  /** A whole `session.moved` event. Never throws; never changes the epoch, baseline or event buffer. */
  observeMoved(event: unknown): void;
  /** Null without an active epoch. */
  movement(sessionId: string): MovementSnapshot | null;
}

/** Subagent call (design §7). Only extracted fields; never prompt / description text. */
type ReviewCall = {
  done: boolean;
  readonly followUpChildId: string | null;
  readonly specReview: boolean;
  readonly declaredTask: DeclaredTask;
  readonly declaredPlan: string | null;
};

type ChildBinding = {
  readonly ownerCallId: string;
  state: "AWAITING" | "ADOPTED" | "CLOSED" | "AMBIGUOUS";
};

/** A delivery that arrived before its call's AFTER: Pure outcome only, never the body. */
type PendingDelivery = { readonly outcome: DeliveryOutcome; conflict: boolean };

type ReviewCounters = {
  failedOrIncomplete: number;
  noVerdict: number;
  ambiguous: number;
  unattributed: number;
  lateOrDuplicate: number;
  limit: number;
};

type ReviewState = {
  readonly calls: Map<string, ReviewCall>;
  readonly children: Map<string, ChildBinding>;
  readonly adopted: ReviewObservation[];
  readonly pending: Map<string, PendingDelivery>;
  readonly seenInbox: Set<string>;
  readonly counters: ReviewCounters;
  readonly incomplete: Set<ReviewIncompleteCause>;
};

const INCOMPLETE_ORDER: readonly ReviewIncompleteCause[] = ["LIMIT", "STREAM_ENDED", "CORRELATION_CONFLICT"];

function emptyReviewState(): ReviewState {
  return {
    calls: new Map(),
    children: new Map(),
    adopted: [],
    pending: new Map(),
    seenInbox: new Set(),
    counters: {
      failedOrIncomplete: 0,
      noVerdict: 0,
      ambiguous: 0,
      unattributed: 0,
      lateOrDuplicate: 0,
      limit: 0,
    },
    incomplete: new Set(),
  };
}

function isReviewOwner(review: ReviewState, binding: ChildBinding): boolean {
  return review.calls.get(binding.ownerCallId)?.specReview === true;
}

/** Design §6.3.1 "判定の適用" for an AWAITING binding owned by a Review call. */
function applyOutcome(
  review: ReviewState,
  binding: ChildBinding,
  call: ReviewCall,
  outcome: DeliveryOutcome,
): void {
  binding.state = "CLOSED";
  const c = review.counters;
  switch (outcome.kind) {
    case "FAILED_OR_INCOMPLETE":
      c.failedOrIncomplete += 1;
      return;
    case "UNPARSEABLE":
      c.ambiguous += 1;
      return;
    case "OBSERVATION_LIMIT":
      c.limit += 1;
      return;
    case "NO_TEXT":
      c.noVerdict += 1;
      return;
    case "VERDICT":
      break;
  }
  const reported =
    outcome.verdict === "ISSUES_REPORTED"
      ? "ISSUES"
      : outcome.verdict === "COMPLIANT_REPORTED"
        ? "COMPLIANT"
        : outcome.verdict === "CANNOT_VERIFY_REPORTED"
          ? "CANNOT_VERIFY"
          : null;
  if (reported === null) {
    if (outcome.verdict === "AMBIGUOUS") c.ambiguous += 1;
    else c.noVerdict += 1;
    return;
  }
  if (review.adopted.length >= REVIEW_ADOPTED_CAP) {
    review.incomplete.add("LIMIT");
    return;
  }
  binding.state = "ADOPTED";
  review.adopted.push({
    declaredTask: call.declaredTask,
    declaredPlan: call.declaredPlan,
    reported,
    cannotVerify: outcome.cannotVerify,
  });
}

/** Design §6.3.1 correlation of a delivery with its (possibly missing) child binding. */
function correlateDelivery(review: ReviewState, childId: string, outcome: DeliveryOutcome): void {
  const binding = review.children.get(childId);
  if (binding === undefined) {
    const existing = review.pending.get(childId);
    if (existing !== undefined) {
      existing.conflict = true;
      return;
    }
    if (review.pending.size >= REVIEW_PENDING_CAP) {
      review.counters.unattributed += 1;
      review.incomplete.add("LIMIT");
      return;
    }
    review.pending.set(childId, { outcome, conflict: false });
    return;
  }
  if (binding.state === "AMBIGUOUS") return;
  const call = review.calls.get(binding.ownerCallId);
  if (call === undefined || !call.specReview) {
    binding.state = "CLOSED";
    return;
  }
  if (binding.state === "AWAITING") {
    applyOutcome(review, binding, call, outcome);
    return;
  }
  review.counters.lateOrDuplicate += 1;
}

/** Design §6.1: subagent `execute.before`. */
function observeSubagentBefore(review: ReviewState, callId: string, rawInput: unknown): void {
  if (review.calls.has(callId)) return;
  const classified = classifySubagentCall(rawInput);
  const followUp = classified.followUpChildId;
  if (followUp !== null) {
    const binding = review.children.get(followUp);
    if (binding?.state === "AWAITING") {
      binding.state = "AMBIGUOUS";
      if (isReviewOwner(review, binding)) review.counters.ambiguous += 1;
    }
  }
  if (review.calls.size >= REVIEW_CALL_CAP) {
    review.incomplete.add("LIMIT");
    return;
  }
  review.calls.set(callId, {
    done: false,
    followUpChildId: followUp,
    specReview: classified.specReview,
    declaredTask: classified.declaredTask,
    declaredPlan: classified.declaredPlan,
  });
}

/** Design §6.2 / §6.4: first subagent `execute.after` binds the returned child. */
function observeSubagentAfter(review: ReviewState, callId: string, payload: Record<string, unknown>): void {
  const call = review.calls.get(callId);
  if (call === undefined || call.done) return;
  call.done = true;
  const result = payload["result"];
  const output = isRecord(result) ? result["output"] : undefined;
  const childId = ownString(output, "sessionID");
  if (
    payload["status"] !== "completed" ||
    childId === undefined ||
    childId.length === 0 ||
    !isRecord(output) ||
    output["status"] !== "running"
  )
    return;
  if (call.followUpChildId !== null) return; // follow-up: binding changes only at BEFORE (§6.1)

  const existing = review.children.get(childId);
  if (existing !== undefined) {
    // Host contract: a call without sessionID always creates a new child.
    if (existing.state === "ADOPTED") {
      review.incomplete.add("CORRELATION_CONFLICT");
    } else if ((existing.state === "AWAITING" && isReviewOwner(review, existing)) || call.specReview) {
      // Count at most once per collision, only when a Review call is lost.
      review.counters.ambiguous += 1;
    }
    existing.state = "AMBIGUOUS";
    return;
  }
  const binding: ChildBinding = { ownerCallId: callId, state: "AWAITING" };
  review.children.set(childId, binding);
  const pending = review.pending.get(childId);
  if (pending === undefined) return;
  review.pending.delete(childId);
  if (!call.specReview) {
    binding.state = "CLOSED";
  } else if (pending.conflict) {
    binding.state = "AMBIGUOUS";
    review.counters.ambiguous += 1;
  } else {
    applyOutcome(review, binding, call, pending.outcome);
  }
}

function reviewSnapshot(review: ReviewState): ReviewEvidence {
  const c = review.counters;
  return Object.freeze({
    adopted: Object.freeze(review.adopted.map((r) => Object.freeze({ ...r }))),
    notAdopted: Object.freeze({ ...c, unattributed: c.unattributed + review.pending.size }),
    incomplete: Object.freeze(INCOMPLETE_ORDER.filter((cause) => review.incomplete.has(cause))),
  });
}

type SessionState = {
  readonly epoch: number;
  baseline: unknown;
  readonly events: AdvisoryEvent[];
  readonly indexByCallId: Map<string, number>;
  /** Runner per event index (parallel to `events`), so storage can never outgrow the event buffer. */
  readonly runners: Array<TestRunner | undefined>;
  truncated: boolean;
  foreignActivity: boolean;
  otherOnSessions: boolean;
  readonly planReads: string[];
  /** True once a plan read may have gone unrecorded (cap or full event buffer): uniqueness is unprovable. */
  planObservationIncomplete: boolean;
  /** GAP-05 correlation state; touched only while the lifecycle is ACTIVE (or settled on STOPPED). */
  readonly review: ReviewState;
  readonly moves: MoveState;
};

type MoveState = {
  readonly startedAt: number;
  readonly seen: Set<string>;
  toOtherLocation: number;
  lastSeq: number;
  lastKnown: "HERE" | "ELSEWHERE";
  limitReached: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function unavailableBaseline(reason: unknown, diagnostics?: unknown): Readonly<{
  state: "UNAVAILABLE";
  reason?: GitUnavailableReason;
  diagnostics?: Readonly<{
    pathCount: number;
    pathCountKind: "EXACT" | "LOWER_BOUND" | "UNKNOWN";
    maxFiles: number;
  }>;
}> {
  const pathCount = isRecord(diagnostics) ? diagnostics["pathCount"] : undefined;
  const pathCountKind = isRecord(diagnostics) ? diagnostics["pathCountKind"] : undefined;
  const maxFiles = isRecord(diagnostics) ? diagnostics["maxFiles"] : undefined;
  const safeDiagnostics =
    Number.isSafeInteger(pathCount) &&
    (pathCount as number) >= 0 &&
    Number.isSafeInteger(maxFiles) &&
    (maxFiles as number) > 0 &&
    (pathCountKind === "EXACT" || pathCountKind === "LOWER_BOUND" || pathCountKind === "UNKNOWN")
      ? {
          pathCount: pathCount as number,
          pathCountKind: pathCountKind as "EXACT" | "LOWER_BOUND" | "UNKNOWN",
          maxFiles: maxFiles as number,
        }
      : undefined;
  return {
    state: "UNAVAILABLE",
    ...(isGitUnavailableReason(reason) ? { reason } : {}),
    ...(safeDiagnostics === undefined ? {} : { diagnostics: safeDiagnostics }),
  };
}

function readonlyMapView(source: Map<unknown, unknown>): ReadonlyMap<unknown, unknown> {
  const view = Object.freeze({
    get size(): number {
      return source.size;
    },
    get: (key: unknown): unknown => source.get(key),
    has: (key: unknown): boolean => source.has(key),
    forEach: (
      cb: (value: unknown, key: unknown, map: ReadonlyMap<unknown, unknown>) => void,
    ): void => {
      source.forEach((v, k) => {
        cb(v, k, view as ReadonlyMap<unknown, unknown>);
      });
    },
    keys: (): IterableIterator<unknown> => source.keys(),
    values: (): IterableIterator<unknown> => source.values(),
    entries: (): IterableIterator<[unknown, unknown]> => source.entries(),
    [Symbol.iterator]: (): IterableIterator<[unknown, unknown]> => source.entries(),
  });
  return view as unknown as ReadonlyMap<unknown, unknown>;
}

/** Deep-clones Maps (as read-only views), arrays and plain objects, then freezes them. */
function cloneFrozen(value: unknown, seen: WeakMap<object, unknown> = new WeakMap()): unknown {
  if (typeof value !== "object" || value === null) return value;
  if (seen.has(value)) return seen.get(value);
  if (value instanceof Map) {
    const copy = new Map<unknown, unknown>();
    const view = readonlyMapView(copy);
    seen.set(value, view);
    value.forEach((v: unknown, k: unknown) => {
      copy.set(cloneFrozen(k, seen), cloneFrozen(v, seen));
    });
    return view;
  }
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(value, copy);
    for (const item of value as unknown[]) copy.push(cloneFrozen(item, seen));
    return Object.freeze(copy);
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const copy: Record<string, unknown> = {};
  seen.set(value, copy);
  for (const [k, v] of Object.entries(value)) {
    Object.defineProperty(copy, k, { value: cloneFrozen(v, seen), enumerable: true });
  }
  return Object.freeze(copy);
}

type PlanPath =
  | Readonly<{ kind: "NONE" }>
  | Readonly<{ kind: "PLAN"; path: string }>
  /** Plan-shaped but too long to store/resolve: it cannot be a recorded candidate. */
  | Readonly<{ kind: "UNRECORDABLE" }>;

/**
 * A relative Native `read` path is relative to the Location directory, so it is resolved (lexically)
 * BEFORE the plan-shape check; otherwise `plans/b.md` under `docs/superpowers` would be missed.
 * The resolved path is what is kept, so relative and absolute reads of one plan deduplicate.
 * A plan read that cannot be stored is UNRECORDABLE (never silently dropped).
 */
function planPathOf(rawInput: unknown, directory: string | undefined): PlanPath {
  const raw = isRecord(rawInput) ? rawInput["path"] : undefined;
  if (typeof raw !== "string" || raw.length === 0 || raw.includes("\0")) return { kind: "NONE" };
  if (raw.length > PLAN_READ_RAW_MAX) {
    return raw.endsWith(".md") ? { kind: "UNRECORDABLE" } : { kind: "NONE" };
  }
  // Always normalize (absolute too): `..`/`.` segments must not hide or fake a plan, and equivalent
  // spellings must deduplicate. Without a directory a relative path cannot be resolved.
  const path = isAbsolute(raw) ? resolve(raw) : directory !== undefined ? resolve(directory, raw) : raw;
  if (!path.endsWith(".md") || !path.includes("docs/superpowers/plans/")) return { kind: "NONE" };
  return path.length > PLAN_READ_PATH_MAX ? { kind: "UNRECORDABLE" } : { kind: "PLAN", path };
}

/** A plan-looking read arrives while the event buffer is full: it cannot be recorded at all. */
function noteUnrecordablePlanRead(
  state: SessionState,
  callId: string,
  tool: string,
  rawInput: unknown,
  directory: string | undefined,
): void {
  if (tool !== "read" || state.indexByCallId.has(callId)) return;
  if (state.events.length >= ADVISORY_BUFFER_CAP && planPathOf(rawInput, directory).kind !== "NONE") {
    state.planObservationIncomplete = true;
  }
}

/** Remembers a plan path the agent actually read (Native `read`, completed, BEFORE seen in this epoch). */
function noteCompletedPlanRead(
  state: SessionState,
  callId: string,
  tool: string,
  rawInput: unknown,
  status: unknown,
  directory: string | undefined,
): void {
  if (tool !== "read" || status !== "completed") return;
  const index = state.indexByCallId.get(callId);
  if (index === undefined || state.events[index]?.outcome !== null) return;
  const plan = planPathOf(rawInput, directory);
  if (plan.kind === "NONE") return;
  if (plan.kind === "UNRECORDABLE") {
    state.planObservationIncomplete = true;
    return;
  }
  const path = plan.path;
  if (state.planReads.includes(path)) return;
  if (state.planReads.length >= ADVISORY_PLAN_READ_CAP) {
    state.planObservationIncomplete = true;
    return;
  }
  state.planReads.push(path);
}

function ownString(value: unknown, key: string): string | undefined {
  if (!isRecord(value)) return undefined;
  const v = value[key];
  return typeof v === "string" ? v : undefined;
}

/**
 * Derives the outcome from the Native `execute.after` payload. Reads only structured fields
 * (`status`, `result.output.exitCode`, `result.metadata.*`, `error.metadata.interrupted`) and,
 * transiently, the tail of the Host-provided output text for the runner's own summary line.
 * Nothing but the derived enum and a fixed reason code is returned.
 */
function resolveOutcome(
  runner: TestRunner,
  payload: Record<string, unknown>,
): Readonly<{ outcome: TestOutcome; reason?: OutcomeReason }> {
  const status = payload["status"];
  if (status === "error") {
    const error = payload["error"];
    const meta = isRecord(error) ? error["metadata"] : undefined;
    const interrupted = isRecord(meta) && meta["interrupted"] === true;
    return deriveExecutionOutcome(runner, { status: "error", exitCode: null, interrupted }, "UNRECOGNIZED");
  }
  if (status !== "completed") {
    return { outcome: "UNKNOWN", reason: "TEST_RESULT_UNRECOGNIZED" };
  }
  const result = payload["result"];
  const structured = isRecord(result) ? result["output"] : undefined;
  const metadata = isRecord(result) ? result["metadata"] : undefined;
  const fromOutput = isRecord(structured) ? structured["exitCode"] : undefined;
  const fromMeta = isRecord(metadata) ? metadata["exit"] : undefined;
  const exits = [fromOutput, fromMeta].filter((v): v is number => typeof v === "number");
  const conflicting = exits.length === 2 && exits[0] !== exits[1];
  const exitCode = conflicting ? null : (exits[0] ?? null);
  const running =
    (isRecord(metadata) && metadata["status"] === "running") ||
    (isRecord(structured) && typeof structured["shellID"] === "string");
  const evidence: ShellEvidence = {
    status: "completed",
    exitCode,
    running,
    timedOut: isRecord(metadata) && metadata["timeout"] === true,
    signal:
      (isRecord(metadata) && typeof metadata["signal"] === "string") ||
      ownString(structured, "signal") !== undefined,
  };
  // Completeness: a Host-truncated or oversized output may hide (or fake) the real result line.
  const hostTruncated = isRecord(metadata) && metadata["truncated"] === true;
  const text = ownString(structured, "output");
  const scannable =
    text === undefined || hostTruncated || text.length > OUTPUT_SCAN_MAX_CHARS ? undefined : text;
  return deriveExecutionOutcome(runner, evidence, summarizeRunnerOutput(runner, scannable));
}

/** Same predicate as the STATUS READY check: a well-formed OK git snapshot. */
function isReadyBaseline(value: unknown): boolean {
  if (!isRecord(value) || value["state"] !== "OK") return false;
  const files = value["files"];
  return (
    typeof value["head"] === "string" &&
    typeof value["unsafeDropped"] === "number" &&
    isRecord(files) &&
    typeof files["get"] === "function" &&
    typeof files["has"] === "function" &&
    typeof files["forEach"] === "function" &&
    typeof files["size"] === "number"
  );
}

function clampTransitionCap(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return TRANSITION_CAP;
  return Math.min(TRANSITION_CAP, Math.max(1, Math.floor(value)));
}

export function createAdvisorySessions(
  options: Readonly<{
    directory?: string;
    identity?: ObservationIdentity;
    transitionCap?: number;
    now?: () => number;
  }> = {},
): AdvisorySessions {
  const now = options.now ?? Date.now;
  let moveMode: MoveObservationMode = "UNAVAILABLE";
  const directory = options.directory;
  const identity = options.identity ?? defaultObservationIdentity;
  const transitionCap = clampTransitionCap(options.transitionCap);
  const states = new Map<string, SessionState>();
  const epochCounters = new Map<string, number>();
  /** Diagnostic-only, independent of `states`; keyed by the full-length internal key. */
  const transitions = new Map<string, TransitionRecord>();
  let evictions = 0;
  let recordFailures = 0;

  /** Runs AFTER the real state operation; never throws and never rolls state back (design §4.2). */
  function recordTransition(sessionId: string, kind: TransitionRecord["kind"], epoch: number | null): void {
    try {
      const key = identity.internalKey(sessionId);
      if (typeof key !== "string" || key.length === 0) throw new Error("no key");
      let at = "UNKNOWN";
      try {
        const now = identity.nowIso();
        if (typeof now === "string") at = now;
      } catch {
        // time only: keep UNKNOWN
      }
      transitions.delete(key);
      transitions.set(key, Object.freeze({ kind, epoch, at }));
      while (transitions.size > transitionCap) {
        const oldest = transitions.keys().next();
        if (oldest.done === true) break;
        transitions.delete(oldest.value);
        evictions += 1;
      }
    } catch {
      try {
        transitions.clear();
      } catch {
        // nothing more can be done
      }
      recordFailures += 1;
    }
  }
  let reviewMode: ReviewObservationMode = "DISABLED";

  /**
   * BEFORE creates an event (a duplicate BEFORE is ignored). AFTER finalizes it exactly once:
   * an AFTER without a current-epoch BEFORE, or a second AFTER for a finalized call, is ignored.
   */
  function record(
    state: SessionState,
    event: AdvisoryEvent,
    phase: "BEFORE" | "AFTER",
    runner?: TestRunner,
  ): void {
    const existing = state.indexByCallId.get(event.callId);
    if (existing !== undefined) {
      if (phase === "AFTER" && state.events[existing]?.outcome === null) {
        state.events.splice(existing, 1, event);
      }
      return;
    }
    if (phase === "AFTER") return;
    if (state.events.length >= ADVISORY_BUFFER_CAP) {
      state.truncated = true;
      return;
    }
    state.indexByCallId.set(event.callId, state.events.length);
    state.events.push(event);
    state.runners.push(runner);
  }

  return {
    isOn: (sessionId: string): boolean => states.has(sessionId),

    // Intended: turnOn on an already-ON session starts a fresh epoch with an empty buffer.
    turnOn(sessionId: string, baseline: unknown): void {
      const epoch = (epochCounters.get(sessionId) ?? 0) + 1;
      epochCounters.set(sessionId, epoch);
      const safeBaseline =
        isRecord(baseline) && baseline["state"] === "UNAVAILABLE"
          ? unavailableBaseline(baseline["reason"], baseline["diagnostics"])
          : baseline;
      const overlapsAnotherSession = [...states.keys()].some((id) => id !== sessionId);
      if (overlapsAnotherSession) {
        for (const [id, state] of states) {
          if (id !== sessionId) state.otherOnSessions = true;
        }
      }
      const review = emptyReviewState();
      if (reviewMode === "STOPPED") review.incomplete.add("STREAM_ENDED");
      states.set(sessionId, {
        epoch,
        baseline: cloneFrozen(safeBaseline),
        events: [],
        indexByCallId: new Map(),
        runners: [],
        truncated: false,
        foreignActivity: false,
        otherOnSessions: overlapsAnotherSession,
        planReads: [],
        planObservationIncomplete: false,
        review,
        moves: {
          startedAt: now(),
          seen: new Set(),
          toOtherLocation: 0,
          lastSeq: -1,
          lastKnown: "HERE",
          limitReached: false,
        },
      });
      recordTransition(sessionId, "ON", epoch);
    },

    invalidateBaseline(
      sessionId: string,
      epoch: number,
      reason?: GitUnavailableReason,
      diagnostics?: unknown,
    ): void {
      const state = states.get(sessionId);
      if (state === undefined || state.epoch !== epoch) return;
      state.baseline = Object.freeze(unavailableBaseline(reason, diagnostics));
    },

    turnOff(sessionId: string, by?: "OWNER_ELSEWHERE"): void {
      const epoch = states.get(sessionId)?.epoch ?? epochCounters.get(sessionId) ?? null;
      states.delete(sessionId);
      recordTransition(sessionId, by === undefined ? "OFF_EXPLICIT" : "OFF_BY_OWNER_ELSEWHERE", epoch);
    },

    continuity(sessionId: string): ContinuitySnapshot {
      try {
        const state = states.get(sessionId);
        let last: TransitionRecord | null = null;
        try {
          const key = identity.internalKey(sessionId);
          if (typeof key === "string" && key.length > 0) last = transitions.get(key) ?? null;
        } catch {
          last = null;
        }
        return Object.freeze({
          active:
            state === undefined
              ? null
              : Object.freeze({ epoch: state.epoch, baselineReady: isReadyBaseline(state.baseline) }),
          lastEpoch: epochCounters.get(sessionId) ?? null,
          last,
          evictions,
          recordFailures,
        });
      } catch {
        return Object.freeze({ active: null, lastEpoch: null, last: null, evictions: 0, recordFailures: 0 });
      }
    },

    observe(input: unknown, phase: "BEFORE" | "AFTER"): void {
      try {
        if (!isRecord(input)) return;
        const sessionId = input["sessionID"];
        const tool = input["tool"];
        const callId = input["id"];
        if (
          typeof sessionId !== "string" ||
          typeof tool !== "string" ||
          typeof callId !== "string" ||
          callId.length === 0
        )
          return;

        const state = states.get(sessionId);
        if (state === undefined) {
          for (const other of states.values()) other.foreignActivity = true;
          return;
        }
        const rawInput = input["input"];
        const command = isRecord(rawInput) ? rawInput["command"] : undefined;
        const commandRunner = tool === "shell" ? identifyTestRunner(command) : null;
        const knownIndex = state.indexByCallId.get(callId);
        const knownRunner = knownIndex === undefined ? undefined : state.runners[knownIndex];
        const runner =
          commandRunner ??
          (phase === "AFTER" && tool === "shell" && command === undefined ? knownRunner : undefined);
        if (phase === "BEFORE") noteUnrecordablePlanRead(state, callId, tool, rawInput, directory);
        if (phase === "AFTER") noteCompletedPlanRead(state, callId, tool, rawInput, input["status"], directory);
        const kind = runner === undefined || runner === null ? "OTHER" : "TEST";
        if (phase === "BEFORE") {
          record(state, { callId, tool, kind, outcome: null }, phase, commandRunner ?? undefined);
        } else if (kind === "TEST" && runner !== undefined && runner !== null) {
          record(state, { callId, tool, kind, ...resolveOutcome(runner, input) }, phase);
        } else {
          record(state, { callId, tool, kind, outcome: "UNKNOWN" }, phase);
        }
        if (tool === "subagent" && reviewMode === "ACTIVE") {
          if (phase === "BEFORE") observeSubagentBefore(state.review, callId, rawInput);
          else observeSubagentAfter(state.review, callId, input);
        }
      } catch {
        // fail-open: malformed input is ignored
      }
    },

    snapshot(sessionId: string): EpochSnapshot | null {
      const state = states.get(sessionId);
      if (state === undefined) return null;
      return Object.freeze({
        sessionId,
        epoch: state.epoch,
        events: Object.freeze(state.events.map((e) => Object.freeze({ ...e }))),
        truncated: state.truncated,
        foreignActivity: state.foreignActivity,
        otherOnSessions: state.otherOnSessions || [...states.keys()].some((id) => id !== sessionId),
        planReads: Object.freeze([...state.planReads]),
        planObservationIncomplete: state.planObservationIncomplete,
        baseline: state.baseline,
        reviews: reviewMode === "DISABLED" ? EMPTY_REVIEW_EVIDENCE : reviewSnapshot(state.review),
      });
    },

    setReviewObservation(mode: "ACTIVE" | "STOPPED"): void {
      try {
        if (mode === "ACTIVE") {
          if (reviewMode === "DISABLED") reviewMode = "ACTIVE";
          return;
        }
        // Only ACTIVE -> STOPPED: a never-subscribed (DISABLED) instance must stay EMPTY (design §8.1, R26/R35).
        if (mode !== "STOPPED" || reviewMode !== "ACTIVE") return;
        reviewMode = "STOPPED";
        for (const state of states.values()) {
          const review = state.review;
          review.counters.unattributed += review.pending.size;
          review.pending.clear();
          review.incomplete.add("STREAM_ENDED");
        }
      } catch {
        // fail-open
      }
    },

    setMoveObservation(mode: "ACTIVE" | "ENDED"): void {
      moveMode = mode;
    },

    observeMoved(event: unknown): void {
      try {
        if (!isRecord(event) || event["type"] !== "session.moved") return;
        const data = event["data"];
        if (!isRecord(data)) return;
        const sessionId = data["sessionID"];
        const location = data["location"];
        const target = isRecord(location) ? location["directory"] : undefined;
        const id = event["id"];
        const created = event["created"];
        if (typeof sessionId !== "string" || typeof target !== "string" || target.length === 0) return;
        if (typeof id !== "string" || !id.startsWith("evt_") || directory === undefined) return;
        if (typeof created !== "number" || !Number.isFinite(created)) return;
        // `session.moved` is durable: without its own envelope the event is not a diagnostic fact.
        const durable = event["durable"];
        if (!isRecord(durable)) return;
        const seq = durable["seq"];
        if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0) return;
        if (durable["aggregateID"] !== sessionId || durable["version"] !== 1) return;
        const moves = states.get(sessionId)?.moves;
        // Events from before this epoch belong to no epoch we hold.
        if (moves === undefined || !(created >= moves.startedAt) || moves.seen.has(id)) return;
        const here = target === directory;
        // A late (older) event is counted but never overwrites a newer location.
        if (seq > moves.lastSeq) {
          moves.lastKnown = here ? "HERE" : "ELSEWHERE";
          moves.lastSeq = seq;
        }
        if (moves.seen.size >= MOVE_EVENT_CAP) {
          moves.limitReached = true;
          return;
        }
        moves.seen.add(id);
        if (!here) moves.toOtherLocation += 1;
      } catch {
        // diagnostic only: never affects the session
      }
    },

    movement(sessionId: string): MovementSnapshot | null {
      const moves = states.get(sessionId)?.moves;
      if (moves === undefined) return null;
      return Object.freeze({
        stream: moveMode,
        events: moves.seen.size,
        toOtherLocation: moves.toOtherLocation,
        lastKnown: moves.lastKnown,
        limitReached: moves.limitReached,
      });
    },

    observeInbox(data: unknown): void {
      try {
        // §6.3 step 1-2: shape, lifecycle and an ON epoch for the parent session.
        if (!isRecord(data) || !isRecord(data["item"])) return;
        const sessionId = data["sessionID"];
        const inboxId = data["inboxID"];
        if (typeof sessionId !== "string" || typeof inboxId !== "string") return;
        if (reviewMode !== "ACTIVE") return;
        const state = states.get(sessionId);
        if (state === undefined) return;
        // step 3: only subagent synthetic deliveries.
        const delivery = parseSubagentDelivery(data["item"]);
        if (delivery === null) return;
        // step 4: replay guard (bounded).
        const review = state.review;
        if (review.seenInbox.has(inboxId)) return;
        if (review.seenInbox.size >= REVIEW_INBOX_SEEN_CAP) {
          review.incomplete.add("LIMIT");
          return;
        }
        review.seenInbox.add(inboxId);
        // step 5
        correlateDelivery(review, delivery.childId, delivery.outcome);
      } catch {
        // fail-open: malformed delivery is ignored
      }
    },
  };
}
