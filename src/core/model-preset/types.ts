export const PRESET_MAX_CHARS = 1500;

/**
 * Provider-independent model identity. The Host-reported providerID is never a selection criterion.
 * A matching id does not authenticate the model or its provider.
 */
export type Identity = Readonly<{ id: string; variant?: string }>;
export type FamilyIdentity = Readonly<{ id: string }>;
export type PresetSource = Readonly<{ url: string; referencedAt: string; revision?: string }>;

export type PresetDefinition = Readonly<{
  id: string;
  revision: string;
  match: Readonly<{
    exact?: ReadonlyArray<Identity>;
    family?: ReadonlyArray<FamilyIdentity>;
  }>;
  text: string;
  sources: ReadonlyArray<PresetSource>;
  evidence: "model-specific" | "family" | "hypothesis";
}>;

export type PresetRegistry = ReadonlyArray<PresetDefinition>;

export type RegistryValidation = Readonly<
  | { ok: true }
  | {
      ok: false;
      error:
        | "DUPLICATE_ID"
        | "DUPLICATE_EXACT"
        | "DUPLICATE_FAMILY"
        | "TEXT_TOO_LONG"
        | "INVALID_ID"
        | "EMPTY_MATCH";
    }
>;
