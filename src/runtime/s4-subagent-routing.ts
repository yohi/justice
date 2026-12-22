import { s4IdSchema } from "../core/s4-registry";
import type { S4NativeModel } from "../core/s4-guidance";

const MAX_ROUTING_REQUESTS = 16;
const MARKER_PREFIX = "[justice:";

export type S4RequestMarker =
  | Readonly<{ state: "VALID"; requestID: string; description: string }>
  | Readonly<{ state: "MISSING" | "INVALID" | "DUPLICATE"; description: string }>;

export type S4RoutingProjectionEntry =
  | Readonly<{ requestID: string; nativeAgent: string; state: "CANDIDATE_ONLY"; candidate: S4NativeModel }>
  | Readonly<{ requestID: string; nativeAgent?: string; state: "UNAVAILABLE" }>;

export type S4SubagentRoutingProjection =
  | Readonly<{
      state: "ACTIVE";
      sessionID: string;
      directory: string;
      entries: readonly S4RoutingProjectionEntry[];
    }>
  | Readonly<{ state: "OFF" | "UNAVAILABLE" }>;

export type S4RoutingSkipReason =
  | "OPT_IN_OFF"
  | "SNAPSHOT_UNAVAILABLE"
  | "EXISTING_CHILD"
  | "EXPLICIT_MODEL"
  | "AGENT_MODEL_CONFIGURED"
  | "MARKER_MISSING"
  | "MARKER_INVALID"
  | "MARKER_DUPLICATE"
  | "REQUEST_UNKNOWN"
  | "AGENT_MISMATCH"
  | "RESOLUTION_UNAVAILABLE"
  | "SNAPSHOT_INVALID";

export type S4SubagentRoutingDecision =
  | Readonly<{ outcome: "APPLY"; requestID: string; model: S4NativeModel; description: string }>
  | Readonly<{ outcome: "SKIP"; reason: S4RoutingSkipReason }>;

export type S4RoutingDiagnosticCode =
  | S4RoutingSkipReason
  | "RECOMMENDATION_AVAILABLE"
  | "MODEL_APPLIED"
  | "CORRELATION_INCOMPLETE";
export type S4RoutingDiagnostics = Readonly<{
  record(code: S4RoutingDiagnosticCode): void;
  snapshot(): Readonly<Record<S4RoutingDiagnosticCode, number>>;
  dispose(): void;
}>;

export type S4SubagentRoutingInput = Readonly<{
  description: string;
  agent: string;
  parentSessionID: string;
  childSessionID?: string;
  explicitModel?: S4NativeModel;
  configuredAgentModel?: S4NativeModel;
  routingOn: boolean;
  projection: S4SubagentRoutingProjection;
  directory: string;
}>;

const MARKER_SKIP_REASONS = Object.freeze({
  MISSING: "MARKER_MISSING",
  DUPLICATE: "MARKER_DUPLICATE",
  INVALID: "MARKER_INVALID",
} as const satisfies Record<Exclude<S4RequestMarker["state"], "VALID">, S4RoutingSkipReason>);

const skip = (reason: S4RoutingSkipReason): S4SubagentRoutingDecision => Object.freeze({ outcome: "SKIP", reason });
const validID = (value: unknown): value is string => typeof value === "string" && s4IdSchema.safeParse(value).success;

/** Parses only one exact leading `[justice:<Request ID>] ` marker and never modifies the input. */
export function parseS4RequestMarker(description: string): S4RequestMarker {
  if (!description.startsWith(MARKER_PREFIX)) return Object.freeze({ state: "MISSING", description });
  const markerCount = description.split(MARKER_PREFIX).length - 1;
  if (markerCount > 1) return Object.freeze({ state: "DUPLICATE", description });
  const match = /^\[justice:([^\]\s]+)\] ([\s\S]*)$/u.exec(description);
  const requestID = match?.[1];
  if (match === null || !validID(requestID)) return Object.freeze({ state: "INVALID", description });
  return Object.freeze({ state: "VALID", requestID, description: match[2] ?? "" });
}

const isObject = (value: unknown): boolean => typeof value === "object" && value !== null;

