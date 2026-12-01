import * as z from "zod/v4";
import { candidateSchema, type Candidate } from "./s4-registry";
import { resolveRequest, type RequestInput } from "./s4-resolution";

/**
 * R03: a pure plan for a manual re-delegation after a provider-side failure.
 * It never dispatches, retries, overrides a model, or authorises cost. Native Retry/Fallback stays authoritative;
 * anything not positively known to be safe stops with a reason.
 */
export const S4_MAX_FALLBACK_ATTEMPTS = 3;

export type FallbackInput = Readonly<{
  request: RequestInput;
  failure: "RATE_LIMIT" | "QUOTA_EXHAUSTED" | "PROVIDER_ERROR" | "OTHER" | "UNKNOWN";
  /** STARTED_NO_SIDE_EFFECT_PROVEN requires positive evidence; unknown or started-with-effects stops. */
  execution: "NOT_STARTED" | "STARTED_NO_SIDE_EFFECT_PROVEN" | "STARTED" | "UNKNOWN";
  cancellation: "CONFIRMED" | "UNCONFIRMED";
  nativeRetry: "NONE" | "PENDING_OR_ACTIVE" | "UNKNOWN";
  /** Every candidate already tried for this request, including the one that just failed (at least one). */
  attempted: readonly Candidate[];
}>;
export type StopReason =
  | "INVALID" | "FAILURE_NOT_ELIGIBLE" | "EXECUTION_STATE_UNSAFE" | "CANCELLATION_UNCONFIRMED"
  | "NATIVE_RETRY_NOT_SETTLED" | "EXPLICIT_MODEL_PINNED" | "FALLBACK_NOT_APPROVED" | "ATTEMPT_LIMIT" | "NO_APPROVED_CANDIDATE";
export type FallbackPlan =
  | Readonly<{ state: "MANUAL_REDELEGATION"; candidate: Candidate; autoDispatch: false; notice: string }>
  | Readonly<{ state: "STOP"; reason: StopReason; autoDispatch: false }>;

const shape = z.object({
  failure: z.enum(["RATE_LIMIT", "QUOTA_EXHAUSTED", "PROVIDER_ERROR", "OTHER", "UNKNOWN"]),
  execution: z.enum(["NOT_STARTED", "STARTED_NO_SIDE_EFFECT_PROVEN", "STARTED", "UNKNOWN"]),
  cancellation: z.enum(["CONFIRMED", "UNCONFIRMED"]),
  nativeRetry: z.enum(["NONE", "PENDING_OR_ACTIVE", "UNKNOWN"]),
  attempted: z.array(candidateSchema).min(1),
});
const stop = (reason: StopReason): FallbackPlan => Object.freeze({ state: "STOP", reason, autoDispatch: false });
const key = (c: Candidate): string => JSON.stringify([c.provider, c.model, c.variant ?? null, c.billingRef]);

function plan(input: FallbackInput): FallbackPlan {
  if (input === null || typeof input !== "object" || input.request === null || typeof input.request !== "object") return stop("INVALID");
  const parsed = shape.safeParse(input);
  if (!parsed.success) return stop("INVALID");
  const { failure, execution, cancellation, nativeRetry, attempted } = parsed.data;
  if (failure !== "RATE_LIMIT" && failure !== "QUOTA_EXHAUSTED" && failure !== "PROVIDER_ERROR") return stop("FAILURE_NOT_ELIGIBLE");
  if (execution !== "NOT_STARTED" && execution !== "STARTED_NO_SIDE_EFFECT_PROVEN") return stop("EXECUTION_STATE_UNSAFE");
  if (cancellation !== "CONFIRMED") return stop("CANCELLATION_UNCONFIRMED");
  if (nativeRetry !== "NONE") return stop("NATIVE_RETRY_NOT_SETTLED");
  if (input.request.explicit !== undefined) return stop("EXPLICIT_MODEL_PINNED");
  if (input.request.allowFallback !== true) return stop("FALLBACK_NOT_APPROVED");
  if (attempted.length >= S4_MAX_FALLBACK_ATTEMPTS) return stop("ATTEMPT_LIMIT");
  const tried = new Set(attempted.map(key));
  const isTried = (c: Candidate): boolean => tried.has(key(c));
  // Re-resolve with every attempted candidate marked unavailable; the resolver still applies all existing limits.
  const availability = [
    ...input.request.availability.filter(a => !isTried(a.candidate)),
    ...attempted.map(candidate => ({ candidate, state: "UNAVAILABLE" as const })),
  ];
  const result = resolveRequest({ ...input.request, availability });
  if (result.state !== "CANDIDATE_ONLY" || isTried(result.candidate)) return stop("NO_APPROVED_CANDIDATE");
  return Object.freeze({
    state: "MANUAL_REDELEGATION", candidate: result.candidate, autoDispatch: false,
    notice: "Suggested for manual re-delegation only; not dispatched, not authorization, and any cost remains subject to the owner's approval.",
  });
}

export function planManualRedelegation(input: FallbackInput): FallbackPlan {
  try {
    return plan(input);
  } catch {
    return stop("INVALID");
  }
}
