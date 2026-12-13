import { buildDelegationEntries, hasDelegationMarker, renderDelegationMap } from "../core/delegation-map/map";
import type { AgentListing, AgentMode, MapRequest } from "../core/delegation-map/map";
import { parseDelegationOptions } from "../core/delegation-map/options";
import { resolveConfig, type ParseConcrete } from "../core/s4-model-config/resolve-config";
import { loadPolicySkill, type PolicySkillSource } from "./delegation-policy-skill";
import { loadConfig, type ConfigReadPort } from "./s4-model-config/loader";
import { loadParseConcrete } from "./s4-model-config/model-ref";
import { createNodeConfigReadPort } from "./s4-model-config/service";
import { safeHome } from "./s4-plugin";

export type DelegationContextEvent = {
  readonly sessionID: string;
  readonly agent?: unknown;
  readonly tools?: unknown;
  system: unknown[];
};

export type DelegationPluginContext = Readonly<{
  options?: Readonly<Record<string, unknown>>;
  location: Readonly<{ directory?: string; workspaceID?: string; project?: Readonly<{ id?: string }> }>;
  session: Readonly<{
    get(input: { sessionID: string }): Promise<unknown>;
    hook(
      name: "context",
      cb: (event: DelegationContextEvent) => Promise<void>,
    ): Promise<{ dispose(): Promise<void> | void }>;
  }>;
  agent: Readonly<{ list(): Promise<unknown> }>;
  skill?: Readonly<{ transform?: unknown }>;
}>;

export type DelegationPluginOptions = Readonly<{
  configReadPort?: ConfigReadPort;
  parseConcrete?: ParseConcrete;
  policySkill?: () => Promise<PolicySkillSource | undefined>;
  maxSessions?: number;
}>;

export type DelegationPluginState =
  | "DISABLED"
  | "CONFIG_INVALID"
  | "UNSUPPORTED_PATH"
  | "CONTEXT_UNAVAILABLE"
  | "ENABLED"
  | "ERROR";

export type DelegationMapPlugin = Readonly<{
  state(): DelegationPluginState;
  skillRegistered(): boolean;
  dispose(): Promise<void>;
}>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isMode = (value: unknown): value is AgentMode => value === "subagent" || value === "all" || value === "primary";

/** Reads a public `agent.list()` result. Undefined on a malformed list or a `location.directory` mismatch. */
export function agentListingFromList(list: unknown, directory: string): AgentListing | undefined {
  if (!isRecord(list) || !isRecord(list.location) || !Array.isArray(list.data)) return undefined;
  if (list.location.directory !== directory) return undefined;
  const listing = new Map<string, AgentMode>();
  for (const entry of list.data as unknown[]) {
    if (!isRecord(entry) || !nonEmpty(entry.id) || !isMode(entry.mode)) continue;
    listing.set(entry.id, entry.mode);
  }
  return listing;
}

function exposesSubagent(tools: unknown): boolean {
  return isRecord(tools) && Object.prototype.hasOwnProperty.call(tools, "subagent");
}

type SkillDraft = { add(skill: unknown): unknown };

/** Registers the policy skill via `skill.transform`. Every failure is contained; `onAdded` runs only after a successful add. */
async function registerPolicySkill(
  context: DelegationPluginContext,
  load: () => Promise<PolicySkillSource | undefined>,
  onAdded: () => void,
): Promise<void> {
  try {
    const transform = context.skill?.transform;
    if (typeof transform !== "function") return;
    const skill = await load();
    if (skill === undefined) return;
    const info = { id: skill.id, name: skill.name, description: skill.description, path: skill.path, content: skill.content };
    // A throw escaping the callback makes the Host disable the whole plugin; contain it here.
    await (transform as (cb: (draft: SkillDraft) => void) => Promise<unknown>).call(context.skill, (draft: SkillDraft) => {
      try {
        draft.add(info);
        onAdded();
      } catch {
        // fail-open: the Map is injected without the skill line
      }
    });
  } catch {
    // fail-open
  }
}

