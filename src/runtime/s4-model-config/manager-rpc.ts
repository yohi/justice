// src/runtime/s4-model-config/manager-rpc.ts
//
// Dedicated Native RPC `justice-model-config` for the TUI Model Manager (design §10, plan T7/T8).
// The Server is the only manager of model configuration; the TUI keeps an unsaved Draft only.
//
// Operations: `read`, `preview`, `save`.
//  - read/preview never change S4 ON/OFF, never write, and never apply a model to a Native execution.
//  - save is UNAVAILABLE unless the injected store proves a safe conditional-update contract (the
//    production store does not), and then only for a one-shot, short-lived token bound to the Session,
//    Project, Directory, scope, both layer revisions, the canonical draft digest and the request order.
//    A token is NOT proof of a genuine Human Owner authorisation.
// Responses carry bounded identifiers and fixed vocabulary only: no raw exceptions, absolute paths,
// credentials or billing references. No `@opencode/*` import (bundled into both entry points).

import { randomBytes } from "node:crypto";
import type { ProjectRootStatus } from "../../core/s4-model-config/project-root";
import type { NativeSnapshot } from "../../core/s4-model-config/compile";
import type { ConcreteModel, EffectiveConfig } from "../../core/s4-model-config/resolve-config";
import { CONFIG_LIMITS, type AgentDef, type AliasDef, type CategoryDef, type ConfigReason, type ModelRef, type ModelSpec, type RawLayer, type RequestDef } from "../../core/s4-model-config/schema";
import { s4IdSchema } from "../../core/s4-registry";
import type { S4StatusSnapshot } from "../s4-advisory";
import type { PresetSnapshot } from "../model-preset-plugin";
import {
  parseDraft,
  type ConfigScope,
  type EffectiveChange,
  type ManualStep,
  type ModelConfigDraft,
  type ModelConfigStore,
  type Observation,
  type PreviewReason,
  type SavePreview,
  type SaveReason,
} from "./store";

export const MODEL_CONFIG_RPC_ID = "justice-model-config";
export const MODEL_CONFIG_RPC_METHOD = "execute";
/** Preview Token lifetime (plan T7). */
export const MODEL_CONFIG_TOKEN_TTL_MS = 60_000;
export const MODEL_CONFIG_MAX_RESPONSE_BYTES = 256 * 1024;

const MAX_SESSION_ID = 128;
const MAX_DIRECTORY = 4096;
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]+$/u;
const REVISION_PATTERN = /^[0-9a-f]{64}$/u;
const TOKEN_PATTERN = /^[0-9a-f]{32}$/u;
const MAX_TOKENS = 16;
const MAX_TRACKED_SESSIONS = 256;
const MAX_CATALOG_MODELS = 400;
const MAX_CATALOG_VARIANTS = 16;

export type ManagerRequest = Readonly<{ sessionID: string; directory: string }> &
  (
    | Readonly<{ op: "read" }>
    | Readonly<{ op: "preview"; draft: ModelConfigDraft; baseRevision: string }>
    | Readonly<{ op: "save"; token: string }>
  );

export type ManagerOutcome = "OK" | "REJECTED" | "UNAVAILABLE" | "UNKNOWN";
export type ManagerReason =
  | "INVALID_REQUEST" | "SESSION_MISMATCH" | "LOCATION_MISMATCH" | "WORKSPACE_UNSUPPORTED" | "SUPERSEDED" | "DISPOSED"
  | "NATIVE_READ_FAILED" | "CONTEXT_UNAVAILABLE" | "RESPONSE_TOO_LARGE" | "TOKEN_INVALID" | "TOKEN_EXPIRED"
  | PreviewReason | SaveReason;

