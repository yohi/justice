import { DELEGATION_ROLES, type DelegationRole } from "./options";

export type AgentMode = "subagent" | "all" | "primary";
export type AgentListing = ReadonlyMap<string, AgentMode>;
export type Registration = "REGISTERED_ELIGIBLE" | "REGISTERED_PRIMARY_ONLY" | "NOT_REGISTERED";
export type DelegationCandidate = Readonly<{ requestId: string; agent?: string; registration?: Registration }>;
export type DelegationEntry = Readonly<{ role: DelegationRole; candidates: readonly DelegationCandidate[] }>;
export type MapRequest = Readonly<{ agent?: string; category?: string }>;

export const DELEGATION_MAP_MAX_CHARS = 1200;
export const DELEGATION_MARKER = "[justice-delegation-map rev=1]";

export type { DelegationRole };

type BuildInput = Readonly<{
  roles: ReadonlyMap<DelegationRole, readonly string[]>;
  requests: ReadonlyMap<string, MapRequest>;
  categoryAgents: ReadonlyMap<string, string | undefined>;
  agents: AgentListing;
}>;
type BuildResult =
  | Readonly<{ ok: true; entries: readonly DelegationEntry[] }>
  | Readonly<{ ok: false; reason: "CONFIG_INVALID" }>;

function classify(agent: string, agents: AgentListing): Registration {
  const mode = agents.get(agent);
  if (mode === undefined) return "NOT_REGISTERED";
  return mode === "primary" ? "REGISTERED_PRIMARY_ONLY" : "REGISTERED_ELIGIBLE";
}

export function buildDelegationEntries(input: BuildInput): BuildResult {
  const entries: DelegationEntry[] = [];
  for (const role of DELEGATION_ROLES) {
    const explicit = input.roles.get(role);
    const ids = explicit ?? (input.requests.has(role) ? [role] : []);
    const candidates: DelegationCandidate[] = [];
    for (const requestId of ids) {
      const request = input.requests.get(requestId);
      if (request === undefined) return { ok: false, reason: "CONFIG_INVALID" };
      const agent = request.agent ?? (request.category !== undefined ? input.categoryAgents.get(request.category) : undefined);
      candidates.push(
        agent
          ? Object.freeze({ requestId, agent, registration: classify(agent, input.agents) })
          : Object.freeze({ requestId }),
      );
    }
    entries.push(Object.freeze({ role, candidates: Object.freeze(candidates) }));
  }
  return Object.freeze({ ok: true, entries: Object.freeze(entries) });
}

const HEADER = [
  DELEGATION_MARKER,
  "Justice Delegation Map (advisory; not authorization)",
  "Use the native `subagent` tool when the work fits a role. Registration below does not prove the",
  "agent can run or is permitted; the host decides permissions at run time (NOT_EVALUATED here).",
  "No model recommendation here does not mean delegation is impossible. Choose the subagent model",
  "by owner instructions, then model/provider policy, as your workflow requires; never bypass",
  "policy or native permissions. If no compliant model is known, ask the owner.",
  "Owner instructions take precedence.",
];
const SKILL_LINE = "For when and whether to delegate, load skill `justice-delegation-policy`.";
const CLOSING_LINE =
  "For unmapped or NOT registered roles, choose from the subagent tool's listed agents within native permissions and policy, or work inline.";

const STATUS: Record<Registration, string> = {
  REGISTERED_ELIGIBLE: " [registered, subagent-eligible]",
  REGISTERED_PRIMARY_ONLY: " [registered, primary-only: not a subagent target]",
  NOT_REGISTERED: " [NOT registered]",
};

type Line = Readonly<{ text: string; alt: boolean; needsClosing: boolean }>;

function toLines(entries: readonly DelegationEntry[]): Line[] {
  const lines: Line[] = [];
  for (const entry of entries) {
    const label = entry.role.padEnd(14);
    if (entry.candidates.length === 0) {
      lines.push({ text: `${label} -> (no mapping)`, alt: false, needsClosing: true });
      continue;
    }
    entry.candidates.forEach((c, i) => {
      const prefix = i === 0 ? `${label} -> ` : "  alt -> ";
      const target = c.agent === undefined ? "(no agent configured)" : c.agent;
      const status = c.registration === undefined ? "" : STATUS[c.registration];
      lines.push({
        text: `${prefix}${target}${status} (request: ${c.requestId})`,
        alt: i > 0,
        needsClosing: c.agent === undefined || c.registration === "NOT_REGISTERED",
      });
    });
  }
  return lines;
}

export function renderDelegationMap(entries: readonly DelegationEntry[], opts: Readonly<{ skillAvailable: boolean }>): string {
  const all = toLines(entries);
  const closing = all.some((l) => l.needsClosing) ? [CLOSING_LINE] : [];
  const head = opts.skillAvailable ? [...HEADER, SKILL_LINE] : HEADER;
  let kept = all.slice();
  const assemble = (): string => {
    const omitted = all.length - kept.length;
    const tail = omitted > 0 ? [`(${omitted} line(s) omitted: output limit; see the subagent tool's agent list)`] : [];
    return [...head, "", ...kept.map((l) => l.text), ...closing, ...tail].join("\n");
  };
  const dropLast = (pick: (l: Line) => boolean): boolean => {
    for (let i = kept.length - 1; i >= 0; i -= 1) {
      if (pick(kept[i] as Line)) {
        kept = [...kept.slice(0, i), ...kept.slice(i + 1)];
        return true;
      }
    }
    return false;
  };
  let text = assemble();
  while (text.length > DELEGATION_MAP_MAX_CHARS && dropLast((l) => l.alt)) text = assemble();
  while (text.length > DELEGATION_MAP_MAX_CHARS && dropLast(() => true)) text = assemble();
  return text;
}

export function hasDelegationMarker(system: ReadonlyArray<unknown>): boolean {
  return system.some((part) => {
    if (typeof part !== "object" || part === null) return false;
    const p = part as { type?: unknown; text?: unknown };
    if (p.type !== "text" || typeof p.text !== "string") return false;
    const nl = p.text.indexOf("\n");
    return (nl === -1 ? p.text : p.text.slice(0, nl)) === DELEGATION_MARKER;
  });
}
