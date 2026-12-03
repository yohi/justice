import { describe, expect, it } from "vitest";
import { compileConfig, type NativeSnapshot } from "../../src/core/s4-model-config/compile";
import { resolveConfig, type EffectiveConfig, type ParseConcrete } from "../../src/core/s4-model-config/resolve-config";
import { parseLayer, type ConfigResult } from "../../src/core/s4-model-config/schema";
import { formatS4MultiGuidance, type S4MultiInput, type S4NamedRequest } from "../../src/core/s4-guidance";
import { resolveRequest, type RequestInput } from "../../src/core/s4-resolution";

const bad = (): ConfigResult<never> => ({ ok: false, reason: "INVALID_MODEL_REF" });
/** Fixed test-only parser (first "/" = provider boundary, first "#" = variant boundary). */
const parseFixtureRef: ParseConcrete = (ref) => {
  const slash = ref.indexOf("/");
  const hash = ref.indexOf("#");
  if (slash <= 0) return bad();
  const provider = ref.slice(0, slash);
  const model = ref.slice(slash + 1, hash === -1 ? undefined : hash);
  const variant = hash === -1 ? undefined : ref.slice(hash + 1);
  if (!model) return bad();
  return { ok: true, value: variant === undefined ? { provider, model } : { provider, model, variant } };
};

type Availability = "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN";
const A = { provider: "provider-a", model: "model-a" } as const;
const AH = { provider: "provider-a", model: "model-a", variant: "high" } as const;
const B = { provider: "provider-b", model: "model-b" } as const;
const cA = { ...A, billingRef: "subscription-a" };
const cAH = { ...AH, billingRef: "subscription-a" };
const cB = { ...B, billingRef: "subscription-b" };

const policyModels = (av: Partial<Record<"a" | "ah" | "b", Availability>> = {}) => ({
  "provider-a/model-a": { billingRef: "subscription-a", availability: av.a ?? "AVAILABLE" },
  "provider-a/model-a#high": { billingRef: "subscription-a", availability: av.ah ?? "AVAILABLE" },
  "provider-b/model-b": { billingRef: "subscription-b", availability: av.b ?? "AVAILABLE" },
});

/** Design 6.2 `standard` example, plus explicit test-only requests (not product auto-generation). */
const standardRaw = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  activeProfile: "standard",
  modelAliases: {
    coding: { models: ["provider-a/model-a", "provider-b/model-b"] },
    fast: { model: "provider-b/model-b" },
    reasoning: { model: "provider-a/model-a", variant: "high" },
  },
  agents: {
    worker: { model: "@coding", categories: ["implementation", "architecture"] },
    reviewer: { model: "@fast", categories: ["review"] },
  },
  categories: {
    implementation: { model: "@coding", agent: "worker" },
    architecture: { model: "@reasoning", agent: "worker" },
    review: { model: "@fast", agent: "reviewer" },
  },
  requests: {
    implementer: { category: "implementation", allowFallback: true },
    architect: { agent: "worker", category: "architecture" },
    reviewer: { category: "review" },
    agentOnly: { agent: "worker" },
    pinned: { agent: "worker", category: "implementation", explicit: "provider-b/model-b" },
    pinWrongVariant: { agent: "worker", category: "implementation", explicit: "provider-a/model-a#high" },
    unknownAgent: { agent: "unknown" },
    forbiddenCategory: { agent: "reviewer", category: "architecture" },
  },
  profiles: {
    standard: {},
    economy: { modelAliases: { coding: { model: "@fast" }, reasoning: { model: "@fast" } } },
  },
  policy: {
    models: policyModels(),
    agents: {
      worker: { models: ["provider-a/model-a", "provider-a/model-a#high", "provider-b/model-b"], categories: ["implementation", "architecture"] },
      reviewer: { models: ["provider-b/model-b"], categories: ["review"] },
    },
  },
  ...over,
});

