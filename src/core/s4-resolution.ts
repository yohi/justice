import type { Candidate, RegistryInput } from "./s4-registry";
import { candidateSchema, s4IdSchema, validateRegistry } from "./s4-registry";
import * as z from "zod/v4";

export type Resolution = Readonly<{ state: "UNAVAILABLE"; reason:
  "UNAPPROVED" | "VARIANT_MISMATCH" | "UNKNOWN_AVAILABILITY" | "NO_CANDIDATE" |
  "UNKNOWN_BINDING" | "UNAPPROVED_BINDING" | "INVALID" | "UNKNOWN_REFERENCE" | "CONFLICT" | "DISABLED" | "AGENT_PROFILE_DISABLED" | "FALLBACK_DISABLED" }>
  | Readonly<{ state: "CANDIDATE_ONLY"; candidate: Candidate }>;

export type ResolutionInput = Readonly<{
  candidates: readonly Candidate[];
  allowed: readonly Candidate[];
  availability: readonly Readonly<{ candidate: Candidate; state: "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN" }>[];
  bindings: readonly Readonly<{ candidate: Candidate; nativeAgent: string }>[];
  explicit?: Candidate;
  allowFallback?: boolean;
}>;

function same(a: Candidate, b: Candidate): boolean {
  return a.provider === b.provider && a.model === b.model && a.variant === b.variant && a.billingRef === b.billingRef;
}

const availabilitySchema = z.array(z.strictObject({
  candidate: candidateSchema,
  state: z.enum(["AVAILABLE", "UNAVAILABLE", "UNKNOWN"]),
}));
const resolutionSchema = z.strictObject({
  candidates: z.array(candidateSchema),
  allowed: z.array(candidateSchema),
  availability: availabilitySchema,
  bindings: z.array(z.strictObject({ candidate: candidateSchema, nativeAgent: s4IdSchema })),
  explicit: candidateSchema.optional(),
  allowFallback: z.boolean().optional(),
});

function duplicateCandidates(items: readonly Candidate[]): boolean {
  const keys = items.map(c => JSON.stringify([c.provider, c.model, c.variant ?? null]));
  return new Set(keys).size !== keys.length;
}

/** Candidate selection is neither dispatchability nor proof of Owner authority. */
function resolveModelInner(input: ResolutionInput): Resolution {
  if (!resolutionSchema.safeParse(input).success) return { state: "UNAVAILABLE", reason: "INVALID" };
  if (duplicateCandidates(input.candidates) || duplicateCandidates(input.allowed) ||
    duplicateCandidates(input.availability.map(a => a.candidate))) {
    return { state: "UNAVAILABLE", reason: "CONFLICT" };
  }
  if (input.explicit && !input.candidates.some(c => c.enabled !== false && same(c, input.explicit!))) {
    return { state: "UNAVAILABLE", reason: "UNAPPROVED" };
  }
  const pool = input.explicit === undefined ? input.candidates : [input.explicit];
  let sawAllowed = false;
  for (const [i, candidate] of pool.entries()) {
    if (candidate.enabled === false) continue;
    if (!input.allowed.some(a => a.enabled !== false && same(a, candidate))) {
      if (input.explicit) return { state: "UNAVAILABLE", reason: "UNAPPROVED" };
      continue;
    }
    sawAllowed = true;
    const matches = input.availability.filter(a => same(a.candidate, candidate));
    if (matches.length > 1) return { state: "UNAVAILABLE", reason: "CONFLICT" };
    if (matches.length === 0 || matches[0]?.state === "UNKNOWN") {
      return { state: "UNAVAILABLE", reason: "UNKNOWN_AVAILABILITY" };
    }
    if (matches[0]?.state === "UNAVAILABLE") {
      const hasNext = pool.slice(i + 1).some(c => c.enabled !== false && input.allowed.some(a => a.enabled !== false && same(a, c)));
      if (input.explicit || !hasNext) return { state: "UNAVAILABLE", reason: "NO_CANDIDATE" };
      if (input.allowFallback !== true) return { state: "UNAVAILABLE", reason: "FALLBACK_DISABLED" };
      continue;
    }
    if (matches[0]?.state !== "AVAILABLE") return { state: "UNAVAILABLE", reason: "INVALID" };
    return { state: "CANDIDATE_ONLY", candidate: Object.freeze({ ...candidate }) };
  }
  return { state: "UNAVAILABLE", reason: sawAllowed ? "NO_CANDIDATE" : "UNAPPROVED" };
}

export function resolveModel(input: ResolutionInput): Resolution {
  return Object.freeze(resolveModelInner(input));
}

