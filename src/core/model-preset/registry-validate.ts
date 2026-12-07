import { s4IdSchema } from "../s4-registry";
import { formatPresetText } from "./format";
import {
  PRESET_MAX_CHARS,
  type PresetDefinition,
  type PresetRegistry,
  type RegistryValidation,
} from "./types";

const validId = (value: string): boolean => s4IdSchema.safeParse(value).success;

function hasInvalidId(def: PresetDefinition): boolean {
  if (!validId(def.id) || !validId(def.revision)) return true;
  for (const e of def.match.exact ?? []) {
    if (!validId(e.providerID) || !validId(e.id)) return true;
    if (e.variant !== undefined && !validId(e.variant)) return true;
  }
  for (const f of def.match.family ?? []) {
    if (!validId(f.providerID) || !validId(f.id)) return true;
  }
  return false;
}

const key = (...parts: ReadonlyArray<string>): string => JSON.stringify(parts);

export function validateRegistry(registry: PresetRegistry): RegistryValidation {
  const ids = new Set<string>();
  const exacts = new Set<string>();
  const families = new Set<string>();

  for (const def of registry) {
    if (hasInvalidId(def)) return { ok: false, error: "INVALID_ID" };
    if ((def.match.exact?.length ?? 0) + (def.match.family?.length ?? 0) === 0) {
      return { ok: false, error: "EMPTY_MATCH" };
    }
    if (ids.has(def.id)) return { ok: false, error: "DUPLICATE_ID" };
    ids.add(def.id);
    if (formatPresetText(def).length > PRESET_MAX_CHARS) {
      return { ok: false, error: "TEXT_TOO_LONG" };
    }
    for (const e of def.match.exact ?? []) {
      const k = key(e.providerID, e.id, e.variant ?? "\u0000none");
      if (exacts.has(k)) return { ok: false, error: "DUPLICATE_EXACT" };
      exacts.add(k);
    }
    for (const f of def.match.family ?? []) {
      const k = key(f.providerID, f.id);
      if (families.has(k)) return { ok: false, error: "DUPLICATE_FAMILY" };
      families.add(k);
    }
  }
  return { ok: true };
}
