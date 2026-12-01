import { describe, expect, it } from "vitest";
import { buildRegistry, validateRegistry, type RegistryInput } from "../../src/core/s4-registry";

const empty: RegistryInput = { categories: [], profiles: [], bindings: [], workers: [] };
const candidate = { provider: "fixture", model: "m1", billingRef: "budget" };
const base: RegistryInput = {
  categories: [{ id: "review", profile: "p", enabled: true }],
  profiles: [{ id: "p", enabled: true, candidates: [candidate] }],
  bindings: [{ agent: "reviewer", category: "review", nativeAgent: "reviewer" }],
  workers: [{ category: "review", nativeAgent: "reviewer" }],
};
const agents = new Set(["reviewer"]);

describe("S4 registry", () => {
  it("rejects duplicate categories", () => {
    const c = { id: "review", profile: "p", enabled: true };
    const r = validateRegistry({ ...empty, categories: [c, c] }, agents);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toContain("DUPLICATE");
  });
  it("merges explicit user definitions without modifying input", () => {
    const before = structuredClone(base);
    const user: RegistryInput = { ...empty, categories: [{ id: "review", profile: "p", enabled: false }] };
    const result = buildRegistry(base, user, agents);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.categories[0]?.enabled).toBe(false);
    expect(base).toEqual(before);
  });
  it("rejects unknown references and empty chains", () => {
    const result = validateRegistry({ ...base, profiles: [{ id: "other", enabled: true, candidates: [] }] }, agents);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toEqual(expect.arrayContaining(["UNKNOWN_REFERENCE", "INVALID"]));
  });
  it("rejects an invalid native agent snapshot without throwing", () => {
    const result = validateRegistry(base, null as unknown as ReadonlySet<string>);
    expect(result).toEqual({ ok: false, errors: ["INVALID"] });
  });
  it("rejects duplicate candidate identities inside a layer even if overridden", () => {
    const invalid: RegistryInput = {
      ...base, profiles: [{ id: "p", enabled: true, candidates: [candidate, candidate] }],
    };
    const user: RegistryInput = { ...empty, profiles: base.profiles };
    expect(buildRegistry(invalid, user, agents)).toEqual({ ok: false, errors: ["DUPLICATE"] });
  });
  it("returns a deeply immutable registry result", () => {
    const result = validateRegistry(base, agents);
    expect(Object.isFrozen(result)).toBe(true);
    if (result.ok) {
      expect(Object.isFrozen(result.value)).toBe(true);
      expect(Object.isFrozen(result.value.profiles[0]?.candidates[0])).toBe(true);
    }
  });
  it("rejects an invalid profile in the standard layer even if a user replaces it", () => {
    const invalid = { ...base, profiles: [{ id: "p", enabled: true, candidates: [] }] };
    expect(buildRegistry(invalid, { ...empty, profiles: base.profiles }, agents))
      .toEqual({ ok: false, errors: ["INVALID"] });
  });
  it("replaces the candidate chain as a whole without inheriting old candidates", () => {
    const replacement = { provider: "fixture", model: "m2", billingRef: "budget" };
    const result = buildRegistry(base, { ...empty, profiles: [{ id: "p", enabled: true, candidates: [replacement] }] }, agents);
    expect(result.ok && result.value.profiles[0]?.candidates).toEqual([replacement]);
  });
  it("rejects invalid references in the standard layer instead of hiding them by replacement", () => {
    const invalid = { ...base, categories: [{ id: "review", profile: "missing", enabled: true }] };
    expect(buildRegistry(invalid, { ...empty, categories: base.categories }, agents))
      .toEqual({ ok: false, errors: ["UNKNOWN_REFERENCE"] });
  });
  it("rejects an attempt to merge owner policy through a user definition", () => {
    const bad = { ...empty, ownerAllowed: [candidate] } as unknown as RegistryInput;
    expect(buildRegistry(base, bad, agents)).toEqual({ ok: false, errors: ["INVALID"] });
  });
  it("rejects partial profile overrides instead of deep merging", () => {
    const bad = { ...empty, profiles: [{ id: "p", enabled: false }] } as unknown as RegistryInput;
    expect(buildRegistry(base, bad, agents)).toEqual({ ok: false, errors: ["INVALID"] });
  });
});
