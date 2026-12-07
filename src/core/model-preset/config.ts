import * as z from "zod/v4";
import { s4IdSchema } from "../s4-registry";

export const PRESET_DISABLED_MAX = 64;

export type PresetConfig =
  | Readonly<{ state: "DISABLED" }>
  | Readonly<{ state: "CONFIG_INVALID" }>
  | Readonly<{ state: "ENABLED"; disabled: ReadonlySet<string>; unknownDisabled: ReadonlyArray<string> }>;

const presetConfigSchema = z.strictObject({
  enabled: z.boolean(),
  disabled: z.array(s4IdSchema).max(PRESET_DISABLED_MAX).optional(),
});

const DISABLED: PresetConfig = Object.freeze({ state: "DISABLED" });
const CONFIG_INVALID: PresetConfig = Object.freeze({ state: "CONFIG_INVALID" });

/** Parses the `options.presets` plugin option. Never throws. */
export function parsePresetConfig(raw: unknown, knownIds: ReadonlySet<string>): PresetConfig {
  if (raw === undefined) return DISABLED;
  try {
    const parsed = presetConfigSchema.safeParse(raw);
    if (!parsed.success) return CONFIG_INVALID;
    if (!parsed.data.enabled) return DISABLED;
    const ids = parsed.data.disabled ?? [];
    const disabled = new Set<string>(ids);
    const unknownDisabled = Object.freeze([...disabled].filter((id) => !knownIds.has(id)));
    return Object.freeze({ state: "ENABLED", disabled, unknownDisabled });
  } catch {
    return CONFIG_INVALID;
  }
}
