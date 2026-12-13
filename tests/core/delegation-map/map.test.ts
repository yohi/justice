import { describe, expect, it } from "vitest";
import {
  DELEGATION_MAP_MAX_CHARS,
  DELEGATION_MARKER,
  buildDelegationEntries,
  hasDelegationMarker,
  renderDelegationMap,
  type AgentListing,
  type DelegationCandidate,
  type DelegationEntry,
  type DelegationRole,
  type MapRequest,
} from "../../../src/core/delegation-map/map";

const requests = new Map<string, MapRequest>([
  ["explorer", { agent: "freedom/meyrin" }],
  ["implementer", { category: "implementation" }],
  ["reviewer", { agent: "freedom/andrew" }],
  ["orphan", { category: "none" }],
]);
const categoryAgents = new Map<string, string | undefined>([
  ["implementation", "freedom/kira"],
  ["none", undefined],
]);
const agents: AgentListing = new Map([
  ["freedom/meyrin", "subagent"],
  ["freedom/kira", "all"],
  ["freedom/andrew", "primary"],
]);
const noRoles = new Map<DelegationRole, readonly string[]>();

function build(roles = noRoles, listing = agents) {
  const r = buildDelegationEntries({ roles, requests, categoryAgents, agents: listing });
  if (!r.ok) throw new Error("expected ok");
  return r.entries;
}

describe("buildDelegationEntries", () => {
  it("defaults each role to the same-named request", () => {
    const e = build();
    expect(e.map((x) => x.role)).toEqual(["explorer", "implementer", "task-reviewer", "final-reviewer"]);
    expect(e[0]?.candidates[0]).toMatchObject({ requestId: "explorer", agent: "freedom/meyrin" });
    expect(e[1]?.candidates[0]).toMatchObject({ requestId: "implementer", agent: "freedom/kira" });
    expect(e[2]?.candidates).toEqual([]);
    expect(e[3]?.candidates).toEqual([]);
  });

  it("classifies registration", () => {
    const e = build(new Map([["task-reviewer", ["reviewer"]], ["final-reviewer", ["explorer"]]]));
    expect(e[0]?.candidates[0]?.registration).toBe("REGISTERED_ELIGIBLE");
    expect(e[1]?.candidates[0]?.registration).toBe("REGISTERED_ELIGIBLE");
    expect(e[2]?.candidates[0]?.registration).toBe("REGISTERED_PRIMARY_ONLY");
    const missing = build(noRoles, new Map());
    expect(missing[0]?.candidates[0]?.registration).toBe("NOT_REGISTERED");
  });

  it("rejects explicit roles referencing an unknown request", () => {
    const r = buildDelegationEntries({ roles: new Map([["explorer", ["nope"]]]), requests, categoryAgents, agents });
    expect(r).toEqual({ ok: false, reason: "CONFIG_INVALID" });
  });

  it("renders a request without a configured agent", () => {
    const e = build(new Map([["explorer", ["orphan"]]]));
    const c = e[0]?.candidates[0];
    expect(c?.agent).toBeUndefined();
    expect(c?.registration).toBeUndefined();
    const text = renderDelegationMap(e, { skillAvailable: true });
    expect(text).toContain("explorer");
    expect(text).toContain("no agent configured");
  });
});

