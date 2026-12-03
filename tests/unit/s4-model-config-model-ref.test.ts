import { describe, expect, it } from "vitest";
import { Model } from "@opencode/plugin";
import { createPublicParseConcrete, parseConcreteRefBounded, resolveVariant } from "../../src/runtime/s4-model-config/model-ref";

const parseConcreteRef = createPublicParseConcrete(Model);

const accepted: ReadonlyArray<readonly [string, { provider: string; model: string; variant?: string }]> = [
  ["p/m", { provider: "p", model: "m" }],
  ["p/org/model#high", { provider: "p", model: "org/model", variant: "high" }],
  ["provider-a/model-a", { provider: "provider-a", model: "model-a" }],
];
const rejected = ["p/m#", "p/m#v#x", "p#/m", "/m", "p/", "p", "", "p/#v", "p/ m", "p/m#v w"];

describe.each([
  ["public Model.Ref.parse path", parseConcreteRef],
  ["bounded adapter", parseConcreteRefBounded],
])("%s", (_name, parse) => {
  it.each(accepted)("accepts %s", (ref, expected) => {
    expect(parse(ref)).toEqual({ ok: true, value: expected });
  });
  it.each(rejected)("rejects %j", (ref) => {
    const r = parse(ref);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("INVALID_MODEL_REF");
  });
  it("rejects oversize segments beyond s4IdSchema", () => {
    expect(parse(`p/${"a".repeat(257)}`).ok).toBe(false);
    expect(parse(`${"a".repeat(257)}/m`).ok).toBe(false);
    expect(parse(`p/m#${"a".repeat(257)}`).ok).toBe(false);
  });
});

describe("public path parity", () => {
  it("Model.Ref.parse is available and agrees with the bounded adapter", () => {
    expect(typeof Model.Ref.parse).toBe("function");
    for (const ref of [...accepted.map(([r]) => r), ...rejected]) {
      expect(parseConcreteRef(ref).ok).toBe(parseConcreteRefBounded(ref).ok);
    }
  });
});

describe("resolveVariant", () => {
  it("accepts equal or single sources, rejects conflicts", () => {
    expect(resolveVariant(undefined, undefined)).toEqual({ ok: true, value: undefined });
    expect(resolveVariant("high", undefined)).toEqual({ ok: true, value: "high" });
    expect(resolveVariant(undefined, "high")).toEqual({ ok: true, value: "high" });
    expect(resolveVariant("high", "high")).toEqual({ ok: true, value: "high" });
    const r = resolveVariant("high", "low");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("INVALID_MODEL_REF");
  });
});
