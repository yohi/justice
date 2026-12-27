// Fixed vocabulary of the display-only diagnostic trace (design §6). Every stored value is compared by
// exact membership; anything else is replaced or rejected, so no free text can enter the journal.

import * as z from "zod/v4";
import type { FeatureState, SessionStateView } from "../session-state/format";

export type DiagnosticsOptions = "DISABLED" | "ENABLED" | "CONFIG_INVALID";

const optionsSchema = z.strictObject({ enabled: z.boolean() });

/** Parses the `options.diagnostics` plugin option. Only an explicit `enabled: true` enables it. Never throws. */
export function parseDiagnosticsOptions(raw: unknown): DiagnosticsOptions {
  if (raw === undefined) return "DISABLED";
  try {
    const parsed = optionsSchema.safeParse(raw);
    if (!parsed.success) return "CONFIG_INVALID";
    return parsed.data.enabled ? "ENABLED" : "DISABLED";
  } catch {
    return "CONFIG_INVALID";
  }
}

export const TRACE_CONTEXT_OMISSIONS = [
  "DUPLICATE_MARKER",
  "DISPOSED",
  "BUILD_FAILED",
  "ADD_FAILED",
] as const;
/** Every omission here happens after attribution was confirmed. */
export type ContextOmission = (typeof TRACE_CONTEXT_OMISSIONS)[number];
export type UnattributedReason = "SCOPE_MISMATCH" | "SESSION_READ_FAILED" | "EVENT";
export const TRACE_CONTEXT_REGISTRATIONS = [
  "REGISTERED",
  "DISABLED",
  "CONFIG_INVALID",
  "CONTEXT_UNAVAILABLE",
  "HOOK_FAILED",
  "UNKNOWN",
] as const;
export type ContextRegistration = (typeof TRACE_CONTEXT_REGISTRATIONS)[number];

/** Exact lists of the design §6.3. A reason outside its list becomes "UNKNOWN_REASON"; the original is discarded. */
export const TRACE_DAILY_BASELINES = [
  "OK",
  "GIT_UNAVAILABLE",
  "NOT_GIT_REPOSITORY",
  "UNBORN_HEAD",
  "STAGED_CHANGES_PRESENT",
  "GIT_TIMEOUT",
  "SNAPSHOT_UNSTABLE",
  "TOO_MANY_CHANGES",
] as const;
export const TRACE_S4_FAILURES = [
  "CONFIG_INVALID",
  "NATIVE_READ_FAILED",
  "ACTIVATION_FAILED",
  "SNAPSHOT_INVALID",
  "UNSUPPORTED_ENTRY",
  "DISPOSED",
  "CONTEXT_UNAVAILABLE",
] as const;
export const TRACE_DAILY_STATE_REASONS = [
  "OFF_EXPLICIT_IN_THIS_INSTANCE",
  "OFF_BY_OWNER_ELSEWHERE",
  "OFF_HISTORY_UNAVAILABLE",
  "NO_EPOCH_IN_THIS_INSTANCE",
  "BASELINE_UNAVAILABLE",
  "GIT_UNAVAILABLE",
  "NOT_GIT_REPOSITORY",
  "UNBORN_HEAD",
  "STAGED_CHANGES_PRESENT",
  "GIT_TIMEOUT",
  "SNAPSHOT_UNSTABLE",
  "TOO_MANY_CHANGES",
  "DISPOSED",
  "NOT_REGISTERED",
  "READ_FAILED",
  "STATE_INVALID",
] as const;
export const TRACE_S4_STATE_REASONS = [
  "OFF_EXPLICIT_IN_THIS_INSTANCE",
  "OFF_BY_OWNER_ELSEWHERE",
  "ON_FAILED_IN_THIS_INSTANCE",
  "ON_PENDING",
  "NO_RECORD_IN_THIS_INSTANCE",
  "HISTORY_UNAVAILABLE",
  "CONFIG_INVALID",
  "CONTEXT_UNAVAILABLE",
  "LOCATION_MISMATCH",
  "DISPOSED",
  "ACTIVATION_FAILED",
  "UNSUPPORTED_ENTRY",
  "SNAPSHOT_INVALID",
  "HOOK_UNAVAILABLE",
  "NOT_REGISTERED",
  "READ_FAILED",
  "STATE_INVALID",
] as const;
export type DailyBaseline = (typeof TRACE_DAILY_BASELINES)[number] | "UNKNOWN_REASON";
export type S4Failure = (typeof TRACE_S4_FAILURES)[number] | "UNKNOWN_REASON";
export type DailyStateReason = (typeof TRACE_DAILY_STATE_REASONS)[number] | "UNKNOWN_REASON";
export type S4StateReason = (typeof TRACE_S4_STATE_REASONS)[number] | "UNKNOWN_REASON";

