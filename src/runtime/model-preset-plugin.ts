import { parsePresetConfig } from "../core/model-preset/config";
import { formatPresetText, measure, scanForCandidate, scanResidual } from "../core/model-preset/format";
import { BUILTIN_PRESETS, BUILTIN_PRESET_IDS } from "../core/model-preset/registry";
import { validateRegistry } from "../core/model-preset/registry-validate";
import { resolvePreset } from "../core/model-preset/resolve";
import type { PresetRegistry } from "../core/model-preset/types";

/** Phase 1 permission from Phase 0 (Owner ruling R-002): never register in a Workspace-scoped location. */
export const MODEL_PRESET_PATH_PERMISSION: "FULL" | "LIMITED_NO_WORKSPACE" = "LIMITED_NO_WORKSPACE";

export type PresetPluginState = "ENABLED" | "DISABLED" | "CONFIG_INVALID" | "UNSUPPORTED_PATH" | "ERROR";

export type PresetDecisionState =
  | "NOT_OBSERVED"
  | "APPLIED"
  | "DUPLICATE_SKIPPED"
  | "STALE_PRESET_DETECTED"
  | "NO_MATCH"
  | "AMBIGUOUS"
  | "PRESET_DISABLED"
  | "IDENTITY_UNAVAILABLE"
  | "ERROR";

// Spec "Visibility (MP-05)". Deviation: observedModel.providerID is optional because matching is by id only
// and the Host may not report a providerID (Owner ruling 2026-12-08).
export type PresetSnapshot = Readonly<{
  plugin: PresetPluginState;
  enabled: boolean;
  /** Registration-time config note: `disabled` ids that match no built-in preset id. Omitted when empty. */
  unknownDisabled?: ReadonlyArray<string>;
  lastDecision: Readonly<{
    state: PresetDecisionState;
    observedModel?: Readonly<{ providerID?: string; id: string; variant?: string }>;
    presetId?: string;
    presetRevision?: string;
    matchBasis?: "EXACT" | "FAMILY";
    residualMarker?: true;
    addedChars: number;
    addedBytes: number;
  }>;
}>;

type Decision = PresetSnapshot["lastDecision"];

export type PresetContextEvent = { readonly sessionID: string; readonly model: unknown; system: unknown[] };
export type ModelPresetPluginContext = Readonly<{
  options?: Readonly<Record<string, unknown>>;
  location: Readonly<{ workspaceID?: string }>;
  session: Readonly<{
    hook(
      name: "context",
      cb: (event: PresetContextEvent) => Promise<void>,
    ): Promise<{ dispose(): Promise<void> | void }>;
  }>;
}>;
export type ModelPresetPluginOptions = Readonly<{
  registry?: PresetRegistry;
  permission?: "FULL" | "LIMITED_NO_WORKSPACE";
  maxSessions?: number;
}>;
export type ModelPresetPlugin = Readonly<{
  snapshotOf(sessionID: string): PresetSnapshot;
  dispose(): Promise<void>;
}>;

const DEFAULT_MAX_SESSIONS = 64;
const MAX_FIELD_LENGTH = 128;

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function boundedString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_FIELD_LENGTH ? value : undefined;
}

/** Defensive, non-throwing extraction of the observed model for display only. */
function observeModel(model: unknown): Decision["observedModel"] {
  try {
    if (typeof model !== "object" || model === null) return undefined;
    const r = model as Record<string, unknown>;
    const id = boundedString(r.id);
    if (id === undefined) return undefined;
    const providerID = boundedString(r.providerID);
    const variant = boundedString(r.variant);
    return {
      ...(providerID === undefined ? {} : { providerID }),
      id,
      ...(variant === undefined ? {} : { variant }),
    };
  } catch {
    return undefined;
  }
}

function normalizeMaxSessions(value: number | undefined): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : DEFAULT_MAX_SESSIONS;
}

