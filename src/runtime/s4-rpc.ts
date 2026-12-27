// src/runtime/s4-rpc.ts
//
// Native RPC contract and single command operation for Justice S4 (advisory model guidance).
// The Server plugin is the only state holder; the TUI plugin only renders the returned text.
// No `@opencode/*` import, so the contract can be bundled into both entry points.
// S4 state is not authentication or authorization, and nothing here dispatches or overrides a model.
// Responses carry fixed vocabulary, counts and validated identifiers only: no raw exceptions,
// absolute paths, credentials, billing references or prompts.

import type { S4Failure, TraceEvent } from "../core/diagnostic-trace/events";
import { S4_MAX_GUIDANCE_CHARS, S4_MAX_REQUESTS, type S4MultiInput } from "../core/s4-guidance";
import { toProjectRootStatus, type ProjectRootStatus } from "../core/s4-model-config/project-root";
import { s4IdSchema } from "../core/s4-registry";
import type { FeatureState } from "../core/session-state/format";
import {
  createRegistrationIdentity,
  describeInstance,
  type ObservationIdentity,
} from "./observation-identity";
import { activationRecordCode, createActivationRecords, formatActivationRecord, type ActivationSubject } from "./s4-activation-record";
import type { S4AdvisoryService, S4StatusEntry, S4StatusSnapshot } from "./s4-advisory";
import type { FollowOutcome, FollowOwner, FollowRun, FollowTarget } from "./follow-session-move";
import type { S4SubagentRoutingProjection } from "./s4-subagent-routing";
import { createS4SubagentRoutingSessions, type S4SubagentRoutingSessions } from "./s4-subagent-routing-session";

/**
 * Appended to the S4 guidance only while this session's Routing opt-in is ON. It reports the opt-in, not
 * that Routing was or will be applied to a call; the Hook re-checks every condition by itself.
 */
const ROUTING_ON_NOTICE = [
  "S4 Subagent Routing: ON for this session (owner opt-in).",
  "For a matching CANDIDATE_ONLY request whose Native Agent Model is NOT_CONFIGURED, omit `model` and start `description` with `[justice:<Request ID>]` and one space.",
  "An explicit owner model instruction wins. An owner statement that Routing is OFF or must not be used wins over this notice: then do not omit `model` or add the marker for Routing.",
  "An ON line seen only in earlier context is not proof that Routing is still ON. This does not prove that Routing was applied to a call.",
].join("\n");

export const S4_RPC_ID = "justice-s4-advisory";
export const S4_RPC_METHOD = "execute";

/** Names carry no leading slash. Not part of the Daily Advisory command set. */
export const S4_COMMAND_NAMES = ["justice-s4-on", "justice-s4-off", "justice-s4-status"] as const;
export const S4_ROUTING_COMMAND_NAMES = ["justice-s4-routing-on", "justice-s4-routing-off", "justice-s4-routing-status"] as const;
export const S4_ALL_COMMAND_NAMES = [...S4_COMMAND_NAMES, ...S4_ROUTING_COMMAND_NAMES] as const;
export type S4CommandName = (typeof S4_ALL_COMMAND_NAMES)[number];

export type S4RpcRequest = Readonly<{ command: S4CommandName; sessionID: string; directory: string }>;
export type S4RpcOutcome = "OK" | "REJECTED" | "UNAVAILABLE";
export type S4RpcResponse = Readonly<{ outcome: S4RpcOutcome; text: string }>;

/** Fixed non-OK reason vocabulary, grouped by outcome. */
export type S4RejectReason = "INVALID_REQUEST" | "SESSION_MISMATCH" | "LOCATION_MISMATCH" | "WORKSPACE_UNSUPPORTED" | "SUPERSEDED";
export type S4UnavailableReason =
  | "CONFIG_INVALID"
  | "NATIVE_READ_FAILED"
  | "ACTIVATION_FAILED"
  | "SNAPSHOT_INVALID"
  | "UNSUPPORTED_ENTRY"
  | "DISPOSED"
  | "CONTEXT_UNAVAILABLE";

/** Activation failures exposed by the input loader: a subset of S4UnavailableReason (internal ConfigReason never leaks). */
export type ActivationFailure = Extract<S4UnavailableReason, "CONFIG_INVALID" | "CONTEXT_UNAVAILABLE" | "NATIVE_READ_FAILED" | "ACTIVATION_FAILED">;
/** A failure carries `projectRoot`, the root status of the activation read it was based on (absent = UNKNOWN). */
export type ActivationResult =
  | Readonly<{ ok: true; value: S4MultiInput }>
  | Readonly<{ ok: false; reason: ActivationFailure; projectRoot?: ProjectRootStatus }>;
const ACTIVATION_FAILURES = new Set<unknown>(["CONFIG_INVALID", "CONTEXT_UNAVAILABLE", "NATIVE_READ_FAILED", "ACTIVATION_FAILED"]);

/**
 * Read-only observation of the current configuration files (never applied to an active snapshot).
 * `projectRoot` is the root status of the same read (absent = UNKNOWN).
 */
export type S4ConfigRevisionView =
  | Readonly<{ state: "PRESENT"; revision: string; projectRoot?: ProjectRootStatus }>
  | Readonly<{ state: "ABSENT"; projectRoot?: ProjectRootStatus }>
  | Readonly<{ state: "UNKNOWN"; projectRoot?: ProjectRootStatus }>;

/** Which response a STATUS block is rendered for: the ON success/OFF responses, or the STATUS response. */
export type S4RenderContext = "ON" | "STATUS";

/** Maximum response text in UTF-16 code units; larger output is UNAVAILABLE, never silently truncated. */
export const S4_RPC_MAX_TEXT = 65536;

