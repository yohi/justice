import { describe, expect, it } from "vitest";
import { createS4AuthorityBoundary, type S4AuthorityPort } from "../../src/runtime/s4-authority-boundary";
import type { RequestInput } from "../../src/core/s4-resolution";

const c = { provider: "fixture", model: "m", billingRef: "budget" };
const binding = { session: "s1", location: "workspace", policy: "p", revision: "r1", activation: "a1" };
const policy = {
  ownerAllowed: [c], allowedAgentCategoryBindings: [],
  allowedCategoryWorkerBindings: [{ categoryId: "review", workerAgentId: "worker", profileId: "p" }],
  allowFallback: false,
  approvedBillingRefs: ["budget"],
  expiresAt: 2_000, revoked: false,
};
const request: Omit<RequestInput, "ownerAllowed" | "allowedAgentCategoryBindings" | "allowedCategoryWorkerBindings" | "allowFallback"> = {
  registry: { categories: [{ id: "review", profile: "p", enabled: true }],
    profiles: [{ id: "p", enabled: true, candidates: [c] }], bindings: [],
    workers: [{ category: "review", nativeAgent: "worker" }] },
  nativeAgents: new Set(["worker"]),
  agents: [{ agent: "worker", profile: "p", categories: ["review"], allowed: [c] }],
  catalog: [c], availability: [{ candidate: c, state: "AVAILABLE" }], category: "review",
};
const clock = { now: (): number => 1_000 };
const makePort = (): S4AuthorityPort => ({ readCurrent: async () => ({ binding, policy }) });

