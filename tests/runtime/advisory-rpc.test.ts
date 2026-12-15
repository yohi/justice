import { describe, expect, it } from "vitest";
import {
  ADVISORY_COMMAND_NAMES,
  parseAdvisoryRpcRequest,
  parseAdvisoryRpcResponse,
} from "../../src/runtime/advisory-rpc";

describe("parseAdvisoryRpcRequest", () => {
  it("lists exactly the seven supported commands and accepts the new review commands", () => {
    expect([...ADVISORY_COMMAND_NAMES]).toEqual([
      "justice-on",
      "justice-off",
      "justice-status",
      "justice-report",
      "justice-review",
      "justice-review-project",
      "justice-review-raw",
    ]);
    for (const command of ["justice-review-project", "justice-review-raw"]) {
      expect(parseAdvisoryRpcRequest({ command, sessionID: "s", directory: "/repo" })).not.toBeNull();
    }
    expect(parseAdvisoryRpcRequest({ command: "justice-review-other", sessionID: "s", directory: "/repo" })).toBeNull();
  });

  it("accepts each supported command with a bounded session and directory", () => {
    for (const command of ADVISORY_COMMAND_NAMES) {
      const parsed = parseAdvisoryRpcRequest({
        command,
        sessionID: "session_1-2",
        directory: "/workspace/justice",
      });

      expect(parsed).toEqual({
        command,
        sessionID: "session_1-2",
        directory: "/workspace/justice",
      });
      expect(Object.isFrozen(parsed)).toBe(true);
    }
  });

  it.each([
    null,
    [],
    "not an object",
    {},
    { command: "justice-on", sessionID: "s", directory: "/repo", extra: true },
    { command: "unknown", sessionID: "s", directory: "/repo" },
    { command: "justice-on", sessionID: "", directory: "/repo" },
    { command: "justice-on", sessionID: "bad session", directory: "/repo" },
    { command: "justice-on", sessionID: "s".repeat(129), directory: "/repo" },
    { command: "justice-on", sessionID: "s", directory: "" },
    { command: "justice-on", sessionID: "s", directory: "/repo\0suffix" },
    { command: "justice-on", sessionID: "s", directory: "/".padEnd(4097, "x") },
    { command: "justice-on", sessionID: 1, directory: "/repo" },
    { command: "justice-on", sessionID: "s", directory: 1 },
  ])("rejects malformed request %#", (value) => {
    expect(parseAdvisoryRpcRequest(value)).toBeNull();
  });
});

describe("parseAdvisoryRpcResponse", () => {
  it.each(["OK", "REJECTED", "UNAVAILABLE"] as const)(
    "accepts the %s outcome and freezes the response",
    (outcome) => {
      const parsed = parseAdvisoryRpcResponse({ outcome, text: "safe output" });

      expect(parsed).toEqual({ outcome, text: "safe output" });
      expect(Object.isFrozen(parsed)).toBe(true);
    },
  );

  it.each([
    null,
    [],
    "not an object",
    { outcome: "UNKNOWN", text: "text" },
    { outcome: "OK", text: 1 },
    { outcome: "OK" },
  ])("rejects malformed response %#", (value) => {
    expect(parseAdvisoryRpcResponse(value)).toBeNull();
  });
});
