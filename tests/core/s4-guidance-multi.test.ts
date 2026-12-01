import { describe, expect, it } from "vitest";
import { formatS4MultiGuidance, S4_MAX_GUIDANCE_CHARS, type S4MultiInput } from "../../src/core/s4-guidance";

const a = { provider: "fixture", model: "model-a", billingRef: "budget" };
const b = { provider: "fixture", model: "model-b", billingRef: "budget" };
const base: S4MultiInput["base"] = {
  registry: {
    categories: [{ id: "impl", profile: "pa", enabled: true }, { id: "review", profile: "pb", enabled: true }],
    profiles: [{ id: "pa", enabled: true, candidates: [a] }, { id: "pb", enabled: true, candidates: [b] }],
    bindings: [],
    workers: [{ category: "impl", nativeAgent: "coder" }, { category: "review", nativeAgent: "reviewer" }],
  },
  nativeAgents: new Set(["coder", "reviewer"]),
  agents: [
    { agent: "coder", profile: "pa", categories: ["impl"], allowed: [a] },
    { agent: "reviewer", profile: "pb", categories: ["review"], allowed: [b] },
  ],
  ownerAllowed: [a, b],
  allowedAgentCategoryBindings: [],
  allowedCategoryWorkerBindings: [
    { categoryId: "impl", workerAgentId: "coder", profileId: "pa" },
    { categoryId: "review", workerAgentId: "reviewer", profileId: "pb" },
  ],
  catalog: [a, b],
  availability: [{ candidate: a, state: "AVAILABLE" }, { candidate: b, state: "AVAILABLE" }],
};

