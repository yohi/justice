import { s4IdSchema, validateRegistry, type Binding, type Candidate, type Category, type Profile, type RegistryInput, type WorkerBinding } from "../s4-registry";
import { formatS4MultiGuidance, type S4MultiInput, type S4NamedRequest, type S4NativeModel } from "../s4-guidance";
import { validateRequestBase, type AgentPolicy } from "../s4-resolution";
import type { ConcreteModel, EffectiveConfig } from "./resolve-config";
import { safeAt, type ConfigReason, type ConfigResult } from "./schema";

/** One Native catalog entry. `type` absent means chat (upstream default); explicit non-chat is excluded. */
export type NativeCatalogModel = ConcreteModel & Readonly<{ enabled?: boolean; type?: string }>;
/** Native facts captured at activation time; supplied by the runtime adapter (Pure Core never reads Native). */
export type NativeSnapshot = Readonly<{
  nativeAgents: ReadonlySet<string>;
  catalog: readonly NativeCatalogModel[];
  nativeModels: ReadonlyMap<string, S4NativeModel>;
}>;

type Base = S4MultiInput["base"];
type Failure = Readonly<{ ok: false; reason: ConfigReason; at?: string }>;
class Abort extends Error {
  constructor(readonly failure: Failure) {
    super(failure.reason);
  }
}
const abort = (reason: ConfigReason, segments: ReadonlyArray<string | number> = []): never => {
  const at = safeAt(segments);
  throw new Abort(Object.freeze(at === undefined ? { ok: false as const, reason } : { ok: false as const, reason, at }));
};

const keyOf = (c: ConcreteModel): string => `${c.provider}/${c.model}${c.variant === undefined ? "" : `#${c.variant}`}`;
/** Field-wise identity (never a joined string), so a `#` inside a Native model ID cannot be read as a variant separator. */
const identityOf = (c: ConcreteModel): string => JSON.stringify([c.provider, c.model, c.variant ?? null]);
const hasHash = (c: ConcreteModel): boolean => [c.provider, c.model, c.variant ?? ""].some((v) => v.includes("#"));
const AGENT_PROFILE = "a:";
const CATEGORY_PROFILE = "c:";

function immutableSet<T>(items: Iterable<T>): ReadonlySet<T> {
  const s = new Set<T>(items);
  const deny = (): never => {
    throw new TypeError("immutable set");
  };
  Object.defineProperties(s, { add: { value: deny }, delete: { value: deny }, clear: { value: deny } });
  return Object.freeze(s);
}
function immutableMap<K, V>(entries: Iterable<readonly [K, V]>): ReadonlyMap<K, V> {
  const m = new Map<K, V>(entries);
  const deny = (): never => {
    throw new TypeError("immutable map");
  };
  Object.defineProperties(m, { set: { value: deny }, delete: { value: deny }, clear: { value: deny } });
  return Object.freeze(m);
}
const freezeAll = <T extends object>(items: readonly T[]): readonly T[] => Object.freeze(items.map((x) => Object.freeze({ ...x })));

/**
 * Compile an EffectiveConfig into the existing S4 multi-request input (design 6.4 step 5-6, 7.1).
 * Order: generated-ID structure -> Global Policy concrete references -> existing common base checks.
 * Per-request outcomes are left to the existing Resolver; candidates outside a Policy-allowed set are
 * excluded by the Resolver (CANDIDATE_EXCLUDED), never rejected configuration-wide.
 */
export function compileConfig(config: EffectiveConfig, native: NativeSnapshot): ConfigResult<S4MultiInput> {
  try {
    return Object.freeze({ ok: true as const, value: compile(config, native) });
  } catch (e) {
    if (e instanceof Abort) return e.failure;
    throw e;
  }
}

function profileId(prefix: string, id: string, seen: Set<string>, path: ReadonlyArray<string>): string {
  const out = `${prefix}${id}`;
  // The collision branch is defensive and unreachable for valid input: distinct `a:`/`c:` prefixes over unique map keys.
  if (!s4IdSchema.safeParse(out).success || seen.has(out)) abort("STRUCTURE_INVALID", path);
  seen.add(out);
  return out;
}

