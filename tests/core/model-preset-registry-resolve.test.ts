import { describe, expect, it } from "vitest";
import { formatPresetText, measure, scanForCandidate } from "../../src/core/model-preset/format";
import { BUILTIN_PRESETS } from "../../src/core/model-preset/registry";
import { resolvePreset } from "../../src/core/model-preset/resolve";
import { PRESET_MAX_CHARS } from "../../src/core/model-preset/types";

const none = { disabled: new Set<string>() };

describe("builtin registry resolution", () => {
  it("resolves the confirmed identity, with and without a variant", () => {
    for (const ref of [
      { providerID: "openai", id: "gpt-6.2-sol" },
      { providerID: "openai", id: "gpt-6.2-sol", variant: "default" },
      { providerID: "openai", id: "gpt-6.2-sol", variant: "high" },
    ]) {
      expect(resolvePreset(ref, BUILTIN_PRESETS, none).state).toBe("CANDIDATE");
    }
  });

  it("does not match near-miss identities", () => {
    for (const ref of [
      { providerID: "openai", id: "gpt-6.2-sol-fast" },
      { providerID: "openai", id: "GPT-6.2-SOL" },
      { providerID: "ollama-cloud", id: "gpt-6.2-sol" },
      { providerID: "mock", id: "model-a" },
    ]) {
      expect(resolvePreset(ref, BUILTIN_PRESETS, none).state).toBe("NO_MATCH");
    }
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
