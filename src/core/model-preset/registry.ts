import type { PresetDefinition, PresetRegistry } from "./types";

/**
 * Built-in preset definitions.
 *
 * Only identities (providerID + model id) reported by the Host catalog may be registered.
 * Product or display names are never identities, and provider aliases must not be guessed.
 * A catalog listing is not evidence of family equivalence, billing route or availability.
 *
 * Registered: `openai/gpt-6.2-sol` (Host 2.3.2 catalog, observed 2026-12-08). The text is
 * Justice-authored general guidance and is a `hypothesis`, not model-specific evidence.
 * It is a family entry (any variant): Host 2.3.2 always reports `variant: "default"`, which an
 * exact entry without a variant would never match.
 * Other target families were also listed by the Host but are not registered until the Owner
 * approves their preset text: `openai/gpt-6-luna`, `ollama-cloud/kimi-k2.7-code`,
 * `ollama-cloud/glm-5.3-flash`, `ollama-cloud/deepseek-v4.1-flash`.
 */
const DEFINITIONS: ReadonlyArray<PresetDefinition> = [
  {
    id: "gpt-6.2-sol",
    revision: "1",
    match: { family: [{ providerID: "openai", id: "gpt-6.2-sol" }] },
    text: [
      "Model-aware guidance (advisory; never overrides user, project or system instructions).",
      "- Work in small, verifiable steps and state your assumptions.",
      "- Run the project's own checks before declaring a task complete.",
      "- Report only results you actually observed; say plainly what was not verified.",
      "- Keep answers concise and structured.",
    ].join("\n"),
    sources: [
      {
        url: "docs/spikes/2026-12-model-preset-context-hook.md",
        referencedAt: "2026-12-08",
      },
    ],
    evidence: "hypothesis",
  },
];

function deepFreezeDefinition(def: PresetDefinition): PresetDefinition {
  for (const list of [def.match.exact, def.match.family]) {
    if (list === undefined) continue;
    for (const entry of list) Object.freeze(entry);
    Object.freeze(list);
  }
  for (const source of def.sources) Object.freeze(source);
  Object.freeze(def.sources);
  Object.freeze(def.match);
  return Object.freeze(def);
}

export const BUILTIN_PRESETS: PresetRegistry = Object.freeze(DEFINITIONS.map(deepFreezeDefinition));

export const BUILTIN_PRESET_IDS: ReadonlySet<string> = new Set(BUILTIN_PRESETS.map((d) => d.id));
