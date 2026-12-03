import { describe, expect, it } from "vitest";
import { resolveConfig, type ConcreteModel, type ParseConcrete } from "../../src/core/s4-model-config/resolve-config";
import { parseLayer, type ConfigResult, type RawLayer } from "../../src/core/s4-model-config/schema";
import { Model } from "@opencode/plugin";
import { createPublicParseConcrete } from "../../src/runtime/s4-model-config/model-ref";
import type { LoadedConfig } from "../../src/runtime/s4-model-config/loader";

const parseConcreteRef = createPublicParseConcrete(Model);

const bad = (): ConfigResult<never> => ({ ok: false, reason: "INVALID_MODEL_REF" });
/** Fixed test-only parser (not a substitute proof of the real Native adapter). */
const parseFixtureRef: ParseConcrete = (ref) => {
  const slash = ref.indexOf("/");
  const hash = ref.indexOf("#");
  if (slash <= 0) return bad();
  const provider = ref.slice(0, slash);
  const model = ref.slice(slash + 1, hash === -1 ? undefined : hash);
  const variant = hash === -1 ? undefined : ref.slice(hash + 1);
  if (!model) return bad();
  return { ok: true, value: variant === undefined ? { provider: provider as string, model: model as string } : { provider: provider as string, model: model as string, variant } };
};

const A = { provider: "provider-a", model: "model-a" };
const B = { provider: "provider-b", model: "model-b" };
const policyModels = {
  "provider-a/model-a": { billingRef: "s-a", availability: "AVAILABLE" },
  "provider-a/model-a#high": { billingRef: "s-a", availability: "AVAILABLE" },
  "provider-b/model-b": { billingRef: "s-b", availability: "AVAILABLE" },
  "provider-c/model-c": { billingRef: "s-c", availability: "AVAILABLE" },
};
const requests = { r1: { agent: "worker" } };

const mk = (raw: Record<string, unknown>, scope: "global" | "project" = "global"): RawLayer => {
  const r = parseLayer({ schemaVersion: 1, ...raw }, scope);
  if (!r.ok) throw new Error(`fixture invalid: ${r.reason} ${r.at ?? ""}`);
  return r.value;
};
const modern = (global?: RawLayer, project?: RawLayer): Extract<LoadedConfig, { kind: "modern" }> => ({
  kind: "modern",
  ...(global ? { global } : {}),
  ...(project ? { project } : {}),
  revision: "rev",
  globalRevision: "g",
  projectRevision: "p",
});
const base = (extra: Record<string, unknown> = {}) => ({
  modelAliases: { coding: { models: ["provider-a/model-a", "provider-b/model-b"] }, fast: { model: "provider-b/model-b" } },
  agents: { worker: { model: "@coding", categories: ["implementation"] } },
  categories: { implementation: { model: "@coding", agent: "worker" } },
  requests,
  policy: { models: policyModels },
  ...extra,
});
const ok = <T>(r: ConfigResult<T>): T => {
  if (!r.ok) throw new Error(`expected ok, got ${r.reason} ${r.at ?? ""}`);
  return r.value;
};
const reason = (r: ConfigResult<unknown>) => (r.ok ? "OK" : r.reason);

