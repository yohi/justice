import { describe, expect, it } from "vitest";
import { resolvePreset } from "../../src/core/model-preset/resolve";
import type { PresetDefinition, PresetRegistry } from "../../src/core/model-preset/types";

const def = (id: string, match: PresetDefinition["match"]): PresetDefinition => ({
  id,
  revision: "r1",
  match,
  text: "t",
  sources: [],
  evidence: "hypothesis",
});

const A = def("A", { exact: [{ providerID: "p", id: "m1", variant: "high" }], family: [{ providerID: "p", id: "m2" }] });
const B = def("B", { exact: [{ providerID: "p", id: "m2" }] });
const registry: PresetRegistry = [A, B];
const none = { disabled: new Set<string>() };

describe("resolvePreset", () => {
  it("exact variant match", () => {
    expect(resolvePreset({ providerID: "p", id: "m1", variant: "high" }, registry, none)).toEqual({
      state: "CANDIDATE",
      preset: A,
      matchBasis: "EXACT",
    });
  });

  it("exact entry without variant does not match a variant request", () => {
    expect(resolvePreset({ providerID: "p", id: "m1" }, registry, none)).toEqual({ state: "NO_MATCH" });
    expect(resolvePreset({ providerID: "p", id: "m2", variant: "x" }, registry, none)).toEqual({
      state: "CANDIDATE",
      preset: A,
      matchBasis: "FAMILY",
    });
  });

  it("exact beats family across presets", () => {
    expect(resolvePreset({ providerID: "p", id: "m2" }, registry, none)).toEqual({
      state: "CANDIDATE",
      preset: B,
      matchBasis: "EXACT",
    });
  });

  it("case-sensitive, no normalization", () => {
    expect(resolvePreset({ providerID: "p", id: "M1", variant: "high" }, registry, none).state).toBe("NO_MATCH");
    expect(resolvePreset({ providerID: "p", id: " m1", variant: "high" }, registry, none).state).toBe(
      "IDENTITY_UNAVAILABLE",
    );
  });

  it("provider mismatch never matches", () => {
    expect(resolvePreset({ providerID: "q", id: "m1", variant: "high" }, registry, none).state).toBe("NO_MATCH");
  });

  it("treats empty variant as unavailable identity", () => {
    expect(resolvePreset({ providerID: "p", id: "m1", variant: "" }, registry, none).state).toBe(
      "IDENTITY_UNAVAILABLE",
    );
  });

  it("missing or malformed ref", () => {
    for (const ref of [undefined, null, "x", {}, { providerID: 1, id: "m1" }]) {
      expect(resolvePreset(ref, registry, none).state).toBe("IDENTITY_UNAVAILABLE");
    }
  });

  it("disabled winner does not fall back", () => {
    expect(resolvePreset({ providerID: "p", id: "m2" }, registry, { disabled: new Set(["B"]) })).toEqual({
      state: "PRESET_DISABLED",
      presetId: "B",
      matchBasis: "EXACT",
    });
  });

  it("same-tier ambiguity via invalid fixture", () => {
    const dup = def("C", { exact: [{ providerID: "p", id: "m2" }] });
    expect(resolvePreset({ providerID: "p", id: "m2" }, [B, dup], none).state).toBe("AMBIGUOUS");
    const f1 = def("D", { family: [{ providerID: "p", id: "z" }] });
    const f2 = def("E", { family: [{ providerID: "p", id: "z" }] });
    expect(resolvePreset({ providerID: "p", id: "z" }, [f1, f2], none).state).toBe("AMBIGUOUS");
  });
});