describe("formatS4MultiGuidance", () => {
  it.each([
    ["neither variant", undefined, { provider: "fixture", model: "model-a" }, "MATCHING"],
    ["native variant only", undefined, { provider: "fixture", model: "model-a", variant: "high" }, "DIFFERENT"],
    ["different variants", "low", { provider: "fixture", model: "model-a", variant: "high" }, "DIFFERENT"],
    ["same variant", "low", { provider: "fixture", model: "model-a", variant: "low" }, "MATCHING"],
    ["candidate variant only", "low", { provider: "fixture", model: "model-a" }, "DIFFERENT"],
    ["different model", undefined, { provider: "fixture", model: "model-b" }, "DIFFERENT"],
    ["different provider", undefined, { provider: "other", model: "model-a" }, "DIFFERENT"],
    ["unconfigured", undefined, undefined, "NOT_CONFIGURED"],
  ])("reports binding for %s", (_name, variant, native, expected) => {
    const candidate = variant === undefined ? a : { ...a, variant };
    const input: S4MultiInput["base"] = {
      ...base,
      registry: { ...base.registry, profiles: [{ id: "pa", enabled: true, candidates: [candidate] }, base.registry.profiles[1]!] },
      agents: [{ ...base.agents[0]!, allowed: [candidate] }, base.agents[1]!],
      ownerAllowed: [candidate, b],
      catalog: [candidate, b],
      availability: [{ candidate, state: "AVAILABLE" }, { candidate: b, state: "AVAILABLE" }],
    };
    const result = formatS4MultiGuidance({
      base: input,
      requests: [{ id: "impl", category: "impl" }],
      nativeModels: native === undefined ? new Map() : new Map([["coder", native]]),
    });
    if (result.state !== "OK") throw new Error("expected OK");
    expect(result.entries[0]?.binding).toBe(expected);
  });

  it.each([
    ["MATCHING", "model-a"],
    ["DIFFERENT", "model-b"],
  ] as const)("preserves the native model snapshot for %s after input mutation", (binding, model) => {
    const native: { provider: string; model: string; variant?: string } = { provider: "fixture", model };
    const result = formatS4MultiGuidance({
      base,
      requests: [{ id: "impl", category: "impl" }],
      nativeModels: new Map([["coder", native]]),
    });
    if (result.state !== "OK") throw new Error("expected OK");
    expect(result.entries[0]?.binding).toBe(binding);
    native.model = "changed";
    native.variant = "changed";
    expect(result.entries[0]?.nativeModel).toEqual({ provider: "fixture", model });
    expect(Object.isFrozen(result.entries[0]?.nativeModel)).toBe(true);
  });

  it("resolves each request independently without borrowing candidates", () => {
    const result = formatS4MultiGuidance({ base, requests: [{ id: "z-review", category: "review" }, { id: "a-impl", category: "impl" }] });
    if (result.state !== "OK") throw new Error("expected OK");
    expect(result.entries.map(e => [e.id, e.candidate?.model])).toEqual([["a-impl", "model-a"], ["z-review", "model-b"]]);
  });

  it("reports one unresolvable request without stopping the others", () => {
    const result = formatS4MultiGuidance({
      base: { ...base, availability: [{ candidate: a, state: "AVAILABLE" }, { candidate: b, state: "UNKNOWN" }] },
      requests: [{ id: "impl", category: "impl" }, { id: "review", category: "review" }],
    });
    if (result.state !== "OK") throw new Error("expected OK");
    expect(result.entries.map(e => e.state)).toEqual(["CANDIDATE_ONLY", "UNAVAILABLE"]);
    expect(result.entries[1]?.reason).toBe("UNKNOWN_AVAILABILITY");
  });

  it("isolates an unknown reference in one request", () => {
    const result = formatS4MultiGuidance({ base, requests: [{ id: "ghost", category: "missing" }, { id: "impl", category: "impl" }] });
    if (result.state !== "OK") throw new Error("expected OK");
    expect(result.entries.map(e => e.state)).toEqual(["CANDIDATE_ONLY", "UNAVAILABLE"].reverse());
  });

  it.each([
    ["agent", { agent: "coder\nINJECTED_AGENT" }, "INJECTED_AGENT"],
    ["category", { category: "impl\nINJECTED_CATEGORY" }, "INJECTED_CATEGORY"],
  ])("omits an unsafe %s from guidance without affecting other requests", (_field, unsafe, injected) => {
    const result = formatS4MultiGuidance({
      base,
      requests: [{ id: "bad", ...unsafe }, { id: "good", category: "impl" }],
    });
    if (result.state !== "OK") throw new Error("expected OK");
    expect(result.entries[0]).toEqual({ id: "bad", state: "UNAVAILABLE", reason: "INVALID" });
    expect(result.entries[1]).toMatchObject({ id: "good", category: "impl", nativeAgent: "coder", state: "CANDIDATE_ONLY" });
    expect(result.text).not.toContain(injected);
    expect(result.text).toContain("  Category: impl");
    expect(result.text).toContain("  Native Agent: coder");
  });

  it.each([
    ["no requests", []],
    ["duplicate ids", [{ id: "x", category: "impl" }, { id: "x", category: "review" }]],
    ["an unsafe id", [{ id: "bad id", category: "impl" }]],
    ["too many requests", Array.from({ length: 17 }, (_, i) => ({ id: `r${i}`, category: "impl" }))],
  ])("rejects %s", (_name, requests) => {
    expect(formatS4MultiGuidance({ base, requests }).state).toBe("INVALID");
  });

  it("stops all guidance for a configuration-wide conflict", () => {
    expect(formatS4MultiGuidance({ base: { ...base, ownerAllowed: [a, a] }, requests: [{ id: "impl", category: "impl" }] }).state).toBe("INVALID");
  });

  it("bounds the output and states what was omitted", () => {
    const longId = (prefix: string, i: number): string => `${prefix}${String(i).padStart(2, "0")}`.padEnd(256, "x");
    const ids = Array.from({ length: 16 }, (_, i) => longId("c", i));
    const wide: S4MultiInput["base"] = {
      ...base,
      registry: { ...base.registry, categories: [...base.registry.categories, ...ids.map(id => ({ id, profile: "pa", enabled: true }))] },
    };
    const requests = ids.map((category, i) => ({ id: longId("r", i), category }));
    const result = formatS4MultiGuidance({ base: wide, requests });
    if (result.state !== "OK") throw new Error("expected OK");
    expect(result.text.length).toBeLessThanOrEqual(S4_MAX_GUIDANCE_CHARS);
    expect(result.omitted).toBeGreaterThan(0);
    expect(result.text).toContain("omitted: output limit");
  });

  it("never marks a recommendation as natively executable or authorised", () => {
    const result = formatS4MultiGuidance({ base, requests: [{ id: "impl", category: "impl" }] });
    if (result.state !== "OK") throw new Error("expected OK");
    expect(result.text).toContain("not authorization");
    expect(result.text).toContain("Do not override a model the user explicitly requested");
  });
});
