import { describe, expect, it } from "vitest";
import { createS4Advisory } from "../../src/runtime/s4-advisory";
import type { RequestInput } from "../../src/core/s4-resolution";

const c = { provider: "fixture", model: "worker", billingRef: "budget" };
const config: RequestInput = {
  registry: { categories: [{ id: "review", profile: "p", enabled: true }],
    profiles: [{ id: "p", enabled: true, candidates: [c] }], bindings: [],
    workers: [{ category: "review", nativeAgent: "worker" }] },
  nativeAgents: new Set(["worker"]),
  agents: [{ agent: "worker", profile: "p", categories: ["review"], allowed: [c] }],
  ownerAllowed: [c], allowedAgentCategoryBindings: [],
  allowedCategoryWorkerBindings: [{ categoryId: "review", workerAgentId: "worker", profileId: "p" }],
  catalog: [c], availability: [{ candidate: c, state: "AVAILABLE" }], category: "review",
};

describe("S4 advisory state", () => {
  it("defaults off, isolates sessions and locations, and turns off", () => {
    const service = createS4Advisory();
    expect(service.guidance("s1", "workspace")).toBeUndefined();
    expect(service.on("s1", "workspace", config)).toBe(true);
    expect(service.guidance("s1", "workspace")?.state).toBe("CANDIDATE_ONLY");
    expect(service.guidance("child", "workspace")).toBeUndefined();
    expect(service.guidance("s1", "other")).toBeUndefined();
    service.off("s1");
    expect(service.guidance("s1", "workspace")).toBeUndefined();
  });
  it("prevents guidance after dispose", () => {
    const service = createS4Advisory();
    service.on("s1", "workspace", config);
    service.dispose();
    expect(service.guidance("s1", "workspace")).toBeUndefined();
    expect(service.on("s1", "workspace", config)).toBe(false);
  });
  it("reports advisory status without authenticating the caller", () => {
    const service = createS4Advisory();
    expect(service.status("s1", "workspace")).toEqual({ state: "OFF", advisoryOnly: true });
    service.on("s1", "workspace", config);
    expect(service.status("s1", "workspace")).toEqual({ state: "ON", advisoryOnly: true });
    expect(service.status("s1", "elsewhere")).toEqual({ state: "OFF", advisoryOnly: true });
  });
  it("fails closed and clears an active session after malformed configuration", () => {
    const service = createS4Advisory();
    service.on("s1", "workspace", config);
    expect(service.on("s1", "workspace", { ...config, ownerAllowed: null } as unknown as RequestInput)).toBe(false);
    expect(service.guidance("s1", "workspace")).toBeUndefined();
  });
});