export async function registerModelPresetPlugin(
  context: ModelPresetPluginContext,
  options?: ModelPresetPluginOptions,
): Promise<ModelPresetPlugin> {
  const decisions = new Map<string, PresetSnapshot["lastDecision"]>();
  const maxSessions = normalizeMaxSessions(options?.maxSessions);
  let pluginState: PresetPluginState = "DISABLED";
  let unknownDisabled: ReadonlyArray<string> = [];
  let disposed = false;
  let registration: { dispose(): Promise<void> | void } | undefined;

  const record = (sessionID: string, decision: Decision): void => {
    decisions.delete(sessionID);
    decisions.set(sessionID, deepFreeze(decision));
    while (decisions.size > maxSessions) {
      const oldest = decisions.keys().next();
      if (oldest.done === true) break;
      decisions.delete(oldest.value);
    }
  };

  const plugin: ModelPresetPlugin = {
    snapshotOf(sessionID: string): PresetSnapshot {
      const lastDecision = decisions.get(sessionID) ?? { state: "NOT_OBSERVED", addedChars: 0, addedBytes: 0 };
      return deepFreeze({
        plugin: pluginState,
        enabled: pluginState === "ENABLED",
        ...(unknownDisabled.length === 0 ? {} : { unknownDisabled: [...unknownDisabled] }),
        lastDecision: { ...lastDecision },
      });
    },
    async dispose(): Promise<void> {
      disposed = true;
      const current = registration;
      registration = undefined;
      try {
        await current?.dispose();
      } catch {
        // fail-open
      }
    },
  };

  try {
    const config = parsePresetConfig(context.options?.presets, BUILTIN_PRESET_IDS);
    if (config.state !== "ENABLED") {
      pluginState = config.state;
      return plugin;
    }
    unknownDisabled = config.unknownDisabled;
    const registry = options?.registry ?? BUILTIN_PRESETS;
    if (!validateRegistry(registry).ok) {
      pluginState = "ERROR";
      return plugin;
    }
    const permission = options?.permission ?? MODEL_PRESET_PATH_PERMISSION;
    if (permission === "LIMITED_NO_WORKSPACE" && context.location.workspaceID !== undefined) {
      pluginState = "UNSUPPORTED_PATH";
      return plugin;
    }

    const resolveConfig = { disabled: config.disabled };
    registration = await context.session.hook("context", async (event: PresetContextEvent): Promise<void> => {
      if (disposed) return;
      let sessionID: string | undefined;
      try {
        sessionID = event.sessionID;
        const observedModel = observeModel(event.model);
        const base = observedModel === undefined ? {} : { observedModel };
        const system = event.system;
        const resolution = resolvePreset(event.model, registry, resolveConfig);

        if (resolution.state === "CANDIDATE") {
          const scan = scanForCandidate(system, resolution.preset);
          const ident = {
            presetId: resolution.preset.id,
            presetRevision: resolution.preset.revision,
            matchBasis: resolution.matchBasis,
          };
          if (scan.kind === "NONE") {
            const text = formatPresetText(resolution.preset);
            const size = measure(text);
            system.push({ type: "text", text });
            record(sessionID, { state: "APPLIED", ...base, ...ident, ...size });
          } else {
            record(sessionID, {
              state: scan.kind === "SAME" ? "DUPLICATE_SKIPPED" : "STALE_PRESET_DETECTED",
              ...base,
              ...ident,
              addedChars: 0,
              addedBytes: 0,
            });
          }
          return;
        }

        const residual = scanResidual(system).kind === "PRESENT";
        record(sessionID, {
          state: resolution.state,
          ...base,
          ...(resolution.state === "PRESET_DISABLED"
            ? { presetId: resolution.presetId, matchBasis: resolution.matchBasis }
            : {}),
          ...(residual ? { residualMarker: true as const } : {}),
          addedChars: 0,
          addedBytes: 0,
        });
      } catch {
        try {
          if (typeof sessionID === "string") record(sessionID, { state: "ERROR", addedChars: 0, addedBytes: 0 });
        } catch {
          // fail-open
        }
      }
    });
    pluginState = "ENABLED";
  } catch {
    pluginState = "ERROR";
  }
  return plugin;
}