type OffState = "OFF" | "UNAVAILABLE" | "UNKNOWN";
type OffView<Reason> = Readonly<{ state: OffState; reason: Reason }>;
export type TraceView = Readonly<{
  daily: "READY" | OffView<DailyStateReason>;
  s4: "ON" | OffView<S4StateReason>;
  routing: "ON" | OffView<S4StateReason>;
}>;

export const TRACE_FOLLOW_DECISIONS = ["REACTIVATE", "LOCAL_STATE", "OWNER_OFF", "NOT_PERMITTED"] as const;
export const TRACE_FOLLOW_REFUSALS = ["OTHER_REPOSITORY", "ROOT_UNVERIFIED", "SUPERSEDED"] as const;
export type FollowDecision = (typeof TRACE_FOLLOW_DECISIONS)[number];
/** What the follow-session-move hook observed at the destination. */
export type FollowTraceEvent =
  | Readonly<{ kind: "FOLLOW"; code: "ARRIVED"; daily: FollowDecision; s4: FollowDecision; routing: FollowDecision }>
  | Readonly<{ kind: "FOLLOW"; code: "WAIT_LIMIT" }>
  | Readonly<{ kind: "FOLLOW"; code: "REFUSED"; reason: (typeof TRACE_FOLLOW_REFUSALS)[number] }>;

export type TraceEvent =
  | FollowTraceEvent
  | Readonly<{ kind: "DAILY"; code: "OFF_BY_OWNER_ELSEWHERE" }>
  | Readonly<{ kind: "DAILY"; code: "ON"; epoch: number; baseline: DailyBaseline }>
  | Readonly<{ kind: "DAILY"; code: "ON_FAILED"; reason: "INTERNAL_ERROR" | "UNKNOWN_REASON" }>
  | Readonly<{ kind: "DAILY"; code: "OFF_EXPLICIT" }>
  | Readonly<{ kind: "S4" | "ROUTING"; code: "ON" | "OFF_EXPLICIT" | "OFF_BY_OWNER_ELSEWHERE" }>
  | Readonly<{ kind: "S4"; code: "ON_FAILED"; reason: S4Failure }>
  | Readonly<{ kind: "ROUTING"; code: "ON_FAILED"; reason: "SESSION_CAPACITY" | "UNKNOWN_REASON" }>
  | Readonly<{ kind: "WORKTREE_CREATE"; code: "COMPLETED" | "FAILED" | "UNKNOWN" }>
  | Readonly<{ kind: "MOVED"; code: "AWAY"; to: string; seq: number }> // `to`: location digest, "OTHER_PROJECT" or "WORKSPACE"
  | Readonly<{ kind: "CONTEXT"; code: "ADDED"; view: TraceView | "LOCATION_MISMATCH" }>
  | Readonly<{ kind: "CONTEXT"; code: "OMITTED"; reason: ContextOmission }>;

/** Shape of a journal location digest. Not a vocabulary check: it only admits an HMAC hex value. */
export const TRACE_LOCATION_DIGEST = /^[0-9a-f]{64}$/u;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const listed = <T extends string>(list: readonly T[], value: unknown): value is T =>
  (list as readonly unknown[]).includes(value);
const reasonOf = <T extends string>(list: readonly T[], value: unknown): T | "UNKNOWN_REASON" =>
  listed(list, value) ? value : "UNKNOWN_REASON";
const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

const STATE_INVALID = Object.freeze({ state: "UNKNOWN", reason: "STATE_INVALID" } as const);
const OFF_STATES = ["OFF", "UNAVAILABLE", "UNKNOWN"] as const;

/** Undefined when `value` is not a state of the trace view. */
function offView<T extends string>(
  value: unknown,
  reasons: readonly T[],
): OffView<T | "UNKNOWN_REASON"> | undefined {
  if (!isRecord(value)) return undefined;
  const { state, reason } = value;
  if (!listed(OFF_STATES, state)) return undefined;
  return Object.freeze({ state, reason: reasonOf(reasons, reason) });
}