const MAX_SESSION_ID = 128;
const MAX_DIRECTORY = 4096;
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]+$/u;
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/u;
const REASON_PATTERN = /^[A-Z][A-Z_]{0,63}$/u;
const PREFIX = "Justice S4 Advisory";
const NOTICE =
  "Advisory only; not authorization. Native execution NOT_VERIFIED. Configured and recommended models " +
  "reflect the settings snapshot recorded at the most recent activation and are never re-read by this " +
  "command. The shown state is the committed state at the time of this response (UNKNOWN means it " +
  "cannot be confirmed); later state is not guaranteed.";

/** Portable JSON-Schema RPC definition (same shape as the Daily Advisory definition). */
export const S4_RPC_DEFINITION = Object.freeze({
  id: S4_RPC_ID,
  methods: Object.freeze({
    [S4_RPC_METHOD]: Object.freeze({
      input: Object.freeze({
        type: "object",
        properties: {
          command: { type: "string", enum: [...S4_ALL_COMMAND_NAMES] },
          sessionID: { type: "string", minLength: 1, maxLength: MAX_SESSION_ID },
          directory: { type: "string", minLength: 1, maxLength: MAX_DIRECTORY },
        },
        required: ["command", "sessionID", "directory"],
        additionalProperties: false,
      }),
      output: Object.freeze({
        type: "object",
        properties: {
          outcome: { type: "string", enum: ["OK", "REJECTED", "UNAVAILABLE"] },
          text: { type: "string", maxLength: S4_RPC_MAX_TEXT },
        },
        required: ["outcome", "text"],
        additionalProperties: false,
      }),
    }),
  }),
  events: Object.freeze({}),
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every(k => own.includes(k));
}

export function isS4CommandName(value: unknown): value is S4CommandName {
  return (S4_ALL_COMMAND_NAMES as ReadonlyArray<unknown>).includes(value);
}

/** Strict input validation: exact keys, fixed command set, bounded strings. Returns null on any violation. */
export function parseS4RpcRequest(value: unknown): S4RpcRequest | null {
  if (!isRecord(value) || !exactKeys(value, ["command", "sessionID", "directory"])) return null;
  const { command, sessionID, directory } = value;
  if (!isS4CommandName(command)) return null;
  if (typeof sessionID !== "string" || sessionID.length === 0 || sessionID.length > MAX_SESSION_ID || !SESSION_ID_PATTERN.test(sessionID)) return null;
  if (typeof directory !== "string" || directory.length === 0 || directory.length > MAX_DIRECTORY || directory.includes("\0")) return null;
  return Object.freeze({ command, sessionID, directory });
}

/** Client-side validation of the Server response: exact keys and bounded text, otherwise null (UNAVAILABLE). */
export function parseS4RpcResponse(value: unknown): S4RpcResponse | null {
  if (!isRecord(value) || !exactKeys(value, ["outcome", "text"])) return null;
  const { outcome, text } = value;
  if (outcome !== "OK" && outcome !== "REJECTED" && outcome !== "UNAVAILABLE") return null;
  if (typeof text !== "string" || text.length > S4_RPC_MAX_TEXT) return null;
  return Object.freeze({ outcome, text });
}

const safeId = (value: unknown): value is string => typeof value === "string" && s4IdSchema.safeParse(value).success;
const show = (value: unknown, missing = "UNKNOWN"): string => (value === undefined ? missing : safeId(value) ? value : "UNKNOWN");

function modelLabel(model: S4StatusEntry["configured"], missing: string): string {
  if (model === undefined) return missing;
  if (!isRecord(model) || !safeId(model.provider) || !safeId(model.model) || (model.variant !== undefined && !safeId(model.variant))) return "UNKNOWN";
  return `${model.provider}/${model.model}${model.variant === undefined ? "" : `#${model.variant}`}`;
}

const ENTRY_STATES = new Set<unknown>(["CANDIDATE_ONLY", "UNAVAILABLE"]);
const BINDINGS = new Set<unknown>(["MATCHING", "DIFFERENT", "NOT_CONFIGURED", "NOT_APPLICABLE"]);
const STATUS_REASONS = new Set<unknown>([
  "CONFIG_INVALID", "CONTEXT_UNAVAILABLE", "LOCATION_MISMATCH", "DISPOSED", "ACTIVATION_FAILED", "UNSUPPORTED_ENTRY", "SNAPSHOT_INVALID",
]);
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

function consistent(snapshot: Extract<S4StatusSnapshot, { state: "ON" }>): boolean {
  const entries: unknown = snapshot.entries;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > S4_MAX_REQUESTS) return false;
  if (!isCount(snapshot.candidateCount) || !isCount(snapshot.unavailableCount) || !isCount(snapshot.guidanceOmitted)) return false;
  const ids = new Set<unknown>();
  let candidates = 0;
  let unavailable = 0;
  for (const entry of entries as unknown[]) {
    if (!isRecord(entry) || !ENTRY_STATES.has(entry.state) || !BINDINGS.has(entry.binding) || ids.has(entry.id)) return false;
    ids.add(entry.id);
    if (entry.state === "CANDIDATE_ONLY") candidates++;
    else unavailable++;
  }
  return candidates === snapshot.candidateCount && unavailable === snapshot.unavailableCount &&
    snapshot.guidanceOmitted <= entries.length;
}

const DIGEST_PATTERN = /^[0-9a-f]{64}$/u;
const PROFILE_LAYERS = new Set<unknown>(["global", "project", "implicit"]);
const DEFINITION_LAYERS = ["global", "project", "profile"] as const;

function revisionLabel(view: S4ConfigRevisionView | undefined): string {
  if (!isRecord(view)) return "UNKNOWN";
  if (view.state === "ABSENT") return "ABSENT";
  return view.state === "PRESENT" && typeof view.revision === "string" && DIGEST_PATTERN.test(view.revision) ? view.revision : "UNKNOWN";
}