describe("renderDelegationMap", () => {
  const e = build(new Map([["task-reviewer", ["reviewer"]], ["implementer", ["implementer", "implementer"]]]));

  it("emits the marker and header sentences", () => {
    const text = renderDelegationMap(e, { skillAvailable: true });
    expect(text.split("\n")[0]).toBe(DELEGATION_MARKER);
    for (const s of [
      "NOT_EVALUATED",
      "does not mean delegation is impossible",
      "by owner instructions, then model/provider policy",
      "never bypass",
      "ask the owner",
      "Owner instructions take precedence",
    ]) expect(text).toContain(s);
    expect(text).not.toContain("実行方式");
    expect(text).not.toContain("Recommended Model");
  });

  it("mentions the skill only when available", () => {
    expect(renderDelegationMap(e, { skillAvailable: true })).toContain("justice-delegation-policy");
    expect(renderDelegationMap(e, { skillAvailable: false })).not.toContain("justice-delegation-policy");
  });

  it("formats lines", () => {
    const text = renderDelegationMap(e, { skillAvailable: false });
    expect(text).toContain("explorer       -> freedom/meyrin [registered, subagent-eligible] (request: explorer)");
    expect(text).toContain("  alt -> freedom/kira [registered, subagent-eligible] (request: implementer)");
    expect(text).toContain("task-reviewer  -> freedom/andrew [registered, primary-only: not a subagent target] (request: reviewer)");
    expect(text).toContain("final-reviewer -> (no mapping)");
    expect(text).toContain(
      "For unmapped or NOT registered roles, choose from the subagent tool's listed agents within native permissions and policy, or work inline.",
    );
    const missing = renderDelegationMap(build(noRoles, new Map()), { skillAvailable: false });
    expect(missing).toContain("[NOT registered]");
  });

  it("omits the closing line when everything is mapped", () => {
    const full = new Map<DelegationRole, readonly string[]>([
      ["explorer", ["explorer"]], ["implementer", ["implementer"]],
      ["task-reviewer", ["reviewer"]], ["final-reviewer", ["reviewer"]],
    ]);
    expect(renderDelegationMap(build(full), { skillAvailable: false })).not.toContain("For unmapped");
  });

  it("keeps the fixed part within 900 chars", () => {
    const entries: DelegationEntry[] = ["explorer", "implementer", "task-reviewer", "final-reviewer"].map((role) => ({
      role: role as DelegationRole,
      candidates: [],
    }));
    const text = renderDelegationMap(entries, { skillAvailable: true });
    const roleLines = entries.reduce((n, en) => n + `${en.role.padEnd(14)} -> (no mapping)`.length + 1, 0);
    const omission = "(10 line(s) omitted: output limit; see the subagent tool's agent list)".length + 1;
    expect(text.length - roleLines + omission).toBeLessThanOrEqual(900);
  });

  const ROLES: DelegationRole[] = ["explorer", "implementer", "task-reviewer", "final-reviewer"];
  const mk = (idLen: number, per: number, tag: string): { entries: DelegationEntry[]; ids: string[] } => {
    const ids: string[] = [];
    const entries = ROLES.map((role, ri) => ({
      role,
      candidates: Array.from({ length: per }, (_u, ci): DelegationCandidate => {
        const base = `${tag}${ri}${ci}`;
        const rid = `r${base}`.padEnd(idLen, "x");
        const aid = `a${base}`.padEnd(idLen, "y");
        ids.push(rid, aid);
        return { requestId: rid, agent: aid, registration: "REGISTERED_ELIGIBLE" as const };
      }),
    }));
    return { entries, ids };
  };
  const wholeOrAbsent = (text: string, ids: string[]) => {
    for (const id of ids) {
      if (text.includes(id)) continue;
      expect(text.includes(id.slice(0, 8))).toBe(false);
    }
  };

  it("drops alt lines first", () => {
    const { entries, ids } = mk(24, 4, "q");
    const text = renderDelegationMap(entries, { skillAvailable: true });
    expect(text.length).toBeLessThanOrEqual(DELEGATION_MAP_MAX_CHARS);
    for (const en of entries) expect(text).toContain((en.candidates[0] as DelegationCandidate).requestId);
    const last = entries[3]?.candidates[3] as DelegationCandidate;
    expect(text).not.toContain(last.requestId);
    const m = /\((\d+) line\(s\) omitted: output limit; see the subagent tool's agent list\)$/.exec(text);
    expect(m).not.toBeNull();
    const shown = ids.filter((i) => i.startsWith("r") && text.includes(i)).length;
    expect(Number(m?.[1])).toBe(16 - shown);
    wholeOrAbsent(text, ids);
  });

  it("drops whole primary lines from the end when needed", () => {
    const { entries, ids } = mk(256, 1, "p");
    const text = renderDelegationMap(entries, { skillAvailable: true });
    expect(text.length).toBeLessThanOrEqual(DELEGATION_MAP_MAX_CHARS);
    expect(text).not.toContain((entries[3]?.candidates[0] as DelegationCandidate).requestId);
    for (const s of ["NOT_EVALUATED", "never bypass", "Owner instructions take precedence"]) expect(text).toContain(s);
    expect(text).toContain("line(s) omitted");
    wholeOrAbsent(text, ids);
  });

  it("fits the maximum input", () => {
    const { entries, ids } = mk(256, 4, "m");
    const text = renderDelegationMap(entries, { skillAvailable: true });
    expect(text.length).toBeLessThanOrEqual(DELEGATION_MAP_MAX_CHARS);
    wholeOrAbsent(text, ids);
  });
});

describe("hasDelegationMarker", () => {
  it("detects the marker in text parts only", () => {
    expect(hasDelegationMarker([{ type: "text", text: `${DELEGATION_MARKER}\nbody` }])).toBe(true);
    expect(hasDelegationMarker([{ type: "text", text: "[justice-model-preset id=a rev=1]\nx" }])).toBe(false);
    expect(hasDelegationMarker([{ type: "image", text: DELEGATION_MARKER }, null, "x"])).toBe(false);
  });
});