export async function registerDelegationMapPlugin(
  context: DelegationPluginContext,
  options?: DelegationPluginOptions,
): Promise<DelegationMapPlugin> {
  let pluginState: DelegationPluginState = "DISABLED";
  let disposed = false;
  let registration: { dispose(): Promise<void> | void } | undefined;
  let skillAdded = false;

  const plugin: DelegationMapPlugin = {
    state: () => pluginState,
    skillRegistered: () => skillAdded,
    async dispose(): Promise<void> {
      disposed = true;
      const current = registration;
      registration = undefined;
      try {
        await current?.dispose();
      } catch {
        // fail-open
      }
    },
  };

  try {
    const parsed = parseDelegationOptions(context.options?.delegation);
    if (parsed.state !== "ENABLED") {
      pluginState = parsed.state;
      return plugin;
    }
    const location = context.location;
    if (location.workspaceID !== undefined) {
      pluginState = "UNSUPPORTED_PATH";
      return plugin;
    }
    const directory = location.directory;
    const projectID = location.project?.id;
    if (!nonEmpty(directory) || !nonEmpty(projectID)) {
      pluginState = "CONTEXT_UNAVAILABLE";
      return plugin;
    }
    const roles = parsed.roles;
    const legacySpecified = context.options?.s4 !== undefined;
    const port =
      options?.configReadPort ??
      createNodeConfigReadPort({ location, env: { home: safeHome(), xdgConfigHome: process.env.XDG_CONFIG_HOME } });
    let parseConcrete: Promise<ParseConcrete> | undefined;
    const getParse = (): Promise<ParseConcrete> => {
      parseConcrete ??= options?.parseConcrete === undefined ? loadParseConcrete() : Promise.resolve(options.parseConcrete);
      return parseConcrete;
    };

    /** Session / Location check (spec section 8). True only for a verified root session. */
    const isVerifiedRoot = async (sessionID: unknown): Promise<boolean> => {
      if (!nonEmpty(sessionID)) return false;
      const session = await context.session.get({ sessionID });
      if (!isRecord(session) || session.id !== sessionID || session.projectID !== projectID) return false;
      if (session.workspaceID !== undefined) return false;
      if (!isRecord(session.location) || session.location.directory !== directory) return false;
      return session.parentID === undefined;
    };

    const handle = async (event: DelegationContextEvent): Promise<void> => {
      if (disposed) return;
      const system = event.system;
      if (!Array.isArray(system)) return;
      if (!exposesSubagent(event.tools)) return;
      if (hasDelegationMarker(system)) return;
      if (!(await isVerifiedRoot(event.sessionID))) return;

      const loaded = await loadConfig(port, legacySpecified);
      if (!loaded.ok) return;
      let requests: ReadonlyMap<string, MapRequest> = new Map();
      let categoryAgents: ReadonlyMap<string, string | undefined> = new Map();
      if (loaded.value.kind === "modern") {
        const effective = resolveConfig(loaded.value, await getParse());
        if (!effective.ok) return;
        requests = effective.value.requests;
        categoryAgents = new Map([...effective.value.categories].map(([id, c]) => [id, c.agent] as const));
      }
      // Decision (b): agent.list is re-read on every injected request; no snapshot is reused.
      const agents = agentListingFromList(await context.agent.list(), directory);
      if (agents === undefined) return;
      const built = buildDelegationEntries({ roles, requests, categoryAgents, agents });
      if (!built.ok) return;
      const text = renderDelegationMap(built.entries, { skillAvailable: skillAdded });
      if (disposed || hasDelegationMarker(system)) return;
      system.push({ type: "text", text });
    };

    await registerPolicySkill(context, options?.policySkill ?? (() => loadPolicySkill()), () => {
      skillAdded = true;
    });

    registration = await context.session.hook("context", async (event: DelegationContextEvent): Promise<void> => {
      try {
        await handle(event);
      } catch {
        // fail-open: never reach the Host
      }
    });
    pluginState = "ENABLED";
  } catch {
    pluginState = "ERROR";
  }
  return plugin;
}
