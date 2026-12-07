import type { PresetDefinition, PresetRegistry } from "./types";

/**
 * Built-in preset definitions.
 *
 * Only identities (providerID + model id) that were confirmed from a repo-local
 * source may be registered. Product or display names are never identities, and
 * provider aliases must not be guessed. Families whose Host-reported IDs could not
 * be confirmed offline (gpt-6, gpt-6.2-sol, claude, kimi-k2.7-code,
 * glm-5.3-flash, deepseek-v4.1-flash) are intentionally omitted until confirmed.
 */
const DEFINITIONS: ReadonlyArray<PresetDefinition> = [];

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
