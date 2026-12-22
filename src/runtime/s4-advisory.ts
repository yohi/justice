import {
  formatS4Guidance,
  formatS4MultiGuidance,
  S4_MAX_REQUESTS,
  type ModelConfigMeta,
  type S4BindingStatus,
  type S4Guidance,
  type S4MultiInput,
  type S4NativeModel,
  type S4RequestGuidance,
} from "../core/s4-guidance";
import { s4IdSchema } from "../core/s4-registry";
import type { RequestInput } from "../core/s4-resolution";
import type { S4SubagentRoutingProjection } from "./s4-subagent-routing";

/** Fixed reasons for a STATUS that cannot be projected; no partial or past state is carried. */
export type S4StatusReason =
  | "CONFIG_INVALID"
  | "CONTEXT_UNAVAILABLE"
  | "LOCATION_MISMATCH"
  | "DISPOSED"
  | "ACTIVATION_FAILED"
  | "UNSUPPORTED_ENTRY"
  | "SNAPSHOT_INVALID";

/** Configured (Native agent setting) vs recommended (resolver candidate). Never an observed runtime model. */
export type S4StatusEntry = Readonly<{
  id: string;
  nativeAgent?: string;
  state: S4RequestGuidance["state"];
  reason?: S4RequestGuidance["reason"];
  configured?: S4NativeModel;
  recommended?: S4NativeModel;
  binding: S4BindingStatus | "NOT_APPLICABLE";
}>;

export type S4StatusSnapshot =
  | Readonly<{
      state: "ON";
      advisoryOnly: true;
      entries: readonly S4StatusEntry[];
      candidateCount: number;
      unavailableCount: number;
      guidanceOmitted: number;
      /** New-format activation metadata only; absent for legacy input (STATUS unchanged). */
      configMeta?: ModelConfigMeta;
    }>
  | Readonly<{ state: "OFF"; advisoryOnly: true }>
  | Readonly<{ state: "UNAVAILABLE"; advisoryOnly: true; reason: S4StatusReason }>;

const safeId = (value: string | undefined): value is string => value !== undefined && s4IdSchema.safeParse(value).success;

/** Copies provider/model/variant only (never billingRef); undefined unless every component is a safe id. */
function safeModel(model: { provider: string; model: string; variant?: string | undefined } | undefined): S4NativeModel | undefined {
  if (model === undefined || !safeId(model.provider) || !safeId(model.model)) return undefined;
  if (model.variant !== undefined && !safeId(model.variant)) return undefined;
  return Object.freeze({ provider: model.provider, model: model.model, ...(model.variant === undefined ? {} : { variant: model.variant }) });
}

function unavailable(reason: S4StatusReason): S4StatusSnapshot {
  return Object.freeze({ state: "UNAVAILABLE", advisoryOnly: true, reason });
}

function project(entry: S4RequestGuidance, input: S4MultiInput): S4StatusEntry {
  const configured = entry.nativeAgent === undefined ? undefined : safeModel(input.nativeModels?.get(entry.nativeAgent));
  const recommended = entry.state === "CANDIDATE_ONLY" ? safeModel(entry.candidate) : undefined;
  return Object.freeze({
    id: entry.id,
    ...(entry.nativeAgent === undefined ? {} : { nativeAgent: entry.nativeAgent }),
    state: entry.state,
    ...(entry.reason === undefined ? {} : { reason: entry.reason }),
    ...(configured === undefined ? {} : { configured }),
    ...(recommended === undefined ? {} : { recommended }),
    binding: entry.state === "CANDIDATE_ONLY" && entry.binding !== undefined ? entry.binding : "NOT_APPLICABLE",
  });
}

/** Fresh immutable copy per projection, so a STATUS caller can never reach the stored session copy. */
function copyMeta(meta: ModelConfigMeta): ModelConfigMeta {
  type Definitions = ModelConfigMeta["source"]["aliases"];
  const map = (source: Definitions): Definitions =>
    new Map([...source].map(([id, d]) => [id, Object.freeze({ layer: d.layer, aliasRefs: Object.freeze([...d.aliasRefs]) })] as const));
  const s = meta.source;
  return Object.freeze({
    profile: meta.profile,
    revision: meta.revision,
    source: Object.freeze({
      profile: s.profile,
      profileLayer: s.profileLayer,
      aliases: map(s.aliases),
      agents: map(s.agents),
      categories: map(s.categories),
      requests: map(s.requests),
    }),
    ...(meta.projectRoot === undefined ? {} : { projectRoot: meta.projectRoot }),
  });
}

/** Read-only projection of a multi activation over the existing resolver; guidance text is never parsed. */
function snapshotOf(input: S4MultiInput): S4StatusSnapshot {
  const result = formatS4MultiGuidance(input);
  if (result.state !== "OK" || result.entries.length === 0 || result.entries.length > S4_MAX_REQUESTS) return unavailable("SNAPSHOT_INVALID");
  const entries = Object.freeze(result.entries.map(entry => project(entry, input)));
  const candidateCount = entries.filter(e => e.state === "CANDIDATE_ONLY").length;
  const unavailableCount = entries.filter(e => e.state === "UNAVAILABLE").length;
  if (candidateCount + unavailableCount !== entries.length) return unavailable("SNAPSHOT_INVALID");
  const meta = input.configMeta === undefined ? undefined : copyMeta(input.configMeta);
  return Object.freeze({
    state: "ON", advisoryOnly: true, entries, candidateCount, unavailableCount, guidanceOmitted: result.omitted,
    ...(meta === undefined ? {} : { configMeta: meta }),
  });
}