/**
 * Bounded projection of new-format metadata: safe IDs, digests, layer names, counts and root statuses only.
 * Snapshot Project Root (both contexts) is the stored activation read's status; Current Project Root
 * (STATUS only, always) is the status of this response's revision read, UNKNOWN when there was none.
 */
function renderConfigMeta(meta: unknown, current: S4ConfigRevisionView | undefined, context: S4RenderContext): string[] {
  const m = isRecord(meta) ? meta : {};
  const active = typeof m.revision === "string" && DIGEST_PATTERN.test(m.revision) ? m.revision : "UNKNOWN";
  const source = isRecord(m.source) ? m.source : {};
  const counts = new Map<unknown, number>(DEFINITION_LAYERS.map(layer => [layer, 0]));
  const aliasRefs = new Set<string>();
  let countable = true;
  for (const key of ["aliases", "agents", "categories", "requests"]) {
    const map = source[key];
    if (!(map instanceof Map)) { countable = false; continue; }
    for (const definition of map.values() as Iterable<unknown>) {
      if (!isRecord(definition) || !(DEFINITION_LAYERS as readonly unknown[]).includes(definition.layer)) { countable = false; continue; }
      counts.set(definition.layer, (counts.get(definition.layer) ?? 0) + 1);
      if (Array.isArray(definition.aliasRefs)) for (const ref of definition.aliasRefs as unknown[]) if (safeId(ref)) aliasRefs.add(ref);
    }
  }
  const lines = [
    "Configuration: justice.jsonc (schemaVersion 1)",
    `  Profile: ${show(m.profile)}`,
    `  Profile Source: ${PROFILE_LAYERS.has(source.profileLayer) ? String(source.profileLayer) : "UNKNOWN"}`,
    `  Active Snapshot Revision: ${active}`,
    countable
      ? `  Definition Sources: global=${counts.get("global") ?? 0} project=${counts.get("project") ?? 0} profile=${counts.get("profile") ?? 0} aliasRefs=${aliasRefs.size}`
      : "  Definition Sources: UNKNOWN",
    `  Snapshot Project Root: ${toProjectRootStatus(m.projectRoot)}`,
  ];
  if (current !== undefined) {
    const file = revisionLabel(current);
    const state = active === "UNKNOWN" || file === "UNKNOWN" ? "UNKNOWN" : file === active ? "CURRENT" : "CHANGED_REQUIRES_REON";
    lines.push(`  Current File Revision: ${file}`, `  Revision State: ${state}`);
    if (state === "CHANGED_REQUIRES_REON") lines.push("  Note: run justice-s4-on again to use the current files; this session keeps its snapshot.");
  }
  if (context === "STATUS") lines.push(`  Current Project Root: ${toProjectRootStatus(isRecord(current) ? current.projectRoot : undefined)}`);
  return lines;
}

function renderEntry(entry: S4StatusEntry): string[] {
  const lines = [`Request: ${show(entry.id)}`, `  Native Agent: ${show(entry.nativeAgent)}`, `  State: ${entry.state}`];
  if (entry.state === "UNAVAILABLE") {
    lines.push(`  Reason: ${typeof entry.reason === "string" && REASON_PATTERN.test(entry.reason) ? entry.reason : "UNKNOWN"}`);
  }
  lines.push(`  Configured Model: ${modelLabel(entry.configured, "NOT_CONFIGURED_OR_UNKNOWN")}`);
  lines.push(`  Recommended Model: ${modelLabel(entry.recommended, "NONE")}`);
  lines.push(`  Binding: ${entry.binding}`);
  return lines;
}

/**
 * Renders a STATUS snapshot; `ok` is false when the snapshot is inconsistent, UNAVAILABLE, or over budget.
 * Configuration lines are added only for a new-format snapshot (`configMeta`); legacy output is unchanged.
 * `current` is a read-only observation of the files, shown only when supplied. `context` selects the
 * response: "ON" (ON success, OFF, formatS4Status) or "STATUS" (adds Current Project Root).
 */
export function renderS4Status(
  snapshot: S4StatusSnapshot,
  version: string,
  current?: S4ConfigRevisionView,
  context: S4RenderContext = "ON",
): Readonly<{ ok: boolean; text: string }> {
  const head = `${PREFIX} STATUS (version ${VERSION_PATTERN.test(version) ? version : "UNKNOWN"})`;
  const failed = (reason: string): Readonly<{ ok: boolean; text: string }> =>
    Object.freeze({ ok: false, text: [head, `state=UNAVAILABLE reason=${reason}`, NOTICE].join("\n") });
  try {
    const raw: unknown = snapshot;
    if (!isRecord(raw) || raw.advisoryOnly !== true) return failed("SNAPSHOT_INVALID");
    if (snapshot.state === "OFF") return Object.freeze({ ok: true, text: [head, "state=OFF", NOTICE].join("\n") });
    if (snapshot.state === "UNAVAILABLE") return failed(STATUS_REASONS.has(snapshot.reason) ? String(snapshot.reason) : "SNAPSHOT_INVALID");
    if (snapshot.state !== "ON" || !consistent(snapshot)) return failed("SNAPSHOT_INVALID");
    const lines = [
      head, "state=ON", NOTICE,
      `requests=${snapshot.entries.length} candidates=${snapshot.candidateCount} unavailable=${snapshot.unavailableCount} guidanceOmitted=${snapshot.guidanceOmitted}`,
      ...("configMeta" in snapshot && snapshot.configMeta !== undefined ? renderConfigMeta(snapshot.configMeta, current, context) : []),
      ...snapshot.entries.flatMap(renderEntry),
    ];
    const text = lines.join("\n");
    return text.length > S4_RPC_MAX_TEXT ? failed("SNAPSHOT_INVALID") : Object.freeze({ ok: true, text });
  } catch {
    return failed("SNAPSHOT_INVALID");
  }
}