describe("resolveConfig profile/merge", () => {
  const economyFixture = modern(
    mk(base({ activeProfile: "economy", profiles: { economy: { modelAliases: { coding: { model: "@fast" } } } } })),
  );
  it("profile_replaces_chain_and_rejects_policy", () => {
    expect(resolveConfig(economyFixture, parseFixtureRef)).toMatchObject({ ok: true, value: { profile: "economy" } });
    const v = ok(resolveConfig(economyFixture, parseFixtureRef));
    expect(v.aliases.get("coding")).toEqual([B]);
    expect(JSON.stringify(v.aliases.get("coding"))).not.toContain("model-a");
    expect(v.agents.get("worker")?.candidates).toEqual([B]);
    // Project / Profile policy rejected at schema level.
    expect(parseLayer({ schemaVersion: 1, policy: {} }, "project").ok).toBe(false);
    expect(parseLayer({ schemaVersion: 1, profiles: { x: { policy: {} } } }, "global").ok).toBe(false);
  });

  it("project replaces whole chain definition (no concat)", () => {
    const v = ok(resolveConfig(modern(mk(base()), mk({ modelAliases: { coding: { models: ["provider-b/model-b"] } } }, "project")), parseFixtureRef));
    expect(v.aliases.get("coding")).toEqual([B]);
    expect(v.source.aliases.get("coding")?.layer).toBe("project");
    expect(v.source.aliases.get("fast")?.layer).toBe("global");
  });

  it("project activeProfile wins; profile map entries replaced whole", () => {
    const g = mk(base({ activeProfile: "standard", profiles: { cheap: { modelAliases: { coding: { model: "@fast" } }, agents: { worker: { model: "@fast" } } } } }));
    const p = mk({ activeProfile: "cheap", profiles: { cheap: { modelAliases: { coding: { model: "provider-a/model-a" } } } } }, "project");
    const v = ok(resolveConfig(modern(g, p), parseFixtureRef));
    expect(v.profile).toBe("cheap");
    expect(v.source.profileLayer).toBe("project");
    expect(v.aliases.get("coding")).toEqual([A]);
    // global cheap.agents override is gone (whole profile replaced) -> agent still @coding -> [A]
    expect(v.agents.get("worker")?.candidates).toEqual([A]);
    expect(v.source.aliases.get("coding")?.layer).toBe("profile");
  });

  it("standard may be omitted (implicit empty) or explicitly defined; unknown profile rejected", () => {
    expect(ok(resolveConfig(modern(mk(base())), parseFixtureRef)).source.profileLayer).toBe("implicit");
    const explicit = ok(resolveConfig(modern(mk(base({ profiles: { standard: { modelAliases: { fast: { model: "provider-a/model-a" } } } } }))), parseFixtureRef));
    expect(explicit.source.profileLayer).toBe("global");
    expect(explicit.aliases.get("fast")).toEqual([A]);
    expect(reason(resolveConfig(modern(mk(base({ activeProfile: "nope" }))), parseFixtureRef))).toBe("UNKNOWN_PROFILE");
  });

  it("profile cannot change requests/policy/activeProfile (schema rejects)", () => {
    for (const k of ["requests", "policy", "activeProfile"]) {
      expect(parseLayer({ schemaVersion: 1, profiles: { x: { [k]: {} } } }, "global").ok).toBe(false);
    }
  });

  it("merges requests across layers by whole-definition replacement", () => {
    const v = ok(resolveConfig(modern(mk(base({ requests: { r1: { agent: "worker", allowFallback: true }, r2: { category: "implementation" } } })), mk({ requests: { r1: { agent: "worker" } } }, "project")), parseFixtureRef));
    expect(v.requests.get("r1")).toEqual({ agent: "worker" });
    expect([...v.requests.keys()]).toEqual(["r1", "r2"]);
  });
});

describe("requests count", () => {
  const withRequests = (n: number | undefined) =>
    modern(mk(base({ requests: n === undefined ? undefined : Object.fromEntries(Array.from({ length: n }, (_, i) => [`r${i}`, { agent: "worker" }])) })));
  it("omitted/empty -> INVALID_SCHEMA", () => {
    const noReq: Record<string, unknown> = { ...base() };
    delete noReq["requests"];
    expect(reason(resolveConfig(modern(mk(noReq)), parseFixtureRef))).toBe("INVALID_SCHEMA");
    expect(reason(resolveConfig(withRequests(0), parseFixtureRef))).toBe("INVALID_SCHEMA");
  });
  it("1 and 16 succeed with no auto-generation or truncation; 17 -> LIMIT_EXCEEDED", () => {
    expect(ok(resolveConfig(withRequests(1), parseFixtureRef)).requests.size).toBe(1);
    expect(ok(resolveConfig(withRequests(16), parseFixtureRef)).requests.size).toBe(16);
    // 17 only reachable by layer merge (single layers cap at 16 in schema)
    const g = mk(base({ requests: Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`r${i}`, { agent: "worker" }])) }));
    const p = mk({ requests: { extra: { agent: "worker" } } }, "project");
    const r = resolveConfig(modern(g, p), parseFixtureRef);
    expect(reason(r)).toBe("LIMIT_EXCEEDED");
  });
  it("unknown request agent/category IDs are retained for the Resolver", () => {
    const v = ok(resolveConfig(modern(mk(base({ requests: { x: { agent: "ghost", category: "ghost-cat" } } }))), parseFixtureRef));
    expect(v.requests.get("x")).toEqual({ agent: "ghost", category: "ghost-cat" });
  });
});