describe("S4 authority boundary with a synthetic injected port", () => {
  it("starts off and checks current authority before returning a candidate", async () => {
    const boundary = createS4AuthorityBoundary(makePort(), clock);
    expect(await boundary.resolve(binding, request)).toEqual({ state: "UNAVAILABLE" });
    expect(await boundary.activate(binding)).toBe(true);
    expect(await boundary.resolve(binding, request)).toEqual({ state: "CANDIDATE_ONLY", candidate: c });
  });
  it("rejects retained activation after off or dispose", async () => {
    const boundary = createS4AuthorityBoundary(makePort(), clock);
    await boundary.activate(binding);
    boundary.off(binding.session);
    expect(await boundary.resolve(binding, request)).toEqual({ state: "UNAVAILABLE" });
    await boundary.activate(binding);
    boundary.dispose();
    expect(await boundary.resolve(binding, request)).toEqual({ state: "UNAVAILABLE" });
    expect(await boundary.activate(binding)).toBe(false);
  });
  it("does not accept caller-supplied policy fields", async () => {
    const boundary = createS4AuthorityBoundary(makePort(), clock);
    await boundary.activate(binding);
    const injected = { ...request, ownerAllowed: [c] };
    expect(await boundary.resolve(binding, injected)).toEqual({ state: "UNAVAILABLE" });
  });
  it("does not grant access when authority disappears", async () => {
    let available = true;
    const boundary = createS4AuthorityBoundary({ readCurrent: async () => available ? { binding, policy } : null }, clock);
    await boundary.activate(binding);
    available = false;
    expect(await boundary.resolve(binding, request)).toEqual({ state: "UNAVAILABLE" });
    available = true;
    expect(await boundary.resolve(binding, request)).toEqual({ state: "UNAVAILABLE" });
  });
  it("rejects an activation overtaken by OFF", async () => {
    let finish: (value: unknown) => void = () => undefined;
    const boundary = createS4AuthorityBoundary({ readCurrent: () => new Promise(resolve => { finish = resolve; }) }, clock);
    const activation = boundary.activate(binding);
    boundary.off(binding.session);
    finish({ binding, policy });
    expect(await activation).toBe(false);
    expect(await boundary.resolve(binding, request)).toEqual({ state: "UNAVAILABLE" });
  });
  it("refuses changed policy under the same revision", async () => {
    let currentPolicy = policy;
    const boundary = createS4AuthorityBoundary({ readCurrent: async () => ({ binding, policy: currentPolicy }) }, clock);
    await boundary.activate(binding);
    currentPolicy = { ...policy, ownerAllowed: [] };
    expect(await boundary.resolve(binding, request)).toEqual({ state: "UNAVAILABLE" });
    currentPolicy = policy;
    expect(await boundary.resolve(binding, request)).toEqual({ state: "UNAVAILABLE" });
  });
  it("does not permit a different session or location", async () => {
    const boundary = createS4AuthorityBoundary(makePort(), clock);
    await boundary.activate(binding);
    expect(await boundary.resolve({ ...binding, session: "child" }, request)).toEqual({ state: "UNAVAILABLE" });
    expect(await boundary.resolve({ ...binding, location: "other" }, request)).toEqual({ state: "UNAVAILABLE" });
  });
  it("rejects reuse of an old activation identity after OFF", async () => {
    const boundary = createS4AuthorityBoundary(makePort(), clock);
    expect(await boundary.activate(binding)).toBe(true);
    boundary.off(binding.session);
    expect(await boundary.activate(binding)).toBe(false);
  });
  it("rejects a resolution if OFF occurs while the authority read is pending", async () => {
    let finish: (value: unknown) => void = () => undefined;
    let first = true;
    const boundary = createS4AuthorityBoundary({
      readCurrent: () => first
        ? (first = false, Promise.resolve({ binding, policy }))
        : new Promise(resolve => { finish = resolve; }),
    }, clock);
    await boundary.activate(binding);
    const pending = boundary.resolve(binding, request);
    boundary.off(binding.session);
    finish({ binding, policy });
    expect(await pending).toEqual({ state: "UNAVAILABLE" });
  });
  describe("expiry, revocation and cost conditions", () => {
    const build = (now: { value: number }, current: () => unknown): ReturnType<typeof createS4AuthorityBoundary> =>
      createS4AuthorityBoundary({ readCurrent: async () => current() }, { now: () => now.value });
    it("fails closed once the policy has expired, at activation and at resolution", async () => {
      const now = { value: 1_000 };
      const boundary = build(now, () => ({ binding, policy }));
      expect(await boundary.activate(binding)).toBe(true);
      now.value = 2_000;
      expect(await boundary.resolve(binding, request)).toEqual({ state: "UNAVAILABLE" });
      now.value = 1_000;
      expect(await boundary.resolve(binding, request)).toEqual({ state: "UNAVAILABLE" });
      const late = build({ value: 2_000 }, () => ({ binding: { ...binding, activation: "a2" }, policy }));
      expect(await late.activate({ ...binding, activation: "a2" })).toBe(false);
    });
    it("fails closed when the authority source reports revocation", async () => {
      let revoked = false;
      let currentBinding = binding;
      const boundary = build({ value: 1_000 }, () => ({ binding: currentBinding, policy: { ...policy, revoked } }));
      await boundary.activate(binding);
      revoked = true;
      expect(await boundary.resolve(binding, request)).toEqual({ state: "UNAVAILABLE" });
      revoked = false;
      expect(await boundary.resolve(binding, request)).toEqual({ state: "UNAVAILABLE" });
      currentBinding = { ...binding, activation: "a5" };
      expect(await boundary.activate(currentBinding)).toBe(true);
      expect(await boundary.resolve(currentBinding, request)).toEqual({ state: "CANDIDATE_ONLY", candidate: c });
      const born = build({ value: 1_000 }, () => ({ binding: { ...binding, activation: "a3" }, policy: { ...policy, revoked: true } }));
      expect(await born.activate({ ...binding, activation: "a3" })).toBe(false);
    });
    it("rejects policies whose expiry is more than 24 hours away", async () => {
      const now = { value: 1_000 };
      const farFuture = { ...policy, expiresAt: now.value + 24 * 60 * 60 * 1_000 + 1 };
      const boundary = build(now, () => ({ binding, policy: farFuture }));
      expect(await boundary.activate(binding)).toBe(false);
    });
    it("enforces the 24-hour expiry bound during resolution", async () => {
      const now = { value: 1_000 };
      const boundedPolicy = { ...policy, expiresAt: now.value + 24 * 60 * 60 * 1_000 };
      const boundary = build(now, () => ({ binding, policy: boundedPolicy }));
      expect(await boundary.activate(binding)).toBe(true);
      now.value -= 1;
      expect(await boundary.resolve(binding, request)).toEqual({ state: "UNAVAILABLE" });
    });
    it("requires a bounded expiry, a boolean revocation flag and a finite clock", async () => {
      const unbounded = { ...policy } as Record<string, unknown>;
      delete unbounded.expiresAt;
      const boundary = build({ value: 1_000 }, () => ({ binding, policy: unbounded }));
      expect(await boundary.activate(binding)).toBe(false);
      const nan = build({ value: Number.NaN }, () => ({ binding: { ...binding, activation: "a4" }, policy }));
      expect(await nan.activate({ ...binding, activation: "a4" })).toBe(false);
    });
    it("excludes candidates whose billing condition the owner has not approved", async () => {
      const other = { ...c, model: "m2", billingRef: "unapproved" };
      const wide = { ...policy, ownerAllowed: [c, other] };
      const boundary = build({ value: 1_000 }, () => ({ binding, policy: wide }));
      await boundary.activate(binding);
      const both = { ...request, registry: { ...request.registry, profiles: [{ id: "p", enabled: true, candidates: [other, c] }] },
        agents: [{ agent: "worker", profile: "p", categories: ["review"], allowed: [other, c] }],
        catalog: [c, other], availability: [{ candidate: c, state: "AVAILABLE" as const }, { candidate: other, state: "AVAILABLE" as const }] };
      expect(await boundary.resolve(binding, both)).toEqual({ state: "CANDIDATE_ONLY", candidate: c });
      const none = build({ value: 1_000 }, () => ({ binding, policy: { ...wide, approvedBillingRefs: [] } }));
      await none.activate(binding);
      expect(await none.resolve(binding, both)).toMatchObject({ state: "UNAVAILABLE" });
    });
  });
  it("does not let a stale failed resolution clear a newer activation", async () => {
    const replacement = { ...binding, activation: "a2" };
    let reads = 0;
    let finishStaleRead: (value: unknown) => void = () => undefined;
    const boundary = createS4AuthorityBoundary({
      readCurrent: currentBinding => {
        reads += 1;
        if (reads === 2) return new Promise(resolve => { finishStaleRead = resolve; });
        return Promise.resolve({ binding: currentBinding, policy });
      },
    }, clock);
    expect(await boundary.activate(binding)).toBe(true);
    const pending = boundary.resolve(binding, request);
    expect(await boundary.activate(replacement)).toBe(true);
    finishStaleRead({ binding, policy: { ...policy, revoked: true } });
    expect(await pending).toEqual({ state: "UNAVAILABLE" });
    expect(await boundary.resolve(replacement, request)).toEqual({ state: "CANDIDATE_ONLY", candidate: c });
  });
});
