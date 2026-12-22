import { describe, expect, it } from "vitest";
import {
  evaluateS4SubagentRouting,
  createS4RoutingDiagnostics,
  parseS4RequestMarker,
  type S4SubagentRoutingProjection,
} from "../../src/runtime/s4-subagent-routing";

const projection: S4SubagentRoutingProjection = Object.freeze({
  state: "ACTIVE",
  sessionID: "parent",
  directory: "/work",
  entries: Object.freeze([
    Object.freeze({
      requestID: "review:deep",
      nativeAgent: "reviewer",
      state: "CANDIDATE_ONLY" as const,
      candidate: Object.freeze({ provider: "fixture", model: "review-model", variant: "high" }),
    }),
    Object.freeze({
      requestID: "review:other",
      nativeAgent: "reviewer",
      state: "CANDIDATE_ONLY" as const,
      candidate: Object.freeze({ provider: "fixture", model: "other-model" }),
    }),
    Object.freeze({ requestID: "review:unknown", nativeAgent: "reviewer", state: "UNAVAILABLE" as const }),
  ]),
});

const eligible = (overrides: Partial<Parameters<typeof evaluateS4SubagentRouting>[0]> = {}) =>
  evaluateS4SubagentRouting({
    description: "[justice:review:deep] Please review this change",
    agent: "reviewer",
    parentSessionID: "parent",
    childSessionID: undefined,
    explicitModel: undefined,
    configuredAgentModel: undefined,
    routingOn: true,
    projection,
    directory: "/work",
    ...overrides,
  });

describe("S4 subagent Request marker parser", () => {
  it("parses one exact leading marker and preserves the description suffix", () => {
    expect(parseS4RequestMarker("[justice:review:deep]  Review this")).toEqual({
      state: "VALID",
      requestID: "review:deep",
      description: " Review this",
    });
  });

  it.each([
    ["empty ID", "[justice:] review", "INVALID"],
    ["invalid ID", "[justice:bad id] review", "INVALID"],
    ["missing separator", "[justice:review]review", "INVALID"],
    ["duplicate marker", "[justice:review] [justice:other] review", "DUPLICATE"],
  ] as const)("rejects %s without cleaning the text", (_case, text, reason) => {
    const parsed = parseS4RequestMarker(text);
    expect(parsed).toEqual({ state: reason, description: text });
  });

  it("does not claim descriptions without a leading Justice marker", () => {
    expect(parseS4RequestMarker("Review this [justice:review]")).toEqual({
      state: "MISSING",
      description: "Review this [justice:review]",
    });
  });
});

describe("S4 subagent routing eligibility", () => {
  it("applies the exact candidate for the matching Request and Agent", () => {
    expect(eligible()).toEqual({
      outcome: "APPLY",
      requestID: "review:deep",
      model: { provider: "fixture", model: "review-model", variant: "high" },
      description: "Please review this change",
    });
  });

  it.each([
    ["Routing OFF", { routingOn: false }, "OPT_IN_OFF"],
    ["stale parent Session", { parentSessionID: "other" }, "SNAPSHOT_UNAVAILABLE"],
    ["stale directory", { directory: "/elsewhere" }, "SNAPSHOT_UNAVAILABLE"],
    ["existing child", { childSessionID: "child-1" }, "EXISTING_CHILD"],
    ["explicit model", { explicitModel: { provider: "explicit", model: "choice" } }, "EXPLICIT_MODEL"],
    ["configured Agent model", { configuredAgentModel: { provider: "native", model: "default" } }, "AGENT_MODEL_CONFIGURED"],
    ["Agent mismatch", { agent: "coder" }, "AGENT_MISMATCH"],
    ["unknown Request", { description: "[justice:missing] do work" }, "REQUEST_UNKNOWN"],
    ["unavailable Request", { description: "[justice:review:unknown] do work" }, "RESOLUTION_UNAVAILABLE"],
    ["duplicate marker", { description: "[justice:review:deep] [justice:review:other] do work" }, "MARKER_DUPLICATE"],
    ["missing marker", { description: "do work" }, "MARKER_MISSING"],
    ["invalid marker", { description: "[justice:review:deep]do work" }, "MARKER_INVALID"],
  ] as const)("preserves Native behavior for %s", (_case, overrides, reason) => {
    expect(eligible(overrides)).toEqual({ outcome: "SKIP", reason });
  });

  it.each([
    ["a non-array entry collection", { entries: "not-an-array" }],
    ["an empty entry collection", { entries: [] }],
    ["too many entries", { entries: Array.from({ length: 17 }, (_, index) => ({
      requestID: `request-${index}`,
      nativeAgent: "reviewer",
      state: "UNAVAILABLE",
    })) }],
    ["a duplicate Request ID", { entries: [
      { requestID: "review:deep", nativeAgent: "reviewer", state: "UNAVAILABLE" },
      { requestID: "review:deep", nativeAgent: "reviewer", state: "UNAVAILABLE" },
    ] }],
    ["an invalid candidate variant", { entries: [
      { requestID: "review:deep", nativeAgent: "reviewer", state: "CANDIDATE_ONLY", candidate: { provider: "fixture", model: "model", variant: "bad variant" } },
    ] }],
    ["an invalid unavailable Agent", { entries: [
      { requestID: "review:deep", nativeAgent: "bad agent", state: "UNAVAILABLE" },
    ] }],
    ["a null entry", { entries: [null] }],
    ["a missing candidate", { entries: [
      { requestID: "review:deep", nativeAgent: "reviewer", state: "CANDIDATE_ONLY" },
    ] }],
    ["a null candidate", { entries: [
      { requestID: "review:deep", nativeAgent: "reviewer", state: "CANDIDATE_ONLY", candidate: null },
    ] }],
  ] as const)("refuses a malformed active projection with %s", (_case, overrides) => {
    const malformed = { ...projection, ...overrides } as unknown as S4SubagentRoutingProjection;
    expect(eligible({ projection: malformed })).toEqual({ outcome: "SKIP", reason: "SNAPSHOT_INVALID" });
  });

  it("keeps the other same-Agent Request mapped to its own exact candidate", () => {
    expect(eligible({ description: "[justice:review:other] do work" })).toEqual({
      outcome: "APPLY",
      requestID: "review:other",
      model: { provider: "fixture", model: "other-model" },
      description: "do work",
    });
  });

  it("retains only bounded fixed diagnostic counters", () => {
    const diagnostics = createS4RoutingDiagnostics();
    diagnostics.record("RECOMMENDATION_AVAILABLE");
    diagnostics.record("MODEL_APPLIED");
    diagnostics.record("REQUEST_UNKNOWN");
    diagnostics.record("private prompt" as never);

    const snapshot = diagnostics.snapshot();

    expect(snapshot.MODEL_APPLIED).toBe(1);
    expect(snapshot.RECOMMENDATION_AVAILABLE).toBe(1);
    expect(snapshot.REQUEST_UNKNOWN).toBe(1);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(JSON.stringify(snapshot)).not.toContain("private prompt");
    diagnostics.dispose();
    expect(diagnostics.snapshot().MODEL_APPLIED).toBe(0);
    diagnostics.record("MODEL_APPLIED");
    expect(diagnostics.snapshot().MODEL_APPLIED).toBe(0);
  });

  it("saturates a fixed diagnostic counter at its maximum", () => {
    const diagnostics = createS4RoutingDiagnostics();
    for (let index = 0; index < 1_000_001; index += 1) diagnostics.record("MODEL_APPLIED");

    expect(diagnostics.snapshot().MODEL_APPLIED).toBe(1_000_000);
  });
});
