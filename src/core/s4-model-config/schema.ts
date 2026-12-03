import * as z from "zod/v4";
import { s4IdSchema } from "../s4-registry";

/** Fixed reason vocabulary (design 7.1 / 8.1). Internal; never exposed through public RPC. */
export type ConfigReason =
  | "INVALID_UTF8" | "JSONC_SYNTAX" | "DUPLICATE_KEY" | "RESERVED_KEY" | "LIMIT_EXCEEDED"
  | "INVALID_SCHEMA" | "MIXED_FORMAT" | "UNKNOWN_PROFILE" | "UNKNOWN_ALIAS" | "ALIAS_CYCLE"
  | "INVALID_MODEL_REF" | "DUPLICATE_CANDIDATE" | "POLICY_REFERENCE_MISSING" | "STRUCTURE_INVALID"
  | "BASE_INVALID" | "ROOT_UNVERIFIED" | "READ_UNAVAILABLE";

/** `at` is a bounded, sanitized config key path only; never raw paths or messages. */
export type ConfigResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; reason: ConfigReason; at?: string }>;

/**
 * Minimal canonical definition of the concrete model shape and injected parser type.
 * Task 2 takes these over (resolve-config.ts) and this module re-exports from there.
 */
export type ConcreteModel = Readonly<{ provider: string; model: string; variant?: string }>;
export type ParseConcrete = (ref: string) => ConfigResult<ConcreteModel>;

export const CONFIG_LIMITS = Object.freeze({
  maxFileBytes: 256 * 1024,
  maxDepth: 32,
  maxMapEntries: 64,
  maxChain: 16,
  maxRequests: 16,
  maxExpansionTotal: 1024,
  maxGuidanceChars: 8192,
});

export const RESERVED_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$/;
/** Join key segments only when each is a safe identifier; otherwise omit `at`. */
export function safeAt(segments: ReadonlyArray<string | number>): string | undefined {
  if (segments.length === 0) return undefined;
  const out: string[] = [];
  for (const s of segments) {
    if (typeof s === "number") out.push(`[${s}]`);
    else if (SAFE_SEGMENT.test(s) && !RESERVED_KEYS.has(s)) out.push(s);
    else return undefined;
  }
  return out.join(".");
}

const fail = (reason: ConfigReason, segments: ReadonlyArray<string | number> = []): ConfigResult<never> => {
  const at = safeAt(segments);
  return Object.freeze(at === undefined ? { ok: false as const, reason } : { ok: false as const, reason, at });
};

const id = s4IdSchema;
const refString = z.string().min(1).max(1024);
const refObject = z.strictObject({ model: refString, variant: id.optional() });
const modelRef = z.union([refString, refObject]);
const singleSpec = z.strictObject({ model: refString, variant: id.optional() });
const chainSpec = z.strictObject({ models: z.array(modelRef).min(1).max(CONFIG_LIMITS.maxChain) });
const modelSpec = z.union([singleSpec, chainSpec]);
const categoryList = z.array(id).max(CONFIG_LIMITS.maxMapEntries);

const aliasDef = modelSpec;
const agentDef = z.union([
  z.strictObject({ model: refString, variant: id.optional(), categories: categoryList.optional() }),
  z.strictObject({ models: z.array(modelRef).min(1).max(CONFIG_LIMITS.maxChain), categories: categoryList.optional() }),
]);
const categoryDef = z.union([
  z.strictObject({ model: refString, variant: id.optional(), agent: id.optional() }),
  z.strictObject({ models: z.array(modelRef).min(1).max(CONFIG_LIMITS.maxChain), agent: id.optional() }),
]);
const requestDef = z
  .strictObject({
    agent: id.optional(),
    category: id.optional(),
    explicit: modelRef.optional(),
    allowFallback: z.boolean().optional(),
  })
  .refine((r) => r.agent !== undefined || r.category !== undefined);

const map = <T extends z.ZodType>(v: T) => z.record(id, v);
const aliasMap = map(aliasDef);
const agentMap = map(agentDef);
const categoryMap = map(categoryDef);
const profileOverlay = z.strictObject({
  modelAliases: aliasMap.optional(),
  agents: agentMap.optional(),
  categories: categoryMap.optional(),
});
const policy = z.strictObject({
  models: z
    .record(
      z.string().min(1).max(1024),
      z.strictObject({ billingRef: id, availability: z.enum(["AVAILABLE", "UNAVAILABLE", "UNKNOWN"]) }),
    )
    .optional(),
  agents: z
    .record(id, z.strictObject({ models: z.array(z.string().min(1).max(1024)).max(1024), categories: categoryList.optional() }))
    .optional(),
});

const layerShape = {
  schemaVersion: z.literal(1),
  activeProfile: id.optional(),
  modelAliases: aliasMap.optional(),
  agents: agentMap.optional(),
  categories: categoryMap.optional(),
  requests: map(requestDef).optional(),
  profiles: map(profileOverlay).optional(),
};
const globalSchema = z.strictObject({ ...layerShape, policy: policy.optional() });
const projectSchema = z.strictObject(layerShape);