describe("alias expansion", () => {
  const only = (aliases: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    modern(mk({ modelAliases: aliases, requests, policy: { models: policyModels }, ...extra }));

  it("expands nested [ @chain, c ] to [a,b,c] left to right", () => {
    const v = ok(resolveConfig(only({ chain: { models: ["provider-a/model-a", "provider-b/model-b"] }, outer: { models: ["@chain", "provider-c/model-c"] } }), parseFixtureRef));
    expect(v.aliases.get("outer")).toEqual([A, B, { provider: "provider-c", model: "model-c" }]);
    expect(v.source.aliases.get("outer")?.aliasRefs).toEqual(["chain"]);
  });
  it("rejects cycles (including unused aliases), unknown alias, self cycle", () => {
    const cyclicAliasFixture = only({ x: { model: "@y" }, y: { model: "@x" } });
    expect(resolveConfig(cyclicAliasFixture, parseFixtureRef).ok).toBe(false);
    expect(reason(resolveConfig(cyclicAliasFixture, parseFixtureRef))).toBe("ALIAS_CYCLE");
    expect(reason(resolveConfig(only({ s: { models: ["@s"] } }), parseFixtureRef))).toBe("ALIAS_CYCLE");
    expect(reason(resolveConfig(only({ u: { model: "@missing" } }), parseFixtureRef))).toBe("UNKNOWN_ALIAS");
  });
  it("rejects duplicate expanded candidates and direct+alias duplicates", () => {
    const duplicateExpandedCandidateFixture = only({ c: { models: ["provider-a/model-a"] }, d: { models: ["@c", "provider-a/model-a"] } });
    expect(resolveConfig(duplicateExpandedCandidateFixture, parseFixtureRef).ok).toBe(false);
    expect(reason(resolveConfig(duplicateExpandedCandidateFixture, parseFixtureRef))).toBe("DUPLICATE_CANDIDATE");
    expect(reason(resolveConfig(only({ c: { models: ["provider-a/model-a", { model: "provider-a/model-a" }] } }), parseFixtureRef))).toBe("DUPLICATE_CANDIDATE");
  });
  it("variant: same-value double spec ok, conflict rejected, single alias override ok, multi alias override rejected", () => {
    expect(ok(resolveConfig(only({ v: { model: "provider-a/model-a#high", variant: "high" } }), parseFixtureRef)).aliases.get("v")).toEqual([{ ...A, variant: "high" }]);
    expect(reason(resolveConfig(only({ v: { model: "provider-a/model-a#high", variant: "low" } }), parseFixtureRef))).toBe("INVALID_MODEL_REF");
    const single = only({ one: { model: "provider-a/model-a" }, v: { model: "@one", variant: "high" } });
    expect(ok(resolveConfig(single, parseFixtureRef)).aliases.get("v")).toEqual([{ ...A, variant: "high" }]);
    expect(reason(resolveConfig(only({ many: { models: ["provider-a/model-a", "provider-b/model-b"] }, v: { model: "@many", variant: "high" } }), parseFixtureRef))).toBe("INVALID_MODEL_REF");
  });
  it("delegates parsing; parse failure is not guessed as another model", () => {
    const seen: string[] = [];
    const strict: ParseConcrete = (ref) => {
      seen.push(ref);
      return parseFixtureRef(ref);
    };
    expect(reason(resolveConfig(only({ a: { model: "not-a-ref" } }), strict))).toBe("INVALID_MODEL_REF");
    expect(seen).toEqual(["not-a-ref"]);
    const throwing: ParseConcrete = () => {
      throw new Error("boom");
    };
    expect(reason(resolveConfig(only({ a: { model: "provider-a/model-a" } }), throwing))).toBe("INVALID_MODEL_REF");
  });
  it("works with the real concrete adapter and p/org/model#high", () => {
    const v = ok(resolveConfig(modern(mk({ modelAliases: { a: { model: "p/org/model#high" } }, requests, policy: { models: { "p/org/model#high": { billingRef: "b", availability: "AVAILABLE" } } } })), parseConcreteRef));
    expect(v.aliases.get("a")).toEqual([{ provider: "p", model: "org/model", variant: "high" }]);
  });
});

describe("limits", () => {
  const chain = (n: number) => ({ models: Array.from({ length: n }, (_, i) => `p/m${i}`) });
  const pol = (n: number) => ({ models: Object.fromEntries(Array.from({ length: n }, (_, i) => [`p/m${i}`, { billingRef: "b", availability: "AVAILABLE" }])) });
  it("chain 16 ok / 17 via nesting LIMIT_EXCEEDED", () => {
    const g = (aliases: Record<string, unknown>) => modern(mk({ modelAliases: aliases, requests, policy: pol(20) }));
    expect(ok(resolveConfig(g({ a: chain(16) }), parseFixtureRef)).aliases.get("a")?.length).toBe(16);
    expect(reason(resolveConfig(g({ a: chain(16), b: { models: ["@a", "p/m16"] } }), parseFixtureRef))).toBe("LIMIT_EXCEEDED");
  });
  it("total expansion 1024 ok / 1025 LIMIT_EXCEEDED, reuse counted", () => {
    const aliases = Object.fromEntries(Array.from({ length: 64 }, (_, i) => [`a${i}`, chain(16)]));
    const full = modern(mk({ modelAliases: aliases, requests, policy: pol(16) }));
    expect(ok(resolveConfig(full, parseFixtureRef)).aliases.size).toBe(64);
    const over = modern(mk({ modelAliases: aliases, agents: { w: { model: "p/m0" } }, requests, policy: pol(16) }));
    expect(reason(resolveConfig(over, parseFixtureRef))).toBe("LIMIT_EXCEEDED");
    // memoized reuse still counts: 63 aliases (1008) + two agents reusing @a0 (16 each) = 1040
    const small = Object.fromEntries(Array.from({ length: 63 }, (_, i) => [`a${i}`, chain(16)]));
    const reuse = modern(mk({ modelAliases: small, agents: { w1: { model: "@a0" }, w2: { model: "@a0" } }, requests, policy: pol(16) }));
    expect(reason(resolveConfig(reuse, parseFixtureRef))).toBe("LIMIT_EXCEEDED");
  });
  it("64 ok / 65 LIMIT_EXCEEDED for alias/agent/category/profile (merged)", () => {
    const ids = (n: number, v: unknown) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, v]));
    const a = { model: "provider-a/model-a" };
    const run = (field: "modelAliases" | "agents" | "categories" | "profiles", n: number) => {
      const g = mk({ requests, policy: { models: policyModels }, [field]: ids(n === 65 ? 64 : n, field === "profiles" ? {} : a) });
      const p = n === 65 ? mk({ [field]: { extra: field === "profiles" ? {} : a } }, "project") : undefined;
      return resolveConfig(modern(g, p), parseFixtureRef);
    };
    for (const f of ["modelAliases", "agents", "categories", "profiles"] as const) {
      expect(run(f, 64).ok).toBe(true);
      expect(reason(run(f, 65))).toBe("LIMIT_EXCEEDED");
    }
  });
});

