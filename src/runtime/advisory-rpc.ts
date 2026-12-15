// src/runtime/advisory-rpc.ts
//
// Native RPC contract between the Justice TUI Plugin (human interface only) and the Justice
// Server Plugin (single source of truth for Daily Advisory state). Structural, dependency-free:
// no `@opencode/*` import and no runtime import of the host, so the same plain object can be
// bundled into both entry points. A request is NOT Human Owner authority and never touches
// Strict Assurance. Responses carry only display text built by the Server (fixed vocabulary,
// counts and reason codes): no raw evidence, stderr, absolute paths or secrets.

export const ADVISORY_RPC_ID = "justice-daily-advisory";
export const ADVISORY_RPC_METHOD = "execute";

/** Names carry no leading slash. */
export const ADVISORY_COMMAND_NAMES = [
  "justice-on",
  "justice-off",
  "justice-status",
  "justice-report",
  "justice-review",
  "justice-review-project",
  "justice-review-raw",
] as const;
export type AdvisoryCommandName = (typeof ADVISORY_COMMAND_NAMES)[number];

export type AdvisoryRpcRequest = Readonly<{
  command: AdvisoryCommandName;
  sessionID: string;
  directory: string;
}>;

export type AdvisoryRpcOutcome = "OK" | "REJECTED" | "UNAVAILABLE";
export type AdvisoryRpcResponse = Readonly<{ outcome: AdvisoryRpcOutcome; text: string }>;

const MAX_SESSION_ID = 128;
const MAX_DIRECTORY = 4096;
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]+$/u;

/** Portable JSON-Schema RPC definition (same shape as `Rpc.define` returns). */
export const ADVISORY_RPC_DEFINITION = Object.freeze({
  id: ADVISORY_RPC_ID,
  methods: Object.freeze({
    [ADVISORY_RPC_METHOD]: Object.freeze({
      input: Object.freeze({
        type: "object",
        properties: {
          command: { type: "string", enum: [...ADVISORY_COMMAND_NAMES] },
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
          text: { type: "string" },
        },
        required: ["outcome", "text"],
        additionalProperties: false,
      }),
    }),
  }),
  events: Object.freeze({}),
});

export const ADVISORY_REJECTED_TEXT =
  "Justice Daily Advisory: request rejected (session or location mismatch; advisory only, no change applied)";
export const ADVISORY_RPC_UNAVAILABLE_TEXT =
  "Justice Daily Advisory: UNAVAILABLE (Justice server plugin not reachable; advisory only, not Strict Assurance)";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isAdvisoryCommandName(value: unknown): value is AdvisoryCommandName {
  return (ADVISORY_COMMAND_NAMES as ReadonlyArray<unknown>).includes(value);
}

/** Strict input validation: exact keys, fixed command set, bounded strings. Returns null on any violation. */
export function parseAdvisoryRpcRequest(value: unknown): AdvisoryRpcRequest | null {
  if (!isRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 3 || !["command", "sessionID", "directory"].every((k) => keys.includes(k)))
    return null;
  const { command, sessionID, directory } = value;
  if (!isAdvisoryCommandName(command)) return null;
  if (
    typeof sessionID !== "string" ||
    sessionID.length === 0 ||
    sessionID.length > MAX_SESSION_ID ||
    !SESSION_ID_PATTERN.test(sessionID)
  )
    return null;
  if (
    typeof directory !== "string" ||
    directory.length === 0 ||
    directory.length > MAX_DIRECTORY ||
    directory.includes("\0")
  )
    return null;
  return Object.freeze({ command, sessionID, directory });
}

/** Client-side validation of the Server's response; anything else is treated as UNAVAILABLE. */
export function parseAdvisoryRpcResponse(value: unknown): AdvisoryRpcResponse | null {
  if (!isRecord(value)) return null;
  const { outcome, text } = value;
  if (outcome !== "OK" && outcome !== "REJECTED" && outcome !== "UNAVAILABLE") return null;
  if (typeof text !== "string") return null;
  return Object.freeze({ outcome, text });
}
