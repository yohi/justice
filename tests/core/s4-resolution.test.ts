import { describe, expect, it } from "vitest";
import { resolveModel, resolveRequest, type RequestInput } from "../../src/core/s4-resolution";
import { buildRegistry } from "../../src/core/s4-registry";

const c = { provider: "fixture", model: "worker", billingRef: "budget" };
const d = { provider: "fixture", model: "reviewer", billingRef: "budget" };
const input = {
  candidates: [c, d], allowed: [c, d],
  availability: [{ candidate: c, state: "AVAILABLE" as const }, { candidate: d, state: "AVAILABLE" as const }],
  bindings: [],
};
const matrix: RequestInput = {
  registry: {
    categories: [{ id: "review", profile: "category", enabled: true }],
    profiles: [
      { id: "category", enabled: true, candidates: [c, d] },
      { id: "agent", enabled: true, candidates: [c, d] },
    ],
    bindings: [{ agent: "worker", category: "review", nativeAgent: "worker" }],
    workers: [{ category: "review", nativeAgent: "worker" }],
  },
  nativeAgents: new Set(["worker"]),
  agents: [{ agent: "worker", profile: "agent", categories: ["review"], allowed: [c, d] }],
  allowedAgentCategoryBindings: [{ agentId: "worker", categoryId: "review", profileId: "category" }],
  allowedCategoryWorkerBindings: [{ categoryId: "review", workerAgentId: "worker", profileId: "category" }],
  ownerAllowed: [c, d], catalog: [c, d], availability: input.availability,
};
describe("S4 model resolution", () => {
  it("does not claim execution without a native binding", () => {
    expect(resolveModel(input)).toEqual({ state: "CANDIDATE_ONLY", candidate: c });
  });
  it("does not substitute an explicitly rejected model", () => {
    expect(resolveModel({ ...input, allowed: [d], explicit: c })).toMatchObject({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
  });
  it("stops on unknown availability instead of selecting a later model", () => {
    expect(resolveModel({ ...input, availability: [{ candidate: c, state: "UNKNOWN" }, { candidate: d, state: "AVAILABLE" }] }))
      .toMatchObject({ state: "UNAVAILABLE", reason: "UNKNOWN_AVAILABILITY" });
  });
  it("does not treat an invalid availability value as available", () => {
    const availability = [{ candidate: c, state: "INVALID" }] as unknown as typeof input.availability;
    expect(resolveModel({ ...input, availability })).toMatchObject({ state: "UNAVAILABLE" });
  });
  it("rejects a disabled candidate even when explicitly requested", () => {
    const disabled = { ...c, enabled: false };
    const request: RequestInput = {
      registry: { categories: [{ id: "review", profile: "p", enabled: true }], profiles: [{ id: "p", enabled: true, candidates: [disabled] }], bindings: [], workers: [{ category: "review", nativeAgent: "worker" }] },
      nativeAgents: new Set(["worker"]), category: "review", agents: [{ agent: "worker", profile: "p", categories: ["review"], allowed: [c] }], ownerAllowed: [c], catalog: [c], availability: input.availability, explicit: c,
      allowedAgentCategoryBindings: [], allowedCategoryWorkerBindings: [{ categoryId: "review", workerAgentId: "worker", profileId: "p" }],
    };
    expect(resolveRequest(request)).toMatchObject({ state: "UNAVAILABLE" });
  });
  it("resolves category and agent combinations only within all supplied limits", () => {
    const registry = { categories: [{ id: "review", profile: "p", enabled: true }], profiles: [{ id: "p", enabled: true, candidates: [c, d] }], bindings: [{ agent: "worker", category: "review", nativeAgent: "worker" }], workers: [{ category: "review", nativeAgent: "worker" }] };
    const request: RequestInput = { registry, nativeAgents: new Set(["worker"]), category: "review", agent: "worker", agents: [{ agent: "worker", profile: "p", categories: ["review"], allowed: [d] }], ownerAllowed: [c, d], catalog: [c, d], availability: input.availability, allowedAgentCategoryBindings: [{ agentId: "worker", categoryId: "review", profileId: "p" }], allowedCategoryWorkerBindings: [] };
    const before = structuredClone(registry);
    expect(resolveRequest(request)).toEqual({ state: "CANDIDATE_ONLY", candidate: d });
    expect(registry).toEqual(before);
    expect(resolveRequest({ ...request, agents: [{ ...request.agents[0]!, categories: [] }] })).toMatchObject({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
  });
  it("allows fallback only when explicitly permitted", () => {
    const availability = [{ candidate: c, state: "UNAVAILABLE" as const }, { candidate: d, state: "AVAILABLE" as const }];
    expect(resolveModel({ ...input, availability })).toMatchObject({ state: "UNAVAILABLE", reason: "FALLBACK_DISABLED" });
    expect(resolveModel({ ...input, availability, allowFallback: true })).toEqual({ state: "CANDIDATE_ONLY", candidate: d });
  });
  it("keeps absent and named variants separate and fails closed on unknown billing", () => {
    expect(resolveModel({ ...input, explicit: { ...c, variant: "high" } })).toMatchObject({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
    expect(resolveModel({ ...input, explicit: { ...c, billingRef: "unknown" } })).toMatchObject({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
  });
  it("does not select a category candidate excluded by the agent profile", () => {
    const request: RequestInput = {
      registry: {
        categories: [{ id: "review", profile: "category-profile", enabled: true }],
        profiles: [
          { id: "category-profile", enabled: true, candidates: [c, d] },
          { id: "agent-profile", enabled: true, candidates: [d] },
        ],
        bindings: [{ agent: "worker", category: "review", nativeAgent: "worker" }],
        workers: [],
      },
      nativeAgents: new Set(["worker"]),
      agent: "worker",
      category: "review",
      agents: [{ agent: "worker", profile: "agent-profile", categories: ["review"], allowed: [c, d] }],
      ownerAllowed: [c, d],
      allowedAgentCategoryBindings: [{ agentId: "worker", categoryId: "review", profileId: "category-profile" }],
      allowedCategoryWorkerBindings: [],
      catalog: [c, d],
      availability: input.availability,
    };
    expect(resolveRequest(request)).toEqual({ state: "CANDIDATE_ONLY", candidate: d });
    expect(resolveRequest({ ...request, explicit: c })).toMatchObject({ state: "UNAVAILABLE" });
  });
  it("rejects malformed owner policy rather than throwing or allowing a candidate", () => {
    const request: RequestInput = {
      registry: {
        categories: [{ id: "review", profile: "p", enabled: true }],
        profiles: [{ id: "p", enabled: true, candidates: [c] }],
        bindings: [],
        workers: [{ category: "review", nativeAgent: "worker" }],
      },
      nativeAgents: new Set(["worker"]), category: "review", agents: [],
      ownerAllowed: [c], catalog: [c], availability: input.availability,
      allowedAgentCategoryBindings: [], allowedCategoryWorkerBindings: [],
    };
    expect(resolveRequest({ ...request, ownerAllowed: null } as unknown as RequestInput))
      .toEqual({ state: "UNAVAILABLE", reason: "INVALID" });
  });
  it("does not select a disabled category worker binding", () => {
    const request: RequestInput = {
      registry: {
        categories: [{ id: "review", profile: "p", enabled: true }],
        profiles: [{ id: "p", enabled: true, candidates: [c] }],
        bindings: [],
        workers: [{ category: "review", nativeAgent: "worker", enabled: false }],
      },
      nativeAgents: new Set(["worker"]), category: "review", agents: [],
      ownerAllowed: [c], catalog: [c], availability: input.availability,
      allowedAgentCategoryBindings: [], allowedCategoryWorkerBindings: [],
    };
    expect(resolveRequest(request)).toEqual({ state: "UNAVAILABLE", reason: "DISABLED" });
  });
  it("rejects duplicate owner approvals as a conflict", () => {
    const request: RequestInput = {
      registry: {
        categories: [{ id: "review", profile: "p", enabled: true }],
        profiles: [{ id: "p", enabled: true, candidates: [c] }],
        bindings: [],
        workers: [{ category: "review", nativeAgent: "worker" }],
      },
      nativeAgents: new Set(["worker"]), category: "review", agents: [],
      ownerAllowed: [c, c], catalog: [c], availability: [{ candidate: c, state: "AVAILABLE" }],
      allowedAgentCategoryBindings: [], allowedCategoryWorkerBindings: [],
    };
    expect(resolveRequest(request)).toEqual({ state: "UNAVAILABLE", reason: "CONFLICT" });
  });
  it("rejects malformed lower-level resolution input without throwing", () => {
    expect(resolveModel({ ...input, allowed: null } as unknown as Parameters<typeof resolveModel>[0]))
      .toEqual({ state: "UNAVAILABLE", reason: "INVALID" });
  });
  it("distinguishes an exhausted candidate chain from prohibited fallback", () => {
    expect(resolveModel({ ...input, candidates: [c], availability: [{ candidate: c, state: "UNAVAILABLE" }], allowFallback: true }))
      .toEqual({ state: "UNAVAILABLE", reason: "NO_CANDIDATE" });
  });
  it.each([
    ["agent only", { agent: "worker" }],
    ["category only", { category: "review" }],
    ["agent and category", { agent: "worker", category: "review" }],
  ])("applies approval and explicit selection for %s", (_name, selection) => {
    const request = { ...matrix, ...selection };
    const before = structuredClone(request);
    expect(resolveRequest(request)).toEqual({ state: "CANDIDATE_ONLY", candidate: c });
    expect(resolveRequest({ ...request, ownerAllowed: [d] })).toEqual({ state: "CANDIDATE_ONLY", candidate: d });
    expect(resolveRequest({ ...request, ownerAllowed: [d], explicit: c })).toEqual({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
    expect(resolveRequest({ ...request, explicit: d })).toEqual({ state: "CANDIDATE_ONLY", candidate: d });
    expect(resolveRequest(request)).toEqual(resolveRequest(request));
    expect(request).toEqual(before);
  });
  it("does not claim a model when the agent and category profiles have no common candidate", () => {
    const request: RequestInput = {
      ...matrix, agent: "worker", category: "review",
      registry: { ...matrix.registry, profiles: [
        { id: "category", enabled: true, candidates: [c] },
        { id: "agent", enabled: true, candidates: [d] },
      ] },
    };
    expect(resolveRequest(request)).toEqual({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
  });
  it("rejects an explicit model that is not in the declared candidate chain", () => {
    expect(resolveModel({ ...input, candidates: [c], explicit: d }))
      .toEqual({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
  });
  it("does not use a catalog entry marked disabled", () => {
    expect(resolveRequest({ ...matrix, category: "review", catalog: [{ ...c, enabled: false }, d] }))
      .toEqual({ state: "CANDIDATE_ONLY", candidate: d });
  });
  it("rejects a duplicate agent snapshot even when the duplicate agent was not requested", () => {
    expect(resolveRequest({ ...matrix, category: "review", agents: [...matrix.agents, ...matrix.agents] }))
      .toEqual({ state: "UNAVAILABLE", reason: "CONFLICT" });
  });
  it("reports a single unavailable candidate as exhausted, not as prohibited fallback", () => {
    expect(resolveModel({ ...input, candidates: [c], availability: [{ candidate: c, state: "UNAVAILABLE" }] }))
      .toEqual({ state: "UNAVAILABLE", reason: "NO_CANDIDATE" });
  });
  it("requires a category worker binding instead of choosing an agent implicitly", () => {
    expect(resolveRequest({ ...matrix, category: "review", registry: { ...matrix.registry, workers: [] } }))
      .toEqual({ state: "UNAVAILABLE", reason: "UNKNOWN_BINDING" });
  });
  it("requires a combined binding rather than choosing a different agent", () => {
    expect(resolveRequest({ ...matrix, agent: "worker", category: "review", registry: { ...matrix.registry, bindings: [] } }))
      .toEqual({ state: "UNAVAILABLE", reason: "UNKNOWN_BINDING" });
  });
  it("rejects a disabled combined binding", () => {
    expect(resolveRequest({
      ...matrix, agent: "worker", category: "review",
      registry: { ...matrix.registry, bindings: [{ agent: "worker", category: "review", nativeAgent: "worker", enabled: false }] },
    })).toEqual({ state: "UNAVAILABLE", reason: "DISABLED" });
  });
  it("rejects disabled agent profiles even when the category profile is active", () => {
    expect(resolveRequest({
      ...matrix, agent: "worker", category: "review",
      registry: { ...matrix.registry, profiles: [
        { id: "category", enabled: true, candidates: [c] },
        { id: "agent", enabled: false, candidates: [c] },
      ] },
    })).toEqual({ state: "UNAVAILABLE", reason: "AGENT_PROFILE_DISABLED" });
  });
  describe("R04 profile responsibility", () => {
    const profiles = (agentCandidates: readonly (typeof c)[], agentEnabled = true) => [
      { id: "category", enabled: true, candidates: [c, d] },
      { id: "agent", enabled: agentEnabled, candidates: agentCandidates },
    ];
    const narrow = (extra: Partial<RequestInput> = {}): RequestInput => ({
      ...matrix, registry: { ...matrix.registry, profiles: profiles([d]) }, ...extra,
    });
    it("uses the agent profile for an agent-only request and reports its disablement distinctly", () => {
      expect(resolveRequest({ ...narrow(), agent: "worker" })).toEqual({ state: "CANDIDATE_ONLY", candidate: d });
      expect(resolveRequest({ ...matrix, agent: "worker", registry: { ...matrix.registry, profiles: profiles([c], false) } }))
        .toEqual({ state: "UNAVAILABLE", reason: "AGENT_PROFILE_DISABLED" });
    });
    it("keeps the legacy agent-profile restriction by default so permissions are not silently widened", () => {
      expect(resolveRequest({ ...narrow(), agent: "worker", category: "review" })).toEqual({ state: "CANDIDATE_ONLY", candidate: d });
      expect(resolveRequest({ ...narrow(), category: "review" })).toEqual({ state: "CANDIDATE_ONLY", candidate: d });
    });
    it("category-only and agent+category use only the category profile when the agent profile is ignored", () => {
      const ignore = { categoryAgentProfile: "IGNORE" as const };
      expect(resolveRequest({ ...narrow(ignore), category: "review" })).toEqual({ state: "CANDIDATE_ONLY", candidate: c });
      expect(resolveRequest({ ...narrow(ignore), agent: "worker", category: "review" })).toEqual({ state: "CANDIDATE_ONLY", candidate: c });
      const disabledAgentProfile = { ...matrix, ...ignore, registry: { ...matrix.registry, profiles: profiles([c], false) } };
      expect(resolveRequest({ ...disabledAgentProfile, category: "review" })).toEqual({ state: "CANDIDATE_ONLY", candidate: c });
    });
    it("still bounds the ignore mode by Agent.allowed, Owner allowed, the catalog and an explicit model", () => {
      const ignore = { categoryAgentProfile: "IGNORE" as const };
      const onlyD = { agents: [{ agent: "worker", profile: "agent", categories: ["review"], allowed: [d] }] };
      expect(resolveRequest({ ...narrow({ ...ignore, ...onlyD }), category: "review" })).toEqual({ state: "CANDIDATE_ONLY", candidate: d });
      expect(resolveRequest({ ...narrow({ ...ignore, ownerAllowed: [d] }), category: "review" })).toEqual({ state: "CANDIDATE_ONLY", candidate: d });
      expect(resolveRequest({ ...narrow({ ...ignore, catalog: [d] }), category: "review" })).toEqual({ state: "CANDIDATE_ONLY", candidate: d });
      expect(resolveRequest({ ...narrow({ ...ignore, ...onlyD }), category: "review", explicit: c })).toMatchObject({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
    });
    it("does not let the ignore mode bypass a disabled category, binding or worker", () => {
      const ignore = { categoryAgentProfile: "IGNORE" as const };
      expect(resolveRequest({ ...narrow(ignore), category: "review",
        registry: { ...narrow().registry, categories: [{ id: "review", profile: "category", enabled: false }] } }))
        .toEqual({ state: "UNAVAILABLE", reason: "DISABLED" });
      expect(resolveRequest({ ...narrow(ignore), category: "review",
        registry: { ...narrow().registry, workers: [{ category: "review", nativeAgent: "worker", enabled: false }] } }))
        .toEqual({ state: "UNAVAILABLE", reason: "DISABLED" });
    });
    it("rejects an invalid policy value", () => {
      expect(resolveRequest({ ...narrow({ categoryAgentProfile: "OTHER" } as unknown as Partial<RequestInput>), category: "review" }))
        .toEqual({ state: "UNAVAILABLE", reason: "INVALID" });
    });
  });
  it.each([
    ["unknown agent", { agent: "missing" }, "UNKNOWN_REFERENCE"],
    ["unknown category", { category: "missing" }, "UNKNOWN_REFERENCE"],
    ["missing request", {}, "INVALID"],
  ] as const)("rejects %s", (_name, selection, reason) => {
    expect(resolveRequest({ ...matrix, ...selection })).toEqual({ state: "UNAVAILABLE", reason });
  });
  it("rejects disabled agent-category bindings regardless of the target native agent", () => {
    expect(resolveRequest({
      ...matrix, agent: "worker", category: "review",
      registry: { ...matrix.registry, bindings: [{ agent: "worker", category: "review", nativeAgent: "worker", enabled: false }] },
      explicit: c,
    })).toEqual({ state: "UNAVAILABLE", reason: "DISABLED" });
  });
  it("does not confuse a named variant with an otherwise identical unqualified candidate", () => {
    const named = { ...c, variant: "high" };
    expect(resolveRequest({
      ...matrix, agent: "worker", category: "review", explicit: named,
      ownerAllowed: [named], catalog: [named],
      availability: [{ candidate: named, state: "AVAILABLE" }],
    })).toEqual({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
  });
  it("returns an immutable resolution envelope", () => {
    expect(Object.isFrozen(resolveRequest({ ...matrix, agent: "worker" }))).toBe(true);
    expect(Object.isFrozen(resolveRequest({ ...matrix }))).toBe(true);
  });
  it("refuses a model-approved category binding when owner binding approval is missing", () => {
    expect(resolveRequest({ ...matrix, category: "review", allowedCategoryWorkerBindings: [] } as RequestInput))
      .toEqual({ state: "UNAVAILABLE", reason: "UNAPPROVED_BINDING" });
  });
  it("requires exact agent-category approval even for an explicit model", () => {
    expect(resolveRequest({ ...matrix, agent: "worker", category: "review", explicit: c,
      allowedAgentCategoryBindings: [{ agentId: "worker", categoryId: "review", profileId: "other" }],
    } as RequestInput)).toEqual({ state: "UNAVAILABLE", reason: "UNAPPROVED_BINDING" });
  });
  it("intersects category worker profile constraints", () => {
    expect(resolveRequest({ ...matrix, category: "review", agents: [
      { agent: "worker", profile: "agent", categories: ["review"], allowed: [d] },
    ] })).toEqual({ state: "CANDIDATE_ONLY", candidate: d });
  });
  it.each([
    { categoryId: "other", workerAgentId: "worker", profileId: "category" },
    { categoryId: "review", workerAgentId: "other", profileId: "category" },
    { categoryId: "review", workerAgentId: "worker", profileId: "other" },
  ])("rejects a nonmatching worker approval %#", approval => {
    expect(resolveRequest({ ...matrix, category: "review", allowedCategoryWorkerBindings: [approval] }))
      .toEqual({ state: "UNAVAILABLE", reason: "UNAPPROVED_BINDING" });
  });
  it("rejects a missing approval collection rather than treating it as unlimited", () => {
    expect(resolveRequest({ ...matrix, category: "review", allowedCategoryWorkerBindings: undefined } as unknown as RequestInput))
      .toEqual({ state: "UNAVAILABLE", reason: "INVALID" });
  });
  it("rejects duplicate binding approvals", () => {
    const approval = { categoryId: "review", workerAgentId: "worker", profileId: "category" };
    expect(resolveRequest({ ...matrix, category: "review", allowedCategoryWorkerBindings: [approval, approval] }))
      .toEqual({ state: "UNAVAILABLE", reason: "CONFLICT" });
  });
  it("does not require binding approval for an agent-only request", () => {
    expect(resolveRequest({ ...matrix, agent: "worker", allowedAgentCategoryBindings: [], allowedCategoryWorkerBindings: [] }))
      .toEqual({ state: "CANDIDATE_ONLY", candidate: c });
  });
  it("does not select an unapproved model even with an approved binding", () => {
    expect(resolveRequest({ ...matrix, category: "review", ownerAllowed: [] }))
      .toEqual({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
  });
  it("does not allow a replaced profile to widen the owner model allowance", () => {
    const result = buildRegistry(matrix.registry, {
      categories: [], profiles: [{ id: "category", enabled: true, candidates: [d] }], bindings: [], workers: [],
    }, matrix.nativeAgents);
    expect(result.ok).toBe(true);
    if (result.ok) expect(resolveRequest({ ...matrix, registry: result.value, category: "review", ownerAllowed: [c], explicit: d }))
      .toEqual({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
  });
  it("rejects a worker binding replaced with a different unapproved worker", () => {
    const nativeAgents = new Set(["worker", "other"]);
    const result = buildRegistry(matrix.registry, {
      categories: [], profiles: [], bindings: [], workers: [{ category: "review", nativeAgent: "other" }],
    }, nativeAgents);
    expect(result.ok).toBe(true);
    if (result.ok) expect(resolveRequest({ ...matrix, registry: result.value, nativeAgents, category: "review" }))
      .toEqual({ state: "UNAVAILABLE", reason: "UNAPPROVED_BINDING" });
  });
  it("rejects malformed binding approvals", () => {
    expect(resolveRequest({ ...matrix, category: "review",
      allowedCategoryWorkerBindings: [{ categoryId: "review", workerAgentId: "*", profileId: "category" }],
    })).toEqual({ state: "UNAVAILABLE", reason: "INVALID" });
  });
  it("does not use fallback after a profile replacement without permission", () => {
    const result = buildRegistry(matrix.registry, {
      categories: [], profiles: [{ id: "category", enabled: true, candidates: [d, c] }], bindings: [], workers: [],
    }, matrix.nativeAgents);
    expect(result.ok).toBe(true);
    if (result.ok) expect(resolveRequest({ ...matrix, registry: result.value, category: "review",
      availability: [{ candidate: d, state: "UNAVAILABLE" }, { candidate: c, state: "AVAILABLE" }],
    })).toEqual({ state: "UNAVAILABLE", reason: "FALLBACK_DISABLED" });
  });
  it("rejects unknown profile references in an unselected agent snapshot", () => {
    expect(resolveRequest({ ...matrix, category: "review", agents: [
      ...matrix.agents, { agent: "other", profile: "missing", categories: [], allowed: [c] },
    ], nativeAgents: new Set(["worker", "other"]) }))
      .toEqual({ state: "UNAVAILABLE", reason: "UNKNOWN_REFERENCE" });
  });
});
