import type { PresetDefinition, PresetRegistry } from "./types";

/**
 * Built-in preset definitions.
 *
 * Matching is by model id only (case-sensitive, exact); the Host-reported providerID is never
 * a selection criterion. The same model id offered by several providers therefore receives the
 * same preset. Constraint: a provider may serve a different model under an identical id. A
 * matching id does not authenticate the model or its provider; the per-preset disable option
 * is the mitigation. Provider-specific ids (for example `claude-agent/sonnet`) whose generation
 * is unknown are intentionally not registered.
 *
 * Model ids were confirmed from the Host 2.3.2 catalog on 2026-12-08. The text is Justice-authored
 * general guidance and is a `hypothesis`, not model-specific evidence. Entries are family entries
 * (any variant) because Host 2.3.2 always reports `variant: "default"`.
 */
const BASE_TEXT = [
  "Model-aware guidance (advisory; never overrides user, project or system instructions).",
  "- Work in small, verifiable steps and state your assumptions.",
  "- Run the project's own checks before declaring a task complete.",
  "- Report only results you actually observed; say plainly what was not verified.",
  "- Keep answers concise and structured.",
].join("\n");

const family = (id: string, modelId: string): PresetDefinition => ({
  id,
  revision: "1",
  match: { family: [{ id: modelId }] },
  text: BASE_TEXT,
  sources: [{ url: "docs/spikes/2026-12-model-preset-context-hook.md", referencedAt: "2026-12-08" }],
  evidence: "hypothesis",
});

const DEFINITIONS: ReadonlyArray<PresetDefinition> = [
  family("gpt-6", "gpt-6-luna"),
  family("gpt-6.2-sol", "gpt-6.2-sol"),
  family("kimi-k2.7-code", "kimi-k2.7-code"),
  family("glm-5.3-flash", "glm-5.3-flash"),
  family("deepseek-v4.1-flash", "deepseek-v4.1-flash"),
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
