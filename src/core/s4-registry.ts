import * as z from "zod/v4";

export const s4IdSchema = z.string().min(1).max(256).regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/);
const id = s4IdSchema;
export const candidateSchema = z.strictObject({
  provider: id,
  model: id,
  variant: id.optional(),
  billingRef: id,
  enabled: z.boolean().optional(),
});
const categorySchema = z.strictObject({ id, profile: id, enabled: z.boolean() });
const profileSchema = z.strictObject({ id, enabled: z.boolean(), candidates: z.array(candidateSchema) });
const bindingSchema = z.strictObject({ agent: id, category: id, nativeAgent: id, enabled: z.boolean().optional() });
const workerSchema = z.strictObject({ category: id, nativeAgent: id, enabled: z.boolean().optional() });
const registrySchema = z.strictObject({
  categories: z.array(categorySchema),
  profiles: z.array(profileSchema),
  bindings: z.array(bindingSchema),
  workers: z.array(workerSchema),
});

export type Category = Readonly<z.infer<typeof categorySchema>>;
export type Candidate = Readonly<z.infer<typeof candidateSchema>>;
export type Profile = Readonly<{ id: string; enabled: boolean; candidates: readonly Candidate[] }>;
export type Binding = Readonly<z.infer<typeof bindingSchema>>;
export type WorkerBinding = Readonly<z.infer<typeof workerSchema>>;
export type RegistryInput = Readonly<{
  categories: readonly Category[];
  profiles: readonly Profile[];
  bindings: readonly Binding[];
  workers: readonly WorkerBinding[];
}>;
export type RegistryError = "DUPLICATE" | "UNKNOWN_REFERENCE" | "INVALID";
export type RegistryResult =
  | { readonly ok: true; readonly value: RegistryInput }
  | { readonly ok: false; readonly errors: readonly RegistryError[] };

function duplicate<T>(items: readonly T[], key: (item: T) => string): boolean {
  return new Set(items.map(key)).size !== items.length;
}

/** Validate declarations without importing or mutating the host's agent registry. */
function validateRegistryInner(input: RegistryInput, nativeAgents: ReadonlySet<string>): RegistryResult {
  const parsed = registrySchema.safeParse(input);
  if (!parsed.success || !z.set(id).safeParse(nativeAgents).success) return { ok: false, errors: Object.freeze(["INVALID"]) };
  const data = parsed.data;
  const errors: RegistryError[] = [];
  if (data.profiles.some(p => p.candidates.length === 0)) errors.push("INVALID");
  if (
    duplicate(data.categories, x => x.id) || duplicate(data.profiles, x => x.id) ||
    duplicate(data.bindings, x => JSON.stringify([x.agent, x.category])) ||
    duplicate(data.workers, x => x.category) ||
    data.profiles.some(p => duplicate(p.candidates, c => JSON.stringify([c.provider, c.model, c.variant ?? null])))
  ) errors.push("DUPLICATE");
  const categories = new Set(data.categories.map(x => x.id));
  const profiles = new Set(data.profiles.map(x => x.id));
  if (
    data.categories.some(c => !profiles.has(c.profile)) ||
    data.bindings.some(b => !categories.has(b.category) || !nativeAgents.has(b.agent) || !nativeAgents.has(b.nativeAgent)) ||
    data.workers.some(w => !categories.has(w.category) || !nativeAgents.has(w.nativeAgent))
  ) errors.push("UNKNOWN_REFERENCE");
  if (errors.length) return { ok: false, errors: Object.freeze(errors) };
  return {
    ok: true,
    value: Object.freeze({
      categories: Object.freeze(data.categories.map(c => Object.freeze(c))),
      profiles: Object.freeze(data.profiles.map(p => Object.freeze({
        ...p, candidates: Object.freeze(p.candidates.map(c => Object.freeze(c))),
      }))),
      bindings: Object.freeze(data.bindings.map(b => Object.freeze(b))),
      workers: Object.freeze(data.workers.map(w => Object.freeze(w))),
    }),
  };
}

export function validateRegistry(input: RegistryInput, nativeAgents: ReadonlySet<string>): RegistryResult {
  return Object.freeze(validateRegistryInner(input, nativeAgents));
}

/** User declarations replace a standard definition by its identity, never authority. */
function buildRegistryInner(standard: RegistryInput, user: RegistryInput, nativeAgents: ReadonlySet<string>): RegistryResult {
  const standardShape = registrySchema.safeParse(standard);
  const userShape = registrySchema.safeParse(user);
  if (!standardShape.success || !userShape.success) return { ok: false, errors: Object.freeze(["INVALID"]) };
  const s = standardShape.data;
  const u = userShape.data;
  if ([...s.profiles, ...u.profiles].some(p => p.candidates.length === 0)) {
    return { ok: false, errors: Object.freeze(["INVALID"]) };
  }
  const hasDuplicates = (x: RegistryInput): boolean =>
    duplicate(x.categories, c => c.id) || duplicate(x.profiles, p => p.id) ||
    duplicate(x.bindings, b => JSON.stringify([b.agent, b.category])) ||
    duplicate(x.workers, w => w.category) ||
    x.profiles.some(p => duplicate(p.candidates, c => JSON.stringify([c.provider, c.model, c.variant ?? null])));
  if (hasDuplicates(s) || hasDuplicates(u)) return { ok: false, errors: Object.freeze(["DUPLICATE"]) };
  const standardResult = validateRegistry(s, nativeAgents);
  if (!standardResult.ok) return standardResult;
  function merge<T>(a: readonly T[], b: readonly T[], key: (item: T) => string): T[] {
    const replacements = new Map(b.map(item => [key(item), item]));
    const result = a.map(item => replacements.get(key(item)) ?? item);
    const known = new Set(a.map(key));
    return [...result, ...b.filter(item => !known.has(key(item)))];
  }
  return validateRegistry({
    categories: merge(s.categories, u.categories, x => x.id),
    profiles: merge(s.profiles, u.profiles, x => x.id),
    bindings: merge(s.bindings, u.bindings, x => JSON.stringify([x.agent, x.category])),
    workers: merge(s.workers, u.workers, x => x.category),
  }, nativeAgents);
}

export function buildRegistry(standard: RegistryInput, user: RegistryInput, nativeAgents: ReadonlySet<string>): RegistryResult {
  return Object.freeze(buildRegistryInner(standard, user, nativeAgents));
}
