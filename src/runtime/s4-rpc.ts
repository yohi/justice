// src/runtime/s4-rpc.ts
//
// Native RPC contract and single command operation for Justice S4 (advisory model guidance).
// The Server plugin is the only state holder; the TUI plugin only renders the returned text.
// No `@opencode/*` import, so the contract can be bundled into both entry points.
// S4 state is not authentication or authorization, and nothing here dispatches or overrides a model.
// Responses carry fixed vocabulary, counts and validated identifiers only: no raw exceptions,
// absolute paths, credentials, billing references or prompts.

import type { S4MultiInput } from "../core/s4-guidance";
import { s4IdSchema } from "../core/s4-registry";
import type { S4AdvisoryService, S4StatusEntry, S4StatusSnapshot } from "./s4-advisory";

export const S4_RPC_ID = "justice-s4-advisory";
export const S4_RPC_METHOD = "execute";

/** Names carry no leading slash. Not part of the Daily Advisory command set. */
export const S4_COMMAND_NAMES = ["justice-s4-on", "justice-s4-off", "justice-s4-status"] as const;
export type S4CommandName = (typeof S4_COMMAND_NAMES)[number];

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
          command: { type: "string", enum: [...S4_COMMAND_NAMES] },
          sessionID: { type: "string", minLength: 1, maxLength: MAX_SESSION_ID, pattern: "^[A-Za-z0-9_-]+$" },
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
  return (S4_COMMAND_NAMES as ReadonlyArray<unknown>).includes(value);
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
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 16) return false;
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

