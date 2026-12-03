import { CONFIG_LIMITS, safeAt } from "./schema";
import type {
  AgentDef,
  AliasDef,
  CategoryDef,
  ConfigReason,
  ConfigResult,
  ModelRef,
  Policy,
  ProfileOverlay,
  RawLayer,
  RequestDef,
} from "./schema";

/** Canonical concrete model shape and the injected parser port (Pure Core never imports Native/Runtime). */
export type ConcreteModel = Readonly<{ provider: string; model: string; variant?: string }>;
export type ParseConcrete = (ref: string) => ConfigResult<ConcreteModel>;

/** Structural modern input; runtime `LoadedConfig` (kind: "modern") is assignable to this without a core->runtime import. */
export type ModernConfigInput = Readonly<{
  global?: RawLayer;
  project?: RawLayer;
  revision: string;
}>;

export type SourceLayer = "global" | "project" | "profile";
export type DefinitionSource = Readonly<{
  /** Layer that supplied the winning (whole-replaced) definition. `profile` = selected Profile overlay. */
  layer: SourceLayer;
  /** Alias IDs directly referenced by this definition (first-appearance order, unique). */
  aliasRefs: readonly string[];
}>;
export type SourceProjection = Readonly<{
  profile: string;
  /** Where the selected Profile definition came from; `implicit` = reserved empty `standard`. */
  profileLayer: "global" | "project" | "implicit";
  aliases: ReadonlyMap<string, DefinitionSource>;
  agents: ReadonlyMap<string, DefinitionSource>;
  categories: ReadonlyMap<string, DefinitionSource>;
  requests: ReadonlyMap<string, DefinitionSource>;
}>;

export type ExpandedAgent = Readonly<{ categories: readonly string[]; candidates: readonly ConcreteModel[] }>;
export type ExpandedCategory = Readonly<{ agent?: string; candidates: readonly ConcreteModel[] }>;
export type ExpandedRequest = Readonly<{
  agent?: string;
  category?: string;
  allowFallback?: boolean;
  explicit?: ConcreteModel;
}>;

export type EffectiveConfig = Readonly<{
  profile: string;
  revision: string;
  policy: Policy;
  aliases: ReadonlyMap<string, readonly ConcreteModel[]>;
  agents: ReadonlyMap<string, ExpandedAgent>;
  categories: ReadonlyMap<string, ExpandedCategory>;
  requests: ReadonlyMap<string, ExpandedRequest>;
  source: SourceProjection;
}>;

type Failure = Readonly<{ ok: false; reason: ConfigReason; at?: string }>;
class Abort extends Error {
  constructor(readonly failure: Failure) {
    super(failure.reason);
  }
}

type Path = ReadonlyArray<string | number>;
const abort = (reason: ConfigReason, segments: Path = []): never => {
  const at = safeAt(segments);
  throw new Abort(Object.freeze(at === undefined ? { ok: false as const, reason } : { ok: false as const, reason, at }));
};

function frozenMap<K, V>(entries: Iterable<readonly [K, V]>): ReadonlyMap<K, V> {
  const m = new Map<K, V>(entries);
  const deny = (): never => {
    throw new TypeError("immutable map");
  };
  Object.defineProperties(m, {
    set: { value: deny },
    delete: { value: deny },
    clear: { value: deny },
  });
  return Object.freeze(m);
}

function deepClone<T>(v: T): T {
  if (typeof v !== "object" || v === null) return v;
  if (Array.isArray(v)) return Object.freeze(v.map(deepClone)) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, c] of Object.entries(v as Record<string, unknown>)) out[k] = deepClone(c);
  return Object.freeze(out) as T;
}

const candidateKey = (c: ConcreteModel): string => `${c.provider}/${c.model}${c.variant === undefined ? "" : `#${c.variant}`}`;
const freezeConcrete = (c: ConcreteModel, variant: string | undefined): ConcreteModel =>
  Object.freeze(variant === undefined ? { provider: c.provider, model: c.model } : { provider: c.provider, model: c.model, variant });

