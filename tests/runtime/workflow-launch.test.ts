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
  it("accepts one line verbatim, including URL query, quotes, Japanese, $HOME and backticks", () => {
    const s = 'https://github.com/o/r/issues/42?x=1&y=2#frag "引用" 日本語 $HOME `tick`';
    expect(validateLaunchTarget(s)).toEqual({ ok: true, target: s });
  });
  it("trims surrounding spaces and treats a space-only target as EMPTY", () => {
    expect(validateLaunchTarget("  a b  ")).toEqual({ ok: true, target: "a b" });
    expect(validateLaunchTarget("   ")).toEqual({ ok: false, reason: "EMPTY" });
    expect(validateLaunchTarget("")).toEqual({ ok: false, reason: "EMPTY" });
    expect(validateLaunchTarget(undefined)).toEqual({ ok: false, reason: "EMPTY" });
  });
  it("trims only U+0020 at the edges", () => {
    expect(validateLaunchTarget(" \u00a0target\u00a0 ")).toEqual({ ok: true, target: "\u00a0target\u00a0" });
  });
  it.each(["a\nb", "a\rb", "a\r\nb", "a\n", "\na", "a\u0085b", "a\u2028b", "a\u2029b"])(
    "rejects every line-break form as MULTILINE: %j",
    (s) => {
      expect(validateLaunchTarget(s)).toEqual({ ok: false, reason: "MULTILINE" });
    },
  );
  it.each(["a\tb", "a\u0000b", "a\u001bb", "a\u007fb", "a\u009fb"])("rejects control characters: %j", (s) => {
    expect(validateLaunchTarget(s)).toEqual({ ok: false, reason: "CONTROL_CHAR" });
  });
  it("counts code points: 2000 accepted, 2001 rejected", () => {
    expect(validateLaunchTarget("😀".repeat(2000)).ok).toBe(true);
    expect(validateLaunchTarget("a".repeat(2001))).toEqual({ ok: false, reason: "TOO_LONG" });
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
    expect(classifyPromptError({ _tag: tag, message: "Skill not found: brainstorming" })).toEqual({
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
      "brainstorming: send failed (InvalidRequestError); not retried and no other route was tried",
    ]);
  });
  it("never contains a raw error message or a path", () => {
    expect(
      renderLaunchReport({ sessionID: "ses_1", daily: "NOT_ESTABLISHED", s4: "ESTABLISHED", send: { kind: "UNKNOWN" } }),
    ).not.toMatch(/\/|Transport/u);
  });
  it.each<[SendOutcome, string]>([
    [{ kind: "SENT" }, "brainstorming: sent once to this session"],
    [
      { kind: "NOT_SENT_STATE_CHANGED" },
      "brainstorming: not sent (the TUI saw the screen or the worktree location change before sending)",
    ],
    [
      { kind: "FAILED", tag: "SkillLoadError" },
      "brainstorming: send failed (SkillLoadError); not retried and no other route was tried",
    ],
    [
      { kind: "UNKNOWN" },
      "brainstorming: result unknown (the request may or may not have been processed); not resent",
    ],
  ])("renders the send line for %j", (send, line) => {
    const lines = renderLaunchReport({ sessionID: "ses_1", daily: "ESTABLISHED", s4: "NOT_ESTABLISHED", send }).split("\n");
    expect(lines[4]).toBe(line);
    expect(lines[3]).toBe("S4 Advisory ON: not established (continued)");
  });
});

describe("renderTargetRejection", () => {
  it("states the rule, that nothing happened, and the reason", () => {
    const t = renderTargetRejection("MULTILINE");
    expect(t).toContain("Nothing was created or sent.");
    expect(t.endsWith("(reason: MULTILINE)")).toBe(true);
    expect(t.startsWith("Justice: /justice-run accepts one non-empty line of at most 2000 characters without control characters.")).toBe(true);
  });
});
