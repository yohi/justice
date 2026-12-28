import { describe, expect, it } from "vitest";
import {
  classifyPromptError,
  renderLaunchReport,
  renderTargetRejection,
  stepOutcomeOf,
  validateLaunchTarget,
  type SendOutcome,
} from "../../src/runtime/workflow-launch";

describe("validateLaunchTarget", () => {
  it("accepts formatted multiline prompts verbatim, including line breaks and tabs", () => {
    const s = "\n\t# Target\r\n- first\n\u2028second\u2029third\r\n ";
    expect(validateLaunchTarget(s)).toEqual({ ok: true, target: s });
  });
  it("rejects empty and whitespace-only targets without trimming accepted text", () => {
    const s = "  \t target \r\n ";
    expect(validateLaunchTarget(s)).toEqual({ ok: true, target: s });
    expect(validateLaunchTarget("  \t\r\n  ")).toEqual({ ok: false, reason: "EMPTY" });
    expect(validateLaunchTarget("")).toEqual({ ok: false, reason: "EMPTY" });
    expect(validateLaunchTarget(undefined)).toEqual({ ok: false, reason: "EMPTY" });
  });
  it.each(["a\u0000b", "a\u001bb", "a\u007fb", "a\u0085b", "a\u009fb"])(
    "rejects non-line-break control characters: %j",
    (s) => {
      expect(validateLaunchTarget(s)).toEqual({ ok: false, reason: "CONTROL_CHAR" });
    },
  );
  it("counts code points: 10000 accepted, 10001 rejected", () => {
    expect(validateLaunchTarget("😀".repeat(10_000)).ok).toBe(true);
    expect(validateLaunchTarget("😀".repeat(10_001))).toEqual({ ok: false, reason: "TOO_LONG" });
  });
});

describe("classifyPromptError", () => {
  it.each([
    "InvalidRequestError",
    "SessionNotFoundError",
    "SkillLoadError",
    "LocationNotFoundError",
    "ConflictError",
    "UnauthorizedError",
  ])("%s is a definite failure", (tag) => {
    expect(classifyPromptError({ _tag: tag, message: "raw host message" })).toEqual({
      kind: "FAILED",
      tag,
    });
  });
  it("treats transport, timeout, schema, unknown tags and non-objects as UNKNOWN", () => {
    const transport = Object.assign(new Error("Transport: The operation timed out."), {
      name: "ClientError",
      reason: "Transport",
    });
    for (const e of [
      transport,
      new DOMException("t", "TimeoutError"),
      { _tag: "SchemaError" },
      { _tag: "SessionBusyError" },
      "boom",
      null,
      undefined,
    ])
      expect(classifyPromptError(e)).toEqual({ kind: "UNKNOWN" });
  });
});

describe("stepOutcomeOf", () => {
  it("maps null to UNKNOWN, OK to ESTABLISHED and anything else to NOT_ESTABLISHED", () => {
    expect(stepOutcomeOf(null)).toBe("UNKNOWN");
    expect(stepOutcomeOf({ outcome: "OK" })).toBe("ESTABLISHED");
    expect(stepOutcomeOf({ outcome: "REJECTED" })).toBe("NOT_ESTABLISHED");
    expect(stepOutcomeOf({ outcome: "UNAVAILABLE" })).toBe("NOT_ESTABLISHED");
  });
});

describe("renderLaunchReport", () => {
  it("names the session, both ON steps and the send result", () => {
    const text = renderLaunchReport({
      sessionID: "ses_1",
      daily: "ESTABLISHED",
      s4: "UNKNOWN",
      send: { kind: "FAILED", tag: "InvalidRequestError" },
    });
    expect(text.split("\n")).toEqual([
      "Justice workflow launch (advisory only; not an approval or a completion verdict)",
      "Session: ses_1",
      "Daily Advisory ON: established",
      "S4 Advisory ON: unknown, not confirmed (continued)",
      "Target prompt: send failed (InvalidRequestError); not retried and no other route was tried",
    ]);
  });
  it("never contains a raw error message or a path", () => {
    expect(
      renderLaunchReport({ sessionID: "ses_1", daily: "NOT_ESTABLISHED", s4: "ESTABLISHED", send: { kind: "UNKNOWN" } }),
    ).not.toMatch(/\/|Transport/u);
  });
  it.each<[SendOutcome, string]>([
    [{ kind: "SENT" }, "Target prompt: sent once to this session"],
    [
      { kind: "NOT_SENT_STATE_CHANGED" },
      "Target prompt: not sent (the TUI saw the screen or the worktree location change before sending)",
    ],
    [
      { kind: "FAILED", tag: "SkillLoadError" },
      "Target prompt: send failed (SkillLoadError); not retried and no other route was tried",
    ],
    [
      { kind: "UNKNOWN" },
      "Target prompt: result unknown (the request may or may not have been processed); not resent",
    ],
  ])("renders the send line for %j", (send, line) => {
    const lines = renderLaunchReport({ sessionID: "ses_1", daily: "ESTABLISHED", s4: "NOT_ESTABLISHED", send }).split("\n");
    expect(lines[4]).toBe(line);
    expect(lines[3]).toBe("S4 Advisory ON: not established (continued)");
  });
});

describe("renderTargetRejection", () => {
  it("states the multiline input rule, that nothing happened, and the reason", () => {
    const t = renderTargetRejection("EMPTY");
    expect(t).toContain("Nothing was created or sent.");
    expect(t.endsWith("(reason: EMPTY)")).toBe(true);
    expect(t.startsWith("Justice: /justice-run accepts non-whitespace text up to 10000 Unicode code points, including line breaks and tabs, without other control characters.")).toBe(true);
  });
});