function featureView<On extends "READY" | "ON", T extends string>(
  value: FeatureState,
  on: On,
  reasons: readonly T[],
): On | OffView<T | "UNKNOWN_REASON" | "STATE_INVALID"> {
  try {
    if (value.state === on) return value.reason === undefined ? on : STATE_INVALID;
    return offView(value, reasons) ?? STATE_INVALID;
  } catch {
    return STATE_INVALID;
  }
}

/** Never returns text from the input except listed values. */
export function toTraceView(view: SessionStateView): TraceView {
  return Object.freeze({
    daily: featureView(view.daily, "READY", TRACE_DAILY_STATE_REASONS),
    s4: featureView(view.s4, "ON", TRACE_S4_STATE_REASONS),
    routing: featureView(view.routing, "ON", TRACE_S4_STATE_REASONS),
  });
}

function normalizeView(value: unknown): TraceView | "LOCATION_MISMATCH" | null {
  if (value === "LOCATION_MISMATCH") return value;
  if (!isRecord(value)) return null;
  const daily = value.daily === "READY" ? "READY" : offView(value.daily, TRACE_DAILY_STATE_REASONS);
  const s4 = value.s4 === "ON" ? "ON" : offView(value.s4, TRACE_S4_STATE_REASONS);
  const routing = value.routing === "ON" ? "ON" : offView(value.routing, TRACE_S4_STATE_REASONS);
  if (daily === undefined || s4 === undefined || routing === undefined) return null;
  return Object.freeze({ daily, s4, routing });
}

function normalizeFollow(value: Record<string, unknown>): TraceEvent | null {
  const { code } = value;
  if (code === "WAIT_LIMIT") return { kind: "FOLLOW", code };
  if (code === "REFUSED") {
    const { reason } = value;
    return listed(TRACE_FOLLOW_REFUSALS, reason) ? { kind: "FOLLOW", code, reason } : null;
  }
  const { daily, s4, routing } = value;
  if (
    code !== "ARRIVED" ||
    !listed(TRACE_FOLLOW_DECISIONS, daily) ||
    !listed(TRACE_FOLLOW_DECISIONS, s4) ||
    !listed(TRACE_FOLLOW_DECISIONS, routing)
  )
    return null;
  return { kind: "FOLLOW", code, daily, s4, routing };
}

function normalize(value: Record<string, unknown>): TraceEvent | null {
  const { kind, code } = value;
  switch (kind) {
    case "FOLLOW":
      return normalizeFollow(value);
    case "DAILY": {
      if (code === "OFF_EXPLICIT" || code === "OFF_BY_OWNER_ELSEWHERE") return { kind, code };
      if (code === "ON_FAILED")
        return { kind, code, reason: reasonOf(["INTERNAL_ERROR"], value.reason) };
      const { epoch } = value;
      if (code !== "ON" || !isCount(epoch)) return null;
      return { kind, code, epoch, baseline: reasonOf(TRACE_DAILY_BASELINES, value.baseline) };
    }
    case "S4":
    case "ROUTING": {
      if (code === "ON" || code === "OFF_EXPLICIT" || code === "OFF_BY_OWNER_ELSEWHERE")
        return { kind, code };
      if (code !== "ON_FAILED") return null;
      return kind === "S4"
        ? { kind, code, reason: reasonOf(TRACE_S4_FAILURES, value.reason) }
        : { kind, code, reason: reasonOf(["SESSION_CAPACITY"], value.reason) };
    }
    case "WORKTREE_CREATE":
      return listed(["COMPLETED", "FAILED", "UNKNOWN"], code) ? { kind, code } : null;
    case "MOVED": {
      const { to, seq } = value;
      if (code !== "AWAY" || !isCount(seq) || typeof to !== "string") return null;
      if (to !== "OTHER_PROJECT" && to !== "WORKSPACE" && !TRACE_LOCATION_DIGEST.test(to))
        return null;
      return { kind, code, to, seq };
    }
    case "CONTEXT": {
      if (code === "OMITTED") {
        const { reason } = value;
        return listed(TRACE_CONTEXT_OMISSIONS, reason) ? { kind, code, reason } : null;
      }
      if (code !== "ADDED") return null;
      const view = normalizeView(value.view);
      return view === null ? null : { kind, code, view };
    }
    default:
      return null;
  }
}

/** Frozen copy with only the known fields. Unlisted reason → "UNKNOWN_REASON"; anything else unlisted → null. */
export function normalizeTraceEvent(value: unknown): TraceEvent | null {
  try {
    if (!isRecord(value)) return null;
    const event = normalize(value);
    return event === null ? null : Object.freeze(event);
  } catch {
    return null;
  }
}
