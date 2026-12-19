import { buildDelegationEntries, hasDelegationMarker, renderDelegationMap } from "../core/delegation-map/map";
import type { AgentListing, AgentMode, MapRequest } from "../core/delegation-map/map";
import { parseDelegationOptions } from "../core/delegation-map/options";
import { PROJECT_ROOT_STATUSES, toProjectRootStatus, type ProjectRootStatus } from "../core/s4-model-config/project-root";
import { resolveConfig, type ParseConcrete } from "../core/s4-model-config/resolve-config";
import { loadPolicySkill, type PolicySkillSource } from "./delegation-policy-skill";
import { loadConfigWithRoot, type ConfigReadPort } from "./s4-model-config/loader";
import { loadParseConcrete } from "./s4-model-config/model-ref";
import { defaultObservationIdentity, type ObservationIdentity } from "./observation-identity";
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
  identity?: ObservationIdentity;
}>;

export type DelegationConfigState = "ENABLED" | "DISABLED" | "CONFIG_INVALID" | "UNKNOWN";
export type DelegationRegistrationState = "REGISTERED" | "NOT_ATTEMPTED" | "UNSUPPORTED_PATH" | "CONTEXT_UNAVAILABLE" | "ERROR";
export type PolicySkillAdd =
  | "NOT_ATTEMPTED"
  | "UNSUPPORTED"
  | "SOURCE_UNAVAILABLE"
  | "CALLBACK_NOT_OBSERVED"
  | "ADDED"
  | "ADD_FAILED";
export type PolicySkillTransform = "NOT_CALLED" | "COMPLETED" | "FAILED";
export type MapSuppression =
  | "CONFIG_UNAVAILABLE"
  | "MODEL_CONFIG_INVALID"
  | "AGENT_LIST_UNAVAILABLE"
  | "MAP_BUILD_FAILED"
  | "DISPOSED_BEFORE_ADD"
  | "MARKER_RACE"
  | "ERROR";
export type DelegationMapCounts = Readonly<{
  since: string;
  injected: number;
  suppressed: Readonly<Partial<Record<MapSuppression, number>>>;
  /** Root status of this session's latest configuration read (spec 7.2). */
  projectRoot: ProjectRootStatus;
}>;
export type DelegationDiagnostics = Readonly<{
  config: DelegationConfigState;
  registration: DelegationRegistrationState;
  skillAdd: PolicySkillAdd;
  skillTransform: PolicySkillTransform;
  aggregation: "OK" | "NOT_VERIFIABLE";
  map: DelegationMapCounts | null;
  evictedSessions: number;
}>;

const SUPPRESSION_ORDER: readonly MapSuppression[] = [
  "CONFIG_UNAVAILABLE",
  "MODEL_CONFIG_INVALID",
  "AGENT_LIST_UNAVAILABLE",
  "MAP_BUILD_FAILED",
  "DISPOSED_BEFORE_ADD",
  "MARKER_RACE",
  "ERROR",
];
const CONFIG_STATES: readonly string[] = ["ENABLED", "DISABLED", "CONFIG_INVALID", "UNKNOWN"];
const REGISTRATION_STATES: readonly string[] = ["REGISTERED", "NOT_ATTEMPTED", "UNSUPPORTED_PATH", "CONTEXT_UNAVAILABLE", "ERROR"];
const SKILL_ADD_STATES: readonly string[] = [
  "NOT_ATTEMPTED",
  "UNSUPPORTED",
  "SOURCE_UNAVAILABLE",
  "CALLBACK_NOT_OBSERVED",
  "ADDED",
  "ADD_FAILED",
];
const SKILL_TRANSFORM_STATES: readonly string[] = ["NOT_CALLED", "COMPLETED", "FAILED"];
const DEFAULT_MAX_SESSIONS = 64;
const HARD_MAX_SESSIONS = 1024;
const ISO_OR_UNKNOWN = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ|UNKNOWN)$/;
const NOTE_LINE =
  "delegation.note=Counts cover only verified root requests while this session's record is retained; not cumulative since instance start; a context addition is not provider delivery.";
const PROVIDER_LINE = "delegation.provider=NOT_VERIFIABLE subagent=NOT_OBSERVED";

const SUPPRESSED_PATTERN = `(?:NONE|(?:${SUPPRESSION_ORDER.join("|")}):\\d+(?:,(?:${SUPPRESSION_ORDER.join("|")}):\\d+)*)`;