type Entry =
  | Readonly<{ kind: "single"; location: string; config: RequestInput }>
  | Readonly<{ kind: "multi"; location: string; input: S4MultiInput }>;

export type S4AdvisoryService = ReturnType<typeof createS4Advisory>;

/** Unwired service: activation is not authentication and produces no execution authority. */
export function createS4Advisory(): Readonly<{
  on(session: string, location: string, config: RequestInput): boolean;
  onMulti(session: string, location: string, input: S4MultiInput): boolean;
  off(session: string): void;
  status(session: string, location: string): Readonly<{ state: "ON" | "OFF"; advisoryOnly: true }>;
  guidance(session: string, location: string): S4Guidance | undefined;
  /** Deterministic text for a multi-request activation; undefined when the session is off or single-request. */
  guidanceText(session: string, location: string): string | undefined;
  /** Structured STATUS of a multi activation; a legacy single entry is reported, never altered. */
  statusSnapshot(session: string, location: string): S4StatusSnapshot;
  /** Structured routing input resolved directly from the active S4 snapshot, never from rendered STATUS text. */
  routingProjection(session: string, location: string): S4SubagentRoutingProjection;
  /** Identity of the active activation; changes on every ON, undefined while OFF or disposed. */
  generation(session: string): number | undefined;
  dispose(): void;
}> {
  const sessions = new Map<string, Entry & Readonly<{ generation: number }>>();
  let activations = 0;
  let disposed = false;
  return Object.freeze({
    on(session: string, location: string, config: RequestInput): boolean {
      if (disposed || !session || !location) return false;
      try {
        const copy = structuredClone(config);
        const result = formatS4Guidance(copy);
        if (result.state === "UNAVAILABLE" && (result.reason === "INVALID" || result.reason === "CONFLICT" || result.reason === "UNKNOWN_REFERENCE")) {
          sessions.delete(session);
          return false;
        }
        sessions.set(session, { kind: "single", location, config: copy, generation: ++activations });
        return true;
      } catch {
        sessions.delete(session);
        return false;
      }
    },
    onMulti(session: string, location: string, input: S4MultiInput): boolean {
      if (disposed || !session || !location) return false;
      try {
        const copy = structuredClone(input);
        if (formatS4MultiGuidance(copy).state !== "OK") {
          sessions.delete(session);
          return false;
        }
        sessions.set(session, { kind: "multi", location, input: copy, generation: ++activations });
        return true;
      } catch {
        sessions.delete(session);
        return false;
      }
    },
    off(session: string): void { sessions.delete(session); },
    status(session: string, location: string): Readonly<{ state: "ON" | "OFF"; advisoryOnly: true }> {
      const entry = sessions.get(session);
      return Object.freeze({ state: !disposed && entry?.location === location ? "ON" : "OFF", advisoryOnly: true });
    },
    guidance(session: string, location: string): S4Guidance | undefined {
      const entry = sessions.get(session);
      if (disposed || !entry || entry.kind !== "single" || entry.location !== location) return undefined;
      return formatS4Guidance(entry.config);
    },
    guidanceText(session: string, location: string): string | undefined {
      const entry = sessions.get(session);
      if (disposed || !entry || entry.kind !== "multi" || entry.location !== location) return undefined;
      const result = formatS4MultiGuidance(entry.input);
      return result.state === "OK" ? result.text : undefined;
    },
    statusSnapshot(session: string, location: string): S4StatusSnapshot {
      if (disposed) return unavailable("DISPOSED");
      const entry = sessions.get(session);
      if (entry === undefined) return Object.freeze({ state: "OFF", advisoryOnly: true });
      if (entry.location !== location) return unavailable("LOCATION_MISMATCH");
      if (entry.kind !== "multi") return unavailable("UNSUPPORTED_ENTRY");
      try {
        return snapshotOf(entry.input);
      } catch {
        return unavailable("SNAPSHOT_INVALID");
      }
    },
    routingProjection(session: string, location: string): S4SubagentRoutingProjection {
      if (disposed) return Object.freeze({ state: "UNAVAILABLE" });
      const active = sessions.get(session);
      if (active === undefined) return Object.freeze({ state: "OFF" });
      if (active.location !== location || active.kind !== "multi") return Object.freeze({ state: "UNAVAILABLE" });
      try {
        // Reuse the real resolver path, consuming its structured entries rather than display/status text.
        const resolved = formatS4MultiGuidance(active.input);
        if (resolved.state !== "OK" || resolved.entries.length === 0 || resolved.entries.length > S4_MAX_REQUESTS) {
          return Object.freeze({ state: "UNAVAILABLE" });
        }
        const entries = resolved.entries.map((item) => {
          if (!safeId(item.id)) throw new Error("invalid request identity");
          if (item.state !== "CANDIDATE_ONLY") {
            return Object.freeze({
              requestID: item.id,
              ...(safeId(item.nativeAgent) ? { nativeAgent: item.nativeAgent } : {}),
              state: "UNAVAILABLE" as const,
            });
          }
          const candidate = safeModel(item.candidate);
          if (candidate === undefined || !safeId(item.nativeAgent)) throw new Error("invalid resolved candidate");
          return Object.freeze({
            requestID: item.id,
            nativeAgent: item.nativeAgent,
            state: "CANDIDATE_ONLY" as const,
            candidate,
          });
        });
        return Object.freeze({
          state: "ACTIVE",
          sessionID: session,
          directory: location,
          entries: Object.freeze(entries),
        });
      } catch {
        return Object.freeze({ state: "UNAVAILABLE" });
      }
    },
    generation(session: string): number | undefined {
      return disposed ? undefined : sessions.get(session)?.generation;
    },
    dispose(): void { disposed = true; sessions.clear(); },
  });
}