export type CandidateView = Readonly<{
  model: string;
  catalog: "ENABLED" | "DISABLED" | "NOT_IN_CATALOG" | "VARIANT_MISMATCH" | "NOT_CHAT" | "CATALOG_UNAVAILABLE";
  availability: "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN" | "NO_POLICY";
  /** Agents only: whether Global Policy lists the candidate for this Agent. */
  agentPolicy?: "ALLOWED" | "NOT_ALLOWED" | "NO_AGENT_POLICY";
}>;
type LayerDefinition = Readonly<{ id: string; models: readonly string[]; spec?: ModelSpec; categories?: readonly string[]; agent?: string }>;
/** A named Request as saved (`explicit` is a model / alias label; never any Policy or billing value). */
export type RequestView = Readonly<{ id: string; agent?: string; category?: string; explicit?: string; explicitRef?: ModelRef; allowFallback?: boolean }>;
export type LayerView = Readonly<{
  activeProfile?: string;
  aliases: readonly LayerDefinition[];
  agents: readonly LayerDefinition[];
  categories: readonly LayerDefinition[];
  /** Requests belong to the base layer only (a Profile overlay never carries Requests). */
  requests: readonly RequestView[];
  profiles: readonly Readonly<{ id: string; aliases: readonly LayerDefinition[]; agents: readonly LayerDefinition[]; categories: readonly LayerDefinition[] }>[];
  /** Policy is Global only; only model label and availability are shown (never billingRef). */
  policy?: readonly Readonly<{ model: string; availability: string }>[];
  /** Global only: Agent -> allowed models / Categories. */
  policyAgents?: readonly Readonly<{ agent: string; models: readonly string[]; categories?: readonly string[] }>[];
}>;
export type EffectiveView = Readonly<{
  profile: string;
  profileLayer: string;
  aliases: readonly Readonly<{ id: string; layer: string; models: readonly string[] }>[];
  agents: readonly Readonly<{ id: string; layer: string; categories: readonly string[]; candidates: readonly CandidateView[] }>[];
  categories: readonly Readonly<{ id: string; layer: string; agent?: string; candidates: readonly CandidateView[] }>[];
  requests: readonly Readonly<RequestView & { layer: string }>[];
}>;
export type CatalogView = Readonly<{
  state: "AVAILABLE" | "UNAVAILABLE";
  models: readonly Readonly<{ provider: string; model: string; enabled: boolean; variants: readonly string[]; variantCount?: number }>[];
  truncated: boolean;
  nativeAgents: readonly string[];
  nativeConfigured: readonly Readonly<{ agent: string; model: string }>[];
}>;
export type SnapshotView = Readonly<{
  state: "ON" | "OFF" | "UNAVAILABLE";
  profile?: string;
  revision?: string;
  relation: "CURRENT" | "DIFFERENT" | "LEGACY" | "UNKNOWN" | "NOT_ACTIVE";
}>;
export type CapabilityView = Readonly<{
  read: true;
  preview: true;
  save: boolean;
  saveReason?: "NO_SAFE_CONDITIONAL_UPDATE";
  /** Global Policy edits always need an independent explicit confirmation. */
  globalPolicyEdit: "CONFIRMATION_REQUIRED";
}>;

/** Read-only Model Preset visibility (MP-05); never carries preset text. */
export type PresetsView =
  | Readonly<{ status: "AVAILABLE"; snapshot: PresetSnapshot }>
  | Readonly<{ status: "UNAVAILABLE" }>;

const PRESET_PLUGIN_STATES = new Set<unknown>(["ENABLED", "DISABLED", "CONFIG_INVALID", "UNSUPPORTED_PATH", "ERROR"]);
const PRESET_DECISION_STATES = new Set<unknown>([
  "NOT_OBSERVED", "APPLIED", "DUPLICATE_SKIPPED", "STALE_PRESET_DETECTED", "NO_MATCH", "AMBIGUOUS",
  "PRESET_DISABLED", "IDENTITY_UNAVAILABLE", "ERROR",
]);
const PRESET_UNKNOWN_DISABLED_MAX = 64;
const nonNegativeInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const presetId = (v: unknown): v is string => typeof v === "string" && s4IdSchema.safeParse(v).success;

/** Validates an untrusted snapshot into a fresh frozen copy; undefined when a required field is invalid. */
export function sanitizePresetSnapshot(value: unknown): PresetSnapshot | undefined {
  if (!isRecord(value) || !PRESET_PLUGIN_STATES.has(value.plugin) || typeof value.enabled !== "boolean") return undefined;
  const d = value.lastDecision;
  if (!isRecord(d) || !PRESET_DECISION_STATES.has(d.state) || !nonNegativeInt(d.addedChars) || !nonNegativeInt(d.addedBytes)) return undefined;
  const m = d.observedModel;
  const observedModel = isRecord(m) && presetId(m.id)
    ? Object.freeze({
        ...(presetId(m.providerID) ? { providerID: m.providerID } : {}),
        id: m.id,
        ...(presetId(m.variant) ? { variant: m.variant } : {}),
      })
    : undefined;
  const lastDecision = Object.freeze({
    state: d.state as PresetSnapshot["lastDecision"]["state"],
    ...(observedModel === undefined ? {} : { observedModel }),
    ...(presetId(d.presetId) ? { presetId: d.presetId } : {}),
    ...(presetId(d.presetRevision) ? { presetRevision: d.presetRevision } : {}),
    ...(d.matchBasis === "EXACT" || d.matchBasis === "FAMILY" ? { matchBasis: d.matchBasis } : {}),
    ...(d.residualMarker === true ? { residualMarker: true as const } : {}),
    addedChars: d.addedChars,
    addedBytes: d.addedBytes,
  });
  const unknownDisabled = Array.isArray(value.unknownDisabled)
    ? value.unknownDisabled.filter(presetId).slice(0, PRESET_UNKNOWN_DISABLED_MAX)
    : [];
  return Object.freeze({
    plugin: value.plugin as PresetSnapshot["plugin"],
    enabled: value.enabled,
    ...(unknownDisabled.length === 0 ? {} : { unknownDisabled: Object.freeze(unknownDisabled) }),
    lastDecision,
  });
}