describe("structure and policy references", () => {
  it("non-empty chains guaranteed; agent/category/policy declaration refs", () => {
    expect(reason(resolveConfig(modern(mk(base({ agents: { worker: { model: "@coding", categories: ["ghost"] } } }))), parseFixtureRef))).toBe("STRUCTURE_INVALID");
    expect(reason(resolveConfig(modern(mk(base({ categories: { implementation: { model: "@coding", agent: "ghost" } } }))), parseFixtureRef))).toBe("STRUCTURE_INVALID");
    expect(reason(resolveConfig(modern(mk(base({ policy: { models: policyModels, agents: { worker: { models: ["provider-a/model-a"], categories: ["ghost"] } } } }))), parseFixtureRef))).toBe("STRUCTURE_INVALID");
  });
  it("candidate missing from policy.models -> POLICY_REFERENCE_MISSING; policy.agents models checked", () => {
    expect(reason(resolveConfig(modern(mk(base({ policy: { models: { "provider-a/model-a": policyModels["provider-a/model-a"] } } }))), parseFixtureRef))).toBe("POLICY_REFERENCE_MISSING");
    expect(reason(resolveConfig(modern(mk(base({ policy: { models: policyModels, agents: { worker: { models: ["provider-x/model-x"] } } } }))), parseFixtureRef))).toBe("POLICY_REFERENCE_MISSING");
    expect(ok(resolveConfig(modern(mk(base({ policy: { models: policyModels, agents: { worker: { models: ["provider-a/model-a"], categories: ["implementation"] } } } }))), parseFixtureRef)).policy.agents?.worker?.models).toEqual(["provider-a/model-a"]);
  });
  it("explicit must be a single concrete candidate present in policy", () => {
    const ex = (explicit: unknown) => modern(mk(base({ requests: { r1: { agent: "worker", explicit } } })));
    expect(ok(resolveConfig(ex("provider-b/model-b"), parseFixtureRef)).requests.get("r1")?.explicit).toEqual(B);
    expect(ok(resolveConfig(ex("@fast"), parseFixtureRef)).requests.get("r1")?.explicit).toEqual(B);
    expect(reason(resolveConfig(ex("@coding"), parseFixtureRef))).toBe("INVALID_MODEL_REF");
    expect(reason(resolveConfig(ex("provider-x/model-x"), parseFixtureRef))).toBe("POLICY_REFERENCE_MISSING");
    expect(reason(resolveConfig(ex("@ghost"), parseFixtureRef))).toBe("UNKNOWN_ALIAS");
  });
  it("source projection keeps layer and alias provenance", () => {
    const v = ok(resolveConfig(modern(mk(base())), parseFixtureRef));
    expect(v.source.agents.get("worker")).toEqual({ layer: "global", aliasRefs: ["coding"] });
    expect(v.source.categories.get("implementation")?.aliasRefs).toEqual(["coding"]);
  });
});

describe("immutability", () => {
  it("does not mutate input and exposes immutable results", () => {
    const g = mk(base({ activeProfile: "economy", profiles: { economy: { modelAliases: { coding: { model: "@fast" } } } } }));
    const input = modern(g);
    const before = JSON.stringify(input);
    const v = ok(resolveConfig(input, parseFixtureRef));
    expect(JSON.stringify(input)).toBe(before);
    expect(Object.isFrozen(v)).toBe(true);
    expect(Object.isFrozen(v.policy)).toBe(true);
    expect(Object.isFrozen(v.aliases.get("coding"))).toBe(true);
    expect(() => (v.aliases as Map<string, readonly ConcreteModel[]>).set("x", [])).toThrow();
    expect(() => (v.requests as Map<string, unknown>).delete("r1")).toThrow();
    expect(() => (v.source.aliases as Map<string, unknown>).clear()).toThrow();
    expect(() => {
      (v.policy as { models?: unknown }).models = {};
    }).toThrow();
    // result does not alias input policy object
    expect(v.policy).not.toBe(g.policy);
  });
});
