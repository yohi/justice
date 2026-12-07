import { s4IdSchema } from "../s4-registry";
import type { Identity, PresetDefinition, PresetRegistry } from "./types";

export type ResolveConfig = Readonly<{ disabled: ReadonlySet<string> }>;
export type Resolution =
  | Readonly<{ state: "CANDIDATE"; preset: PresetDefinition; matchBasis: "EXACT" | "FAMILY" }>
  | Readonly<{ state: "NO_MATCH" | "AMBIGUOUS" | "IDENTITY_UNAVAILABLE" }>
  | Readonly<{ state: "PRESET_DISABLED"; presetId: string; matchBasis: "EXACT" | "FAMILY" }>;

const validId = (value: unknown): value is string => s4IdSchema.safeParse(value).success;

function toIdentity(ref: unknown): Identity | undefined {
  if (typeof ref !== "object" || ref === null) return undefined;
  const r = ref as Record<string, unknown>;
  if (!validId(r.providerID) || !validId(r.id)) return undefined;
  if (r.variant === undefined) return Object.freeze({ providerID: r.providerID, id: r.id });
  if (!validId(r.variant)) return undefined;
  return Object.freeze({ providerID: r.providerID, id: r.id, variant: r.variant });
}

const UNAVAILABLE: Resolution = Object.freeze({ state: "IDENTITY_UNAVAILABLE" });
const NO_MATCH: Resolution = Object.freeze({ state: "NO_MATCH" });
const AMBIGUOUS: Resolution = Object.freeze({ state: "AMBIGUOUS" });

export function resolvePreset(ref: unknown, registry: PresetRegistry, config: ResolveConfig): Resolution {
  try {
    const identity = toIdentity(ref);
    if (identity === undefined) return UNAVAILABLE;

    const exact = registry.filter((p) =>
      (p.match.exact ?? []).some(
        (e) => e.providerID === identity.providerID && e.id === identity.id && e.variant === identity.variant,
      ),
    );
    let matchBasis: "EXACT" | "FAMILY" = "EXACT";
    let hits = exact;
    if (exact.length === 0) {
      matchBasis = "FAMILY";
      hits = registry.filter((p) =>
        (p.match.family ?? []).some((f) => f.providerID === identity.providerID && f.id === identity.id),
      );
    }
    const preset = hits[0];
    if (preset === undefined) return NO_MATCH;
    if (hits.length > 1) return AMBIGUOUS;
    if (config.disabled.has(preset.id)) {
      return Object.freeze({ state: "PRESET_DISABLED", presetId: preset.id, matchBasis });
    }
    return Object.freeze({ state: "CANDIDATE", preset, matchBasis });
  } catch {
    return UNAVAILABLE;
  }
}
