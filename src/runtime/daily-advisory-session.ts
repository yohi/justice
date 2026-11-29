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
import { isGitUnavailableReason, type GitUnavailableReason } from "./daily-advisory-report";

export const ADVISORY_BUFFER_CAP = 512;
export const ADVISORY_PLAN_READ_CAP = 8;
/** Longest resolved plan path that is stored. */
const PLAN_READ_PATH_MAX = 512;
/** Longest raw read path that is resolved at all (bounds work on untrusted Host input). */
const PLAN_READ_RAW_MAX = 65_536;
/** Output beyond this is not scanned for a result line (completeness cannot be shown). */
const OUTPUT_SCAN_MAX_CHARS = 1_048_576;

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
}>;

export interface AdvisorySessions {
  isOn(sessionId: string): boolean;
  turnOn(sessionId: string, baseline: unknown): void;
  /** `reason` is a fixed git reason code; omit it when the cause is unclassified. */
  invalidateBaseline(sessionId: string, epoch: number, reason?: GitUnavailableReason): void;
  turnOff(sessionId: string): void;
  observe(input: unknown, phase: "BEFORE" | "AFTER"): void;
  snapshot(sessionId: string): EpochSnapshot | null;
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
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function unavailableBaseline(reason: unknown): Readonly<{
  state: "UNAVAILABLE";
  reason?: GitUnavailableReason;
}> {
  return isGitUnavailableReason(reason)
    ? { state: "UNAVAILABLE", reason }
    : { state: "UNAVAILABLE" };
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

export function createAdvisorySessions(
  options: Readonly<{ directory?: string }> = {},
): AdvisorySessions {
  const directory = options.directory;
  const states = new Map<string, SessionState>();
  const epochCounters = new Map<string, number>();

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
          ? unavailableBaseline(baseline["reason"])
          : baseline;
      const overlapsAnotherSession = [...states.keys()].some((id) => id !== sessionId);
      if (overlapsAnotherSession) {
        for (const [id, state] of states) {
          if (id !== sessionId) state.otherOnSessions = true;
        }
      }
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
      });
    },

    invalidateBaseline(sessionId: string, epoch: number, reason?: GitUnavailableReason): void {
      const state = states.get(sessionId);
      if (state === undefined || state.epoch !== epoch) return;
      state.baseline = Object.freeze(unavailableBaseline(reason));
    },

    turnOff(sessionId: string): void {
      states.delete(sessionId);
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
      });
    },
  };
}