/** Server formatter for a STATUS snapshot (version, state, every request, counts). */
export function formatS4Status(snapshot: S4StatusSnapshot, version: string): string {
  return renderS4Status(snapshot, version).text;
}

function response(outcome: S4RpcOutcome, text: string): S4RpcResponse {
  return text.length > S4_RPC_MAX_TEXT
    ? Object.freeze({ outcome: "UNAVAILABLE", text: `${PREFIX}: UNAVAILABLE reason=SNAPSHOT_INVALID (advisory only)` })
    : Object.freeze({ outcome, text });
}

const rejected = (reason: S4RejectReason): S4RpcResponse =>
  response("REJECTED", `${PREFIX}: REJECTED reason=${reason} (no change applied by this request; advisory only, not authorization)`);

/**
 * `state` is OFF only when this request confirmed OFF; UNKNOWN when it cannot be confirmed; omitted when unchanged.
 * `projectRoot` is appended only when passed (ON failures produced by `loadInput`).
 */
const unavailable = (reason: S4UnavailableReason, state?: "OFF" | "UNKNOWN", projectRoot?: ProjectRootStatus): S4RpcResponse =>
  response("UNAVAILABLE", state === undefined
    ? `${PREFIX}: UNAVAILABLE reason=${reason} (no change applied by this request; advisory only, not authorization)`
    : `${PREFIX}: UNAVAILABLE reason=${reason} state=${state}${projectRoot === undefined ? "" : ` projectRoot=${projectRoot}`} (advisory only, not authorization)`);

/** An OFF this instance cannot accept still withdraws the permission to follow a Session move. */
function reportUnreadOff(
  request: S4RpcRequest,
  follow: Readonly<{ directory: string; owner: FollowOwner }>,
): void {
  const { command, sessionID } = request;
  if (request.directory !== follow.directory) return;
  if (command !== "justice-s4-off" && command !== "justice-s4-routing-off") return;
  try {
    follow.owner.off(sessionID, command === "justice-s4-off" ? "s4" : "routing", undefined);
  } catch {
    /* fail-open */
  }
}

/** Fixed answer for a registered RPC that cannot serve S4 (invalid configuration, unsupported workspace). */
export function createS4FixedResponder(
  reason: "CONFIG_INVALID" | "CONTEXT_UNAVAILABLE" | "WORKSPACE_UNSUPPORTED",
  follow?: Readonly<{ directory: string; owner: FollowOwner }>,
): (input: unknown) => Promise<S4RpcResponse> {
  return async (input: unknown): Promise<S4RpcResponse> => {
    const request = parseS4RpcRequest(input);
    if (request === null) return rejected("INVALID_REQUEST");
    if (follow !== undefined) reportUnreadOff(request, follow);
    return reason === "WORKSPACE_UNSUPPORTED" ? rejected(reason) : unavailable(reason);
  };
}

export type S4CommandDeps = Readonly<{
  service: S4AdvisoryService;
  /** The Server plugin's own location; requests for any other directory are rejected. */
  directory: string;
  projectID: string;
  version: string;
  getSession(sessionID: string): Promise<unknown>;
  /** Independent Default-OFF opt-in state; a controller-owned state is used when omitted. */
  routingSessions?: S4SubagentRoutingSessions;
  /** False while no Native Hook can apply routing; ON/STATUS then report unavailability. Defaults to true. */
  routingAvailable?(): boolean;
  /**
   * Reads configuration and Native agents/models and builds the activation input. Failures are the
   * fixed ActivationFailure subset; a thrown error is treated as NATIVE_READ_FAILED.
   */
  loadInput(): Promise<ActivationResult>;
  /** Optional read-only observation of the current configuration revision, used by STATUS of a new-format snapshot only. */
  currentConfigRevision?(): Promise<S4ConfigRevisionView>;
  /** True only for a known "session does not exist" failure; other read failures are NATIVE_READ_FAILED. */
  isSessionNotFound?(error: unknown): boolean;
  /** Observation identity for the STATUS scope line; one per plugin instance, shared with Daily. */
  identity?: ObservationIdentity;
  /** Display-only notification of a completed state transition; its errors are contained. */
  onTransition?(sessionID: string, event: S4TransitionEvent): void;
  /** Follow session move: owner ON/OFF and STATUS are reported to it. */
  followOwner?: FollowOwner;
}>;

export type S4TransitionEvent = Extract<TraceEvent, { kind: "S4" | "ROUTING" }>;

/** One Hook invocation's claim on the routing opt-in and S4 activation that were current when it started. */
export type S4RoutingLease = Readonly<{
  /**
   * Runs the final Session read and then `read`, re-validates that Session and both generations,
   * then runs `apply` with no await in between. `read` goes last so the caller's Host state is the
   * freshest; a Host-side Session change made while `read` is pending is not seen.
   * Returns false, without calling `apply`, when anything changed. Read errors are thrown.
   */
  commit<T>(
    read: () => Promise<T>,
    apply: (projection: Extract<S4SubagentRoutingProjection, { state: "ACTIVE" }>, value: T) => void,
  ): Promise<boolean>;
}>;

/** The state and reason / record code that the two STATUS commands report. */
export type S4SessionState = Readonly<{ advisory: FeatureState; routing: FeatureState }>;

