// Fixed-vocabulary text for the parent agent: the current Daily / S4 Advisory / S4 Routing state of one
// session at one location. Observation only: no IDs, paths, models, times or counters, so an unchanged
// state always yields the same text.

export const SESSION_STATE_MARKER = "[justice-session-state rev=1]";

/** `reason` is a STATUS reason or record code; READY and ON carry none. */
export type FeatureState =
  | Readonly<{ state: "READY" | "ON"; reason?: undefined }>
  | Readonly<{ state: "OFF" | "UNAVAILABLE" | "UNKNOWN"; reason: string }>;

export type SessionStateView = Readonly<{ daily: FeatureState; s4: FeatureState; routing: FeatureState }>;

const REASON_PATTERN = /^[A-Z][A-Z0-9_]{0,63}$/u;
const INVALID: FeatureState = Object.freeze({ state: "UNKNOWN", reason: "STATE_INVALID" });

/** Turning the feature on again is not useful (or not wanted) for these, so no command is offered. */
const NOT_OFFERED: ReadonlySet<string> = new Set([
  "OFF_EXPLICIT_IN_THIS_INSTANCE",
  "OFF_BY_OWNER_ELSEWHERE",
  // The record is gone, so an explicit owner OFF cannot be ruled out.
  "OFF_HISTORY_UNAVAILABLE",
  "HISTORY_UNAVAILABLE",
  "ON_PENDING",
  "NOT_REGISTERED",
  "HOOK_UNAVAILABLE",
  "DISPOSED",
  "CONFIG_INVALID",
  "CONTEXT_UNAVAILABLE",
]);

/** Anything outside the fixed shape becomes UNKNOWN: it is never shown as ON and never echoed. */
function normalize(value: unknown, on: "READY" | "ON"): FeatureState {
  if (typeof value !== "object" || value === null) return INVALID;
  const { state, reason } = value as { readonly state?: unknown; readonly reason?: unknown };
  if (state === on) return reason === undefined ? { state: on } : INVALID;
  if (state !== "OFF" && state !== "UNAVAILABLE" && state !== "UNKNOWN") return INVALID;
  return typeof reason === "string" && REASON_PATTERN.test(reason) ? { state, reason } : INVALID;
}

const show = (value: FeatureState): string =>
  value.reason === undefined ? value.state : `${value.state} (${value.reason})`;

const offered = (value: FeatureState): boolean =>
  value.reason !== undefined && value.state !== "UNKNOWN" && !NOT_OFFERED.has(value.reason);

const HEADER = [
  SESSION_STATE_MARKER,
  "Justice state for this session at its current location, read when this request was built (read-only; not authorization):",
] as const;
const PRECEDENCE = "This replaces any Justice state seen in earlier context. Owner instructions come first.";

export function formatSessionState(view: SessionStateView): string {
  const daily = normalize(view.daily, "READY");
  const s4 = normalize(view.s4, "ON");
  const routing = normalize(view.routing, "ON");
  const routingNote =
    s4.state === "ON" ? "opt-in only; not proof that Routing applies to a call" : "opt-in only; no effect while S4 Advisory is not ON";
  const commands = [
    ...(offered(daily) ? ["/justice-on"] : []),
    ...(offered(s4) ? ["/justice-s4-on"] : []),
    ...(offered(routing) ? ["/justice-s4-routing-on"] : []),
  ];
  const allOn = daily.state === "READY" && s4.state === "ON" && routing.state === "ON";
  return [
    ...HEADER,
    `- Daily Advisory: ${show(daily)}`,
    `- S4 Advisory: ${show(s4)}`,
    `- S4 Subagent Routing: ${routing.state === "ON" ? `ON (${routingNote})` : show(routing)}`,
    PRECEDENCE,
    ...(allOn ? [] : ["Activation does not follow a session to another location."]),
    ...(commands.length === 0
      ? []
      : [
          `If a feature that is not ON matters to the current task, tell the owner once and name its command: ${commands.join(", ")}. Only the owner runs them.`,
        ]),
    ...(allOn
      ? []
      : [
          "Do not suggest a feature the owner turned off or declined. Continue normal work; a feature that is not ON is not a reason to stop.",
        ]),
  ].join("\n");
}

/** The root session is known, but it is no longer at the location whose state could be read here. */
export function formatUnknownSessionState(): string {
  return [
    ...HEADER,
    "- Daily Advisory, S4 Advisory, S4 Subagent Routing: UNKNOWN (LOCATION_MISMATCH)",
    PRECEDENCE,
    "Do not assume that any of them is active. Continue normal work; this is not a reason to stop.",
  ].join("\n");
}

export function hasSessionStateMarker(system: ReadonlyArray<unknown>): boolean {
  return system.some((part) => {
    if (typeof part !== "object" || part === null) return false;
    const { type, text } = part as { readonly type?: unknown; readonly text?: unknown };
    return type === "text" && typeof text === "string" && text.split("\n", 1)[0] === SESSION_STATE_MARKER;
  });
}