export type AgentPolicy = Readonly<{
  agent: string;
  profile: string;
  categories: readonly string[];
  allowed: readonly Candidate[];
}>;
export type RequestInput = Readonly<{
  registry: RegistryInput;
  nativeAgents: ReadonlySet<string>;
  agent?: string;
  category?: string;
  agents: readonly AgentPolicy[];
  ownerAllowed: readonly Candidate[];
  allowedAgentCategoryBindings: readonly Readonly<{ agentId: string; categoryId: string; profileId: string }>[];
  allowedCategoryWorkerBindings: readonly Readonly<{ categoryId: string; workerAgentId: string; profileId: string }>[];
  catalog: readonly Candidate[];
  availability: ResolutionInput["availability"];
  explicit?: Candidate;
  allowFallback?: boolean;
  /**
   * How the Agent Profile participates when a Category is requested (Category-only / Agent+Category).
   * RESTRICT (default, legacy): candidates are also limited to the Agent Profile, so existing permissions never widen.
   * IGNORE: the Category Profile alone supplies candidates; still bounded by Agent.allowed, Owner allowed and the catalog.
   * Agent-only requests always use the Agent Profile.
   */
  categoryAgentProfile?: "RESTRICT" | "IGNORE";
}>;

const requestSchema = z.strictObject({
  registry: z.unknown(),
  nativeAgents: z.set(s4IdSchema),
  agent: s4IdSchema.optional(),
  category: s4IdSchema.optional(),
  agents: z.array(z.strictObject({
    agent: s4IdSchema,
    profile: s4IdSchema,
    categories: z.array(s4IdSchema),
    allowed: z.array(candidateSchema),
  })),
  ownerAllowed: z.array(candidateSchema),
  allowedAgentCategoryBindings: z.array(z.strictObject({ agentId: s4IdSchema, categoryId: s4IdSchema, profileId: s4IdSchema })),
  allowedCategoryWorkerBindings: z.array(z.strictObject({ categoryId: s4IdSchema, workerAgentId: s4IdSchema, profileId: s4IdSchema })),
  catalog: z.array(candidateSchema),
  availability: availabilitySchema,
  explicit: candidateSchema.optional(),
  allowFallback: z.boolean().optional(),
  categoryAgentProfile: z.enum(["RESTRICT", "IGNORE"]).optional(),
});

type BaseCheck = Readonly<{ ok: true; registry: RegistryInput }> | Readonly<{ ok: false; resolution: Resolution }>;

/** Structural checks shared by every request of one configuration (agent/category are not consulted). */
function checkBase(input: RequestInput): BaseCheck {
  const fail = (reason: Extract<Resolution, { state: "UNAVAILABLE" }>["reason"]): BaseCheck =>
    ({ ok: false, resolution: { state: "UNAVAILABLE", reason } });
  if (!requestSchema.safeParse(input).success) return fail("INVALID");
  if (duplicateCandidates(input.ownerAllowed) || duplicateCandidates(input.catalog) ||
    new Set(input.allowedAgentCategoryBindings.map(b => JSON.stringify([b.agentId, b.categoryId, b.profileId]))).size !== input.allowedAgentCategoryBindings.length ||
    new Set(input.allowedCategoryWorkerBindings.map(b => JSON.stringify([b.categoryId, b.workerAgentId, b.profileId]))).size !== input.allowedCategoryWorkerBindings.length ||
    duplicateCandidates(input.availability.map(a => a.candidate)) ||
    new Set(input.agents.map(a => a.agent)).size !== input.agents.length ||
    input.agents.some(a => duplicateCandidates(a.allowed) || new Set(a.categories).size !== a.categories.length)) {
    return fail("CONFLICT");
  }
  const checked = validateRegistry(input.registry, input.nativeAgents);
  if (!checked.ok) return fail(checked.errors.includes("DUPLICATE") ? "CONFLICT" : checked.errors.includes("UNKNOWN_REFERENCE") ? "UNKNOWN_REFERENCE" : "INVALID");
  if (input.agents.some(a => !input.nativeAgents.has(a.agent) ||
    !checked.value.profiles.some(p => p.id === a.profile) ||
    a.categories.some(id => !checked.value.categories.some(c => c.id === id)))) {
    return fail("UNKNOWN_REFERENCE");
  }
  return { ok: true, registry: checked.value };
}

/** Returns the configuration-wide failure, or undefined when every request may be resolved individually. */
export function validateRequestBase(input: RequestInput): Resolution | undefined {
  const base = checkBase(input);
  return base.ok ? undefined : Object.freeze(base.resolution);
}