export type ManagerProjection =
  | Readonly<{
      kind: "read";
      capability: CapabilityView;
      format: Observation["format"];
      formatReason?: ConfigReason;
      formatAt?: string;
      files: Observation["files"];
      /** Project root status of the same reads the observation is based on. */
      projectRoot: ProjectRootStatus;
      revision?: Readonly<{ global: string; project: string; combined: string }>;
      layers: Readonly<{ global?: LayerView; project?: LayerView }>;
      effective?: EffectiveView;
      effectiveReason?: ConfigReason;
      /** Sanitized key path of `effectiveReason` (e.g. `requests`); absent when it could not be shown safely. */
      effectiveAt?: string;
      catalog: CatalogView;
      snapshot: SnapshotView;
      /** Always NOT_VERIFIED: configuration never proves what a Native execution used. */
      observedExecutionModel: "NOT_VERIFIED";
      nativeApplication: "NOT_ENABLED";
      /** Present only when a Model Preset snapshot provider is wired. */
      presets?: PresetsView;
    }>
  | Readonly<{
      kind: "preview";
      scope: ConfigScope;
      compilerValidation: "COMPILED" | "SKIPPED";
      changes: readonly Readonly<{ path: string; change: string }>[];
      effectiveChanges: readonly EffectiveChange[];
      profile?: string;
      profileBefore?: string;
      manual: readonly ManualStep[];
      modified: boolean;
      capability: CapabilityView;
      globalImpact: "MAY_AFFECT_OTHER_PROJECTS" | "PROJECT_ONLY";
      appliesTo: "NEXT_EXPLICIT_S4_ON";
      token?: string;
      tokenTtlMs?: number;
    }>
  | Readonly<{ kind: "diagnostic"; at?: string; guidance?: string }>
  | Readonly<{ kind: "save"; state: "SAVED"; revision: string; appliesTo: "NEXT_EXPLICIT_S4_ON" }>;

export type ManagerResponse = Readonly<{ outcome: ManagerOutcome; data?: ManagerProjection; reason?: ManagerReason }>;

export const MODEL_CONFIG_RPC_DEFINITION = Object.freeze({
  id: MODEL_CONFIG_RPC_ID,
  methods: Object.freeze({
    [MODEL_CONFIG_RPC_METHOD]: Object.freeze({
      input: Object.freeze({
        type: "object",
        properties: {
          op: { type: "string", enum: ["read", "preview", "save"] },
          sessionID: { type: "string", minLength: 1, maxLength: MAX_SESSION_ID },
          directory: { type: "string", minLength: 1, maxLength: MAX_DIRECTORY },
          draft: { type: "object" },
          baseRevision: { type: "string", minLength: 64, maxLength: 64 },
          token: { type: "string", minLength: 32, maxLength: 32 },
        },
        required: ["op", "sessionID", "directory"],
        additionalProperties: false,
      }),
      output: Object.freeze({
        type: "object",
        properties: {
          outcome: { type: "string", enum: ["OK", "REJECTED", "UNAVAILABLE", "UNKNOWN"] },
          reason: { type: "string", maxLength: 64 },
          data: { type: "object" },
        },
        required: ["outcome"],
        additionalProperties: false,
      }),
    }),
  }),
  events: Object.freeze({}),
});

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const exactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((k) => own.includes(k));
};

/** Strict input validation (exact keys per operation, bounded strings, closed Draft vocabulary). Null on any violation. */
export function parseManagerRequest(value: unknown): ManagerRequest | null {
  if (!isRecord(value) || typeof value.op !== "string") return null;
  const { sessionID, directory, op } = value;
  if (typeof sessionID !== "string" || sessionID.length === 0 || sessionID.length > MAX_SESSION_ID || !SESSION_ID_PATTERN.test(sessionID)) return null;
  if (typeof directory !== "string" || directory.length === 0 || directory.length > MAX_DIRECTORY || directory.includes("\0")) return null;
  const base = { sessionID, directory };
  if (op === "read") return exactKeys(value, ["op", "sessionID", "directory"]) ? Object.freeze({ ...base, op: "read" as const }) : null;
  if (op === "preview") {
    if (!exactKeys(value, ["op", "sessionID", "directory", "draft", "baseRevision"])) return null;
    const draft = parseDraft(value.draft);
    if (draft === null || typeof value.baseRevision !== "string" || !REVISION_PATTERN.test(value.baseRevision)) return null;
    return Object.freeze({ ...base, op: "preview" as const, draft, baseRevision: value.baseRevision });
  }
  if (op === "save") {
    if (!exactKeys(value, ["op", "sessionID", "directory", "token"])) return null;
    return typeof value.token === "string" && TOKEN_PATTERN.test(value.token) ? Object.freeze({ ...base, op: "save" as const, token: value.token }) : null;
  }
  return null;
}