function validProjection(projection: Extract<S4SubagentRoutingProjection, { state: "ACTIVE" }>): boolean {
  if (!validID(projection.sessionID) || typeof projection.directory !== "string" || projection.directory.length === 0 ||
    !Array.isArray(projection.entries) || projection.entries.length === 0 || projection.entries.length > MAX_ROUTING_REQUESTS) return false;
  const seen = new Set<string>();
  for (const entry of projection.entries) {
    if (!isObject(entry) || !validID(entry.requestID) || seen.has(entry.requestID)) return false;
    seen.add(entry.requestID);
    if (entry.state === "CANDIDATE_ONLY") {
      if (!isObject(entry.candidate) || !validID(entry.nativeAgent) || !validID(entry.candidate.provider) || !validID(entry.candidate.model) ||
        (entry.candidate.variant !== undefined && !validID(entry.candidate.variant))) return false;
    } else if (entry.state !== "UNAVAILABLE" || (entry.nativeAgent !== undefined && !validID(entry.nativeAgent))) {
      return false;
    }
  }
  return true;
}

/** Applies only an exact candidate from the validated active structured S4 projection. */
export function evaluateS4SubagentRouting(input: S4SubagentRoutingInput): S4SubagentRoutingDecision {
  if (!input.routingOn) return skip("OPT_IN_OFF");
  const projection = input.projection;
  if (projection.state !== "ACTIVE" || projection.sessionID !== input.parentSessionID || projection.directory !== input.directory) {
    return skip("SNAPSHOT_UNAVAILABLE");
  }
  if (!validProjection(projection)) return skip("SNAPSHOT_INVALID");
  if (input.childSessionID !== undefined) return skip("EXISTING_CHILD");
  if (input.explicitModel !== undefined) return skip("EXPLICIT_MODEL");
  if (input.configuredAgentModel !== undefined) return skip("AGENT_MODEL_CONFIGURED");
  const marker = parseS4RequestMarker(input.description);
  if (marker.state !== "VALID") {
    return skip(MARKER_SKIP_REASONS[marker.state]);
  }
  const entry = projection.entries.find(candidate => candidate.requestID === marker.requestID);
  if (entry === undefined) return skip("REQUEST_UNKNOWN");
  if (entry.state === "UNAVAILABLE") return skip("RESOLUTION_UNAVAILABLE");
  if (entry.nativeAgent !== input.agent) return skip("AGENT_MISMATCH");
  return Object.freeze({
    outcome: "APPLY",
    requestID: entry.requestID,
    model: Object.freeze({
      provider: entry.candidate.provider,
      model: entry.candidate.model,
      ...(entry.candidate.variant === undefined ? {} : { variant: entry.candidate.variant }),
    }),
    description: marker.description,
  });
}

const DIAGNOSTIC_CODES: readonly S4RoutingDiagnosticCode[] = Object.freeze([
  "OPT_IN_OFF",
  "SNAPSHOT_UNAVAILABLE",
  "EXISTING_CHILD",
  "EXPLICIT_MODEL",
  "AGENT_MODEL_CONFIGURED",
  "MARKER_MISSING",
  "MARKER_INVALID",
  "MARKER_DUPLICATE",
  "REQUEST_UNKNOWN",
  "AGENT_MISMATCH",
  "RESOLUTION_UNAVAILABLE",
  "SNAPSHOT_INVALID",
  "RECOMMENDATION_AVAILABLE",
  "MODEL_APPLIED",
  "CORRELATION_INCOMPLETE",
]);
const MAX_DIAGNOSTIC_COUNT = 1_000_000;

/** Fixed-vocabulary, saturating aggregate counters; no event identities or input text are retained. */
export function createS4RoutingDiagnostics(): S4RoutingDiagnostics {
  const counts = new Map<S4RoutingDiagnosticCode, number>(DIAGNOSTIC_CODES.map(code => [code, 0]));
  let disposed = false;
  return Object.freeze({
    record(code: S4RoutingDiagnosticCode): void {
      if (disposed || !DIAGNOSTIC_CODES.includes(code)) return;
      counts.set(code, Math.min(MAX_DIAGNOSTIC_COUNT, (counts.get(code) ?? 0) + 1));
    },
    snapshot(): Readonly<Record<S4RoutingDiagnosticCode, number>> {
      return Object.freeze(Object.fromEntries(DIAGNOSTIC_CODES.map(code => [code, counts.get(code) ?? 0])) as Record<S4RoutingDiagnosticCode, number>);
    },
    dispose(): void {
      disposed = true;
      for (const code of DIAGNOSTIC_CODES) counts.set(code, 0);
    },
  });
}
