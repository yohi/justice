import { describe, expect, it } from "vitest";
import { planManualRedelegation, S4_MAX_FALLBACK_ATTEMPTS, type FallbackInput } from "../../src/core/s4-fallback-plan";

const a = { provider: "fixture", model: "a", billingRef: "budget" };
const b = { provider: "fixture", model: "b", billingRef: "budget" };
const x = { provider: "fixture", model: "x", billingRef: "unapproved" };
const request: FallbackInput["request"] = {
  registry: {
    categories: [{ id: "review", profile: "p", enabled: true }],
    profiles: [{ id: "p", enabled: true, candidates: [a, b, x] }],
    bindings: [], workers: [{ category: "review", nativeAgent: "worker" }],
  },
  nativeAgents: new Set(["worker"]), category: "review",
  agents: [{ agent: "worker", profile: "p", categories: ["review"], allowed: [a, b] }],
  ownerAllowed: [a, b], catalog: [a, b, x],
  availability: [a, b, x].map(candidate => ({ candidate, state: "AVAILABLE" as const })),
  allowedAgentCategoryBindings: [],
  allowedCategoryWorkerBindings: [{ categoryId: "review", workerAgentId: "worker", profileId: "p" }],
  allowFallback: true,
};
const safe: FallbackInput = {
  request, failure: "RATE_LIMIT", execution: "NOT_STARTED", cancellation: "CONFIRMED",
  nativeRetry: "NONE", attempted: [a],
};

describe("S4 manual re-delegation plan (R03, no automatic re-execution)", () => {
  it("offers the next approved candidate as manual guidance only", () => {
    expect(planManualRedelegation(safe)).toEqual({
      state: "MANUAL_REDELEGATION", candidate: b, autoDispatch: false,
      notice: expect.stringContaining("manual"),
    });
  });
  it.each(["RATE_LIMIT", "QUOTA_EXHAUSTED", "PROVIDER_ERROR"] as const)("treats %s as eligible", failure => {
    expect(planManualRedelegation({ ...safe, failure })).toMatchObject({ state: "MANUAL_REDELEGATION" });
  });
  it("stops for unclassified failures", () => {
    for (const failure of ["OTHER", "UNKNOWN"] as const) {
      expect(planManualRedelegation({ ...safe, failure })).toEqual({ state: "STOP", reason: "FAILURE_NOT_ELIGIBLE", autoDispatch: false });
    }
  });
  it.each([
    ["STARTED", "EXECUTION_STATE_UNSAFE"], ["UNKNOWN", "EXECUTION_STATE_UNSAFE"],
  ] as const)("stops when the execution state is %s", (execution, reason) => {
    expect(planManualRedelegation({ ...safe, execution })).toMatchObject({ state: "STOP", reason });
  });
  it("allows a started run only when the absence of side effects is proven", () => {
    expect(planManualRedelegation({ ...safe, execution: "STARTED_NO_SIDE_EFFECT_PROVEN" })).toMatchObject({ state: "MANUAL_REDELEGATION" });
  });
  it("stops while cancellation is unconfirmed or a native retry may run", () => {
    expect(planManualRedelegation({ ...safe, cancellation: "UNCONFIRMED" })).toMatchObject({ state: "STOP", reason: "CANCELLATION_UNCONFIRMED" });
    expect(planManualRedelegation({ ...safe, nativeRetry: "PENDING_OR_ACTIVE" })).toMatchObject({ state: "STOP", reason: "NATIVE_RETRY_NOT_SETTLED" });
    expect(planManualRedelegation({ ...safe, nativeRetry: "UNKNOWN" })).toMatchObject({ state: "STOP", reason: "NATIVE_RETRY_NOT_SETTLED" });
  });
  it("never replaces an explicitly requested model", () => {
    expect(planManualRedelegation({ ...safe, request: { ...request, explicit: a } })).toMatchObject({ state: "STOP", reason: "EXPLICIT_MODEL_PINNED" });
  });
  it("requires the owner's fallback approval", () => {
    expect(planManualRedelegation({ ...safe, request: { ...request, allowFallback: false } })).toMatchObject({ state: "STOP", reason: "FALLBACK_NOT_APPROVED" });
    const without = { ...request } as Record<string, unknown>;
    delete without.allowFallback;
    expect(planManualRedelegation({ ...safe, request: without as unknown as FallbackInput["request"] })).toMatchObject({ state: "STOP", reason: "FALLBACK_NOT_APPROVED" });
  });
  it("never offers an attempted or unapproved candidate and stops when the chain is exhausted", () => {
    expect(planManualRedelegation({ ...safe, attempted: [a, b] })).toMatchObject({ state: "STOP", reason: "NO_APPROVED_CANDIDATE" });
  });
  it("caps the number of attempts", () => {
    const many = Array.from({ length: S4_MAX_FALLBACK_ATTEMPTS }, (_, i) => ({ ...a, model: `m${i}` }));
    expect(planManualRedelegation({ ...safe, attempted: many })).toMatchObject({ state: "STOP", reason: "ATTEMPT_LIMIT" });
  });
  it("fails closed on malformed input", () => {
    expect(planManualRedelegation({ ...safe, attempted: [] })).toMatchObject({ state: "STOP", reason: "INVALID" });
    expect(planManualRedelegation({ ...safe, failure: "BOGUS" } as unknown as FallbackInput)).toMatchObject({ state: "STOP", reason: "INVALID" });
    expect(planManualRedelegation(null as unknown as FallbackInput)).toMatchObject({ state: "STOP", reason: "INVALID" });
  });
  it("does not mutate its input", () => {
    const before = structuredClone(safe.attempted);
    planManualRedelegation(safe);
    expect(safe.attempted).toEqual(before);
  });
});