/** Resolve logical bindings only. The caller must not treat this as authorization. */
function resolveRequestInner(input: RequestInput): Resolution {
  const base = checkBase(input);
  if (!base.ok) return base.resolution;
  const registry = base.registry;
  if (!input.agent && !input.category) return { state: "UNAVAILABLE", reason: "INVALID" };
  const workerBinding = input.category && !input.agent ? registry.workers.find(w => w.category === input.category) : undefined;
  const effectiveAgent = input.agent ?? workerBinding?.nativeAgent;
  const agent = effectiveAgent ? input.agents.filter(a => a.agent === effectiveAgent) : [];
  if (agent.length > 1) return { state: "UNAVAILABLE", reason: "CONFLICT" };
  if (input.agent && (!input.nativeAgents.has(input.agent) || !agent[0])) return { state: "UNAVAILABLE", reason: "UNKNOWN_REFERENCE" };
  const category = input.category ? registry.categories.find(c => c.id === input.category) : undefined;
  if (input.category && !category) return { state: "UNAVAILABLE", reason: "UNKNOWN_REFERENCE" };
  if (category && !category.enabled) return { state: "UNAVAILABLE", reason: "DISABLED" };
  if (category && agent[0] && !agent[0].categories.includes(category.id)) return { state: "UNAVAILABLE", reason: "UNAPPROVED" };
  if (category && input.agent) {
    const binding = registry.bindings.find(b => b.agent === input.agent && b.category === category.id);
    if (!binding) return { state: "UNAVAILABLE", reason: "UNKNOWN_BINDING" };
    if (binding.enabled === false) return { state: "UNAVAILABLE", reason: "DISABLED" };
    if (binding.nativeAgent !== input.agent || !input.allowedAgentCategoryBindings.some(b =>
      b.agentId === input.agent && b.categoryId === category.id && b.profileId === category.profile)) {
      return { state: "UNAVAILABLE", reason: "UNAPPROVED_BINDING" };
    }
  }
  if (category && !input.agent) {
    const worker = registry.workers.find(w => w.category === category.id);
    if (!worker) return { state: "UNAVAILABLE", reason: "UNKNOWN_BINDING" };
    if (worker.enabled === false) return { state: "UNAVAILABLE", reason: "DISABLED" };
    if (!input.allowedCategoryWorkerBindings.some(b =>
      b.categoryId === category.id && b.workerAgentId === worker.nativeAgent && b.profileId === category.profile)) {
      return { state: "UNAVAILABLE", reason: "UNAPPROVED_BINDING" };
    }
    if (!agent[0]) return { state: "UNAVAILABLE", reason: "UNKNOWN_REFERENCE" };
  }
  const profileId = category?.profile ?? agent[0]?.profile;
  const profile = registry.profiles.find(p => p.id === profileId);
  if (!profile) return { state: "UNAVAILABLE", reason: "UNKNOWN_REFERENCE" };
  // The Agent Profile is the candidate source for Agent-only requests; for Category requests it is a restriction only in RESTRICT mode.
  const agentProfile = agent[0] && (!category || input.categoryAgentProfile !== "IGNORE")
    ? registry.profiles.find(p => p.id === agent[0]?.profile) : undefined;
  if (agent[0] && (!category || input.categoryAgentProfile !== "IGNORE") && !agentProfile) return { state: "UNAVAILABLE", reason: "UNKNOWN_REFERENCE" };
  if (!profile.enabled) return { state: "UNAVAILABLE", reason: category ? "DISABLED" : "AGENT_PROFILE_DISABLED" };
  if (agentProfile && !agentProfile.enabled) return { state: "UNAVAILABLE", reason: "AGENT_PROFILE_DISABLED" };
  const allowed = input.ownerAllowed.filter(c => c.enabled !== false && input.catalog.some(x => x.enabled !== false && same(x, c)) &&
    (!agent[0] || agent[0].allowed.some(x => x.enabled !== false && same(x, c))) &&
    (!agentProfile || agentProfile.candidates.some(x => x.enabled !== false && same(x, c))));
  const candidates = profile.candidates.filter(c => allowed.some(a => same(a, c)));
  if (input.explicit && !profile.candidates.some(c => c.enabled !== false && same(c, input.explicit!))) return { state: "UNAVAILABLE", reason: "UNAPPROVED" };
  return resolveModel({ candidates, allowed, availability: input.availability, bindings: [], ...(input.explicit ? { explicit: input.explicit } : {}), ...(input.allowFallback === undefined ? {} : { allowFallback: input.allowFallback }) });
}

export function resolveRequest(input: RequestInput): Resolution {
  return Object.freeze(resolveRequestInner(input));
}
