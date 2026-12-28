// src/runtime/workflow-launch.ts
//
// Pure vocabulary for the `/justice-run` Workflow Launcher (G1): target validation,
// prompt-error classification and fixed English result texts. No Host access, no
// `@opencode/*` import. Texts never contain absolute paths, raw error messages or
// credentials; the only error detail allowed is the Host `_tag` identifier.

export const WORKFLOW_LAUNCH_COMMAND = "justice-run";
/** Counted in Unicode code points. */
export const WORKFLOW_LAUNCH_TARGET_MAX = 10_000;
export const WORKFLOW_LAUNCH_TITLE = "Justice: Workflow launch";

export type LaunchTargetRejection = "EMPTY" | "CONTROL_CHAR" | "TOO_LONG";
export type LaunchTargetResult =
  | Readonly<{ ok: true; target: string }>
  | Readonly<{ ok: false; reason: LaunchTargetRejection }>;

/** Reject C0 controls except tab and line endings, plus DEL and C1 controls. */
function hasControlCharacter(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    const allowedWhitespaceControl = cp === 0x09 || cp === 0x0a || cp === 0x0d;
    if ((cp <= 0x1f && !allowedWhitespaceControl) || (cp >= 0x7f && cp <= 0x9f)) return true;
  }
  return false;
}

export function validateLaunchTarget(raw: unknown): LaunchTargetResult {
  if (typeof raw !== "string") return { ok: false, reason: "EMPTY" };
  if (raw.trim().length === 0) return { ok: false, reason: "EMPTY" };
  if (hasControlCharacter(raw)) return { ok: false, reason: "CONTROL_CHAR" };
  if ([...raw].length > WORKFLOW_LAUNCH_TARGET_MAX) return { ok: false, reason: "TOO_LONG" };
  return { ok: true, target: raw };
}

export type PromptErrorClass = Readonly<{ kind: "FAILED"; tag: string }> | Readonly<{ kind: "UNKNOWN" }>;

/** Typed errors `session.prompt` can return before the Host accepts the request. */
const PRE_ACCEPTANCE_TAGS: ReadonlySet<string> = new Set([
  "InvalidRequestError",
  "SessionNotFoundError",
  "SkillLoadError",
  "ConflictError",
  "LocationNotFoundError",
  "UnauthorizedError",
]);

export function classifyPromptError(error: unknown): PromptErrorClass {
  if (typeof error === "object" && error !== null) {
    const tag = (error as { readonly _tag?: unknown })._tag;
    if (typeof tag === "string" && PRE_ACCEPTANCE_TAGS.has(tag)) return { kind: "FAILED", tag };
  }
  return { kind: "UNKNOWN" };
}

export type StepOutcome = "ESTABLISHED" | "NOT_ESTABLISHED" | "UNKNOWN";

export function stepOutcomeOf(response: Readonly<{ outcome: string }> | null): StepOutcome {
  if (response === null) return "UNKNOWN";
  return response.outcome === "OK" ? "ESTABLISHED" : "NOT_ESTABLISHED";
}

export type SendOutcome =
  | Readonly<{ kind: "SENT" }>
  | Readonly<{ kind: "NOT_SENT_STATE_CHANGED" }>
  | Readonly<{ kind: "FAILED"; tag: string }>
  | Readonly<{ kind: "UNKNOWN" }>;

export type LaunchReport = Readonly<{
  sessionID: string;
  daily: StepOutcome;
  s4: StepOutcome;
  send: SendOutcome;
}>;

function stepText(outcome: StepOutcome): string {
  switch (outcome) {
    case "ESTABLISHED":
      return "established";
    case "NOT_ESTABLISHED":
      return "not established (continued)";
    case "UNKNOWN":
      return "unknown, not confirmed (continued)";
  }
}

function sendText(send: SendOutcome): string {
  switch (send.kind) {
    case "SENT":
      return "sent once to this session";
    case "NOT_SENT_STATE_CHANGED":
      return "not sent (the TUI saw the screen or the worktree location change before sending)";
    case "FAILED":
      return `send failed (${send.tag}); not retried and no other route was tried`;
    case "UNKNOWN":
      return "result unknown (the request may or may not have been processed); not resent";
  }
}

export function renderLaunchReport(report: LaunchReport): string {
  return [
    "Justice workflow launch (advisory only; not an approval or a completion verdict)",
    `Session: ${report.sessionID}`,
    `Daily Advisory ON: ${stepText(report.daily)}`,
    `S4 Advisory ON: ${stepText(report.s4)}`,
    `Target prompt: ${sendText(report.send)}`,
  ].join("\n");
}

export function renderTargetRejection(reason: LaunchTargetRejection): string {
  return `Justice: /justice-run accepts non-whitespace text up to ${WORKFLOW_LAUNCH_TARGET_MAX} Unicode code points, including line breaks and tabs, without other control characters. Nothing was created or sent. (reason: ${reason})`;
}
