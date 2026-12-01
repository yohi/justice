import { describe, expect, it } from "vitest";
import { correlateExecution, type ExecutionEvidence } from "../../src/core/s4-execution-identity";

const rec = { provider: "fixture", model: "rec" };
const cfg = { provider: "fixture", model: "cfg" };
const obs = { provider: "fixture", model: "rec" };
const base: ExecutionEvidence = {
  requested: undefined, configured: cfg, recommended: { ...rec, variant: "high" }, selected: undefined,
  toolCall: { sessionId: "parent", callId: "call-1", childSessionId: "child", source: "OBSERVED" },
  child: { sessionId: "child", parentId: "parent", source: "OBSERVED" },
  messages: [{ sessionId: "child", messageId: "m1", model: obs, variant: "high", source: "OBSERVED" }],
  result: { state: "SUCCESS", source: "OBSERVED" },
};

describe("S4 execution identity (R06)", () => {
  it("correlates only through the tool-call child session and parent link", () => {
    const id = correlateExecution(base);
    expect(id.correlation).toBe("DIRECT");
    expect(id).toMatchObject({
      parentSession: "parent", childSession: "child", toolCall: "call-1", observed: { ...obs, variant: "high" },
      result: "SUCCESS", observedMatchesRecommended: true, observedMatchesConfigured: false,
    });
  });
  it("keeps requested, configured, recommended, selected and observed models distinct", () => {
    const id = correlateExecution({ ...base, requested: { provider: "fixture", model: "req" }, selected: { provider: "fixture", model: "sel" } });
    expect(id.requested?.model).toBe("req");
    expect(id.configured?.model).toBe("cfg");
    expect(id.recommended?.model).toBe("rec");
    expect(id.selected?.model).toBe("sel");
    expect(id.observed?.model).toBe("rec");
  });
  it("does not correlate by model-name equality or temporal proximity when no tool-call link exists", () => {
    const id = correlateExecution({ ...base, toolCall: undefined, child: undefined });
    expect(id.correlation).toBe("UNCORRELATED");
    expect(id.observed).toBeUndefined();
    expect(id.observedMatchesRecommended).toBeUndefined();
    expect(id.result).toBe("UNKNOWN");
  });
  it("rejects a child session whose parent does not match the tool call", () => {
    expect(correlateExecution({ ...base, child: { sessionId: "child", parentId: "other", source: "OBSERVED" } }).correlation).toBe("UNCORRELATED");
    expect(correlateExecution({ ...base, child: { sessionId: "child", source: "OBSERVED" } }).correlation).toBe("UNCORRELATED");
    expect(correlateExecution({ ...base, child: { sessionId: "elsewhere", parentId: "parent", source: "OBSERVED" } }).correlation).toBe("UNCORRELATED");
  });
  it("ignores messages from other sessions", () => {
    const id = correlateExecution({ ...base, messages: [{ sessionId: "unrelated", messageId: "m9", model: obs, source: "OBSERVED" }] });
    expect(id.correlation).toBe("DIRECT");
    expect(id.observed).toBeUndefined();
    expect(id.observedMatchesRecommended).toBeUndefined();
  });
  it("never uses declared (self-reported) evidence to correlate or to identify the model", () => {
    expect(correlateExecution({ ...base, toolCall: { ...base.toolCall!, source: "DECLARED" } }).correlation).toBe("UNCORRELATED");
    expect(correlateExecution({ ...base, child: { ...base.child!, source: "DECLARED" } }).correlation).toBe("UNCORRELATED");
    const id = correlateExecution({ ...base, messages: [{ sessionId: "child", messageId: "m1", model: obs, source: "DECLARED" }], result: { state: "SUCCESS", source: "DECLARED" } });
    expect(id.observed).toBeUndefined();
    expect(id.result).toBe("UNKNOWN");
  });
  it("reports conflicting observed models as UNKNOWN rather than choosing one", () => {
    const id = correlateExecution({ ...base, messages: [
      { sessionId: "child", messageId: "m1", model: obs, source: "OBSERVED" },
      { sessionId: "child", messageId: "m2", model: { provider: "fixture", model: "other" }, source: "OBSERVED" },
    ] });
    expect(id.correlation).toBe("DIRECT");
    expect(id.observed).toBeUndefined();
    expect(id.observedMatchesRecommended).toBeUndefined();
  });
  it("keeps a missing variant distinct from a named one", () => {
    const id = correlateExecution({ ...base, recommended: rec, messages: [{ sessionId: "child", messageId: "m1", model: obs, variant: "high", source: "OBSERVED" }] });
    expect(id.observedMatchesRecommended).toBe(false);
  });
  it("returns a frozen UNCORRELATED identity for malformed input", () => {
    const id = correlateExecution(null as unknown as ExecutionEvidence);
    expect(id.correlation).toBe("UNCORRELATED");
    expect(Object.isFrozen(id)).toBe(true);
  });
});
