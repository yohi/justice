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

const A = def("A", { exact: [{ id: "m1", variant: "high" }], family: [{ id: "m2" }] });
const B = def("B", { exact: [{ id: "m2" }] });
const registry: PresetRegistry = [A, B];
const none = { disabled: new Set<string>() };

describe("resolvePreset", () => {
  it("exact variant match", () => {
    expect(resolvePreset({ id: "m1", variant: "high" }, registry, none)).toEqual({
      state: "CANDIDATE",
      preset: A,
      matchBasis: "EXACT",
    });
  });

  it("exact entry without variant does not match a variant request", () => {
    expect(resolvePreset({ id: "m1" }, registry, none)).toEqual({ state: "NO_MATCH" });
    expect(resolvePreset({ id: "m2", variant: "x" }, registry, none)).toEqual({
      state: "CANDIDATE",
      preset: A,
      matchBasis: "FAMILY",
    });
  });

  it("exact beats family across presets", () => {
    expect(resolvePreset({ id: "m2" }, registry, none)).toEqual({
      state: "CANDIDATE",
      preset: B,
      matchBasis: "EXACT",
    });
  });

  it("case-sensitive, no normalization", () => {
    expect(resolvePreset({ id: "M1", variant: "high" }, registry, none).state).toBe("NO_MATCH");
    expect(resolvePreset({ id: " m1", variant: "high" }, registry, none).state).toBe(
      "IDENTITY_UNAVAILABLE",
    );
  });

  it("provider id is not a selection criterion", () => {
    for (const providerID of ["p", "q", "unregistered", undefined, 1, ""]) {
      expect(resolvePreset({ providerID, id: "m1", variant: "high" }, registry, none)).toEqual({
        state: "CANDIDATE",
        preset: A,
        matchBasis: "EXACT",
      });
    }
    expect(resolvePreset({ id: "m2", variant: "x" }, registry, none).state).toBe("CANDIDATE");
  });

  it("similar model ids do not match", () => {
    for (const id of ["m1-fast", "m", "prefix-m1", "m1 ", "M2", "m2.1"]) {
      expect(resolvePreset({ providerID: "p", id, variant: "high" }, registry, none).state).not.toBe("CANDIDATE");
    }
  });

  it("treats empty variant as unavailable identity", () => {
    expect(resolvePreset({ id: "m1", variant: "" }, registry, none).state).toBe(
      "IDENTITY_UNAVAILABLE",
    );
  });

  it("missing or malformed ref", () => {
    for (const ref of [undefined, null, "x", {}, { providerID: "p" }, { id: 1 }]) {
      expect(resolvePreset(ref, registry, none).state).toBe("IDENTITY_UNAVAILABLE");
    }
  });

  it("disabled winner does not fall back", () => {
    expect(resolvePreset({ id: "m2" }, registry, { disabled: new Set(["B"]) })).toEqual({
      state: "PRESET_DISABLED",
      presetId: "B",
      matchBasis: "EXACT",
    });
  });

  it("same-tier ambiguity via invalid fixture", () => {
    const dup = def("C", { exact: [{ id: "m2" }] });
    expect(resolvePreset({ id: "m2" }, [B, dup], none).state).toBe("AMBIGUOUS");
    const f1 = def("D", { family: [{ id: "z" }] });
    const f2 = def("E", { family: [{ id: "z" }] });
    expect(resolvePreset({ id: "z" }, [f1, f2], none).state).toBe("AMBIGUOUS");
  });
});
