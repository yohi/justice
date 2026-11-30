import { describe, expect, it } from "vitest";
import { formatS4Guidance } from "../../src/core/s4-guidance";
import type { RequestInput } from "../../src/core/s4-resolution";

const candidate = { provider: "fixture", model: "worker", billingRef: "budget" };
const request: RequestInput = {
  registry: {
    categories: [{ id: "review", profile: "p", enabled: true }],
    profiles: [{ id: "p", enabled: true, candidates: [candidate] }],
    bindings: [], workers: [{ category: "review", nativeAgent: "worker" }],
  },
  nativeAgents: new Set(["worker"]),
  agents: [{ agent: "worker", profile: "p", categories: ["review"], allowed: [candidate] }],
  ownerAllowed: [candidate], allowedAgentCategoryBindings: [],
  allowedCategoryWorkerBindings: [{ categoryId: "review", workerAgentId: "worker", profileId: "p" }],
  catalog: [candidate], availability: [{ candidate, state: "AVAILABLE" }], category: "review",
};

describe("S4 advisory guidance", () => {
  it("labels a resolved candidate as advisory and not executable", () => {
    expect(formatS4Guidance(request)).toEqual({
      state: "CANDIDATE_ONLY", candidate, nativeExecutable: false,
      notice: "Advisory only; not authorization or proof of native executability.",
    });
  });
  it("reports unknown availability instead of recommending a model", () => {
    expect(formatS4Guidance({ ...request, availability: [] })).toEqual({
      state: "UNAVAILABLE", reason: "UNKNOWN_AVAILABILITY",
      notice: "Advisory only; not authorization or proof of native executability.",
    });
  });
});
