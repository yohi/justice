import { describe, expect, it } from "vitest";
import { markerLine } from "../../src/core/model-preset/format";
import { validateRegistry } from "../../src/core/model-preset/registry-validate";
import { PRESET_MAX_CHARS, type PresetDefinition } from "../../src/core/model-preset/types";

const make = (over: Partial<PresetDefinition> = {}): PresetDefinition => ({
  id: "preset-a",
  revision: "r1",
  match: { exact: [{ providerID: "anthropic", id: "claude-x" }] },
  text: "body",
  sources: [{ url: "https://example.com", referencedAt: "2026-12-01" }],
  evidence: "model-specific",
  ...over,
});

describe("validateRegistry", () => {
  it("accepts a valid two-preset registry", () => {
    const b = make({ id: "preset-b", match: { family: [{ providerID: "openai", id: "gpt" }] } });
    expect(validateRegistry([make(), b])).toEqual({ ok: true });
  });

  it("rejects duplicate preset id", () => {
    const b = make({ match: { exact: [{ providerID: "x", id: "y" }] } });
    expect(validateRegistry([make(), b])).toEqual({ ok: false, error: "DUPLICATE_ID" });
  });

  it("rejects the same exact identity in two presets", () => {
    const b = make({ id: "preset-b" });
    expect(validateRegistry([make(), b])).toEqual({ ok: false, error: "DUPLICATE_EXACT" });
  });

  it("allows same providerID/id with different variants", () => {
    const a = make({ match: { exact: [{ providerID: "p", id: "m", variant: "v1" }] } });
    const b = make({ id: "preset-b", match: { exact: [{ providerID: "p", id: "m", variant: "v2" }] } });
    expect(validateRegistry([a, b])).toEqual({ ok: true });
  });

  it("rejects the same family identity in two presets", () => {
    const a = make({ match: { family: [{ providerID: "p", id: "f" }] } });
    const b = make({ id: "preset-b", match: { family: [{ providerID: "p", id: "f" }] } });
    expect(validateRegistry([a, b])).toEqual({ ok: false, error: "DUPLICATE_FAMILY" });
  });

  it("rejects text whose marker+body exceeds 1500 chars", () => {
    const base = make();
    const overhead = markerLine(base).length + 1;
    const ok = make({ text: "a".repeat(PRESET_MAX_CHARS - overhead) });
    const bad = make({ text: "a".repeat(PRESET_MAX_CHARS - overhead + 1) });
    expect(validateRegistry([ok])).toEqual({ ok: true });
    expect(validateRegistry([bad])).toEqual({ ok: false, error: "TEXT_TOO_LONG" });
  });

  it("rejects ids outside s4IdSchema", () => {
    const cases: PresetDefinition[] = [
      make({ id: " bad" }),
      make({ id: "a".repeat(257) }),
      make({ match: { exact: [{ providerID: "", id: "m" }] } }),
      make({ match: { exact: [{ providerID: "p", id: "m", variant: "" }] } }),
      make({ revision: " r" }),
      make({ match: { family: [{ providerID: "p", id: "" }] } }),
    ];
    for (const c of cases) {
      expect(validateRegistry([c])).toEqual({ ok: false, error: "INVALID_ID" });
    }
  });

  it("rejects a preset with neither exact nor family entries", () => {
    expect(validateRegistry([make({ match: {} })])).toEqual({ ok: false, error: "EMPTY_MATCH" });
    expect(validateRegistry([make({ match: { exact: [], family: [] } })])).toEqual({ ok: false, error: "EMPTY_MATCH" });
  });
});