const effective = (raw: Record<string, unknown>): ConfigResult<EffectiveConfig> => {
  const layer = parseLayer({ schemaVersion: 1, ...raw }, "global");
  if (!layer.ok) throw new Error(`fixture invalid: ${layer.reason} ${layer.at ?? ""}`);
  return resolveConfig({ global: layer.value, revision: "rev-1" }, parseFixtureRef);
};
const ok = <T>(r: ConfigResult<T>): T => {
  if (!r.ok) throw new Error(`expected ok, got ${r.reason} ${r.at ?? ""}`);
  return r.value;
};
const reason = (r: ConfigResult<unknown>): string => (r.ok ? "OK" : r.reason);

const native = (over: Partial<NativeSnapshot> = {}): NativeSnapshot => ({
  nativeAgents: new Set(["worker", "reviewer", "build"]),
  catalog: [A, AH, B],
  nativeModels: new Map([["worker", A]]),
  ...over,
});
const compile = (raw: Record<string, unknown>, snap: NativeSnapshot = native()): ConfigResult<S4MultiInput> =>
  compileConfig(ok(effective(raw)), snap);

const entry = (multi: S4MultiInput, id: string) => {
  const g = formatS4MultiGuidance(multi);
  if (g.state !== "OK") throw new Error(`guidance invalid: ${g.reason}`);
  const e = g.entries.find((x) => x.id === id);
  if (e === undefined) throw new Error(`missing entry ${id}`);
  return e;
};
const single = (multi: S4MultiInput, request: Omit<S4NamedRequest, "id">): RequestInput => ({ ...multi.base, ...request });