function compile(config: EffectiveConfig, native: NativeSnapshot): S4MultiInput {
  // 1. Deterministic typed candidate Profile IDs (separate namespace from configuration Profiles).
  const seen = new Set<string>();
  const agentProfile = new Map<string, string>();
  const categoryProfile = new Map<string, string>();
  for (const id of config.agents.keys()) agentProfile.set(id, profileId(AGENT_PROFILE, id, seen, ["agents", id]));
  for (const id of config.categories.keys()) categoryProfile.set(id, profileId(CATEGORY_PROFILE, id, seen, ["categories", id]));

  // 2. Global Policy is the only source of billingRef/availability. Policy keys are canonical provider/model[#variant].
  const policyModels = config.policy.models ?? {};
  const known = new Map<string, ConcreteModel>();
  const learn = (c: ConcreteModel): void => {
    if (!known.has(keyOf(c))) known.set(keyOf(c), c);
  };
  for (const list of config.aliases.values()) list.forEach(learn);
  for (const a of config.agents.values()) a.candidates.forEach(learn);
  for (const c of config.categories.values()) c.candidates.forEach(learn);
  for (const r of config.requests.values()) if (r.explicit !== undefined) learn(r.explicit);
  // A Native ID containing "#" is ambiguous in the canonical Policy key form; it can never match a Policy entry.
  native.catalog.filter((m) => !hasHash(m)).forEach(learn);

  const candidates = new Map<string, Candidate>();
  const availabilityOf = new Map<string, "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN">();
  for (const [key, entry] of Object.entries(policyModels)) {
    const c = known.get(key);
    if (c === undefined) continue; // Not referenced by config nor offered by Native: cannot affect any resolution.
    candidates.set(key, Object.freeze(c.variant === undefined
      ? { provider: c.provider, model: c.model, billingRef: entry.billingRef }
      : { provider: c.provider, model: c.model, variant: c.variant, billingRef: entry.billingRef }));
    availabilityOf.set(key, entry.availability);
  }
  const policyCandidate = (c: ConcreteModel, path: ReadonlyArray<string>): Candidate =>
    candidates.get(keyOf(c)) ?? abort("POLICY_REFERENCE_MISSING", path);
  const chain = (list: readonly ConcreteModel[], path: ReadonlyArray<string>): readonly Candidate[] =>
    Object.freeze(list.map((c) => policyCandidate(c, path)));

  for (const [name, list] of config.aliases) chain(list, ["modelAliases", name]);
  const profiles: Profile[] = [];
  for (const [id, a] of config.agents) {
    profiles.push(Object.freeze({ id: agentProfile.get(id) as string, enabled: true, candidates: chain(a.candidates, ["agents", id]) }));
  }
  for (const [id, c] of config.categories) {
    profiles.push(Object.freeze({ id: categoryProfile.get(id) as string, enabled: true, candidates: chain(c.candidates, ["categories", id]) }));
  }
  const policyAgents = config.policy.agents ?? {};
  const allowedOf = (id: string): readonly Candidate[] => {
    const entry = Object.hasOwn(policyAgents, id) ? policyAgents[id] : undefined;
    return Object.freeze((entry?.models ?? []).flatMap((ref) => {
      const c = candidates.get(ref);
      if (c !== undefined) return [c];
      // Defined in Global Policy but unused by any chain and absent from the Native catalog:
      // CANDIDATE_EXCLUDED (7.1), it could never pass the catalog filter. Only a truly missing Policy entry is config-wide.
      if (Object.hasOwn(policyModels, ref)) return [];
      return abort("POLICY_REFERENCE_MISSING", ["policy", "agents", id, "models"]);
    }));
  };
  for (const id of Object.keys(policyAgents)) allowedOf(id);

  // 3. Explicit relations only: Agent-declared x Policy-allowed Categories, declared Category workers.
  const approvedCategories = (id: string): readonly string[] => {
    const declared = config.agents.get(id)?.categories ?? [];
    const entry = Object.hasOwn(policyAgents, id) ? policyAgents[id] : undefined;
    const allowed = new Set(entry?.categories ?? []);
    return Object.freeze(declared.filter((c) => allowed.has(c)));
  };
  const categories: Category[] = [];
  const workers: WorkerBinding[] = [];
  const allowedCategoryWorkerBindings: { categoryId: string; workerAgentId: string; profileId: string }[] = [];
  for (const [id, c] of config.categories) {
    const profile = categoryProfile.get(id) as string;
    categories.push({ id, profile, enabled: true });
    if (c.agent === undefined) continue;
    workers.push({ category: id, nativeAgent: c.agent });
    if (approvedCategories(c.agent).includes(id)) {
      allowedCategoryWorkerBindings.push({ categoryId: id, workerAgentId: c.agent, profileId: profile });
    }
  }
  const bindings: Binding[] = [];
  const allowedAgentCategoryBindings: { agentId: string; categoryId: string; profileId: string }[] = [];
  const agents: AgentPolicy[] = [];
  for (const id of config.agents.keys()) {
    const approved = approvedCategories(id);
    for (const category of approved) {
      bindings.push({ agent: id, category, nativeAgent: id });
      allowedAgentCategoryBindings.push({ agentId: id, categoryId: category, profileId: categoryProfile.get(category) as string });
    }
    agents.push(Object.freeze({ agent: id, profile: agentProfile.get(id) as string, categories: approved, allowed: allowedOf(id) }));
  }

  // 4. Native catalog: exact Policy key (variant included), enabled, chat (absent type = chat).
  const byIdentity = new Map([...candidates.values()].map((c) => [identityOf(c), c] as const));
  const catalog = native.catalog
    .filter((m) => m.enabled !== false && (m.type ?? "chat") === "chat")
    .flatMap((m) => {
      const c = byIdentity.get(identityOf(m));
      return c === undefined ? [] : [c];
    });

  const registry: RegistryInput = Object.freeze({
    categories: freezeAll(categories),
    profiles: Object.freeze(profiles),
    bindings: freezeAll(bindings),
    workers: freezeAll(workers),
  });
  const ownerAllowed = Object.freeze([...candidates.values()]);
  const availability = Object.freeze([...candidates].map(([key, candidate]) =>
    Object.freeze({ candidate, state: availabilityOf.get(key) ?? ("UNKNOWN" as const) })));
  const base: Base = Object.freeze({
    registry,
    nativeAgents: immutableSet(native.nativeAgents),
    agents: Object.freeze(agents),
    ownerAllowed,
    allowedAgentCategoryBindings: freezeAll(allowedAgentCategoryBindings),
    allowedCategoryWorkerBindings: freezeAll(allowedCategoryWorkerBindings),
    catalog: Object.freeze(catalog),
    availability,
    categoryAgentProfile: "IGNORE" as const,
  });

  // 5. Requests keep their own agent/category IDs (unknown IDs are diagnosed per request by the Resolver).
  const requests: S4NamedRequest[] = [];
  for (const [id, r] of config.requests) {
    const value: { id: string; agent?: string; category?: string; explicit?: Candidate; allowFallback?: boolean } = { id };
    if (r.agent !== undefined) value.agent = r.agent;
    if (r.category !== undefined) value.category = r.category;
    if (r.explicit !== undefined) value.explicit = policyCandidate(r.explicit, ["requests", id, "explicit"]);
    if (r.allowFallback !== undefined) value.allowFallback = r.allowFallback;
    requests.push(Object.freeze(value));
  }

  const compiled: S4MultiInput = Object.freeze({
    base,
    requests: Object.freeze(requests),
    nativeModels: immutableMap([...native.nativeModels].map(([k, v]) => [k, Object.freeze({ ...v })] as const)),
  });

  // 6. Existing common checks; any configuration-wide failure is BASE_INVALID (existing reason not exposed).
  if (!validateRegistry(registry, base.nativeAgents).ok) abort("BASE_INVALID");
  if (validateRequestBase(base) !== undefined) abort("BASE_INVALID");
  if (formatS4MultiGuidance(compiled).state !== "OK") abort("BASE_INVALID");
  return compiled;
}