export type S4CommandController = Readonly<{
  routingSessions: S4SubagentRoutingSessions;
  /** Automatic re-activation after a verified Session move. */
  follow: Readonly<{ s4: FollowTarget; routing: FollowTarget }>;
  /** Synchronous and read-only; the caller validates the Session. Routing is the opt-in, not its application. */
  sessionState(sessionID: string): S4SessionState;
  /** Validates an untrusted RPC input, then runs the single command operation. */
  handle(input: unknown): Promise<S4RpcResponse>;
  executeS4Command(request: S4RpcRequest): Promise<S4RpcResponse>;
  /**
   * Hands guidance for the LLM context to `supply` in the same synchronous section as the final
   * dispose/generation re-check (no await in between), so a superseded generation can never be
   * published. `supply` is not called when validation fails; errors from it are contained.
   */
  supplyContextGuidance(sessionID: string, supply: (guidance: string) => void): Promise<void>;
  openRoutingLease(sessionID: string): Promise<S4RoutingLease | "OPT_IN_OFF" | "SNAPSHOT_UNAVAILABLE">;
  /** Read-only variant of the above that returns the text; the caller publishes after an await, so production publication must use supplyContextGuidance. */
  contextGuidance(sessionID: string): Promise<string | undefined>;
  dispose(): void;
}>;

/**
 * Single S4 command operation. Arrival order (a controller-global monotonic sequence) and the
 * validated generation (`activeGeneration`, per session) are kept apart: a sequence number is
 * drawn on arrival, only a validated ON/OFF is promoted, and every commit happens in a
 * synchronous section after re-checking dispose and the current generation.
 */