/** Allowed shapes of every Delegation diagnostics line (spec 6.1). */
export const DELEGATION_LINE_PATTERNS: readonly RegExp[] = Object.freeze([
  new RegExp(`^delegation: config=(?:${CONFIG_STATES.join("|")}) registration=(?:${REGISTRATION_STATES.join("|")})$`),
  new RegExp(
    `^delegation\\.policySkill: add=(?:${SKILL_ADD_STATES.join("|")}) transform=(?:${SKILL_TRANSFORM_STATES.join("|")}) load=NOT_OBSERVED$`,
  ),
  new RegExp(
    `^delegation\\.map: (?:aggregation=NOT_VERIFIABLE|map=NOT_OBSERVED_IN_THIS_INSTANCE|since=(?:\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ|UNKNOWN) injected=\\d+ suppressed=${SUPPRESSED_PATTERN}) evictedSessions=\\d+$`,
  ),
  new RegExp(`^delegation\\.projectRoot: (?:${PROJECT_ROOT_STATUSES.join("|")})$`),
  new RegExp(`^${NOTE_LINE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
  new RegExp(`^${PROVIDER_LINE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
]);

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
  diagnostics(sessionId: string): DelegationDiagnostics;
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

type SkillRecorder = {
  onAdded(): void;
  add(state: PolicySkillAdd): void;
  transform(state: PolicySkillTransform): void;
};

/** Registers the policy skill via `skill.transform`. Every failure is contained; `onAdded` runs only after a successful add. */
async function registerPolicySkill(
  context: DelegationPluginContext,
  load: () => Promise<PolicySkillSource | undefined>,
  recorder: SkillRecorder,
): Promise<void> {
  try {
    const transform = context.skill?.transform;
    if (typeof transform !== "function") {
      recorder.add("UNSUPPORTED");
      return;
    }
    let skill: PolicySkillSource | undefined;
    try {
      skill = await load();
    } catch {
      recorder.add("SOURCE_UNAVAILABLE");
      return;
    }
    if (skill === undefined) {
      recorder.add("SOURCE_UNAVAILABLE");
      return;
    }
    const info = { id: skill.id, name: skill.name, description: skill.description, path: skill.path, content: skill.content };
    recorder.add("CALLBACK_NOT_OBSERVED");
    try {
      // A throw escaping the callback makes the Host disable the whole plugin; contain it here.
      await (transform as (cb: (draft: SkillDraft) => void) => Promise<unknown>).call(context.skill, (draft: SkillDraft) => {
        try {
          draft.add(info);
          recorder.onAdded();
        } catch {
          // fail-open: the Map is injected without the skill line
          recorder.add("ADD_FAILED");
          return;
        }
        recorder.add("ADDED");
      });
      recorder.transform("COMPLETED");
    } catch {
      recorder.transform("FAILED");
    }
  } catch {
    // fail-open
  }
}

const isSafeCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const bump = (value: number): number => (value >= Number.MAX_SAFE_INTEGER ? Number.MAX_SAFE_INTEGER : value + 1);

/** Returns the six Delegation lines, or `["delegation: UNKNOWN"]` for an undefined or invalid value. Never throws. */
export function formatDelegationDiagnostics(d: DelegationDiagnostics | undefined): readonly string[] {
  const unknown = ["delegation: UNKNOWN"] as const;
  try {
    if (!isRecord(d) || !Object.isFrozen(d)) return unknown;
    if (!CONFIG_STATES.includes(d.config) || !REGISTRATION_STATES.includes(d.registration)) return unknown;
    if (!SKILL_ADD_STATES.includes(d.skillAdd) || !SKILL_TRANSFORM_STATES.includes(d.skillTransform)) return unknown;
    if (d.aggregation !== "OK" && d.aggregation !== "NOT_VERIFIABLE") return unknown;
    if (!isSafeCount(d.evictedSessions)) return unknown;
    let mapText: string;
    let projectRoot: ProjectRootStatus = "UNKNOWN";
    if (d.aggregation === "NOT_VERIFIABLE") {
      mapText = "aggregation=NOT_VERIFIABLE";
    } else if (d.map === null) {
      mapText = "map=NOT_OBSERVED_IN_THIS_INSTANCE";
    } else {
      const map = d.map as unknown;
      if (!isRecord(map) || typeof map.since !== "string" || !ISO_OR_UNKNOWN.test(map.since)) return unknown;
      if (!isSafeCount(map.injected) || !isRecord(map.suppressed)) return unknown;
      const suppressed = map.suppressed;
      for (const key of Object.keys(suppressed)) {
        if (!SUPPRESSION_ORDER.includes(key as MapSuppression) || !isSafeCount(suppressed[key])) return unknown;
      }
      const parts = SUPPRESSION_ORDER.flatMap((key) => {
        const n = suppressed[key];
        return typeof n === "number" && n > 0 ? [`${key}:${n}`] : [];
      });
      // An invalid or missing root is normalized here, before the lines are built; it never triggers the fallback.
      projectRoot = toProjectRootStatus(map.projectRoot);
      mapText = `since=${map.since} injected=${map.injected} suppressed=${parts.length === 0 ? "NONE" : parts.join(",")}`;
    }
    const lines = [
      `delegation: config=${d.config} registration=${d.registration}`,
      `delegation.policySkill: add=${d.skillAdd} transform=${d.skillTransform} load=NOT_OBSERVED`,
      `delegation.map: ${mapText} evictedSessions=${d.evictedSessions}`,
      `delegation.projectRoot: ${projectRoot}`,
      NOTE_LINE,
      PROVIDER_LINE,
    ];
    if (lines.some((line, i) => line.length > 320 || !DELEGATION_LINE_PATTERNS[i]!.test(line))) return unknown;
    return Object.freeze(lines);
  } catch {
    return unknown;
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

  let configState: DelegationConfigState = "UNKNOWN";
  let registrationState: DelegationRegistrationState = "NOT_ATTEMPTED";
  let skillAddState: PolicySkillAdd = "NOT_ATTEMPTED";
  let skillTransformState: PolicySkillTransform = "NOT_CALLED";
  let aggregation: "OK" | "NOT_VERIFIABLE" = "OK";
  let evictedSessions = 0;
  type MutableCounts = {
    since: string;
    injected: number;
    suppressed: Partial<Record<MapSuppression, number>>;
    projectRoot: ProjectRootStatus;
  };
  type RetainedCounts = Readonly<{ key: string; entry: MutableCounts }>;
  type ReadCompletion = Readonly<{ retained: RetainedCounts | undefined }>;
  const counts = new Map<string, MutableCounts>();
  const identity = options?.identity ?? defaultObservationIdentity;
  const maxSessions =
    typeof options?.maxSessions === "number" && Number.isSafeInteger(options.maxSessions) && options.maxSessions > 0
      ? Math.min(options.maxSessions, HARD_MAX_SESSIONS)
      : DEFAULT_MAX_SESSIONS;

  /** Creates or returns the retained session record. A failure clears aggregation and never throws. */
  const entryFor = (sessionID: string): RetainedCounts | undefined => {
    try {
      if (aggregation !== "OK") return undefined;
      const key = identity.internalKey(sessionID);
      if (key === null) return undefined;
      let entry = counts.get(key);
      if (entry === undefined) {
        const since = identity.nowIso();
        if (counts.size >= maxSessions) {
          const oldest = counts.keys().next();
          if (oldest.done !== true) {
            counts.delete(oldest.value);
            evictedSessions = bump(evictedSessions);
          }
        }
        entry = { since, injected: 0, suppressed: {}, projectRoot: "UNKNOWN" };
        counts.set(key, entry);
      }
      return { key, entry };
    } catch {
      counts.clear();
      aggregation = "NOT_VERIFIABLE";
      return undefined;
    }
  };

  /** Root tags update at read completion, independently from later map/counter work. */
  const recordRoot = (sessionID: string, root: ProjectRootStatus): ReadCompletion => {
    const retained = entryFor(sessionID);
    if (retained !== undefined) retained.entry.projectRoot = root;
    return { retained };
  };

  /** Counts are independent from root-read recency; later work cannot overwrite a newer read tag. */
  const record = (
    sessionID: string,
    outcome: "injected" | MapSuppression,
    completion?: ReadCompletion,
  ): void => {
    let retained: RetainedCounts | undefined;
    if (completion === undefined) {
      retained = entryFor(sessionID);
    } else {
      retained = completion.retained;
      if (retained === undefined || counts.get(retained.key) !== retained.entry) return;
    }
    const entry = retained?.entry;
    if (entry === undefined) return;
    try {
      if (outcome === "injected") entry.injected = bump(entry.injected);
      else entry.suppressed[outcome] = bump(entry.suppressed[outcome] ?? 0);
    } catch {
      counts.clear();
      aggregation = "NOT_VERIFIABLE";
    }
  };

  const plugin: DelegationMapPlugin = {
    state: () => pluginState,
    skillRegistered: () => skillAdded,
    diagnostics(sessionId: string): DelegationDiagnostics {
      let map: DelegationMapCounts | null = null;
      try {
        if (aggregation === "OK") {
          const key = identity.internalKey(sessionId);
          const entry = key === null ? undefined : counts.get(key);
          if (entry !== undefined) {
            map = Object.freeze({
              since: entry.since,
              injected: entry.injected,
              suppressed: Object.freeze({ ...entry.suppressed }),
              projectRoot: entry.projectRoot,
            });
          }
        }
      } catch {
        map = null;
      }
      return Object.freeze({
        config: configState,
        registration: registrationState,
        skillAdd: skillAddState,
        skillTransform: skillTransformState,
        aggregation,
        map,
        evictedSessions,
      });
    },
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
    configState = parsed.state;
    if (parsed.state !== "ENABLED") {
      pluginState = parsed.state;
      return plugin;
    }
    const location = context.location;
    if (location.workspaceID !== undefined) {
      pluginState = "UNSUPPORTED_PATH";
      registrationState = "UNSUPPORTED_PATH";
      return plugin;
    }
    const directory = location.directory;
    const projectID = location.project?.id;
    if (!nonEmpty(directory) || !nonEmpty(projectID)) {
      pluginState = "CONTEXT_UNAVAILABLE";
      registrationState = "CONTEXT_UNAVAILABLE";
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

    /**
     * Everything after a verified root; each early return records its suppression reason.
     * `onLoaded` reports the configuration read's root tag as soon as the load returns.
     */
    const injectVerified = async (
      sessionID: string,
      system: unknown[],
      onLoaded: (root: ProjectRootStatus) => ReadCompletion,
    ): Promise<void> => {
      const { result: loaded, root } = await loadConfigWithRoot(port, legacySpecified);
      const completion = onLoaded(root);
      if (!loaded.ok) {
        record(sessionID, "CONFIG_UNAVAILABLE", completion);
        return;
      }
      let requests: ReadonlyMap<string, MapRequest> = new Map();
      let categoryAgents: ReadonlyMap<string, string | undefined> = new Map();
      if (loaded.value.kind === "modern") {
        const effective = resolveConfig(loaded.value, await getParse());
        if (!effective.ok) {
          record(sessionID, "MODEL_CONFIG_INVALID", completion);
          return;
        }
        requests = effective.value.requests;
        categoryAgents = new Map([...effective.value.categories].map(([id, c]) => [id, c.agent] as const));
      }
      // Decision (b): agent.list is re-read on every injected request; no snapshot is reused.
      const agents = agentListingFromList(await context.agent.list(), directory);
      if (agents === undefined) {
        record(sessionID, "AGENT_LIST_UNAVAILABLE", completion);
        return;
      }
      const built = buildDelegationEntries({ roles, requests, categoryAgents, agents });
      if (!built.ok) {
        record(sessionID, "MAP_BUILD_FAILED", completion);
        return;
      }
      const text = renderDelegationMap(built.entries, { skillAvailable: skillAdded });
      if (disposed) {
        record(sessionID, "DISPOSED_BEFORE_ADD", completion);
        return;
      }
      if (hasDelegationMarker(system)) {
        record(sessionID, "MARKER_RACE", completion);
        return;
      }
      system.push({ type: "text", text });
      record(sessionID, "injected", completion);
    };

    const handle = async (event: DelegationContextEvent): Promise<void> => {
      if (disposed) return;
      const system = event.system;
      if (!Array.isArray(system)) return;
      if (!exposesSubagent(event.tools)) return;
      if (hasDelegationMarker(system)) return;
      if (!(await isVerifiedRoot(event.sessionID))) return;
      const sessionID = event.sessionID;
      let completion: ReadCompletion | undefined;
      try {
        await injectVerified(sessionID, system, (root) => {
          completion = recordRoot(sessionID, root);
          return completion;
        });
      } catch (error) {
        record(sessionID, "ERROR", completion);
        throw error;
      }
    };

    await registerPolicySkill(context, options?.policySkill ?? (() => loadPolicySkill()), {
      onAdded: () => {
        skillAdded = true;
      },
      add: (state) => {
        skillAddState = state;
      },
      transform: (state) => {
        skillTransformState = state;
      },
    });

    registration = await context.session.hook("context", async (event: DelegationContextEvent): Promise<void> => {
      try {
        await handle(event);
      } catch {
        // fail-open: never reach the Host
      }
    });
    pluginState = "ENABLED";
    registrationState = "REGISTERED";
  } catch {
    pluginState = "ERROR";
    registrationState = "ERROR";
  }
  return plugin;
}