/** Renders a STATUS snapshot; `ok` is false when the snapshot is inconsistent, UNAVAILABLE, or over budget. */
export function renderS4Status(snapshot: S4StatusSnapshot, version: string): Readonly<{ ok: boolean; text: string }> {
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

/** `state` is OFF only when this request confirmed OFF; UNKNOWN when it cannot be confirmed; omitted when unchanged. */
const unavailable = (reason: S4UnavailableReason, state?: "OFF" | "UNKNOWN"): S4RpcResponse =>
  response("UNAVAILABLE", state === undefined
    ? `${PREFIX}: UNAVAILABLE reason=${reason} (no change applied by this request; advisory only, not authorization)`
    : `${PREFIX}: UNAVAILABLE reason=${reason} state=${state} (advisory only, not authorization)`);

/** Fixed answer for a registered RPC that cannot serve S4 (invalid configuration, unsupported workspace). */
export function createS4FixedResponder(
  reason: "CONFIG_INVALID" | "CONTEXT_UNAVAILABLE" | "WORKSPACE_UNSUPPORTED",
): (input: unknown) => Promise<S4RpcResponse> {
  return async (input: unknown): Promise<S4RpcResponse> => {
    if (parseS4RpcRequest(input) === null) return rejected("INVALID_REQUEST");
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
  /** Reads Native agents/models and builds the activation input; undefined when the snapshot is not for this location. */
  loadInput(): Promise<S4MultiInput | undefined>;
  /** True only for a known "session does not exist" failure; other read failures are NATIVE_READ_FAILED. */
  isSessionNotFound?(error: unknown): boolean;
}>;

export type S4CommandController = Readonly<{
  /** Validates an untrusted RPC input, then runs the single command operation. */
  handle(input: unknown): Promise<S4RpcResponse>;
  executeS4Command(request: S4RpcRequest): Promise<S4RpcResponse>;
  /**
   * Hands guidance for the LLM context to `supply` in the same synchronous section as the final
   * dispose/generation re-check (no await in between), so a superseded generation can never be
   * published. `supply` is not called when validation fails; errors from it are contained.
   */
  supplyContextGuidance(sessionID: string, supply: (guidance: string) => void): Promise<void>;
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
  // Arrival numbers come from one controller-global monotonic counter, so a request rejected for
  // an unknown sessionID never allocates per-ID map memory. Rejected numbers leave gaps, which
  // are not state changes; only a validated ON/OFF is promoted into activeGeneration.
  const activeGeneration = new Map<string, number>();
  let disposed = false;
  let sequence = 0;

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
  const validateSession = async (sessionID: string): Promise<S4RpcResponse | undefined> => {
    let session: unknown;
    try {
      session = await deps.getSession(sessionID);
    } catch (error) {
      return notFound(error) ? rejected("SESSION_MISMATCH") : unavailable("NATIVE_READ_FAILED");
    }
    const reason = checkSession(session, sessionID);
    return reason === undefined ? undefined : rejected(reason);
  };

  const current = (sessionID: string, order: number): boolean => !disposed && activeGeneration.get(sessionID) === order;
  const stale = (): S4RpcResponse => (disposed ? unavailable("DISPOSED") : rejected("SUPERSEDED"));
  /** Only for the current generation: confirm OFF (never restore an older ON). */
  const failOff = (sessionID: string, reason: S4UnavailableReason): S4RpcResponse => {
    service.off(sessionID);
    return unavailable(reason, "OFF");
  };

  const statusResponse = (sessionID: string): S4RpcResponse => {
    const snapshot = service.statusSnapshot(sessionID, directory);
    const rendered = renderS4Status(snapshot, version);
    return response(rendered.ok && snapshot.state !== "UNAVAILABLE" ? "OK" : "UNAVAILABLE", rendered.text);
  };

  const activate = async (sessionID: string, order: number): Promise<S4RpcResponse> => {
    let input: S4MultiInput | undefined;
    try {
      input = await deps.loadInput();
    } catch {
      return current(sessionID, order) ? failOff(sessionID, "NATIVE_READ_FAILED") : stale();
    }
    if (!current(sessionID, order)) return stale();
    if (input === undefined) return failOff(sessionID, "ACTIVATION_FAILED");
    // Final identity recheck after the awaited Native reads.
    const recheck = await validateSession(sessionID);
    if (!current(sessionID, order)) return stale();
    if (recheck !== undefined) return failOff(sessionID, recheck.outcome === "UNAVAILABLE" ? "NATIVE_READ_FAILED" : "ACTIVATION_FAILED");
    // Synchronous commit: no await between the generation check, activation and snapshot.
    if (service.onMulti(sessionID, directory, input) !== true) return failOff(sessionID, "ACTIVATION_FAILED");
    const snapshot = service.statusSnapshot(sessionID, directory);
    if (snapshot.state !== "ON") return failOff(sessionID, "SNAPSHOT_INVALID");
    const rendered = renderS4Status(snapshot, version);
    if (!rendered.ok) return failOff(sessionID, "SNAPSHOT_INVALID");
    return response("OK", `${PREFIX}: ON applied for this session.\n${rendered.text}`);
  };

  const executeS4Command = async (request: S4RpcRequest): Promise<S4RpcResponse> => {
    const { command, sessionID } = request;
    const mutation = command !== "justice-s4-status";
    let order = 0;
    try {
      if (disposed) return unavailable("DISPOSED");
      if (request.directory !== directory) return rejected("LOCATION_MISMATCH");
      if (mutation) order = ++sequence;
      const failure = await validateSession(sessionID);
      if (disposed) return unavailable("DISPOSED");
      if (failure !== undefined) return failure;
      // STATUS takes no number and no promotion: it reports the committed state after validation.
      if (!mutation) return statusResponse(sessionID);
      if (order < (activeGeneration.get(sessionID) ?? 0)) return rejected("SUPERSEDED");
      // Promotion: the previous entry is turned off for OFF and (Re-)ON alike.
      activeGeneration.set(sessionID, order);
      service.off(sessionID);
      if (command === "justice-s4-off") {
        const snapshot = service.statusSnapshot(sessionID, directory);
        if (snapshot.state !== "OFF") return unavailable("SNAPSHOT_INVALID", "UNKNOWN");
        return response("OK", `${PREFIX}: OFF applied for this session.\n${renderS4Status(snapshot, version).text}`);
      }
      return await activate(sessionID, order);
    } catch {
      if (mutation && current(sessionID, order)) {
        try {
          service.off(sessionID);
          return unavailable("CONTEXT_UNAVAILABLE", "OFF");
        } catch {
          /* fall through: state cannot be confirmed */
        }
      }
      return unavailable("CONTEXT_UNAVAILABLE", mutation ? "UNKNOWN" : undefined);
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
      if (guidance !== undefined) supply(guidance);
    } catch {
      // Fail-open: validation, read or publish failures never reach the Host.
    }
  };

  return Object.freeze({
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
      service.dispose();
    },
  });
}