export function createS4CommandController(deps: S4CommandDeps): S4CommandController {
  const { service, directory, projectID, version } = deps;
  const routingSessions = deps.routingSessions ?? createS4SubagentRoutingSessions();
  // Arrival numbers come from one controller-global monotonic counter, so a request rejected for
  // an unknown sessionID never allocates per-ID map memory. Rejected numbers leave gaps, which
  // are not state changes; only a validated ON/OFF is promoted into activeGeneration.
  const activeGeneration = new Map<string, number>();
  // Routing ON/OFF is ordered on its own, so Advisory commands never supersede it or the reverse.
  const routingGeneration = new Map<string, number>();
  // Whether work in progress is still current is tracked apart from the order of owner operations:
  // voiding work removes or replaces the token and never issues an operation number. Routing has no
  // work in progress and needs none.
  const activations = new Map<string, object>();
  const working = new Map<string, object>(); // token of an ON that has not finished
  const automatic = new Map<string, object>(); // token of an unfinished automatic activation
  let disposed = false;
  let sequence = 0;
  const identity = deps.identity ?? createRegistrationIdentity();
  const instance = describeInstance(identity, directory);
  const activationRecords = createActivationRecords();
  const routingRecords = createActivationRecords();

  /** Called after the state change it describes; never affects that change or the response. */
  const notify = (sessionID: string, event: S4TransitionEvent): void => {
    try {
      deps.onTransition?.(sessionID, event);
    } catch {
      /* diagnostic only */
    }
  };
  /** A follow notification never affects the operation it describes. */
  const followed = <T>(action: (owner: FollowOwner) => T): T | undefined => {
    try {
      return deps.followOwner === undefined ? undefined : action(deps.followOwner);
    } catch {
      return undefined;
    }
  };
  const notifyFailure = (sessionID: string, reason: S4UnavailableReason): void =>
    // The journal replaces an unlisted reason with UNKNOWN_REASON.
    notify(sessionID, { kind: "S4", code: "ON_FAILED", reason: reason as S4Failure });

  /** Appends diagnostic lines after the unchanged STATUS text; omitted when they would not fit. */
  const withRecord = (text: string, subject: ActivationSubject, sessionID: string, on: boolean): string => {
    const advisory = subject === "ADVISORY";
    const lines = formatActivationRecord({
      subject,
      on,
      kind: (advisory ? activationRecords : routingRecords).get(sessionID),
      handled: (advisory ? activeGeneration : routingGeneration).has(sessionID),
      scope: `scope=THIS_PLUGIN_INSTANCE instance=${instance.instance} location=${instance.location} session=${identity.displayToken("session", sessionID)}`,
    });
    const full = [text, ...lines].join("\n");
    return full.length > S4_RPC_MAX_TEXT ? text : full;
  };

  const sessionState = (sessionID: string): S4SessionState => {
    if (disposed) {
      const gone: FeatureState = { state: "UNAVAILABLE", reason: "DISPOSED" };
      return { advisory: gone, routing: gone };
    }
    const snapshot = service.statusSnapshot(sessionID, directory);
    let advisory: FeatureState;
    if (!renderS4Status(snapshot, version).ok) {
      advisory = { state: "UNAVAILABLE", reason: snapshot.state === "UNAVAILABLE" ? snapshot.reason : "SNAPSHOT_INVALID" };
    } else if (snapshot.state === "ON") {
      advisory = { state: "ON" };
    } else {
      advisory = {
        state: "OFF",
        reason: activationRecordCode(false, activationRecords.get(sessionID), activeGeneration.has(sessionID)),
      };
    }
    let routing: FeatureState;
    if (deps.routingAvailable?.() === false) routing = { state: "UNAVAILABLE", reason: "HOOK_UNAVAILABLE" };
    else if (routingSessions.isOn(sessionID)) routing = { state: "ON" };
    else {
      routing = {
        state: "OFF",
        reason: activationRecordCode(false, routingRecords.get(sessionID), routingGeneration.has(sessionID)),
      };
    }
    return { advisory, routing };
  };

  const notFound = (error: unknown): boolean => {
    try {
      return deps.isSessionNotFound?.(error) === true;
    } catch {
      return false;
    }
  };

  const checkSession = (session: unknown, sessionID: string): S4RejectReason | undefined => {
    if (!isRecord(session) || session.id !== sessionID || session.projectID !== projectID) return "SESSION_MISMATCH";
    // Public session info carries no workspace identity; a workspace-scoped session cannot be verified.
    if (session.workspaceID !== undefined) return "WORKSPACE_UNSUPPORTED";
    const location = session.location;
    if (!isRecord(location) || location.directory !== directory) return "LOCATION_MISMATCH";
    return undefined;
  };

  /** Undefined when the Host confirms this session in this location; otherwise the fixed failure. */
  const validateSession = async (
    sessionID: string,
    seen?: (session: unknown) => void,
  ): Promise<S4RpcResponse | undefined> => {
    let session: unknown;
    try {
      session = await deps.getSession(sessionID);
      seen?.(session);
    } catch (error) {
      return notFound(error) ? rejected("SESSION_MISMATCH") : unavailable("NATIVE_READ_FAILED");
    }
    const reason = checkSession(session, sessionID);
    return reason === undefined ? undefined : rejected(reason);
  };

  const current = (sessionID: string, token: object): boolean => !disposed && activations.get(sessionID) === token;
  const stale = (): S4RpcResponse => (disposed ? unavailable("DISPOSED") : rejected("SUPERSEDED"));
  /** Only for the current generation: confirm OFF (never restore an older ON). `projectRoot` only from loadInput failures. */
  const failOff = (sessionID: string, reason: S4UnavailableReason, projectRoot?: ProjectRootStatus): S4RpcResponse => {
    service.off(sessionID);
    activationRecords.set(sessionID, "ON_FAILED");
    notifyFailure(sessionID, reason);
    return unavailable(reason, "OFF", projectRoot);
  };

  const readRevision = async (): Promise<S4ConfigRevisionView> => {
    try {
      const view = await deps.currentConfigRevision?.();
      return view === undefined ? { state: "UNKNOWN" } : view;
    } catch {
      return { state: "UNKNOWN" };
    }
  };

  const statusResponse = async (sessionID: string): Promise<S4RpcResponse> => {
    let snapshot = service.statusSnapshot(sessionID, directory);
    let current: S4ConfigRevisionView | undefined;
    // Legacy snapshots take no await here, so their STATUS path is unchanged.
    if (snapshot.state === "ON" && snapshot.configMeta !== undefined && deps.currentConfigRevision !== undefined) {
      current = await readRevision();
      if (disposed) return unavailable("DISPOSED");
      // An OFF given elsewhere during the await applies before the state is read again.
      followed((owner) => owner.reflect(sessionID));
      // Re-read the committed state after the await; the active snapshot itself is never recomputed.
      snapshot = service.statusSnapshot(sessionID, directory);
    }
    // No read here besides the revision read above: Current Project Root comes only from that read.
    const rendered = renderS4Status(snapshot, version, current, "STATUS");
    // An UNAVAILABLE response (including an unrenderable ON/OFF snapshot) carries no record lines.
    const text = !rendered.ok
      ? rendered.text
      : withRecord(rendered.text, "ADVISORY", sessionID, snapshot.state === "ON");
    return response(rendered.ok ? "OK" : "UNAVAILABLE", text);
  };

  /**
   * Shared by the owner ON and the automatic one. With `run` (automatic), validity is checked after
   * every await before the result is looked at, and undefined means "discarded without effect".
   */
  const activate = async (
    sessionID: string,
    token: object,
    run?: FollowRun,
    established?: () => void,
  ): Promise<S4RpcResponse | undefined> => {
    const lost = (): boolean => !current(sessionID, token) || (run !== undefined && !run.holds());
    const discarded = (): S4RpcResponse | undefined => (run === undefined ? stale() : undefined);
    let result: ActivationResult;
    try {
      result = await deps.loadInput();
    } catch {
      return lost() ? discarded() : failOff(sessionID, "NATIVE_READ_FAILED", "UNKNOWN");
    }
    // Validity first: an older result (success or failure) never turns a newer state off.
    if (lost()) return discarded();
    if (!isRecord(result) || (result.ok !== true && !ACTIVATION_FAILURES.has(result.reason))) {
      return failOff(sessionID, "ACTIVATION_FAILED", isRecord(result) ? toProjectRootStatus(result.projectRoot) : "UNKNOWN");
    }
    if (!result.ok) return failOff(sessionID, result.reason, toProjectRootStatus(result.projectRoot));
    const input = result.value;
    // Final identity recheck after the awaited Native reads.
    if (run === undefined) {
      const recheck = await validateSession(sessionID);
      if (lost()) return discarded();
      if (recheck !== undefined) return failOff(sessionID, recheck.outcome === "UNAVAILABLE" ? "NATIVE_READ_FAILED" : "ACTIVATION_FAILED");
    } else {
      // Attribution through the run, so a late read cannot reach the diagnostics.
      const confirmed = await run.confirm(() => current(sessionID, token));
      if (lost() || !confirmed) return undefined;
    }
    // Synchronous commit: no await between the validity check, activation and snapshot.
    if (service.onMulti(sessionID, directory, input) !== true) return failOff(sessionID, "ACTIVATION_FAILED");
    const snapshot = service.statusSnapshot(sessionID, directory);
    if (snapshot.state !== "ON") return failOff(sessionID, "SNAPSHOT_INVALID");
    const rendered = renderS4Status(snapshot, version);
    if (!rendered.ok) return failOff(sessionID, "SNAPSHOT_INVALID");
    activationRecords.set(sessionID, "ON");
    established?.();
    notify(sessionID, { kind: "S4", code: "ON" });
    return response("OK", `${PREFIX}: ON applied for this session.\n${rendered.text}`);
  };

  const followS4: FollowTarget = Object.freeze({
    handled: (sessionID: string): boolean => activeGeneration.has(sessionID),
    async activate(sessionID: string, run: FollowRun): Promise<FollowOutcome> {
      if (disposed) return "DISCARDED";
      // Operation number 0: handled here, and lower than any owner number, pending or later.
      activeGeneration.set(sessionID, 0);
      const token = {};
      activations.set(sessionID, token);
      working.set(sessionID, token);
      automatic.set(sessionID, token);
      const settle = (): FollowOutcome => {
        if (working.get(sessionID) === token) working.delete(sessionID);
        if (automatic.get(sessionID) === token) automatic.delete(sessionID);
        return "SETTLED";
      };
      try {
        service.off(sessionID);
        activationRecords.set(sessionID, "ON_REQUESTED");
        return (await activate(sessionID, token, run)) === undefined ? "DISCARDED" : settle();
      } catch {
        if (!current(sessionID, token) || !run.holds()) return "DISCARDED";
        failOff(sessionID, "ACTIVATION_FAILED");
        return settle();
      }
    },
    abandon(sessionID: string): void {
      const token = automatic.get(sessionID);
      automatic.delete(sessionID);
      if (token === undefined || !current(sessionID, token)) return;
      activations.delete(sessionID);
      working.delete(sessionID);
      failOff(sessionID, "ACTIVATION_FAILED");
    },
    retire(sessionID: string): void {
      if (disposed) return;
      const token = activations.get(sessionID);
      const busy = token !== undefined && working.get(sessionID) === token;
      if (!busy && service.statusSnapshot(sessionID, directory).state === "OFF") return;
      activations.delete(sessionID);
      working.delete(sessionID);
      service.off(sessionID);
      activationRecords.set(sessionID, "OFF_BY_OWNER_ELSEWHERE");
      notify(sessionID, { kind: "S4", code: "OFF_BY_OWNER_ELSEWHERE" });
    },
  });

  /** Sets the opt-in and records the outcome; returns the resulting state. */
  const applyRoutingOn = (sessionID: string): boolean => {
    routingSessions.turnOn(sessionID);
    const on = routingSessions.isOn(sessionID);
    routingRecords.set(sessionID, on ? "ON" : "ON_FAILED");
    notify(
      sessionID,
      on ? { kind: "ROUTING", code: "ON" } : { kind: "ROUTING", code: "ON_FAILED", reason: "SESSION_CAPACITY" },
    );
    return on;
  };

  const followRouting: FollowTarget = Object.freeze({
    handled: (sessionID: string): boolean => routingGeneration.has(sessionID),
    async activate(sessionID: string, run: FollowRun): Promise<FollowOutcome> {
      if (disposed) return "DISCARDED";
      routingGeneration.set(sessionID, 0);
      if (!run.holds()) return "DISCARDED";
      if (deps.routingAvailable?.() !== false) applyRoutingOn(sessionID);
      return "SETTLED";
    },
    abandon: (): void => {},
    retire(sessionID: string): void {
      if (disposed || !routingSessions.isOn(sessionID)) return;
      routingSessions.turnOff(sessionID);
      routingRecords.set(sessionID, "OFF_BY_OWNER_ELSEWHERE");
      notify(sessionID, { kind: "ROUTING", code: "OFF_BY_OWNER_ELSEWHERE" });
    },
  });

  const executeS4Command = async (request: S4RpcRequest): Promise<S4RpcResponse> => {
    const { command, sessionID } = request;
    const routingCommand = (S4_ROUTING_COMMAND_NAMES as ReadonlyArray<string>).includes(command);
    if (routingCommand) {
      try {
        if (disposed) return unavailable("DISPOSED");
        if (request.directory !== directory) return rejected("LOCATION_MISMATCH");
        const routingMutation = command !== "justice-s4-routing-status";
        const arrival = routingMutation ? ++sequence : 0;
        let session: unknown;
        const failure = await validateSession(sessionID, (value) => (session = value));
        if (disposed) return unavailable("DISPOSED");
        if (failure !== undefined) {
          // Not accepted, but still a withdrawal unless a later operation already won over it.
          if (command === "justice-s4-routing-off" && arrival >= (routingGeneration.get(sessionID) ?? 0))
            followed((owner) => owner.off(sessionID, "routing", session));
          return failure;
        }
        if (command !== "justice-s4-routing-off" && deps.routingAvailable?.() === false) {
          return response(
            "UNAVAILABLE",
            "Justice S4 Subagent Routing UNAVAILABLE reason=HOOK_UNAVAILABLE state=OFF (no routing opt-in was applied).",
          );
        }
        if (routingMutation) {
          // Only a validated ON/OFF is promoted, so a rejected later request supersedes nothing.
          if (arrival < (routingGeneration.get(sessionID) ?? 0)) return rejected("SUPERSEDED");
          routingGeneration.set(sessionID, arrival);
        }
        if (command === "justice-s4-routing-status") followed((owner) => owner.reflect(sessionID));
        if (command === "justice-s4-routing-on") {
          const handle = followed((owner) => owner.on(sessionID, "routing", session));
          if (applyRoutingOn(sessionID)) followed(() => handle?.established());
        }
        if (command === "justice-s4-routing-off") routingSessions.turnOff(sessionID);
        const state = routingSessions.isOn(sessionID) ? "ON" : "OFF";
        if (command === "justice-s4-routing-off") {
          followed((owner) => owner.off(sessionID, "routing", session));
          routingRecords.set(sessionID, "OFF_EXPLICIT");
          notify(sessionID, { kind: "ROUTING", code: "OFF_EXPLICIT" });
        }
        if (command === "justice-s4-routing-on" && state !== "ON") {
          return response(
            "UNAVAILABLE",
            "Justice S4 Subagent Routing UNAVAILABLE reason=SESSION_CAPACITY state=OFF (no routing opt-in was applied).",
          );
        }
        const text = [
          "Justice S4 Subagent Routing STATUS",
          `state=${state}`,
          "Independent session opt-in; S4 Advisory activation is unchanged.",
          "For a named S4 Request, prefix the Native subagent description with [justice:<Request ID>] followed by one space.",
        ].join("\n");
        return response(
          "OK",
          routingMutation ? text : withRecord(text, "ROUTING", sessionID, state === "ON"),
        );
      } catch {
        return unavailable("CONTEXT_UNAVAILABLE");
      }
    }
    const mutation = command !== "justice-s4-status";
    let order = 0;
    const token: object = {};
    try {
      if (disposed) return unavailable("DISPOSED");
      if (request.directory !== directory) return rejected("LOCATION_MISMATCH");
      if (mutation) order = ++sequence;
      let session: unknown;
      const failure = await validateSession(sessionID, (value) => (session = value));
      if (disposed) return unavailable("DISPOSED");
      if (failure !== undefined) {
        if (command === "justice-s4-off" && order >= (activeGeneration.get(sessionID) ?? 0))
          followed((owner) => owner.off(sessionID, "s4", session));
        return failure;
      }
      // STATUS takes no number and no promotion: it reports the committed state after validation.
      if (!mutation) {
        followed((owner) => owner.reflect(sessionID));
        return await statusResponse(sessionID);
      }
      if (order < (activeGeneration.get(sessionID) ?? 0)) return rejected("SUPERSEDED");
      // Promotion: the previous entry is turned off for OFF and (Re-)ON alike.
      activeGeneration.set(sessionID, order);
      activations.set(sessionID, token);
      service.off(sessionID);
      activationRecords.set(sessionID, command === "justice-s4-off" ? "OFF_EXPLICIT" : "ON_REQUESTED");
      if (command === "justice-s4-off") {
        followed((owner) => owner.off(sessionID, "s4", session));
        notify(sessionID, { kind: "S4", code: "OFF_EXPLICIT" });
        const snapshot = service.statusSnapshot(sessionID, directory);
        if (snapshot.state !== "OFF") return unavailable("SNAPSHOT_INVALID", "UNKNOWN");
        return response("OK", `${PREFIX}: OFF applied for this session.\n${renderS4Status(snapshot, version).text}`);
      }
      working.set(sessionID, token);
      const handle = followed((owner) => owner.on(sessionID, "s4", session));
      try {
        const answer = await activate(sessionID, token, undefined, () => followed(() => handle?.established()));
        return answer ?? stale();
      } finally {
        if (working.get(sessionID) === token) working.delete(sessionID);
      }
    } catch {
      if (mutation && current(sessionID, token)) {
        try {
          service.off(sessionID);
          if (command === "justice-s4-on") {
            activationRecords.set(sessionID, "ON_FAILED");
            notifyFailure(sessionID, "CONTEXT_UNAVAILABLE");
          }
          return unavailable("CONTEXT_UNAVAILABLE", "OFF");
        } catch {
          /* fall through: state cannot be confirmed */
        }
      }
      return unavailable("CONTEXT_UNAVAILABLE", mutation ? "UNKNOWN" : undefined);
    }
  };

  /** Adds the Routing ON notice. Anything but a confirmed ON, or an over-limit total, leaves the guidance as is. */
  const withRoutingNotice = (guidance: string, sessionID: string): string => {
    try {
      if (deps.routingAvailable?.() === false || !routingSessions.isOn(sessionID)) return guidance;
      const full = `${guidance}\n\n${ROUTING_ON_NOTICE}`;
      return full.length > S4_MAX_GUIDANCE_CHARS ? guidance : full;
    } catch {
      return guidance;
    }
  };

  const supplyContextGuidance = async (sessionID: string, supply: (guidance: string) => void): Promise<void> => {
    try {
      if (disposed || service.status(sessionID, directory).state !== "ON") return;
      const generation = activeGeneration.get(sessionID);
      const session = await deps.getSession(sessionID);
      if (disposed || generation !== activeGeneration.get(sessionID) || checkSession(session, sessionID) !== undefined) return;
      // Final check passed: read and publish with no await in between.
      const guidance = service.guidanceText(sessionID, directory);
      if (guidance !== undefined) supply(withRoutingNotice(guidance, sessionID));
    } catch {
      // Fail-open: validation, read or publish failures never reach the Host.
    }
  };

  const openRoutingLease: S4CommandController["openRoutingLease"] = async (sessionID) => {
    const optIn = routingSessions.generation(sessionID);
    if (disposed || optIn === undefined) return "OPT_IN_OFF";
    const activation = service.generation(sessionID);
    if (activation === undefined || (await validateSession(sessionID)) !== undefined) return "SNAPSHOT_UNAVAILABLE";
    const unchanged = (): boolean =>
      !disposed && routingSessions.generation(sessionID) === optIn && service.generation(sessionID) === activation;
    if (!unchanged() || service.routingProjection(sessionID, directory).state !== "ACTIVE") return "SNAPSHOT_UNAVAILABLE";
    return Object.freeze({
      commit: async <T>(
        read: () => Promise<T>,
        apply: (projection: Extract<S4SubagentRoutingProjection, { state: "ACTIVE" }>, value: T) => void,
      ): Promise<boolean> => {
        const session = await deps.getSession(sessionID);
        const value = await read();
        if (!unchanged() || checkSession(session, sessionID) !== undefined) return false;
        const projection = service.routingProjection(sessionID, directory);
        if (projection.state !== "ACTIVE") return false;
        apply(projection, value);
        return true;
      },
    });
  };

  return Object.freeze({
    routingSessions,
    follow: Object.freeze({ s4: followS4, routing: followRouting }),
    sessionState,
    openRoutingLease,
    handle: async (input: unknown): Promise<S4RpcResponse> => {
      const request = parseS4RpcRequest(input);
      return request === null ? rejected("INVALID_REQUEST") : executeS4Command(request);
    },
    executeS4Command,
    supplyContextGuidance,
    contextGuidance: async (sessionID: string): Promise<string | undefined> => {
      let guidance: string | undefined;
      await supplyContextGuidance(sessionID, (text: string): void => { guidance = text; });
      return guidance;
    },
    dispose: (): void => {
      disposed = true;
      activeGeneration.clear();
      routingGeneration.clear();
      activations.clear();
      working.clear();
      automatic.clear();
      activationRecords.clear();
      routingRecords.clear();
      routingSessions.dispose();
      service.dispose();
    },
  });
}
