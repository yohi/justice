import { describe, expect, it } from "vitest";
import {
  acquireFollowLedger,
  createFollowLedger,
  findFollowLedger,
  FOLLOW_LEDGER_SYMBOL,
  FOLLOW_LIMITS,
  type FollowFeature,
  type FollowLedger,
  type FollowSite,
} from "../../src/runtime/follow-ledger";

const A: FollowSite = { projectID: "p", worktree: "/r/main", repository: "/r/main" };
const B: FollowSite = { ...A, worktree: "/r/tree" };
const C: FollowSite = { ...A, worktree: "/r/tree2" };
const CLONE: FollowSite = { projectID: "p", worktree: "/clone", repository: "/clone" };

const on = (l: FollowLedger, site: FollowSite, f: FollowFeature, s = "s"): number => {
  const rev = l.begin(s, site, f);
  l.establish(s, site.projectID, f, rev);
  return rev;
};

describe("follow ledger", () => {
  it("yields one arrival per move and keeps the permission", () => {
    const l = createFollowLedger();
    on(l, A, "daily");
    expect(l.arriving("s", A)).toBe(false);
    expect(l.arriving("s", B)).toBe(true);
    expect(l.arrive("s", B)).toMatchObject({
      kind: "ARRIVED",
      grants: { daily: { intent: "ON" }, s4: { intent: "NONE" }, routing: { intent: "NONE" } },
    });
    expect(l.arrive("s", B)).toEqual({ kind: "NONE" });
    expect(l.arrive("s", C)).toMatchObject({ kind: "ARRIVED", grants: { daily: { intent: "ON" } } });
  });

  it("lets an owner operation at the destination update one feature without hiding the move", () => {
    const l = createFollowLedger();
    on(l, A, "daily");
    on(l, A, "s4");
    l.off("s", B, "daily");
    expect(l.arrive("s", B)).toMatchObject({
      kind: "ARRIVED",
      grants: { daily: { intent: "OFF" }, s4: { intent: "ON" } },
    });
  });

  it("does not let a late establishment bring a revoked permission back", () => {
    const l = createFollowLedger();
    const rev = l.begin("s", A, "daily");
    l.revoke("s", "p", "daily", "OFF");
    l.establish("s", "p", "daily", rev);
    expect(l.arrive("s", B)).toMatchObject({ grants: { daily: { intent: "OFF" } } });
  });

  it("cancels a pending establishment by an unattributed OFF, and lets a new ON through", () => {
    const l = createFollowLedger();
    const rev = l.begin("s", A, "daily");
    l.begin("s", A, "s4");
    l.revoke("s", "p", "daily", "NONE");
    l.establish("s", "p", "daily", rev);
    on(l, A, "routing");
    expect(l.arrive("s", B)).toMatchObject({ grants: { daily: { intent: "NONE" }, routing: { intent: "ON" } } });
    on(l, B, "daily");
    expect(l.arrive("s", C)).toMatchObject({ grants: { daily: { intent: "ON" } } });
  });

  it("reports only an OFF newer than the mark", () => {
    const l = createFollowLedger();
    const mark = on(l, A, "s4");
    expect(l.offAfter("s", "p", "s4", mark)).toBeUndefined();
    const off = l.off("s", B, "s4");
    expect(l.offAfter("s", "p", "s4", mark)).toBe(off);
    expect(l.offAfter("s", "p", "s4", off)).toBeUndefined();
    on(l, C, "s4");
    expect(l.offAfter("s", "p", "s4", mark)).toBeUndefined();
  });

  it("refuses another clone and forgets the entry", () => {
    const l = createFollowLedger();
    on(l, A, "s4");
    expect(l.arrive("s", CLONE)).toEqual({ kind: "OTHER_REPOSITORY" });
    expect(l.arrive("s", B)).toEqual({ kind: "NONE" });
  });

  it("holds only the established revision at the last seen worktree", () => {
    const l = createFollowLedger();
    const rev = on(l, A, "daily");
    l.arrive("s", B);
    expect(l.holds("s", B, "daily", rev)).toBe(true);
    expect(l.holds("s", A, "daily", rev)).toBe(false);
    l.arrive("s", C);
    expect(l.holds("s", B, "daily", rev)).toBe(false);
    const next = on(l, C, "daily");
    expect(l.holds("s", C, "daily", rev)).toBe(false);
    expect(l.holds("s", C, "daily", next)).toBe(true);
    l.off("s", C, "daily");
    expect(l.holds("s", C, "daily", next)).toBe(false);
  });

  it("does not hold a revision after the entry was evicted and re-created", () => {
    const l = createFollowLedger();
    const rev = on(l, A, "daily");
    for (let i = 0; i < FOLLOW_LIMITS.sessions; i++) on(l, A, "daily", `other-${i}`);
    on(l, A, "daily");
    expect(l.holds("s", A, "daily", rev)).toBe(false);
  });

  it("keeps entries separate per session and project, and features independent", () => {
    const l = createFollowLedger();
    on(l, A, "daily");
    on(l, A, "s4");
    on(l, A, "daily", "t");
    on(l, { ...A, projectID: "q" }, "daily");
    l.off("s", A, "s4");
    expect(l.arrive("s", B)).toMatchObject({ grants: { daily: { intent: "ON" }, s4: { intent: "OFF" }, routing: { intent: "NONE" } } });
    expect(l.arrive("t", B)).toMatchObject({ grants: { daily: { intent: "ON" } } });
    expect(l.arrive("s", { ...B, projectID: "q" })).toMatchObject({ grants: { daily: { intent: "ON" }, s4: { intent: "NONE" } } });
  });

  it("creates an entry on off but never on revoke", () => {
    const l = createFollowLedger();
    l.revoke("s", "p", "daily", "OFF");
    expect(l.arrive("s", B)).toEqual({ kind: "NONE" });
    l.off("s", A, "daily");
    expect(l.arrive("s", B)).toMatchObject({ grants: { daily: { intent: "OFF" } } });
  });

  it("revokes to NONE without touching an OFF, and always renews a pending NONE", () => {
    const l = createFollowLedger();
    const mark = on(l, A, "s4");
    const off = l.off("s", A, "s4");
    l.revoke("s", "p", "s4", "NONE");
    expect(l.offAfter("s", "p", "s4", mark)).toBe(off);
    const pending = l.begin("s", A, "daily");
    l.revoke("s", "p", "daily", "NONE");
    l.establish("s", "p", "daily", pending);
    expect(l.arrive("s", B)).toMatchObject({ grants: { daily: { intent: "NONE" } } });
  });

  it.each(["OFF", "NONE"] as const)("revoke(%s) leaves other features, sessions and projects alone", (to) => {
    const l = createFollowLedger();
    on(l, A, "daily");
    const pending = l.begin("s", A, "s4");
    on(l, A, "daily", "t");
    on(l, { ...A, projectID: "q" }, "daily");
    l.revoke("s", "p", "daily", to);
    l.establish("s", "p", "s4", pending);
    expect(l.arrive("s", B)).toMatchObject({ grants: { daily: { intent: to }, s4: { intent: "ON" } } });
    expect(l.arrive("t", B)).toMatchObject({ grants: { daily: { intent: "ON" } } });
    expect(l.arrive("s", { ...B, projectID: "q" })).toMatchObject({ grants: { daily: { intent: "ON" } } });
  });

  it("replaces the entry on begin from another repository or after expiry", () => {
    let now = 0;
    const l = createFollowLedger(() => now);
    on(l, A, "daily");
    on(l, CLONE, "s4");
    expect(l.arrive("s", { ...CLONE, worktree: "/clone/tree" })).toMatchObject({
      grants: { daily: { intent: "NONE" }, s4: { intent: "ON" } },
    });
    now = FOLLOW_LIMITS.idleMs + 1;
    on(l, A, "routing");
    expect(l.arrive("s", B)).toMatchObject({ grants: { s4: { intent: "NONE" }, routing: { intent: "ON" } } });
  });

  it("changes only one feature on off from another repository", () => {
    const l = createFollowLedger();
    on(l, A, "daily");
    on(l, A, "s4");
    l.off("s", CLONE, "s4");
    expect(l.arrive("s", B)).toMatchObject({ grants: { daily: { intent: "ON" }, s4: { intent: "OFF" } } });
  });

  it("expires 24 h after the last use, or when the clock goes back", () => {
    let now = 1_000;
    const l = createFollowLedger(() => now);
    on(l, A, "daily");
    now += FOLLOW_LIMITS.idleMs;
    expect(l.arriving("s", B)).toBe(true);
    now += 1;
    expect(l.arriving("s", B)).toBe(false);
    on(l, A, "daily");
    now -= 1;
    expect(l.arriving("s", B)).toBe(false);
  });

  it.each([
    ["the clock went back", -1],
    ["the idle limit passed", FOLLOW_LIMITS.idleMs + 1],
  ])("does not revive an entry seen as expired when %s", (_name, skew) => {
    let now = 1_000;
    const l = createFollowLedger(() => now);
    on(l, A, "daily");
    now = 1_000 + skew;
    expect(l.arriving("s", B)).toBe(false);
    now = 1_000;
    expect(l.arriving("s", B)).toBe(false);
    on(l, A, "daily");
    expect(l.arriving("s", B)).toBe(true);
  });

  it("refreshes on a same-worktree request only", () => {
    let now = 0;
    const l = createFollowLedger(() => now);
    const rev = on(l, A, "daily");
    now = FOLLOW_LIMITS.idleMs;
    expect(l.holds("s", A, "daily", rev)).toBe(true);
    l.offAfter("s", "p", "daily", 0);
    l.mark();
    now += 1;
    expect(l.arriving("s", B)).toBe(false);

    on(l, A, "daily");
    now += FOLLOW_LIMITS.idleMs;
    expect(l.arriving("s", A)).toBe(false);
    now += FOLLOW_LIMITS.idleMs;
    expect(l.arriving("s", B)).toBe(true);
  });

  it("evicts the least recently used session at the 129th", () => {
    const l = createFollowLedger();
    for (let i = 0; i < FOLLOW_LIMITS.sessions; i++) on(l, A, "daily", `s${i}`);
    l.arriving("s0", A);
    on(l, A, "daily", "one-more");
    expect(l.arriving("s0", B)).toBe(true);
    expect(l.arriving("s1", B)).toBe(false);
  });
});