const OUTCOMES = new Set<unknown>(["OK", "REJECTED", "UNAVAILABLE", "UNKNOWN"]);
const KINDS = new Set<unknown>(["read", "preview", "diagnostic", "save"]);
/** Client-side validation: exact top-level keys, fixed outcome, bounded reason, object data with a known kind. */
export function parseManagerResponse(value: unknown): ManagerResponse | null {
  if (!isRecord(value) || typeof value.outcome !== "string" || !OUTCOMES.has(value.outcome)) return null;
  const keys = Object.keys(value);
  if (keys.some((k) => k !== "outcome" && k !== "reason" && k !== "data")) return null;
  if (value.reason !== undefined && (typeof value.reason !== "string" || value.reason.length === 0 || value.reason.length > 64)) return null;
  if (value.data !== undefined && (!isRecord(value.data) || !KINDS.has(value.data.kind))) return null;
  if (
    value.data !== undefined &&
    value.data.kind === "preview" &&
    value.data.compilerValidation !== "COMPILED" &&
    value.data.compilerValidation !== "SKIPPED"
  ) return null;
  return Object.freeze({
    outcome: value.outcome as ManagerOutcome,
    ...(value.reason === undefined ? {} : { reason: value.reason as ManagerReason }),
    ...(value.data === undefined ? {} : { data: value.data as unknown as ManagerProjection }),
  });
}

export type ManagerDeps = Readonly<{
  directory: string;
  projectID: string;
  store: ModelConfigStore;
  /** True when a legacy `options.s4` is specified (never converted, only reported). */
  legacySpecified: boolean;
  getSession(sessionID: string): Promise<unknown>;
  isSessionNotFound?: (error: unknown) => boolean;
  /** Read-only view of the S4 Session snapshot; never activates anything. */
  snapshotOf(sessionID: string): S4StatusSnapshot;
  /** Optional read-only Model Preset snapshot provider (untrusted output; sanitized). */
  presetSnapshot?: (sessionID: string) => unknown;
  now?: () => number;
  newToken?: () => string;
  tokenTtlMs?: number;
}>;

export type ModelConfigManager = Readonly<{
  handle(input: unknown): Promise<ManagerResponse>;
  dispose(): void;
}>;

/** Fixed answer for a Host where the manager cannot validate Session/Location (no state, no file access). */
export function createModelConfigFixedResponder(reason: Extract<ManagerReason, "WORKSPACE_UNSUPPORTED" | "CONTEXT_UNAVAILABLE">): (input: unknown) => Promise<ManagerResponse> {
  return async () => Object.freeze({ outcome: "UNAVAILABLE" as const, reason });
}

const reply = (outcome: ManagerOutcome, reason?: ManagerReason, data?: ManagerProjection): ManagerResponse =>
  Object.freeze({ outcome, ...(reason === undefined ? {} : { reason }), ...(data === undefined ? {} : { data }) });

