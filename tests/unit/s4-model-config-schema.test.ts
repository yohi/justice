import { describe, expect, it } from "vitest";
import { parseLayer } from "../../src/core/s4-model-config/schema";

const base = { schemaVersion: 1 };
const reason = (input: unknown, scope: "global" | "project" = "global") => {
  const r = parseLayer(input, scope);
  return r.ok ? "OK" : r.reason;
};

describe("parseLayer", () => {
  it("accepts a minimal and a full global layer", () => {
    expect(parseLayer(base, "global").ok).toBe(true);
    const full = {
      schemaVersion: 1,
      activeProfile: "standard",
      modelAliases: {
        coding: { models: ["a/m1", { model: "b/m2", variant: "high" }] },
        fast: { model: "b/m2" },
        reasoning: { model: "a/m1", variant: "high" },
      },
      agents: { worker: { model: "@coding", categories: ["implementation"] } },
      categories: { implementation: { model: "@coding", agent: "worker" } },
      requests: { implementer: { category: "implementation", allowFallback: true } },
      profiles: { standard: {}, economy: { modelAliases: { coding: { model: "@fast" } } } },
      policy: {
        models: { "a/m1": { billingRef: "sub-a", availability: "AVAILABLE" } },
        agents: { worker: { models: ["a/m1"], categories: ["implementation"] } },
      },
    };
    const r = parseLayer(full, "global");
    expect(r.ok).toBe(true);
  });

  it("rejects unknown version, unknown field", () => {
    expect(reason({ schemaVersion: 2 })).toBe("INVALID_SCHEMA");
    expect(reason({ ...base, extra: 1 })).toBe("INVALID_SCHEMA");
    expect(reason({})).toBe("INVALID_SCHEMA");
    expect(reason("x")).toBe("INVALID_SCHEMA");
    expect(reason(null)).toBe("INVALID_SCHEMA");
    expect(reason([])).toBe("INVALID_SCHEMA");
  });

  it("rejects project policy, allows global policy", () => {
    expect(parseLayer({ schemaVersion: 1, policy: {} }, "project").ok).toBe(false);
    expect(parseLayer({ schemaVersion: 1, policy: {} }, "global").ok).toBe(true);
  });

  it("rejects policy/requests/profile nesting inside a profile", () => {
    expect(reason({ ...base, profiles: { p: { policy: {} } } })).toBe("INVALID_SCHEMA");
    expect(reason({ ...base, profiles: { p: { requests: {} } } })).toBe("INVALID_SCHEMA");
    expect(reason({ ...base, profiles: { p: { profiles: {} } } })).toBe("INVALID_SCHEMA");
    expect(reason({ ...base, profiles: { p: { activeProfile: "x" } } })).toBe("INVALID_SCHEMA");
  });

  it("rejects model and models together, empty chain, bad shapes", () => {
    expect(reason({ ...base, modelAliases: { a: { model: "p/m", models: ["p/m"] } } })).toBe("INVALID_SCHEMA");
    expect(reason({ ...base, modelAliases: { a: { models: [] } } })).toBe("INVALID_SCHEMA");
    expect(reason({ ...base, modelAliases: { a: {} } })).toBe("INVALID_SCHEMA");
    expect(reason({ ...base, modelAliases: { a: { models: ["p/m"], variant: "x" } } })).toBe("INVALID_SCHEMA");
    expect(reason({ ...base, modelAliases: { a: { model: 1 } } })).toBe("INVALID_SCHEMA");
    expect(reason({ ...base, requests: { r: {} } })).toBe("INVALID_SCHEMA");
    expect(reason({ ...base, requests: { r: { category: "c", allowFallback: "yes" } } })).toBe("INVALID_SCHEMA");
    expect(reason({ ...base, modelAliases: { "bad key!": { model: "p/m" } } })).toBe("INVALID_SCHEMA");
  });

  it("allows omitted or empty requests per layer", () => {
    expect(parseLayer({ ...base, requests: {} }, "project").ok).toBe(true);
    expect(parseLayer(base, "project").ok).toBe(true);
  });

  it("rejects reserved keys anywhere", () => {
    const proto = JSON.parse('{"schemaVersion":1,"modelAliases":{"__proto__":{"model":"p/m"}}}');
    expect(reason(proto)).toBe("RESERVED_KEY");
    expect(reason(JSON.parse('{"schemaVersion":1,"constructor":1}'))).toBe("RESERVED_KEY");
    expect(reason(JSON.parse('{"schemaVersion":1,"agents":{"prototype":{}}}'))).toBe("RESERVED_KEY");
  });

  it("enforces depth 32 (root=1)", () => {
    const nest = (n: number): unknown => {
      let v: unknown = 0;
      for (let i = 0; i < n - 1; i += 1) v = [v];
      return v;
    };
    // root object + (n-1) arrays, placed under an unknown field => depth only matters, not schema
    const mk = (depth: number) => ({ schemaVersion: 1, x: nest(depth) });
    expect(reason(mk(32))).toBe("INVALID_SCHEMA"); // depth ok, unknown field
    expect(reason(mk(33))).toBe("LIMIT_EXCEEDED");
  });

  it("enforces count limits", () => {
    const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`a${i}`, { model: "p/m" }]));
    expect(parseLayer({ ...base, modelAliases: many(64) }, "global").ok).toBe(true);
    expect(reason({ ...base, modelAliases: many(65) })).toBe("LIMIT_EXCEEDED");
    const chain = (n: number) => Array.from({ length: n }, (_, i) => `p/m${i}`);
    expect(parseLayer({ ...base, modelAliases: { a: { models: chain(16) } } }, "global").ok).toBe(true);
    expect(reason({ ...base, modelAliases: { a: { models: chain(17) } } })).toBe("LIMIT_EXCEEDED");
    const reqs = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`r${i}`, { category: "c" }]));
    expect(parseLayer({ ...base, requests: reqs(16) }, "global").ok).toBe(true);
    expect(reason({ ...base, requests: reqs(17) })).toBe("LIMIT_EXCEEDED");
    expect(reason({ ...base, profiles: many(65) })).toBe("LIMIT_EXCEEDED");
  });

  it("does not echo raw values in results", () => {
    const r = parseLayer({ ...base, secret: "/home/u/key" }, "global");
    expect(JSON.stringify(r)).not.toContain("/home/u/key");
  });
});
