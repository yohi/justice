import { describe, expect, it } from "vitest";
import { PRESET_DISABLED_MAX, parsePresetConfig } from "../../src/core/model-preset/config";

const known: ReadonlySet<string> = new Set(["a", "b"]);

describe("parsePresetConfig", () => {
  it("absent -> DISABLED", () => {
    expect(parsePresetConfig(undefined, known)).toEqual({ state: "DISABLED" });
  });

  it("enabled false -> DISABLED", () => {
    expect(parsePresetConfig({ enabled: false }, known)).toEqual({ state: "DISABLED" });
  });

  it("enabled true -> ENABLED with empty sets", () => {
    const r = parsePresetConfig({ enabled: true }, known);
    expect(r.state).toBe("ENABLED");
    if (r.state === "ENABLED") {
      expect(r.disabled.size).toBe(0);
      expect(r.unknownDisabled).toEqual([]);
    }
  });

  it("strict keys and shapes", () => {
    expect(parsePresetConfig({ enabled: true, extra: 1 }, known)).toEqual({ state: "CONFIG_INVALID" });
    expect(parsePresetConfig({ enabled: "yes" }, known)).toEqual({ state: "CONFIG_INVALID" });
    expect(parsePresetConfig(null, known)).toEqual({ state: "CONFIG_INVALID" });
    expect(parsePresetConfig([], known)).toEqual({ state: "CONFIG_INVALID" });
    expect(parsePresetConfig({}, known)).toEqual({ state: "CONFIG_INVALID" });
  });

  it("rejects oversized disabled list", () => {
    const ok = Array.from({ length: PRESET_DISABLED_MAX }, (_, i) => `id${i}`);
    expect(parsePresetConfig({ enabled: true, disabled: ok }, known).state).toBe("ENABLED");
    const big = Array.from({ length: PRESET_DISABLED_MAX + 1 }, (_, i) => `id${i}`);
    expect(parsePresetConfig({ enabled: true, disabled: big }, known)).toEqual({ state: "CONFIG_INVALID" });
    const huge = Array.from({ length: 10_000 }, (_, i) => `id${i}`);
    expect(parsePresetConfig({ enabled: true, disabled: huge }, known)).toEqual({ state: "CONFIG_INVALID" });
  });

  it("rejects non-string and invalid-id items", () => {
    expect(parsePresetConfig({ enabled: true, disabled: [1] }, known)).toEqual({ state: "CONFIG_INVALID" });
    expect(parsePresetConfig({ enabled: true, disabled: ["bad id!"] }, known)).toEqual({ state: "CONFIG_INVALID" });
    expect(parsePresetConfig({ enabled: true, disabled: "a" }, known)).toEqual({ state: "CONFIG_INVALID" });
  });

  it("unknown disabled ids are reported, not fatal; result is frozen", () => {
    const r = parsePresetConfig({ enabled: true, disabled: ["a", "nope", "nope"] }, known);
    expect(r.state).toBe("ENABLED");
    if (r.state === "ENABLED") {
      expect(r.unknownDisabled).toEqual(["nope"]);
      expect(r.disabled.has("a")).toBe(true);
      expect(Object.isFrozen(r)).toBe(true);
      expect(Object.isFrozen(r.unknownDisabled)).toBe(true);
    }
  });

  it("never throws on hostile input", () => {
    const hostile = new Proxy({}, {
      get(): never {
        throw new Error("boom");
      },
      ownKeys(): never {
        throw new Error("boom");
      },
    });
    expect(parsePresetConfig(hostile, known)).toEqual({ state: "CONFIG_INVALID" });
  });
});
