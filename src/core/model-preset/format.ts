import type { PresetDefinition } from "./types";

export function markerLine(def: Pick<PresetDefinition, "id" | "revision">): string {
  return `[justice-model-preset id=${def.id} rev=${def.revision}]`;
}

export function formatPresetText(def: Pick<PresetDefinition, "id" | "revision" | "text">): string {
  return `${markerLine(def)}\n${def.text}`;
}
