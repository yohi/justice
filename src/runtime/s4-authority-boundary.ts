import * as z from "zod/v4";
import { candidateSchema, s4IdSchema } from "../core/s4-registry";
import { resolveRequest, type RequestInput, type Resolution } from "../core/s4-resolution";

/**
 * Unwired boundary component. The caller must protect the port, factory,
 * process, policy source and activation channel. A port response is NOT proof
 * of human origin or an agent-resistant trust boundary. Do not wire to runtime
 * until those conditions and revocation are independently established.
 */
const bindingSchema = z.strictObject({
  session: s4IdSchema, location: s4IdSchema, policy: s4IdSchema,
  revision: s4IdSchema, activation: s4IdSchema,
});
const policySchema = z.strictObject({
  ownerAllowed: z.array(candidateSchema),
  allowedAgentCategoryBindings: z.array(z.strictObject({
    agentId: s4IdSchema, categoryId: s4IdSchema, profileId: s4IdSchema,
  })),
  allowedCategoryWorkerBindings: z.array(z.strictObject({
    categoryId: s4IdSchema, workerAgentId: s4IdSchema, profileId: s4IdSchema,
  })),
  allowFallback: z.boolean(),
  /** Billing conditions the Owner has approved; a candidate whose billingRef is absent here is never resolved. */
  approvedBillingRefs: z.array(s4IdSchema),
  /** Absolute expiry (epoch ms). A policy without a bounded expiry is rejected. */
  expiresAt: z.number().int().positive(),
  revoked: z.boolean(),
});
const snapshotSchema = z.strictObject({ binding: bindingSchema, policy: policySchema });
const MAX_POLICY_TTL_MS = 24 * 60 * 60 * 1_000;
type Binding = Readonly<z.infer<typeof bindingSchema>>;
type Snapshot = z.infer<typeof snapshotSchema>;
type Request = Omit<RequestInput, "ownerAllowed" | "allowedAgentCategoryBindings" | "allowedCategoryWorkerBindings" | "allowFallback">;
type Result = Resolution | Readonly<{ state: "UNAVAILABLE" }>;
export interface S4AuthorityPort {
  readCurrent(binding: Binding): Promise<unknown>;
}
/** Injected so expiry is deterministic and testable; a non-finite reading is treated as expired. */
export interface S4AuthorityClock {
  now(): number;
}

const unavailable = (): Result => Object.freeze({ state: "UNAVAILABLE" });
const sameBinding = (a: Binding, b: Binding): boolean =>
  a.session === b.session && a.location === b.location && a.policy === b.policy &&
  a.revision === b.revision && a.activation === b.activation;

export function createS4AuthorityBoundary(port: S4AuthorityPort, clock: S4AuthorityClock): Readonly<{
  activate(binding: Binding): Promise<boolean>;
  resolve(binding: Binding, request: Request): Promise<Result>;
  off(session: string): void;
  dispose(): void;
}> {
  const generations = new Map<string, number>();
  const active = new Map<string, { binding: Binding; policyDigest: string }>();
  const used = new Set<string>();
  let disposed = false;
  const advance = (session: string): number => {
    const value = (generations.get(session) ?? 0) + 1;
    generations.set(session, value);
    return value;
  };
  const live = (policy: Snapshot["policy"]): boolean => {
    try {
      const now = clock.now();
      return Number.isFinite(now) && !policy.revoked && now < policy.expiresAt &&
        policy.expiresAt - now <= MAX_POLICY_TTL_MS;
    } catch {
      return false;
    }
  };
  const read = async (binding: Binding): Promise<Snapshot | null> => {
    try {
      const parsed = snapshotSchema.safeParse(await port.readCurrent(binding));
      return parsed.success && sameBinding(parsed.data.binding, binding) && live(parsed.data.policy) ? parsed.data : null;
    } catch {
      return null;
    }
  };
  return Object.freeze({
    async activate(binding: Binding): Promise<boolean> {
      const parsed = bindingSchema.safeParse(binding);
      if (!parsed.success || disposed) return false;
      const stable = Object.freeze(parsed.data);
      const key = JSON.stringify([stable.session, stable.activation]);
      if (used.has(key) || used.size >= 4096) return false;
      used.add(key);
      const generation = advance(stable.session);
      active.delete(stable.session);
      const snapshot = await read(stable);
      if (!snapshot || disposed || generations.get(stable.session) !== generation) return false;
      active.set(stable.session, { binding: stable, policyDigest: JSON.stringify(snapshot.policy) });
      return true;
    },
    async resolve(binding: Binding, request: Request): Promise<Result> {
      const parsed = bindingSchema.safeParse(binding);
      if (!parsed.success || disposed || request === null || typeof request !== "object" ||
          ["ownerAllowed", "allowedAgentCategoryBindings", "allowedCategoryWorkerBindings", "allowFallback"]
            .some(key => Object.hasOwn(request, key))) return unavailable();
      const stable = parsed.data;
      const generation = generations.get(stable.session);
      const current = active.get(stable.session);
      if (!current || !sameBinding(current.binding, stable)) return unavailable();
      const snapshot = await read(stable);
      if (disposed || generations.get(stable.session) !== generation || active.get(stable.session) !== current) {
        return unavailable();
      }
      if (!snapshot || JSON.stringify(snapshot.policy) !== current.policyDigest) {
        advance(stable.session);
        active.delete(stable.session);
        return unavailable();
      }
      const { ownerAllowed, allowedAgentCategoryBindings, allowedCategoryWorkerBindings, allowFallback, approvedBillingRefs } = snapshot.policy;
      const approved = new Set(approvedBillingRefs);
      return resolveRequest({
        ...request, allowedAgentCategoryBindings, allowedCategoryWorkerBindings, allowFallback,
        ownerAllowed: ownerAllowed.filter(c => approved.has(c.billingRef)),
      });
    },
    off(session: string): void {
      advance(session);
      active.delete(session);
    },
    dispose(): void {
      disposed = true;
      active.clear();
    },
  });
}
