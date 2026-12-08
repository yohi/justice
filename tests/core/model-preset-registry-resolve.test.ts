import { describe, expect, it } from "vitest";
import { formatPresetText, measure, scanForCandidate } from "../../src/core/model-preset/format";
import { BUILTIN_PRESETS } from "../../src/core/model-preset/registry";
import { resolvePreset } from "../../src/core/model-preset/resolve";
import { PRESET_MAX_CHARS } from "../../src/core/model-preset/types";

const none = { disabled: new Set<string>() };
const presetFor = (id: string): string => {
  const r = resolvePreset({ providerID: "x", id }, BUILTIN_PRESETS, none);
  return r.state === "CANDIDATE" ? r.preset.id : r.state;
};

describe("builtin registry resolution (provider-independent)", () => {
  it("the same model id selects the same preset for different, unregistered or missing providers", () => {
    for (const providerID of ["openai", "ollama-cloud", "opencode-go", "never-heard-of-it", undefined]) {
      expect(resolvePreset({ providerID, id: "kimi-k2.7-code" }, BUILTIN_PRESETS, none)).toMatchObject({
        state: "CANDIDATE",
        preset: { id: "kimi-k2.7-code" },
        matchBasis: "FAMILY",
      });
    }
  });

  it("each registered model id resolves, with any variant", () => {
    const expected: Record<string, string> = {
      "gpt-6-luna": "gpt-6",
      "gpt-6.2-sol": "gpt-6.2-sol",
      "kimi-k2.7-code": "kimi-k2.7-code",
      "glm-5.3-flash": "glm-5.3-flash",
      "deepseek-v4.1-flash": "deepseek-v4.1-flash",
    };
    for (const [id, preset] of Object.entries(expected)) {
      for (const variant of [undefined, "default", "high"]) {
        expect(resolvePreset({ providerID: "p", id, variant }, BUILTIN_PRESETS, none)).toMatchObject({
          state: "CANDIDATE",
          preset: { id: preset },
        });
      }
    }
  });

  it("similar-only, other-generation and unknown ids do not match", () => {
    for (const id of ["gpt-6.2-sol-fast", "GPT-6.2-SOL", "gpt-6", "gpt-6-luna-fast", "glm-5.3", "sonnet", "opus", "model-a"]) {
      expect(presetFor(id)).toBe("NO_MATCH");
    }
  });

  it("a disabled preset is not applied and does not fall back", () => {
    expect(
      resolvePreset({ id: "gpt-6.2-sol" }, BUILTIN_PRESETS, { disabled: new Set(["gpt-6.2-sol"]) }),
    ).toMatchObject({ state: "PRESET_DISABLED", presetId: "gpt-6.2-sol" });
  });

  it("every builtin preset fits the cap; CRLF is measured by length and UTF-8 bytes", () => {
    for (const def of BUILTIN_PRESETS) {
      const text = formatPresetText(def);
      expect(text.length).toBeLessThanOrEqual(PRESET_MAX_CHARS);
      expect(measure(text).addedChars).toBe(text.length);
    }
    expect(measure("a\r\nb")).toEqual({ addedChars: 4, addedBytes: 4 });
  });

  it("recognises its own pushed part as SAME on the next call", () => {
    const def = BUILTIN_PRESETS[0]!;
    expect(scanForCandidate([{ type: "text", text: formatPresetText(def) }], def).kind).toBe("SAME");
    expect(scanForCandidate([{ type: "text", text: "host line" }], def).kind).toBe("NONE");
  });
});