describe("compileConfig: design 6.2 standard example", () => {
  it("formats every request with exact candidate, billingRef and Native Agent", () => {
    const multi = ok(compile(standardRaw()));
    const g = formatS4MultiGuidance(multi);
    expect(g.state).toBe("OK");
    if (g.state !== "OK") return;
    expect(g.omitted).toBe(0);
    expect(g.entries).toEqual([
      { id: "agentOnly", agent: "worker", profile: "a:worker", nativeAgent: "worker", state: "CANDIDATE_ONLY", candidate: cA, binding: "MATCHING", nativeModel: A },
      { id: "architect", agent: "worker", category: "architecture", profile: "c:architecture", nativeAgent: "worker", state: "CANDIDATE_ONLY", candidate: cAH, binding: "DIFFERENT", nativeModel: A },
      { id: "forbiddenCategory", agent: "reviewer", category: "architecture", profile: "c:architecture", nativeAgent: "reviewer", state: "UNAVAILABLE", reason: "UNAPPROVED" },
      { id: "implementer", category: "implementation", profile: "c:implementation", nativeAgent: "worker", state: "CANDIDATE_ONLY", candidate: cA, binding: "MATCHING", nativeModel: A },
      { id: "pinWrongVariant", agent: "worker", category: "implementation", profile: "c:implementation", nativeAgent: "worker", state: "UNAVAILABLE", reason: "UNAPPROVED" },
      { id: "pinned", agent: "worker", category: "implementation", profile: "c:implementation", nativeAgent: "worker", state: "CANDIDATE_ONLY", candidate: cB, binding: "DIFFERENT", nativeModel: A },
      { id: "reviewer", category: "review", profile: "c:review", nativeAgent: "reviewer", state: "CANDIDATE_ONLY", candidate: cB, binding: "NOT_CONFIGURED" },
      { id: "unknownAgent", agent: "unknown", nativeAgent: "unknown", state: "UNAVAILABLE", reason: "UNKNOWN_REFERENCE" },
    ]);
    expect(g.text).toContain("Request: architect\n  Category: architecture\n  Native Agent: worker\n  Profile: c:architecture\n  Status: CANDIDATE_ONLY\n  Recommended Model: provider-a/model-a#high");
    expect(g.text).not.toContain("subscription-");
  });

  it("compiles explicit Policy-derived structures with IGNORE and typed profile IDs", () => {
    const multi = ok(compile(standardRaw()));
    const base = multi.base;
    expect(base.categoryAgentProfile).toBe("IGNORE");
    expect(base.registry.profiles.map((p) => [p.id, p.candidates])).toEqual([
      ["a:worker", [cA, cB]],
      ["a:reviewer", [cB]],
      ["c:implementation", [cA, cB]],
      ["c:architecture", [cAH]],
      ["c:review", [cB]],
    ]);
    expect(base.registry.categories).toEqual([
      { id: "implementation", profile: "c:implementation", enabled: true },
      { id: "architecture", profile: "c:architecture", enabled: true },
      { id: "review", profile: "c:review", enabled: true },
    ]);
    expect(base.registry.workers).toEqual([
      { category: "implementation", nativeAgent: "worker" },
      { category: "architecture", nativeAgent: "worker" },
      { category: "review", nativeAgent: "reviewer" },
    ]);
    expect(base.registry.bindings).toEqual([
      { agent: "worker", category: "implementation", nativeAgent: "worker" },
      { agent: "worker", category: "architecture", nativeAgent: "worker" },
      { agent: "reviewer", category: "review", nativeAgent: "reviewer" },
    ]);
    expect(base.agents).toEqual([
      { agent: "worker", profile: "a:worker", categories: ["implementation", "architecture"], allowed: [cA, cAH, cB] },
      { agent: "reviewer", profile: "a:reviewer", categories: ["review"], allowed: [cB] },
    ]);
    expect(base.ownerAllowed).toEqual([cA, cAH, cB]);
    expect(base.catalog).toEqual([cA, cAH, cB]);
    expect(base.availability).toEqual([
      { candidate: cA, state: "AVAILABLE" },
      { candidate: cAH, state: "AVAILABLE" },
      { candidate: cB, state: "AVAILABLE" },
    ]);
    expect(multi.requests.find((r) => r.id === "pinned")).toEqual({ id: "pinned", agent: "worker", category: "implementation", explicit: cB });
    expect(multi.requests.find((r) => r.id === "implementer")).toEqual({ id: "implementer", category: "implementation", allowFallback: true });
  });

  it("returns a deeply immutable snapshot", () => {
    const multi = ok(compile(standardRaw()));
    expect(Object.isFrozen(multi)).toBe(true);
    expect(Object.isFrozen(multi.base)).toBe(true);
    expect(Object.isFrozen(multi.base.registry.profiles[0]?.candidates)).toBe(true);
    expect(Object.isFrozen(multi.requests[0])).toBe(true);
    expect(() => (multi.base.nativeAgents as Set<string>).add("x")).toThrow();
    expect(() => (multi.nativeModels as Map<string, unknown>).set("x", A)).toThrow();
  });

  it("legacy RESTRICT semantics are unchanged (Agent Profile still restricts when IGNORE is absent)", () => {
    const multi = ok(compile(standardRaw()));
    const legacy: RequestInput = { ...multi.base };
    delete (legacy as { categoryAgentProfile?: unknown }).categoryAgentProfile;
    expect(resolveRequest({ ...legacy, agent: "worker", category: "architecture" })).toEqual({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
    expect(resolveRequest(single(multi, { agent: "worker", category: "architecture" }))).toEqual({ state: "CANDIDATE_ONLY", candidate: cAH });
  });
});

describe("compileConfig: shared Category (design 7.1 CANDIDATE_EXCLUDED)", () => {
  const sharedRaw = () => {
    const raw = standardRaw();
    return {
      ...raw,
      agents: { ...(raw["agents"] as object), reviewer: { model: "@fast", categories: ["review", "implementation"] } },
      requests: {
        workerImpl: { agent: "worker", category: "implementation" },
        reviewerImpl: { agent: "reviewer", category: "implementation" },
        reviewerPinA: { agent: "reviewer", category: "implementation", explicit: "provider-a/model-a" },
      },
      policy: {
        models: policyModels(),
        agents: {
          worker: { models: ["provider-a/model-a", "provider-a/model-a#high", "provider-b/model-b"], categories: ["implementation", "architecture"] },
          reviewer: { models: ["provider-b/model-b"], categories: ["review", "implementation"] },
        },
      },
    };
  };

  it("excludes disallowed candidates per Agent without rejecting the config or switching Agent", () => {
    const multi = ok(compile(sharedRaw()));
    expect(entry(multi, "workerImpl")).toMatchObject({ state: "CANDIDATE_ONLY", candidate: cA, nativeAgent: "worker" });
    expect(entry(multi, "reviewerImpl")).toMatchObject({ state: "CANDIDATE_ONLY", candidate: cB, nativeAgent: "reviewer" });
    expect(entry(multi, "reviewerPinA")).toMatchObject({ state: "UNAVAILABLE", reason: "UNAPPROVED", nativeAgent: "reviewer" });
  });

  it("removing b from Global Policy is a config-wide POLICY_REFERENCE_MISSING (no fake billingRef)", () => {
    const raw = sharedRaw();
    const withoutB: Record<string, { billingRef: string; availability: Availability }> = { ...policyModels() };
    delete withoutB["provider-b/model-b"];
    expect(reason(effective({ ...raw, policy: { ...raw.policy, models: withoutB } }))).toBe("POLICY_REFERENCE_MISSING");
  });

  it("Policy-allowed model unused by any chain and absent from catalog is excluded, not config-wide invalid", () => {
    const raw = standardRaw({
      policy: {
        models: { ...policyModels(), "provider-c/model-c": { billingRef: "subscription-c", availability: "AVAILABLE" } },
        agents: {
          worker: { models: ["provider-a/model-a", "provider-a/model-a#high", "provider-b/model-b", "provider-c/model-c"], categories: ["implementation", "architecture"] },
          reviewer: { models: ["provider-b/model-b"], categories: ["review"] },
        },
      },
    });
    const multi = ok(compile(raw, native({ catalog: [A] })));
    const has = (list: readonly { provider: string }[]): boolean => list.some((c) => c.provider === "provider-c");
    expect(has(multi.base.catalog)).toBe(false);
    expect(has(multi.base.agents.find((a) => a.agent === "worker")?.allowed ?? [])).toBe(false);
    expect(entry(multi, "agentOnly")).toMatchObject({ state: "CANDIDATE_ONLY", candidate: cA });
  });

  it("policy.agents ref truly absent from policy.models is still POLICY_REFERENCE_MISSING", () => {
    const cfg = ok(effective(standardRaw()));
    const broken: EffectiveConfig = {
      ...cfg,
      policy: { ...cfg.policy, agents: { ...cfg.policy.agents, worker: { models: ["provider-c/model-c"], categories: ["implementation"] } } },
    };
    expect(compileConfig(broken, native())).toEqual({ ok: false, reason: "POLICY_REFERENCE_MISSING", at: "policy.agents.worker.models" });
  });

  it("compile itself re-checks Policy references (defensive, never fabricates a candidate)", () => {
    const cfg = ok(effective(standardRaw()));
    const withoutB: Record<string, { billingRef: string; availability: Availability }> = { ...policyModels() };
    delete withoutB["provider-b/model-b"];
    const broken: EffectiveConfig = { ...cfg, policy: { ...cfg.policy, models: withoutB } };
    expect(reason(compileConfig(broken, native()))).toBe("POLICY_REFERENCE_MISSING");
  });
});

describe("compileConfig: CONFIG_WIDE_INVALID", () => {
  it("BASE_INVALID when a declared Agent / worker is not a Native Agent", () => {
    expect(reason(compile(standardRaw(), native({ nativeAgents: new Set(["worker"]) })))).toBe("BASE_INVALID");
  });

  it("a Native model ID containing '#' is not read as a variant separator (no false catalog match)", () => {
    const hashed = { provider: "provider-a", model: "model-a#high", enabled: true };
    const multi = ok(compile(standardRaw(), native({ catalog: [A, hashed, B] })));
    expect(multi.base.catalog).toEqual([cA, cB]);
    expect(entry(multi, "architect").state).toBe("UNAVAILABLE");
  });

  it("BASE_INVALID when the Native catalog snapshot is self-conflicting (duplicate entries)", () => {
    expect(reason(compile(standardRaw(), native({ catalog: [A, A, AH, B] })))).toBe("BASE_INVALID");
  });

  it("STRUCTURE_INVALID when a generated profile ID exceeds 256 characters", () => {
    const long = `w${"x".repeat(254)}`; // 255 chars; "a:" + 255 = 257
    const raw = standardRaw({
      agents: { [long]: { model: "@fast" } },
      categories: { review: { model: "@fast" } },
      requests: { r1: { agent: long } },
      policy: { models: policyModels(), agents: {} },
    });
    expect(reason(compile(raw, native({ nativeAgents: new Set([long]) })))).toBe("STRUCTURE_INVALID");
  });

  it("accepts a 254-character ID (256-character profile ID boundary)", () => {
    const id = `w${"x".repeat(253)}`;
    const raw = standardRaw({
      agents: { [id]: { model: "@fast" } },
      categories: { review: { model: "@fast" } },
      requests: { r1: { agent: id } },
      policy: { models: policyModels(), agents: { [id]: { models: ["provider-b/model-b"] } } },
    });
    const multi = ok(compile(raw, native({ nativeAgents: new Set([id]) })));
    expect(entry(multi, "r1")).toMatchObject({ state: "CANDIDATE_ONLY", candidate: cB });
  });
});

describe("compileConfig: REQUEST_UNAVAILABLE rows keep existing Resolver reasons", () => {
  const withRequests = (requests: Record<string, unknown>, over: Record<string, unknown> = {}) =>
    standardRaw({ requests, ...over });

  it("unknown Agent / Category IDs are kept on the request and diagnosed as UNKNOWN_REFERENCE", () => {
    const multi = ok(compile(withRequests({ nativeOnly: { agent: "build" }, noCat: { category: "nope" }, ok: { agent: "worker" } })));
    expect(entry(multi, "nativeOnly")).toMatchObject({ state: "UNAVAILABLE", reason: "UNKNOWN_REFERENCE" });
    expect(entry(multi, "noCat")).toMatchObject({ state: "UNAVAILABLE", reason: "UNKNOWN_REFERENCE" });
    expect(entry(multi, "ok")).toMatchObject({ state: "CANDIDATE_ONLY", candidate: cA });
  });

  it("Category-only without a worker is UNKNOWN_BINDING", () => {
    const raw = standardRaw();
    const multi = ok(compile({
      ...raw,
      categories: { ...(raw["categories"] as object), adhoc: { model: "@fast" } },
      requests: { r: { category: "adhoc" } },
    }));
    expect(entry(multi, "r")).toMatchObject({ state: "UNAVAILABLE", reason: "UNKNOWN_BINDING" });
  });

  it("Category outside the Agent-declared x Policy intersection is UNAPPROVED and no Binding is generated", () => {
    const raw = standardRaw();
    const multi = ok(compile({
      ...raw,
      requests: { r: { agent: "worker", category: "architecture" }, c: { category: "architecture" } },
      policy: { models: policyModels(), agents: { worker: { models: ["provider-a/model-a#high"], categories: ["implementation"] }, reviewer: { models: [] } } },
    }));
    expect(multi.base.registry.bindings.some((b) => b.category === "architecture")).toBe(false);
    expect(multi.base.allowedCategoryWorkerBindings.some((b) => b.categoryId === "architecture")).toBe(false);
    expect(entry(multi, "r")).toMatchObject({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
    expect(entry(multi, "c")).toMatchObject({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
  });

  it("explicit pin outside Agent.allowed is UNAPPROVED (no fallback to another candidate)", () => {
    const multi = ok(compile(standardRaw({
      requests: { pin: { agent: "worker", category: "implementation", explicit: "provider-b/model-b" } },
      policy: { models: policyModels(), agents: { worker: { models: ["provider-a/model-a"], categories: ["implementation", "architecture"] }, reviewer: { models: ["provider-b/model-b"], categories: ["review"] } } },
    })));
    expect(entry(multi, "pin")).toMatchObject({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
  });

  it("all candidates excluded (Agent allows none) is UNAPPROVED", () => {
    const multi = ok(compile(standardRaw({
      requests: { r: { category: "review" } },
      policy: { models: policyModels(), agents: { worker: { models: ["provider-a/model-a"], categories: ["implementation"] }, reviewer: { models: [], categories: ["review"] } } },
    })));
    expect(entry(multi, "r")).toMatchObject({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
  });

  it("known UNAVAILABLE explicit pin is NO_CANDIDATE", () => {
    const multi = ok(compile(standardRaw({
      requests: { pin: { agent: "worker", category: "implementation", explicit: "provider-b/model-b", allowFallback: true } },
      policy: { ...(standardRaw()["policy"] as object), models: policyModels({ b: "UNAVAILABLE" }) },
    })));
    expect(entry(multi, "pin")).toMatchObject({ state: "UNAVAILABLE", reason: "NO_CANDIDATE" });
  });
});

describe("compileConfig: availability vs exclusion (unknown_stops_even_with_fallback)", () => {
  const implRequest = { agent: "worker", category: "implementation" } as const;
  const compiledWith = (av: Partial<Record<"a" | "ah" | "b", Availability>>, snap: NativeSnapshot = native()) =>
    ok(compile(standardRaw({ policy: { ...(standardRaw()["policy"] as object), models: policyModels(av) } }), snap));

  it("UNKNOWN first candidate stops even with allowFallback; UNAVAILABLE falls back only when allowed", () => {
    const unknownFirstInput = single(compiledWith({ a: "UNKNOWN" }), { ...implRequest, allowFallback: true });
    const unavailableFirstAllowedFallbackInput = single(compiledWith({ a: "UNAVAILABLE" }), { ...implRequest, allowFallback: true });
    const unavailableFirstNoFallbackInput = single(compiledWith({ a: "UNAVAILABLE" }), implRequest);
    expect(resolveRequest(unknownFirstInput)).toEqual({ state: "UNAVAILABLE", reason: "UNKNOWN_AVAILABILITY" });
    expect(resolveRequest(unavailableFirstAllowedFallbackInput)).toMatchObject({ state: "CANDIDATE_ONLY", candidate: { model: "model-b" } });
    expect(resolveRequest(unavailableFirstNoFallbackInput)).toEqual({ state: "UNAVAILABLE", reason: "FALLBACK_DISABLED" });
  });

  it("first candidate outside catalog / disabled / explicit non-chat is excluded (b chosen without allowFallback)", () => {
    for (const catalog of [
      [AH, B],
      [{ ...A, enabled: false }, AH, B],
      [{ ...A, type: "embedding" }, AH, B],
    ]) {
      const multi = compiledWith({}, native({ catalog }));
      expect(multi.base.catalog).toEqual([cAH, cB]);
      expect(resolveRequest(single(multi, implRequest))).toEqual({ state: "CANDIDATE_ONLY", candidate: cB });
    }
  });

  it("unspecified type is treated as chat; explicit chat is accepted", () => {
    const multi = compiledWith({}, native({ catalog: [{ ...A }, { ...AH, type: "chat" }, B] }));
    expect(multi.base.catalog).toEqual([cA, cAH, cB]);
    expect(resolveRequest(single(multi, implRequest))).toEqual({ state: "CANDIDATE_ONLY", candidate: cA });
  });

  it("Native catalog variant must match exactly (unsupported variant excluded, never mapped to base model)", () => {
    const multi = compiledWith({}, native({ catalog: [A, B, { ...A, variant: "low" }] }));
    expect(multi.base.catalog).toEqual([cA, cB]);
    expect(entry(multi, "architect")).toMatchObject({ state: "UNAVAILABLE", reason: "UNAPPROVED" });
  });

  it("Native catalog entries absent from Global Policy are not added", () => {
    const multi = compiledWith({}, native({ catalog: [A, AH, B, { provider: "provider-z", model: "model-z" }] }));
    expect(multi.base.catalog).toEqual([cA, cAH, cB]);
    expect(multi.base.ownerAllowed).toEqual([cA, cAH, cB]);
  });

  it("variant_and_billing_are_exact: changing a pin's variant or billingRef is UNAVAILABLE", () => {
    const multi = compiledWith({});
    expect(resolveRequest(single(multi, { ...implRequest, explicit: cB }))).toEqual({ state: "CANDIDATE_ONLY", candidate: cB });
    expect(resolveRequest(single(multi, { ...implRequest, explicit: { ...cB, variant: "high" } }))).toMatchObject({ state: "UNAVAILABLE" });
    expect(resolveRequest(single(multi, { ...implRequest, explicit: { ...cB, billingRef: "subscription-x" } }))).toMatchObject({ state: "UNAVAILABLE" });
  });
});