type DeepReadonly<T> = T extends (infer U)[]
  ? ReadonlyArray<DeepReadonly<U>>
  : T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T;

export type ModelRef = string | Readonly<{ model: string; variant?: string }>;
export type ModelSpec = Readonly<{ model: string; variant?: string }> | Readonly<{ models: readonly ModelRef[] }>;
export type AliasDef = DeepReadonly<z.infer<typeof aliasDef>>;
export type AgentDef = DeepReadonly<z.infer<typeof agentDef>>;
export type CategoryDef = DeepReadonly<z.infer<typeof categoryDef>>;
export type RequestDef = DeepReadonly<z.infer<typeof requestDef>>;
export type ProfileOverlay = DeepReadonly<z.infer<typeof profileOverlay>>;
export type Policy = DeepReadonly<z.infer<typeof policy>>;
export type RawLayer = DeepReadonly<z.infer<typeof globalSchema>>;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Iterative structural scan: reserved own keys and container depth (root = 1). Cycle-safe via depth bound. */
function inspectStructure(input: unknown): ConfigResult<true> {
  type Frame = { v: unknown; depth: number; path: ReadonlyArray<string | number> };
  const stack: Frame[] = [{ v: input, depth: 1, path: [] }];
  while (stack.length > 0) {
    const f = stack.pop() as Frame;
    if (typeof f.v !== "object" || f.v === null) continue;
    if (f.depth > CONFIG_LIMITS.maxDepth) return fail("LIMIT_EXCEEDED", f.path);
    if (Array.isArray(f.v)) {
      f.v.forEach((child, i) => stack.push({ v: child, depth: f.depth + 1, path: [...f.path, i] }));
      continue;
    }
    for (const key of Object.getOwnPropertyNames(f.v)) {
      if (RESERVED_KEYS.has(key)) return fail("RESERVED_KEY", f.path);
      stack.push({ v: (f.v as Record<string, unknown>)[key], depth: f.depth + 1, path: [...f.path, key] });
    }
  }
  return { ok: true, value: true };
}

const MAP_FIELDS = ["modelAliases", "agents", "categories", "profiles"] as const;

function checkLimits(input: Record<string, unknown>): ConfigResult<true> {
  const over = (v: unknown, max: number) => isRecord(v) && Object.keys(v).length > max;
  for (const f of MAP_FIELDS) if (over(input[f], CONFIG_LIMITS.maxMapEntries)) return fail("LIMIT_EXCEEDED", [f]);
  if (over(input["requests"], CONFIG_LIMITS.maxRequests)) return fail("LIMIT_EXCEEDED", ["requests"]);
  const chainOver = (spec: unknown): boolean =>
    isRecord(spec) && Array.isArray(spec["models"]) && spec["models"].length > CONFIG_LIMITS.maxChain;
  const scanChains = (f: string, v: unknown): ConfigResult<true> | undefined => {
    if (!isRecord(v)) return undefined;
    for (const [k, spec] of Object.entries(v)) if (chainOver(spec)) return fail("LIMIT_EXCEEDED", [f, k]);
    return undefined;
  };
  for (const f of ["modelAliases", "agents", "categories"] as const) {
    const r = scanChains(f, input[f]);
    if (r) return r;
  }
  const profiles = input["profiles"];
  if (isRecord(profiles)) {
    for (const [pk, overlay] of Object.entries(profiles)) {
      if (!isRecord(overlay)) continue;
      for (const f of ["modelAliases", "agents", "categories"] as const) {
        if (over(overlay[f], CONFIG_LIMITS.maxMapEntries)) return fail("LIMIT_EXCEEDED", ["profiles", pk, f]);
        const r = scanChains(f, overlay[f]);
        if (r) return fail("LIMIT_EXCEEDED", ["profiles", pk, f]);
      }
    }
  }
  return { ok: true, value: true };
}

function deepFreeze<T>(v: T): T {
  if (typeof v === "object" && v !== null && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const child of Object.values(v as Record<string, unknown>)) deepFreeze(child);
  }
  return v;
}

/** Validate an already-decoded layer. Rejects unknown fields/versions, project policy, reserved keys, depth > 32. */
export function parseLayer(input: unknown, scope: "global" | "project"): ConfigResult<RawLayer> {
  const structure = inspectStructure(input);
  if (!structure.ok) return structure;
  if (!isRecord(input)) return fail("INVALID_SCHEMA");
  const limits = checkLimits(input);
  if (!limits.ok) return limits;
  const parsed = (scope === "global" ? globalSchema : projectSchema).safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const path = (first?.path ?? []).filter((p): p is string | number => typeof p === "string" || typeof p === "number");
    return fail("INVALID_SCHEMA", path.slice(0, 3));
  }
  return Object.freeze({ ok: true as const, value: deepFreeze(parsed.data as RawLayer) });
}