const safe = (value: unknown): value is string => typeof value === "string" && s4IdSchema.safeParse(value).success;
const short = (digest: string): string => digest.slice(0, 12);
const modelLabel = (c: ConcreteModel): string => `${c.provider}/${c.model}${c.variant === undefined ? "" : `#${c.variant}`}`;
const refLabel = (ref: ModelRef): string => (typeof ref === "string" ? ref : `${ref.model}${ref.variant === undefined ? "" : `#${ref.variant}`}`);
const copyRef = (ref: ModelRef): ModelRef => typeof ref === "string" ? ref : Object.freeze({ model: ref.model, ...(ref.variant === undefined ? {} : { variant: ref.variant }) });
const specOf = (def: AliasDef | AgentDef | CategoryDef): ModelSpec =>
  "models" in def
    ? Object.freeze({ models: Object.freeze(def.models.map(copyRef)) })
    : Object.freeze({ model: def.model, ...(def.variant === undefined ? {} : { variant: def.variant }) });
const specModels = (def: AliasDef | AgentDef | CategoryDef): readonly string[] =>
  "models" in def ? def.models.map(refLabel) : [refLabel(def.variant === undefined ? def.model : { model: def.model, variant: def.variant })];

function definitions<T extends AliasDef | AgentDef | CategoryDef>(map: Readonly<Record<string, T>> | undefined): readonly LayerDefinition[] {
  return Object.entries(map ?? {}).slice(0, CONFIG_LIMITS.maxMapEntries).map(([id, def]) => {
    const categories = "categories" in def ? def.categories : undefined;
    const agent = "agent" in def ? def.agent : undefined;
    return Object.freeze({
      id, models: Object.freeze(specModels(def)), spec: specOf(def),
      ...(categories === undefined ? {} : { categories: Object.freeze([...categories]) }),
      ...(agent === undefined ? {} : { agent }),
    });
  });
}

function requestViews(map: Readonly<Record<string, RequestDef>> | undefined): readonly RequestView[] {
  return Object.freeze(Object.entries(map ?? {}).slice(0, CONFIG_LIMITS.maxRequests).map(([id, def]) => Object.freeze({
    id,
    ...(def.agent === undefined ? {} : { agent: def.agent }),
    ...(def.category === undefined ? {} : { category: def.category }),
    ...(def.explicit === undefined ? {} : { explicit: refLabel(def.explicit) }),
    ...(def.explicit === undefined ? {} : { explicitRef: copyRef(def.explicit) }),
    ...(def.allowFallback === undefined ? {} : { allowFallback: def.allowFallback }),
  })));
}

function layerView(layer: RawLayer): LayerView {
  const profiles = Object.entries(layer.profiles ?? {}).slice(0, CONFIG_LIMITS.maxMapEntries).map(([id, overlay]) =>
    Object.freeze({ id, aliases: definitions(overlay.modelAliases), agents: definitions(overlay.agents), categories: definitions(overlay.categories) }));
  const policy = "policy" in layer && layer.policy?.models !== undefined
    ? Object.entries(layer.policy.models).slice(0, 256).map(([model, entry]) => Object.freeze({ model, availability: entry.availability }))
    : undefined;
  const policyAgents = "policy" in layer && layer.policy?.agents !== undefined
    ? Object.entries(layer.policy.agents).map(([agent, entry]) => Object.freeze({
      agent, models: Object.freeze([...entry.models]),
      ...(entry.categories === undefined ? {} : { categories: Object.freeze([...entry.categories]) }),
    }))
    : undefined;
  return Object.freeze({
    ...(layer.activeProfile === undefined ? {} : { activeProfile: layer.activeProfile }),
    aliases: definitions(layer.modelAliases), agents: definitions(layer.agents), categories: definitions(layer.categories),
    requests: requestViews(layer.requests),
    profiles: Object.freeze(profiles),
    ...(policy === undefined ? {} : { policy: Object.freeze(policy) }),
    ...(policyAgents === undefined ? {} : { policyAgents: Object.freeze(policyAgents) }),
  });
}

const catalogKey = (provider: string, model: string, variant: string | undefined): string => JSON.stringify([provider, model, variant ?? null]);

function candidateViews(
  list: readonly ConcreteModel[],
  native: NativeSnapshot | undefined,
  config: EffectiveConfig,
  agentId: string | undefined,
): readonly CandidateView[] {
  const entries = new Map<string, NativeSnapshot["catalog"][number]>();
  for (const e of native?.catalog ?? []) entries.set(catalogKey(e.provider, e.model, e.variant), e);
  const agentModels = agentId === undefined ? undefined : config.policy.agents?.[agentId]?.models;
  return list.map((c): CandidateView => {
    const found = entries.get(catalogKey(c.provider, c.model, c.variant));
    const model = entries.get(catalogKey(c.provider, c.model, undefined));
    const catalog: CandidateView["catalog"] = native === undefined ? "CATALOG_UNAVAILABLE"
      : found === undefined ? (c.variant !== undefined && model !== undefined ? "VARIANT_MISMATCH" : "NOT_IN_CATALOG")
      : found.type !== undefined && found.type !== "chat" ? "NOT_CHAT"
      : found.enabled === true ? "ENABLED" : "DISABLED";
    const policy = config.policy.models?.[modelLabel(c)];
    return Object.freeze({
      model: modelLabel(c), catalog,
      availability: policy === undefined ? "NO_POLICY" : policy.availability,
      ...(agentId === undefined ? {} : {
        agentPolicy: agentModels === undefined ? ("NO_AGENT_POLICY" as const) : agentModels.includes(modelLabel(c)) ? ("ALLOWED" as const) : ("NOT_ALLOWED" as const),
      }),
    });
  });
}

function effectiveView(config: EffectiveConfig, native: NativeSnapshot | undefined): EffectiveView {
  const layerOf = (m: ReadonlyMap<string, { layer: string }>, id: string): string => m.get(id)?.layer ?? "UNKNOWN";
  return Object.freeze({
    profile: config.profile,
    profileLayer: config.source.profileLayer,
    aliases: Object.freeze([...config.aliases].map(([id, list]) => Object.freeze({ id, layer: layerOf(config.source.aliases, id), models: Object.freeze(list.map(modelLabel)) }))),
    agents: Object.freeze([...config.agents].map(([id, a]) => Object.freeze({
      id, layer: layerOf(config.source.agents, id), categories: a.categories, candidates: candidateViews(a.candidates, native, config, id),
    }))),
    categories: Object.freeze([...config.categories].map(([id, c]) => Object.freeze({
      id, layer: layerOf(config.source.categories, id), ...(c.agent === undefined ? {} : { agent: c.agent }), candidates: candidateViews(c.candidates, native, config, undefined),
    }))),
    requests: Object.freeze([...config.requests].map(([id, r]) => Object.freeze({
      id, layer: layerOf(config.source.requests, id),
      ...(r.agent === undefined ? {} : { agent: r.agent }),
      ...(r.category === undefined ? {} : { category: r.category }),
      ...(r.explicit === undefined ? {} : { explicit: modelLabel(r.explicit) }),
      ...(r.allowFallback === undefined ? {} : { allowFallback: r.allowFallback }),
    }))),
  });
}

function catalogView(native: NativeSnapshot | undefined): CatalogView {
  if (native === undefined) return Object.freeze({ state: "UNAVAILABLE" as const, models: Object.freeze([]), truncated: false, nativeAgents: Object.freeze([]), nativeConfigured: Object.freeze([]) });
  const byModel = new Map<string, { provider: string; model: string; enabled: boolean; variants: string[]; variantCount: number }>();
  for (const e of native.catalog) {
    if (!safe(e.provider) || !safe(e.model) || (e.type !== undefined && e.type !== "chat")) continue;
    const key = JSON.stringify([e.provider, e.model]);
    const row = byModel.get(key) ?? { provider: e.provider, model: e.model, enabled: false, variants: [], variantCount: 0 };
    if (e.variant === undefined) row.enabled = e.enabled === true;
    else if (safe(e.variant)) {
      row.variantCount += 1;
      if (row.variants.length < MAX_CATALOG_VARIANTS) row.variants.push(e.variant);
    }
    byModel.set(key, row);
  }
  const all = [...byModel.values()].sort((a, b) => `${a.provider}/${a.model}`.localeCompare(`${b.provider}/${b.model}`));
  const configured = [...native.nativeModels].filter(([agent, m]) =>
    safe(agent) && safe(m.provider) && safe(m.model) && (m.variant === undefined || safe(m.variant)),
  )
    .map(([agent, m]) => Object.freeze({ agent, model: modelLabel(m) })).sort((a, b) => a.agent.localeCompare(b.agent)).slice(0, 128);
  return Object.freeze({
    state: "AVAILABLE" as const,
    models: Object.freeze(all.slice(0, MAX_CATALOG_MODELS).map((m) => Object.freeze({ ...m, variants: Object.freeze([...m.variants]) }))),
    truncated: all.length > MAX_CATALOG_MODELS,
    nativeAgents: Object.freeze([...native.nativeAgents].filter(safe).sort((a, b) => a.localeCompare(b)).slice(0, 128)),
    nativeConfigured: Object.freeze(configured),
  });
}

function snapshotView(snapshot: S4StatusSnapshot, current: string | undefined): SnapshotView {
  if (snapshot.state === "OFF") return Object.freeze({ state: "OFF" as const, relation: "NOT_ACTIVE" as const });
  if (snapshot.state === "UNAVAILABLE") return Object.freeze({ state: "UNAVAILABLE" as const, relation: "UNKNOWN" as const });
  const meta = snapshot.configMeta;
  if (meta === undefined) return Object.freeze({ state: "ON" as const, relation: "LEGACY" as const });
  return Object.freeze({
    state: "ON" as const, profile: meta.profile, revision: short(meta.revision),
    relation: current === undefined ? ("UNKNOWN" as const) : meta.revision === current ? ("CURRENT" as const) : ("DIFFERENT" as const),
  });
}

const LEGACY_GUIDANCE = "Only legacy options.s4 is specified. It is never converted automatically: create justice.jsonc manually (see README) or remove options.s4.";

type Issued = Readonly<{
  session: string; project: string; directory: string; scope: ConfigScope; baseRevision: string;
  globalRevision: string; projectRevision: string; digest: string; order: number; expiresAt: number; preview: SavePreview;
}>;

export function createModelConfigManager(deps: ManagerDeps): ModelConfigManager {
  const now = deps.now ?? ((): number => Date.now());
  const newToken = deps.newToken ?? ((): string => randomBytes(16).toString("hex"));
  const ttl = deps.tokenTtlMs ?? MODEL_CONFIG_TOKEN_TTL_MS;
  const latest = new Map<string, number>();
  const pendingValidations = new Map<string, number>();
  const tokens = new Map<string, Issued>();
  let sequence = 0;
  let disposed = false;

  const capability = (): CapabilityView => Object.freeze({
    read: true as const, preview: true as const, save: deps.store.capability.save,
    ...(deps.store.capability.save ? {} : { saveReason: deps.store.capability.reason }),
    globalPolicyEdit: "CONFIRMATION_REQUIRED" as const,
  });

  const captureOrder = (): number => {
    sequence += 1;
    return sequence;
  };
  const pruneLatest = (): void => {
    while (latest.size > MAX_TRACKED_SESSIONS) {
      const evictable = [...latest.keys()].find((sessionID) => !pendingValidations.has(sessionID));
      if (evictable === undefined) return;
      latest.delete(evictable);
    }
  };
  const arrive = (sessionID: string, order: number): void => {
    if ((latest.get(sessionID) ?? -1) >= order) return;
    latest.delete(sessionID);
    latest.set(sessionID, order);
    pruneLatest();
  };
  const finishValidation = (sessionID: string): void => {
    const pending = pendingValidations.get(sessionID) ?? 0;
    if (pending <= 1) pendingValidations.delete(sessionID);
    else pendingValidations.set(sessionID, pending - 1);
    pruneLatest();
  };
  const stale = (sessionID: string, order: number): ManagerResponse | undefined =>
    disposed ? reply("UNAVAILABLE", "DISPOSED") : latest.get(sessionID) !== order ? reply("REJECTED", "SUPERSEDED") : undefined;

  const dropTokens = (sessionID: string): void => {
    for (const [key, issued] of tokens) if (issued.session === sessionID) tokens.delete(key);
  };
  const pruneTokens = (): void => {
    const at = now();
    for (const [key, issued] of tokens) if (!(at < issued.expiresAt)) tokens.delete(key);
    while (tokens.size >= MAX_TOKENS) {
      const oldest = tokens.keys().next().value;
      if (oldest === undefined) break;
      tokens.delete(oldest);
    }
  };

  const validateSession = async (sessionID: string): Promise<ManagerResponse | undefined> => {
    let session: unknown;
    try {
      session = await deps.getSession(sessionID);
    } catch (error) {
      const missing = ((): boolean => {
        try { return deps.isSessionNotFound?.(error) === true; } catch { return false; }
      })();
      return missing ? reply("REJECTED", "SESSION_MISMATCH") : reply("UNAVAILABLE", "NATIVE_READ_FAILED");
    }
    if (!isRecord(session) || session.id !== sessionID || session.projectID !== deps.projectID) return reply("REJECTED", "SESSION_MISMATCH");
    if (session.workspaceID !== undefined) return reply("REJECTED", "WORKSPACE_UNSUPPORTED");
    if (!isRecord(session.location) || session.location.directory !== deps.directory) return reply("REJECTED", "LOCATION_MISMATCH");
    return undefined;
  };

  const bounded = (response: ManagerResponse): ManagerResponse => {
    try {
      return Buffer.byteLength(JSON.stringify(response) ?? "", "utf8") > MODEL_CONFIG_MAX_RESPONSE_BYTES
        ? reply("UNAVAILABLE", "RESPONSE_TOO_LARGE")
        : response;
    } catch {
      return reply("UNAVAILABLE", "RESPONSE_TOO_LARGE");
    }
  };

  async function read(request: ManagerRequest, order: number): Promise<ManagerResponse> {
    const observed = await deps.store.observe(deps.legacySpecified);
    const gone = stale(request.sessionID, order);
    if (gone !== undefined) return gone;
    let snapshot: S4StatusSnapshot;
    try {
      snapshot = deps.snapshotOf(request.sessionID);
    } catch {
      snapshot = Object.freeze({ state: "UNAVAILABLE", advisoryOnly: true, reason: "SNAPSHOT_INVALID" }) as S4StatusSnapshot;
    }
    const layers = Object.freeze({
      ...(observed.layers?.global === undefined ? {} : { global: layerView(observed.layers.global) }),
      ...(observed.layers?.project === undefined ? {} : { project: layerView(observed.layers.project) }),
    });
    const data = {
      kind: "read" as const,
      capability: capability(),
      format: observed.format,
      ...(observed.format === "INVALID" || observed.format === "UNAVAILABLE" ? { formatReason: observed.reason ?? "READ_UNAVAILABLE" } : {}),
      ...(observed.at === undefined ? {} : { formatAt: observed.at }),
      files: observed.files,
      projectRoot: observed.projectRoot,
      ...(observed.revision === undefined ? {} : { revision: observed.revision }),
      layers,
      ...(observed.effective === undefined ? {} : { effective: effectiveView(observed.effective, observed.native) }),
      ...(observed.effectiveReason === undefined ? {} : { effectiveReason: observed.effectiveReason }),
      ...(observed.effectiveAt === undefined ? {} : { effectiveAt: observed.effectiveAt }),
      catalog: catalogView(observed.native),
      snapshot: snapshotView(snapshot, observed.revision?.combined),
      observedExecutionModel: "NOT_VERIFIED" as const,
      nativeApplication: "NOT_ENABLED" as const,
    };
    const base = bounded(reply("OK", undefined, Object.freeze(data)));
    if (base.outcome !== "OK" || deps.presetSnapshot === undefined) return base;
    // Degradation order: AVAILABLE -> UNAVAILABLE -> field omitted; presets never turn a fitting read into a failure.
    let sanitized: PresetSnapshot | undefined;
    try {
      sanitized = sanitizePresetSnapshot(deps.presetSnapshot(request.sessionID));
    } catch {
      sanitized = undefined;
    }
    const candidates: PresetsView[] = [
      ...(sanitized === undefined ? [] : [Object.freeze({ status: "AVAILABLE" as const, snapshot: sanitized })]),
      Object.freeze({ status: "UNAVAILABLE" as const }),
    ];
    for (const presets of candidates) {
      const response = bounded(reply("OK", undefined, Object.freeze({ ...data, presets })));
      if (response.outcome === "OK") return response;
    }
    return base;
  }

  async function preview(request: Extract<ManagerRequest, { op: "preview" }>, order: number): Promise<ManagerResponse> {
    const result = await deps.store.preview(request.draft, request.baseRevision, deps.legacySpecified);
    const gone = stale(request.sessionID, order);
    if (gone !== undefined) return gone;
    if (!result.ok) {
      dropTokens(request.sessionID); // a newer preview (even one that fails validation) supersedes earlier session tokens
      return reply("REJECTED", result.reason, Object.freeze({
        kind: "diagnostic" as const,
        ...(result.at === undefined ? {} : { at: result.at }),
        ...(result.reason === "LEGACY_ONLY" ? { guidance: LEGACY_GUIDANCE } : {}),
      }));
    }
    const p = result.value;
    const token = deps.store.capability.save ? newToken() : undefined;
    const response = bounded(reply("OK", undefined, Object.freeze({
      kind: "preview" as const,
      scope: p.scope,
      compilerValidation: p.compilerValidation,
      changes: Object.freeze(p.changes.map((c) => Object.freeze({ path: c.path, change: c.change }))),
      effectiveChanges: p.effectiveChanges,
      ...(p.effectiveProfile === undefined ? {} : { profile: p.effectiveProfile }),
      ...(p.profileBefore === undefined ? {} : { profileBefore: p.profileBefore }),
      manual: p.manual,
      modified: p.modified,
      capability: capability(),
      globalImpact: p.scope === "global" ? ("MAY_AFFECT_OTHER_PROJECTS" as const) : ("PROJECT_ONLY" as const),
      appliesTo: "NEXT_EXPLICIT_S4_ON" as const,
      ...(token === undefined ? {} : { token, tokenTtlMs: ttl }),
    })));
    if (response.reason === "RESPONSE_TOO_LARGE") {
      dropTokens(request.sessionID);
      return response;
    }
    dropTokens(request.sessionID);
    if (token !== undefined) {
      pruneTokens();
      tokens.set(token, Object.freeze({
        session: request.sessionID, project: deps.projectID, directory: deps.directory, scope: p.scope, baseRevision: p.baseRevision,
        globalRevision: p.globalRevision, projectRevision: p.projectRevision, digest: p.draftDigest, order, expiresAt: now() + ttl, preview: p,
      }));
    }
    return response;
  }

  async function save(request: Extract<ManagerRequest, { op: "save" }>, order: number): Promise<ManagerResponse> {
    const store = deps.store;
    // No safe conditional-update contract: no token is consumed and nothing is touched.
    if (store.save === undefined || !store.capability.save) return reply("UNAVAILABLE", "NO_SAFE_CONDITIONAL_UPDATE");
    const issued = tokens.get(request.token);
    if (issued === undefined) return reply("REJECTED", "TOKEN_INVALID");
    if (issued.session !== request.sessionID || issued.project !== deps.projectID || issued.directory !== deps.directory) return reply("REJECTED", "TOKEN_INVALID");
    if (!(now() < issued.expiresAt)) {
      tokens.delete(request.token);
      return reply("REJECTED", "TOKEN_EXPIRED");
    }
    tokens.delete(request.token); // one-shot: consumed before the commit starts
    const current = await store.observe(deps.legacySpecified);
    const gone = stale(request.sessionID, order);
    if (gone !== undefined) return gone;
    if (current.revision?.combined !== issued.baseRevision) return reply("REJECTED", "STALE_REVISION");
    let saved: Awaited<ReturnType<NonNullable<ModelConfigStore["save"]>>>;
    try {
      saved = await store.save(issued.preview);
    } catch {
      return reply("UNKNOWN", "COMMIT_UNCERTAIN"); // never retried automatically; the client must re-read
    }
    if (disposed) return reply("UNAVAILABLE", "DISPOSED");
    if (saved.state === "SAVED") {
      return reply("OK", undefined, Object.freeze({ kind: "save" as const, state: "SAVED" as const, revision: saved.revision, appliesTo: "NEXT_EXPLICIT_S4_ON" as const }));
    }
    return reply(saved.state, saved.reason);
  }

  return Object.freeze({
    async handle(input: unknown): Promise<ManagerResponse> {
      try {
        if (disposed) return reply("UNAVAILABLE", "DISPOSED");
        const request = parseManagerRequest(input);
        if (request === null) return reply("REJECTED", "INVALID_REQUEST");
        const order = captureOrder();
        pendingValidations.set(request.sessionID, (pendingValidations.get(request.sessionID) ?? 0) + 1);
        let validationPending = true;
        const releaseValidation = (): void => {
          if (!validationPending) return;
          validationPending = false;
          finishValidation(request.sessionID);
        };
        try {
          const invalid = await validateSession(request.sessionID);
          if (invalid !== undefined) return invalid;
          arrive(request.sessionID, order);
          const gone = stale(request.sessionID, order);
          if (gone !== undefined) return gone;
          switch (request.op) {
            case "read": return await read(request, order);
            case "preview": return await preview(request, order);
            case "save": return await save(request, order);
          }
        } finally {
          releaseValidation();
        }
      } catch {
        return reply("UNAVAILABLE", "CONTEXT_UNAVAILABLE");
      }
    },
    dispose(): void {
      disposed = true;
      tokens.clear();
      latest.clear();
    },
  });
}
