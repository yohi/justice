// src/runtime/daily-advisory-session.ts
//
// RUNTIME layer: per-session in-memory state for Daily Advisory (epochs, isolation,
// bounded event buffer). Structural typing only; no host plugin types. Never stores
// command text, args, or outputs. `observe` never throws.
import {
  classifyTestCommand,
  type TestOutcome,
} from "../core/daily-advisory/classify";
import { isGitUnavailableReason, type GitUnavailableReason } from "./daily-advisory-report";

export const ADVISORY_BUFFER_CAP = 512;

export type AdvisoryEvent = Readonly<{
  callId: string;
  tool: string;
  kind: "TEST" | "OTHER";
  outcome: TestOutcome | null;
}>;

export type EpochSnapshot = Readonly<{
  sessionId: string;
  epoch: number;
  events: ReadonlyArray<AdvisoryEvent>;
  truncated: boolean;
  foreignActivity: boolean;
  otherOnSessions: boolean;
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
  truncated: boolean;
  foreignActivity: boolean;
  otherOnSessions: boolean;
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

export function createAdvisorySessions(): AdvisorySessions {
  const states = new Map<string, SessionState>();
  const epochCounters = new Map<string, number>();

  function record(state: SessionState, event: AdvisoryEvent, phase: "BEFORE" | "AFTER"): void {
    const existing = state.indexByCallId.get(event.callId);
    if (existing !== undefined) {
      state.events.splice(existing, 1, event);
      return;
    }
    // Only BEFORE creates an event; an AFTER without a current-epoch BEFORE is ignored.
    if (phase === "AFTER") return;
    if (state.events.length >= ADVISORY_BUFFER_CAP) {
      state.truncated = true;
      return;
    }
    state.indexByCallId.set(event.callId, state.events.length);
    state.events.push(event);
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
        truncated: false,
        foreignActivity: false,
        otherOnSessions: overlapsAnotherSession,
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
        const existingIndex = state.indexByCallId.get(callId);
        const existingEvent =
          existingIndex === undefined ? undefined : state.events[existingIndex];
        const preserveTestCandidate =
          phase === "AFTER" &&
          tool === "shell" &&
          command === undefined &&
          existingEvent?.kind === "TEST";
        const isTest =
          tool === "shell" && (classifyTestCommand(command) || preserveTestCandidate);
        const outcome: TestOutcome | null = phase === "AFTER" ? "UNKNOWN" : null;
        record(state, { callId, tool, kind: isTest ? "TEST" : "OTHER", outcome }, phase);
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
        baseline: state.baseline,
      });
    },
  };
}