describe("follow ledger sharing", () => {
  it("shares one hidden, fixed property", () => {
    const host = {};
    expect(findFollowLedger(host)).toBeUndefined();
    expect(Object.getOwnPropertySymbols(host)).toEqual([]);
    const first = acquireFollowLedger(host);
    expect(first).toBeDefined();
    expect(acquireFollowLedger(host)).toBe(first);
    expect(findFollowLedger(host)).toBe(first);
    expect(Object.getOwnPropertyDescriptor(host, FOLLOW_LEDGER_SYMBOL)).toMatchObject({
      enumerable: false,
      writable: false,
      configurable: false,
    });
  });

  it("has no private fallback for a foreign value or a frozen host", () => {
    const foreign = { [FOLLOW_LEDGER_SYMBOL]: { rev: 1 } };
    expect(acquireFollowLedger(foreign)).toBeUndefined();
    expect(findFollowLedger(foreign)).toBeUndefined();
    expect(foreign[FOLLOW_LEDGER_SYMBOL]).toEqual({ rev: 1 });
    const frozen = Object.freeze({});
    expect(acquireFollowLedger(frozen)).toBeUndefined();
    expect(Object.getOwnPropertySymbols(frozen)).toEqual([]);
  });

  it("retains no raw session id or directory", () => {
    const host = {};
    const l = acquireFollowLedger(host) as FollowLedger;
    const site = { projectID: "distinct-project", worktree: "/distinct/tree", repository: "/distinct/repo" };
    on(l, site, "daily", "distinct-session");
    const reachable: string[] = [];
    const visit = (value: unknown, seen = new Set<unknown>()): void => {
      if (typeof value === "string") reachable.push(value);
      if ((typeof value !== "object" && typeof value !== "function") || value === null || seen.has(value)) return;
      seen.add(value);
      for (const key of Reflect.ownKeys(value)) visit((value as Record<PropertyKey, unknown>)[key], seen);
    };
    visit(l);
    visit(l.arrive("distinct-session", { ...site, worktree: "/distinct/other" }));
    expect(reachable.join("\n")).not.toContain("distinct");
  });
});
