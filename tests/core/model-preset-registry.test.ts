import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { formatPresetText } from "../../src/core/model-preset/format";
import { BUILTIN_PRESET_IDS, BUILTIN_PRESETS } from "../../src/core/model-preset/registry";
import { validateRegistry } from "../../src/core/model-preset/registry-validate";

describe("builtin model preset registry", () => {
  it("builtin registry validates", () => {
    expect(validateRegistry(BUILTIN_PRESETS)).toEqual({ ok: true });
  });

  it("every preset has at least one source with referencedAt 2026-12-07 or later", () => {
    for (const def of BUILTIN_PRESETS) {
      expect(def.sources.length).toBeGreaterThan(0);
      expect(def.sources.some((s) => s.referencedAt >= "2026-12-07")).toBe(true);
      expect(def.revision).toBe("2");
    }
  });

  it("registry is deep-frozen", () => {
    expect(Object.isFrozen(BUILTIN_PRESETS)).toBe(true);
    for (const def of BUILTIN_PRESETS) {
      expect(Object.isFrozen(def)).toBe(true);
      expect(Object.isFrozen(def.match)).toBe(true);
      expect(Object.isFrozen(def.sources)).toBe(true);
      for (const list of [def.match.exact, def.match.family]) {
        if (list === undefined) continue;
        expect(Object.isFrozen(list)).toBe(true);
        for (const entry of list) expect(Object.isFrozen(entry)).toBe(true);
      }
      for (const s of def.sources) expect(Object.isFrozen(s)).toBe(true);
    }
  });

  it("ids match BUILTIN_PRESET_IDS", () => {
    expect([...BUILTIN_PRESET_IDS].sort()).toEqual(BUILTIN_PRESETS.map((d) => d.id).sort());
    expect(BUILTIN_PRESET_IDS.size).toBe(BUILTIN_PRESETS.length);
  });
});

describe("preset text and revision stay in sync", () => {
  // If a preset text (marker line + body) changes, bump its revision and update this table together.
  const PINNED: ReadonlyArray<readonly [string, string, string]> = [
    ["gpt-6", "2", "d55cc535cf69ca901643456f7eb7c7f465fc16a01ad4fa9e547f23e959293dd3"],
    ["gpt-6.2-sol", "2", "7c83d4133eafd75d1426b4a9c0ea4b6817712d155f408cdc3802e36f40f8d7d5"],
    ["kimi-k2.7-code", "2", "cf58a86184cbf5275fe013768836ca2499eaa4c6577a06108fe490d97b1aa63b"],
    ["glm-5.3-flash", "2", "c175b4dc1b4897ce6b7fee9d88d45dd627467e83f4fe52edbcdf095b9b70fef1"],
    ["deepseek-v4.1-flash", "2", "495ce6d932d9c367e2ff34869cbeb6cc50ed5ac9ec7bb5053bd5c25b4ad4922b"],
  ];

  it("pins the SHA-256 of formatPresetText per preset id and revision", () => {
    const actual = BUILTIN_PRESETS.map((d) => [
      d.id,
      d.revision,
      createHash("sha256").update(formatPresetText(d)).digest("hex"),
    ]);
    expect(actual).toEqual(PINNED.map((p) => [...p]));
  });
});

describe("builtin registry contents (Host-confirmed model ids)", () => {
  it("texts are substantively different and every evidence is hypothesis", () => {
    const texts = new Set(BUILTIN_PRESETS.map((d) => d.text));
    expect(texts.size).toBe(BUILTIN_PRESETS.length);
    for (const d of BUILTIN_PRESETS) expect(d.evidence).toBe("hypothesis");
  });

  it("registers exactly the five approved family mappings", () => {
    const mappings = BUILTIN_PRESETS.map((d) => [
      d.id,
      d.match.exact ?? [],
      (d.match.family ?? []).map((f) => f.id),
    ]);
    expect(mappings).toEqual([
      ["gpt-6", [], ["gpt-6-luna"]],
      ["gpt-6.2-sol", [], ["gpt-6.2-sol"]],
      ["kimi-k2.7-code", [], ["kimi-k2.7-code"]],
      ["glm-5.3-flash", [], ["glm-5.3-flash"]],
      ["deepseek-v4.1-flash", [], ["deepseek-v4.1-flash"]],
    ]);
  });
});
