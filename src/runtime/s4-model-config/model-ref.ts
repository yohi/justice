import { s4IdSchema } from "../../core/s4-registry";
import type { ConfigResult } from "../../core/s4-model-config/schema";
import type { ConcreteModel, ParseConcrete } from "../../core/s4-model-config/resolve-config";

const invalid = (): ConfigResult<never> => Object.freeze({ ok: false as const, reason: "INVALID_MODEL_REF" as const });

const within = (v: string | undefined): boolean => v === undefined || s4IdSchema.safeParse(v).success;

function toConcrete(provider: string, model: string, variant: string | undefined): ConfigResult<ConcreteModel> {
  if (!within(provider) || !within(model) || !within(variant)) return invalid();
  const value: ConcreteModel = Object.freeze(variant === undefined ? { provider, model } : { provider, model, variant });
  return Object.freeze({ ok: true as const, value });
}

/** Structural view of the public `Model` export of the fixed host plugin API (`Model.Ref.parse`). */
export type PublicModelApi = Readonly<{ Ref: Readonly<{ parse(ref: string): unknown }> }>;

/** Primary path: public `Model.Ref.parse` of the fixed host plugin API (never the indirect schema package). */
export function createPublicParseConcrete(model: PublicModelApi): ParseConcrete {
  return (ref) => {
    try {
      const parsed = model.Ref.parse(ref) as { providerID?: unknown; id?: unknown; variant?: unknown } | null;
      if (parsed === null || typeof parsed !== "object") return invalid();
      return toConcrete(String(parsed.providerID), String(parsed.id), parsed.variant === undefined ? undefined : String(parsed.variant));
    } catch {
      return invalid();
    }
  };
}

const isModelApi = (value: unknown): value is PublicModelApi => {
  const ref = (value as { Ref?: { parse?: unknown } } | null)?.Ref;
  return typeof ref?.parse === "function";
};

/**
 * Loads the public parser lazily so the plugin never fails to load when `@opencode/plugin` is
 * absent at runtime (the bundle keeps it external). Any failure falls back to the bounded adapter.
 */
export async function loadParseConcrete(
  importer: () => Promise<unknown> = () => import("@opencode/plugin"),
): Promise<ParseConcrete> {
  try {
    const module = await importer();
    const model = (module as { Model?: unknown } | null)?.Model;
    if (isModelApi(model)) return createPublicParseConcrete(model);
  } catch {
    /* fall through to the bounded adapter */
  }
  return parseConcreteRefBounded;
}

/**
 * Bounded fallback matching fixed-version rules (first "/" = provider boundary, then first "#" = variant boundary).
 * Used only if the public path is unavailable; same expected results as {@link createPublicParseConcrete}.
 */
export const parseConcreteRefBounded: ParseConcrete = (ref) => {
  const providerEnd = ref.indexOf("/");
  if (providerEnd <= 0) return invalid();
  const provider = ref.slice(0, providerEnd);
  const variantStart = ref.indexOf("#", providerEnd + 1);
  const model = ref.slice(providerEnd + 1, variantStart === -1 ? undefined : variantStart);
  const variant = variantStart === -1 ? undefined : ref.slice(variantStart + 1);
  if (!model || provider.includes("#") || (variant !== undefined && (!variant || variant.includes("#")))) return invalid();
  return toConcrete(provider, model, variant);
};

/** Combine an explicit variant (object form) with a `#variant` suffix: equal or single is fine, conflict rejected. */
export function resolveVariant(
  explicit: string | undefined,
  fromRef: string | undefined,
): ConfigResult<string | undefined> {
  if (explicit !== undefined && fromRef !== undefined && explicit !== fromRef) return invalid();
  return Object.freeze({ ok: true as const, value: explicit ?? fromRef });
}