type Spec = AliasDef | AgentDef | CategoryDef;
type Tagged<T> = Readonly<{ layer: "global" | "project"; def: T }>;
type Sourced<T> = Readonly<{ layer: SourceLayer; def: T }>;

function mergeTagged<T>(g: Readonly<Record<string, T>> | undefined, p: Readonly<Record<string, T>> | undefined): Map<string, Tagged<T>> {
  const out = new Map<string, Tagged<T>>();
  for (const [k, def] of Object.entries(g ?? {})) out.set(k, { layer: "global", def });
  for (const [k, def] of Object.entries(p ?? {})) out.set(k, { layer: "project", def });
  return out;
}

function limitMap(name: string, size: number): void {
  if (size > CONFIG_LIMITS.maxMapEntries) abort("LIMIT_EXCEEDED", [name]);
}

function applyOverlay<T>(
  base: Map<string, Tagged<T>>,
  overlay: Readonly<Record<string, T>> | undefined,
  name: string,
): Map<string, Sourced<T>> {
  const out = new Map<string, Sourced<T>>(base);
  for (const [k, def] of Object.entries(overlay ?? {})) out.set(k, { layer: "profile", def });
  limitMap(name, out.size);
  return out;
}

function elementsOf(spec: Spec): readonly ModelRef[] {
  if ("models" in spec) return spec.models;
  return [spec.variant === undefined ? spec.model : { model: spec.model, variant: spec.variant }];
}

export function resolveConfig(input: ModernConfigInput, parseConcrete: ParseConcrete): ConfigResult<EffectiveConfig> {
  try {
    return Object.freeze({ ok: true as const, value: build(input, parseConcrete) });
  } catch (e) {
    if (e instanceof Abort) return e.failure;
    throw e;
  }
}

function build(input: ModernConfigInput, parseConcrete: ParseConcrete): EffectiveConfig {
  const g = input.global;
  const p = input.project;

  // 1. Merge: whole-definition replacement per ID (project wins), no concat/deep merge/null removal.
  const aliasesMerged = mergeTagged<AliasDef>(g?.modelAliases, p?.modelAliases);
  const agentsMerged = mergeTagged<AgentDef>(g?.agents, p?.agents);
  const categoriesMerged = mergeTagged<CategoryDef>(g?.categories, p?.categories);
  const requestsMerged = mergeTagged<RequestDef>(g?.requests, p?.requests);
  const profilesMerged = mergeTagged<ProfileOverlay>(g?.profiles, p?.profiles);
  limitMap("modelAliases", aliasesMerged.size);
  limitMap("agents", agentsMerged.size);
  limitMap("categories", categoriesMerged.size);
  limitMap("profiles", profilesMerged.size);
  if (requestsMerged.size === 0) abort("INVALID_SCHEMA", ["requests"]);
  if (requestsMerged.size > CONFIG_LIMITS.maxRequests) abort("LIMIT_EXCEEDED", ["requests"]);

  // 2. Select and apply the Profile exactly once (no inheritance; requests/policy/activeProfile untouched).
  const profileName = p?.activeProfile ?? g?.activeProfile ?? "standard";
  const profileDef = profilesMerged.get(profileName);
  if (profileDef === undefined && profileName !== "standard") abort("UNKNOWN_PROFILE", ["activeProfile"]);
  const overlay = profileDef?.def;
  const aliasDefs = applyOverlay(aliasesMerged, overlay?.modelAliases, "modelAliases");
  const agentDefs = applyOverlay(agentsMerged, overlay?.agents, "agents");
  const categoryDefs = applyOverlay(categoriesMerged, overlay?.categories, "categories");

  // 3. Declaration-level structure.
  for (const [id, { def }] of agentDefs) {
    for (const c of def.categories ?? []) if (!categoryDefs.has(c)) abort("STRUCTURE_INVALID", ["agents", id, "categories"]);
  }
  for (const [id, { def }] of categoryDefs) {
    if (def.agent !== undefined && !agentDefs.has(def.agent)) abort("STRUCTURE_INVALID", ["categories", id, "agent"]);
  }
  const policy: Policy = deepClone(g?.policy ?? {});
  for (const [id, entry] of Object.entries(policy.agents ?? {})) {
    for (const c of entry.categories ?? []) if (!categoryDefs.has(c)) abort("STRUCTURE_INVALID", ["policy", "agents", id, "categories"]);
  }

  // 4. Alias DFS (all aliases, used or not) with visiting/visited, per-chain and total limits.
  const memo = new Map<string, readonly ConcreteModel[]>();
  const visiting = new Set<string>();
  let total = 0;

  const parse = (ref: string, path: Path): ConcreteModel => {
    let r: ConfigResult<ConcreteModel>;
    try {
      r = parseConcrete(ref);
    } catch {
      return abort("INVALID_MODEL_REF", path);
    }
    return r.ok ? r.value : abort(r.reason === "INVALID_MODEL_REF" ? "INVALID_MODEL_REF" : r.reason, path);
  };

  const expandAlias = (name: string, path: Path): readonly ConcreteModel[] => {
    const done = memo.get(name);
    if (done !== undefined) return done;
    const def = aliasDefs.get(name);
    if (def === undefined) return abort("UNKNOWN_ALIAS", path);
    if (visiting.has(name)) return abort("ALIAS_CYCLE", ["modelAliases", name]);
    visiting.add(name);
    const out = expandChain(def.def, ["modelAliases", name]);
    visiting.delete(name);
    memo.set(name, out);
    return out;
  };

  const expandRef = (ref: ModelRef, path: Path): readonly ConcreteModel[] => {
    const model = typeof ref === "string" ? ref : ref.model;
    const variant = typeof ref === "string" ? undefined : ref.variant;
    if (model.startsWith("@")) {
      const list = expandAlias(model.slice(1), path);
      if (variant === undefined) return list;
      const only = list[0];
      if (list.length !== 1 || only === undefined) return abort("INVALID_MODEL_REF", path);
      return [freezeConcrete(only, variant)];
    }
    const c = parse(model, path);
    if (variant !== undefined && c.variant !== undefined && variant !== c.variant) return abort("INVALID_MODEL_REF", path);
    return [freezeConcrete(c, variant ?? c.variant)];
  };

  const expandChain = (spec: Spec, path: Path): readonly ConcreteModel[] => {
    const out: ConcreteModel[] = [];
    const seen = new Set<string>();
    for (const el of elementsOf(spec)) {
      for (const c of expandRef(el, path)) {
        const key = candidateKey(c);
        if (seen.has(key)) return abort("DUPLICATE_CANDIDATE", path);
        seen.add(key);
        out.push(c);
        if (out.length > CONFIG_LIMITS.maxChain) return abort("LIMIT_EXCEEDED", path);
      }
    }
    total += out.length;
    if (total > CONFIG_LIMITS.maxExpansionTotal) abort("LIMIT_EXCEEDED", path);
    return Object.freeze(out);
  };

  const aliasRefsOf = (spec: Spec): readonly string[] => {
    const names: string[] = [];
    for (const el of elementsOf(spec)) {
      const m = typeof el === "string" ? el : el.model;
      if (m.startsWith("@") && !names.includes(m.slice(1))) names.push(m.slice(1));
    }
    return Object.freeze(names);
  };

  const aliases = new Map<string, readonly ConcreteModel[]>();
  const aliasSrc = new Map<string, DefinitionSource>();
  for (const [name, d] of aliasDefs) {
    aliases.set(name, expandAlias(name, ["modelAliases", name]));
    aliasSrc.set(name, Object.freeze({ layer: d.layer, aliasRefs: aliasRefsOf(d.def) }));
  }

  const agents = new Map<string, ExpandedAgent>();
  const agentSrc = new Map<string, DefinitionSource>();
  for (const [id, d] of agentDefs) {
    const candidates = expandChain(d.def, ["agents", id]);
    agents.set(id, Object.freeze({ categories: Object.freeze([...(d.def.categories ?? [])]), candidates }));
    agentSrc.set(id, Object.freeze({ layer: d.layer, aliasRefs: aliasRefsOf(d.def) }));
  }
  const categories = new Map<string, ExpandedCategory>();
  const categorySrc = new Map<string, DefinitionSource>();
  for (const [id, d] of categoryDefs) {
    const candidates = expandChain(d.def, ["categories", id]);
    categories.set(
      id,
      Object.freeze(d.def.agent === undefined ? { candidates } : { agent: d.def.agent, candidates }),
    );
    categorySrc.set(id, Object.freeze({ layer: d.layer, aliasRefs: aliasRefsOf(d.def) }));
  }

  // 5. Requests: shape retained; unknown agent/category IDs are left to the existing Resolver (T3).
  const requests = new Map<string, ExpandedRequest>();
  const requestSrc = new Map<string, DefinitionSource>();
  const explicitCandidates: ConcreteModel[] = [];
  for (const [id, d] of requestsMerged) {
    const r = d.def;
    let explicit: ConcreteModel | undefined;
    if (r.explicit !== undefined) {
      const list = expandRef(r.explicit, ["requests", id, "explicit"]);
      const only = list[0];
      if (list.length !== 1 || only === undefined) abort("INVALID_MODEL_REF", ["requests", id, "explicit"]);
      explicit = only;
      total += 1;
      if (total > CONFIG_LIMITS.maxExpansionTotal) abort("LIMIT_EXCEEDED", ["requests", id]);
      explicitCandidates.push(only as ConcreteModel);
    }
    const value: { agent?: string; category?: string; allowFallback?: boolean; explicit?: ConcreteModel } = {};
    if (r.agent !== undefined) value.agent = r.agent;
    if (r.category !== undefined) value.category = r.category;
    if (r.allowFallback !== undefined) value.allowFallback = r.allowFallback;
    if (explicit !== undefined) value.explicit = explicit;
    requests.set(id, Object.freeze(value));
    requestSrc.set(
      id,
      Object.freeze({ layer: d.layer, aliasRefs: r.explicit === undefined ? Object.freeze([]) : aliasRefsOf({ model: typeof r.explicit === "string" ? r.explicit : r.explicit.model }) }),
    );
  }

  // 6. Global Policy references: every effective concrete candidate must exist in policy.models.
  const known = new Set(Object.keys(policy.models ?? {}));
  const need = (c: ConcreteModel, path: Path): void => {
    if (!known.has(candidateKey(c))) abort("POLICY_REFERENCE_MISSING", path);
  };
  for (const [name, list] of aliases) list.forEach((c) => need(c, ["modelAliases", name]));
  for (const [id, a] of agents) a.candidates.forEach((c) => need(c, ["agents", id]));
  for (const [id, c] of categories) c.candidates.forEach((x) => need(x, ["categories", id]));
  explicitCandidates.forEach((c) => need(c, ["requests"]));
  for (const [id, entry] of Object.entries(policy.agents ?? {})) {
    for (const ref of entry.models) need(parse(ref, ["policy", "agents", id, "models"]), ["policy", "agents", id, "models"]);
  }

  const source: SourceProjection = Object.freeze({
    profile: profileName,
    profileLayer: profileDef === undefined ? ("implicit" as const) : profileDef.layer,
    aliases: frozenMap(aliasSrc),
    agents: frozenMap(agentSrc),
    categories: frozenMap(categorySrc),
    requests: frozenMap(requestSrc),
  });

  return Object.freeze({
    profile: profileName,
    revision: input.revision,
    policy,
    aliases: frozenMap(aliases),
    agents: frozenMap(agents),
    categories: frozenMap(categories),
    requests: frozenMap(requests),
    source,
  });
}
